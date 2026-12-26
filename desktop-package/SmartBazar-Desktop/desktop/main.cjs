const {app,BrowserWindow,Menu,dialog,shell,ipcMain,net}=require('electron');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs/promises');
let win,setup,backend,closing=false,currentURL='';
const smoke=process.argv.includes('--smoke-test');
const dataDir=smoke?process.env.SMARTBAZAR_SMOKE_DATA:join(app.getPath('appData'),'SmartBazar');
if(!dataDir)throw Error('Smoke tests require SMARTBAZAR_SMOKE_DATA');
require('node:fs').mkdirSync(dataDir,{recursive:true});
app.setPath('userData',dataDir);app.setName('SmartBazar');
const config=join(dataDir,'connection.json');
if(!app.requestSingleInstanceLock())app.quit();
else{
 app.on('second-instance',()=>{const w=setup||win;if(w){if(w.isMinimized())w.restore();w.show();w.focus();}});
 app.on('window-all-closed',()=>app.quit());
 app.on('before-quit',e=>{if(backend&&!closing){e.preventDefault();closing=true;backend.close().finally(()=>app.quit());}});
 app.whenReady().then(start).catch(e=>{console.error(e);if(!smoke)dialog.showErrorBox('SmartBazar could not start',e.message);app.exit(1);});
}
async function readURL(){
 if(process.env.SMARTBAZAR_SERVER_URL)return process.env.SMARTBAZAR_SERVER_URL;
 try{return JSON.parse(await fs.readFile(config,'utf8')).serverURL||'';}catch(e){if(e.code==='ENOENT')return '';throw e;}
}
async function start(){
 ipcMain.handle('connection-read',event=>{if(event.sender!==setup?.webContents)throw Error('Access denied');return readURL();});
 ipcMain.handle('connection-save',async(event,value)=>{
  if(event.sender!==setup?.webContents)throw Error('Access denied');
  try{
   const {verifyServer}=await import('./connection.mjs');
   const url=await verifyServer(value,net.fetch);
   await fs.writeFile(config,JSON.stringify({serverURL:url},null,2));
   await openStore(url);setup?.close();return {ok:true};
  }catch(e){return {error:e.message};}
 });
 if(smoke){
  const {startBackend}=await import('./backend.mjs');
  backend=await startBackend({runtime:join(app.getAppPath(),'app'),dataDir});
  await openStore(backend.url);await smokeCheck();return;
 }
 const url=await readURL();
 if(!url)return showSetup();
 try{const {verifyServer}=await import('./connection.mjs');await openStore(await verifyServer(url,net.fetch));}
 catch(e){await showSetup();dialog.showMessageBox(setup,{message:'Unable to connect',detail:e.message+'\nYour store records remain on the server.'});}
}
async function showSetup(){
 if(setup){setup.focus();return;}
 setup=new BrowserWindow({width:650,height:670,title:'Connect SmartBazar',webPreferences:{preload:join(__dirname,'setup-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 setup.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 setup.webContents.on('will-navigate',e=>e.preventDefault());
 setup.on('closed',()=>setup=null);
 await setup.loadFile(join(__dirname,'setup.html'));
}
async function openStore(url){
 currentURL=url;
 if(!win){
  win=new BrowserWindow({width:1360,height:900,minWidth:390,minHeight:600,title:'SmartBazar',show:!smoke,backgroundColor:'#f7f8f2',webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true}});
  win.on('closed',()=>win=null);
  win.webContents.on('will-navigate',(e,target)=>{if(new URL(target).origin!==currentURL)e.preventDefault();});
  win.webContents.setWindowOpenHandler(({url})=>{if(['https:','mailto:'].includes(new URL(url).protocol))shell.openExternal(url);return {action:'deny'};});
  win.webContents.session.setPermissionRequestHandler(async(contents,permission,callback)=>{
   if(contents!==win?.webContents || permission!=='media' || new URL(contents.getURL()).origin!==currentURL)return callback(false);
   const answer=await dialog.showMessageBox(win,{message:'Allow camera access for barcode scanning?',buttons:['Allow','Cancel'],defaultId:1,cancelId:1});callback(answer.response===0);
  });
  win.webContents.session.on('will-download',(_event,item)=>item.setSaveDialogOptions({defaultPath:join(app.getPath('downloads'),item.getFilename())}));
 }
 Menu.setApplicationMenu(Menu.buildFromTemplate([
  {label:'Connection',submenu:[{label:'Change server…',click:showSetup},{label:currentURL,enabled:false},{type:'separator'},{role:'quit'}]},
  {label:'Edit',submenu:[{role:'undo'},{role:'redo'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},
  {label:'View',submenu:[{role:'reload'},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]},
  {label:'Help',submenu:[{label:'About SmartBazar',click:()=>dialog.showMessageBox(win,{message:'SmartBazar '+app.getVersion(),detail:'Shared-server edition. Website, desktop and mobile use the same backend. An Internet connection is required.'})}]}
 ]));
 await win.loadURL(url);
}
async function smokeCheck(){
  if(smoke){
    const result=await win.webContents.executeJavaScript(`(async()=>{
      const {api}=await import('/app.js');
      await api('login',{email:'customer@demo.local',password:'Smart1234!',role:'customer'});
      const state=await api('state');
      if(state.recipes.length!==50 || state.products.length!==103) throw Error('Missing starter catalog');
      const previous=localStorage.getItem('desktop-smoke');
      localStorage.setItem('desktop-smoke','saved');
      await document.fonts.ready;
      if(!document.querySelector('main') || !document.body.innerText.includes('Smart'))throw Error('UI did not render');
      const {ask}=await import('/dialog.js');
      const answer=ask('Desktop input check','');
      const inputDialog=document.querySelector('dialog.desktop-prompt');
      inputDialog.querySelector('input').value='Desktop saved plan';
      inputDialog.querySelector('form').requestSubmit();
      if(await answer!=='Desktop saved plan')throw Error('Desktop input dialog failed');
      await api('logout');
      return {recipes:state.recipes.length,products:state.products.length,previous};
    })()`);
    if(process.env.SMARTBAZAR_EXPECT_PERSISTENCE==='1' && result.previous!=='saved')throw Error('Browser settings did not survive restart');
    console.log('DESKTOP_SMOKE_OK',JSON.stringify(result));
    await win.webContents.session.flushStorageData();
    app.quit();
  }
}
