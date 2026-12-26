// One-time source migration helper. Cloud files are checked in and maintained normally.
import ts from 'typescript';
import {readFile,writeFile} from 'node:fs/promises';
const names=new Set(['run','all','one','tx','user','product','lines','act','available','move','reserve','stage','applyOffer','save','expected','seed','call','callPaid','state','scoped']);
const f=ts.factory;
function containsAwait(node){
  if(!node)return false;
  if(ts.isAwaitExpression(node))return true;
  if(ts.isFunctionLike(node))return false;
  let found=false;ts.forEachChild(node,n=>{if(containsAwait(n))found=true;});return found;
}
function asyncFunction(node){
  const modifiers=[...(node.modifiers||[]).filter(m=>m.kind!==ts.SyntaxKind.AsyncKeyword),f.createModifier(ts.SyntaxKind.AsyncKeyword)];
  if(ts.isArrowFunction(node))return f.updateArrowFunction(node,modifiers,node.typeParameters,node.parameters,node.type,node.equalsGreaterThanToken,node.body);
  if(ts.isFunctionDeclaration(node))return f.updateFunctionDeclaration(node,modifiers,node.asteriskToken,node.name,node.typeParameters,node.parameters,node.type,node.body);
  if(ts.isFunctionExpression(node))return f.updateFunctionExpression(node,modifiers,node.asteriskToken,node.name,node.typeParameters,node.parameters,node.type,node.body);
  return node;
}
const awaited=node=>f.createParenthesizedExpression(f.createAwaitExpression(node));
for(const file of ['domain','seed','server']){
  let source=await readFile(file+'.ts','utf8');
  if(file==='domain'){
    source=source.slice(source.indexOf('export const token'));
    source=source.replace('tx(() => {\n  if (!demo','export async function initialize() { return tx(() => {\n  if (!demo');
    source=source.trim()+'\n}\n';
    source=`import {randomBytes,scryptSync} from 'node:crypto';\nimport {run,all,one,tx} from './db.mjs';\nexport {run,all,one,tx} from './db.mjs';\nimport {seed} from './seed.mjs';\nimport {totals,round,sum} from '../public/math.js';\nexport const demo=process.env.DEMO==='true';\n`+source;
  }
  source=source.replaceAll('"./public/math.js"','"../public/math.js"').replaceAll('"./domain.ts"','"./domain.mjs"').replaceAll('"./seed.ts"','"./seed.mjs"').replaceAll('"./recipe-library.mjs"','"../recipe-library.mjs"').replaceAll('"./recipe-search.mjs"','"../recipe-search.mjs"');
  const ast=ts.createSourceFile(file+'.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
  const output=ts.transform(ast,[ctx=>{
    function visit(original){
      let node=ts.visitEachChild(original,visit,ctx);
      if(ts.isFunctionLike(node) && node.body){
        const name=node.name?.text || (ts.isVariableDeclaration(original.parent)?original.parent.name.text:'');
        if(names.has(name) || containsAwait(node.body))node=asyncFunction(node);
      }
      if(ts.isCallExpression(node)){
        if(ts.isIdentifier(node.expression) && names.has(node.expression.text))return awaited(node);
        if(ts.isPropertyAccessExpression(node.expression) && ['map','forEach'].includes(node.expression.name.text)){
          const cb=node.arguments[0];
          if(cb?.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword))
            return awaited(f.createCallExpression(f.createIdentifier('sequenceMap'),undefined,[node.expression.expression,...node.arguments]));
        }
      }
      return node;
    }
    return root=>ts.visitNode(root,visit);
  }]);
  const printed=ts.createPrinter().printFile(output.transformed[0]);
  const js=ts.transpileModule(printed,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  await writeFile('cloud/'+file+'.mjs',`import {sequenceMap} from './sequence.mjs';\n`+js);
  output.dispose();
}
