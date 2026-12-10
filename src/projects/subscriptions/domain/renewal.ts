export type RenewalPrefill={subscriptionId:string;customerId:string;customerName:string;productId:string;duration:string;expiresOn:string};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function prepareRenewal(x:unknown,today:string):RenewalPrefill|null{
 if(!obj(x)||!uuid(x.id)||!date(x.expires_on)||!date(today)||!obj(x.jc_order_items))return null;
 const i=x.jc_order_items;
 if(typeof i.product_id!=='string'||!i.product_id||typeof i.duration!=='string'||!i.duration||typeof i.months!=='number'||!Number.isInteger(i.months)||i.months<1||!obj(i.jc_orders))return null;
 const o=i.jc_orders;
 if(!uuid(o.customer_id)||!obj(o.jc_customers)||typeof o.jc_customers.name!=='string'||!o.jc_customers.name.trim())return null;
 return {subscriptionId:x.id,customerId:o.customer_id,customerName:o.jc_customers.name,productId:i.product_id,duration:i.duration,expiresOn:x.expires_on};
}
