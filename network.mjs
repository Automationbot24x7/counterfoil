// Read-only calls to one fixed origin. No signing, wallet connection or private account API.
import {publicReceiptChecks,publicMemoChecks,receiptTime} from './desk.mjs';
const ORIGIN='https://api.mainnet.minepi.com';
async function query(path,deadline,timing){
  let res;
  try {
    const delay=deadline ? Math.min(deadline-Date.now(),10000) : 10000;
    if(delay<=0)throw Error();
    res=await fetch(ORIGIN+path,{signal:AbortSignal.timeout(delay),redirect:'error',headers:{accept:'application/json'}});
  } catch {throw Error('Mainnet is unreachable. Check your wallet before taking action.')}
  if(!res.ok)throw Error(res.status===404?'No Mainnet record found. Check the address or transaction ID.':'Mainnet is unavailable. Check your wallet and retry.');
  if(timing&&!timing.serverTime)timing.serverTime=Date.parse(res.headers?.get?.('date'));
  try{return await res.json()}catch{throw Error('Unreadable Mainnet response. Verification paused.')}
}
export async function checkAddress(address){
  if(!/^G[A-Z2-7]{55}$/.test(address))throw Error('Enter a public wallet address starting with G. Never paste a secret.');
  const account=await query('/accounts/'+address);
  if(account.account_id!==address) throw Error('Could not confirm this Mainnet account.');
}
function records(data){
  const rows=data?._embedded?.records;
  if(!Array.isArray(rows)||rows.some(r=>!r||typeof r!=='object')) throw Error('Mainnet returned incomplete records.');
  return rows;
}
// Follow descending operation cursors, never a link supplied in a response.
export async function recent(wallet,since){
  if(!/^G[A-Z2-7]{55}$/.test(wallet))throw Error('No shop address configured.');
  let cursor='',complete=false,overlap=false;
  const rows=[], seen=new Set(), deadline=Date.now()+17000,timing={};
  for(let i=0;i<4;i++){
    const page=records(await query('/accounts/'+wallet+'/payments?order=desc&limit=50&join=transactions'+(cursor?'&cursor='+cursor:''),deadline,timing));
    if(page.length>50)throw Error('Mainnet returned an unexpected page size. Verification paused.');
    for(const item of page){
      if(!item.id||!item.transaction||!Number.isFinite(receiptTime(item.created_at)))throw Error('Mainnet returned incomplete records.');
      if(seen.has(item.id)){overlap=true;continue}
      rows.push(item);seen.add(item.id);
    }
    // A repeated operation makes the page boundary uncertain, even if the
    // second page is short. Retain observed receipts but pause auto-matching.
    if(overlap)break;
    if(page.length<50||Date.parse(page.at(-1).created_at)<Math.floor(since/1000)*1000){complete=true;break}
    const next=page.at(-1).paging_token;
    if(!/^\d{1,32}$/.test(next)||next===cursor)break;
    cursor=next;
  }
  return {rows,complete,serverTime:timing.serverTime};
}
export async function lookup(hash){
  if(!/^[0-9a-f]{64}$/.test(hash))throw Error('Use the 64-character transaction ID.');
  const rows=records(await query('/transactions/'+hash+'/operations?limit=2&join=transactions'));
  if(!rows.length||rows.some(r=>r.transaction_hash!==hash))throw Error('Cannot verify this transaction on Mainnet.');
  return rows;
}
function direct(r){
  return r.type==='payment'&&r.asset_type==='native'&&r.from&&r.to&&r.from!==r.to&&
    r.transaction_successful===true&&r.transaction?.successful===true&&r.transaction.operation_count===1&&
    r.transaction.hash===r.transaction_hash&&Number.isSafeInteger(r.transaction.ledger)&&r.transaction.ledger>0&&
    typeof r.amount==='string'&&/^\d+(\.\d{1,7})?$/.test(r.amount)&&Number.isFinite(receiptTime(r.created_at));
}
// Independent opt-in diagnostic. Only aggregate counters and public ledger height reach the UI.
export async function probeMainnet(){
  const [ledger,feed]=await Promise.all([query('/ledgers?order=desc&limit=1'),query('/payments?order=desc&limit=100&join=transactions')]);
  const head=records(ledger)[0], list=records(feed);
  const closed=Date.parse(head?.closed_at);
  if(!Number.isSafeInteger(head?.sequence)||head.sequence<1||!Number.isFinite(closed)||!list.length)
    throw Error('Could not check the latest public ledger. Try again later.');
  const standard=list.filter(direct);
  const noMemo=standard.find(r=>r.transaction.memo_type==='none'&&!r.transaction.memo);
  const text=standard.find(r=>r.transaction.memo_type==='text'&&typeof r.transaction.memo==='string'&&r.transaction.memo.trim()&&r.transaction.memo.length<=128);
  const verify=async first=>{
    const match=await lookup(first.transaction_hash);
    const other=match[0];
    const checked=match.length===1&&direct(other)&&['id','from','to','amount','created_at'].every(k=>other[k]===first[k])&&
      first.transaction.ledger===other.transaction.ledger&&other.transaction.memo_type===first.transaction.memo_type&&
      other.transaction.memo===first.transaction.memo;
    if(!checked)throw Error('The public feed and lookup did not agree. Try again later.');
    return other;
  };
  const selected=[noMemo,text].filter(Boolean);
  if(!selected.length&&standard.length)selected.push(standard[0]);
  const verified=await Promise.all(selected.map(verify));
  const tests=noMemo?publicReceiptChecks(verified[0]):null;
  const memoTests=text?publicMemoChecks(verified.at(-1)):null;
  return {ledger:head.sequence,closed,observed:Date.now(),sample:list.length,direct:standard.length,
    noMemo:standard.filter(r=>r.transaction.memo_type==='none').length,checked:verified.length>0,lookups:verified.length,tests,memoTests};
}
