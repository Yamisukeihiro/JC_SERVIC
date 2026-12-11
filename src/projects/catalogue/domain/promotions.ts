// Promotions calculate on the regular price of the selected formula, in integer FCFA.
export type PromotionTarget={productId:string;duration:string};
export type PromotionDiscount={kind:'percent'|'fixed';value:number};
export type Promotion={id:string;name:string;enabled:boolean;startsAt:string;endsAt:string;targets:readonly PromotionTarget[];discount:PromotionDiscount};
export type PromotionQuote={regularPrice:number;price:number;savings:number;promotionId:string|null;promotionName:string|null};
export type PromotionStatus='disabled'|'scheduled'|'active'|'expired'|'invalid';
const maxPrice=999999999;
const validPrice=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<=maxPrice;
const validText=(s:string,max:number)=>typeof s==='string'&&s.trim().length>0&&s===s.trim()&&s.length<=max;
const utc=(s:string)=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
const targetKey=(t:PromotionTarget)=>JSON.stringify([t.productId,t.duration]);
export function validatePromotion(p:Promotion):string[]{
 const errors:string[]=[];
 if(!validText(p.id,128)||!validText(p.name,120))errors.push('identity');
 if(typeof p.enabled!=='boolean')errors.push('enabled');
 if(!utc(p.startsAt)||!utc(p.endsAt)||Date.parse(p.startsAt)>=Date.parse(p.endsAt))errors.push('period');
 if(!Array.isArray(p.targets)||p.targets.length===0||p.targets.length>500||p.targets.some(t=>!t||!validText(t.productId,128)||!validText(t.duration,128))||new Set(p.targets.map(targetKey)).size!==p.targets.length)errors.push('targets');
 if(!p.discount||!Number.isSafeInteger(p.discount.value)||p.discount.value<1||(p.discount.kind==='percent'?p.discount.value>99:p.discount.kind==='fixed'?p.discount.value>=maxPrice:true))errors.push('discount');
 return errors;
}
export function promotionStatus(p:Promotion,now:number):PromotionStatus{
 if(!Number.isFinite(now)||validatePromotion(p).length)return 'invalid';
 if(!p.enabled)return 'disabled';
 if(now<Date.parse(p.startsAt))return 'scheduled';
 if(now>=Date.parse(p.endsAt))return 'expired';
 return 'active';
}
export function discountedPrice(regularPrice:number,discount:PromotionDiscount):number|null{
 if(!validPrice(regularPrice)||!discount||!Number.isSafeInteger(discount.value)||discount.value<1)return null;
 if(discount.kind==='percent'&&discount.value>99||discount.kind==='fixed'&&discount.value>=regularPrice||!['percent','fixed'].includes(discount.kind))return null;
 // Positive integer FCFA; percent discount is rounded to nearest franc, never zero-priced.
 const savings=discount.kind==='percent'?Math.round(regularPrice*discount.value/100):discount.value;
 if(savings<1||savings>=regularPrice)return null;
 return regularPrice-savings;
}
export function quotePromotion(regularPrice:number,target:PromotionTarget,campaigns:readonly Promotion[],now:number):PromotionQuote{
 if(!validPrice(regularPrice))throw new RangeError('Invalid regular price');
 const normal:PromotionQuote={regularPrice,price:regularPrice,savings:0,promotionId:null,promotionName:null};
 let quote=normal;
 // No stacking. Best single valid price wins; tie breaks by stable ID, independent of input order.
 for(const p of campaigns){
  if(promotionStatus(p,now)!=='active'||!p.targets.some(t=>targetKey(t)===targetKey(target)))continue;
  const price=discountedPrice(regularPrice,p.discount);
  if(price===null)continue;
  if(price<quote.price||(price===quote.price&&quote.promotionId!==null&&p.id<quote.promotionId))quote={regularPrice,price,savings:regularPrice-price,promotionId:p.id,promotionName:p.name};
 }
 return quote;
}
export function checkCampaignPrices(p:Promotion,prices:readonly (PromotionTarget&{regularPrice:number;supplierCost?:number|null})[]):{valid:boolean;invalidTargets:PromotionTarget[];lossTargets:PromotionTarget[];unknownCostTargets:PromotionTarget[]}{
 const invalidTargets:PromotionTarget[]=[],lossTargets:PromotionTarget[]=[],unknownCostTargets:PromotionTarget[]=[];
 for(const target of p.targets){
  const formula=prices.find(x=>targetKey(x)===targetKey(target));
  const price=formula?discountedPrice(formula.regularPrice,p.discount):null;
  if(!formula||price===null){invalidTargets.push(target);continue;}
  const cost=formula.supplierCost;
  if(cost===undefined||cost===null||!Number.isSafeInteger(cost)||cost<0)unknownCostTargets.push(target);
  else if(price<cost)lossTargets.push(target);
 }
 return {valid:validatePromotion(p).length===0&&invalidTargets.length===0,invalidTargets,lossTargets,unknownCostTargets};
}
