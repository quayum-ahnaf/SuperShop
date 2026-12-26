import {AsyncLocalStorage} from 'node:async_hooks';
import {readFile} from 'node:fs/promises';
const context=new AsyncLocalStorage();
const testMode=process.env.CLOUD_TEST==='1' && !process.env.CLOUD_TEST_DATABASE_URL;
let connection,tail=Promise.resolve();
async function exclusive(f){
  const previous=tail;let release;tail=new Promise(r=>release=r);
  await previous;try{return await f();}finally{release();}
}
export const ready=(async()=>{
  if(testMode){
    const {PGlite}=await import('@electric-sql/pglite');
    connection=new PGlite();await connection.waitReady;
    await connection.exec(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
  }else{
    const databaseURL=process.env.CLOUD_TEST_DATABASE_URL || process.env.DATABASE_URL;
    if(!databaseURL)throw Error('Set DATABASE_URL to the Supabase transaction pooler URL');
    const {Pool}=await import('pg');
    connection=new Pool({connectionString:databaseURL,max:3,idleTimeoutMillis:10000,connectionTimeoutMillis:10000,
      ssl:process.env.PGSSL==='disable'?false:{rejectUnauthorized:true,...(process.env.DATABASE_CA?{ca:process.env.DATABASE_CA}:{})}});
    connection.on('error',e=>console.error('Database connection error:',e.code));
    if(process.env.CLOUD_TEST_DATABASE_URL)await connection.query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
  }
})();
export async function tx(fn,{readOnly=false}={}){
  await ready;
  if(context.getStore())return fn();
  const execute=async()=>{
    const client=testMode?connection:await connection.connect();
    try{
      await client.query(readOnly?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN');
      await client.query('SET LOCAL search_path TO smartbazar,public');
      await client.query("SET LOCAL statement_timeout = '20000'");
      // One writer across all serverless instances; releases automatically on commit/rollback.
      if(!readOnly && !testMode)await client.query('SELECT pg_advisory_xact_lock(74290312)');
      const result=await context.run({client,lastId:null},fn);
      await client.query('COMMIT');return result;
    }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
    finally{if(!testMode)client.release();}
  };
  return testMode?exclusive(execute):execute();
}
function convert(sql,values){
  sql=sql.replaceAll("date('now','+6 hours')","to_char(current_timestamp AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD')")
    .replace(/max\(0,/gi,'greatest(0,').replace(/(?<!")\b(changeDue|qtyLeft)\b(?!")/g,'"$1"')
    .replace(/between start and end/gi,'between start and "end"')
    .replace(/\b(start,end|start end)\b/g,m=>m.replace('end','"end"'));
  sql=sql.replace(/(\w+)\s*=\s*\?\s+collate nocase/gi,'lower($1)=lower(?)');
  if(/(?:from|update|into)\s+(brands|categories)\b/i.test(sql))
    sql=sql.replace(/\bwhere\s+name\s*=\s*\?/gi,'where lower(name)=lower(?)');
  const replace=sql.match(/^insert or replace into (\w+)/i);
  if(replace){
    const conflicts={ratings:['uid,pid','stars'],lists:['uid,name','data'],notification_reads:['uid,oid','history'],packages:['line','brand,unit,size,barcode']};
    const [keys,columns]=conflicts[replace[1]]||[];
    if(!keys)throw Error('Unsupported upsert table');
    sql=sql.replace(/^insert or replace/i,'insert')+' ON CONFLICT('+keys+') DO UPDATE SET '+columns.split(',').map(c=>c+'=EXCLUDED.'+c).join(',');
  }
  if(sql.includes('last_insert_rowid()')){
    const id=context.getStore()?.lastId;
    if(!Number.isSafeInteger(id))throw Error('Missing insert identity');
    sql=sql.replaceAll('last_insert_rowid()',String(id));
  }
  let index=0,quoted=false,result='';
  for(let i=0;i<sql.length;i++){
    const ch=sql[i];
    if(ch==="'"){
      result+=ch;
      if(quoted&&sql[i+1]==="'"){result+=sql[++i];continue;}
      quoted=!quoted;
    }else result+=ch==='?'&&!quoted?'$'+(++index):ch;
  }
  if(index!==values.length)throw Error('SQL parameter count mismatch');
  return result;
}
async function query(sql,values=[]){
  if(!context.getStore())return tx(()=>query(sql,values),{readOnly:/^\s*(select|with)\b/i.test(sql)});
  const result=await context.getStore().client.query(convert(sql,values),values);
  for(const field of result.fields||[]){
    if([20,21,23,700,701,1700].includes(field.dataTypeID))
      for(const row of result.rows)if(row[field.name]!=null)row[field.name]=Number(row[field.name]);
  }
  return result;
}
export async function all(sql,...values){return (await query(sql,values)).rows;}
export async function one(sql,...values){return (await all(sql,...values))[0];}
const identities=new Set('store users suppliers products recipes campaigns orders lines history shifts purchases deliveries ledger audit quotes lots returns brands categories'.split(' '));
export async function run(sql,...values){
  const table=sql.match(/^insert(?: or replace)? into (\w+)/i)?.[1];
  const returning=identities.has(table);
  if(returning)sql+=' RETURNING id';
  const result=await query(sql,values);
  const id=returning?result.rows[0]?.id:null;
  if(id!=null && context.getStore())context.getStore().lastId=Number(id);
  return {changes:result.rowCount??result.affectedRows??result.rows.length,lastInsertRowid:id??0};
}
export async function close(){await ready;if(testMode)await connection.close();else await connection.end();}
export async function raw(sql){await ready;return testMode?connection.exec(sql):connection.query(sql);}
export async function rateLimit(key,limit,now){
  return tx(async()=>{
    await run('delete from rate_limits where bucket<?',Math.floor(now/60000)-2);
    const result=await query('insert into rate_limits(key,bucket,attempts) values(?,?,1) on conflict(key) do update set attempts=case when rate_limits.bucket=EXCLUDED.bucket then rate_limits.attempts+1 else 1 end,bucket=EXCLUDED.bucket returning attempts',[key,Math.floor(now/60000)]);
    return result.rows[0].attempts<=limit;
  });
}
