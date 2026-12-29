export function status(o,now=Date.now()){
  return o.status==='paid'?(o.payment?.method==='cashier'?'Cashier match':'Matched'):
    o.status==='closed'?'Unmatched':o.status==='void'?'Cancelled':
    o.until<now?'Expired':o.flag?'Review':'Waiting';
}
// A report can stay open longer than the server's 30-second coverage window.
// Only downgrade a current live view. A closed shift carries its own snapshot.
export function withCoverage(store,failed=false,now=Date.now()){
  if(!store?.incoming||store.demo||store.shift!==store.current)return store;
  if(store.incoming.unknown&&store.incoming.review)return store;
  const last=store.lastScan;
  if(!failed&&Number.isFinite(last)&&last>0&&last<=now&&now-last<=30000)return store;
  return {...store,incoming:{...store.incoming,unknown:true,review:true}};
}
function tidy(v){
  let x=String(v??'');
  if(/^[\s\uFEFF]*[=+@\-]/.test(x))x="'"+x;
  return '"'+x.replaceAll('"','""')+'"';
}
export function exportRows(store,history=false){
  store=withCoverage(store);
  const mode=store.demo?'practice':'live';
  const iso=t=>new Date(t).toISOString();
  const data=history==='receipts'?
    [['mode','shift','shift review','observed Pi','unassigned Pi','receipt suffix','received UTC','amount Pi','decision','ticket'],
    ...[...store.orders.filter(o=>o.payment).map(o=>({...o.payment,amount:o.amount,id:o.id})),...store.incoming.unassigned].map(a=>
      [mode,store.shift,store.incoming.review?'NEEDS REVIEW':'Observed records accounted for',store.incoming.received,store.incoming.unassignedTotal,
        '…'+a.hash.slice(-8),iso(a.at),a.amount,a.method||'Unassigned · '+a.reason,a.id||''])]:
    history?
    [['mode','shift','ticket','checked UTC','result','transaction suffix','reason'],...store.events.map(e=>[mode,store.shift,e.id,iso(e.at),e.kind,e.reference,e.message])]:
    [['mode','shift','ticket','item','memo','created UTC','amount Pi','status','method','transaction','matched UTC','review flags'],
    ...store.orders.map(o=>[mode,store.shift,o.id,o.label,o.code,iso(o.created),o.amount,status(o),o.payment?.method||(o.payment?'memo':''),
      store.demo?'':o.payment?.hash,o.payment?iso(o.payment.at):'',store.exceptions.filter(e=>e.id===o.id).map(e=>e.kind).join(' ')])];
  if(store.incoming&&history!=='receipts')for(const [i,r] of data.entries())r.push(i===0?'shift review':store.incoming.review?'NEEDS REVIEW':'Observed records accounted for');
  if(history==='receipts'&&data.length===1)data.push([mode,store.shift,store.incoming.review?'NEEDS REVIEW':'No observed receipts',store.incoming.received,store.incoming.unassignedTotal,'','','','','']);
  return data.map(r=>r.map(tidy).join(',')).join('\r\n');
}
