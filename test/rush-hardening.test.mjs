import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDesk,finish,openOrder,reconcile,sampleRow,summary,validateRows} from '../desk.mjs';
import {inbox,observe,recordScan} from '../arrivals.mjs';
import {recover,snapshot} from '../history.mjs';
import {recent} from '../network.mjs';
import {service} from '../service.mjs';
import {withCoverage,exportRows} from '../public/report.js';

const wallet='G'+'L'.repeat(55);
const base=Date.UTC(2026,6,1,12);
const sample=(ticket,kind='match',at=base)=>sampleRow({demo:true,wallet},ticket,kind,at);
function shift(){
  const b=createDesk('Coffee house',wallet,false,base-6000);
  const o=openOrder(b,'Latte','1.25',base-2500,'MANGO27');
  return {b,o};
}
function local(t){
  const clock={now:base};
  t.mock.method(Date,'now',()=>clock.now);
  const net={checkAddress:async()=>{},recent:async()=>({rows:[],complete:true})};
  const api=service(':memory:',net);t.after(()=>api.close());
  const act=(action,state,extra={})=>api.act({mode:'live',action,version:state?.version,id:1,...extra});
  const open=async()=>act('create',await act('setup',null,{name:'Shop',wallet}),{label:'Tea',amount:'1.25'});
  return {api,act,open,net,clock};
}

test('An unresolved transfer cannot migrate across two shifts within one ledger second',()=>{
  const {b,o}=shift();
  const r=sample(o,'noMemo');
  recordScan(b,{rows:[r],complete:true},base+50);
  finish(b,base+100);
  const next=openOrder(b,'Another latte','1.25',base+180,'PEACH38');
  assert.equal(reconcile(b,next,[r],base+300).kind,'time');
  assert.ok(!next.candidate);
  assert.equal(inbox(b,1,base+300).unassignedTotal,'1.25');
  assert.equal(inbox(b,2,base+300).received,'0.00');
  assert.equal(summary(b).paid,0);
});

test('Preserve whole-second ledger precision but reject earlier precise and malformed payment times',()=>{
  const {b,o}=shift();
  const earlier=sample(o,'match',o.created-1);
  assert.equal(validateRows([earlier],b,o,base)[0],'time');
  assert.equal(validateRows([sample(o,'match',base-3000)],b,o,base)[0],'paid');
  for(const created_at of ['2026-07-01T12:00:00','2026-07-01','not a date']){
    const r={...sample(o),created_at};
    assert.equal(validateRows([r],b,o,base)[0],'time');
    assert.equal(observe(b,[r],base),0);
  }
});

test('A later scan cannot turn a previously memo-free receipt into an automatic match',()=>{
  const {b,o}=shift(),r=sample(o,'noMemo');
  observe(b,[r],base);
  const altered=structuredClone(r);
  altered.transaction.memo_type='text';altered.transaction.memo=o.code;
  recordScan(b,{rows:[altered],complete:true},base+1000);
  assert.equal(o.flag.kind,'invalid');
  assert.equal(inbox(b,1,base+1000).unassignedTotal,'1.25');
  assert.equal(summary(b).paid,0);
});

test('An individual lookup does not establish full wallet coverage',async t=>{
  const {open,act,net}=local(t);
  const s=await open(),r=sample(s.orders[0]);net.lookup=async()=>[r];
  const paid=await act('check',s,{hash:r.transaction_hash});
  assert.equal(paid.total,'1.25');assert.equal(paid.incoming.unknown,true);
  assert.equal(paid.incoming.review,true);
  await assert.rejects(act('close',paid),/Acknowledge/);
  await act('close',paid,{review:'yes'});
  const old=await act('read',null,{shift:1});
  assert.equal(old.incoming.review,true);assert.equal(old.incoming.unknown,true);
});

