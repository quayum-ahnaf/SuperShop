const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('connection',{
  read:()=>ipcRenderer.invoke('connection-read'),
  connect:url=>ipcRenderer.invoke('connection-save',url)
});
