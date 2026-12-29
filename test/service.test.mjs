import {test} from 'node:test';
import assert from 'node:assert/strict';
import {service} from '../service.mjs';
import {sampleRow,practice,openOrder,reconcile,finish,summary} from '../desk.mjs';
import {exportRows} from '../public/report.js';
const wallet='G'+'Q'.repeat(55);
function make(t){
  const store={seen:[],rows:[],complete:true,checks:0,lookupCount:0};
  const fake={
    checkAddress:async address=>{assert.equal(address,wallet)},
    probeMainnet:async()=>{store.checks++;return {observed:Date.now(),ledger:1000}},
    lookup:async hash=>{store.lookupCount++;store.seen.push(hash);return structuredClone(store.rows.filter(r=>r.transaction_hash===hash))},
    recent:async()=>({rows:structuredClone(store.rows),complete:store.complete})
  };
  const db=service(':memory:',fake);t.after(()=>db.close());
  const act=(action,state,fields={})=>db.act({action,mode:'live',id:state?.orders[0]?.id,version:state?.version,...fields});
  const sale=async()=>act('create',await act('setup',null,{name:'Test Coffee',wallet}),{label:'Iced latte',amount:'1.25'});
  const row=(s,kind)=>sampleRow({demo:true,wallet},s.orders[0],kind);
  return {act,sale,row,store,fake};
}
test('No-memo receipts need the right ID, an acknowledgement and a second ledger read',async t=>{
  const {act,sale,row,store}=make(t);
  const s=await sale(), r=row(s,'noMemo'), hash=r.transaction_hash;
  store.rows=[r];
  const a=await act('scan',s);assert.equal(a.total,'0.00');assert.ok(!a.orders[0].candidate);
  const b=await act('check',a,{hash});assert.equal(b.result.kind,'noMemo');assert.equal(b.paid,0);
  assert.equal(b.orders[0].candidate.hash,hash);
  await assert.rejects(act('confirm',b,{hash}),/wallet/);
  await assert.rejects(act('confirm',b,{hash:'f'.repeat(64),ack:'yes'}),/wallet/);
  store.rows[0].amount='3.1';
  await assert.rejects(act('confirm',b,{hash,ack:'yes'}),/changed/);
  assert.equal((await act('read')).total,'0.00');
  store.rows[0].amount='1.25';
  const assigned=await act('confirm',b,{hash,ack:'yes'});
  assert.equal(assigned.total,'1.25');assert.equal(assigned.manual,1);
  assert.equal(assigned.manualTotal,'1.25');assert.equal(assigned.memoTotal,'0.00');
  assert.deepEqual(store.seen,[hash,hash,hash]);
  assert.equal(assigned.orders[0].payment.method,'cashier');assert.ok(!assigned.orders[0].candidate);
  const closed=await act('close',assigned);
  const next=await act('create',closed,{label:'Iced latte',amount:'1.25'});
  const duplicate=await act('check',next,{hash});
  assert.equal(duplicate.result.kind,'reused');assert.equal(duplicate.total,'0.00');
  assert.equal(duplicate.orders[0].flag.usedBy,1);
  assert.deepEqual(duplicate.orders[0].original,{id:1,shift:1,label:'Iced latte',amount:'1.25',at:Date.parse(r.created_at),method:'cashier'});
  assert.ok(!Object.hasOwn(duplicate.orders[0].original,'hash'));
  assert.ok(!duplicate.orders[0].candidate);
  const prior=await act('read',null,{shift:1});
  assert.equal(prior.total,'1.25');assert.equal(prior.manual,1);
  assert.match(exportRows(prior),/cashier/);assert.match(exportRows(prior,true),/Assigned by the cashier/);
});
test('Two tickets checking a single unclaimed transfer cannot both assign it',async t=>{
  const {act,sale,row,store}=make(t);
  const a=await sale(), b=await act('create',a,{label:'Another latte',amount:'1.25'});
  const r=row(b,'noMemo');store.rows=[r];const hash=r.transaction_hash;
  const c=await act('check',b,{hash,id:1}),d=await act('check',c,{hash,id:2});
  assert.equal(d.orders.filter(x=>x.candidate).length,2);assert.equal(d.total,'0.00');
  await assert.rejects(act('confirm',d,{id:1,hash,ack:'yes'}),/ticket number/);
  const settled=await act('confirm',d,{id:1,choice:'1',hash,ack:'yes'});
  assert.equal(settled.orders[0].flag.kind,'reused');assert.ok(!settled.orders[0].candidate);
  await assert.rejects(act('confirm',settled,{id:2,hash,ack:'yes'}),/wallet/);
  assert.equal(settled.total,'1.25');
});
test('The live scan binds exactly one memo even across equal price tickets',async t=>{
  const {act,sale,row,store}=make(t);
  const a=await sale(),b=await act('create',a,{label:'Coffee B',amount:'1.25'});
  store.rows=[row(b,'match'),row(b,'noMemo')];
  const done=await act('scan',b);
  assert.equal(done.paid,1);assert.equal(done.orders[0].payment.method,'memo');assert.equal(done.orders[1].status,'waiting');
  assert.equal(done.total,'1.25');assert.equal(done.events.length,1);
  assert.equal(done.memoTotal,'1.25');assert.equal(done.manualTotal,'0.00');
});
test('An incomplete scan never silently credits an apparent match',async t=>{
  const {act,sale,row,store}=make(t); const a=await sale();
  store.rows=[row(a,'match')];store.complete=false;
  const done=await act('scan',a);assert.equal(done.total,'0.00');assert.equal(done.partial,true);
  const single=await act('check',done,{hash:store.rows[0].transaction_hash});assert.equal(single.total,'1.25');
});
test('Colliding incoming memos require transaction review',async t=>{
  const {act,sale,row,store}=make(t);const a=await sale();
  const second=row(a,'match');second.transaction.hash=second.transaction_hash='9'.repeat(64);second.id='99';
  store.rows=[row(a,'match'),second];const done=await act('scan',a);
  assert.equal(done.total,'0.00');assert.equal(done.result.kind,'multiple');assert.equal(done.orders[0].flag.kind,'multiple');
});
test('A late ledger response cannot resurrect a void ticket or overwrite a newer revision',async t=>{
  const {act,sale,row,fake}=make(t);const a=await sale();
  let resolve;fake.lookup=()=>new Promise(r=>resolve=r);
  const check=act('check',a,{hash:row(a,'match').transaction_hash});
  const cancelled=await act('void',a);resolve([row(a,'match')]);await assert.rejects(check,/changed/);
  const read=await act('read');assert.equal(cancelled.version,read.version);assert.equal(read.total,'0.00');
  assert.equal(read.orders[0].status,'void');
});
test('Public diagnostic and practice can never update an actual sale',async t=>{
  const {act,store,sale}=make(t);const s=await sale();
  const result=await Promise.all([act('probe'),act('probe'),act('probe')]);
  assert.equal(store.checks,1);assert.equal(result[0].ledger,1000);
  await assert.rejects(act('simulate',s,{kind:'match'}),/Invalid/);
  await assert.rejects(act('reset',s));
  const demo=await act('read',null,{mode:'demo'});
  assert.equal(demo.total,'2.70');assert.equal((await act('read')).total,'0.00');
  assert.equal((await act('read')).version,s.version);
});
test('Repeated attempts keep their own check log and a deduplicated warning count',()=>{
  const b=practice(),o=b.orders[0],r=sampleRow(b,b.orders[2],'match');
  reconcile(b,o,[r]);reconcile(b,o,[r]);const s=summary(b);
  assert.equal(s.exceptions.length,1);assert.equal(s.events.filter(e=>e.kind==='reused').length,2);
  assert.equal(s.total,'2.70');finish(b);assert.equal(summary(b).events.length,0);
});
test('Sales CSV protects spreadsheet cells and preserves seven decimal places',()=>{
  const b=practice();openOrder(b,'=1+1, "tea"','0.0000001');
  const csv=exportRows({...summary(b),demo:true});
  assert.match(csv,/"'=1\+1, ""tea"""/);assert.match(csv,/0\.0000001/);assert.doesNotMatch(csv,/[a-f0-9]{64}/);
});
test('Standalone mode explicitly disables all ledger requests when selected by installer',async t=>{
  const old=process.env.MAINNET_ENABLED;process.env.MAINNET_ENABLED='off';
  try{
    const {act,store}=make(t);
    await assert.rejects(act('probe',null,{mode:'demo'}),/disabled/);
    await assert.rejects(act('read'),/disabled/);
    assert.equal((await act('read',null,{mode:'demo'})).mainnet,false);assert.equal(store.checks,0);
  }finally{if(old===undefined)delete process.env.MAINNET_ENABLED;else process.env.MAINNET_ENABLED=old}
});
