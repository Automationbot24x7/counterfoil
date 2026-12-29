import test from 'node:test';
import assert from 'node:assert/strict';
import {practice,sampleRow,summary,units,format,openOrder,finish,validateRows,reconcile,lifetime} from '../desk.mjs';
import {checkAddress,lookup} from '../network.mjs';

test('Amounts are exact, even at the smallest unit',()=>{
  assert.equal(format(units('0.0000001')+units('1.0000002')),'1.0000003');
  assert.equal(format(units('12.50')),'12.50');
  for(const x of ['0','00.5','-1','1.00000001','1e-3',Infinity,1.2,'922337203685.4775808'])assert.throws(()=>units(x));
});
test('Receipt reuse across two equal orders and closed shifts never increases matched totals',()=>{
  const b=practice(),o=b.orders[0],p=b.orders[2];
  const row=sampleRow(b,p,'match',p.payment.at);
  assert.equal(reconcile(b,o,[row]).kind,'reused');
  assert.equal(summary(b).total,'2.70');
  assert.equal(reconcile(b,o,[row]).kind,'reused');assert.equal(b.exceptions.length,1);
  const valid=sampleRow(b,o,'match');
  assert.equal(reconcile(b,o,[valid]).kind,'paid');assert.equal(summary(b).total,'3.95');
  finish(b);
  const next=openOrder(b,'Another','1.25');
  assert.equal(reconcile(b,next,[valid]).kind,'reused');assert.equal(summary(b).total,'0.00');
  assert.equal(summary(b,1).total,'3.95');
});
test('No order can share a code and no simulated ledger can clear a live ticket',()=>{
 const b=practice();
 assert.throws(()=>openOrder(b,'Another','1.25',Date.now(),'MANGO27'));
 b.demo=false;
 assert.throws(()=>sampleRow(b,b.orders[0],'match'));
});
for(const [label,change,want] of [
 ['wrong recipient',r=>r.to='other','wrong'],['self transfer',r=>r.from=r.to,'wrong'],
 ['wrong amount',r=>r.amount='1.2500001','amount'],['wrong memo',r=>r.transaction.memo='OTHER','memo'],
 ['missing text memo',r=>r.transaction.memo_type='none','memo'],['memo with near match',r=>r.transaction.memo+=' ','memo'],
 ['failed operation',r=>r.transaction_successful=false,'failed'],['failed parent',r=>r.transaction.successful=false,'failed'],
 ['unrelated parent',r=>r.transaction.hash='x','invalid'],['old transfer',r=>r.created_at='2000-01-01T00:00:00Z','time'],
 ['unknown time',r=>r.created_at='x','time'],['multiple operations',r=>r.transaction.operation_count=2,'multiple'],
 ['issued asset',r=>r.asset_type='credit_alphanum4','unsupported'],['contract call',r=>r.type='invoke_host_function','unsupported']
])test('Reject '+label,()=>{
 const b=practice(),o=b.orders[0],row=sampleRow(b,o,'match');change(row);
 assert.equal(reconcile(b,o,[row]).kind,want);assert.equal(o.status,'waiting');assert.equal(summary(b).total,'2.70');
});
test('No ambiguous pair, missing lookup or expired ticket can match',()=>{
 const b=practice(),o=b.orders[0],r=sampleRow(b,o,'match');
 assert.equal(validateRows([r,r],b,o)[0],'multiple');
 assert.equal(validateRows([],b,o)[0],'missing');
 assert.equal(validateRows([r],b,o,Date.now()+lifetime+1000)[0],'expired');
 finish(b);assert.equal(validateRows([r],b,o)[0],'closed');
});
test('No URLs, private keys or invalid IDs reach the network',async()=>{
 await assert.rejects(checkAddress('S'+'X'.repeat(55)),/public/);
 await assert.rejects(lookup('https://example.invalid'),/64-character/);
});
test('Demo values never bypass the live API, including during network failures',async()=>{
 const prior=globalThis.fetch;
 try{
  globalThis.fetch=async()=>{throw new Error('offline')};
  await assert.rejects(lookup('a'.repeat(64)),/unreachable/);
 }finally{globalThis.fetch=prior}
});
