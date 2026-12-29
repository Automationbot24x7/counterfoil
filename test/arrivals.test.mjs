import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDesk,openOrder,practice,publicMemoChecks,sampleRow,summary,finish} from '../desk.mjs';
import {training,observe,recordScan,inbox,requireChoice,assignReceipt,exerciseRow} from '../arrivals.mjs';
import {service} from '../service.mjs';
import {exportRows} from '../public/report.js';
import {arrivalForm,incomingView} from '../public/incoming.js';

const wallet='G'+'M'.repeat(55);
const make=(dual=false,now=Date.now())=>{
  const b=createDesk('Tea shop',wallet,false,now-120000);
  const a=openOrder(b,'Drink A','1.25',now-65000,'MANGO27');
  const c=dual?openOrder(b,'Drink B','1.25',now-55000,'PEACH38'):null;
  const row=(type='match',time=now-5000)=>sampleRow({wallet,demo:true},a,type,time);
  return {b,a,c,row,now};
};
const distinct=row=>{
  const r=structuredClone(row);r.id='12';
  r.transaction_hash=r.transaction.hash='a'.repeat(64);return r;
};
const arrive=(b,rows)=>recordScan(b,{rows,complete:true});

test('Two transfers and two equal tickets can have the same total with zero safe matches',()=>{
  const {b,a,c,row}=make(true);const r=row();arrive(b,[r,distinct(r)]);
  const v=inbox(b);
  assert.equal(v.ordered,'2.50');assert.equal(v.received,'2.50');assert.equal(summary(b).total,'0.00');
  assert.equal(v.equal,true);assert.equal(v.review,true);assert.deepEqual(v.targets,[1]);
  assert.deepEqual(v.unassigned.map(x=>x.choices),[[1],[1]]);
  assert.equal(a.flag.kind,'multiple');assert.equal(c.status,'waiting');
  assert.throws(()=>requireChoice(b,v.unassigned[0],2,'yes','2'),/cannot/);
  const o=requireChoice(b,v.unassigned[0],1,'yes','1');
  assignReceipt(b,o,v.unassigned[0],[r]);
  const after=inbox(b);
  assert.equal(after.received,'2.50');assert.equal(after.unassignedTotal,'1.25');assert.equal(summary(b).manualTotal,'1.25');
  assert.deepEqual(after.unassigned[0].choices,[]);assert.deepEqual(after.pending,[2]);
  assert.match(after.unassigned[0].reason,/Extra payment/);
  assert.equal(a.payment.selectedMemo,true);
});
test('An exact match followed by another transfer to the same memo is visible and never credits a second ticket',()=>{
  const {b,row}=make(true);const r=row();arrive(b,[r]);arrive(b,[distinct(r),r]);
  assert.equal(summary(b).paid,1);assert.equal(summary(b).total,'1.25');
  assert.equal(inbox(b).received,'2.50');assert.equal(inbox(b).unassigned[0].choices.length,0);
  arrive(b,[distinct(r),r]);assert.equal(inbox(b).seen,2);
});
test('No memo with two equal tickets never preselects a sale',()=>{
  const {b,a,c,row}=make(true);const r=row('noMemo');arrive(b,[r]);const v=inbox(b),item=v.unassigned[0];
  assert.deepEqual(item.choices,[2,1]);
  assert.throws(()=>requireChoice(b,item,1,'yes',undefined),/Select/);
  assert.throws(()=>requireChoice(b,item,1,'yes','2'),/Select/);
  assert.throws(()=>requireChoice(b,item,1,'no','1'),/Select/);
  const s={...summary(b),incoming:v,demo:false};
  const html=arrivalForm(s,item).body;
  assert.equal((html.match(/type="radio"/g)||[]).length,2);assert.doesNotMatch(html,/\schecked/);
  assignReceipt(b,requireChoice(b,item,2,'yes','2'),item,[r]);
  assert.equal(c.status,'paid');assert.equal(a.status,'waiting');
  assert.equal(inbox(b).unassigned.length,0);assert.equal(inbox(b).received,'1.25');
});
test('The arrival tray holds early, unfamiliar and almost-correct memos and stores no raw foreign text',()=>{
  const {b,a,row,now}=make();
  const memos=['mango27','MANGO27 ','MANGO22','a private description'];
  const rows=memos.map((memo,i)=>{const r=row();r.transaction.memo=memo;r.transaction.hash=r.transaction_hash=String(i+1).repeat(64);r.id=String(i);return r});
  const early=row('noMemo',a.created-2500);arrive(b,[early,...rows]);
  const v=inbox(b);
  assert.equal(v.unassigned.length,5);assert.ok(v.unassigned.every(r=>!r.choices.length));
  assert.equal(summary(b).paid,0);
  assert.ok(!JSON.stringify(b).includes('a private description'));assert.ok(!JSON.stringify(b).includes('example-buyer'));
  assert.equal(observe(b,[row('amount',now-180000)]),0);
});
test('Incomplete history and clock skew both pause automatic decisions',()=>{
  const {b,row,now}=make();const r=row();
  recordScan(b,{rows:[r],complete:true,serverTime:now+120000},now);
  assert.equal(b.skew,true);assert.equal(inbox(b).seen,0);assert.equal(summary(b).paid,0);
  recordScan(b,{rows:[r],complete:false,serverTime:now},now);
  assert.equal(inbox(b).gap,true);assert.equal(summary(b).paid,0);
  assert.throws(()=>requireChoice(b,inbox(b).unassigned[0],1,'yes','1'),/coverage/);
  b.scanStart=Math.floor(b.opened/1000)*1000;
  recordScan(b,{rows:[r],complete:true,serverTime:now},now);
  assert.equal(inbox(b).gap,false);assert.equal(summary(b).paid,1);
});
test('Nonpayments, outgoing, self, failed, multiple operations and other assets never inflate incoming',()=>{
  const {b,row}=make();
  for(const modify of [r=>r.from=wallet,r=>r.to='elsewhere',r=>r.type='other',r=>r.asset_type='credit',
    r=>r.transaction.operation_count=2,r=>r.transaction_successful=false,r=>r.transaction.successful=false,
    r=>r.transaction.hash='broken',r=>r.amount='-1',r=>r.id=null,r=>r.created_at='unknown']){
    const r=row();modify(r);assert.equal(observe(b,[r]),0);
  }
  assert.equal(inbox(b).received,'0.00');
});
for(const [key,change] of Object.entries({
  hash:r=>r.transaction_hash=r.transaction.hash='b'.repeat(64),operation:r=>r.id='changed',
  ledger:r=>r.transaction.ledger++,time:r=>r.created_at=new Date(Date.parse(r.created_at)+1000).toISOString(),
  amount:r=>r.amount='1.2500001',memo:r=>{r.transaction.memo_type='text';r.transaction.memo='MANGO27'},
  destination:r=>r.to='other',status:r=>r.transaction.successful=false
}))test('A fresh lookup with a changed '+key+' cannot be posted',()=>{
  const {b,a,row}=make();const r=row('noMemo');arrive(b,[r]);const receipt=inbox(b).unassigned[0];change(r);
  assert.throws(()=>assignReceipt(b,a,receipt,[r]),/changed/);assert.equal(summary(b).paid,0);
});
test('A closed exception survives restart, stays visible in each CSV, and never changes other modes',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'counterfoil-review-'));
  let db=service(join(dir,'till.sqlite'));
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})});
  const apply=(action,fields={})=>db.act({mode:'rush',action,...fields});
  const d=await db.act({action:'read',mode:'demo'});
  const start=await apply('start');assert.equal(start.total,'0.00');
  const r=start.incoming.unassigned[0];
  assert.match(incomingView(start),/Both incoming payments/);
  assert.ok(r.at<start.incoming.unassigned[1].at);
  const lone={...r,tag:'none',copies:1,reason:'No public memo',target:undefined,choices:[104]};
  const noMemo=incomingView({...start,incoming:{...start.incoming,targets:[],unassigned:[lone],seen:1,equal:false}});
  assert.match(noMemo,/#104 could fit/);
  assert.doesNotMatch(noMemo,/Memo for #104/);
  const extra={...start,orders:[...start.orders,{...start.orders[0],id:106,label:'Third sale'}],
    incoming:{...start.incoming,equal:false,ordered:'3.75',pending:[104,105,106]}};
  assert.match(incomingView(extra),/Third sale/);
  assert.doesNotMatch(incomingView(extra),/The totals agree|Both incoming payments/);
  const one=await apply('assign',{version:start.version,choice:'104',id:104,ack:'yes',hash:r.hash});
  await assert.rejects(apply('close',{version:one.version}),/unresolved/);
  await apply('close',{version:one.version,review:'yes'});
  db.close();db=service(join(dir,'till.sqlite'));
  const report=await apply('read',{shift:1});
  assert.equal(report.current,2);assert.equal(report.incoming.review,true);
  assert.equal(report.total,'1.25');assert.equal(report.incoming.unassignedTotal,'1.25');
  for(const kind of [true,false,'receipts'])assert.match(exportRows(report,kind),/NEEDS REVIEW/);
  assert.match(exportRows(report,'receipts'),/Extra payment for #104/);
  assert.equal((await db.act({mode:'demo',action:'read'})).version,d.version);
  assert.equal((await db.act({mode:'live',action:'read'})).setup,true);
});
test('An unconfirmed cashier cannot assign a live payment and a concurrent stale decision cannot win',async t=>{
  let pay,release;const net={checkAddress:async()=>{},recent:async()=>({rows:[pay],complete:true}),lookup:()=>new Promise(resolve=>release=resolve)};
  const svc=service(':memory:',net);t.after(()=>svc.close());
  const act=(action,state,data={})=>svc.act({action,mode:'live',id:1,version:state?.version,...data});
  let s=await act('setup',null,{name:'Coffee',wallet});
  s=await act('create',s,{label:'Drink',amount:'1.25'});
  pay=sampleRow({wallet,demo:true},s.orders[0],'noMemo');
  s=await act('scan',s);
  const hash=pay.transaction_hash;
  await assert.rejects(act('assign',s,{hash,choice:'1'}),/verify/);
  const pending=act('assign',s,{hash,choice:'1',ack:'yes'});
  await act('void',s);release([pay]);await assert.rejects(pending,/changed/);
  assert.equal((await act('read')).total,'0.00');
});
test('Amount-only live receipts can be reviewed without copying a transaction ID',async t=>{
  let pay,lookups=0;const net={checkAddress:async()=>{},recent:async()=>({rows:[pay],complete:true}),lookup:async hash=>{assert.equal(hash,pay.transaction_hash);lookups++;return [pay]}};
  const svc=service(':memory:',net);t.after(()=>svc.close());
  const act=(action,state,data={})=>svc.act({action,mode:'live',id:1,version:state?.version,...data});
  let s=await act('setup',null,{name:'Coffee',wallet});
  s=await act('create',s,{label:'Drink',amount:'1.25'});
  pay=sampleRow({wallet,demo:true},s.orders[0],'noMemo');
  s=await act('scan',s);
  assert.equal(s.incoming.unassignedTotal,'1.25');assert.equal(s.total,'0.00');
  const paid=await act('assign',s,{hash:s.incoming.unassigned[0].hash,choice:'1',ack:'yes'});
  assert.equal(lookups,1);assert.equal(paid.total,'1.25');assert.equal(paid.manualTotal,'1.25');
  assert.equal(paid.incoming.unassigned.length,0);
});
test('Text-memo control tests a positive match without returning any transfer details',()=>{
  const {row}=make();const r=row();r.transaction.memo='Public sample · not the till';
  const before=JSON.stringify(r);
  assert.deepEqual(publicMemoChecks(r),{different:'memo',exact:'paid',replay:'reused'});
  assert.equal(JSON.stringify(r),before);assert.equal(publicMemoChecks(row('noMemo')),null);
  r.transaction.memo='';assert.equal(publicMemoChecks(r),null);
});
test('Training cannot forge live receipts or mutate ordinary practice',()=>{
  const normal=practice(),live=make().b;
  assert.throws(()=>exerciseRow(live,{}),/disabled/);
  assert.throws(()=>training('live'),/Unknown/);
  const b=training('twins');assert.equal(inbox(b).unassigned[0].choices.length,2);
  assert.equal(summary(normal).total,'2.70');finish(normal);
  assert.equal(inbox(normal).received,'0.00');
});
