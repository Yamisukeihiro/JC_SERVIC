import { trackStoreEvent } from '../domain/analytics';
import React from 'react';
import {
  ShoppingBag,
  ListChecks,
  MessageCircle,
  ArrowRight,
} from 'lucide-react';
import { whatsappUrl } from '../../../config/business';

const steps = [
  {
    icon: ShoppingBag,
    title: 'Choisissez une offre',
    copy: 'Ajoutez la formule au panier. Pour les offres sur demande, choisissez-la avec nous sur WhatsApp.',
  },
  {
    icon: ListChecks,
    title: 'Envoyez votre demande',
    copy: 'Ouvrez WhatsApp depuis le panier, vérifiez le message et envoyez-le à JC Services.',
  },
  {
    icon: MessageCircle,
    title: 'Finalisez sur WhatsApp',
    copy: 'Nous vous confirmons le tarif et le délai dans la discussion, puis nous vous guidons pour l’activation ou la livraison.',
  },
] as const;

export const OrderSteps: React.FC = () => {
  return (
  <section id="commande" className="store-section store-order">
    <div className="store-shell">
      <div className="store-section-heading">
        <div>
          <p className="store-overline">Comment commander</p>
          <h2>Votre commande en trois étapes.</h2>
          <p>Aucun compte JC Store nécessaire.</p>
        </div>
      </div>

      <div className="store-steps">
        {steps.map(({ icon: Icon, title, copy }, i) => (
          <article key={title}>
            <div>
              <Icon size={25} aria-hidden="true" />
              <span>0{i + 1}</span>
            </div>
            <h3>{title}</h3>
            <p>{copy}</p>
          </article>
        ))}
      </div>

      <a
        className="store-help-link"
        href={whatsappUrl('Bonjour JC Services, pouvez-vous me guider pour commander ?')}
        onClick={() => trackStoreEvent('open_whatsapp_contact', { source: 'order_guide' })}
        target="_blank"
        rel="noopener noreferrer"
      >
        <span>Besoin d’aide pour commander ?</span>
        <ArrowRight size={17} aria-hidden="true" />
      </a>
    </div>
  </section>
);
};
