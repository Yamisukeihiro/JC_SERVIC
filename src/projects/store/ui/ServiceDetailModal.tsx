import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Check,
  ShoppingBag,
  MessageCircle,
  Copy,
  ExternalLink,
  ShieldCheck,
  CreditCard,
  Clock,
  ChevronDown,
  Tag,
  ArrowRight,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { BrandIconBadge } from '../../../shared/ui/ServiceIcons';
import {
  familyOf,
  variantsFor,
  variantLabel,
  complementaryServices,
} from '../domain/storeCatalogue';
import { formatFCFA } from '../../../data/services';
import {
  durationOptions,
  productKind,
  unitPriceFor,
  promotionFor,
  baseUnitPriceFor,
} from '../../../domain/catalogue';
import { publicOffer, offerPath } from '../../../domain/publicOffer';
import { lockDialogScroll } from '../../../domain/dialogScroll';
import { whatsappUrl } from '../../../config/business';

import { useStoreMobile } from './MobileBottomBar';

function OfferInfo({ title, children }: React.PropsWithChildren<{ title: string }>) {
  const mobile = useStoreMobile();
  if (!mobile) return <>{children}</>;
  return (
    <details className="phone-fold">
      <summary>
        {title}
        <ChevronDown size={18} aria-hidden />
      </summary>
      <div className="space-y-4 pb-3">{children}</div>
    </details>
  );
}

function formatPromoDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export const ServiceDetailModal: React.FC = () => {
  const {
    selectedServiceModal: service,
    initialProductDuration,
    setSelectedServiceModal,
    addToCart,
    setIsCartOpen,
    catalogue,
    catalogueCanOrder,
  } = useApp();
  const mobile = useStoreMobile();
  const dialog = useRef<HTMLDialogElement>(null);
  const [shareStatus, setShareStatus] = useState('');
  const [choice, setChoice] = useState<{ id: string; label: string } | null>(null);

  useEffect(() => setShareStatus(''), [service]);

  useEffect(() => {
    const el = dialog.current;
    if (service && el && !el.open) el.showModal();
    if (!service && el?.open) el.close();
    if (!service) return;
    return lockDialogScroll();
  }, [service]);

  const close = () => {
    dialog.current?.close();
    setSelectedServiceModal(null);
    setChoice(null);
  };

  const options = service ? durationOptions(service) : [];
  const selected =
    options.find((o) => choice?.id === service?.id && choice?.label === o.label) ??
    options.find((o) => o.label === initialProductDuration) ??
    options[0];
  const variants = service ? variantsFor(catalogue, service) : [];
  const complementary = useMemo(
    () => (service ? complementaryServices(catalogue, service, 2) : []),
    [catalogue, service],
  );
  const price = service && selected ? unitPriceFor(service, selected) : 0;
  const promo = service && selected ? promotionFor(service, selected) : undefined;
  const promoSavings = promo ? promo.regularPrice - promo.price : 0;
  const promoPercent = promo
    ? Math.max(1, Math.round((promoSavings / promo.regularPrice) * 100))
    : 0;
  const physical = service ? productKind(service) === 'physical' : false;
  const display = service ? publicOffer(service) : null;
  const unavailable = service?.availability === 'unavailable';
  const canOrderThis = catalogueCanOrder && !unavailable;

  const copyOffer = async () => {
    if (!service) return;
    try {
      await navigator.clipboard.writeText(
        new URL(offerPath(service.id), window.location.origin).href,
      );
      setShareStatus('Lien copié.');
    } catch {
      setShareStatus('Ouvrez la fiche pour copier son adresse.');
    }
  };

  const handleAddToCart = () => {
    if (!service || !selected || !canOrderThis) return;
    addToCart(service, selected.label, true);
    close();
    setIsCartOpen(true);
  };

  const handleDirectPay = () => {
    if (!service || !selected || !canOrderThis) return;
    addToCart(service, selected.label, true);
    close();
    setIsCartOpen(true);
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('jc:focus-payment'));
    }, 120);
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="product-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="jc-product-dialog w-[calc(100%-24px)] max-w-xl max-h-[90dvh] p-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-main)]"
    >
      {service && selected && (
        <div className="flex flex-col max-h-[90dvh]">
          <header className="flex items-start gap-4 p-5 sm:p-6 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
            <div className="rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-2 shrink-0">
              <BrandIconBadge iconKey={service.iconKey} logoUrl={service.logoUrl} size="lg" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="jc-eyebrow">
                {physical
                  ? 'Accessoire'
                  : service.category === 'packs'
                    ? 'Pack'
                    : 'Offre numérique'}
              </p>
              <h2 id="product-title" className="font-extrabold text-xl leading-snug mt-1">
                {familyOf(service).title}
              </h2>
              {(!mobile || familyOf(service).title !== service.name) && (
                <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">{service.name}</p>
              )}
            </div>
            <button
              autoFocus
              aria-label="Fermer la fiche produit"
              type="button"
              className="jc-icon-btn"
              onClick={close}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </header>

          <div className="overflow-y-auto p-5 sm:p-6 space-y-6">
            {promo && (
              <div
                role="note"
                className="rounded-xl border border-[var(--jc-amber-border)] bg-[var(--jc-amber-soft)] p-3.5 flex items-start justify-between gap-3 flex-wrap text-xs"
              >
                <div className="space-y-1">
                  <p className="font-bold text-[var(--jc-amber-text)] flex items-center gap-1.5">
                    <Tag size={14} aria-hidden="true" />
                    <span>
                      {promo.promotionName} · −{promoPercent}%
                    </span>
                  </p>
                  <p className="text-[var(--text-main)] tabular-nums">
                    Économie immédiate : <strong>{formatFCFA(promoSavings)}</strong> (au lieu de{' '}
                    <s>{formatFCFA(promo.regularPrice)}</s>) · Valable jusqu’au{' '}
                    {formatPromoDate(promo.endsAt)}
                  </p>
                </div>
              </div>
            )}

            {variants.length > 1 && (
              <fieldset>
                <legend className="font-bold text-sm mb-3">1. Choisissez votre variante</legend>
                <div className="store-variant-grid">
                  {variants.map((v) => {
                    const isSelected = v.id === service.id;
                    return (
                      <label
                        key={v.id}
                        className={
                          'store-variant transition-colors ' +
                          (isSelected
                            ? 'is-selected border-[var(--jc-amber)] bg-[var(--bg-subtle)]'
                            : 'hover:border-[var(--border-strong)]')
                        }
                      >
                        <input
                          type="radio"
                          name="product-variant"
                          checked={isSelected}
                          onChange={() => {
                            setChoice(null);
                            setSelectedServiceModal(v);
                          }}
                        />
                        <span className="min-w-0">
                          <strong>{variantLabel(v)}</strong>
                          <small className="tabular-nums">
                            {formatFCFA(baseUnitPriceFor(v))} / {v.duration}
                          </small>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}

            <fieldset>
              <legend className="font-bold text-sm mb-3">
                {variants.length > 1
                  ? physical
                    ? '2. Unité de vente'
                    : '2. Choisissez votre formule'
                  : physical
                    ? 'Unité de vente'
                    : 'Choisissez votre formule'}
              </legend>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {options.map((o) => {
                  const isSelected = selected.label === o.label;
                  const optPromo = promotionFor(service, o);
                  return (
                    <label
                      key={o.label}
                      className={`flex items-center justify-between gap-3 p-3.5 min-h-[54px] rounded-xl border cursor-pointer transition-colors ${
                        isSelected
                          ? 'border-[var(--jc-amber)] bg-[var(--bg-subtle)] ring-1 ring-[var(--jc-amber)]/40'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="radio"
                          name="product-duration"
                          checked={isSelected}
                          onChange={() => setChoice({ id: service.id, label: o.label })}
                          className="accent-[var(--jc-forest)] dark:accent-[var(--jc-amber)] w-4 h-4 shrink-0"
                        />
                        <span className="text-sm font-bold leading-snug">{o.label}</span>
                      </span>
                      <strong className="font-mono text-sm font-bold tabular-nums text-[var(--text-main)] shrink-0">
                        {optPromo && (
                          <s className="mr-1.5 text-xs font-normal text-[var(--text-muted)]">
                            {formatFCFA(optPromo.regularPrice)}
                          </s>
                        )}
                        {formatFCFA(unitPriceFor(service, o))}
                      </strong>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <OfferInfo title="Présentation et accès" key={'description-' + service.id}>
              <div>
                {!mobile && <h3 className="font-bold text-sm mb-2">Présentation</h3>}
                <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                  {display?.description}
                </p>
                {service.category === 'accessories' && (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    Photos, provenance et authenticité à confirmer auprès de JC Services.
                  </p>
                )}
              </div>

              {display && display.details.length > 0 && (
                <div>
                  <h3 className="font-bold text-sm mb-2.5">Informations à vérifier</h3>
                  <ul className="space-y-2 text-sm text-[var(--text-muted)]">
                    {display.details.map((feature, i) => (
                      <li key={i} className="flex items-start gap-2.5">
                        <Check
                          size={16}
                          className="shrink-0 mt-0.5 text-[var(--jc-ok-fg)]"
                          aria-hidden="true"
                        />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </OfferInfo>
            <OfferInfo title="Conditions et renouvellement" key={'terms-' + service.id}>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 text-xs leading-relaxed text-[var(--text-muted)] space-y-1">
                  <p className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                    <ShieldCheck
                      size={15}
                      className="text-[var(--jc-amber-text)]"
                      aria-hidden="true"
                    />
                    <span>Conditions à confirmer</span>
                  </p>
                  <p className="font-semibold text-[var(--text-main)]">
                    {display?.commercialStatus}
                  </p>
                  <p>
                    Délai : {display?.delivery}. Garantie : {display?.guarantee}.
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 text-xs leading-relaxed text-[var(--text-muted)] space-y-1">
                  <p className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                    <Clock
                      size={15}
                      className="text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
                      aria-hidden="true"
                    />
                    <span>Activation &amp; renouvellement</span>
                  </p>
                  <p>
                    Activation après vérification réelle du règlement Mobile Money. Renouvellement
                    manuel sur demande, sans prélèvement automatique.
                  </p>
                </div>
              </div>
            </OfferInfo>
            <OfferInfo title="Partager et découvrir d’autres offres" key={'related-' + service.id}>
              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                <a
                  className="inline-flex items-center gap-1.5 font-semibold underline underline-offset-4 text-[var(--text-main)]"
                  href={offerPath(service.id)}
                >
                  <ExternalLink size={14} aria-hidden="true" />
                  <span>Ouvrir la fiche partageable</span>
                </a>
                <button
                  type="button"
                  className="jc-secondary inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold cursor-pointer"
                  onClick={copyOffer}
                >
                  <Copy size={14} aria-hidden="true" />
                  <span>Copier le lien</span>
                </button>
                {shareStatus && (
                  <span role="status" className="text-xs font-medium text-[var(--jc-ok-fg)]">
                    {shareStatus}
                  </span>
                )}
              </div>

              {complementary.length > 0 && (
                <div className="pt-3 border-t border-[var(--border-subtle)]">
                  <h3 className="font-bold text-sm mb-3">Offres complémentaires</h3>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {complementary.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="store-related min-h-[48px] hover:border-[var(--jc-amber)] transition-colors"
                        onClick={() => {
                          setChoice(null);
                          setSelectedServiceModal(s);
                        }}
                      >
                        <BrandIconBadge iconKey={s.iconKey} logoUrl={s.logoUrl} size="sm" />
                        <span className="font-semibold truncate">{familyOf(s).title}</span>
                        <strong>{formatFCFA(baseUnitPriceFor(s))}</strong>
                        <ArrowRight
                          size={13}
                          className="shrink-0 text-[var(--text-muted)]"
                          aria-hidden="true"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </OfferInfo>
          </div>

          <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 flex flex-col gap-3">
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-xs text-[var(--text-muted)]">
                {promo ? (
                  <>
                    <span className="font-bold text-[var(--jc-amber-text)]">
                      {promo.promotionName}
                    </span>{' '}
                    · <s>{formatFCFA(promo.regularPrice)}</s>
                  </>
                ) : (
                  <>
                    Total indicatif ·{' '}
                    <span className="font-bold text-[var(--text-main)]">{selected.label}</span>
                  </>
                )}
              </span>
              <strong
                data-testid="product-price"
                className="font-mono text-2xl font-bold tabular-nums text-[var(--text-main)]"
              >
                {formatFCFA(price)}
              </strong>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                className="jc-primary rounded-lg min-h-[44px] py-3 px-4 text-sm font-bold flex justify-center items-center gap-2 cursor-pointer disabled:opacity-50"
                disabled={!canOrderThis}
                onClick={handleAddToCart}
              >
                <ShoppingBag size={17} aria-hidden="true" />
                <span>Ajouter au panier</span>
              </button>
              <button
                type="button"
                className="jc-secondary rounded-lg min-h-[44px] py-3 px-4 text-sm font-bold flex justify-center items-center gap-2 cursor-pointer disabled:opacity-50"
                disabled={!canOrderThis}
                onClick={handleDirectPay}
              >
                <CreditCard size={17} aria-hidden="true" />
                <span>Choisir mon paiement</span>
              </button>
            </div>
            <a
              href={whatsappUrl(
                mobile
                  ? `Bonjour JC Services, j’ai une question sur ${service.name} (${selected.label}). Pouvez-vous me renseigner sur le tarif et les conditions d’accès ?`
                  : canOrderThis
                    ? `Bonjour JC Services, je souhaite commander ${service.name} (${selected.label}) pour ${formatFCFA(price)}. Merci de confirmer les modalités.`
                    : `Bonjour JC Services, pourriez-vous confirmer le tarif actuel de ${service.name} ?`,
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-semibold text-center text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center justify-center gap-1.5 py-1 underline underline-offset-4"
            >
              <MessageCircle size={14} aria-hidden="true" />
              <span>Poser une question sur WhatsApp</span>
            </a>
          </footer>
        </div>
      )}
    </dialog>
  );
};
