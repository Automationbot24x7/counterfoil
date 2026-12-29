import {status,exportRows,withCoverage} from './report.js';
import {incomingView,shiftStrip} from './incoming.js';
import {publicView} from './counter.js';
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
let inboxOpen=false,receiptRow,trigger,checking=false,probeError='';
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
  if(inboxOpen&&['start','assign','read'].includes(action)){
    el('inbox-heading')?.focus({preventScroll:true});return;
  }
  const match=prior?.act&&[...app.querySelectorAll('button')].find(n=>n.dataset.act===prior.act&&n.dataset.id===prior.id&&n.dataset.ref===prior.ref);
  if(match)match.focus({preventScroll:true});
  else if(['create','check','simulate','confirm','void','setup','close','reset'].includes(action))app.querySelector('.verdict,h1')?.focus({preventScroll:true});
}
async function request(action,extra={},target=mode){
  if(busy){if(action!=='scan')notify('A check is running. Please try again in a moment.');return}
  busy=true;const prior=document.activeElement?.dataset;
  if(modal.open&&modal.querySelector('[type="submit"]'))modal.querySelector('[type="submit"]').disabled=true;
  try{
    // An exercise ends with its first shift. The empty next shift accepts no sales.
    if(action==='read'&&(target==='rush'||target==='twins'))extra={shift:1};
    let state;
    try{
      state=await post({version:store?.version,id:selected,mode:target,action,...extra});
    }catch(error){
      // Another tab can advance the till while polling. Reload once, without
      // retrying a sale, assignment or any other cashier decision.
      if(action!=='scan'||!error.message.startsWith('The till changed.'))throw error;
      state=await post({mode:target,action:'read'});
    }
    if(state.setup){show('setup');return}
    checking=false;receiptRow=undefined;
    if(mode!==target){report=false;selected=undefined;mode=target;inboxOpen=!!state.exercise}
    if(action==='start'){inboxOpen=true;report=false}
    if(['reset','close','setup'].includes(action)){report=!!state.exercise;inboxOpen=false;selected=undefined}
    if(action==='create')selected=state.result.id;
    if(!state.orders.some(o=>o.id===selected))selected=state.orders[0]?.id;
    const incoming=state.result?.message;
    const was=store?.orders.filter(o=>o.status==='paid').length;
    const outstanding=store?.incoming?.unassigned?.length;
    const unverified=action==='read'&&scanError&&!state.demo&&state.shift===state.current&&
      state.shift===store?.shift&&state.lastScan<=store.lastScan;
    store=withCoverage(state,unverified);fault='';if(!unverified)scanError='';
    if(action!=='scan')modal.close();
    render();
    if(incoming&&(action!=='scan'||!state.repeated))say(incoming+' Matched total '+store.total+' Pi.');
    else if(action==='scan'&&state.paid>was)say('New match. Total '+store.total+' Pi.');
    else if(action==='scan'&&state.incoming.unassigned.length>outstanding)say('Incoming payment needs review.');
    if(action==='assign')say('Cashier match recorded for #'+extra.id+'. Total '+store.total+' Pi.');
    if(action==='create'&&!store.demo)queueMicrotask(scan);
    focusAfter(action,prior);
    if(['create','reset','close','setup','start','assign'].includes(action))window.scrollTo({top:0});
    return true;
  }catch(err){
    const msg=err.name==='TimeoutError'?'Check timed out. Review your wallet and try again.':err instanceof TypeError?'Cannot reach this local till. Verification paused.':err.message;
    if(target==='live'&&(action==='scan'||action==='read'))store=withCoverage(store,true);
    if((modal.open||receiptRow)&&el('error'))el('error').textContent=msg;
    else if(action==='scan'){if(scanError!==msg)say(msg);scanError=msg;render()}
    else {fault=msg;render();say(msg)}
    if(!store)app.innerHTML='<h2>Local till unavailable</h2>'+btn('refresh','Retry');
  }finally{
    busy=false;
    if(modal.open&&modal.querySelector('[type="submit"]'))modal.querySelector('[type="submit"]').disabled=false;
  }
}
function header(){
  if(inboxOpen&&!report)return '';
  return `<section class="intro shopfront">${store.demo?'<img src="/shop.svg" alt="" class="building">':''}<div><div class="shop"><h1 tabindex="-1">${esc(store.name)}</h1></div>
  <div class="context"><span class="mode ${store.demo?'practice':'live'}"><span></span>${store.demo?'Practice till':'Read-only Mainnet'}</span>
  ${store.demo?'Simulated payments':esc(store.wallet.slice(0,7))+'…'+esc(store.wallet.slice(-6))}</div></div>
  <div class="actions">${store.exercise?btn('again',icon('replay')+'Replay case','text'):store.demo?btn('reset',icon('replay')+'Restart demo','text'):btn('wallet',icon('store')+'Shop address','text')}
  ${report?btn('back',icon('back')+(store.exercise?'Incoming':'Counter'),'outline'):btn('new',icon('plus',20)+'New sale','solid')}</div></section>`;
}
const product=o=>store.demo?({'Iced latte':'cup','Cardamom bun':'bun','Filter coffee':'filter'})[o.label]:null;
function ledger(){
  const open=store.orders.filter(isOpen).length;
  const flags=store.exceptions.length;
  const items=store.orders.map(o=>{
    const paired=current()?.flag?.usedBy===o.id;
    const pic=/bun|cake|bread/i.test(o.label)?'cake':/coffee|tea|latte/i.test(o.label)?'coffee':'receipt';
    return `<button class="sale${o.id===selected?' selected':''}${paired?' paired':''}" data-act="select" data-id="${o.id}" aria-pressed="${o.id===selected}">
     <span class="product ${pic}">${typeof product(o)==='string'?'<img alt="" src="/'+product(o)+'.svg">':icon(pic,20)}</span><span class="item">${esc(o.label)}<small>#${o.id} &nbsp;·&nbsp; ${time(o.created)}${paired?' &nbsp;·&nbsp; Original':''}</small></span>${pill(o)}${coin(o.amount)}</button>`;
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
    body=manual?(o.payment.selectedMemo?'The cashier selected this transfer after a separate check.':'No public memo. The cashier confirmed the receipt.'):store.demo?'One receipt, one sale. No Pi moved.':'Destination, amount, time and memo agree.';
    extra=btn('details','Receipt details'+icon('arrow',15),'text small');
  }else if(!isOpen(o)){
    title=status(o);body=store.demo?'Restart the demo or open another ticket.':'Review your wallet separately before taking action.';
  }else if(o.flag){
    title=({reused:'Receipt already used',wrong:'Wrong destination',amount:'Amount mismatch',noMemo:'Wallet check needed',multiple:'Multiple possible matches',memo:'Memo mismatch',time:'Outside ticket window'})[o.flag.kind]||'Review this payment';
    body=o.flag.message;
    if(o.candidate)extra=btn('confirm','Compare receipt'+icon('arrow',16),'text');
    else if(o.original)extra=btn('compare','Compare tickets'+icon('arrow',16),'text small');
    else if(store.incoming.unassigned.some(r=>r.choices.includes(o.id)))extra=btn('inbox','Review incoming'+icon('arrow',16),'text small');
  }else{
    title='Waiting for payment';
    const ready=store.incoming.unassigned.filter(r=>r.choices.includes(o.id));
    if(ready.length){
      title='Payment needs review';state='warn';
      body=ready.length===1?'One incoming payment could fit. Check the transfer before assigning.':ready.length+' payments could fit this ticket. Check before assigning.';
      extra=btn('inbox','Review incoming'+icon('arrow'),'text');
    }else body=store.demo?'Try a receipt below. Only a match changes the total.':'Ask for the memo if supported. Otherwise review Incoming.';
  }
  return `<div class="verdict ${state}" tabindex="-1"><span class="seal">${icon(({ok:'tick',manual:'shield',wait:'clock',warn:'warn',muted:'x'})[state],21)}</span><div><strong>${esc(title)}</strong><p>${esc(body)}</p>${extra}</div></div>`;
}
function ticket(o){
  if(!o)return `<section class="paper empty"><img width="54" alt="" src="/mark.svg"><h2>Ready for the first sale</h2><p>Each ticket gets a unique payment memo.</p>${btn('new',icon('plus')+'New sale','solid')}</section>`;
  const active=isOpen(o);
  const picture=typeof product(o)==='string'?'<img class="cup" alt="" src="/'+product(o)+'.svg">':'';
  let choices='';
  if(active&&store.demo)choices=`<section class="sandbox"><div class="sectionline"><h3>Try a receipt</h3><span>Simulation</span></div>
    <div class="choices">${btn('reused',icon('replay')+'Reuse a receipt')}${btn('noMemo',icon('memo')+'No memo')}${btn('match',icon('tick')+'Correct payment','solid')}
    </div><div class="more">${btn('wrong','Wrong shop','text small')}${btn('amount','Wrong amount','text small')}${btn('void','Cancel ticket','text small cancel')}</div></section>`;
  else if(active)choices=`<section class="sandbox"><h3>${scanError?'Verification paused':store.lastScan?'Last checked at '+time(store.lastScan):'Waiting for a ledger check'}</h3>
    ${note('Automatic checks require the exact public memo. A missing match never proves nonpayment.')}
    <div class="more">${btn('check',icon('receipt')+'Check transaction ID','solid')}${btn('void','Cancel ticket','text small cancel')}</div></section>`;
  else choices=`<div class="more aftersale">${btn('repeat',icon('plus')+'Sell another','outline')}${btn('report','View shift report'+icon('arrow'),'text')}</div>`;
  return `<div class="focus"><div class="roll"><article class="paper ticket ${tone(o)}" tabindex="-1">
    <div class="t-head"><span class="ticketid">${icon('receipt',18)}Ticket #${o.id}</span>${pill(o)}</div>
    <div class="hero"><div><div class="amount">${coin(o.amount)}</div><div class="subject">${esc(o.label)}</div></div>${picture}</div><div class="tear"></div>
    <div class="memo"><div><span class="over">Ticket memo</span><strong>${esc(o.code)}</strong></div>
    ${active?btn('copy',icon('copy',16)+'Copy','outline compact'):''}
    <div class="right"><span class="over">${o.payment?'Received':active?'Valid until':'Issued'}</span><strong>${time(o.payment?.at??(active?o.until:o.created))}</strong></div></div>
    ${!store.demo&&active?'<div class="address">To '+esc(store.wallet.slice(0,8))+'…'+esc(store.wallet.slice(-8))+' '+btn('wallet','Verify address','text small')+'</div>':''}
    ${verdict(o)}</article></div>${choices}</div>`;
}
function reportView(){
  const s=store;
  const history=s.events.map(ev=>`<li><span class="eventstatus">${time(ev.at)} · #${ev.id}</span><span>${esc(ev.message)}${ev.reference&&!s.demo?'<small>…'+esc(ev.reference)+'</small>':''}</span></li>`).join('');
  return `<section class="paper sheet">
  <div class="section"><div><span class="over">${s.shift===s.current?'Current':'Closed'} shift</span><h2>Shift ${String(s.shift).padStart(2,'0')}</h2></div>
    <div class="pager">${s.shift>1?btn('prev',icon('back')+'Earlier'):''}${!s.exercise&&s.shift<s.current?btn('next','Later'+icon('arrow')):''}</div></div>
  <div class="totals"><div>Matched total · ${s.paid} / ${s.orders.length}<h2>${coin(s.total)}</h2></div><div>Memo matches · ${s.paid-s.manual}<h2>${coin(s.memoTotal)}</h2></div><div>Cashier matches · ${s.manual}<h2>${coin(s.manualTotal)}</h2></div><div>Flagged checks<h2>${s.exceptions.length}</h2></div></div>
  ${shiftStrip(s,s.current!==s.shift)}
  <div class="reportgrid"><div><div class="sectionline"><h3>Tickets</h3>${btn('export',icon('download',16)+'Sales CSV','text small')}</div>
  ${s.orders.map(o=>`<div class="line"><span class="item">${esc(o.label)}<small>#${o.id} · ${time(o.created)} · ${esc(o.code)}</small></span>${pill(o)}${coin(o.amount)}</div>`).join('')||note('No sales yet.')}</div>
  <div><div class="sectionline"><h3>Receipt checks</h3>${btn('audit',icon('download',16)+'Checks CSV','text small')}</div>
  <ul class="history">${history||'<li>No checks recorded for this shift.</li>'}</ul></div></div>
  <div class="bottom">${note('Only matched tickets count toward the total. Your wallet balance is separate.')}${s.current===s.shift&&s.orders.length?btn('close','Close shift','solid'):''}</div></section>`;
}
function render(){
  if(!store)return;
  store=withCoverage(store);
  el('counter').setAttribute('aria-current',report||inboxOpen||checking?'false':'page');
  el('inbox').setAttribute('aria-current',inboxOpen&&!checking?'page':'false');
  const n=store.incoming.unassigned.length;
  el('inbox').innerHTML='Incoming'+(n&&store.current===store.shift?' <span class="count">'+n+'</span>':'');
  el('report').setAttribute('aria-current',report&&!checking?'page':'false');
  el('network').setAttribute('aria-current',checking?'page':'false');
  el('switch').textContent=store.demo?'Open live till':'Practice till';
  el('switch').hidden=el('network').hidden=!store.mainnet;
  if(checking){app.innerHTML=publicView(probeResult,previousLedger,probeBusy,probeError,icon);return}
  const warn=fault||scanError||(store.skew&&store.shift===store.current?'Matching paused. Check the computer clock.':store.partial&&!report?'Matching paused. Some transfers may be outside the 200-record window. Check the full transaction ID.':'');
  const prompt=store.demo?`<button class="exercise-link" data-act="rush">${icon('replay',16)}<span>Replay the lunch rush</span>${icon('arrow',16)}</button>`:
    n?btn('inbox','Review '+n+' incoming payment'+(n===1?'':'s')+icon('arrow'),'solid wide'):'';
  const recovered=!store.demo&&store.recovered?note('Restored history. Compare receipts since the backup on '+clock(store.recovered)+' with your wallet. Later payments may be missing.','caution'):'';
  app.innerHTML=header()+recovered+(warn?'<div class="alert">'+note(warn)+btn('refresh','Refresh','text')+'</div>':'')+
   (report?reportView():inboxOpen?incomingView(store,receiptRow):'<div class="columns"><div class="sales-column">'+ledger()+prompt+'</div>'+ticket(current())+'</div>');
}
function receiptInfo(p){
  return `<div class="proof"><div>Ledger <b>${p.ledger}</b></div><div>Received <b>${clock(p.at)}</b></div></div>`+
    (store.demo?note('Simulated receipt. No Pi moved.'):'<span class="over">Transaction ID</span><p class="break">'+esc(p.hash)+'</p><span class="over">Operation ID</span><p class="break">'+esc(p.op)+'</p>');
}
function show(what){
  const order=current();
  let title='',content='',submit='';
  if(!modal.open)trigger=document.activeElement;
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
      (others.length?note('Other open tickets have the same amount. Check '+others.map(t=>'#'+t.id).join(', ')+' before assigning.','caution')+'<label class="ack"><input type="checkbox" name="choice" value="'+order.id+'" required><span>I compared all same-price tickets and chose #'+order.id+'.</span></label>':'')+
      note('No public memo links this transfer to a sale. Anyone can see a public transaction ID. If there is any doubt, leave this ticket open.')+
      '<label class="ack"><input type="checkbox" name="ack" value="yes" required><span>'+(store.demo?'Simulate checking the receipt in my wallet for #':'I checked the full transaction in my own wallet and independently confirmed it belongs to #')+order.id+'.</span></label>';
  }else if(what==='void'){
    title='Cancel ticket #'+order.id+'?';submit='Cancel ticket';content=note('This stops matching. It cannot cancel a payment on the network.');
  }else if(what==='close'){
    title='Close shift '+store.shift+'?';submit='Close and start next shift';
    const a=withCoverage(store,!!scanError).incoming;
    content=note('This archives the shift. Later payments cannot be matched to archived tickets. Check the receiving wallet first.')+
      (a.review?`<p class="note caution">${a.unassignedTotal} Pi unassigned · ${a.pending.length} unmatched ticket${a.pending.length===1?'':'s'}. ${a.gap||a.skew||a.unknown?'Coverage is incomplete.':''}</p>
        <label class="ack"><input type="checkbox" name="review" value="yes" required><span>Close with a Needs review warning in the report and exports.</span></label>`:'');
  }else if(what==='reset'){
    title='Restart the demo?';submit='Restart demo';content=note('This clears only the practice history. Live records stay untouched.');
  }else if(what==='wallet'){
    title='Receiving address';content='<p class="break">'+esc(store.wallet)+'</p>'+btn('copyAddress','Copy address')+note('Compare all characters with your wallet before requesting payment.')+
      '<h3 class="backup-title">Protect receipt history</h3>'+note('Save a private copy of the live till, including its address, sales and receipt identifiers. Store it securely. Restore only on an empty till using the installation guide.')+btn('backup',icon('download')+'Save private backup','outline wide');
  }else if(what==='details'){
    title=(store.demo?'Practice receipt':'Receipt')+' #'+order.id;
    content='<h2>'+coin(order.amount)+'</h2><p>'+esc(order.label)+' · '+(order.payment.method==='cashier'?(order.payment.selectedMemo?'Cashier selected from incoming receipts':'Cashier match without a public memo'):'Memo '+esc(order.code))+'</p>'+receiptInfo(order.payment);
  }else{
    title='How it works';content='<p><b>Start with Incoming.</b> In the lunch rush, both transfers name #104. Check a payment and its ticket independently. Only the verified sale should count. Try the second case with no memo, or select Counter for ordinary sales.</p><p><b>For a real shop</b>, enter a public receiving address. Keep the counter open. A successful direct Pi payment must match the shop, amount, time and unique ticket memo for automatic credit.</p><p><b>No memo?</b> Review the transfer in Incoming, compare the full ID with your receiving wallet and independently confirm the sale. If needed, paste the transaction ID under Counter. A public ID cannot identify a payer.</p><p><b>One private computer per shop.</b> Keep remote access off. Back up the live till under Shop address. History is local to this installation.</p>';
  }
  modal.innerHTML=`<div class="modalhead"><h2 id="title">${esc(title)}</h2>${btn('dismiss',icon('x',21),'text','aria-label="Dismiss"')}</div><form data-form="${what}">${content}<div id="error" role="alert"></div>${submit?'<button type="submit" class="solid wide">'+submit+'</button>':''}</form>`;
  if(!modal.open)modal.showModal();
  else modal.querySelector('button[aria-label="Dismiss"]')?.focus({preventScroll:true});
  modal.scrollTop=0;
}
async function diagnostic(){
  if(probeBusy)return;
  probeBusy=true;probeError='';render();say('Checking the public ledger.');
  try{
    const p=await post({mode,action:'probe'});
    previousLedger=probeResult?.ledger;probeResult=p;
    if(checking)say('Read ledger '+p.ledger+'. '+p.lookups+' verified transaction lookups.');
  }catch(e){
    probeError=e.name==='TimeoutError'?'The read timed out. Please retry.':'Cannot verify this sample. Please check your connection and try again.';
    if(checking)say(probeError);
  }finally{
    probeBusy=false;if(checking){render();app.querySelector('[data-act="runMain"]')?.focus({preventScroll:true})}
  }
}
function dismissReceipt(){
  const key=receiptRow?.hash;
  receiptRow=undefined;render();[...app.querySelectorAll('.arrival')].find(n=>n.dataset.ref===key)?.focus({preventScroll:true});
}
app.addEventListener('submit',async e=>{
  if(e.target.id!=='assign-form')return;
  e.preventDefault();if(busy||!receiptRow)return;
  const data=Object.fromEntries(new FormData(e.target));data.id=Number(data.choice);
  const submit=e.target.querySelector('[type=submit]');
  submit.disabled=true;
  try{await request('assign',data)}finally{submit.disabled=false}
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&receiptRow&&!busy&&!modal.open)dismissReceipt()});
async function download(history){
  // Retrieve the same shift even if another tab closed it since it was shown.
  if(!store.demo&&store.shift===store.current&&!await request('read',{shift:store.shift}))return;
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\uFEFF'+exportRows(store,history)],{type:'text/csv;charset=utf-8'}));
  a.download='counterfoil-'+mode+'-'+store.shift+'-'+(history==='receipts'?'receipts':history?'checks':'sales')+'.csv';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
async function backup(b){
  b.disabled=true;
  try{
    const record=await post({mode:'live',action:'backup',version:store.version});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify(record)],{type:'application/json'}));
    link.download='counterfoil-private-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1500);
    b.textContent='Backup requested · check downloads';
  }catch(err){if(el('error'))el('error').textContent=err.message}
  finally{b.disabled=false}
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;
  if(!store){if(b.dataset.act==='refresh')request('read');return}
  const a=b.dataset.act||b.id;if(!a)return;
  if(a==='dismiss'){modal.close();return}
  if(a==='backup'&&mode==='live'){await backup(b);return}
  if(a==='help'){show('help');return}
  if(a==='network'||a==='backFromMain'){
    if(busy)return;checking=a==='network';receiptRow=undefined;render();window.scrollTo({top:0});
    app.querySelector('h1,#inbox-heading')?.focus({preventScroll:true});return;
  }
  if(a==='runMain'){await diagnostic();return}
  if(a==='drop'){if(!busy)dismissReceipt();return}
  if(a==='switch'){await request('read',{},store.demo?'live':'demo');return}
  if(a==='rush'||a==='twins'||a==='again'){
    await request('start',{},a==='again'?mode:a);return;
  }
  if(a==='exit'||(store.exercise&&a==='counter')){await request('read',{},'demo');return}
  if(a==='receipt'){
    if(busy){notify('Finishing a check. Try again in a moment.');return}
    receiptRow=store.incoming.unassigned[Number(b.dataset.row)];
    if(receiptRow){
      render();
      const box=el('review-title');box?.focus({preventScroll:true});
      if(window.innerWidth<=840)box?.scrollIntoView({block:'start',behavior:'instant'});
    }
    return;
  }
  if(a==='rescan'){await request('scan');return}
  if(a==='select'){
    selected=Number(b.dataset.id);render();
    if(window.innerWidth<780)document.querySelector('.ticket').scrollIntoView({block:'start'});
    else focusAfter(a,b.dataset);
    say('Ticket '+selected+'. '+status(current())+'. '+(current().flag?.message??''));return;
  }
  if(['match','wrong','reused','amount','noMemo'].includes(a)){await request('simulate',{kind:a});return}
  if(['report','counter','back','inbox'].includes(a)){
    if(busy){notify('Finishing a check. Try again in a moment.');return}
    report=a==='report';inboxOpen=a==='inbox'||(store.exercise&&!report);
    if(await request('read')&&mode==='live'&&(inboxOpen||report)&&store.orders.length)await request('scan');
    window.scrollTo({top:0});return;
  }
  if(a==='prev'||a==='next'){await request('read',{shift:store.shift+(a==='prev'?-1:1)});return}
  if(a==='export'||a==='audit'){await download(a==='audit');return}
  if(a==='receiptsCsv'){await download('receipts');return}
  if(a==='repeat'){
    show('new');const fields=modal.querySelector('form').elements;
    fields.namedItem('label').value=current().label;fields.namedItem('amount').value=current().amount;
    fields.namedItem('label').select();return
  }
  if(a==='refresh'){
    const archived=report&&store.shift<store.current;
    if(await request('read',archived?{shift:store.shift}:{})&&mode==='live'&&!archived&&store.orders.length)await request('scan');
    return;
  }
  if(a==='copy'||a==='copyAddress'){
    try{await navigator.clipboard.writeText(a==='copy'?current().code:store.wallet);if(a==='copy')notify('Memo copied');else b.textContent='Address copied'}
    catch{if(modal.open)el('error').textContent='Select and copy the text manually.';else notify('Select and copy the text manually.')}return;
  }
  if(busy&&!['wallet','details'].includes(a)){notify('A check is running. Please try again in a moment.');return}
  show(a);
});
modal.addEventListener('submit',e=>{
  e.preventDefault();const form=e.target;const action=form.dataset.form;
  const data=Object.fromEntries(new FormData(form));
  if(action==='confirm')data.hash=current()?.candidate?.hash;
  request(action==='new'?'create':action,data,action==='setup'?'live':mode).then(async()=>{
    if(action==='close'&&!modal.open&&store.exercise&&store.shift>1)await request('read',{shift:store.shift-1});
  });
});
modal.addEventListener('close',()=>{if(trigger?.isConnected)trigger.focus({preventScroll:true});trigger=null});
function scan(){
  if(!busy&&!checking&&!receiptRow&&mode==='live'&&!report&&!document.hidden&&!modal.open&&store?.orders.length&&(inboxOpen||store.orders.some(isOpen)))return request('scan');
}
function updateExpiry(){
  if(store&&!checking&&!receiptRow&&!modal.open&&!busy){
    if(withCoverage(store)!==store){render();return}
    if(report)return;
    const o=current();
    if(!inboxOpen&&o&&document.querySelector('.ticket .pill')?.textContent.trim()!==status(o))render();
    else if(store.orders.some(x=>x.status==='waiting'&&x.until<Date.now()&&x.until>Date.now()-1200))render();
  }
}
await request('read',{},'rush');
if(store?.exercise&&(store.current>1||store.orders.every(o=>o.until<Date.now())))await request('start',{},'rush');
setInterval(scan,10000);setInterval(updateExpiry,1000);
document.addEventListener('visibilitychange',async()=>{
  if(document.hidden)return;
  updateExpiry();
  if(mode!=='live'||busy||checking||receiptRow||modal.open)return;
  const archived=report&&store.shift<store.current;
  if(!await request('read',archived?{shift:store.shift}:{})||document.hidden||archived)return;
  if(report&&store.orders.length)await request('scan');
  else await scan();
});
