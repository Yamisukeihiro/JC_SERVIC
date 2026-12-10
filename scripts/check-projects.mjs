import {readFileSync,readdirSync,existsSync,statSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
const projects=JSON.parse(readFileSync('src/projects/projects.json','utf8'));const seen=new Set();
for(const [name,config] of Object.entries(projects)){const root='src/projects/'+name;if(!existsSync(root+'/README.md')||!existsSync(root+'/ui')||!existsSync(root+'/domain')&&name!=='manager')throw Error('Structure incomplète : '+name);for(const t of config.tests){if(!existsSync('tests/'+t)||seen.has(t))throw Error('Test manquant ou dupliqué : '+t);seen.add(t)}}
const tests=readdirSync('tests').filter(f=>f.endsWith('.test.mjs'));if(tests.some(f=>!seen.has(f)))throw Error('Tests non classés : '+tests.filter(f=>!seen.has(f)).join(', '));
let bridges=0;for(const root of ['src/components','src/manager','src/domain','src/context'])for(const f of readdirSync(root)){const p=join(root,f);if(!statSync(p).isFile()||! /\.(ts|tsx)$/.test(p))continue;const c=readFileSync(p,'utf8');if(!c.startsWith('// Compatibilité : modifier '))continue;const m=c.match(/export \* from '([^']+)'/);if(!m||!existsSync(resolve(dirname(p),m[1])))throw Error('Pont cassé : '+p);bridges++}
console.log(Object.keys(projects).length+' projets, '+seen.size+' fichiers de tests, '+bridges+' ponts valides');
