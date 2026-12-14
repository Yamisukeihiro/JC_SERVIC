import { trackStoreEvent } from '../domain/analytics';
import React from 'react';
import {
  ShoppingBag,
  ListChecks,
  MessageCircle,
  ArrowRight,
  ShieldCheck,
  Smartphone,
  BookOpen,
} from 'lucide-react';
import { whatsappUrl } from '../../../config/business';

const steps = [
  {
    icon: ShoppingBag,
    title: 'Choisissez vos offres',
    copy: 'Sélectionnez une plateforme, une variante et la formule (1 mois, 3 mois, 6 mois ou 1 an) qui correspond à votre besoin.',
  },
  {
    icon: ListChecks,
    title: 'Vérifiez et préparez le règlement',
    copy: 'Contrôlez vos articles, les durées et le total en FCFA. Choisissez Wave, Orange Money, Moov Money ou MTN MoMo.',
  },
  {
    icon: MessageCircle,
    title: 'Recevez votre accès après validation',
    copy: 'Suivez les instructions de paiement direct si disponibles, ou confirmez sur WhatsApp. La livraison intervient après vérification réelle du transfert.',
  },
] as const;

export const OrderSteps: React.FC = () => (
  <section id="commande" className="store-section store-order">
    <div className="store-shell">
      <div className="store-section-heading">
        <div>
          <p className="store-overline">Comment commander</p>
          <h2>Simple, en trois étapes.</h2>
          <p>Sans compte client obligatoire ni prélèvement automatique.</p>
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

      <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck
            size={19}
            className="shrink-0 mt-0.5 text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
            aria-hidden="true"
          />
          <div>
            <h3 className="text-sm font-bold text-[var(--text-main)]">Aucun débit automatique</h3>
            <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
              Vous initiez vous-même votre transfert Mobile Money après avoir vérifié le titulaire et
              le montant exact.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Smartphone
            size={19}
            className="shrink-0 mt-0.5 text-[var(--jc-amber-text)]"
            aria-hidden="true"
          />
          <div>
            <h3 className="text-sm font-bold text-[var(--text-main)]">4 opérateurs Mobile Money</h3>
            <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
              Wave, Orange Money, Moov Money et MTN MoMo, avec suivi de justificatif ou confirmation
              WhatsApp.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <BookOpen
            size={19}
            className="shrink-0 mt-0.5 text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
            aria-hidden="true"
          />
          <div>
            <h3 className="text-sm font-bold text-[var(--text-main)]">Guides &amp; assistance directe</h3>
            <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
              Consultez nos <a href="/guides/" className="underline underline-offset-4 font-semibold text-[var(--text-main)]">guides pratiques</a> ou demandez confirmation écrite des modalités avant achat.
            </p>
          </div>
        </div>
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
