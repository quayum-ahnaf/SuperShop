import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
export async function startBackend({runtime,dataDir}) {
  await mkdir(dataDir,{recursive:true});
  const settingsPath=join(dataDir,'desktop-settings.json');
  let settings;
  try { settings=JSON.parse(await readFile(settingsPath,'utf8')); }
  catch(e) { if(e.code !== 'ENOENT') throw e; settings={port:0,mealdbApiKey:'1'}; }
  if(!Number.isInteger(settings.port) || settings.port<0 || settings.port>65535)
    throw Error('Invalid port in desktop-settings.json');
  process.chdir(runtime);
  Object.assign(process.env,{
    DB:join(dataDir,'smartbazar.db'),TEST:'1',DEMO:'true',NODE_ENV:'development',
    CURRENCY:'BDT',TZ:'Asia/Dhaka',
    MEALDB_API_KEY:process.env.SMARTBAZAR_MEALDB_API_KEY ?? String(settings.mealdbApiKey || '')
  });
  delete process.env.ORIGIN;
  const {pathToFileURL}=await import('node:url');
  const {server}=await import(pathToFileURL(join(runtime,'server.mjs')).href);
  const {db}=await import(pathToFileURL(join(runtime,'domain.mjs')).href);
  const {installRecipes}=await import(pathToFileURL(join(runtime,'recipe-library.mjs')).href);
  installRecipes(db);
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(settings.port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});
  });
  settings.port=server.address().port;
  await writeFile(settingsPath,JSON.stringify(settings,null,2));
  return {
    url:'http://127.0.0.1:'+settings.port, db, server,
    async close() { server.closeAllConnections(); await new Promise(r=>server.close(r)); db.close(); }
  };
}
