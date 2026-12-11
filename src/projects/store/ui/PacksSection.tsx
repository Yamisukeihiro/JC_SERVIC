import React from 'react';
import {ArrowRight,Play,PenTool,Sparkles} from 'lucide-react';
import {useApp} from '../../../context/AppContext';
import {baseUnitPriceFor,durationOptions,promotionFor} from '../../../domain/catalogue';
import {formatFCFA} from '../../../data/services';
import {BrandIconBadge} from '../../../shared/ui/ServiceIcons';
const info={ 'pack-cinema':{title:'Soirées cinéma',icon:Play,tone:'cinema',brands:['netflix','prime']},'pack-crea':{title:'Studio créatif',icon:PenTool,tone:'design',brands:['canva','capcut']},'pack-ia':{title:'Duo intelligence artificielle',icon:Sparkles,tone:'ai',brands:['chatgpt','claude']}};
export const PacksSection:React.FC=()=>{
 const {setSelectedServiceModal,catalogue}=useApp();
 return <section id="tarifs" className="store-section store-packs"><div className="store-shell"><div className="store-section-heading"><div><p className="store-overline">Les formules groupées</p><h2>Deux univers, un pack.</h2><p>Retrouvez vos services complémentaires dans une seule offre.</p></div></div><div className="store-pack-grid">{catalogue.filter(s=>s.category==='packs').map(pack=>{const p=info[pack.id as keyof typeof info];if(!p)return null;const Icon=p.icon;return <article key={pack.id} className={'store-pack '+p.tone}><div className="store-pack-top"><Icon size={23}/><span>PACK JC</span></div><div className="store-pack-brands">{p.brands.map(b=><BrandIconBadge key={b} iconKey={b} size="lg"/>)}</div><h3>{p.title}</h3><p>{pack.description}</p><div className="store-pack-price"><strong>{promotionFor(pack,durationOptions(pack)[0])&&<s className="mr-2 text-xs">{formatFCFA(promotionFor(pack,durationOptions(pack)[0])!.regularPrice)}</s>}{formatFCFA(baseUnitPriceFor(pack))}</strong><small>/ {pack.duration}</small></div><button type="button" className="store-action store-action-light" onClick={()=>setSelectedServiceModal(pack)}>Voir la formule <ArrowRight size={17}/></button></article>})}</div></div></section>
};
