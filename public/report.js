export function status(o,now=Date.now()){
  return o.status==='paid'?(o.payment?.method==='cashier'?'Cashier match':'Matched'):
    o.status==='closed'?'Unmatched':o.status==='void'?'Cancelled':
    o.until<now?'Expired':o.flag?'Review':'Waiting';
}
function tidy(v){
  let x=String(v??'');
  if(/^[\s\uFEFF]*[=+@\-]/.test(x))x="'"+x;
  return '"'+x.replaceAll('"','""')+'"';
}
export function exportRows(store,history=false){
  const mode=store.demo?'practice':'live';
  const iso=t=>new Date(t).toISOString();
  const data=history?
    [['mode','shift','ticket','checked UTC','result','transaction suffix','reason'],...store.events.map(e=>[mode,store.shift,e.id,iso(e.at),e.kind,e.reference,e.message])]:
    [['mode','shift','ticket','item','memo','created UTC','amount Pi','status','method','transaction','matched UTC','review flags'],
    ...store.orders.map(o=>[mode,store.shift,o.id,o.label,o.code,iso(o.created),o.amount,status(o),o.payment?.method||(o.payment?'memo':''),
      store.demo?'':o.payment?.hash,o.payment?iso(o.payment.at):'',store.exceptions.filter(e=>e.id===o.id).map(e=>e.kind).join(' ')])];
  return data.map(r=>r.map(tidy).join(',')).join('\r\n');
}
