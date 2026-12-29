// A private copy for the shop owner. The checksum detects accidental damage.
// It does not authenticate a backup. Restore only a file from your own till.
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {units} from './desk.mjs';

const digest=text=>createHash('sha256').update(text,'utf8').digest('hex');
const invalid=()=>{throw Error('Invalid or incomplete Counterfoil history.')};
function check(b){
  if(!b||b.demo!==false||b.exercise||typeof b.name!=='string'||!/^G[A-Z2-7]{55}$/.test(b.wallet)||
     !Number.isSafeInteger(b.shift)||b.shift<1||!Number.isSafeInteger(b.next)||!Number.isSafeInteger(b.opened)||
     !Array.isArray(b.orders)||!Array.isArray(b.events)||!Array.isArray(b.exceptions)||!Array.isArray(b.arrivals??[]))invalid();
  const used=new Set(),tickets=new Set(),codes=new Set(),seen=new Set();
  function proof(r){
    if(!r||!/^[a-f0-9]{64}$/.test(r.hash)||typeof r.op!=='string'||r.op.length>128||
       !Number.isSafeInteger(r.at)||!Number.isSafeInteger(r.ledger)||r.ledger<1)invalid();
  }
  const inRange=t=>Number.isSafeInteger(t.shift)&&t.shift>=1&&t.shift<=b.shift;
  for(const t of b.orders){
    if(!Number.isSafeInteger(t.id)||t.id<=0||t.id>=b.next||tickets.has(t.id)||typeof t.label!=='string'||!inRange(t)||
       !Number.isSafeInteger(t.created)||!Number.isSafeInteger(t.until)||!['waiting','paid','closed','void'].includes(t.status)||
       (t.status==='paid')!==!!t.payment||!(/^[A-Z0-9]{7}$/.test(t.code))||codes.has(t.code))invalid();
    units(t.amount);
    if(t.payment){
      proof(t.payment);
      if(used.has(t.payment.hash)||!['memo','cashier'].includes(t.payment.method))invalid();
      used.add(t.payment.hash);
    }
    if(t.candidate)proof(t.candidate);
    tickets.add(t.id);codes.add(t.code);
  }
  for(const a of b.arrivals??[]){
    proof(a);units(a.amount);
    if(seen.has(a.hash)||!inRange(a)||!['ticket','none','other'].includes(a.tag)||(a.target&&!tickets.has(a.target)))invalid();
    seen.add(a.hash);
  }
  for(const e of [...b.events,...b.exceptions])if(!tickets.has(e.id)||!inRange(e)||typeof e.message!=='string'||!Number.isSafeInteger(e.at))invalid();
}
export function snapshot(b,at=Date.now()){
  check(b);
  const data=JSON.stringify({format:'counterfoil-history-1',at,book:b});
  return {data,checksum:digest(data)};
}
export function recover(backup){
  if(!backup||typeof backup.data!=='string'||digest(backup.data)!==backup.checksum)invalid();
  const {format,at,book}=JSON.parse(backup.data);
  if(format!=='counterfoil-history-1'||!Number.isSafeInteger(at)||at<=0||at>Date.now()+60000)invalid();
  check(book);
  // All unmatched receipts have to be independently checked again after restore.
  for(const o of book.orders)delete o.candidate;
  // Re-backing up an older restored book must not hide the original gap.
  book.recovered=Number.isSafeInteger(book.recovered)&&book.recovered>0?Math.min(at,book.recovered):at;
  book.version=randomUUID();book.gap=true;book.lastScan=null;
  return book;
}
export function saveCopy(filename,destination){
  const db=new DatabaseSync(filename,{readOnly:true});
  try{
    const raw=db.prepare("SELECT json FROM books WHERE mode='live'").get()?.json;
    if(!raw)throw Error('No live till found. Practice data is excluded.');
    const data=JSON.stringify(snapshot(JSON.parse(raw)));
    writeFileSync(destination,data,{flag:'wx',mode:0o600});
  }finally{db.close()}
}
export function restoreCopy(filename,source){
  if(!statSync(source).isFile()||statSync(source).size>256*1024*1024)invalid();
  const b=recover(JSON.parse(readFileSync(source,'utf8')));
  const db=new DatabaseSync(filename);
  try{
    db.exec('BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS books (mode TEXT PRIMARY KEY, json TEXT NOT NULL)');
    if(db.prepare("SELECT 1 FROM books WHERE mode='live'").get())throw Error('Restore refused. This installation already has a live till.');
    db.prepare("INSERT INTO books VALUES ('live',?)").run(JSON.stringify(b));
    db.exec('COMMIT');
    return b.recovered;
  }finally{db.close()}
}
if(import.meta.main){
  const dir=process.env.DATA_DIR||join(import.meta.dirname,'.desk');
  const [op,file]=process.argv.slice(2),db=join(dir,'counter.sqlite');
  try{
    if(!file||!['backup','restore'].includes(op))throw Error('Use node history.mjs backup FILE or node history.mjs restore FILE');
    if(op==='backup'){saveCopy(db,file);console.log('Private backup written. Keep it on protected storage.')}
    else{
      mkdirSync(dir,{recursive:true,mode:0o700});
      const at=restoreCopy(db,file);
      console.log('Recovered through '+new Date(at).toISOString()+'. Compare any later receipts with the receiving wallet before trading.');
    }
  }catch(e){
    console.error(e.constructor===Error?e.message:'Could not process this file. Check the private backup and destination.');
    process.exitCode=1;
  }
}
