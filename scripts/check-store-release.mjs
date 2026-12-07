import {SERVICES_DATA} from '../src/data/services.ts';
import {releaseReadiness} from '../src/domain/releaseReadiness.ts';
const result=releaseReadiness(SERVICES_DATA.map(s=>s.id));
console.log(JSON.stringify(result,null,2));
if(!result.ready)process.exitCode=1;
