import {durationOptions} from '../../../domain/catalogue.ts';
import {SERVICES_DATA} from '../../../data/services.ts';
import {parseDraftHistory} from './priceDraft.ts';
export function groupedDraftRows(product:string,histories:Record<string,unknown>){
 const service=SERVICES_DATA.find(s=>s.id===product);if(!service)throw Error('Unknown product');
 const options=durationOptions(service);if(Object.keys(histories).length!==options.length)throw Error('Incomplete formulas');
 return options.map(option=>{const h=parseDraftHistory(histories[option.label]);return {duration:option.label,ratio:Math.round(option.multiplier*100),live_price:h.activePrice,revision:h.history[0]?.revision??0,previous:h.history[0]?.proposedPrice??null}});
}
export function groupedTarget(base:number,ratio:number):number|null{
 if(!Number.isSafeInteger(base)||base<1||base>2147483647||![100,180,285,540].includes(ratio))return null;
 const n=Math.round(base*ratio/100);return n<=2147483647?n:null;
}
export function groupedTargetWithDiscount(base:number,duration:string,defaultRatio:number,discount3m:number,discount6m:number):number|null{
 if(!Number.isSafeInteger(base)||base<1||base>2147483647)return null;
 if(duration==='3 mois (-5%)'){
  if(!Number.isSafeInteger(discount3m)||discount3m<0||discount3m>90)return null;
  const n=Math.round(base*3*(100-discount3m)/100);
  return n>=1&&n<=2147483647?n:null;
 }
 if(duration==='6 mois (-10%)'){
  if(!Number.isSafeInteger(discount6m)||discount6m<0||discount6m>90)return null;
  const n=Math.round(base*6*(100-discount6m)/100);
  return n>=1&&n<=2147483647?n:null;
 }
 return groupedTarget(base,defaultRatio);
}

