import React,{useEffect,useRef,useState} from 'react';
import {X,Check,ShoppingBag,MessageCircle,Copy} from 'lucide-react';
import {useApp} from '../../../context/AppContext';
import {BrandIconBadge} from '../../../shared/ui/ServiceIcons';
import {familyOf,variantsFor,variantLabel,relatedServices} from '../domain/storeCatalogue';
import {formatFCFA} from '../../../data/services';
import {durationOptions,productKind,unitPriceFor,promotionFor,baseUnitPriceFor} from '../../../domain/catalogue';
import {publicOffer,offerPath} from '../../../domain/publicOffer';
import {lockDialogScroll} from '../../../domain/dialogScroll';
import {whatsappUrl} from '../../../config/business';
export const ServiceDetailModal:React.FC=()=>{
 const {selectedServiceModal:service,initialProductDuration,setSelectedServiceModal,addToCart,setIsCartOpen,catalogue,catalogueCanOrder}=useApp();
 const dialog=useRef<HTMLDialogElement>(null);
 const [shareStatus,setShareStatus]=useState('');
 useEffect(()=>setShareStatus(''),[service]);
 const [choice,setChoice]=useState<{id:string;label:string}|null>(null);
 useEffect(()=>{
  const el=dialog.current;
  if(service&&el&&!el.open)el.showModal();
  if(!service&&el?.open)el.close();
  if(!service)return;
  return lockDialogScroll();
 },[service]);
 const close=()=>{dialog.current?.close();setSelectedServiceModal(null);setChoice(null)};
 const options=service?durationOptions(service):[];
 const selected=options.find(o=>choice?.id===service?.id&&choice?.label===o.label)??options.find(o=>o.label===initialProductDuration)??options[0];
 const variants=service?variantsFor(catalogue,service):[];
 const related=service?relatedServices(catalogue,service):[];
 const price=service&&selected?unitPriceFor(service,selected):0;
 const promo=service&&selected?promotionFor(service,selected):undefined;
 const physical=service?productKind(service)==='physical':false;
 const display=service?publicOffer(service):null;
 const copyOffer=async()=>{if(!service)return;try{await navigator.clipboard.writeText(new URL(offerPath(service.id),window.location.origin).href);setShareStatus('Lien copié.')}catch{setShareStatus('Ouvrez la fiche pour copier son adresse.')}};
 return <dialog ref={dialog} aria-labelledby="product-title" onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}} className="jc-product-dialog w-[calc(100%-24px)] max-w-xl max-h-[90dvh] p-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-main)]">
 {service&&selected&&<div className="flex flex-col max-h-[90dvh]">
  <header className="flex items-start gap-4 p-5 sm:p-6 border-b border-[var(--border-subtle)]"><BrandIconBadge iconKey={service.iconKey} logoUrl={service.logoUrl} size="xl"/><div className="flex-1 min-w-0"><p className="jc-eyebrow">{physical?'Accessoire':service.category==='packs'?'Pack':'Offre numérique'}</p><h2 id="product-title" className="font-extrabold text-xl leading-snug mt-2">{service?familyOf(service).title:''}</h2><p className="text-sm text-[var(--text-muted)] mt-2">{service.name}</p></div><button autoFocus aria-label="Fermer la fiche produit" type="button" className="jc-icon-btn" onClick={close}><X size={20}/></button></header>
  <div className="overflow-y-auto p-5 sm:p-6 space-y-6">
   {variants.length>1&&<fieldset><legend className="font-bold text-sm mb-3">Choisissez votre variante</legend><div className="store-variant-grid">{variants.map(v=><label key={v.id} className={'store-variant '+(v.id===service.id?'is-selected':'')}><input type="radio" name="product-variant" checked={v.id===service.id} onChange={()=>{setChoice(null);setSelectedServiceModal(v)}}/><span><strong>{variantLabel(v)}</strong><small>{formatFCFA(baseUnitPriceFor(v))} / {v.duration}</small></span></label>)}</div></fieldset>}
   <div><h3 className="font-bold text-sm mb-2">Présentation</h3><p className="text-sm leading-relaxed text-[var(--text-muted)]">{display?.description}</p>{service.category==='accessories'&&<p className="mt-2 text-xs text-[var(--text-muted)]">Photos, provenance et authenticité à confirmer auprès de JC Services.</p>}</div>
   <fieldset><legend className="font-bold text-sm mb-3">{physical?'Unité de vente':'Choisissez votre formule'}</legend><div className="grid sm:grid-cols-2 gap-2">{options.map(o=><label key={o.label} className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${selected.label===o.label?'border-[#C58B28] bg-[var(--bg-elevated)]':'border-[var(--border-subtle)]'}`}><input type="radio" name="product-duration" checked={selected.label===o.label} onChange={()=>setChoice({id:service.id,label:o.label})} className="mt-1 accent-[#A45510]"/><span><span className="text-sm font-bold block">{o.label}</span><span className="text-xs text-[var(--text-muted)]">{promotionFor(service,o)&&<s className="mr-2">{formatFCFA(promotionFor(service,o)!.regularPrice)}</s>}{formatFCFA(unitPriceFor(service,o))}</span></span></label>)}</div></fieldset>
   <div><h3 className="font-bold text-sm mb-3">Informations à vérifier</h3><ul className="space-y-2 text-sm text-[var(--text-muted)]">{(display?.details??[]).map((feature,i)=><li key={i} className="flex gap-2"><Check size={16} className="shrink-0 text-[var(--text-main)]"/>{feature}</li>)}</ul></div>
   <div className="rounded-xl bg-[var(--bg-elevated)] p-4 text-xs leading-relaxed text-[var(--text-muted)]"><p className="font-bold text-[var(--text-main)] mb-1">Conditions à confirmer</p><p className="font-semibold mb-1">{display?.commercialStatus}</p><p>Délai : {display?.delivery}. Garantie : {display?.guarantee}. Confirmez les modalités et la disponibilité avec JC Services avant tout règlement.</p></div>
   {related.length>0&&<div><h3 className="font-bold text-sm mb-3">À découvrir aussi</h3><div className="space-y-2">{related.map(s=><button key={s.id} type="button" className="store-related" onClick={()=>{setChoice(null);setSelectedServiceModal(s)}}><BrandIconBadge iconKey={s.iconKey} logoUrl={s.logoUrl} size="sm"/><span>{familyOf(s).title}</span><strong>{formatFCFA(baseUnitPriceFor(s))}</strong></button>)}</div></div>}
  </div>
  <div className="px-5 pb-3 flex flex-wrap items-center gap-3"><a className="text-sm underline" href={offerPath(service.id)}>Ouvrir la fiche partageable</a><button type="button" className="jc-secondary flex items-center gap-2 rounded-lg p-2 text-xs font-bold" onClick={copyOffer}><Copy size={15}/> Copier le lien</button><span role="status" className="text-xs text-[var(--text-muted)]">{shareStatus}</span></div>
  <footer className="border-t border-[var(--border-subtle)] p-5 sm:p-6 flex flex-col gap-3"><div className="flex justify-between items-baseline gap-2"><span className="text-xs text-[var(--text-muted)]">{promo?<>{promo.promotionName} · <s>{formatFCFA(promo.regularPrice)}</s></>:'Total indicatif'}</span><strong className="text-2xl font-extrabold tabular-nums">{formatFCFA(price)}</strong></div><div className="grid grid-cols-2 gap-2"><button type="button" className="jc-primary rounded-lg py-3 px-2 text-xs sm:text-sm font-bold flex justify-center items-center gap-1" disabled={!catalogueCanOrder} onClick={()=>{addToCart(service,selected.label);close();setIsCartOpen(true)}}><ShoppingBag size={16}/> Ajouter au panier</button><a href={whatsappUrl(catalogueCanOrder?`Bonjour JC Services, je souhaite commander ${service.name} (${selected.label}) pour ${formatFCFA(price)}. Merci de confirmer les modalités.`:`Bonjour JC Services, pourriez-vous confirmer le tarif actuel de ${service.name} ?`)} target="_blank" rel="noopener noreferrer" className="jc-secondary rounded-lg py-3 px-2 text-xs sm:text-sm font-bold flex justify-center items-center gap-1"><MessageCircle size={16}/> WhatsApp</a></div></footer>
 </div>}
 </dialog>
};
