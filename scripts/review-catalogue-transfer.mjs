// Read-only validation: never modifies source, database or deployments.
import {statSync,readFileSync} from 'node:fs';
import {reviewCatalogueTransfer} from '../src/manager/catalogueTransfer.ts';
try{
 const file=process.argv[2];
 if(process.argv.length!==3||!file)throw Error('Usage : node --experimental-strip-types scripts/review-catalogue-transfer.mjs <fichier.json>');
 const stat=statSync(file);
 if(!stat.isFile()||stat.size>256*1024)throw Error('Fichier invalide ou trop volumineux');
 const report=reviewCatalogueTransfer(JSON.parse(readFileSync(file,'utf8')));
 console.log(JSON.stringify({candidateId:report.manifest.candidateId,formulaCount:report.manifest.rows.length,changes:report.changes,baseChanges:report.baseChanges,packReviews:report.packReviews,launchBlockers:report.launchBlockers,publication:false},null,2));
}catch(e){console.error(e instanceof Error?e.message:'Transfert invalide');process.exitCode=1}
