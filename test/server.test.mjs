import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';

test('Local API keeps practice history across restarts, blocks cross-site writes and isolates Mainnet',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'test-counterfoil-'));
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=String(probe.address().port);
  await new Promise(r=>probe.close(r));
  const origin='http://127.0.0.1:'+port;
  const api=async(action,extra={},headers={})=>fetch(origin+'/desk',{method:'POST',headers:{'Content-Type':'application/json','X-Local-Till':'1',...headers},body:JSON.stringify({mode:'demo',action,...extra})});
  const run=async(fn)=>{
    const child=spawn(process.execPath,['server.mjs'],{windowsHide:true,env:{...process.env,PORT:port,DATA_DIR:dir,IN_CONTAINER:'0'}});
    try{
      const event=await Promise.race([once(child.stdout,'data'),once(child,'exit')]);
      assert.match(String(event[0]),/Counterfoil running/);
      await fn();
    }finally{if(child.exitCode===null){const exit=once(child,'exit');child.kill();await exit}}
  };
  try{
    await run(async()=>{
      assert.equal((await api('reset',{}, {Origin:'https://example.org'})).status,403);
      assert.equal((await api('read',{}, {'X-Local-Till':''})).status,404);
      const b=await (await api('read')).json();assert.equal(b.total,'2.70');
      const reused=await (await api('simulate',{kind:'reused',id:104,version:b.version})).json();
      assert.equal(reused.result.kind,'reused');
      assert.equal((await api('simulate',{kind:'match',id:104,version:b.version})).status,400);
      const paid=await (await api('simulate',{kind:'match',id:104,version:reused.version})).json();
      assert.equal(paid.total,'3.95');
      assert.equal((await api('simulate',{kind:'match',id:104,mode:'live',version:paid.version})).status,400);
    });
    await run(async()=>{
      const b=await (await api('read')).json();assert.equal(b.total,'3.95');assert.equal(b.exceptions.length,1);
      assert.equal((await (await api('read',{mode:'live'})).json()).setup,true);
      const sale=await (await api('create',{label:'Tea',amount:'0.002001',version:b.version})).json();
      assert.equal(sale.orders[0].amount,'0.002001');
      const newShift=await (await api('close',{version:sale.version})).json();assert.equal(newShift.shift,2);
      const report=await (await api('read',{shift:1})).json();assert.equal(report.total,'3.95');assert.equal(report.orders[0].status,'closed');
    });
  }finally{rmSync(dir,{recursive:true,force:true})}
});
