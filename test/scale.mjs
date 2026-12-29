// An offline, repeatable history test. Only temporary files and invented sales.
import {strict as assert} from 'node:assert';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {createDesk,sampleRow} from '../desk.mjs';
import {service} from '../service.mjs';
import {saveCopy,restoreCopy} from '../history.mjs';

const directory=mkdtempSync(join(tmpdir(),'counterfoil-load-'));
let api;
try{
  const path=join(directory,'counter.sqlite'),copy=join(directory,'history.json'),next=join(directory,'next.sqlite');
  const now=Date.now(),sales=10000,shifts=300;
  const book=createDesk('Synthetic counter','G'+'Q'.repeat(55),false,now-60000);
  book.shift=shifts+1;book.next=sales+1;book.arrivals=[];
  for(let i=1;i<=sales;i++){
    const at=now-(sales+1-i)*70000,shift=Math.ceil(i*shifts/sales);
    const hash=(i+200).toString(16).padStart(64,'0');
    const receipt={hash,op:String(i),ledger:40000+i,at};
    book.orders.push({id:i,code:'D'+String(i).padStart(6,'0'),label:'Drink',amount:'1.25',created:at-10000,until:at+1790000,
      shift,status:'paid',payment:{...receipt,method:'memo'}});
    book.arrivals.push({...receipt,target:i,tag:'ticket',amount:'1.25',shift});
    book.events.push({id:i,at:at+2000,shift,kind:'paid',message:'Synthetic receipt matched.',reference:hash.slice(-8)});
  }
  const old=book.orders[0],row=sampleRow({demo:true,wallet:book.wallet},old,'match',old.payment.at);
  row.transaction_hash=row.transaction.hash=old.payment.hash;row.id=old.payment.op;row.transaction.ledger=old.payment.ledger;
  book.orders.reverse();
  const db=new DatabaseSync(path);
  db.exec('CREATE TABLE books(mode TEXT PRIMARY KEY, json TEXT NOT NULL)');
  db.prepare('INSERT INTO books VALUES (?,?)').run('live',JSON.stringify(book));db.close();
  const timings={};
  const measure=async(label,fn)=>{
    const before=performance.now();const value=await fn();timings[label]=Math.round(performance.now()-before);return value;
  };
  await measure('backup',()=>saveCopy(path,copy));await measure('restore',()=>restoreCopy(next,copy));
  api=service(next,{lookup:async hash=>{assert.equal(hash,old.payment.hash);return [row]}});
  const view=await measure('load',()=>api.act({action:'read',mode:'live'}));
  assert.ok(view.recovered);assert.equal(view.current,301);assert.equal(view.total,'0.00');
  const created=await measure('newSale',()=>api.act({action:'create',mode:'live',version:view.version,label:'Drink',amount:'1.25'}));
  const reused=await measure('checkOldReceipt',()=>api.act({action:'check',mode:'live',id:created.orders[0].id,version:created.version,hash:row.transaction_hash}));
  assert.equal(reused.result.kind,'reused');assert.equal(reused.orders[0].original.shift,1);assert.equal(reused.total,'0.00');
  const prior=await measure('firstShift',()=>api.act({action:'read',mode:'live',shift:1}));
  assert.equal(prior.total,'41.25');
  console.log(JSON.stringify({synthetic:true,network:false,sales,closedShifts:shifts,backupBytes:statSync(copy).size,
    replayFrom:1,blockedIn:reused.shift,verdict:reused.result.kind,newTotal:reused.total,elapsedMs:timings},null,2));
}finally{
  if(api)api.close();
  rmSync(directory,{recursive:true,force:true});
}
