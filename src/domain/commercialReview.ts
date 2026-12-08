// A commercial review is independent of price and stock. Evidence belongs outside Git.
export type ReviewKind='restriction'|'license'|'provenance'|'channel'|'bundle';
export type Review={kind:ReviewKind;state:'pending'|'approved';dependencies?:readonly string[];evidenceRef?:string;reviewedOn?:string};
const pending=(kind:ReviewKind,dependencies?:readonly string[]):Review=>({kind,state:'pending',...(dependencies?{dependencies}:{})});
export const COMMERCIAL_REVIEWS:Readonly<Record<string,Review>>={
 chatgpt:pending('restriction'),'chatgpt-personal':pending('restriction'),
 claude:pending('restriction'),'claude-personal':pending('license'),
 canva:pending('restriction'),capcut:pending('license'),netflix:pending('restriction'),prime:pending('restriction'),iptv:pending('license'),
 spotify:pending('license'),snapchat:pending('license'),'snapchat-annual':pending('license'),
 'airpods-pro-2-standard':pending('provenance'),'airpods-4-standard':pending('provenance'),'airpods-pro-2-premium':pending('provenance'),'airpods-4-premium':pending('provenance'),
 'google-one-400':pending('license'),nordvpn:pending('license'),'icloud-plus':pending('license'),'duolingo-premium':pending('license'),'notion-business':pending('license'),
 'microsoft-office-365':pending('channel'),'cursor-pro':pending('license'),
 'pack-cinema':pending('bundle',['netflix','prime']),'pack-crea':pending('bundle',['canva','capcut']),'pack-ia':pending('bundle',['chatgpt','claude'])
};
export function approvedForSale(id:string,registry:Readonly<Record<string,Review>>=COMMERCIAL_REVIEWS,seen:readonly string[]=[]):boolean{
 if(seen.includes(id)||!Object.hasOwn(registry,id))return false;
 const r=registry[id];
 if(!r||r.state!=='approved'||!r.evidenceRef?.trim()||!r.reviewedOn||!/^\d{4}-\d{2}-\d{2}$/.test(r.reviewedOn)||!Number.isFinite(Date.parse(r.reviewedOn))||new Date(r.reviewedOn).toISOString().slice(0,10)!==r.reviewedOn)return false;
 const expected=COMMERCIAL_REVIEWS[id]?.dependencies??[];
 const deps=r.dependencies??[];
 if(r.kind==='bundle'&&(!deps.length||expected.some(x=>!deps.includes(x))))return false;
 if(expected.some(x=>!deps.includes(x)))return false;
 return deps.every(dep=>approvedForSale(dep,registry,[...seen,id]));
}
export function commercialLabel(id:string):string{
 if(approvedForSale(id))return 'Revue commerciale validée';
 const r=Object.hasOwn(COMMERCIAL_REVIEWS,id)?COMMERCIAL_REVIEWS[id]:undefined;
 if(r?.kind==='restriction')return 'Modalités de vente à vérifier';
 if(r?.kind==='provenance')return 'Provenance à vérifier';
 if(r?.kind==='bundle')return 'Composants du pack à vérifier';
 return 'Autorisation de vente à vérifier';
}
