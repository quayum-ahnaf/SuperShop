import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
test('Vercel entrypoint preserves rewritten paths and supports parsed request bodies',async()=>{
  Object.assign(process.env,{CLOUD_TEST:'1',DEMO:'true',NODE_ENV:'test'});
  await (await import('./cloud/domain.mjs')).initialize();
  const {default:handler}=await import('./api/index.mjs');
  const server=createServer(async(req,res)=>{
    if(req.method==='POST'){
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      req.body=JSON.parse(Buffer.concat(chunks).toString());
    }
    await handler(req,res);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    const base='http://127.0.0.1:'+server.address().port;
    const health=await (await fetch(base+'/api/index.mjs?route=/health')).json();assert.equal(health.service,'smartbazar');
    const state=await (await fetch(base+'/api/index.mjs?route=/api/state',{method:'POST',headers:{'Content-Type':'application/json','X-Smart':'1'},body:'{}'})).json();
    assert.equal(state.data.products.length,103);
    const page=await fetch(base+'/api/index.mjs?route=/');assert.match(await page.text(),/app.js/);
  }finally{await new Promise(r=>server.close(r));await (await import('./cloud/db.mjs')).close();}
});
