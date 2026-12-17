import {SERVICES_DATA} from '../data/services.ts';
import {durationOptions,unitPriceFor,whatsappOnly} from './catalogue.ts';

export const PUBLIC_CATALOGUE_PATH='/catalogue-version.json';
export function cataloguePayload(){
 return {schema:'jc-public-catalogue-v1' as const,currency:'XOF' as const,products:SERVICES_DATA.map(s=>whatsappOnly(s)
   ? {id:s.id,name:s.name,category:s.category,channel:'whatsapp' as const,prices:[]}
   : ({id:s.id,name:s.name,category:s.category,baseDuration:s.duration,basePrice:s.basePrice,prices:durationOptions(s).map(o=>({duration:o.label,unitPrice:unitPriceFor(s,o)}))}))};
}
export type PublicCatalogue={version:string;payload:ReturnType<typeof cataloguePayload>};
export async function catalogueDigest(value:unknown){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 const hash=await globalThis.crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function createPublicCatalogue():Promise<PublicCatalogue>{
 const payload=cataloguePayload();
 return {version:await catalogueDigest(payload),payload};
}
// Only a canonical, exact match to this build is accepted. No activation or repricing.
export async function verifyPublicCatalogue(value:unknown):Promise<PublicCatalogue>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Instantané invalide');
 const v=value as Record<string,unknown>;
 if(Object.keys(v).length!==2||typeof v.version!=='string'||!/^([0-9a-f]{64})$/.test(v.version))throw Error('Version invalide');
 const local=await createPublicCatalogue();
 if(v.version!==local.version||JSON.stringify(v.payload)!==JSON.stringify(local.payload))throw Error('Version Store différente');
 return local;
}
