export function serverURL(value){
  const url=new URL(String(value).trim());
  if(url.username || url.password || url.search || url.hash || url.pathname!=='/')
    throw Error('Enter only the website address, such as https://your-shop.vercel.app');
  if(url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))
    throw Error('Use HTTPS. HTTP is supported only for localhost testing.');
  return url.origin;
}
export async function verifyServer(value,fetcher=fetch){
  const url=serverURL(value);
  const response=await fetcher(url+'/health',{signal:AbortSignal.timeout(12000),redirect:'error'});
  if(!response.ok)throw Error('The server is unavailable. Check the URL and deployment.');
  const health=await response.json();
  if(health.service!=='smartbazar' || health.apiVersion!==1)throw Error('This address is not a compatible SmartBazar server.');
  return url;
}
