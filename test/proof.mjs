// Reproduce the counter decision without a wallet, a web server or an existing till.
import assert from 'node:assert/strict';
import {service} from '../service.mjs';
import {sampleRow} from '../desk.mjs';
import {probeMainnet} from '../network.mjs';
import {exportRows} from '../public/report.js';

const args=process.argv.slice(2);
const online=args.includes('--mainnet'),json=args.includes('--json');
const usage='node test/proof.mjs [--mainnet] [--json]';
const mode=online?'public-mainnet':'simulated-counter';

async function counter(){
  // A practice-only installation blocks the entire shop route, including mocks.
  // Isolate the fixture in this process and prohibit HTTP for its whole lifetime.
  // No app configuration, running server, data volume or public probe is changed.
  const previousFetch=globalThis.fetch,setting=process.env.MAINNET_ENABLED;
  let requested=false;
  globalThis.fetch=async()=>{requested=true;throw Error('Unexpected HTTP request in a simulation.')};
  try{
    if(setting==='off')process.env.MAINNET_ENABLED='fixture';
    const result=await simulatedShop();
    assert.equal(requested,false);
    return result;
  }finally{
    if(setting==='off')process.env.MAINNET_ENABLED=setting;
    globalThis.fetch=previousFetch;
  }
}

async function simulatedShop(){
  // Exercise the actual shop service, replacing only the network with invented data.
  const wallet='G'+'Q'.repeat(55);
  let rows=[],reads=0;
  const net={
    checkAddress:async w=>assert.equal(w,wallet),
    recent:async w=>{
      assert.equal(w,wallet);
      return {rows:structuredClone(rows),complete:true,serverTime:Date.now()};
    },
    lookup:async hash=>{
      reads++;
      return structuredClone(rows.filter(r=>r.transaction_hash===hash));
    }
  };
  const session=service(':memory:',net);
  let state;
  async function act(action,data={}){
    return state=await session.act({mode:'live',action,version:state?.version,...data});
  }
  try{
    await act('setup',{name:'Example counter',wallet});
    await act('create',{label:'Iced latte',amount:'1.25'});
    const first=state.orders[0];
    await act('create',{label:'Iced latte',amount:'1.25'});
    const second=state.orders[0];
    assert.notEqual(first.code,second.code);
    const a=sampleRow({wallet,demo:true},first,'match');
    const b=structuredClone(a);
    b.id='example-second';
    b.transaction_hash=b.transaction.hash='b'.repeat(64);
    rows=[a,b];

    const scan=await act('scan');
    const pending=scan.incoming;
    assert.equal(pending.ordered,'2.50');
    assert.equal(pending.received,pending.ordered);
    assert.equal(scan.paid,0);
    assert.equal(scan.total,'0.00');
    assert.equal(pending.unassigned.length,2);
    assert.deepEqual(pending.targets,[first.id]);
    for(const receipt of pending.unassigned)assert.deepEqual(receipt.choices,[first.id]);

    const selection={id:first.id,hash:a.transaction_hash,choice:String(first.id),ack:'yes'};
    await assert.rejects(act('assign',{...selection,id:second.id,choice:String(second.id)}),/receipt|ticket/i);
    await assert.rejects(act('assign',{...selection,ack:'no'}),/verify|ticket/i);
    const before=reads;
    const chosen=await act('assign',selection);
    assert.ok(reads>before);
    assert.equal(chosen.paid,1);
    assert.equal(chosen.total,'1.25');
    assert.equal(chosen.manualTotal,chosen.total);
    assert.equal(chosen.memoTotal,'0.00');
    assert.deepEqual(chosen.incoming.pending,[second.id]);
    assert.equal(chosen.incoming.unassignedTotal,'1.25');
    assert.equal(chosen.incoming.unassigned[0].hash,b.transaction_hash);
    assert.deepEqual(chosen.incoming.unassigned[0].choices,[]);
    await assert.rejects(act('close'),/unresolved|review/i);
    await act('close',{review:'yes'});
    await act('create',{label:'Iced latte',amount:'1.25'});
    const replay=await act('check',{id:state.orders[0].id,hash:a.transaction_hash});
    assert.equal(replay.result.kind,'reused');
    assert.equal(replay.orders[0].original.shift,1);
    assert.equal(replay.orders[0].original.id,first.id);
    assert.equal(replay.total,'0.00');
    const archive=await act('read',{shift:1});
    assert.equal(archive.incoming.review,true);
    assert.equal(archive.incoming.unassignedTotal,chosen.incoming.unassignedTotal);
    for(const type of [false,true,'receipts'])assert.match(exportRows(archive,type),/NEEDS REVIEW/);
    return {status:'pass',mode,network:false,simulated:true,
      scan:{ordered:pending.ordered,received:pending.received,credited:scan.total},
      afterCashier:{matched:chosen.manualTotal,unassigned:chosen.incoming.unassignedTotal,
        openTickets:chosen.incoming.pending.length},
      archive:'needs-review',replay:'blocked',nextShiftTotal:replay.total};
  }finally{session.close()}
}

