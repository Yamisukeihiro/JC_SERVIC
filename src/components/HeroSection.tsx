import React from 'react';
import {ArrowRight,MessageCircle,MonitorSmartphone,Headphones,Layers} from 'lucide-react';
import { HeroCarousel } from './HeroCarousel';
import { BUSINESS,whatsappUrl } from '../config/business';
import { SERVICES_DATA } from '../data/services';
export const HeroSection:React.FC=()=>(
 <section id="accueil" className="py-5 sm:py-8 lg:py-10">
  <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
   <div className="jc-hero rounded-2xl sm:rounded-3xl relative overflow-hidden px-5 py-9 sm:px-10 sm:py-14 lg:p-14">
    <div className="grid lg:grid-cols-[1.1fr_1fr] gap-9 lg:gap-12 items-center relative z-10">
     <div className="space-y-6 min-w-0">
      <p className="text-[#FFB536] text-xs uppercase font-bold tracking-[.16em]">JC Services · Burkina Faso</p>
      <h1 className="font-extrabold tracking-[-.045em] leading-[1.08] text-4xl sm:text-5xl xl:text-6xl text-white">Vos plateformes,<br/><span className="text-[#FFB536]">votre univers.</span></h1>
      <p className="text-[#D6D8E8] leading-relaxed text-base sm:text-lg max-w-xl">Divertissement, musique, intelligence artificielle, logiciels et accessoires. Retrouvez vos offres numériques au même endroit.</p>
      <div className="flex flex-wrap items-center gap-3">
       <a href="#catalogue" className="jc-primary inline-flex items-center gap-2 px-5 py-3.5 rounded-lg font-bold text-sm">Explorer le catalogue <ArrowRight size={18}/></a>
       <a href={whatsappUrl('Bonjour JC Services, je souhaite découvrir vos offres.')} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-5 py-3.5 border border-white/30 rounded-lg text-white text-sm font-semibold hover:bg-white/10"><MessageCircle size={18}/> WhatsApp</a>
      </div>
      <p className="text-xs sm:text-sm text-[#C0C4DA]">{SERVICES_DATA.length} offres au catalogue · {BUSINESS.whatsappDisplay}</p>
     </div>
     <div className="min-w-0 jc-hero-carousel"><HeroCarousel/></div>
    </div>
   </div>
   <div className="grid sm:grid-cols-3 gap-3 sm:gap-5 mt-4 sm:mt-6">
    {([{icon:Layers,title:'Un catalogue varié',description:'Abonnements, logiciels et accessoires.'},{icon:MonitorSmartphone,title:'Commande simple',description:'Sélectionnez vos offres et préparez votre demande.'},{icon:Headphones,title:'Contact direct',description:'Confirmez les modalités avec nous sur WhatsApp.'}]).map(({icon:Icon,title,description})=><div key={title} className="flex items-start gap-3 p-4 sm:p-5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"><span className="inline-flex items-center justify-center shrink-0 w-10 h-10 rounded-lg bg-[#101331] text-[#FFB536]"><Icon size={20}/></span><div><h2 className="text-sm font-bold">{title}</h2><p className="text-xs sm:text-sm mt-1 leading-relaxed text-[var(--text-muted)]">{description}</p></div></div>)}
   </div>
  </div>
 </section>
);
