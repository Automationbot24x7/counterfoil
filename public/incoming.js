// Presentation only. Eligibility, rechecks and posting are decided by the local service.
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const amount=n=>`<b class="money">${escape(n)}<span class="unit"> Pi</span></b>`;
const time=at=>new Date(at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const tail=a=>escape(a.hash.slice(-8).toUpperCase());
const suffix=a=>'…'+tail(a);
const ticketList=ids=>ids.map(id=>'#'+id).join(', ');
function amberNote(s){
  const a=s.incoming;
  if(a.skew)return ['Check the computer clock','Its time differs from the network. Matching is paused.'];
  if(a.gap||a.unknown&&!s.demo)return ['Incomplete view','Read Incoming again or compare the receiving wallet separately.'];
  if(a.equal&&a.targets.length&&a.unassigned.length&&a.pending.length){
    const target=a.targets[0];
    const other=a.pending.filter(id=>!a.targets.includes(id));
    const known=a.unassigned.filter(r=>r.target===target).length+(s.orders.find(o=>o.id===target)?.payment?1:0);
    if(other.length)return [known===2?'Two payments. One ticket.':'Payments need review.',`${known===2?'Both':known} payments carry the memo for #${target}. ${ticketList(other)} ${other.length===1?'still needs a receipt.':'still need receipts.'}`];
  }
  if(a.unassigned.length){
    const r=a.unassigned.find(r=>r.choices.length>1);
    if(r)return ['Same price. Which ticket?',`${r.choices.length} tickets fit this payment. It has no public memo. Verify the sale before choosing.`];
    return ['Review incoming payments','Only verified links count as sales. Keep uncertain receipts separate.'];
  }
  if(a.pending.length)return ['Open tickets remain','Check the receiving wallet before asking for another payment.'];
  return ['All observed payments accounted for','Each counted receipt is linked to one sale on this installation.'];
}
export function shiftStrip(s,archived=false){
  const a=s.incoming,problem=a.review;
  return `<div class="shiftstrip ${problem?'amber':''}"><div><strong>${problem?'Needs review':'No open exceptions'}</strong>
    <span>${amount(a.unassignedTotal)} unassigned · ${a.pending.length} unmatched ticket${a.pending.length===1?'':'s'}${a.gap||a.skew||a.unknown?' · Incomplete coverage':''}</span></div>
    <div>${archived?'':'<button data-act="inbox" class="text">View incoming →</button>'}<button data-act="receiptsCsv" class="text">Receipts CSV</button></div></div>`;
}
function diagram(s){
  const a=s.incoming;
  if(!a.equal||a.seen!==2||s.orders.length!==2||a.targets.length!==1||!a.unassigned.length)return '';
  const id=a.targets.find(v=>a.unassigned.some(r=>r.target===v));
  const target=s.orders.find(o=>o.id===id);
  const other=s.orders.find(o=>o.id!==id&&!a.targets.includes(o.id)&&o.status==='waiting');
  if(!target||!other||target.amount!==other.amount)return '';
  const rows=[...(target.payment?[{...target.payment,amount:target.amount,linked:true}]:[]),...a.unassigned.filter(x=>x.target===id)];
  if(rows.length!==2)return '';
  return `<div class="wiring" role="img" aria-label="Both incoming payments carry the memo for ticket ${target.id}. Ticket ${other.id} has none.">
   <div class="wirecol"><div class="wire-cap">Incoming payments</div>${rows.map((r,i)=>`<div class="stub ${r.linked?'bound':'attention'}">
   <small>${r.linked?'✓ Assigned':'Payment '+(i+1)} · ${time(r.at)}</small><strong>${amount(r.amount)}</strong><span>${escape(target.code)}</span></div>`).join('')}</div>
   <div class="threads"><svg aria-hidden="true" viewBox="0 0 120 180" preserveAspectRatio="none">
     <path class="${target.payment?'done':''}" d="M0 41 H120"/><path d="M0 139 C60 139 50 41 120 41"/>
     <path class="absent" d="M71 139 H120"/>
   </svg><span class="junction"></span><span class="gap"></span></div>
   <div class="wirecol"><div class="wire-cap">Shop tickets</div>${[target,other].map((o,i)=>`<div class="stub docket ${o.payment?'bound':i?'loose':'attention'}">
    <div><small>Ticket #${o.id}</small><strong>${escape(o.code)}</strong><span>${i?'No receipt':o.payment?'One counted':'Two payments'}</span></div>${s.demo&&o.label==='Iced latte'?'<img src="/cup.svg" alt="">':''}</div>`).join('')}</div>
  </div>`;
}
function slip(s,item){
  const a=s.incoming,can=i=>i.choices.length&&!s.partial&&!s.skew;
  if(item){
    const f=arrivalForm(s,item);
    return `<div class="review-slip"><div class="sectionline"><h3 id="review-title" tabindex="-1">${f.title}</h3><button class="text" data-act="drop">Back</button></div>
     <form id="assign-form">${f.body}<div id="error" role="alert"></div>
     ${f.submit?`<button type="submit" class="solid wide">${f.submit}</button>`:'<button type="button" class="outline wide" data-act="drop">Keep separate</button>'}</form></div>`;
  }
  const count=a.unassigned.length;
  const first=a.unassigned.findIndex(can);
  return `<div class="slip-lead"><div class="over">Shift ${String(s.shift).padStart(2,'0')} · ${s.demo?'Practice':'Live'}</div>
    <div class="sectionline"><h3>Unassigned${count>0?' ('+count+')':''}</h3>${amount(a.unassignedTotal)}</div></div>
    <div class="arrival-scroll">${a.unassigned.map((r,i)=>{
      const name=r.copies>1&&r.choices.length?'Payment '+(i+1):escape(r.reason);
      return `<button class="arrival" data-act="receipt" data-ref="${r.hash}" data-row="${i}">
        <span><strong>${name}</strong><small>${time(r.at)} · ${s.demo?'simulation':suffix(r)}</small>
        <small class="tiny-action">${r.choices.length>1?ticketList(r.choices)+' could fit':r.choices.length?r.tag==='none'?'#'+r.choices[0]+' could fit':'Memo for #'+r.choices[0]:'Keep separate'}</small></span>
        <span>${amount(r.amount)}<small>${can(r)?'Review':'Details'} →</small></span></button>`;
    }).join('')||`<p class="note">${a.gap||a.unknown||a.skew?'Coverage incomplete. Check the receiving wallet.':'Every receipt in this view has a ticket.'}</p>`}</div>
    ${first!==-1?`<button class="solid start-review" data-act="receipt" data-row="${first}" data-ref="${a.unassigned[first].hash}">${count>1?'Review payment '+(first+1):'Review payment'} <span>→</span></button>`:
      `<button data-act="${s.exercise==='rush'?'twins':s.exercise==='twins'&&s.mainnet?'network':'report'}" class="solid start-review">${s.exercise==='rush'?'Try without a memo':s.exercise==='twins'&&s.mainnet?'Check real Mainnet data':'View shift report'} <span>→</span></button>`}
    <p class="note after-review">${s.demo?'Simulation only. No Pi moves.':'Observed single-operation deposits only. Check your wallet separately.'}${s.lastScan&&!s.demo?' Checked '+time(s.lastScan)+'.':''}</p>`;
}
export function incomingView(s,item){
  const a=s.incoming,[title,message]=amberNote(s);
  const clash=diagram(s);
  const benefit=s.exercise==='rush'&&s.manual>0;
  const z=s.exercise;
  return `<section class="matching ${z?'example':'shop-match'}" aria-label="Incoming payments">
  <div class="in-heading">
   <div><div class="over place">${s.demo?'<span>Practice</span>':'<span>Live</span>'} ${escape(s.name)} · ${s.exercise==='twins'?'No memo':s.exercise?'Lunch rush':s.demo?'Simulated transfers':'Read-only Mainnet'}</div>
   <h1 id="inbox-heading" tabindex="-1">${benefit?'One counted. One held.':title}</h1>
   <p>${benefit?'#104 is matched. Keep the extra payment separate. #105 still needs a receipt.':escape(message)}</p></div>
   ${s.demo?'<img class="building" src="/shop.svg" alt="">':'<button class="outline" data-act="rescan">Check again</button>'}
  </div>
  <div class="workbench"><div class="book">
    <div class="balance"><div>Ordered${amount(a.ordered)}</div><span class="relation">${a.equal?'=':'·'}</span><div>Incoming${amount(a.received)}</div><div class="posted">Matched sales${amount(s.total)}</div></div>
    ${clash||`<div class="intake-orders"><div class="wire-cap">Tickets to check</div>${s.orders.filter(o=>a.pending.includes(o.id)).map(o=>`<div class="pending-row">${s.demo&&o.label==='Iced latte'?'<img class="mini" src="/cup.svg" alt="">':''}<span><b>#${o.id} · ${escape(o.label)}</b><small>${escape(o.code)} · ${time(o.created)}</small></span>${amount(o.amount)}</div>`).join('')||'<p class="note">No unmatched tickets in this shift.</p>'}</div>`}
    <div class="caption ${a.review?'issue':'clear'}"><span>${a.review?'!':'✓'}</span>${a.skew||a.gap||a.unknown?'Coverage incomplete. Review before closing.':clash?benefit?'One unassigned transfer remains in the shift report.':'The totals agree, but both transfers name the same ticket.':a.unassigned.length?'The cashier must verify the receipt and the sale separately.':a.pending.length?'A missing receipt alone cannot prove nonpayment.':'Each observed receipt counts once on this till.'}</div>
  </div>
  <div class="receipt-frame"><section class="intake-list" aria-label="Review transfers">${slip(s,item)}</section></div></div>
  <div class="case-nav">${s.exercise?`<button class="text" data-act="again">↻ Replay</button><button class="text" data-act="${z==='rush'?'twins':'rush'}">${z==='rush'?'No memo case':'Two payments case'} →</button>`:
     `<button class="text" data-act="back">← Back to counter</button>${s.demo?'<button class="text" data-act="rush">Try the lunch rush →</button>':''}`}
   <button class="text" data-act="report">View shift report →</button>
  </div></section>`;
}
export function arrivalForm(s,item){
  const canChoose=item.choices.length&&!s.skew&&!s.partial;
  const choices=item.choices.map(id=>s.orders.find(o=>o.id===id));
  return {
    title:item.choices.length>1?'Which ticket?':canChoose?'Review #'+choices[0]?.id:'Payment details',
    row:item,
    body:`<div class="arrival-value">${amount(item.amount)}<span>${time(item.at)} · ${suffix(item)}</span></div>
      <p>${escape(item.reason)}. ${s.demo?'This is a simulated receipt.':'A public transaction ID cannot identify the customer.'}</p>
      ${s.demo?'':`<details class="source-id"><summary>Full transaction ID · ledger ${item.ledger}</summary><p class="break">${escape(item.hash)}</p></details>`}
      ${canChoose?`<fieldset class="pick"><legend>${choices.length>1?'Same price. No ticket preselected.':'Confirm the ticket'}</legend>
      ${choices.map(o=>`<label>${choices.length>1?`<input type="radio" name="choice" value="${o.id}" required>`:`<input type="hidden" name="choice" value="${o.id}">`}<span><b>#${o.id} · ${escape(o.label)}</b><small>${escape(o.code)} · ${time(o.created)}</small></span>${amount(o.amount)}</label>`).join('')}</fieldset>
      <label class="ack"><input type="checkbox" name="ack" value="yes" required><span>${s.demo?'Simulate verifying this payment and the selected sale separately.':'I verified the full transfer in the receiving wallet and independently confirmed the sale.'}</span></label>
      <input type="hidden" name="hash" value="${item.hash}">`:
      '<p class="note caution">Keep this payment separate. Review the receiving wallet before taking action.</p>'}`,
    submit:canChoose?(choices.length>1?'Recheck and assign':'Recheck and assign to #'+choices[0].id):''
  };
}