async function publicChecks(){
  if(process.env.MAINNET_ENABLED==='off')
    return {status:'disabled',mode,message:'Public reads are disabled for this installation.'};
  // The production probe re-reads selected operations by transaction, builds
  // disposable test tickets after the fact and discards all identifying fields.
  const p=await probeMainnet();
  assert.ok(Number.isInteger(p.sample)&&p.sample>0&&p.sample<=100);
  assert.ok(Number.isInteger(p.lookups)&&p.lookups>=0&&p.lookups<=2);
  const verified=[];
  if(p.memoTests){
    assert.deepEqual(p.memoTests,{different:'memo',exact:'paid',replay:'reused'});
    verified.push('Exact memo matched','One changed character refused','Reuse in a later shift blocked');
  }
  if(p.tests){
    assert.deepEqual(p.tests,{unassigned:'noMemo',price:'amount',replay:'reused',acrossShifts:true});
    verified.push('Missing memo held','Smallest price difference refused','Reuse after simulated assignment blocked');
  }
  if(verified.length)assert.ok(p.checked&&p.lookups>=verified.length/3);
  const stale=p.observed-p.closed>120000||p.closed-p.observed>30000;
  const status=stale?'stale':verified.length===6?'pass':'incomplete';
  return {status,mode,readOnly:true,temporaryTickets:true,merchantSale:false,
    ledgerClosedUTC:new Date(p.closed).toISOString(),sampled:p.sample,verifiedLookups:p.lookups,checks:verified,
    ...(stale?{message:'Ledger time is outside the freshness window. Check the local clock and retry.'}:
      status==='incomplete'?{message:'This sample lacks one or both receipt types. Try another read later.'}:{})};
}

function print(result){
  if(json)return console.log(JSON.stringify(result));
  console.log('Counterfoil  /  '+(online?'Read-only Mainnet check':'Simulated lunch rush  /  offline'));
  if(result.scan){
    const {scan,afterCashier}=result;
    console.log('Two lattes. Two payments. Both name the same ticket.');
    console.log('Ordered '+scan.ordered+' Pi  |  Received '+scan.received+' Pi  |  Auto-matched '+scan.credited+' Pi');
    console.log('Cashier rechecked '+afterCashier.matched+' Pi. The extra '+afterCashier.unassigned+' Pi stayed separate.');
    console.log('One ticket stayed open. All three exports flagged the shift for review.');
    console.log('Reused receipt blocked. Next shift total stayed at '+result.nextShiftTotal+' Pi.');
  }
  if(result.checks){
    console.log('Ledger closed '+result.ledgerClosedUTC+'  |  Records sampled '+result.sampled+'  |  Lookups verified '+result.verifiedLookups);
    console.log('Test tickets were built after the public transfers. No merchant sale or movement of funds.');
    for(const check of result.checks)console.log('  + '+check);
  }
  if(result.message)console.log(result.message);
  console.log(result.status.toUpperCase());
}

if(args.some(x=>!['--json','--mainnet','--help'].includes(x))||args.includes('--help')){
  const help=args.includes('--help');
  console.log(json?JSON.stringify({status:help?'help':'usage-error',usage}):usage);
  if(!help)process.exitCode=2;
}else{
  try{
    const result=await (online?publicChecks():counter());
    print(result);
    if(result.status!=='pass')process.exitCode=2;
  }catch(error){
    // Never echo exception text, raw responses or assertion payloads.
    const unavailable=online&&/unreachable|unavailable|unreadable|incomplete records|could not check/i.test(error.message);
    print({status:unavailable?'unavailable':'failed',mode,message:unavailable?
      'The public feed could not be verified. Retry later. No fallback data used.':
      'A verification step failed. Run the offline test suite for details.'});
    process.exitCode=unavailable?2:1;
  }
}
