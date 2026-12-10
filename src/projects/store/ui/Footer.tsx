import React from 'react';
import {PAYMENT_METHODS} from '../../../data/services';
import {SiteLogo} from '../../../components/SiteLogo';
import {BrandIconBadge} from '../../../components/ServiceIcons';
import {BUSINESS,whatsappUrl} from '../../../config/business';
export const Footer:React.FC=()=> <footer className="bg-[#101331] text-[#F9F4E9] pt-12 pb-8">
 <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
  <div className="grid sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr] gap-8 pb-8">
   <div className="space-y-4"><SiteLogo/><p className="text-xl font-bold">{BUSINESS.slogan}</p><p className="text-sm text-[#C7CADD] max-w-sm leading-relaxed">Découvrez nos abonnements numériques, logiciels et accessoires. Les demandes et modalités de commande sont confirmées directement avec JC Services.</p></div>
   <div><h2 className="text-sm font-bold text-[#FFB536] mb-4">Navigation</h2><nav aria-label="Pied de page" className="grid gap-3 text-sm text-[#D6D8E8]">{[['Accueil','#accueil'],['Catalogue','#catalogue'],['Packs','#tarifs'],['Le journal','/guides/'],['Questions fréquentes','#faq'],['Contact','#contact']].map(([name,href])=><a key={href} className="hover:underline" href={href}>{name}</a>)}</nav></div>
   <div className="space-y-4"><h2 className="text-sm font-bold text-[#FFB536]">Contact et règlement</h2><a className="text-sm font-semibold hover:underline" href={whatsappUrl('Bonjour JC Services, je souhaite des renseignements.')} target="_blank" rel="noopener noreferrer">{BUSINESS.whatsappDisplay}</a><div className="flex gap-2 flex-wrap">{PAYMENT_METHODS.map(m=><BrandIconBadge key={m.id} iconKey={m.iconKey} size="sm"/>)}</div><p className="text-xs text-[#C7CADD]">Quatre moyens : Wave, Orange Money, Moov Money et MTN MoMo. Instructions à confirmer sur WhatsApp si le transfert direct est indisponible. Le numéro affiché est un contact, pas une instruction de transfert.</p></div>
  </div>
  <nav aria-label="Informations commerciales" className="flex flex-wrap gap-4 pb-5 text-sm text-[#D6D8E8]"><a href="/offres/" className="hover:underline">Toutes les fiches</a><a href="/informations/" className="hover:underline">Informations commerciales</a><a href="/confidentialite/" className="hover:underline">Confidentialité et données</a><a href={BUSINESS.managerUrl} rel="nofollow noreferrer" className="hover:underline">Espace équipe · JC Manager</a><a href="/manager/" rel="nofollow noreferrer" className="hover:underline">JC Manager · application mobile</a></nav>
  <div className="border-t border-white/15 pt-6 text-xs text-[#C7CADD]">© {new Date().getFullYear()} JC Services. Tous droits réservés.</div>
 </div>
 </footer>;
