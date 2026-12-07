import React,{useMemo,useState} from 'react';
import {Search,X,ShoppingBag,ArrowUpRight,MessageCircle,SlidersHorizontal} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {SERVICES_DATA,formatFCFA} from '../data/services';
import {CATEGORIES,filterCatalogue,type SortOrder} from '../domain/catalogueSearch';
import {productKind,durationOptions} from '../domain/catalogue';
import type {ServiceCategory} from '../types';
import {BrandIconBadge} from './ServiceIcons';
import {whatsappUrl} from '../config/business';
const quick=['Netflix','ChatGPT','Canva','IPTV','AirPods','Google One','Notion','Cursor'];
export const CatalogueSection:React.FC=()=>{
 const {addToCart,setIsCartOpen,setSelectedServiceModal}=useApp();
 const [category,setCategory]=useState<ServiceCategory>('all');
 const [query,setQuery]=useState('');
 const [sort,setSort]=useState<SortOrder>('default');
 const results=useMemo(()=>filterCatalogue(SERVICES_DATA,category,query,sort),[category,query,sort]);
 const reset=()=>{setCategory('all');setQuery('');setSort('default')};
 return <section id="catalogue" className="py-12 sm:py-20 bg-[var(--bg-subtle)] border-y border-[var(--border-subtle)]">
  <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
   <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 mb-7">
    <div><p className="jc-eyebrow">La boutique JC Services</p><h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-2">Explorez nos univers.</h2><p className="text-[var(--text-muted)] text-sm sm:text-base mt-3 max-w-xl">Abonnements, logiciels et accessoires : choisissez les offres qui correspondent à vos besoins.</p></div>
    <div className="relative w-full lg:max-w-md"><Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={19}/><input aria-label="Rechercher une offre" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Netflix, AirPods, Canva…" className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] pl-12 pr-12 py-4 text-sm"/>{query&&<button type="button" onClick={()=>setQuery('')} aria-label="Effacer la recherche" className="absolute right-2 top-1/2 -translate-y-1/2 jc-icon-btn"><X size={17}/></button>}</div>
   </div>
   <div className="flex flex-wrap items-center gap-2 mb-5"><span className="text-xs text-[var(--text-muted)]">Suggestions :</span>{quick.map(q=><button key={q} type="button" onClick={()=>{setCategory('all');setQuery(q)}} className="jc-chip text-xs" aria-pressed={query===q}>{q}</button>)}</div>
   <div className="grid lg:grid-cols-[215px_minmax(0,1fr)] gap-5 lg:gap-8 items-start">
    <aside aria-label="Catégories du catalogue" className="lg:sticky lg:top-24 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 lg:p-4">
     <p className="hidden lg:flex items-center gap-2 text-sm font-bold mb-3"><SlidersHorizontal size={16}/> Catégories</p>
     <div className="flex lg:flex-col gap-2 overflow-x-auto pb-1 lg:pb-0">{CATEGORIES.map(c=><button key={c.id} type="button" aria-pressed={category===c.id} onClick={()=>setCategory(c.id)} className="jc-chip whitespace-nowrap lg:whitespace-normal lg:text-left lg:w-full">{c.label}</button>)}</div>
    </aside>
    <div className="min-w-0">
     <div className="flex flex-wrap items-center justify-between gap-3 mb-4"><p role="status" className="text-sm font-semibold">{results.length} offre{results.length===1?'':'s'} <span className="text-[var(--text-muted)] font-normal">sur {SERVICES_DATA.length}</span></p><label className="flex gap-2 items-center text-xs font-semibold text-[var(--text-muted)]">Trier <select value={sort} onChange={e=>setSort(e.target.value as SortOrder)} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-main)] px-2 py-2 text-sm"><option value="default">Catalogue</option><option value="price-asc">Prix croissant</option><option value="price-desc">Prix décroissant</option><option value="name">Nom A–Z</option></select></label></div>
     {!results.length?<div className="text-center p-8 sm:p-12 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl"><Search className="mx-auto mb-4" size={30}/><h3 className="text-lg font-bold">Aucun résultat</h3><p className="text-sm text-[var(--text-muted)] my-3">Essayez un autre mot-clé ou réinitialisez les filtres.</p><button type="button" className="jc-primary rounded-lg px-4 py-3 text-sm font-bold" onClick={reset}>Réinitialiser</button></div>:
     <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">{results.map(service=>{
      const kind=productKind(service);
      const unit=durationOptions(service)[0];
      return <article key={service.id} className="jc-product-card flex flex-col min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5">
       <div className="flex items-start justify-between gap-2 mb-4"><BrandIconBadge iconKey={service.iconKey} size="xl"/><span className="text-[10px] font-semibold rounded-md px-2 py-1 bg-[var(--bg-elevated)] text-[var(--text-muted)]">{kind==='physical'?'Accessoire':service.category==='packs'?'Pack':'Numérique'}</span></div>
       <p className="jc-eyebrow text-[10px]">{CATEGORIES.find(c=>c.id===service.category)?.label}</p>
       <h3 className="text-base font-extrabold leading-snug mt-1">{service.name}</h3>
       <p className="mt-2 text-xs text-[var(--text-muted)] leading-relaxed line-clamp-3">{service.description}</p>
       <div className="mt-3 flex-1"><p className="text-xs text-[var(--text-muted)]">{service.accountType}</p></div>
       <div className="mt-5 pt-4 border-t border-[var(--border-subtle)]"><div className="flex flex-wrap gap-x-2 items-baseline"><strong className="text-xl font-extrabold tracking-tight tabular-nums">{formatFCFA(service.basePrice)}</strong><span className="text-xs text-[var(--text-muted)]">/ {service.duration}</span></div>{service.oldPrice&&<p className="text-xs line-through text-[var(--text-muted)] mt-1">{formatFCFA(service.oldPrice)}</p>}</div>
       <div className="grid grid-cols-2 gap-2 mt-4"><button type="button" className="jc-primary rounded-lg px-2 py-3 text-xs font-bold flex items-center justify-center gap-1" onClick={()=>{addToCart(service);setIsCartOpen(true)}} aria-label={`Ajouter ${service.name} au panier`}><ShoppingBag size={15}/> Panier</button><button type="button" className="jc-secondary rounded-lg px-2 py-3 text-xs font-bold flex items-center justify-center gap-1" onClick={()=>setSelectedServiceModal(service)} aria-label={`Détails de ${service.name}`}>Détails <ArrowUpRight size={15}/></button></div>
       <a href={whatsappUrl(`Bonjour JC Services, je souhaite commander ${service.name} (${unit.label}) au tarif indicatif de ${formatFCFA(service.basePrice)}. Merci de confirmer les modalités.`)} target="_blank" rel="noopener noreferrer" className="mt-3 text-xs text-center text-[var(--text-muted)] hover:underline flex items-center justify-center gap-1"><MessageCircle size={14}/> Commander sur WhatsApp</a>
      </article>
     })}</div>}
    </div>
   </div>
  </div>
 </section>
};
