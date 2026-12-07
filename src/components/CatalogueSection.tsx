import React,{useMemo,useState,useEffect} from 'react';
import {Search,X,ShoppingBag,ArrowUpRight,SlidersHorizontal,ArrowRight,Grid2X2,Play,Headphones,Sparkles,PenTool,Package,Cloud,GraduationCap,Laptop,Layers} from 'lucide-react';
import {useApp} from '../context/AppContext';
import {SERVICES_DATA,formatFCFA} from '../data/services';
import {CATEGORIES,filterCatalogue,type SortOrder} from '../domain/catalogueSearch';
import {productKind} from '../domain/catalogue';
import type {ServiceCategory} from '../types';
import {BrandIconBadge} from './ServiceIcons';
const icons={all:Grid2X2,ai:Sparkles,design:PenTool,streaming:Play,music:Headphones,accessories:Package,storage:Cloud,training:GraduationCap,office:Laptop,packs:Layers};
const order:ServiceCategory[]=['all','streaming','music','ai','design','accessories','storage','office','training','packs'];
const groups=order.map(id=>CATEGORIES.find(c=>c.id===id)!).filter(Boolean);
export const CatalogueSection:React.FC=()=>{
 const {addToCart,setSelectedServiceModal}=useApp();
 const [category,setCategory]=useState<ServiceCategory>('all');
 const [query,setQuery]=useState('');
 const [sort,setSort]=useState<SortOrder>('default');
 const [limit,setLimit]=useState(8);
 const [filters,setFilters]=useState(false);
 const results=useMemo(()=>filterCatalogue(SERVICES_DATA,category,query,sort),[category,query,sort]);
 const selectCategory=(id:ServiceCategory)=>{setCategory(id);setQuery('');setLimit(8);setFilters(false)};
 useEffect(()=>{const onCategory=(e:Event)=>{const id=(e as CustomEvent).detail;if(groups.some(c=>c.id===id))selectCategory(id)};window.addEventListener('jc:category',onCategory);return()=>window.removeEventListener('jc:category',onCategory)},[]);
 const reset=()=>{selectCategory('all');setSort('default')};
 return <section id="catalogue" className="store-section store-catalogue">
  <div className="store-shell">
   <div className="store-section-heading"><div><p className="store-overline">La boutique</p><h2>Explorez le catalogue.</h2><p>Choisissez votre plateforme ou votre accessoire.</p></div><span className="store-section-index">01 / CATALOGUE</span></div>
   <div className="store-search-row"><div className="store-search"><Search size={21}/><input id="catalogue-search" aria-label="Rechercher dans le catalogue" type="search" value={query} onChange={e=>{setQuery(e.target.value);setLimit(8)}} placeholder="Rechercher Netflix, Canva, AirPods…"/>{query&&<button type="button" className="store-icon" aria-label="Effacer la recherche" onClick={()=>{setQuery('');setLimit(8)}}><X size={18}/></button>}</div><button type="button" className="store-filter-toggle store-action store-action-outline" aria-expanded={filters} aria-controls="store-categories" onClick={()=>setFilters(v=>!v)}><SlidersHorizontal size={18}/> Catégories</button></div>
   <div className="store-catalogue-layout">
    <aside id="store-categories" className={'store-categories '+(filters?'is-open':'')} aria-label="Catégories du catalogue"><h3>Les univers</h3>{groups.map(c=>{const Icon=icons[c.id];const count=c.id==='all'?SERVICES_DATA.length:SERVICES_DATA.filter(s=>s.category===c.id).length;return <button key={c.id} type="button" aria-pressed={category===c.id} onClick={()=>selectCategory(c.id)}><Icon size={18}/><span>{c.label}</span><small>{count}</small></button>})}</aside>
    <div className="min-w-0"><div className="store-results"><div><p role="status"><strong>{results.length}</strong> offre{results.length===1?'':'s'} <span className="store-current-category">· {groups.find(c=>c.id===category)?.label}</span></p>{(query||category!=='all'||sort!=='default')&&<button type="button" onClick={reset} className="store-reset">Réinitialiser</button>}</div><label>Trier <select value={sort} onChange={e=>{setSort(e.target.value as SortOrder);setLimit(8)}}><option value="default">Par défaut</option><option value="price-asc">Prix croissant</option><option value="price-desc">Prix décroissant</option><option value="name">Nom A–Z</option></select></label></div>
     {results.length===0?<div className="store-empty"><Search size={32}/><h3>Aucune offre trouvée</h3><p>Essayez un autre mot-clé ou une autre catégorie.</p><button type="button" onClick={reset} className="store-action store-action-dark">Tout afficher</button></div>:<div className="store-product-grid">{results.slice(0,limit).map(service=>{
       const kind=productKind(service);
       return <article key={service.id} className="store-product">
        <button type="button" className={'store-product-art art-'+service.iconKey} onClick={()=>setSelectedServiceModal(service)} aria-label={'Voir les détails de '+service.name}><span className="store-art-mark"><BrandIconBadge iconKey={service.iconKey} size="xl"/></span><span className="store-art-arrow"><ArrowUpRight size={17}/></span></button>
        <div className="store-product-info"><span className="store-product-type">{kind==='physical'?'Accessoire':service.category==='packs'?'Pack':groups.find(c=>c.id===service.category)?.label}</span><button type="button" className="store-product-name" onClick={()=>setSelectedServiceModal(service)}>{service.name}</button><p className="store-product-account">{service.accountType}</p>
        <div className="store-product-price"><strong>{formatFCFA(service.basePrice)}</strong><small>/ {service.duration}</small></div>{service.oldPrice&&<del className="store-old-price">{formatFCFA(service.oldPrice)}</del>}
        <div className="store-product-actions"><button type="button" className="store-action store-action-dark" onClick={()=>setSelectedServiceModal(service)}>Choisir <ArrowRight size={15}/></button><button type="button" className="store-icon store-add" aria-label={'Ajouter '+service.name+' au panier'} title="Ajouter au panier" onClick={()=>addToCart(service)}><ShoppingBag size={18}/><span>+</span></button></div></div>
       </article>
     })}</div>}
     {results.length>limit&&<div className="store-more"><p>{Math.min(limit,results.length)} offres affichées sur {results.length}</p><button type="button" className="store-action store-action-outline" onClick={()=>setLimit(n=>n+8)}>Afficher plus d'offres <ArrowRight size={17}/></button></div>}
    </div>
   </div>
  </div>
 </section>
};
