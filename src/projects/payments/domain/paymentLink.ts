export const MAX_PROOF_BYTES=524288;
export const DIRECT_METHODS=['wave','orange','moov','mtn'] as const;
export type DirectMethod=typeof DIRECT_METHODS[number];
export const directLabels:Record<DirectMethod,string>={wave:'Wave',orange:'Orange Money',moov:'Moov Money',mtn:'MTN MoMo'};
export const isDirectMethod=(v:unknown):v is DirectMethod=>typeof v==='string'&&DIRECT_METHODS.includes(v as DirectMethod);
export const isPaymentToken=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
export const isPhone=(v:unknown):v is string=>typeof v==='string'&&/^\+[1-9][0-9]{7,14}$/.test(v);
export const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
export type PaymentLinkStatus={id:string;amount:number;currency:'XOF';method:DirectMethod;recipient:string|null;holder:string|null;expiresAt:string;proofSubmitted:boolean;verified:boolean;canPay:boolean};
export function parsePaymentStatus(v:unknown):PaymentLinkStatus{
 if(!v||typeof v!=='object')throw Error('Demande indisponible');
 const x=v as Record<string,unknown>;
 if(!uuid(x.id)||typeof x.amount!=='number'||!Number.isSafeInteger(x.amount)||x.amount<=0||x.currency!=='XOF'||!isDirectMethod(x.method)||typeof x.expiresAt!=='string'||!Number.isFinite(Date.parse(x.expiresAt))||typeof x.proofSubmitted!=='boolean'||typeof x.verified!=='boolean'||typeof x.canPay!=='boolean'||(x.verified&&!x.proofSubmitted)||(x.canPay&&(x.proofSubmitted||!isPhone(x.recipient)||typeof x.holder!=='string'||!x.holder.trim()))||(!x.canPay&&(x.recipient!==null||x.holder!==null)))throw Error('Demande invalide');
 return x as PaymentLinkStatus;
}
export const directMessage=(s:PaymentLinkStatus)=>'Bonjour JC Services, ma demande '+s.id+' de '+s.amount+' FCFA via '+directLabels[s.method]+(s.proofSubmitted?' : justificatif déposé sur la plateforme. Merci de vérifier mon règlement.':' : j’ai besoin d’assistance pour le règlement.');
export async function encodeProof(file:File){
 if(!['image/png','image/jpeg'].includes(file.type)||file.size<8||file.size>MAX_PROOF_BYTES)throw Error('Image PNG ou JPEG de 512 Ko maximum.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(file.type==='image/png'&&![137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n)||file.type==='image/jpeg'&&![255,216,255].every((n,i)=>bytes[i]===n))throw Error('Image invalide.');
 let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return {mime:file.type,base64:btoa(binary)};
}
