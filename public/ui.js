import {status,exportRows} from './report.js';
const el=id=>document.getElementById(id);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dt=(t,opts)=>new Date(t).toLocaleString('en-GB',opts);
const time=t=>dt(t,{hour:'2-digit',minute:'2-digit'});
const clock=t=>dt(t,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const iconPaths={
  replay:'M3 4v6h6 M4 10a8.5 8.5 0 1 1 1 8',
  plus:'M12 5v14M5 12h14',tick:'m5 12 4 4L19 6',
  network:'M2 12h5l3-8 4 16 3-8h5',
  arrow:'M4 12h15m-6-6 6 6-6 6',
  copy:'M8 8h12v13H8zM4 16H3V3h12v2', x:'m6 6 12 12M18 6 6 18',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  warn:'M12 3 2 21h20ZM12 10v4m0 3v.5', back:'M20 12H4m6-6-6 6 6 6',
  shield:'M12 2 4 5v7q0 6 8 10 8-4 8-10V5ZM8.5 12l2 2 5-5',
  store:'M4 10v10h16V10M3 10l2-7h14l2 7q-2 3-5 0-4 3-8 0-2 3-5 0ZM9 20v-6h6v6',
  receipt:'M5 3h14v18l-4-2-3 2-3-2-4 2ZM9 8h6m-6 5h4',
  cash:'M3 5h18v14H3ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  bolt:'M13 2 4 14h7l-1 8 10-13h-8Z',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  coffee:'M3 9h14v5q0 5-5 5H8q-5 0-5-5ZM17 10h2a3 3 0 1 1 0 6h-2M7 3v2m5-2v2',
  cake:'M3 11h18v9H3ZM3 11l15-8 3 8M3 15h18',
  memo:'M5 3h14v15H9l-4 4ZM9 8h6m-6 5h3',
  link:'m10 14 4-4m-5 0 5-5a4 4 0 1 1 6 6l-3 3m-2 0-5 5a4 4 0 0 1-6-6l3-3',
  pin:'M19 10q0 5-7 12-7-7-7-12a7 7 0 0 1 14 0Zm-5 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z'
};
const icon=(name,sz=17)=>`<svg class="ico" aria-hidden="true" width="${sz}" height="${sz}" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${iconPaths[name]}"/></svg>`;
let store, selected,report=false,mode='demo',busy=false,fault='',timer,probeBusy=false,scanError='',probeResult,previousLedger;
const app=el('app'),modal=el('modal');
el('network').innerHTML=icon('network',19)+'Check Mainnet';
const current=()=>store?.orders.find(x=>x.id===selected);
const tone=o=>({'Matched':'ok','Cashier match':'manual','Review':'warn','Waiting':'wait'}[status(o)]||'muted');
const coin=v=>'<span class="money">'+esc(v)+'<span class="unit"> Pi</span></span>';
const symbol=t=>icon(({ok:'tick',manual:'shield',warn:'warn',wait:'clock',muted:'x'})[t],14);
const pill=o=>`<span class="pill ${tone(o)}">${symbol(tone(o))}${status(o)}</span>`;
const btn=(act,title,cls='outline',attr='')=>`<button type="button" class="${cls}" data-act="${act}" ${attr}>${title}</button>`;
const note=(s,c='')=>`<p class="note ${c}">${esc(s)}</p>`;
const isOpen=o=>o?.status==='waiting'&&Date.now()<=o.until;
function notify(message){clearTimeout(timer);el('notice').textContent=message;timer=setTimeout(()=>el('notice').textContent='',2600)}
function say(message){el('reader').textContent=message}
async function post(data){
  const res=await fetch('/desk',{method:'POST',headers:{'Content-Type':'application/json','X-Local-Till':'1'},body:JSON.stringify(data),signal:AbortSignal.timeout(25000)});
  const state=await res.json();if(!res.ok)throw Error(state.error||'Unable to connect.');
  return state;
}
function focusAfter(action,prior){
  const match=prior?.act&&[...app.querySelectorAll('button')].find(n=>n.dataset.act===prior.act&&n.dataset.id===prior.id);
  if(match)match.focus({preventScroll:true});
  else if(['create','check','simulate','confirm','void','setup','close','reset'].includes(action))app.querySelector('.verdict,h1')?.focus({preventScroll:true});
}
async function request(action,extra={},target=mode){
  if(busy){if(action!=='scan')notify('A check is running. Please try again in a moment.');return}
  busy=true;const prior=document.activeElement?.dataset;
  if(modal.open&&modal.querySelector('[type="submit"]'))modal.querySelector('[type="submit"]').disabled=true;
  try{
    const state=await post({version:store?.version,id:selected,mode:target,action,...extra});
    if(state.setup){show('setup');return}
    if(mode!==target){report=false;selected=undefined;mode=target}
    if(['reset','close','setup'].includes(action)){report=false;selected=undefined}
    if(action==='create')selected=state.result.id;
    if(!state.orders.some(o=>o.id===selected))selected=state.orders[0]?.id;
    const incoming=state.result?.message;
    const was=store?.orders.filter(o=>o.status==='paid').length;
    store=state;fault='';scanError='';
    if(action!=='scan')modal.close();
    render();
    if(incoming)say(incoming+' Matched total '+store.total+' Pi.');
    else if(action==='scan'&&state.paid>was)say('New match. Total '+store.total+' Pi.');
    if(action==='create'&&!store.demo)queueMicrotask(scan);
    focusAfter(action,prior);
    if(['create','reset','close','setup'].includes(action))window.scrollTo({top:0});
  }catch(err){
    const msg=err.name==='TimeoutError'?'Check timed out. Review your wallet and try again.':err instanceof TypeError?'Cannot reach this local till. Verification paused.':err.message;
    if(modal.open&&el('error'))el('error').textContent=msg;
    else if(action==='scan'){scanError=msg;render();say(msg)}
    else {fault=msg;render();say(msg)}
    if(!store)app.innerHTML='<h2>Local till unavailable</h2>'+btn('refresh','Retry');
  }finally{
    busy=false;
    if(modal.open&&modal.querySelector('[type="submit"]'))modal.querySelector('[type="submit"]').disabled=false;
  }
}
function header(){
  return `<section class="intro"><div><div class="shop"><h1 tabindex="-1">${esc(store.name)}</h1></div>
  <div class="context"><span class="mode ${store.demo?'practice':'live'}"><span></span>${store.demo?'Practice till':'Read-only Mainnet'}</span>
  ${store.demo?'Simulated payments':esc(store.wallet.slice(0,7))+'…'+esc(store.wallet.slice(-6))}</div></div>
  <div class="actions">${store.demo?btn('reset',icon('replay')+'Restart demo','text'):btn('wallet',icon('store')+'Shop address','text')}
  ${report?btn('back',icon('back')+'Counter','solid'):btn('new',icon('plus',20)+'New sale','solid')}</div></section>`;
}
function ledger(){
  const open=store.orders.filter(isOpen).length;
  const flags=store.exceptions.length;
  const items=store.orders.map(o=>{
    const paired=current()?.flag?.usedBy===o.id;
    const pic=/bun|cake|bread/i.test(o.label)?'cake':/coffee|tea|latte/i.test(o.label)?'coffee':'receipt';
    return `<button class="sale${o.id===selected?' selected':''}${paired?' paired':''}" data-act="select" data-id="${o.id}" aria-pressed="${o.id===selected}">
     <span class="product ${pic}">${icon(pic,20)}</span><span class="item">${esc(o.label)}<small>#${o.id} &nbsp;·&nbsp; ${time(o.created)}${paired?' &nbsp;·&nbsp; Original':''}</small></span>${pill(o)}${coin(o.amount)}</button>`;
  }).join('');
  return `<section class="paper list" aria-label="Sales">
    <div class="section"><div><div class="over">Shift ${String(store.shift).padStart(2,'0')}</div><h2>Sales</h2></div>
    <div class="right"><div class="over">Matched total</div><h2>${coin(store.total)}</h2></div></div>
    <div class="stats"><span>${store.paid} matched</span><i></i><span>${open} open</span><i></i><span>${flags} flagged check${flags===1?'':'s'}</span></div>
    ${items?'<div class="orders">'+items+'</div>':'<p class="empty">Your first ticket will appear here.</p>'}
    <div class="bottom">${btn('report','View shift report'+icon('arrow'),'text')}${btn('refresh',icon('replay')+'Refresh','text small')}</div>
  </section>`;
}
function verdict(o){
  const manual=o.payment?.method==='cashier',paid=o.status==='paid';
  let title,body,extra='',state=tone(o);
  if(paid){
    title=manual?'Assigned by cashier':store.demo?'Simulated match':'Payment matched';
    body=manual?'No public memo. The cashier confirmed the receipt.':store.demo?'One receipt, one sale. No Pi moved.':'Destination, amount, time and memo agree.';
    extra=btn('details','Receipt details'+icon('arrow',15),'text small');
  }else if(!isOpen(o)){
    title=status(o);body=store.demo?'Restart the demo or open another ticket.':'Review your wallet separately before taking action.';
  }else if(o.flag){
    title=({reused:'Receipt already used',wrong:'Wrong destination',amount:'Amount mismatch',noMemo:'Wallet check needed',multiple:'Multiple possible matches',memo:'Memo mismatch',time:'Outside ticket window'})[o.flag.kind]||'Review this payment';
    body=o.flag.message;
    if(o.candidate)extra=btn('confirm','Compare receipt'+icon('arrow',16),'text');
    else if(o.original)extra=btn('compare','Compare tickets'+icon('arrow',16),'text small');
  }else{
    title='Waiting for payment';
    body=store.demo?'Try a receipt below. Only a match changes the total.':'Ask for the memo if supported. Otherwise check the transaction ID.';
  }
  return `<div class="verdict ${state}" tabindex="-1"><span class="seal">${icon(({ok:'tick',manual:'shield',wait:'clock',warn:'warn',muted:'x'})[state],21)}</span><div><strong>${esc(title)}</strong><p>${esc(body)}</p>${extra}</div></div>`;
}
function ticket(o){
  if(!o)return `<section class="paper empty"><img width="54" alt="" src="/mark.svg"><h2>Ready for the first sale</h2><p>Each ticket gets a unique payment memo.</p>${btn('new',icon('plus')+'New sale','solid')}</section>`;
  const active=isOpen(o);
  const picture=store.demo&&/latte/i.test(o.label)?'<img class="cup" alt="" src="/cup.svg">':'';
  let choices='';
  if(active&&store.demo)choices=`<section class="sandbox"><div class="sectionline"><h3>Try a receipt</h3><span>Simulation</span></div>
    <div class="choices">${btn('reused',icon('replay')+'Reuse a receipt')}${btn('noMemo',icon('memo')+'No memo')}${btn('match',icon('tick')+'Correct payment','solid')}
    </div><div class="more">${btn('wrong','Wrong shop','text small')}${btn('amount','Wrong amount','text small')}${btn('void','Cancel ticket','text small cancel')}</div></section>`;
  else if(active)choices=`<section class="sandbox"><h3>${scanError?'Verification paused':store.lastScan?'Last checked at '+time(store.lastScan):'Waiting for a ledger check'}</h3>
    ${note('Automatic checks require the exact public memo. A missing match never proves nonpayment.')}
    <div class="more">${btn('check',icon('receipt')+'Check transaction ID','solid')}${btn('void','Cancel ticket','text small cancel')}</div></section>`;
  else choices=`<div class="more aftersale">${btn('repeat',icon('plus')+'Sell another','outline')}${btn('report','View shift report'+icon('arrow'),'text')}</div>`;
  return `<div class="focus"><article class="paper ticket ${tone(o)}" tabindex="-1">
    <div class="t-head"><span class="ticketid">${icon('receipt',18)}Ticket #${o.id}</span>${pill(o)}</div>
    <div class="hero"><div><div class="amount">${coin(o.amount)}</div><div class="subject">${esc(o.label)}</div></div>${picture}</div><div class="tear"></div>
    <div class="memo"><div><span class="over">Ticket memo</span><strong>${esc(o.code)}</strong></div>
    ${active?btn('copy',icon('copy',16)+'Copy','outline compact'):''}
    <div class="right"><span class="over">${o.payment?'Received':active?'Valid until':'Issued'}</span><strong>${time(o.payment?.at??(active?o.until:o.created))}</strong></div></div>
    ${!store.demo&&active?'<div class="address">To '+esc(store.wallet.slice(0,8))+'…'+esc(store.wallet.slice(-8))+' '+btn('wallet','Verify address','text small')+'</div>':''}
    ${verdict(o)}</article>${choices}</div>`;
}
function reportView(){
  const s=store;
  const history=s.events.map(ev=>`<li><span class="eventstatus">${time(ev.at)} · #${ev.id}</span><span>${esc(ev.message)}${ev.reference&&!s.demo?'<small>…'+esc(ev.reference)+'</small>':''}</span></li>`).join('');
  return `<section class="paper sheet">
  <div class="section"><div><span class="over">${s.shift===s.current?'Current':'Closed'} shift</span><h2>Shift ${String(s.shift).padStart(2,'0')}</h2></div>
    <div class="pager">${s.shift>1?btn('prev',icon('back')+'Earlier'):''}${s.shift<s.current?btn('next','Later'+icon('arrow')):''}</div></div>
  <div class="totals"><div>Matched total · ${s.paid} / ${s.orders.length}<h2>${coin(s.total)}</h2></div><div>Memo matches · ${s.paid-s.manual}<h2>${coin(s.memoTotal)}</h2></div><div>Cashier matches · ${s.manual}<h2>${coin(s.manualTotal)}</h2></div><div>Flagged checks<h2>${s.exceptions.length}</h2></div></div>
  <div class="reportgrid"><div><div class="sectionline"><h3>Tickets</h3>${btn('export',icon('download',16)+'Sales CSV','text small')}</div>
  ${s.orders.map(o=>`<div class="line"><span class="item">${esc(o.label)}<small>#${o.id} · ${time(o.created)} · ${esc(o.code)}</small></span>${pill(o)}${coin(o.amount)}</div>`).join('')||note('No sales yet.')}</div>
  <div><div class="sectionline"><h3>Receipt checks</h3>${btn('audit',icon('download',16)+'Checks CSV','text small')}</div>
  <ul class="history">${history||'<li>No checks recorded for this shift.</li>'}</ul></div></div>
  <div class="bottom">${note('Only matched tickets count toward the total. Your wallet balance is separate.')}${s.current===s.shift&&s.orders.length?btn('close','Close shift','solid'):''}</div></section>`;
}
function render(){
  if(!store)return;
  el('counter').setAttribute('aria-current',report?'false':'page');
  el('report').setAttribute('aria-current',report?'page':'false');
  el('switch').textContent=store.demo?'Open live till':'Practice till';
  el('switch').hidden=el('network').hidden=!store.mainnet;
  const warn=fault||scanError||(store.partial&&!report?'Busy wallet. Some transfers may be outside the 200-record window. Use a transaction ID.':'');
  app.innerHTML=header()+(warn?'<div class="alert">'+note(warn)+btn('refresh','Refresh','text')+'</div>':'')+
   (report?reportView():'<div class="columns">'+ledger()+ticket(current())+'</div>');
}
function receiptInfo(p){
  return `<div class="proof"><div>Ledger <b>${p.ledger}</b></div><div>Received <b>${clock(p.at)}</b></div></div>`+
    (store.demo?note('Simulated receipt. No Pi moved.'):'<span class="over">Transaction ID</span><p class="break">'+esc(p.hash)+'</p><span class="over">Operation ID</span><p class="break">'+esc(p.op)+'</p>');
}
function networkResult(){
  const d=probeResult;
  if(!d)return '';
  const delta=d.observed-d.closed,stale=delta>120000||delta< -30000;
  return `<div class="liveproof"><div class="proofhead">${icon(stale?'warn':'network',20)} ${stale?'Check the network time':'Mainnet response received'}</div>
    <div class="ledgertitle">Ledger ${d.ledger.toLocaleString('en-US')}</div><p>Closed ${new Date(d.closed).toISOString().slice(11,19)} UTC · ${new Date(d.closed).toISOString().slice(0,10)}</p>
    ${previousLedger?'<p>Previous read · '+previousLedger.toLocaleString('en-US')+(previousLedger===d.ledger?' · No new ledger yet':'')+'</p>':''}</div>
    <div class="proof"><div>Public records sampled<b>${d.sample}</b></div><div>Direct Pi payments<b>${d.direct}</b></div><div>Of these, no public memo<b>${d.noMemo}</b></div></div>
    ${note(d.checked?'A separate transaction lookup confirmed one public payment.':'No eligible transfer appeared in this sample. Try again.')}
    ${d.tests?btn('receiptTests',icon('shield',19)+'See three receipt tests'+icon('arrow'),'outline wide testlink'):note('No suitable memo-free payment in this sample. Try another read.')}
    ${note('No sales changed or customer identifiers saved.','subtle')}`;
}
function show(what){
  const order=current();
  let title='',content='',submit='';
  if(what==='setup'){
    title='Set up a live till';submit='Check address and open';
    content='<p>Use one private computer for this shop. Counterfoil can read the public ledger. It cannot sign a transfer.</p><label>Shop name<input name="name" maxlength="48" required placeholder="Corner Coffee" autofocus></label><label>Public Pi receiving address<input name="wallet" required pattern="G[A-Z2-7]{55}" minlength="56" maxlength="56" placeholder="G…" autocomplete="off" spellcheck="false"></label>'+note('Enter only your receiving address. It goes to the Pi Mainnet API. Never enter a wallet secret or passphrase. The shop address is fixed for this installation.');
  }else if(what==='new'){
    title='New sale';submit='Create ticket';
    content='<label>Item<input name="label" maxlength="50" placeholder="Iced latte" required autofocus></label><label>Amount in Pi<input name="amount" inputmode="decimal" maxlength="20" placeholder="1.25" required></label>'+note((store.demo?'Practice ticket. ':'')+'The ticket stays open for 30 minutes. Ask for the exact public memo if the wallet supports it. Otherwise use the receipt ID.');
  }else if(what==='compare'&&order?.original){
    const a=order.original;
    title='One receipt, two tickets';
    content=`<div class="pair"><div><span class="over">First match</span><h3>#${a.id}</h3><p>${esc(a.label)}</p>${coin(a.amount)}
      <small>Shift ${a.shift} · ${clock(a.at)}</small><b>${icon('tick',15)} Counted</b></div>
      <div><span class="over">Second check</span><h3>#${order.id}</h3><p>${esc(order.label)}</p>${coin(order.amount)}
      <small>Shift ${order.shift} · ${clock(order.created)}</small><b>${icon('warn',15)} Still open</b></div></div>
      <div class="sumline"><span>Shift total unchanged</span>${coin(store.total)}</div>
      ${note('The transaction ID on this receipt is already linked to #'+a.id+'. Check for a different transfer before taking action.')}
      ${btn('dismiss','Back to ticket #'+order.id,'solid wide')}`;
  }else if(what==='check'){
    title='Check transaction ID';submit='Look up on Mainnet';
    content='<label>Transaction ID<input name="hash" required autocomplete="off" spellcheck="false" placeholder="Paste the full 64-character ID" pattern="[a-fA-F0-9]{64}" maxlength="64" autofocus></label>'+note('Checks the destination, amount, ledger time, memo and previous use. A public ID cannot identify a customer.');
  }else if(what==='confirm'&&order?.candidate){
    title='Compare receipt #'+order.id;submit='Assign to #'+order.id;
    const others=store.orders.filter(t=>t.id!==order.id&&t.amount===order.amount&&isOpen(t));
    content='<h2>'+coin(order.amount)+'</h2>'+receiptInfo(order.candidate)+
      (others.length?note('Other open tickets have the same amount. Check '+others.map(t=>'#'+t.id).join(', ')+' before assigning.','caution'):'')+
      note('No public memo links this transfer to a sale. Anyone can see a public transaction ID. If there is any doubt, leave this ticket open.')+
      '<label class="ack"><input type="checkbox" name="ack" value="yes" required><span>'+(store.demo?'Simulate checking the receipt in my wallet for #':'I checked the full transaction in my own wallet and independently confirmed it belongs to #')+order.id+'.</span></label>';
  }else if(what==='void'){
    title='Cancel ticket #'+order.id+'?';submit='Cancel ticket';content=note('This stops matching. It cannot cancel a payment on the network.');
  }else if(what==='close'){
    title='Close shift '+store.shift+'?';submit='Close and start next shift';content=note('This archives all tickets, including open ones. Later payments cannot be matched to archived tickets. Check your wallet first.');
  }else if(what==='reset'){
    title='Restart the demo?';submit='Restart demo';content=note('This clears only the practice history. Live records stay untouched.');
  }else if(what==='wallet'){
    title='Receiving address';content='<p class="break">'+esc(store.wallet)+'</p>'+btn('copyAddress','Copy address')+note('Compare all characters with your wallet before requesting payment.');
  }else if(what==='details'){
    title=(store.demo?'Practice receipt':'Receipt')+' #'+order.id;
    content='<h2>'+coin(order.amount)+'</h2><p>'+esc(order.label)+' · '+(order.payment.method==='cashier'?'Cashier match without a public memo':'Memo '+esc(order.code))+'</p>'+receiptInfo(order.payment);
  }else if(what==='receiptTests'&&probeResult?.tests){
    const d=probeResult;
    title='One real transfer, three tests';
    const names={reused:'Duplicate blocked',noMemo:'Held for review',amount:'Amount mismatch'};
    content=`<div class="proofid">${icon('network',17)} Public Mainnet data · Ledger read ${d.ledger.toLocaleString('en-US')}</div>
    <p>The till compared a real payment without a memo against temporary test tickets. No shop data is involved.</p>
    <ol class="tests">
    <li><span>1</span><div>Same price and destination<b>${names[d.tests.unassigned]}</b></div></li>
    <li><span>2</span><div>Ticket costs 0.0000001 Pi more<b>${names[d.tests.price]}</b></div></li>
    <li><span>3</span><div>Same receipt in the next shift<b>${names[d.tests.replay]}</b></div></li></ol>
    ${note('Test 3 simulates a cashier assigning the receipt in the first shift. The test tickets are discarded. No Pi moved.','subtle')}
    ${btn('results','Back to network check','solid wide')}`;
  }else if(what==='network'){
    title='Check Pi Mainnet';submit=probeResult?'Check again':'Run live check';
    content=(probeResult?networkResult():'<p>Read the latest ledger and check one public payment. Test the receipt matcher on temporary tickets when a memo-free payment is available.</p>'+note('This sends read-only requests to api.mainnet.minepi.com. No shop address, wallet or sale is needed.'));
  }else{
    title='How it works';content='<p><b>Try the same receipt twice.</b> Tickets #102 and #104 are both 1.25 Pi. Select #104, reuse the receipt, then try a correct payment. Watch the matched total.</p><p><b>For a real shop</b> enter a public receiving address. Keep the counter open. Every ten seconds it checks up to 200 recent records. A single, successful direct Pi payment must match the receiving address, exact amount, time and unique ticket memo.</p><p><b>No memo?</b> Check the full transaction ID, then compare it with your wallet and independently confirm the sale. Never use a public ID to identify a payer. Resolve uncertainty before asking for another payment.</p><p>One private installation per receiving address. Anyone with access to this local server can view the records.</p>';
  }
  modal.innerHTML=`<div class="modalhead"><h2 id="title">${esc(title)}</h2>${btn('dismiss',icon('x',21),'text','aria-label="Dismiss"')}</div><form data-form="${what}">${content}<div id="error" role="alert"></div>${submit?'<button type="submit" class="solid wide">'+submit+'</button>':''}</form>`;
  if(!modal.open)modal.showModal();
}
async function diagnostic(){
  if(probeBusy)return;
  probeBusy=true;
  const control=modal.querySelector('[type="submit"]');
  control.disabled=true;control.textContent='Checking the public ledger…';el('error').textContent='';
  try{
    previousLedger=probeResult?.ledger;
    probeResult=await post({mode,action:'probe'});
    if(modal.open&&modal.querySelector('form')?.dataset.form==='network'){
      show('network');say('Mainnet returned ledger '+probeResult.ledger);
      modal.querySelector('[type="submit"]').focus({preventScroll:true});
    }
  }catch(e){
    probeResult=null;
    if(modal.open&&modal.querySelector('form')?.dataset.form==='network'){
      show('network');el('error').textContent=e.name==='TimeoutError'?'The read timed out. Please retry.':e.message;
    }
  }finally{probeBusy=false}
}
function download(history){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\uFEFF'+exportRows(store,history)],{type:'text/csv;charset=utf-8'}));
  a.download='counterfoil-'+mode+'-'+store.shift+'-'+(history?'checks':'sales')+'.csv';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;
  if(!store){if(b.dataset.act==='refresh')request('read');return}
  const a=b.dataset.act||b.id;if(!a)return;
  if(a==='dismiss'){modal.close();return}
  if(a==='help'||a==='network'){if(a==='network'){probeResult=null;previousLedger=null}show(a);return}
  if(a==='results'){show('network');return}
  if(a==='switch'){await request('read',{},store.demo?'live':'demo');return}
  if(a==='select'){
    selected=Number(b.dataset.id);render();
    if(window.innerWidth<780)document.querySelector('.ticket').scrollIntoView({block:'start'});
    else focusAfter(a,b.dataset);
    say('Ticket '+selected+'. '+status(current())+'. '+(current().flag?.message??''));return;
  }
  if(['match','wrong','reused','amount','noMemo'].includes(a)){await request('simulate',{kind:a});return}
  if(['report','counter','back'].includes(a)){
    if(busy){notify('Finishing a check. Try again in a moment.');return}
    report=a==='report';await request('read');window.scrollTo({top:0});return;
  }
  if(a==='prev'||a==='next'){await request('read',{shift:store.shift+(a==='prev'?-1:1)});return}
  if(a==='export'||a==='audit'){download(a==='audit');return}
  if(a==='repeat'){
    show('new');const fields=modal.querySelector('form').elements;
    fields.namedItem('label').value=current().label;fields.namedItem('amount').value=current().amount;
    fields.namedItem('label').select();return
  }
  if(a==='refresh'){await request('read');return}
  if(a==='copy'||a==='copyAddress'){
    try{await navigator.clipboard.writeText(a==='copy'?current().code:store.wallet);if(a==='copy')notify('Memo copied');else b.textContent='Address copied'}
    catch{if(modal.open)el('error').textContent='Select and copy the text manually.';else notify('Select and copy the text manually.')}return;
  }
  if(busy&&!['wallet','details'].includes(a)){notify('A check is running. Please try again in a moment.');return}
  show(a);
});
modal.addEventListener('submit',e=>{
  e.preventDefault();const form=e.target;const action=form.dataset.form;
  if(action==='network'){diagnostic();return}
  const data=Object.fromEntries(new FormData(form));
  if(action==='confirm')data.hash=current()?.candidate?.hash;
  request(action==='new'?'create':action,data,action==='setup'?'live':mode);
});
function scan(){
  if(!busy&&mode==='live'&&!report&&!document.hidden&&!modal.open&&store?.orders.some(isOpen))request('scan');
}
function updateExpiry(){
  if(store&&!modal.open&&!busy&&!report){
    const o=current();
    if(o&&document.querySelector('.ticket .pill')?.textContent.trim()!==status(o))render();
    else if(store.orders.some(x=>x.status==='waiting'&&x.until<Date.now()&&x.until>Date.now()-1200))render();
  }
}
await request('read');setInterval(scan,10000);setInterval(updateExpiry,1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){updateExpiry();scan()}});
