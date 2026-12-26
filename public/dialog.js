import {t} from './i18n.js';
// Electron has no window.prompt; use an accessible app-styled dialog.
export function ask(message,initial='') {
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog'), form=document.createElement('form'),
      label=document.createElement('label'), input=document.createElement('input'),
      buttons=document.createElement('div'), cancel=document.createElement('button'),
      save=document.createElement('button');
    dialog.className='desktop-prompt';form.method='dialog';
    label.textContent=message;input.value=String(initial);input.maxLength=200;
    label.append(input);buttons.className='tools';
    cancel.type='button';cancel.textContent=t('Close');
    save.type='submit';save.textContent=t('Continue');save.className='primary';
    buttons.append(cancel,save);form.append(label,buttons);dialog.append(form);
    let result=null;
    cancel.onclick=()=>dialog.close();
    form.onsubmit=e=>{e.preventDefault();result=input.value;dialog.close();};
    dialog.addEventListener('close',()=>{dialog.remove();resolve(result);},{once:true});
    document.body.append(dialog);dialog.showModal();input.focus();input.select();
  });
}
