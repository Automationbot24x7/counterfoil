import {randomInt,randomUUID} from 'node:crypto';
const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const makeCode = () => Array.from({length:7},()=>letters[randomInt(letters.length)]).join('');
export function units(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,11})(\.\d{1,7})?$/.test(value)) throw Error('Use a positive Pi amount with at most 7 decimal places.');
  const [whole, part=''] = value.split('.');
  const n = BigInt(whole)*10000000n+BigInt(part.padEnd(7,'0'));
  if (n<=0n || n>9223372036854775807n) throw Error('Amount is outside the supported range.');
  return n;
}
export function format(value){
  return (value/10000000n)+'.'+String(value%10000000n).padStart(7,'0').replace(/0{1,5}$/,'').padEnd(2,'0');
}
export const lifetime = 30 * 60000;
// Mainnet commonly returns UTC whole seconds. If the feed provides a more
// precise timestamp, do not round it back into an earlier ticket window.
export function receiptTime(value){
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|\+00:00)$/.test(value))return NaN;
  const t=Date.parse(value);
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,19)===value.slice(0,19)?t:NaN;
}
export const onOrAfter=(at,start)=>at>=(at%1000===0?Math.floor(start/1000)*1000:start);
export function createDesk(name, wallet, demo=false, now=Date.now()) {
  return {name,wallet,demo,shift:1,opened:now,orders:[],exceptions:[],events:[],next:1,version:randomUUID(),lastScan:null};
}
export function openOrder(book,label,amount,now=Date.now(),code=makeCode()){
  const clean=String(label??'').trim();
  if (!clean || clean.length>50 || /[\x00-\x1f]/.test(clean)) throw Error('Add a short item name, up to 50 characters.');
  if (book.orders.some(o=>o.code===code)) throw Error('Please create a fresh code.');
  const row={id:book.next++,shift:book.shift,code,label:clean,amount:format(units(amount)),created:now,until:now+lifetime,status:'waiting'};
  book.orders.unshift(row);
  return row;
}
export function validateRows(rows,book,order,now=Date.now()){
  if (!Array.isArray(rows)) throw Error('Could not read the ledger response.');
  if (order.status!=='waiting') return ['closed','This ticket is no longer open.'];
  if (now>order.until) return ['expired','Ticket expired. Check your wallet before creating another.'];
  if (!rows.length) return ['missing','No matching transfer found yet.'];
  if (rows.some(r=>!r || r.transaction_successful!==true || r.transaction?.successful!==true)) return ['failed','The ledger did not confirm a successful transaction.'];
  const native=rows.filter(r=>r.type==='payment' && r.asset_type==='native');
  if (!native.length) return ['unsupported','No direct native Pi payment in this transaction.'];
  const incoming=native.filter(r=>r.to===book.wallet&&r.from&&r.from!==book.wallet);
  if (!incoming.length) return ['wrong','This payment did not come from another wallet to this shop.'];
  const spent=book.orders.find(o=>o.payment&&incoming.some(r=>o.payment.hash===r.transaction_hash));
  if(spent) return ['reused','Ticket #'+spent.id+' already used this transfer. Shift total unchanged.',null,spent.id];
  if(new Set(incoming.map(r=>r.transaction_hash)).size>1)return ['multiple','Multiple transfers use this memo. Check each one in Incoming.'];
  if (rows.length!==1||incoming.length!==1||incoming[0].transaction.operation_count!==1) return ['multiple','Multiple operations. Review the transfer in your wallet.'];
  const r=incoming[0];
  if (typeof r.transaction_hash!=='string'||!/^[a-f0-9]{64}$/.test(r.transaction_hash)||r.transaction?.hash!==r.transaction_hash||!r.id) return ['invalid','Incomplete transaction data.'];
  const time=receiptTime(r.created_at);
  if (!Number.isFinite(time)||!onOrAfter(time,order.created)||time>order.until||time>now+30000) return ['time','Payment is outside this ticket’s time window.'];
  let received;
  try{received=units(r.amount)}catch{return ['invalid','The ledger amount is missing or invalid.']}
  if(received!==units(order.amount)) return ['amount','Received '+format(received)+' Pi. Expected '+order.amount+' Pi. Check the difference.'];
  if(!Number.isSafeInteger(r.transaction.ledger)||r.transaction.ledger<1)return ['invalid','Ledger information is missing.'];
  // A receipt observed before a shift boundary stays with its original report,
  // even when the next shift opened during the very same ledger second.
  const seen=book.arrivals?.find(a=>a.hash===r.transaction_hash);
  if(seen){
    if(seen.shift!==order.shift)return ['time','This receipt belongs to an earlier shift. Review the original report.'];
    const none=r.transaction.memo_type==='none'&&!r.transaction.memo;
    const target=r.transaction.memo_type==='text'?book.orders.find(o=>o.code===r.transaction.memo)?.id:undefined;
    if(seen.op!==String(r.id)||seen.at!==time||seen.ledger!==r.transaction.ledger||
       seen.amount!==format(received)||seen.target!==target||none!==(seen.tag==='none'))
      return ['invalid','This receipt differs from the first observation. Check the receiving wallet.'];
  }
  if(r.transaction.memo_type==='none' && !r.transaction.memo)
    return ['noMemo','No public memo. Compare the full transaction ID in your own wallet and confirm which sale it belongs to.',r];
  if (r.transaction.memo_type!=='text'||r.transaction.memo!==order.code) return ['memo','No matching text memo for '+order.code+'. Check the original receipt.'];
  return ['paid','Confirmed for this wallet, memo and amount.',r];
}
export function reconcile(book,order,rows,now=Date.now(),source='lookup'){
  let [kind,message,row,usedBy]=validateRows(rows,book,order,now);
  const manual=source==='confirm'||source==='choose';
  if(source==='choose'){
    if(kind!=='paid')throw Error('This receipt changed. Check it again before assigning.');
    message='Receipt selected by the cashier after a separate check.';
  }
  if(source==='confirm'){
    if(kind!=='noMemo'||!order.candidate||row.transaction_hash!==order.candidate.hash||
       String(row.id)!==order.candidate.op||row.transaction.ledger!==order.candidate.ledger||
       Date.parse(row.created_at)!==order.candidate.at){
      throw Error('This receipt changed. Check it again before confirming.');
    }
    kind='paid';message='Assigned by the cashier after a wallet check.';
  }
  const hash=rows[0]?.transaction_hash;
  const reference=typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash)?hash.slice(-8):'';
  const proof=row&&{hash:row.transaction_hash,op:String(row.id),at:Date.parse(row.created_at),ledger:row.transaction.ledger};
  if(order.status==='waiting' && !['closed','expired'].includes(kind)) delete order.candidate;
  if(kind==='paid') {
    order.status='paid';
    order.payment={...proof,method:manual?'cashier':'memo',...(source==='choose'?{selectedMemo:true}:{})};
    delete order.flag;
    for(const other of book.orders)if(other.candidate?.hash===row.transaction_hash){
      delete other.candidate;
      other.flag={kind:'reused',usedBy:order.id,message:'Ticket #'+order.id+' already used this transfer. Shift total unchanged.'};
    }
  }else if(order.status==='waiting' && !['missing','closed','expired'].includes(kind)){
    order.flag={kind,message,usedBy,reference};
    if(kind==='noMemo')order.candidate=proof;
    const key=order.id+':'+kind+':'+reference;
    if(!book.exceptions.some(e=>e.key===key))book.exceptions.unshift({key,id:order.id,shift:order.shift,kind,message,at:now});
  }
  if(!['closed','expired','missing'].includes(kind)){
    book.events??=[];
    const event={id:order.id,shift:order.shift,at:now,kind:manual?'cashier':kind,reference,message,usedBy};
    if(source!=='scan'||!book.events.some(e=>e.id===order.id&&e.reference===reference&&e.kind===kind))book.events.unshift(event);
  }
  return {kind,message,id:order.id};
}
export function sampleRow(b,o,kind,at=Date.now()){
  if(!b.demo)throw Error('Examples are only available in the practice till.');
  const suffix=({noMemo:'ed',amount:'aa',wrong:'ee',match:'dc'})[kind]??'dc';
  const hash=String(o.id).padStart(62,'0')+suffix;
  return {id:String(o.id)+'-'+suffix,transaction_hash:hash,transaction_successful:true,created_at:new Date(at).toISOString(),type:'payment',asset_type:'native',from:'example-buyer',to:kind==='wrong'?'another-shop':b.wallet,
    amount:kind==='amount'?format(units(o.amount)+1000000n):o.amount,
    transaction:{successful:true,hash,operation_count:1,memo_type:kind==='noMemo'?'none':'text',memo:kind==='noMemo'?undefined:o.code,ledger:28795000+o.id}};
}
export function practice(now=Date.now()){
  const b=createDesk('Monsoon Coffee','example-shop',true,now-46*60000);
  b.next=101;
  for(const [item,amount,start,code] of [['Filter coffee','0.8',38,'COF442X'],['Iced latte','1.25',21,'LAK27WY'],['Cardamom bun','0.65',12,'BUN58PA']]){
    const t=now-start*60000;
    const o=openOrder(b,item,amount,t,code);
    reconcile(b,o,[sampleRow(b,o,'match',t+10000)],t+15000);
  }
  openOrder(b,'Iced latte','1.25',now,'MANGO27');
  return b;
}
export function finish(b,now=Date.now()){
  if(!b.orders.some(o=>o.shift===b.shift))throw Error('No tickets in this shift.');
  for(const o of b.orders) if(o.status==='waiting'){o.status='closed';delete o.candidate}
  b.shift++;b.opened=now;b.lastScan=null;b.partial=false;b.gap=false;b.skew=false;delete b.scanStart;
}
export function summary(b,shift=b.shift){
  const orders=b.orders.filter(o=>o.shift===shift);
  const paid=orders.filter(o=>o.status==='paid');
  const cashier=paid.filter(o=>o.payment?.method==='cashier');
  const sum=items=>items.reduce((s,o)=>s+units(o.amount),0n);
  const total=sum(paid),manualTotal=sum(cashier);
  return {shift,orders,paid:paid.length,manual:cashier.length,manualTotal:format(manualTotal),memoTotal:format(total-manualTotal),
    total:format(total),exceptions:b.exceptions.filter(e=>e.shift===shift),
    events:(b.events??[]).filter(e=>e.shift===shift)};
}

