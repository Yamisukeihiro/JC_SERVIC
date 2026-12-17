import { trackStoreEvent } from '../domain/analytics';
import { useApp } from '../context/AppContext';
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
    title: 'Confirmez le montant',
    copy: 'Attendez la confirmation du montant et du destinataire par JC Services sur WhatsApp avant de régler.',
  },
  {
    icon: MessageCircle,
    title: 'Recevez votre accès',
    copy: 'Envoyez votre justificatif. Nous vous guidons pour activer votre accès après vérification du paiement.',
  },
] as const;

export const OrderSteps: React.FC = () => {
  const { operatorNames } = useApp();
  return (
  <section id="commande" className="store-section store-order">
    <div className="store-shell">
      <div className="store-section-heading">
        <div>
          <p className="store-overline">Comment commander</p>
          <h2>Votre commande en trois étapes.</h2>
          <p>Sans compte JC Store ni débit automatique.</p>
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
            <p>{i === 1 && operatorNames
              ? 'Sur WhatsApp, confirmez le destinataire et le total. Pour payer directement, suivez les instructions du panier avec ' + operatorNames + '.'
              : copy}</p>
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
