import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
if(process.argv[2] !== '--child') {
  const dir=await mkdtemp(join(tmpdir(),'smartbazar-desktop-'));
  try {
    let port;
    for(const pass of ['first','second']) {
      const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--child',dir,pass],{stdio:'inherit'});
      assert.equal(child.status,0,'Desktop backend test failed');
      const settings=JSON.parse(await readFile(join(dir,'desktop-settings.json'),'utf8'));
      if(port)assert.equal(settings.port,port,'Origin changed across restart');
      port=settings.port;
    }
    console.log('Desktop backend and data persistence verified across separate processes.');
  } finally {await rm(dir,{recursive:true,force:true});}
} else {
  const {startBackend}=await import('../desktop/backend.mjs');
  const backend=await startBackend({runtime:fileURLToPath(new URL('../app/',import.meta.url)),dataDir:process.argv[3]});
  try {
    for(const path of ['/','/app.js','/ui.js','/icons.js','/qr.js','/font.woff2','/bangla.woff2','/recipes.js','/shop.png']) {
      const response=await fetch(backend.url+path);
      assert.equal(response.status,200,path);
      assert((await response.arrayBuffer()).byteLength>0,path);
    }
    let cookie='';
    async function api(action,body={}) {
      const response=await fetch(backend.url+'/api/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Smart':'1',Cookie:cookie,Origin:backend.url},body:JSON.stringify(body)});
      if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
      const value=await response.json();assert(!value.error,value.error);return value.data;
    }
    await api('login',{email:'customer@demo.local',password:'Smart1234!',role:'customer'});
    const state=await api('state');assert.equal(state.recipes.length,50);assert.equal(state.products.length,103);assert.equal(state.onlineRecipes,true);
    if(process.argv[4]==='first')await api('save',{name:'Desktop persistence',data:[{pid:3,qty:1}]});
    else assert.deepEqual(state.lists['Desktop persistence'],[{pid:3,qty:1}]);
    await api('logout');
    console.log('Desktop backend '+process.argv[4]+' launch passed.');
  } finally {await backend.close();}
}
