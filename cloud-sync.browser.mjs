import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
Object.assign(process.env,{CLOUD_TEST:'1',DEMO:'true',TEST:'1',NODE_ENV:'test',MEALDB_API_KEY:'test'});
const {initialize}=await import('./cloud/domain.mjs');await initialize();
const {installRecipes}=await import('./cloud/recipes.mjs');await installRecipes();
const {server}=await import('./cloud/server.mjs');
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu','--single-process','--disable-extensions']});
try{
  const contexts=await Promise.all([browser.newContext(),browser.newContext(),browser.newContext({viewport:{width:390,height:844},isMobile:true})]);
  const [web,desktop,mobile]=await Promise.all(contexts.map(c=>c.newPage()));
  const errors=[];for(const p of [web,desktop,mobile]){p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);await p.goto(base);}
  async function api(p,a,b={}){return p.evaluate(async({a,b})=>{const {api}=await import('/app.js');return api(a,b);},{a,b});}
  for(const [p,role] of [[web,'admin'],[desktop,'customer'],[mobile,'customer']]){
    await api(p,'login',{email:role+'@demo.local',password:'Smart1234!',role});await p.reload();
  }
  await desktop.getByRole('button',{name:'Meal planner',exact:true}).click();
  await mobile.getByRole('button',{name:'Meal planner',exact:true}).click();
  await api(web,'recipe',{name:'Shared rice recipe',serves:4,items:'3:400,8:20'});
  for(const p of [desktop,mobile]){
    await p.getByLabel('Search recipes').fill('Shared rice recipe');
    await p.getByRole('button',{name:'Shared rice recipe · Ready to plan',exact:true}).waitFor();
  }
  await desktop.getByRole('button',{name:'Shared rice recipe · Ready to plan',exact:true}).click();
  await desktop.getByText('Need 800 g',{exact:false}).waitFor();
  const before=(await api(mobile,'state')).products.find(p=>p.id===3).available;
  const id=await api(desktop,'order',{items:[{pid:3,qty:1}],preference:'Ask',request:'desktop-sync-check'});
  assert.equal((await api(mobile,'state')).products.find(p=>p.id===3).available,before-1);
  assert((await api(web,'state')).orders.some(o=>o.id===id));
  await api(mobile,'cancel',{oid:id});
  assert.equal((await api(desktop,'state')).products.find(p=>p.id===3).available,before);
  const product=(await api(web,'state')).products.find(p=>p.id===3);
  await api(web,'product',{...product,price:product.price+5,previousStock:product.stock});
  assert.equal((await api(mobile,'state')).products.find(p=>p.id===3).price,product.price+5);
  assert.equal((await api(desktop,'state')).products.find(p=>p.id===3).price,product.price+5);
  const actualFetch=globalThis.fetch;
  globalThis.fetch=async(url,options)=>String(url).startsWith('https://www.themealdb.com/')?{ok:true,json:async()=>({meals:[{idMeal:'99881',strMeal:'Shared online rice',strIngredient1:'Rice',strMeasure1:'1 cup'}]})}:actualFetch(url,options);
  try{
    const [found]=await api(desktop,'recipeSearch',{query:'Shared online rice'});
    await api(desktop,'requestRecipe',{id:found.id});
    await api(web,'approveRecipe',{id:found.id,name:found.name,serves:4,mapping:[{pid:3,amount:250,unit:'g'}]});
    assert((await api(mobile,'state')).recipes.some(r=>r.sourceId===found.id&&r.items[0].amount===250));
  }finally{globalThis.fetch=actualFetch;}
  assert.deepEqual(errors,[]);
  console.log('Three independent clients share recipes, reviewed online ingredients, orders, stock and prices; visible pages refresh automatically.');
}finally{await browser.close();await new Promise(r=>server.close(r));await (await import('./cloud/db.mjs')).close();}