// A disposable test of the same matching function used at the counter. No shop
// database handle is available here. No transaction is signed or sent.
export function publicReceiptChecks(operation){
  if(operation?.transaction?.memo_type!=='none'||operation.transaction.memo)return null;
  const at=Date.parse(operation.created_at);
  if(!Number.isFinite(at))return null;
  const amount=units(operation.amount);
  if(amount===9223372036854775807n)return null;
  const sample=createDesk('Temporary check',operation.to,false,at-10000);
  const baseline=openOrder(sample,'Matching price',operation.amount,at-5000);
  const first=reconcile(sample,baseline,[operation],at+1000);
  const different=openOrder(sample,'Different price',format(amount+1n),at-5000);
  const second=reconcile(sample,different,[operation],at+1000);
  if(first.kind!=='noMemo'||second.kind!=='amount'||summary(sample).paid!==0)
    throw Error('The receipt check returned an unexpected verdict. No sales changed.');
  // Exercise the actual cashier branch in RAM to set up the duplicate case.
  // This is an explicitly simulated decision, never an assertion about a sale.
  const assigned=reconcile(sample,baseline,[operation],at+1000,'confirm');
  finish(sample,at+2000);
  const next=openOrder(sample,'Already assigned',operation.amount,at+3000);
  const third=reconcile(sample,next,[operation],at+4000);
  if(assigned.kind!=='paid'||third.kind!=='reused'||next.flag?.usedBy!==baseline.id||
     summary(sample).paid!==0||summary(sample,1).paid!==1)
    throw Error('Duplicate check incomplete. No sales changed.');
  return {unassigned:first.kind,price:second.kind,replay:third.kind,acrossShifts:true};
}

