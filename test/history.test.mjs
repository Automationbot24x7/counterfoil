import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {service} from '../service.mjs';
import {createDesk,practice,openOrder,sampleRow,reconcile,finish} from '../desk.mjs';
import {snapshot,recover,saveCopy,restoreCopy} from '../history.mjs';
const wallet='G'+'Z'.repeat(55);
function seed(){
  const b=createDesk('Corner Coffee',wallet,false);
  const o=openOrder(b,'Coffee','1.25');
  const r=sampleRow({demo:true,wallet},o,'match');reconcile(b,o,[r]);
  finish(b);
  openOrder(b,'Coffee','1.25');
  return {b,r};
}
function locations(t){
  const dir=mkdtempSync(join(tmpdir(),'counterfoil-restore-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'original.sqlite'),fresh=join(dir,'fresh.sqlite'),backup=join(dir,'copy.json');
  const {b,r}=seed();const db=new DatabaseSync(file);
  db.exec('CREATE TABLE books(mode TEXT PRIMARY KEY, json TEXT NOT NULL)');
  db.prepare('INSERT INTO books VALUES (?,?)').run('live',JSON.stringify(b));db.close();
  return {file,fresh,backup,b,r};
}
test('A private backup restored to a fresh installation blocks prior-shift reuse with a visible warning',async t=>{
  const {file,fresh,backup,r}=locations(t);saveCopy(file,backup);const at=restoreCopy(fresh,backup);
  const api=service(fresh,{lookup:async()=>[r]});
  try{
    const restored=await api.act({mode:'live',action:'read'});
    assert.equal(restored.recovered,at);assert.equal(restored.incoming.gap,true);assert.equal(restored.total,'0.00');
    const replay=await api.act({mode:'live',action:'check',version:restored.version,id:2,hash:r.transaction_hash});
    assert.equal(replay.result.kind,'reused');assert.equal(replay.orders[0].original.shift,1);assert.equal(replay.total,'0.00');
    assert.equal((await api.act({mode:'live',action:'read',shift:1})).total,'1.25');
  }finally{api.close()}
});
test('Restore never overwrites an existing live till or an earlier backup',t=>{
  const {file,backup}=locations(t);saveCopy(file,backup);
  const preserved=readFileSync(backup,'utf8');
  assert.throws(()=>restoreCopy(file,backup),/already has/);assert.throws(()=>saveCopy(file,backup));
  assert.equal(readFileSync(backup,'utf8'),preserved);
});
test('Practice, corrupt files and duplicate receipt histories cannot restore',t=>{
  const {file,fresh,backup,b}=locations(t);
  assert.throws(()=>snapshot(practice()),/Invalid/);
  saveCopy(file,backup);const changed=readFileSync(backup,'utf8').replace('Corner Coffee','Other Shop');
  writeFileSync(backup,changed);assert.throws(()=>restoreCopy(fresh,backup),/Invalid/);
  b.orders[0].payment=b.orders[1].payment;b.orders[0].status='paid';assert.throws(()=>snapshot(b),/Invalid/);
});
test('The in-app snapshot is live-only, read-only and portable',async t=>{
  const {file,b}=locations(t);
  const api=service(file);
  try{
    const live=await api.act({mode:'live',action:'read'});
    const exported=await api.act({mode:'live',action:'backup',version:live.version});
    assert.deepEqual(recover(exported).orders,b.orders);
    assert.equal((await api.act({mode:'live',action:'read'})).version,live.version);
    const demo=await api.act({mode:'demo',action:'read'});
    await assert.rejects(api.act({mode:'demo',action:'backup',version:demo.version}));
    await assert.rejects(api.act({mode:'live',action:'backup',version:'stale'}),/changed/);
  }finally{api.close()}
});
