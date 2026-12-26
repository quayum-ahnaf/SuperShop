import { readFile, writeFile, mkdir, cp } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'app');
await mkdir(output, {recursive:true});
for (const name of ['server', 'domain', 'seed']) {
  let code = stripTypeScriptTypes(await readFile(join(root,'src',name+'.ts'),'utf8'));
  code = code.replace(/(from\s+["']\.\/[^"']+)\.ts(["'])/g, '$1.mjs$2');
  if (name === 'server') code = code.replaceAll('node_modules/', 'vendor/');
  await writeFile(join(output,name+'.mjs'),code);
}
await cp(join(root,'src/public'),join(output,'public'),{recursive:true});
for (const file of ['001.sql','002.sql','003.sql','004.sql','recipe-library.mjs','recipe-search.mjs'])
  await cp(join(root,'src',file),join(output,file));
const modules = process.env.SMARTBAZAR_NODE_MODULES || join(root,'node_modules');
const assets = [
  'htm/dist/htm.mjs', 'htm/preact/standalone.mjs',
  'lucide/dist/umd/lucide.min.js', 'qrcode-generator/dist/qrcode.mjs',
  '@fontsource-variable/noto-sans-bengali/files/noto-sans-bengali-bengali-wght-normal.woff2',
  '@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2',
];
for (const asset of assets) {
  const target=join(output,'vendor',asset);
  await mkdir(dirname(target),{recursive:true});
  await cp(join(modules,asset),target);
}
console.log('Desktop runtime built: original UI, local fonts, SQLite backend and 50 recipes.');
