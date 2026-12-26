import {readFile} from 'node:fs/promises';
import {raw,tx,all,one,close} from './db.mjs';
try{
  await raw(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
  const {initialize}=await import('./domain.mjs');
  await initialize();
  console.log('Database initialized. Existing records preserved.');
  if(process.env.DEMO==='true'){
    const {installRecipes}=await import('./recipes.mjs');
    console.log('Recipe library:',await installRecipes());
  }
  await tx(async()=>{
    const sequences=await all("select table_name,column_name from information_schema.columns where table_schema='smartbazar' and is_identity='YES'");
    for(const row of sequences)await one(`select setval(pg_get_serial_sequence('smartbazar.${row.table_name}','id'),greatest(coalesce((select max(id) from ${row.table_name}),0),1),exists(select 1 from ${row.table_name}))`);
  });
}finally{await close();}
