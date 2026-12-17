import { whatsappOnly } from '../../../domain/catalogue';
import { trackStoreEvent } from '../domain/analytics';
import React, { useEffect, useState } from 'react';
import { Home, Grid2X2, ShoppingBag, MessageCircle, RefreshCw, X } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { whatsappUrl } from '../../../config/business';

import { formatFCFA } from '../../../data/services';
import { lockDialogScroll } from '../../../domain/dialogScroll';
import { productKind, durationOptions, unitPriceFor } from '../../../domain/catalogue';

export const MobileBottomBar: React.FC = () => {
  const { cartCount, setIsCartOpen } = useApp();

  const [renew, setRenew] = useState(false);
  const [current, setCurrent] = useState<string>();

  useEffect(() => {
    // Follow the section under the sticky header, including ordinary scrolling.
    if (typeof IntersectionObserver === 'undefined') return;
    let observer: IntersectionObserver;
    const observe = () => {
      observer?.disconnect();
      const sections = ['accueil', 'catalogue'].map((id) => document.getElementById(id));
      // Keep a narrow band just below the header even after rotation.
      const bottom = Math.max(0, window.innerHeight - 97);
      observer = new IntersectionObserver(
        () => {
          const visible = sections.find((section) => {
            const rect = section?.getBoundingClientRect();
            return rect && rect.top <= 96 && rect.bottom > 96;
          });
          setCurrent(visible?.id);
        },
        { rootMargin: `-96px 0px -${bottom}px 0px` },
      );
      for (const section of sections) if (section) observer.observe(section);
    };
    observe();
    window.addEventListener('resize', observe);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', observe);
    };
  }, []);

  return (
    <>
      <nav className="store-mobile-bar" aria-label="Navigation rapide">
        <a href="#accueil" aria-current={current === 'accueil' ? 'location' : undefined}>
          <Home size={20} aria-hidden="true" />
          <span>Accueil</span>
        </a>
        <a
          href="#catalogue"
          aria-current={current === 'catalogue' ? 'location' : undefined}
          onClick={() => window.dispatchEvent(new Event('jc:catalogue'))}
        >
          <Grid2X2 size={20} aria-hidden="true" />
          <span>Catalogue</span>
        </a>
        <button type="button" aria-haspopup="dialog" onClick={() => setRenew(true)}>
          <RefreshCw size={20} aria-hidden="true" />
          <span>Renouveler</span>
        </button>
        <button
          type="button"
          aria-label={`Ouvrir le panier (${cartCount} article${cartCount > 1 ? 's' : ''})`}
          onClick={() => setIsCartOpen(true)}
        >
          <span className="store-mobile-bag">
            <ShoppingBag size={20} aria-hidden="true" />
            {cartCount > 0 && <b>{cartCount}</b>}
          </span>
          <span>Panier</span>
        </button>
      </nav>
      {renew && <RenewalDialog dismiss={() => setRenew(false)} />}
    </>
  );
};

function RenewalDialog({ dismiss }: { dismiss: () => void }) {
  const { catalogue, catalogueCanOrder } = useApp();
  const ref = React.useRef<HTMLDialogElement>(null);
  const opened = React.useRef(false);
  const [id, setId] = useState('');
  const [formula, setFormula] = useState('');
  const subscriptions = catalogue
    .filter((s) => productKind(s) === 'subscription' && s.availability !== 'unavailable')
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const service = subscriptions.find((s) => s.id === id);
  const choices = service && !whatsappOnly(service)
    ? durationOptions(service).map((option) => {
        const price = unitPriceFor(service, option);
        return {
          label: option.label,
          price,
          key: JSON.stringify([service.id, option.label, price]),
        };
      })
    : [];
  const choice = choices.find((o) => o.key === formula);
  const message =
    service && whatsappOnly(service)
      ? 'Bonjour JC Services, je souhaite renouveler Google One. Quelles sont les formules disponibles ?'
      : service && choice
      ? 'Bonjour JC Services, je souhaite renouveler mon abonnement ' +
        service.name +
        ' pour la formule « ' +
        choice.label +
        ' » au tarif indicatif de ' +
        formatFCFA(choice.price) +
        '. Pouvez-vous confirmer sa disponibilité et le montant à régler ?'
      : '';

  useEffect(() => {
    const dialog = ref.current!;
    const unlock = lockDialogScroll();
    dialog.showModal();
    if (!opened.current) {
      opened.current = true;
      trackStoreEvent('open_renewal_modal', { source: 'mobile_bar' });
    }
    return () => {
      dialog.close();
      unlock();
    };
  }, []);

  return (
    <dialog className="v5-renew" ref={ref} aria-labelledby="renew-title" onCancel={dismiss}>
      <div className="v5-heading">
        <h2 id="renew-title">Renouveler un abonnement</h2>
        <button type="button" aria-label="Fermer le renouvellement" onClick={dismiss}>
          <X size={20} />
        </button>
      </div>
      {!catalogueCanOrder || !subscriptions.length ? (
        <p>Les abonnements sont momentanément indisponibles.</p>
      ) : (
        <>
          <label>
            Service à renouveler
            <select
              value={service?.id ?? ''}
              onChange={(e) => {
                setId(e.target.value);
                setFormula('');
              }}
            >
              <option value="">Choisir un service</option>
              {subscriptions.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {service && !whatsappOnly(service) && (
            <label>
              Durée souhaitée
              <select value={choice?.key ?? ''} onChange={(e) => setFormula(e.target.value)}>
                <option value="">Choisir une formule</option>
                {choices.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label} · {formatFCFA(o.price)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {formula && !choice && (
            <p role="alert">Le tarif a changé. Choisissez à nouveau votre formule.</p>
          )}
          {message && (
            <p className="v5-draft" aria-live="polite">
              {message}
            </p>
          )}
          <p>JC Services confirme le renouvellement sur WhatsApp. Aucun paiement automatique.</p>
          {message && (
            <a
              href={whatsappUrl(message)}
              rel="noopener noreferrer"
              target="_blank"
              onClick={() => trackStoreEvent('open_whatsapp_contact', { source: 'mobile_bar' })}
            >
              <MessageCircle size={19} aria-hidden />
              Continuer sur WhatsApp
            </a>
          )}
        </>
      )}
    </dialog>
  );
}
