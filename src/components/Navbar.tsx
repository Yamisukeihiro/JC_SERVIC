import React, {useState,useEffect} from 'react';
import { Sun,Moon,ShoppingBag,Menu,X,MessageCircle } from 'lucide-react';
import {useApp} from '../context/AppContext';
import {SiteLogo} from './SiteLogo';
import {whatsappUrl} from '../config/business';
const links=[['Accueil','#accueil'],['Catalogue','#catalogue'],['Packs','#tarifs'],['FAQ','#faq'],['Contact','#contact']];
export const Navbar: React.FC=()=>{
 const {isDarkMode,toggleDarkMode,cartCount,setIsCartOpen}=useApp();
 const [open,setOpen]=useState(false);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false)};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[]);
 return <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--bg-main)] text-[var(--text-main)]">
   <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-2 h-[72px]">
     <a href="#accueil" aria-label="JC Services — Accueil" onClick={()=>setOpen(false)}><SiteLogo/></a>
     <nav aria-label="Navigation principale" className="hidden lg:flex items-center gap-6 text-sm font-semibold">{links.map(([label,href])=><a className="hover:underline underline-offset-4" key={href} href={href}>{label}</a>)}</nav>
     <div className="flex items-center gap-1.5 sm:gap-2">
       <button type="button" className="jc-icon-btn" aria-label={isDarkMode?'Activer le mode clair':'Activer le mode sombre'} onClick={toggleDarkMode}>{isDarkMode?<Sun size={19}/>:<Moon size={19}/>}</button>
       <button type="button" className="jc-icon-btn relative" aria-label={`Panier (${cartCount} articles)`} onClick={()=>setIsCartOpen(true)}><ShoppingBag size={19}/>{cartCount>0&&<span className="absolute -top-1 -right-1 min-w-5 px-1 h-5 rounded-full bg-[#FFB536] text-[#101331] text-[10px] font-bold flex items-center justify-center">{cartCount}</span>}</button>
       <a className="hidden sm:inline-flex jc-primary items-center gap-2 text-sm font-bold px-4 py-3 rounded-lg" href={whatsappUrl('Bonjour JC Services, je souhaite des renseignements.')} target="_blank" rel="noopener noreferrer"><MessageCircle size={17}/> Contact</a>
       <button className="jc-icon-btn lg:hidden" type="button" aria-label="Menu principal" aria-expanded={open} aria-controls="mobile-navigation" onClick={()=>setOpen(v=>!v)}>{open?<X size={21}/>:<Menu size={21}/>}</button>
     </div>
   </div>
   {open&&<nav id="mobile-navigation" aria-label="Navigation mobile" className="lg:hidden border-t border-[var(--border-subtle)] p-4 grid gap-1">{links.map(([label,href])=><a key={href} href={href} className="px-3 py-3 rounded-lg hover:bg-[var(--bg-elevated)] font-semibold" onClick={()=>setOpen(false)}>{label}</a>)}<a href={whatsappUrl('Bonjour JC Services, je souhaite des renseignements.')} target="_blank" rel="noopener noreferrer" className="jc-primary rounded-lg px-4 py-3 font-bold">WhatsApp</a></nav>}
 </header>
};
