import test from 'node:test';
import assert from 'node:assert/strict';
import {recent,probeMainnet,lookup,checkAddress} from '../network.mjs';
import {practice,sampleRow,publicReceiptChecks,summary} from '../desk.mjs';
const wallet='G'+'A'.repeat(55);
const page=records=>({_embedded:{records}});
const row=(n,kind='match')=>{
  const b=practice();
  const r=sampleRow(b,b.orders[0],kind);
  r.to=wallet;r.id=String(20000-n);r.paging_token=r.id;r.transaction.hash=r.transaction_hash=String(100+n).padStart(64,'0');
  return r;
};
function mock(t,fn){
  const old=globalThis.fetch;t.after(()=>globalThis.fetch=old);
  const calls=[];
  globalThis.fetch=async (url,opt)=>{
    assert.equal(new URL(url).origin,'https://api.mainnet.minepi.com');assert.equal(opt.redirect,'error');
    assert.ok(!opt.body);assert.equal(opt.method??'GET','GET');
    const call=calls.push(url);
    return {ok:true,status:200,json:async()=>fn(call,url)};
  };
  return calls;
}
test('Recent history follows descending cursors through a burst',async t=>{
  const calls=mock(t,(i)=>page(Array.from({length:i===3?3:50},(_,n)=>row(n+50*(i-1)))));
  const {rows,complete}=await recent(wallet,Date.now()-600000);
  assert.equal(rows.length,103);assert.equal(calls.length,3);assert.equal(complete,true);
  assert.ok(calls[1].endsWith('&cursor=19951'));assert.ok(calls[2].endsWith('&cursor=19901'));
});
test('Bounded scans report a gap when 200 records are insufficient',async t=>{
  const calls=mock(t,(i)=>page(Array.from({length:50},(_,n)=>row(n+50*(i-1)))));
  const {rows,complete}=await recent(wallet,Date.now()-600000);
  assert.equal(calls.length,4);assert.equal(rows.length,200);assert.equal(complete,false);
});
test('Repeated pages are deduplicated, and an incomplete window stays incomplete',async t=>{
  const calls=mock(t,()=>page(Array.from({length:50},(_,n)=>row(n))));
  const {rows,complete}=await recent(wallet,Date.now()-120000);
  assert.equal(calls.length,2);assert.equal(rows.length,50);assert.ok(!complete);
});
test('Reaching records older than the oldest open ticket stops pagination',async t=>{
  const calls=mock(t,()=>page(Array.from({length:50},(_,n)=>({...row(n),created_at:'2000-01-01T00:00:00.000Z'}))));
  assert.equal((await recent(wallet,Date.now())).complete,true);assert.equal(calls.length,1);
});
test('Diagnostic does not return amounts, addresses, memos or transaction IDs',async t=>{
  const a=row(0,'noMemo'),b=row(1),other=row(2);other.type='create_account';
  const responses=[page([{sequence:500,closed_at:new Date().toISOString()}]),page([a,b,other]),page([a]),page([b])];
  const calls=mock(t,i=>responses[i-1]);const p=await probeMainnet();
  assert.equal(p.checked,true);assert.equal(p.direct,2);assert.equal(p.sample,3);assert.equal(p.noMemo,1);
  assert.deepEqual(Object.keys(p).sort(),['checked','closed','direct','ledger','noMemo','observed','sample','tests','memoTests','lookups'].sort());
  assert.deepEqual(p.memoTests,{different:'memo',exact:'paid',replay:'reused'});
  assert.equal(p.lookups,2);assert.ok(!JSON.stringify(p).includes(b.transaction.memo));
  assert.deepEqual(p.tests,{unassigned:'noMemo',price:'amount',replay:'reused',acrossShifts:true});
  assert.ok(calls[2].includes('/transactions/'+a.transaction_hash));assert.ok(!JSON.stringify(p).includes(wallet));
});
test('Diagnostic cannot pass when a transaction lookup differs from the feed',async t=>{
  const a=row(0);const responses=[page([{sequence:21,closed_at:new Date().toISOString()}]),page([a]),page([{...a,amount:'0.1'}])];
  mock(t,i=>responses[i-1]);await assert.rejects(probeMainnet(),/not agree/);
});
test('Manual lookup rejects another transaction and malformed pages',async t=>{
  mock(t,i=>i===1?page([row(1)]):page([null]));
  await assert.rejects(lookup(row(2).transaction_hash),/Cannot verify/);
  await assert.rejects(recent(wallet,0),/incomplete/);
});
test('Incomplete account response does not open a shop',async t=>{
  mock(t,()=>({account_id:'other'}));await assert.rejects(checkAddress(wallet),/confirm/);
});
test('A real-data rehearsal never changes, returns or stores a source payment',()=>{
  const source=Object.freeze(row(3,'noMemo'));
  const before=structuredClone(source);
  const result=publicReceiptChecks(source);
  assert.deepEqual(source,before);
  assert.deepEqual(result,{unassigned:'noMemo',price:'amount',replay:'reused',acrossShifts:true});
  assert.ok(!JSON.stringify(result).includes(source.transaction_hash));
  assert.ok(!JSON.stringify(result).includes(source.amount));
});
test('The public matcher check does not manufacture evidence for payments with memos',async t=>{
  const payment=row(0);
  assert.equal(publicReceiptChecks(payment),null);
  const responses=[page([{sequence:123,closed_at:new Date().toISOString()}]),page([payment]),page([payment])];
  mock(t,i=>responses[i-1]);const out=await probeMainnet();
  assert.equal(out.checked,true);assert.equal(out.tests,null);assert.equal(out.noMemo,0);
});
test('Diagnostic discards its temporary book even at the minimum transferable unit',()=>{
  const sale=practice(),payment=row(1,'noMemo');payment.amount='0.0000001';
  assert.equal(publicReceiptChecks(payment).replay,'reused');
  assert.equal(summary(sale).total,'2.70');
});
