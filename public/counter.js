const comma=n=>n.toLocaleString('en-US');
const dt=t=>new Date(t).toISOString().slice(11,19)+' UTC';
const verdicts={
  reused:['Blocked','stop','×'],memo:['Refused','stop','×'],amount:['Mismatch','stop','≠'],
  noMemo:['Held for review','wait','…'],paid:['Matched','ok','✓']
};
function row(label,key){
  const [word,color,sign]=verdicts[key];
  return `<li><span>${label}</span><strong class="observed ${color}"><i>${sign}</i>${word}</strong></li>`;
}
function controls(d){
  const m=d.memoTests,n=d.tests;
  return `<div class="live-controls">
    <section>
      <div class="case-cap"><span>01</span>With a public memo</div>
      ${m?`<ul>${row('Copy the actual memo',m.exact)}${row('Change one character',m.different)}${row('Reuse in another shift',m.replay)}</ul>`:'<p>No usable text memo in this sample. Try another read.</p>'}
    </section>
    <section>
      <div class="case-cap"><span>02</span>Without a memo</div>
      ${n?`<ul>${row('Same price and address',n.unassigned)}${row('Price off by 0.0000001 Pi',n.price)}${row('Reuse after cashier check',n.replay)}</ul>`:'<p>No eligible memo-free payment in this sample. Try another read.</p>'}
    </section></div>`;
}
function ledgerTape(){
  return `<svg class="tape" viewBox="0 0 430 120" aria-hidden="true">
   <g stroke="currentColor" stroke-width="1.5" fill="none" stroke-dasharray="3 5">
     <path d="M5 20H413M5 60H413M5 100H413"/></g>
   <g fill="#fef7e8" stroke="#183c33" stroke-width="3">
     <path d="M35 27H125V94L119 88 113 94 107 88 101 94 95 88 89 94 83 88 77 94 71 88 65 94 59 88 53 94 47 88 41 94 35 88Z"/>
     <path d="M280 13H379V102L372 96 365 102 358 96 351 102 344 96 337 102 330 96 323 102 316 96 309 102 302 96 295 102 288 96 280 102Z"/>
     <path d="M51 42H110M51 54H84M51 65H96M295 30H365M295 42H338M295 53H365"/>
   </g>
   <path d="M127 59 H165L182 32 206 86 225 49 233 59H277" fill="none" stroke="#c94524" stroke-width="4" stroke-linejoin="round"/>
   <path d="M310 73l11 10 23-21" fill="none" stroke="#17614c" stroke-width="5"/>
   <g fill="#c94524"><circle cx="127" cy="59" r="5"/><circle cx="277" cy="59" r="5"/></g></svg>`;
}
export function publicView(d,prev,running,error,icon){
  const count=(d?.tests?3:0)+(d?.memoTests?3:0);
  const old=d&&(d.observed-d.closed>120000||d.observed-d.closed< -30000);
  const warning=error|| (old?'Check the clock. The sample time is outside the expected range.':'');
  const description=d?`${d.lookups} verified lookup${d.lookups===1?'':'s'} · ${count} tests on temporary tickets`:'Compare real Pi™ transfers with temporary tickets. No wallet required.';
  const lab=running?'Checking Mainnet…':d?'Check again':'Run live check';
  return `<section class="mainnet-view">
    <div class="intro"><div><div class="over">Public ledger · Read only</div>
    <h1 tabindex="-1">Check Pi Mainnet</h1><p>${description}</p></div>
    <button data-act="runMain" class="solid" ${running?'disabled':''}>${icon(running?'clock':'network',20)}${lab}</button></div>
    ${warning?`<p class="alert" role="alert">${warning}${error&&d?' The previous result is shown below.':''}</p>`:''}
    ${d?`<div class="evidence-bar"><div><div class="over">Ledger read · ${dt(d.closed)}</div><div class="ledger-n">${comma(d.ledger)}</div>
    <div class="previous">${prev?'Previous '+comma(prev)+(prev===d.ledger?' · unchanged':''):'Closed '+new Date(d.closed).toISOString().slice(0,10)}</div></div>
    <div><strong>${d.sample}</strong>Records sampled</div><div><strong>${d.direct}</strong>Direct payments</div><div><strong>${d.noMemo}</strong>Without a memo</div>
    </div>
    <div class="evidence-lede"><h2>${count===6?'Two transfers. Six checks.':count?'One transfer. Three checks.':'No suitable sample yet.'}</h2><p>${d.checked?'The public feed and transaction lookups agree.':'Try another read.'}</p></div>
    ${controls(d)}
    <div class="smallprint"><span>Tickets were built after the transfers. The cashier decision is simulated. No sales recorded or funds moved.</span>
    <button class="text" data-act="backFromMain">Back to the till ${icon('arrow',17)}</button></div>`:
    `<div class="paper learn"><div>${ledgerTape()}</div><div><div class="over">What happens when you run a check</div>
    <h2>Would this receipt pass?</h2><p>The till reads up to 100 public records, then verifies up to two transfers by transaction ID. Change the expected memo or price on a temporary ticket and see the result.</p>
    <p class="note">Only read-only requests to api.mainnet.minepi.com. No shop or wallet data is sent. The test tickets are discarded.</p>
    <button class="text" data-act="backFromMain">${icon('back')} Back to the till</button></div></div>`}
    </section>`;
}
