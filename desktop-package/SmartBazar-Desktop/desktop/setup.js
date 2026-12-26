const input=document.querySelector('#url'),button=document.querySelector('button'),status=document.querySelector('#status');
window.connection.read().then(url=>{input.value=url||'';}).catch(e=>{status.textContent=e.message;});
document.querySelector('form').addEventListener('submit',async e=>{
  e.preventDefault();button.disabled=true;status.textContent='Checking your server…';
  try{const result=await window.connection.connect(input.value);if(result.error)throw Error(result.error);status.textContent='Connected.';}
  catch(e){status.textContent=e.message;}
  finally{button.disabled=false;}
});
