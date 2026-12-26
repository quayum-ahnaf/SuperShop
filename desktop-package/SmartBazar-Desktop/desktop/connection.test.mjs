import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serverURL,verifyServer} from './connection.mjs';
test('desktop uses the shared HTTPS origin, with no credentials or app paths',()=>{
  assert.equal(serverURL(' https://shop.vercel.app/ '),'https://shop.vercel.app');
  assert.equal(serverURL('http://127.0.0.1:3100'),'http://127.0.0.1:3100');
  for(const value of ['http://example.com','file:///C:/store','https://user:password@example.com','https://example.com/api','https://example.com/?key=x','https://example.com/#x'])assert.throws(()=>serverURL(value));
});
test('connection checks compatible server health and reports unavailable servers',async()=>{
  assert.equal(await verifyServer('https://shop.vercel.app',async()=>({ok:true,json:async()=>({service:'smartbazar',apiVersion:1})})),'https://shop.vercel.app');
  await assert.rejects(verifyServer('https://shop.vercel.app',async()=>({ok:true,json:async()=>({service:'other'})})),/compatible/);
  await assert.rejects(verifyServer('https://shop.vercel.app',async()=>({ok:false})),/unavailable/);
});
