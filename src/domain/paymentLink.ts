export const MAX_PROOF_BYTES=524288;
export const isPaymentToken=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
export function validCheckoutUrl(v:unknown):v is string{
 return typeof v==='string'&&v.length<=512&&(/^https:\/\/app\.paydunya\.com\/(?:sandbox-checkout|checkout)\/invoice\/[A-Za-z0-9_-]+$/.test(v)||/^https:\/\/checkout\.yengapay\.com\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(v));
}
export type PaymentLinkStatus={amount:number;currency:'XOF';reference:string;expiresAt:string;proofSubmitted:boolean;checkoutUrl:string|null};
export function parsePaymentStatus(v:unknown):PaymentLinkStatus{
 if(!v||typeof v!=='object')throw Error('Lien indisponible');
 const x=v as Record<string,unknown>;
 if(typeof x.amount!=='number'||!Number.isSafeInteger(x.amount)||x.amount<=0||x.currency!=='XOF'||typeof x.reference!=='string'||!/^[0-9a-f]{8}$/.test(x.reference)||typeof x.expiresAt!=='string'||!Number.isFinite(Date.parse(x.expiresAt))||typeof x.proofSubmitted!=='boolean'||(x.proofSubmitted?x.checkoutUrl!==null:!validCheckoutUrl(x.checkoutUrl)))throw Error('Lien invalide');
 return x as PaymentLinkStatus;
}
export async function encodeProof(file:File){
 if(!['image/png','image/jpeg'].includes(file.type)||file.size<8||file.size>MAX_PROOF_BYTES)throw Error('Image PNG ou JPEG de 512 Ko maximum.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(file.type==='image/png'&&![137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n)||file.type==='image/jpeg'&&![255,216,255].every((n,i)=>bytes[i]===n))throw Error('Image invalide.');
 let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return {mime:file.type,base64:btoa(binary)};
}