// Positive and negative controls on an observed text memo. The expected memo is
// deliberately copied AFTER receipt, never presented as a real shop checkout.
export function publicMemoChecks(operation){
  const memo=operation?.transaction?.memo;
  if(operation?.transaction?.memo_type!=='text'||typeof memo!=='string'||!memo.trim()||memo.length>128)return null;
  const at=Date.parse(operation.created_at);
  if(!Number.isFinite(at))return null;
  const b=createDesk('Temporary check',operation.to,false,at-10000);
  const altered=(memo.startsWith('X')?'Z':'X')+memo.slice(1);
  const wrong=openOrder(b,'Edited expectation',operation.amount,at-5000,altered);
  const exact=openOrder(b,'Copied expectation',operation.amount,at-5000,memo);
  const miss=reconcile(b,wrong,[operation],at+1000);
  const hit=reconcile(b,exact,[operation],at+1100);
  finish(b,at+1200);
  const next=openOrder(b,'Reuse check',operation.amount,at+1300,memo+'?');
  const again=reconcile(b,next,[operation],at+1400);
  if(miss.kind!=='memo'||hit.kind!=='paid'||again.kind!=='reused'||summary(b,1).paid!==1||summary(b).paid!==0)
    throw Error('The public memo control did not complete. No shop records changed.');
  return {different:miss.kind,exact:hit.kind,replay:again.kind};
}
