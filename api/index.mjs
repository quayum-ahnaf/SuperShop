import {handler} from '../cloud/server.mjs';
export default async function(req,res){
  const query=new URL(req.url,'http://localhost').searchParams;
  const route=req.query?.route ?? query.get('route');
  if(typeof route==='string' && route.startsWith('/') && !route.startsWith('//'))req.url=route;
  await handler(req,res);
}
