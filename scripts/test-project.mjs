import {readFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const projects=JSON.parse(readFileSync(new URL('../src/projects/projects.json',import.meta.url),'utf8'));
const name=process.argv[2];
if(!Object.hasOwn(projects,name)){console.error('Choisissez : '+Object.keys(projects).join(', '));process.exit(1)}
const files=projects[name].tests.map(f=>'tests/'+f);if(files.some(f=>!existsSync(f)))throw Error('Test manquant');
const result=spawnSync(process.execPath,['--experimental-strip-types','--disable-warning=ExperimentalWarning','--test',...files],{stdio:'inherit'});process.exit(result.status??1);
