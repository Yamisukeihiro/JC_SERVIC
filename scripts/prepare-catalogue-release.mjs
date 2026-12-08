// Writes only a review plan to stdout; no repository, database or deployment changes.
import {statSync,readFileSync} from 'node:fs';
import {prepareCatalogueRelease} from './catalogue-release-plan.mjs';
try{
 const file=process.argv[2];
 if(!file||process.argv.length!==3)throw Error('Usage : node --experimental-strip-types scripts/prepare-catalogue-release.mjs <transfert.json>');
 const stat=statSync(file);
 if(!stat.isFile()||stat.size>256*1024)throw Error('Fichier invalide ou trop volumineux');
 const source=readFileSync(new URL('../src/data/services.ts',import.meta.url),'utf8');
 console.log(JSON.stringify(prepareCatalogueRelease(JSON.parse(readFileSync(file,'utf8')),source),null,2));
}catch(e){console.error(e instanceof Error?e.message:'Plan invalide');process.exitCode=1}
