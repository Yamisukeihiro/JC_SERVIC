import React,{useState,useEffect} from 'react';
import {Sun,Moon,ShoppingBag,Menu,X,Search,MessageCircle} from 'lucide-react';
import {useApp} from '../../../context/AppContext';
import {SiteLogo} from '../../../shared/ui/SiteLogo';
import {BUSINESS,whatsappUrl} from '../../../config/business';
const links=[['Catalogue','#catalogue'],['Packs','#tarifs'],['Le journal','#journal'],['Commander','#commande'],['Aide','#faq']];
export const Navbar:React.FC=()=>{
 const {isDarkMode,toggleDarkMode,cartCount,setIsCartOpen}=useApp();
 const [open,setOpen]=useState(false);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false)};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[]);
 const search=()=>{setOpen(false);document.getElementById('catalogue-search')?.focus();document.getElementById('catalogue')?.scrollIntoView({block:'start'})};
 return <header className="store-header">
  <div className="store-utility"><div className="store-shell"><span>Services numériques & accessoires · Burkina Faso</span><a href={whatsappUrl('Bonjour JC Services, je souhaite des renseignements.')} target="_blank" rel="noopener noreferrer"><MessageCircle size={14}/> {BUSINESS.whatsappDisplay}</a></div></div>
  <div className="store-shell store-nav">
   <a href="#accueil" aria-label="JC Services — Accueil" onClick={()=>setOpen(false)}><SiteLogo store/></a>
   <nav className="store-nav-links" aria-label="Navigation principale">{links.map(([label,href])=><a key={href} href={href}>{label}</a>)}</nav>
   <div className="store-nav-actions">
    <button type="button" className="store-icon" aria-label="Rechercher une offre" onClick={search}><Search size={21}/></button>
    <button type="button" className="store-icon store-desktop-theme" aria-label={isDarkMode?'Activer le mode clair':'Activer le mode sombre'} onClick={toggleDarkMode}>{isDarkMode?<Sun size={20}/>:<Moon size={20}/>}</button>
    <button type="button" className="store-bag" aria-label={`Panier (${cartCount} articles)`} onClick={()=>setIsCartOpen(true)}><ShoppingBag size={19}/><span className="store-bag-label">Panier</span><span className="store-count">{cartCount}</span></button>
    <button type="button" className="store-icon store-menu" aria-label="Menu principal" aria-expanded={open} aria-controls="store-mobile-menu" onClick={()=>setOpen(v=>!v)}>{open?<X size={22}/>:<Menu size={22}/>}</button>
   </div>
  </div>
  {open&&<nav id="store-mobile-menu" aria-label="Navigation mobile" className="store-mobile-menu store-shell">{links.map(([label,href])=><a key={href} href={href} onClick={()=>setOpen(false)}>{label}</a>)}<a href="#contact" onClick={()=>setOpen(false)}>Contact</a><button type="button" onClick={()=>{toggleDarkMode();setOpen(false)}}>{isDarkMode?'Thème clair':'Thème sombre'}</button></nav>}
 </header>
};
