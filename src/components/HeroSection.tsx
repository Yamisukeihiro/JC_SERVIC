import React from 'react';
import {ArrowRight,ArrowUpRight,MessageCircle,Play,Headphones,Sparkles,PenTool} from 'lucide-react';
import {BUSINESS,whatsappUrl} from '../config/business';
import {SERVICES_DATA} from '../data/services';
import {BrandIconBadge} from './ServiceIcons';
import {useApp} from '../context/AppContext';
import type {ServiceCategory} from '../types';
const showcases=[{id:'netflix',name:'Netflix',category:'Streaming',tone:'cinema'},{id:'spotify',name:'Spotify',category:'Musique',tone:'music'},{id:'chatgpt',name:'ChatGPT',category:'Intelligence artificielle',tone:'ai'},{id:'canva',name:'Canva',category:'Création',tone:'design'}];
export const HeroSection:React.FC=()=>{
 const {setSelectedServiceModal}=useApp();
 const choose=(category:ServiceCategory)=>{window.dispatchEvent(new CustomEvent('jc:category',{detail:category}));document.getElementById('catalogue')?.scrollIntoView({block:'start'})};
 return <section id="accueil" className="store-hero-section">
  <div className="store-shell">
   <div className="store-hero">
    <div className="store-hero-copy">
     <p className="store-kicker"><span/> L'univers digital à portée de main</p>
     <h1>Vos plateformes,<br/><em>votre univers.</em></h1>
     <p className="store-hero-description">Films, musique, intelligence artificielle, création et accessoires. Retrouvez vos offres favorites en un seul endroit.</p>
     <div className="store-hero-actions"><a className="store-action store-action-gold" href="#catalogue">Découvrir les offres <ArrowRight size={19}/></a><a className="store-hero-contact" href={whatsappUrl('Bonjour JC Services, je souhaite découvrir vos offres.')} target="_blank" rel="noopener noreferrer"><MessageCircle size={18}/> Nous contacter</a></div>
     <div className="store-hero-note"><span>{SERVICES_DATA.length} offres</span><span>·</span><span>Prix en FCFA</span><span>·</span><span>Commande WhatsApp</span></div>
    </div>
    <div className="store-showcase">
     <div className="store-showcase-heading"><span>À découvrir</span><span>JC / 01—04</span></div>
     <div className="store-showcase-grid">{showcases.map(p=>{const item=SERVICES_DATA.find(s=>s.id===p.id);return item&&<button key={p.id} type="button" className={'store-showcase-tile '+p.tone} onClick={()=>setSelectedServiceModal(item)} aria-label={'Découvrir '+p.name}><span className="store-showcase-mark"><BrandIconBadge iconKey={item.iconKey} size="xl"/></span><span className="store-showcase-label"><span><strong>{p.name}</strong><small>{p.category}</small></span><ArrowUpRight size={17}/></span></button>})}</div>
    </div>
   </div>
   <div className="store-quick-nav" aria-label="Accès rapide aux univers">{([{id:'streaming',label:'Films & séries',icon:Play},{id:'music',label:'Musique & social',icon:Headphones},{id:'ai',label:'Intelligence artificielle',icon:Sparkles},{id:'design',label:'Création & design',icon:PenTool}] as const).map(({id,label,icon:Icon})=><button key={id} type="button" onClick={()=>choose(id)}><Icon size={22}/><span>{label}</span><ArrowUpRight size={15}/></button>)}</div>
  </div>
 </section>
};
