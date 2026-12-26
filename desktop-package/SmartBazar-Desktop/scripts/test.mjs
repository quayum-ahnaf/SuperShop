import {spawnSync} from 'node:child_process';
const result = spawnSync(process.execPath,['--test','test.mjs','recipes.test.mjs'],{
  cwd:new URL('../src/',import.meta.url),stdio:'inherit'
});
if (result.error) throw result.error;
process.exitCode=result.status ?? 1;