test('A failed scan keeps the last sale but requires review until a successful retry',async t=>{
  const {open,act,net,clock}=local(t);
  const s=await open(),r=sample(s.orders[0]);
  net.recent=async()=>({rows:[r],complete:true});
  const paid=await act('scan',s);assert.equal(paid.incoming.review,false);
  clock.now+=7200;
  net.recent=async()=>{throw Error('Fixture offline')};
  await assert.rejects(act('scan',paid),/offline/);
  const offline=await act('read');
  assert.equal(offline.total,'1.25');assert.equal(offline.incoming.gap,true);
  await assert.rejects(act('close',offline),/Acknowledge/);
  net.recent=async()=>({rows:[r],complete:true});
  const retry=await act('scan',paid);
  assert.equal(retry.incoming.gap,false);assert.equal(retry.incoming.received,'1.25');
});

test('Failure during an individual lookup cannot silently clear a scan warning',async t=>{
  const {open,act,net}=local(t);
  const s=await open(),r=sample(s.orders[0]);
  let finishLookup;
  net.lookup=()=>new Promise(resolve=>{finishLookup=resolve});
  const pending=act('check',s,{hash:r.transaction_hash});
  net.recent=async()=>{throw Error('No feed')};
  await assert.rejects(act('scan',s),/No feed/);
  finishLookup([r]);
  const checked=await pending;
  assert.equal(checked.total,'1.25');assert.equal(checked.incoming.gap,true);
});

test('New shifts can scan immediately and old snapshots do not inherit later coverage',async t=>{
  const {open,act,net,clock}=local(t);
  const s=await open();
  const first=sample(s.orders[0]);net.recent=async()=>({rows:[first],complete:true});
  const paid=await act('scan',s);clock.now+=1000;
  const closed=await act('close',paid);
  const created=await act('create',closed,{label:'More tea',amount:'1.25'});
  const fresh=sample(created.orders[0],'match',clock.now);
  net.recent=async()=>({rows:[fresh,first],complete:true});
  const second=await act('scan',created);
  assert.equal(second.total,'1.25');assert.equal(second.incoming.seen,1);
  clock.now+=31000;
  assert.equal((await act('read')).incoming.unknown,true);
  assert.equal((await act('read',null,{shift:1})).incoming.review,false);
});

test('A short final page with an overlapping operation never establishes complete coverage',async t=>{
  const {o}=shift();
  const rows=Array.from({length:50},(_,i)=>({...sample(o),id:String(90-i),paging_token:String(90-i)}));
  let pages=0;
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({_embedded:{records:++pages===1?rows:[rows[49]]}})}));
  const r=await recent(wallet,base-10000);
  assert.equal(r.complete,false);assert.equal(r.rows.length,50);assert.equal(pages,2);
});

test('Repairing from a second backup keeps the initial recovery boundary visible',()=>{
  const {b}=shift();
  const original=Date.now()-60000;
  const once=recover(snapshot(b,original));
  const twice=recover(snapshot(once,original+10000));
  assert.equal(twice.recovered,original);assert.equal(twice.gap,true);assert.equal(twice.lastScan,null);
});

test('Retrying the same simulated memo-free receipt preserves its time and identity',async t=>{
  const {clock}=local(t);
  const db=service(':memory:');t.after(()=>db.close());
  const retry=s=>db.act({mode:'demo',action:'simulate',id:104,kind:'noMemo',version:s.version});
  const one=await retry(await db.act({mode:'demo',action:'read'}));clock.now+=5000;
  const two=await retry(one);
  assert.equal(two.result.kind,'noMemo');assert.equal(two.incoming.unassigned.length,1);
  assert.equal(two.orders[0].candidate.at,one.orders[0].candidate.at);
});

test('All three live exports age out without changing a closed report or a practice exercise',async t=>{
  const {open,act,net,clock}=local(t);
  const ticket=await open();
  net.recent=async()=>({rows:[sample(ticket.orders[0])],complete:true});
  const fresh=await act('scan',ticket);
  assert.equal(withCoverage(fresh),fresh);
  assert.equal(withCoverage(fresh,true).incoming.review,true);
  await act('close',fresh);
  const closed=await act('read',null,{shift:1});
  clock.now+=30001;
  assert.equal(withCoverage(fresh).incoming.unknown,true);
  assert.equal(fresh.incoming.review,false);
  assert.equal(withCoverage(closed,true),closed);
  for(const type of [false,true,'receipts']){
    assert.match(exportRows(fresh,type),/NEEDS REVIEW/);
    assert.doesNotMatch(exportRows(closed,type),/NEEDS REVIEW/);
    assert.doesNotMatch(exportRows({...fresh,demo:true},type),/NEEDS REVIEW/);
  }
});

