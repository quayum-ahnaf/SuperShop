import {library} from '../recipe-library.mjs';
import {all,one,run,tx} from './db.mjs';
export async function installRecipes(){
  return tx(async()=>{
    const products=await all('select id,name,unit,size from products where active=1 order by size desc,id');
    const result={added:0,skipped:[]};
    for(const r of library){
      if(await one('select id from recipes where lower(name)=lower(?)',r.name))continue;
      const items=[];
      for(const [name,amount] of Object.entries(r.ingredients)){
        const unit=name==='Eggs'?'pcs':['Soybean Oil','Mustard Oil','Whole Milk','Soy Sauce'].includes(name)?'ml':'g';
        const p=products.find(p=>p.name.toLowerCase()===name.toLowerCase()&&p.unit===unit);
        if(!p)break;items.push({pid:p.id,amount});
      }
      if(items.length!==Object.keys(r.ingredients).length){result.skipped.push(r.name);continue;}
      const rid=(await run('insert into recipes(name,serves) values(?,?)',r.name,r.serves)).lastInsertRowid;
      for(const item of items)await run('insert into ingredients values(?,?,?)',rid,item.pid,item.amount);
      result.added++;
    }
    return result;
  });
}
