import { whatsappOnly, googleOneMessage } from '../../../domain/catalogue';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Check,
  ShoppingBag,
  MessageCircle,
  Copy,
  ExternalLink,
  Share2,
  ShieldCheck,
  Clock,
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
  displayDurationLabel,
  productKind,
  unitPriceFor,
  promotionFor,
  baseUnitPriceFor,
} from '../../../domain/catalogue';
import { publicOffer, offerPath } from '../../../domain/publicOffer';
import { lockDialogScroll } from '../../../domain/dialogScroll';
import { whatsappUrl } from '../../../config/business';
import { trackStoreEvent } from '../domain/analytics';
import {
  copyTextWithFallback,
  nativeShareLink,
  whatsappShareUrl,
} from '../../../shared/domain/share';

function formatPromoDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Africa/Ouagadougou',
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
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [shareStatus, setShareStatus] = useState('');
  const [showManualLink, setShowManualLink] = useState(false);
  const [choice, setChoice] = useState<{ id: string; label: string } | null>(null);

  useEffect(() => {
    setShareStatus('');
    setShowManualLink(false);
    body.current?.scrollTo(0, 0);
    dialog.current?.scrollTo(0, 0);
  }, [service?.id]);

  useEffect(() => {
    const el = dialog.current;
    if (service && el && !el.open) el.showModal();
    if (!service && el?.open) el.close();
    if (!service) return;
    return lockDialogScroll();
  }, [service]);

  useEffect(() => { if(service) trackStoreEvent('view_offer', {offer_id:service.id, category:service.category}); }, [service?.id]);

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
    () => (service ? complementaryServices(catalogue.filter(s => !whatsappOnly(s)), service, 2) : []),
    [catalogue, service]
  );
  const price = service && selected ? unitPriceFor(service, selected) : 0;
  const promo = service && selected ? promotionFor(service, selected) : undefined;
  const promoSavings = promo ? promo.regularPrice - promo.price : 0;
  const promoPercent = promo ? Math.max(1, Math.round((promoSavings / promo.regularPrice) * 100)) : 0;
  const physical = service ? productKind(service) === 'physical' : false;
  const display = service ? publicOffer(service) : null;
  const unavailable = service?.availability === 'unavailable';
  const canOrderThis = catalogueCanOrder && !unavailable && !!service && !whatsappOnly(service);

  const shareUrl = service
    ? new URL(offerPath(service.id), window.location.origin).href
    : '';
  const shareText = service
    ? whatsappOnly(service)
      ? `${service.name} chez JC Services : ${shareUrl}`
      : `${service.name} (${selected ? displayDurationLabel(service, selected) : service.duration} · ${formatFCFA(price)}) chez JC Services : ${shareUrl}`
    : '';

  const copyOffer = async () => {
    if (!service || !shareUrl) return;
    const copied = await copyTextWithFallback(shareUrl);
    if (copied) {
      setShowManualLink(false);
      setShareStatus('Lien copié.');
    } else {
      setShowManualLink(true);
      setShareStatus('Sélectionnez le lien ci-dessous pour le copier.');
    }
  };

  const shareOffer = async () => {
    if (!service || !shareUrl) return;
    const result = await nativeShareLink({
      title: `${service.name} | JC Services`,
      text: shareText,
      url: shareUrl,
    });
    if (result === 'shared') {
      setShareStatus('Fiche partagée.');
    } else if (result === 'unsupported') {
      await copyOffer();
    }
  };

  const handleAddToCart = () => {
    if (!service || !selected || !canOrderThis) return;
    addToCart(service, selected.label, true);
    close();
    setIsCartOpen(true);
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
                {physical ? 'Accessoire' : service.category === 'packs' ? 'Pack' : 'Offre numérique'}
              </p>
              <h2
                id="product-title"
                className="text-2xl font-medium leading-snug tracking-tight mt-0.5"
              >
                {familyOf(service).title}
              </h2>
              {!whatsappOnly(service) && <p className="text-sm text-[var(--text-muted)] mt-1">{service.name}</p>}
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
          {whatsappOnly(service) ? (
            <div className="p-5 sm:p-6 space-y-5 text-base leading-relaxed overflow-y-auto">
              <p>{service.description}</p>
              <a
                href={whatsappUrl(googleOneMessage)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackStoreEvent('open_whatsapp_contact', {offer_id:service.id,source:'offer_modal'})}
                className="store-action store-action-dark w-full min-h-12"
              >
                <MessageCircle size={20} aria-hidden /> Choisir sur WhatsApp
              </a>
              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    className="jc-secondary inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold cursor-pointer"
                    onClick={shareOffer}
                  >
                    <Share2 size={14} aria-hidden="true" />
                    <span>Partager</span>
                  </button>
                  <button
                    type="button"
                    className="jc-secondary inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold cursor-pointer"
                    onClick={copyOffer}
                  >
                    <Copy size={14} aria-hidden="true" />
                    <span>Copier le lien</span>
                  </button>
                  <a
                    href={whatsappShareUrl(shareText)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="jc-secondary inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold"
                  >
                    <MessageCircle size={14} aria-hidden="true" />
                    <span>Partager sur WhatsApp</span>
                  </a>
                  <a
                    className="inline-flex items-center gap-1.5 font-semibold underline underline-offset-4 text-[var(--text-main)]"
                    href={offerPath(service.id)}
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                    <span>Ouvrir la fiche partageable</span>
                  </a>
                </div>
                {shareStatus && (
                  <p role="status" className="text-xs font-medium text-[var(--jc-ok-fg)]">
                    {shareStatus}
                  </p>
                )}
                {showManualLink && shareUrl && (
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    aria-label="Lien partageable de l’offre"
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 font-mono text-xs text-[var(--text-main)]"
                  />
                )}
              </div>
            </div>
          ) : (<>

          <div ref={body} className="jc-detail-body overflow-y-auto p-5 sm:p-6 space-y-6">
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
              <div className="jc-plan-options grid sm:grid-cols-2 gap-2.5">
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
                          onChange={() => {setChoice({ id: service.id, label: o.label }); trackStoreEvent('select_plan',{offer_id:service.id,duration:o.label});}}
                          className="accent-[var(--jc-forest)] dark:accent-[var(--jc-amber)] w-4 h-4 shrink-0"
                        />
                        <span className="text-sm font-bold leading-snug">
                          {displayDurationLabel(service, o)}
                        </span>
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

            <div>
              <h3 className="font-bold text-sm mb-2">Présentation</h3>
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

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 text-sm leading-relaxed text-[var(--text-muted)] space-y-1">
                <p className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                  <ShieldCheck
                    size={15}
                    className="text-[var(--jc-amber-text)]"
                    aria-hidden="true"
                  />
                  <span>Conditions à confirmer</span>
                </p>
                <p className="font-semibold text-[var(--text-main)]">{display?.commercialStatus}</p>
                <p>
                  Délai : {display?.delivery}. Garantie : {display?.guarantee}.
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 text-sm leading-relaxed text-[var(--text-muted)] space-y-1">
                <p className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                  <Clock
                    size={15}
                    className="text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
                    aria-hidden="true"
                  />
                  <span>Activation &amp; renouvellement</span>
                </p>
                <p>
                  JC Services vous confirme le délai sur WhatsApp. Pour renouveler, écrivez-nous dans la même discussion.
                </p>
              </div>
            </div>

            <div className="space-y-2.5 pt-1 text-xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  className="jc-secondary inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold cursor-pointer"
                  onClick={shareOffer}
                >
                  <Share2 size={14} aria-hidden="true" />
                  <span>Partager</span>
                </button>
                <button
                  type="button"
                  className="jc-secondary inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold cursor-pointer"
                  onClick={copyOffer}
                >
                  <Copy size={14} aria-hidden="true" />
                  <span>Copier le lien</span>
                </button>
                <a
                  href={whatsappShareUrl(shareText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="jc-secondary inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold"
                >
                  <MessageCircle size={14} aria-hidden="true" />
                  <span>Partager sur WhatsApp</span>
                </a>
                <a
                  className="inline-flex items-center gap-1.5 font-semibold underline underline-offset-4 text-[var(--text-main)]"
                  href={offerPath(service.id)}
                >
                  <ExternalLink size={14} aria-hidden="true" />
                  <span>Ouvrir la fiche partageable</span>
                </a>
              </div>
              {shareStatus && (
                <p role="status" className="text-xs font-medium text-[var(--jc-ok-fg)]">
                  {shareStatus}
                </p>
              )}
              {showManualLink && shareUrl && (
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  aria-label="Lien partageable de l’offre"
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 font-mono text-xs text-[var(--text-main)]"
                />
              )}
            </div>

            {complementary.length > 0 && (
              <div className="pt-3 border-t border-[var(--border-subtle)]">
                <h3 className="font-bold text-sm mb-3">Offres complémentaires</h3>
                <div className="jc-related-grid grid sm:grid-cols-2 gap-2">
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
                      <span className="font-semibold">{familyOf(s).title}</span>
                      <strong>{formatFCFA(baseUnitPriceFor(s))}</strong>
                      <ArrowRight size={13} className="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 flex flex-col gap-3">
            <div className="jc-price-line flex flex-wrap justify-between items-baseline gap-2">
              <span className="text-sm text-[var(--text-muted)]">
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
                    <span className="font-bold text-[var(--text-main)]">
                      {displayDurationLabel(service, selected)}
                    </span>
                  </>
                )}
              </span>
              <strong
                data-testid="product-price"
                className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-[var(--text-main)]"
              >
                {formatFCFA(price)}
              </strong>
            </div>
            <div className="grid gap-2.5">
              <button
                type="button"
                className="jc-primary rounded-lg min-h-[44px] py-3 px-4 text-base font-bold flex justify-center items-center gap-2 cursor-pointer disabled:opacity-50"
                disabled={!canOrderThis}
                onClick={handleAddToCart}
              >
                <ShoppingBag size={17} aria-hidden="true" />
                <span>Ajouter au panier</span>
              </button>
            </div>
            <a
              href={whatsappUrl(
                canOrderThis
                  ? `Bonjour JC Services, pourriez-vous me renseigner sur ${service.name} (${displayDurationLabel(service, selected)}) à ${formatFCFA(price)} ?`
                  : `Bonjour JC Services, pourriez-vous confirmer le tarif actuel de ${service.name} ?`
              )}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackStoreEvent('open_whatsapp_contact', {offer_id:service.id,source:'offer_modal'})}
              className="min-h-11 text-sm font-semibold text-center text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center justify-center gap-1.5 py-1 underline underline-offset-4"
            >
              <MessageCircle size={14} aria-hidden="true" />
              <span>Poser une question sur WhatsApp</span>
            </a>
          </footer>
          </>)}
        </div>
      )}
    </dialog>
  );
};
