import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source=await readFile(new URL('../app/src/main/assets/bridge.js',import.meta.url),'utf8');
function environment(enabled=true){
  const messages=[],alerts=[];let ordinaryClicks=0,next=0;
  class Anchor{click(){ordinaryClicks++;}}
  const window={};if(enabled)window.SmartBazarMobile={postMessage:message=>messages.push(JSON.parse(message))};
  const sandbox={window,HTMLAnchorElement:Anchor,URL:{createObjectURL:()=>`blob:test-${++next}`,revokeObjectURL:()=>{}},Map,JSON,alert:message=>alerts.push(message)};
  runInNewContext(source,sandbox);
  return {sandbox,window,messages,alerts,Anchor,clicks:()=>ordinaryClicks};
}
test('print uses the native message channel',()=>{
  const e=environment();e.window.print();assert.deepEqual(e.messages,[{type:'print'}]);
});
test('CSV survives immediate object URL revocation by the website',async()=>{
  const e=environment(),blob=new Blob(['name,qty\nRice,2'],{type:'text/csv'}),anchor=new e.Anchor();
  anchor.href=e.sandbox.URL.createObjectURL(blob);anchor.download='SmartBazar.csv';anchor.click();
  e.sandbox.URL.revokeObjectURL(anchor.href);
  await new Promise(r=>setTimeout(r,0));
  assert.equal(e.messages[0].type,'csv');assert.equal(e.messages[0].text,'name,qty\nRice,2');assert.equal(e.clicks(),0);
});
test('ordinary links remain unchanged and oversized CSV is rejected',()=>{
  const e=environment(),anchor=new e.Anchor();anchor.href='https://example.com';anchor.click();assert.equal(e.clicks(),1);
  anchor.download='report.csv';anchor.href=e.sandbox.URL.createObjectURL({type:'text/csv',size:5000001});anchor.click();assert.equal(e.alerts.length,1);assert.equal(e.messages.length,0);
});
test('unsupported WebViews retain normal browser behavior; repeat injection is safe',()=>{
  const disabled=environment(false);assert.equal(disabled.window.print,undefined);
  const e=environment();const print=e.window.print;runInNewContext(source,e.sandbox);assert.equal(e.window.print,print);
});
