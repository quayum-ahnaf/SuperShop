import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {raw,tx,one,all,run,close} from './db.mjs';
const tables='store users suppliers brands categories products catalog recipes ingredients lists campaigns orders lines history payments refunds shifts purchases deliveries ledger audit campaign_lines quotes confirmations packages tender lots sale_lots returns return_lines notification_reads ratings online_recipes'.split(' ');
const quote=name=>'"'+name.replaceAll('"','""')+'"';
export async function importSQLite(path){
  const source=new DatabaseSync(resolve(path),{readOnly:true});
  try{
    if(source.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Source database failed integrity check');
    await raw(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
    return await tx(async()=>{
      if(await one('select id from users limit 1') || await one('select id from products limit 1'))throw Error('Import requires an empty target. Existing Supabase records were not changed.');
      const counts={};
      for(const table of tables){
        if(!source.prepare("select name from sqlite_master where type='table' and name=?").get(table))continue;
        const rows=source.prepare('select * from '+quote(table)).all();counts[table]=rows.length;
        for(const original of rows){
          const row={...original};if(table==='categories')row.parent=null;
          const keys=Object.keys(row),values=Object.values(row);
          let sql='insert into '+table+'('+keys.map(quote).join(',')+') values('+values.map(()=>'?').join(',')+')';
          if(table==='store'||table==='catalog'){
            const key=table==='store'?'id':'pid';
            sql+=' on conflict('+key+') do update set '+keys.filter(k=>k!==key).map(k=>quote(k)+'=EXCLUDED.'+quote(k)).join(',');
          }
          await run(sql,...values);
        }
        if(table==='categories')for(const row of rows)if(row.parent)await run('update categories set parent=? where id=?',row.parent,row.id);
      }
      const sequences=await all("select table_name from information_schema.columns where table_schema='smartbazar' and is_identity='YES'");
      for(const {table_name} of sequences)await one(`select setval(pg_get_serial_sequence('smartbazar.${table_name}','id'),greatest(coalesce((select max(id) from ${table_name}),0),1),exists(select 1 from ${table_name}))`);
      return counts;
    });
  }finally{source.close();}
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    if(!process.argv[2])throw Error('Usage: npm run cloud:import -- path/to/backup.db');
    console.log('Imported rows:',await importSQLite(process.argv[2]));
    console.log('Accounts and history preserved. Existing login sessions were not copied; sign in again.');
  }finally{await close();}
}
