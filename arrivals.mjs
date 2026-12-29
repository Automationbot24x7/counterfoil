// A public transfer and a shop ticket are separate records. Only one-to-one links count.
import {createDesk,openOrder,units,format,validateRows,reconcile,sampleRow,onOrAfter,receiptTime} from './desk.mjs';

const floor=t=>Math.floor(t/1000)*1000;
const sum=items=>format(items.reduce((x,a)=>x+units(a.amount),0n));
function compact(b,row,now,codes){
  const tx=row?.transaction, at=receiptTime(row?.created_at);
  if(!row||row.type!=='payment'||row.asset_type!=='native'||row.to!==b.wallet||!row.from||row.from===b.wallet||
    row.transaction_successful!==true||tx?.successful!==true||tx.operation_count!==1||!row.id||
    typeof row.transaction_hash!=='string'||!/^[0-9a-f]{64}$/.test(row.transaction_hash)||tx.hash!==row.transaction_hash||
    !Number.isSafeInteger(tx.ledger)||tx.ledger<1||!Number.isFinite(at)||!onOrAfter(at,b.opened)||at>now+30000)return;
  let amount;
  try{amount=format(units(row.amount))}catch{return}
  // Do not persist arbitrary public text, metadata or a sender address.
  const tag=tx.memo_type==='none'&&!tx.memo?'none':tx.memo_type==='text'&&codes.has(tx.memo)?'ticket':'other';
  return {hash:tx.hash,ledger:tx.ledger,op:String(row.id),at,amount,shift:b.shift,tag,
    ...(tag==='ticket'?{target:codes.get(tx.memo)}:{})};
}
export function observe(b,rows,now=Date.now()){
  b.arrivals??=[];
  const codes=new Map(b.orders.map(x=>[x.code,x.id]));
  const seen=new Set(b.arrivals.map(a=>a.hash));
  for(const o of b.orders)if(o.payment)seen.add(o.payment.hash);
  let added=0;
  for(const r of rows){
    if(seen.has(r?.transaction_hash))continue;
    const item=compact(b,r,now,codes);
    if(!item)continue;
    b.arrivals.push(item);seen.add(item.hash);added++;
  }
  return added;
}
export function inbox(b,shift=b.shift,now=Date.now()){
  const orders=b.orders.filter(o=>o.shift===shift);
  const byTicket=new Map(b.orders.map(o=>[o.id,o]));
  const used=new Map(b.orders.filter(o=>o.payment).map(o=>[o.payment.hash,o.id]));
  const open=orders.filter(o=>o.status==='waiting'&&now<=o.until);
  const records=(b.arrivals??[]).filter(a=>a.shift===shift);
  const memoCount=new Map();
  for(const r of records)if(r.target)memoCount.set(r.target,1+(memoCount.get(r.target)||0));
  const unassigned=records.filter(a=>!used.has(a.hash)).map(a=>{
    const target=byTicket.get(a.target);
    const fits=o=>onOrAfter(a.at,o.created)&&a.at<=o.until&&o.amount===a.amount;
    const candidates=a.tag==='none'?open.filter(fits):a.tag==='ticket'&&open.includes(target)&&fits(target)?[target]:[];
    const copies=memoCount.get(a.target)||0;
    let reason=a.tag==='none'?'No public memo':a.tag==='other'?'Unrecognised memo':'Memo for #'+a.target;
    if(target){
      if(target.payment)reason='Extra payment for #'+target.id;
      else if(copies>1)reason=copies+' payments for #'+target.id;
      else if(target.amount!==a.amount)reason='Price differs from #'+target.id;
      else if(!fits(target))reason='Outside #'+target.id+' time window';
      else if(!open.includes(target))reason='Ticket #'+target.id+' is closed';
    }
    return {...a,reason,choices:candidates.map(o=>o.id),copies};
  }).sort((a,z)=>a.at-z.at);
  const matched=orders.filter(o=>o.payment);
  const pending=orders.filter(o=>o.status!=='paid'&&o.status!=='void');
  const snapshot=b.closures?.[shift];
  const gap=snapshot?snapshot.gap:!!(b.partial||b.gap);
  const skew=snapshot?snapshot.skew:!!b.skew;
  // A single-ID lookup proves only that receipt. It cannot prove there are no
  // other payments waiting, and old shifts must not inherit today's coverage.
  const unknown=snapshot?!!snapshot.unknown:shift!==b.shift||(!b.demo&&(
    !b.lastScan||b.lastScan>now||now-b.lastScan>30000||orders.some(o=>o.created>b.lastScan)));
  const ordered=sum(orders.filter(o=>o.status!=='void')),received=sum([...matched,...unassigned]);
  const review=!!(unassigned.length||pending.length||gap||skew||unknown);
  const targets=[...memoCount].filter(([,count])=>count>1).map(([id])=>id);
  return {ordered,received,unassigned,unassignedTotal:sum(unassigned),pending:pending.map(o=>o.id),
    equal:ordered===received&&ordered!=='0.00',gap,skew,unknown,review,targets,seen:matched.length+unassigned.length};
}
export function recordScan(b,{rows,complete,serverTime},now=Date.now(),id){
  const skew=Number.isFinite(serverTime)&&Math.abs(serverTime-now)>45000;
  const badWindow=complete!==true||skew;
  if(!skew)observe(b,rows,now);
  let result;
  if(!badWindow){
    const groups=new Map();
    for(const r of rows){
      if(r.transaction?.memo_type!=='text'||r.to!==b.wallet)continue;
      const memo=r.transaction.memo;
      if(!groups.has(memo))groups.set(memo,[]);
      groups.get(memo).push(r);
    }
    const byMemo=new Map();
    for(const a of b.arrivals??[])if(a.target)byMemo.set(a.target,(byMemo.get(a.target)||0)+1);
    for(const o of b.orders){
      if(o.status!=='waiting'||o.shift!==b.shift||o.until<now)continue;
      const hits=groups.get(o.code);
      if(!hits?.length)continue;
      if(hits.length===1&&byMemo.get(o.id)>1)continue;
      const event=reconcile(b,o,hits,now,'scan');
      if(!result||o.id===id)result=event;
    }
  }
  b.lastScan=now;b.partial=complete!==true;b.skew=skew;
  if(badWindow)b.gap=true;
  if(!badWindow&&b.scanStart<=floor(b.opened))b.gap=false;
  return result;
}
export function requireChoice(b,a,id,ack,chosen,now=Date.now()){
  if(!a||!a.choices.includes(id)||a.shift!==b.shift||b.skew||b.partial)
    throw Error('This receipt cannot be assigned. Check coverage and ticket details.');
  if(ack!=='yes'||String(chosen)!==String(id))throw Error('Select a ticket and verify the transfer independently.');
  const o=b.orders.find(x=>x.id===id&&x.shift===b.shift);
  if(!o||o.status!=='waiting'||now>o.until)throw Error('Select an open ticket.');
  return o;
}
export function assignReceipt(b,o,a,rows,now=Date.now()){
  const [kind,,row]=validateRows(rows,b,o,now);
  const expected=a.tag==='none'?'noMemo':'paid';
  if(kind!==expected||!row||row.transaction_hash!==a.hash||String(row.id)!==a.op||
    row.transaction.ledger!==a.ledger||Date.parse(row.created_at)!==a.at||a.amount!==o.amount)
    throw Error('This receipt changed. Check it again before assigning.');
  // Only the freshly re-read receipt is posted. An exact memo chosen from a
  // collision remains a cashier decision, never an unattended match.
  if(kind==='noMemo'){
    o.candidate={hash:a.hash,op:a.op,ledger:a.ledger,at:a.at};
    return reconcile(b,o,rows,now,'confirm');
  }
  return reconcile(b,o,rows,now,'choose');
}
export function training(kind,now=Date.now()){
  if(!['rush','twins'].includes(kind))throw Error('Unknown practice case.');
  const b=createDesk('Monsoon Coffee','example-shop',true,now-90000);
  b.exercise=kind;b.next=104;
  const first=openOrder(b,'Iced latte','1.25',now-75000,'MANGO27');
  openOrder(b,'Iced latte','1.25',now-64000,'PEACH38');
  const rows=kind==='twins'?[sampleRow(b,first,'noMemo',now-10000)]:
    [sampleRow(b,first,'match',now-28000),sampleRow(b,first,'match',now-10000)];
  if(kind==='rush'){
    const r=rows[1];r.transaction.hash=r.transaction_hash=String(104).padStart(62,'0')+'f2';
    r.id='104-f2';r.transaction.ledger+=3;
  }
  recordScan(b,{rows,complete:true},now);
  return b;
}
export function exerciseRow(b,a){
  if(!b.demo)throw Error('Practice data is disabled.');
  const o=b.orders.find(o=>o.id===(a.target??a.choices[0]));
  if(!o)throw Error('No matching example.');
  const row=sampleRow(b,o,a.tag==='none'?'noMemo':'match',a.at);
  row.transaction_hash=row.transaction.hash=a.hash;row.transaction.ledger=a.ledger;row.id=a.op;
  return row;
}
