import { trackStoreEvent } from '../domain/analytics';
import { useApp } from '../context/AppContext';
import React from 'react';
import { MessageCircle } from 'lucide-react';
import { PAYMENT_METHODS } from '../../../data/services';
import { SiteLogo } from '../../../components/SiteLogo';
import { BrandIconBadge } from '../../../components/ServiceIcons';
import { BUSINESS, whatsappUrl } from '../../../config/business';

export const Footer: React.FC = () => {
  const { operatorNames } = useApp();
  return (
  <footer className="store-footer bg-[var(--jc-forest-deep)] text-[#f3f2ec] pt-12 pb-24 md:pb-10 border-t border-white/10">
    <div className="store-shell">
      <div className="grid sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1.1fr] gap-8 pb-8">
        <div className="space-y-4">
          <SiteLogo store />
          <p className="text-lg font-semibold text-[#f3f2ec]">{BUSINESS.slogan}</p>
          <p className="text-sm text-[#c4d2ca] max-w-sm leading-relaxed">
            Découvrez nos abonnements numériques, logiciels et accessoires. Les demandes et
            modalités de commande sont confirmées directement avec JC Services.
          </p>
        </div>

        <div>
          <h2 className="text-sm font-bold uppercase tracking-widest text-[#e3b15c] mb-4">
            Navigation
          </h2>
          <nav aria-label="Pied de page" className="grid gap-2.5 text-sm text-[#dce6df]">
            {[
              ['Accueil', '#accueil'],
              ['Catalogue', '#catalogue'],
              ['Packs', '#tarifs'],
              ['Comment commander', '#commande'],
              ['Questions fréquentes', '#faq'],
              ['Contact', '#contact'],
              ['Guides pratiques', '/guides/'],
            ].map(([name, href]) => (
              <a key={href} className="hover:underline underline-offset-4 w-fit" href={href}
                onClick={href === '#catalogue' ? () => trackStoreEvent('view_catalogue', { source: 'footer' }) : undefined}
              >
                {name}
              </a>
            ))}
          </nav>
        </div>

        <div className="space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-widest text-[#e3b15c]">
            Contact et règlement
          </h2>
          <a
            className="inline-flex items-center gap-2 text-sm font-semibold text-white hover:underline underline-offset-4"
            href={whatsappUrl('Bonjour JC Services, je souhaite des renseignements.')}
            onClick={() => trackStoreEvent('open_whatsapp_contact', { source: 'footer' })}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={16} aria-hidden="true" />
            <span>{BUSINESS.whatsappDisplay}</span>
          </a>
          <div className="flex gap-2 flex-wrap">
            {PAYMENT_METHODS.map((m) => (
              <BrandIconBadge key={m.id} iconKey={m.iconKey} size="sm" />
            ))}
          </div>
          <p className="text-sm text-[#b7c8be] leading-relaxed">
            {operatorNames ? 'Paiement direct avec ' + operatorNames + '. ' : 'Règlement à convenir sur WhatsApp. '}
            Ce numéro sert uniquement à nous contacter. Vérifiez le destinataire avant tout transfert.
          </p>
        </div>
      </div>

      <nav
        aria-label="Informations commerciales"
        className="flex flex-wrap gap-x-5 gap-y-2.5 pb-5 text-sm text-[#cddad2]"
      >
        <a href="/offres/" className="hover:underline underline-offset-4">
          Toutes les fiches
        </a>
        <a href="/informations/" className="hover:underline underline-offset-4">
          Informations commerciales
        </a>
        <a href="/confidentialite/" className="hover:underline underline-offset-4">
          Confidentialité et données
        </a>
        <a href={BUSINESS.managerUrl} rel="nofollow noreferrer" className="hover:underline underline-offset-4">
          Espace équipe · JC Manager
        </a>
      </nav>

      <div className="border-t border-white/12 pt-5 text-sm text-[#a9bbb0]">
        © {new Date().getFullYear()} JC Services. Tous droits réservés.
      </div>
    </div>
  </footer>
);
};
