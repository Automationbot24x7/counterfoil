import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createDesk,practice,openOrder,finish,summary,sampleRow,reconcile} from './desk.mjs';
import * as mainnet from './network.mjs';
import {training,inbox,recordScan,observe,requireChoice,assignReceipt,exerciseRow} from './arrivals.mjs';
import {snapshot} from './history.mjs';

export function service(filename,net=mainnet) {
  const db=new DatabaseSync(filename);
  db.exec('CREATE TABLE IF NOT EXISTS books (mode TEXT PRIMARY KEY, json TEXT NOT NULL)');
  const read=db.prepare('SELECT json FROM books WHERE mode=?');
  const write=db.prepare('INSERT OR REPLACE INTO books VALUES (?,?)');
  const load=mode=>JSON.parse(read.get(mode)?.json??'null');
  const save=(mode,book)=>write.run(mode,JSON.stringify(book));
  const allowed=process.env.MAINNET_ENABLED!=='off';
  if(!load('demo'))save('demo',practice());
  function view(book,shift,result){
    if(!book)return {setup:true};
    if(shift!==undefined&&(!Number.isInteger(shift)||shift<1||shift>book.shift))throw Error('Choose an existing shift.');
    const s=summary(book,shift||book.shift);
    const orders=s.orders.map(o=>{
      if(!o.flag?.usedBy)return o;
      const original=book.orders.find(x=>x.id===o.flag.usedBy&&x.payment);
      if(!original)return o;
      const {id,shift,label,amount}=original;
      return {...o,original:{id,shift,label,amount,at:original.payment.at,method:original.payment.method}};
    });
    return {...s,orders,now:Date.now(),version:book.version,current:book.shift,opened:book.opened,name:book.name,
      incoming:inbox(book,s.shift),exercise:book.exercise,recovered:book.recovered,
      demo:book.demo,wallet:book.wallet,lastScan:book.lastScan,partial:!!book.partial,skew:!!book.skew,mainnet:allowed,result};
  }
  let nextScan=0, probe=null, probing;
  async function diagnostic(){
    if(probe&&Date.now()-probe.observed<2000)return probe;
    if(!probing)probing=net.probeMainnet().then(p=>probe=p).finally(()=>{probing=null});
    return probing;
  }
  const stale='The till changed. Refresh to load the latest tickets.';
  async function act(data){
    const {mode,action,id}=data;
    if(!['demo','live','rush','twins'].includes(mode))throw Error('Unknown till.');
    if(!allowed&&(mode==='live'||action==='probe'))throw Error('Mainnet reads are disabled for this installation.');
    if(action==='probe')return diagnostic();
    let b=load(mode);
    if(mode==='rush'||mode==='twins'){
      if(action==='start'||!b){b=training(mode);save(mode,b);return view(b)}
      if(!['read','assign','close'].includes(action))throw Error('Use the practice counter for new sales.');
    }
    if(action==='read'){
      // Refresh only an untouched, stale example. Never reset real or customized sales.
      if(b?.demo&&b.shift===1&&b.orders.length===4&&b.orders[0].id===104&&b.orders[0].status==='waiting'&&
        b.orders[0].until<Date.now()&&!b.exceptions.length&&b.next===105){
        b=practice();save(mode,b);
      }
      return view(b,data.shift);
    }
    if(action==='reset'&&mode==='demo'){
      b=practice();save(mode,b);return view(b);
    }
    if(action==='setup'&&mode==='live'&&!b){
      const wallet=String(data.wallet).trim(), name=String(data.name||'').trim();
      if(!name||name.length>48||/[\x00-\x1f]/.test(name)) throw Error('Choose a short shop name.');
      await net.checkAddress(wallet);
      if(load(mode))throw Error('Shop already configured. Refresh.');
      b=createDesk(name,wallet);save(mode,b);return view(b);
    }
    if(!b||b.version!==data.version)throw Error(stale);
    if(action==='backup'&&mode==='live')return snapshot(b);
    const order=b.orders.find(o=>o.id===id&&o.shift===b.shift);
    let result;
    if(action==='create'){
      const o=openOrder(b,data.label,data.amount);
      result={kind:'created',id:o.id};
    }else if(action==='close'){
      const state=inbox(b);
      if((state.unassigned.length||(!b.demo&&state.review))&&data.review!=='yes')
        throw Error('Acknowledge the unresolved items before closing this shift.');
      if(!b.demo&&(!b.lastScan||Date.now()-b.lastScan>30000))b.gap=true;
      if(!b.demo&&b.gap&&data.review!=='yes')throw Error('Refresh the incoming payments or acknowledge the incomplete check.');
      b.closures??={};b.closures[b.shift]={gap:!!b.gap,skew:!!b.skew,unknown:state.unknown,at:Date.now()};
      finish(b);
      if(!b.demo)nextScan=0;
    }
    else if(action==='scan'&&!b.demo){
      const pending=b.orders.filter(o=>o.shift===b.shift&&o.status==='waiting'&&Date.now()<=o.until);
      if(!b.orders.some(o=>o.shift===b.shift)||Date.now()<nextScan)return view(b);
      nextScan=Date.now()+6500;
      const from=Math.floor(b.opened/1000)*1000;
      b.scanStart=!b.lastScan||b.gap?from:Math.max(from,Math.min(b.lastScan-60000,...pending.map(o=>o.created)));
      const prior=[b.events?.length,b.arrivals?.length||0,b.lastScan,b.partial,b.skew,b.gap];
      let scan;
      try{
        scan=await net.recent(b.wallet,b.scanStart);
      }catch(error){
        // A failed refresh cannot leave a green shift report behind. Preserve
        // the last confirmed sales and let the same tab retry immediately.
        if(load(mode)?.version===b.version){
          if(!b.gap){b.gap=true;save(mode,b)}
          nextScan=0;
        }
        throw error;
      }
      result=recordScan(b,scan,Date.now(),id);
      // Avoid rewriting years of local history on idle polling. Retain a periodic checkpoint.
      if(prior[2]&&b.lastScan-prior[2]<20000&&prior[0]===b.events?.length&&prior[1]===(b.arrivals?.length||0)&&
         prior[3]===b.partial&&prior[4]===b.skew&&prior[5]===b.gap){
        if(load(mode)?.version!==b.version)throw Error(stale);
        return view(b);
      }
      if(prior[0]===b.events?.length)result=undefined;
    }else if(action==='assign'){
      const a=inbox(b).unassigned.find(r=>r.hash===data.hash);
      const target=requireChoice(b,a,id,data.ack,data.choice);
      const rows=b.demo?[exerciseRow(b,a)]:await net.lookup(a.hash);
      result=assignReceipt(b,target,a,rows);
    }else{
      if(!order||order.status!=='waiting')throw Error('Select an open ticket.');
      if(action==='void'){
        order.status='void';delete order.candidate;result={kind:'void',id,message:'Ticket cancelled.'};
      }else if(action==='check'&&!b.demo){
        const rows=await net.lookup(String(data.hash).trim().toLowerCase());
        observe(b,rows);
        const a=inbox(b).unassigned.find(a=>a.hash===rows[0]?.transaction_hash);
        if(b.skew)throw Error('Correct the computer clock and refresh Incoming first.');
        if(a?.target===order.id&&a.copies>1){
          const message='Multiple transfers for this ticket. Review each one in Incoming.';
          order.flag={kind:'multiple',message};delete order.candidate;
          result={id,kind:'multiple',message};
        }else result=reconcile(b,order,rows);
      }
      else if(action==='confirm'){
        if(!order.candidate||data.ack!=='yes'||data.hash!==order.candidate.hash)throw Error('Check this receipt in your wallet first.');
        if(b.skew)throw Error('Correct the computer clock and refresh Incoming first.');
        const other=b.orders.some(t=>t.id!==id&&t.shift===b.shift&&t.amount===order.amount&&t.status==='waiting'&&t.until>=Date.now());
        if(other&&String(data.choice)!==String(id))throw Error('Confirm the ticket number. Several tickets share this price.');
        const rows=b.demo?[sampleRow(b,order,'noMemo',order.candidate.at)]:await net.lookup(order.candidate.hash);
        result=reconcile(b,order,rows,Date.now(),'confirm');
      }else if(action==='simulate'&&b.demo&&['match','reused','wrong','amount','noMemo'].includes(data.kind)){
        let row=sampleRow(b,order,data.kind);
        if(data.kind==='reused'){
          const old=b.orders.find(x=>x.payment&&x.amount===order.amount)??b.orders.find(x=>x.payment);
          if(!old)throw Error('Match a sample payment first.');
          row=sampleRow(b,old,old.payment.method==='cashier'?'noMemo':'match',old.payment.at);
          row.transaction_hash=row.transaction.hash=old.payment.hash;
        }
        if(data.kind==='noMemo'){
          const existing=b.arrivals?.find(a=>a.hash===row.transaction_hash);
          if(existing)row.created_at=new Date(existing.at).toISOString();
          observe(b,[row]);
        }
        result=reconcile(b,order,[row]);
      }else throw Error('Invalid request for this till.');
    }
    // Stale responses cannot overwrite another tab's changes while a lookup was pending.
    const persisted=load(mode);
    if(persisted?.version!==b.version)throw Error(stale);
    // An intervening failed scan records a coverage warning without changing
    // ticket versions. A pending individual lookup cannot clear that warning.
    if(persisted.gap&&action!=='scan'&&action!=='close')b.gap=true;
    b.version=randomUUID();save(mode,b);return view(b,undefined,result);
  }
  return {act,close:()=>db.close()};
}
