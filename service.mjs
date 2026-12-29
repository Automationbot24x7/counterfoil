import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createDesk,practice,openOrder,finish,summary,sampleRow,reconcile} from './desk.mjs';
import * as mainnet from './network.mjs';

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
      demo:book.demo,wallet:book.wallet,lastScan:book.lastScan,partial:!!book.partial,mainnet:allowed,result};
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
    if(!['demo','live'].includes(mode))throw Error('Unknown till.');
    if(!allowed&&(mode==='live'||action==='probe'))throw Error('Mainnet reads are disabled for this installation.');
    if(action==='probe')return diagnostic();
    let b=load(mode);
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
    const order=b.orders.find(o=>o.id===id&&o.shift===b.shift);
    let result;
    if(action==='create'){
      const o=openOrder(b,data.label,data.amount);
      result={kind:'created',id:o.id};
    }else if(action==='close')finish(b);
    else if(action==='scan'&&!b.demo){
      const pending=b.orders.filter(o=>o.shift===b.shift&&o.status==='waiting'&&Date.now()<=o.until);
      if(!pending.length||Date.now()<nextScan)return view(b);
      nextScan=Date.now()+6500;
      const {rows,complete}=await net.recent(b.wallet,Math.min(...pending.map(o=>o.created)));
      // Only a matching ticket memo may trigger unattended reconciliation.
      // Incomplete scans cannot rule out a second transfer for the same memo.
      if(complete)for(const o of pending){
        const hits=rows.filter(r=>r.transaction?.memo_type==='text'&&r.transaction.memo===o.code&&r.to===b.wallet);
        if(hits.length){
          const event=reconcile(b,o,hits,Date.now(),'scan');
          if(!result||event.id===id)result=event;
        }
      }
      b.lastScan=Date.now();b.partial=!complete;
    }else{
      if(!order||order.status!=='waiting')throw Error('Select an open ticket.');
      if(action==='void'){
        order.status='void';delete order.candidate;result={kind:'void',id,message:'Ticket cancelled.'};
      }else if(action==='check'&&!b.demo)result=reconcile(b,order,await net.lookup(String(data.hash).trim().toLowerCase()));
      else if(action==='confirm'){
        if(!order.candidate||data.ack!=='yes'||data.hash!==order.candidate.hash)throw Error('Check this receipt in your wallet first.');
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
        result=reconcile(b,order,[row]);
      }else throw Error('Invalid request for this till.');
    }
    // Stale responses cannot overwrite another tab's changes while a lookup was pending.
    if(load(mode)?.version!==b.version)throw Error(stale);
    b.version=randomUUID();save(mode,b);return view(b,undefined,result);
  }
  return {act,close:()=>db.close()};
}