test('The UI keeps a closed exercise and refreshes stale live tabs without replaying decisions',async t=>{
  // Run the real UI module against an in-memory till. Only the DOM, timers
  // and local HTTP boundary are replaced. No browser or connection needed.
  const {api,act,net,clock}=local(t),nodes={},timers={},calls=[];
  const node=()=>({
    addEventListener(name,fn){this[name]=fn},focus(){},setAttribute(){},
    close(){this.open=false},querySelector(){return null},querySelectorAll(){return []}
  });
  const doc=node();
  doc.getElementById=id=>nodes[id]??=node();
  doc.createElement=()=>({click(){}});
  globalThis.document=doc;globalThis.window={scrollTo(){}};
  t.after(()=>{delete globalThis.document;delete globalThis.window});
  t.mock.method(globalThis,'setInterval',(fn,ms)=>{timers[ms]=fn});
  t.mock.method(globalThis,'setTimeout',()=>0);
  let csv;
  t.mock.method(URL,'createObjectURL',blob=>{csv=blob.text();return 'blob:local'});
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'/desk');
    const data=JSON.parse(options.body);calls.push(data);
    try{
      const view=await api.act(data);return {ok:true,json:async()=>view};
    }catch(e){return {ok:false,json:async()=>({error:e.message})}}
  });
  await import('../public/ui.js?tab-test');
  const click=act=>doc.click({target:{closest:()=>({dataset:{act}})}});
  const rush=await api.act({mode:'rush',action:'read'});
  await api.act({mode:'rush',action:'close',version:rush.version,review:'yes'});
  await click('report');
  assert.match(nodes.app.innerHTML,/Closed shift/);
  assert.doesNotMatch(nodes.app.innerHTML,/data-act="next"/);
  await click('inbox');
  assert.match(nodes.app.innerHTML,/Shift 01/);
  assert.doesNotMatch(nodes.app.innerHTML,/All observed payments accounted for/);

  const live=await act('setup',null,{name:'Shop',wallet});
  await click('switch');
  const order=await act('create',live,{label:'New tea',amount:'1.25'});
  const read=async()=>({rows:[sample(order.orders[0])],complete:true});
  net.recent=read;
  await doc.visibilitychange();
  assert.match(nodes.app.innerHTML,/New tea/);
  await click('report');
  assert.match(nodes.app.innerHTML,/No open exceptions/);
  clock.now+=8000;net.recent=async()=>{throw Error('Fixture offline')};
  await click('report');
  assert.match(nodes.app.innerHTML,/Needs review/);
  await click('receiptsCsv');
  assert.match(await csv,/NEEDS REVIEW/);
  net.recent=read;await click('refresh');
  assert.match(nodes.app.innerHTML,/No open exceptions/);
  clock.now+=30001;timers[1000]();
  assert.match(nodes.app.innerHTML,/Needs review/);
  await act('close',await act('read'),{review:'yes'});
  await click('export');
  assert.match(await csv,/New tea/);
  assert.match(nodes.app.innerHTML,/Closed shift/);
  await doc.visibilitychange();
  assert.equal(calls.at(-1).shift,1);
  await click('counter');
  await act('create',await act('read'),{label:'Coffee',amount:'1.25'});
  await doc.visibilitychange();
  await act('create',await act('read'),{label:'Another tea',amount:'1.25'});
  await timers[10000]();
  assert.deepEqual(calls.slice(-2).map(r=>r.action),['scan','read']);
  assert.match(nodes.app.innerHTML,/Another tea/);
});
