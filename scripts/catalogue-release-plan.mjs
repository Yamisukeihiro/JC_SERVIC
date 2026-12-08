import {createHash} from 'node:crypto';
import {SERVICES_DATA} from '../src/data/services.ts';
import {reviewCatalogueTransfer} from '../src/manager/catalogueTransfer.ts';
export const sha256=s=>createHash('sha256').update(s,'utf8').digest('hex');

// Conservative parser for the existing literal catalogue only. Fail closed on format drift.
function locatePrices(source){
 const marker='export const SERVICES_DATA: Service[] = [';
 const start=source.indexOf(marker), end=source.indexOf('\n];',start);
 if(start<0||end<0||source.indexOf(marker,start+marker.length)!==-1)throw Error('Source catalogue non reconnue');
 const begin=start+marker.length, body=source.slice(begin,end);
 const blocks=[...body.matchAll(/^  \{\n[\s\S]*?^  \},?$/gm)];
 if(blocks.length!==SERVICES_DATA.length)throw Error('Nombre de références source incorrect');
 const result=new Map();
 for(const block of blocks){
  const ids=[...block[0].matchAll(/^    id: '([a-z0-9-]+)',$/gm)];
  const prices=[...block[0].matchAll(/^    basePrice: ([0-9]+),$/gm)];
  const old=[...block[0].matchAll(/^    oldPrice: ([0-9]+),$/gm)];
  if(ids.length!==1||prices.length!==1||old.length>1||result.has(ids[0][1]))throw Error('Référence source ambiguë');
  const id=ids[0][1], p=prices[0], value=p[1], offset=begin+block.index+p.index+'    basePrice: '.length;
  const expected=SERVICES_DATA.find(s=>s.id===id);
  if(!expected||Number(value)!==expected.basePrice||(old.length?Number(old[0][1]):undefined)!==expected.oldPrice)throw Error('Source et catalogue compilé divergents : '+id);
  result.set(id,{offset,value,oldPrice:expected.oldPrice});
 }
 if(result.size!==SERVICES_DATA.length)throw Error('Couverture source incorrecte');
 return result;
}

// Pure transformation; no filesystem writes. Both hashes and exact replaced text are checked.
export function applyPricePatch(source,patch){
 if(typeof source!=='string'||sha256(source)!==patch.beforeSha256)throw Error('Source périmée ou modifiée');
 let cursor=0, output='';
 for(const e of patch.edits){
  if(!Number.isSafeInteger(e.offset)||e.offset<cursor||!/^\d+$/.test(e.before)||!/^\d+$/.test(e.after)||source.slice(e.offset,e.offset+e.before.length)!==e.before)throw Error('Modification incohérente');
  output+=source.slice(cursor,e.offset)+e.after;cursor=e.offset+e.before.length;
 }
 output+=source.slice(cursor);
 if(sha256(output)!==patch.afterSha256)throw Error('Résultat inattendu');
 return output;
}

export function prepareCatalogueRelease(input,source){
 const report=reviewCatalogueTransfer(input), locations=locatePrices(source);
 const edits=report.baseChanges.map(c=>{
  const p=locations.get(c.productId);
  if(!p||Number(p.value)!==c.current)throw Error('Prix source incohérent');
  if(p.oldPrice!==undefined&&c.proposed>=p.oldPrice)throw Error('Prix comparatif à revoir : '+c.productId);
  return {productId:c.productId,offset:p.offset,before:p.value,after:String(c.proposed)};
 }).sort((a,b)=>a.offset-b.offset);
 let candidate='',cursor=0,delta=0;
 const inverse=[];
 for(const e of edits){
  candidate+=source.slice(cursor,e.offset)+e.after;cursor=e.offset+e.before.length;
  inverse.push({productId:e.productId,offset:e.offset+delta,before:e.after,after:e.before});
  delta+=e.after.length-e.before.length;
 }
 candidate+=source.slice(cursor);
 const beforeSha256=sha256(source),afterSha256=sha256(candidate);
 const forward={beforeSha256,afterSha256,edits},rollback={beforeSha256:afterSha256,afterSha256:beforeSha256,edits:inverse};
 if(applyPricePatch(source,forward)!==candidate||applyPricePatch(candidate,rollback)!==source)throw Error('Restauration non reproductible');
 return {schema:'jc-catalogue-release-plan-v1',candidateId:report.manifest.candidateId,currency:'XOF',sourcePath:'src/data/services.ts',formulaCount:report.manifest.rows.length,changes:report.changes,baseChanges:report.baseChanges,packReviews:report.packReviews,launchBlockers:report.launchBlockers,forward,rollback,publication:false};
}
