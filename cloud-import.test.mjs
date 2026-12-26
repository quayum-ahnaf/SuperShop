import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {backup} from 'node:sqlite';
test('SQLite migration preserves catalog, orders, stock and passwords, and rejects a nonempty target',async()=>{
  Object.assign(process.env,{DB:':memory:',TEST:'1',DEMO:'true',CLOUD_TEST:'1'});
  const dir=await mkdtemp(join(tmpdir(),'smartbazar-cloud-import-'));
  const local=await import('./domain.ts');
  const {installRecipes}=await import('./recipe-library.mjs');installRecipes(local.db);
  const file=join(dir,'source.db');await backup(local.db,file);
  const cloud=await import('./cloud/db.mjs');
  try{
    const {importSQLite}=await import('./cloud/import-sqlite.mjs');
    const counts=await importSQLite(file);
    assert.equal(counts.recipes,50);assert.equal(counts.products,103);
    assert.equal((await cloud.one('select count(*) n from orders')).n,26);
    assert.equal((await cloud.one('select stock from products where id=3')).stock,local.one('select stock from products where id=3').stock);
    assert.equal((await cloud.one('select hash from users where id=1')).hash,local.one('select hash from users where id=1').hash);
    await assert.rejects(importSQLite(file),/empty target/);
    const row=await cloud.tx(()=>cloud.run("insert into recipes(name,serves) values('After migration',4)"));
    assert(row.lastInsertRowid>50);
  }finally{local.db.close();await cloud.close();await rm(dir,{recursive:true,force:true});}
});
