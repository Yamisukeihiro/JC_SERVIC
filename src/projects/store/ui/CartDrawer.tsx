import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Trash2,
  Plus,
  Minus,
  ShoppingBag,
  ArrowRight,
  ArrowLeft,
  MessageCircle,
  Copy,
  Check,
  ShieldCheck,
  RotateCcw,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandIconBadge } from '../../../components/ServiceIcons';
import { PAYMENT_METHODS, formatFCFA } from '../../../data/services';
import { prepareOrder } from '../../../domain/checkout';
import { resolveDuration, promotionFor, baseUnitPriceFor } from '../../../domain/catalogue';
import { MAX_QUANTITY } from '../../../domain/cart';
import { lockDialogScroll } from '../../../domain/dialogScroll';
import { useDirectCheckout } from '../../payments/domain/useDirectCheckout';
import { whatsappUrl } from '../../../config/business';
import {
  cartSavingsTotal,
  complementaryServices,
  familyOf,
  OPERATOR_CHECKOUT_GUIDES,
} from '../domain/storeCatalogue';

import { useStoreMobile } from './MobileBottomBar';

const stages = ['Vos articles', 'Moyen de paiement', 'Coordonnées', 'Confirmation'] as const;
type Stage = 'items' | 'method' | 'contact' | 'direct' | 'whatsapp';
const position: Record<Stage, number> = { items: 0, method: 1, contact: 2, direct: 3, whatsapp: 3 };
const previous: Record<Stage, Stage> = {
  items: 'items',
  method: 'items',
  contact: 'method',
  direct: 'contact',
  whatsapp: 'contact',
};

export const CartDrawer: React.FC = () => {
  const {
    isCartOpen,
    setIsCartOpen,
    cart,
    cartCount,
    cartTotal,
    removeFromCart,
    updateQuantity,
    clearCart,
    selectedPayment,
    setSelectedPayment,
    setSelectedServiceModal,
    catalogue,
    catalogueCanOrder,
  } = useApp();

  const dialog = useRef<HTMLDialogElement>(null);
  const paymentSectionRef = useRef<HTMLFieldSetElement>(null);
  const mobile = useStoreMobile();
  const [stage, setStage] = useState<Stage>('items');
  const step = stage === 'whatsapp' ? 'review' : 'cart';
  const body = useRef<HTMLDivElement>(null);
  const index = position[stage];

  useEffect(() => {
    if (!mobile || !isCartOpen) return;
    body.current?.scrollTo(0, 0);
    setCopyStatus('');
    setConfirmClear(false);
  }, [stage, mobile, isCartOpen]);

  useEffect(() => {
    if (!cart.length || (!mobile && stage !== 'whatsapp')) setStage('items');
  }, [mobile, cart.length, stage]);
  // Temporary in-memory fields only (never persisted to localStorage/sessionStorage).
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const lastPrices = useRef('');
  const [priceNotice, setPriceNotice] = useState(false);
  const priceKey = JSON.stringify(cart.map((i) => [i.service.id, i.selectedDuration, i.unitPrice]));

  useEffect(() => {
    if (!isCartOpen) {
      lastPrices.current = '';
      setPriceNotice(false);
      return;
    }
    if (lastPrices.current && lastPrices.current !== priceKey) {
      const prior = JSON.parse(lastPrices.current) as [string, string, number][];
      if (
        cart.some((i) =>
          prior.some(
            ([id, d, p]) => id === i.service.id && d === i.selectedDuration && p !== i.unitPrice,
          ),
        )
      ) {
        setPriceNotice(true);
        setStage('items');
      }
    }
    lastPrices.current = priceKey;
  }, [priceKey, isCartOpen, cart]);

  useEffect(() => {
    const focusPayment = () => {
      if (mobile) {
        setStage('method');
        return;
      }
      setStage('items');
      paymentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    window.addEventListener('jc:focus-payment', focusPayment);
    return () => window.removeEventListener('jc:focus-payment', focusPayment);
  }, [mobile]);

  const direct = useDirectCheckout(
    catalogueCanOrder && !priceNotice && isCartOpen && cart.length > 0,
    cart,
    cartTotal,
    name,
    phone,
    selectedPayment,
  );

  const directAvailable = direct.status === 'ready' && direct.methods.length > 0;
  const selectedIsDirect =
    directAvailable && selectedPayment !== null && direct.methods.includes(selectedPayment);
  const message =
    catalogueCanOrder && !priceNotice ? prepareOrder(cart, selectedPayment, { name, phone }) : null;

  const promoSavings = useMemo(() => cartSavingsTotal(cart), [cart]);
  const cartSuggestion = useMemo(
    () =>
      cart.length > 0
        ? complementaryServices(
            catalogue,
            cart.map((i) => i.service),
            1,
          )[0]
        : undefined,
    [catalogue, cart],
  );
  const activeGuide = selectedPayment ? OPERATOR_CHECKOUT_GUIDES[selectedPayment] : null;

  useEffect(() => {
    const el = dialog.current;
    if (!isCartOpen) {
      if (el?.open) el.close();
      setStage('items');
      setConfirmClear(false);
      setCopyStatus('');
      return;
    }
    if (el && !el.open) el.showModal();
    return lockDialogScroll();
  }, [isCartOpen]);

  const close = () => {
    if (direct.busy) return;
    dialog.current?.close();
    setIsCartOpen(false);
  };

  const handleClearCart = () => {
    clearCart();
    setConfirmClear(false);
    setName('');
    setPhone('');
    setSelectedPayment(null);
  };

  const copy = async () => {
    if (!message) return;
    try {
      await navigator.clipboard.writeText(message);
      setCopyStatus('Message copié.');
    } catch {
      setCopyStatus('Copie indisponible : sélectionnez le message manuellement.');
    }
  };

  const currentMethod = PAYMENT_METHODS.find((m) => m.id === selectedPayment);
  const canReviewDirect = selectedIsDirect && direct.canStart;
  const advance = () => {
    if (stage === 'items') setStage('method');
    else if (stage === 'method') setStage('contact');
    else if (stage === 'contact') setStage(selectedIsDirect ? 'direct' : 'whatsapp');
    else if (stage === 'direct' && canReviewDirect) void direct.start();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="cart-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="jc-cart-dialog bg-[var(--bg-card)] text-[var(--text-main)]"
    >
      <div className="flex flex-col h-full min-h-0">
        <header className="flex items-center gap-3 p-4 sm:p-5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
          <div className="rounded-xl bg-[var(--jc-forest-deep)] text-[var(--jc-amber)] w-11 h-11 flex items-center justify-center shrink-0">
            <ShoppingBag size={20} aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 id="cart-title" className="font-extrabold text-lg leading-tight">
              Votre panier
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
              {cartCount} article{cartCount === 1 ? '' : 's'}
              {cartTotal > 0 ? ` · ${formatFCFA(cartTotal)}` : ''}
            </p>
          </div>
          <button
            type="button"
            autoFocus
            className="jc-icon-btn"
            aria-label="Fermer le panier"
            disabled={direct.busy}
            onClick={close}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        {cart.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-4">
            <div className="w-16 h-16 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)]">
              <ShoppingBag size={30} aria-hidden="true" />
            </div>
            <div>
              <h3 className="font-bold text-xl">Votre panier est vide</h3>
              <p className="text-sm text-[var(--text-muted)] mt-1">
                Explorez les abonnements numériques et accessoires JC Services.
              </p>
            </div>
            <a
              href="#catalogue"
              onClick={close}
              className="jc-primary rounded-lg px-6 py-3 font-bold text-sm"
            >
              Découvrir le catalogue
            </a>
            {direct.resume && (
              <a
                className="jc-secondary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-bold"
                href={'/?paiement=1#' + direct.resume}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Reprendre mon dernier paiement</span>
              </a>
            )}
          </div>
        ) : (
          <>
            {mobile ? (
              <div className="phone-progress">
                {stage !== 'items' && (
                  <button
                    type="button"
                    disabled={direct.busy}
                    onClick={() => setStage(previous[stage])}
                  >
                    <ArrowLeft size={17} aria-hidden /> Retour
                  </button>
                )}
                <strong aria-live="polite">
                  {index + 1}/4 · {stages[index]}
                </strong>
                <progress max={4} value={index + 1} aria-label="Progression de la commande" />
              </div>
            ) : (
              <div className="flex items-center gap-2 px-5 py-2.5 border-b border-[var(--border-subtle)] text-xs font-semibold bg-[var(--bg-card)]">
                <span className={step === 'cart' ? 'jc-step-active' : 'text-[var(--text-muted)]'}>
                  1. Récapitulatif &amp; règlement
                </span>
                <ArrowRight size={13} className="text-[var(--text-muted)]" aria-hidden="true" />
                <span className={step === 'review' ? 'jc-step-active' : 'text-[var(--text-muted)]'}>
                  2. Confirmation WhatsApp
                </span>
              </div>
            )}

            <div ref={body} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
              {step === 'cart' ? (
                <>
                  {(!mobile || stage === 'items') && (
                    <>
                      <div className="space-y-3">
                        {cart.map((item) => (
                          <article
                            key={item.service.id + '-' + item.selectedDuration}
                            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 flex items-start gap-3"
                          >
                            <BrandIconBadge
                              iconKey={item.service.iconKey}
                              logoUrl={item.service.logoUrl}
                              size="md"
                            />
                            <div className="flex-1 min-w-0">
                              <h3 className="text-sm font-bold leading-snug">
                                {item.service.name}
                              </h3>
                              <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                                {item.selectedDuration} ·{' '}
                                {(() => {
                                  const o = resolveDuration(item.service, item.selectedDuration);
                                  const p = o && promotionFor(item.service, o);
                                  return p ? (
                                    <s className="mr-1 opacity-75">{formatFCFA(p.regularPrice)}</s>
                                  ) : null;
                                })()}
                                {formatFCFA(item.unitPrice)} / unité
                              </p>
                              <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                                <div className="inline-flex items-center border border-[var(--border-subtle)] rounded-lg bg-[var(--bg-subtle)]">
                                  <button
                                    type="button"
                                    aria-label={'Diminuer la quantité de ' + item.service.name}
                                    disabled={direct.busy}
                                    onClick={() =>
                                      updateQuantity(item.service.id, item.selectedDuration, -1)
                                    }
                                    className="w-10 h-10 flex items-center justify-center cursor-pointer hover:bg-[var(--bg-elevated)] rounded-l-lg"
                                  >
                                    <Minus size={15} aria-hidden="true" />
                                  </button>
                                  <span
                                    aria-live="polite"
                                    className="text-sm font-bold tabular-nums w-7 text-center"
                                  >
                                    {item.quantity}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={'Augmenter la quantité de ' + item.service.name}
                                    disabled={direct.busy || item.quantity >= MAX_QUANTITY}
                                    onClick={() =>
                                      updateQuantity(item.service.id, item.selectedDuration, 1)
                                    }
                                    className="w-10 h-10 flex items-center justify-center cursor-pointer hover:bg-[var(--bg-elevated)] rounded-r-lg disabled:opacity-40"
                                  >
                                    <Plus size={15} aria-hidden="true" />
                                  </button>
                                </div>
                                <strong className="font-mono text-sm font-bold tabular-nums text-[var(--text-main)]">
                                  {formatFCFA(item.quantity * item.unitPrice)}
                                </strong>
                              </div>
                            </div>
                            <button
                              type="button"
                              aria-label={'Retirer ' + item.service.name}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--jc-danger-fg)] hover:bg-[var(--jc-danger-bg)] cursor-pointer transition-colors"
                              disabled={direct.busy}
                              onClick={() => removeFromCart(item.service.id, item.selectedDuration)}
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          </article>
                        ))}
                      </div>

                      {cartSuggestion && (
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <BrandIconBadge
                              iconKey={cartSuggestion.iconKey}
                              logoUrl={cartSuggestion.logoUrl}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                Suggestion complémentaire
                              </span>
                              <span className="block text-xs font-bold truncate">
                                {familyOf(cartSuggestion).title} ·{' '}
                                <span className="tabular-nums">
                                  {formatFCFA(baseUnitPriceFor(cartSuggestion))}
                                </span>
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              close();
                              setSelectedServiceModal(cartSuggestion);
                            }}
                            className="text-xs font-bold underline underline-offset-4 shrink-0 cursor-pointer text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
                          >
                            Consulter
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 text-xs">
                        {confirmClear ? (
                          <div className="flex items-center flex-wrap gap-3 rounded-lg bg-[var(--jc-danger-bg)] text-[var(--jc-danger-fg)] border border-[var(--jc-danger-border)] px-3 py-2 w-full">
                            <span className="font-semibold">Vider tous les articles ?</span>
                            <button
                              type="button"
                              className="font-bold underline cursor-pointer"
                              disabled={direct.busy}
                              onClick={handleClearCart}
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              className="underline cursor-pointer"
                              onClick={() => setConfirmClear(false)}
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] underline underline-offset-4 cursor-pointer"
                            disabled={direct.busy}
                            onClick={() => setConfirmClear(true)}
                          >
                            Vider le panier
                          </button>
                        )}
                      </div>

                      {mobile && (
                        <button type="button" className="phone-continue" onClick={close}>
                          <ArrowLeft size={17} aria-hidden /> Continuer mes achats
                        </button>
                      )}
                    </>
                  )}

                  {(!mobile || stage === 'method') && (
                    <>
                      <section
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 space-y-1.5"
                        aria-label="État du paiement direct"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h3 className="font-bold text-sm">Paiement direct Mobile Money</h3>
                          <span
                            role="status"
                            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md border ${
                              directAvailable
                                ? 'bg-[var(--jc-ok-bg)] text-[var(--jc-ok-fg)] border-[var(--jc-ok-border)]'
                                : 'bg-[var(--jc-neutral-bg)] text-[var(--jc-neutral-fg)] border-[var(--jc-neutral-border)]'
                            }`}
                          >
                            {direct.status === 'checking'
                              ? 'Vérification…'
                              : direct.status === 'unavailable'
                                ? 'Indisponible'
                                : directAvailable
                                  ? `Paiement direct disponible (${direct.methods.length})`
                                  : 'Suspendu'}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                          Sélectionnez un opérateur actif puis renseignez vos coordonnées. Aucun
                          débit automatique : le bénéficiaire et le montant sont affichés avant le
                          transfert.
                        </p>
                        {direct.status === 'unavailable' && (
                          <button
                            type="button"
                            className="text-xs font-semibold underline underline-offset-4 cursor-pointer"
                            onClick={direct.retry}
                          >
                            Réessayer la vérification
                          </button>
                        )}
                      </section>

                      <fieldset ref={paymentSectionRef} disabled={direct.busy}>
                        <legend className="font-bold text-sm mb-2">Moyen de règlement</legend>
                        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2">
                          {PAYMENT_METHODS.map((m) => {
                            const isSelected = selectedPayment === m.id;
                            const isDirect = direct.methods.includes(m.id);
                            return (
                              <label
                                key={m.id}
                                className={`flex items-center gap-2.5 p-2.5 min-h-[54px] rounded-xl border cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'border-[var(--jc-amber)] bg-[var(--bg-subtle)] ring-1 ring-[var(--jc-amber)]/40'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--border-strong)]'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="payment"
                                  checked={isSelected}
                                  onChange={() => setSelectedPayment(m.id)}
                                  className="accent-[var(--jc-forest)] dark:accent-[var(--jc-amber)] w-4 h-4 shrink-0"
                                />
                                <BrandIconBadge iconKey={m.iconKey} size="sm" />
                                <span className="min-w-0">
                                  <span className="block text-xs font-bold leading-snug break-words">
                                    {m.name}
                                  </span>
                                  <small
                                    className={`text-[11px] font-medium ${
                                      isDirect
                                        ? 'text-[var(--jc-ok-fg)]'
                                        : 'text-[var(--text-muted)]'
                                    }`}
                                    aria-hidden="true"
                                  >
                                    {direct.status === 'checking'
                                      ? 'Vérification…'
                                      : isDirect
                                        ? 'Direct disponible'
                                        : 'Via WhatsApp'}
                                  </small>
                                </span>
                              </label>
                            );
                          })}
                          <label
                            className={`flex items-center gap-2.5 p-3 min-h-[48px] rounded-xl border cursor-pointer col-span-full transition-colors ${
                              selectedPayment === null
                                ? 'border-[var(--jc-amber)] bg-[var(--bg-subtle)] ring-1 ring-[var(--jc-amber)]/40'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            <input
                              type="radio"
                              name="payment"
                              checked={selectedPayment === null}
                              onChange={() => setSelectedPayment(null)}
                              className="accent-[var(--jc-forest)] dark:accent-[var(--jc-amber)] w-4 h-4 shrink-0"
                            />
                            <span className="text-xs font-bold">À convenir sur WhatsApp</span>
                          </label>
                        </div>
                      </fieldset>

                      {activeGuide && (
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5 text-[11px] space-y-1">
                          <p className="font-bold text-[var(--text-main)]">{activeGuide.title}</p>
                          <ul className="space-y-0.5 text-[var(--text-muted)] list-disc pl-4 leading-snug">
                            {activeGuide.steps.map((s) => (
                              <li key={s}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}
                  {(!mobile || stage === 'contact') && (
                    <>
                      {mobile && (
                        <p className="phone-method">
                          {currentMethod?.name ?? 'À convenir sur WhatsApp'}
                        </p>
                      )}
                      <fieldset className="space-y-3" disabled={direct.busy}>
                        <legend className="text-sm font-bold mb-1">
                          Vos coordonnées{' '}
                          <span className="font-normal text-xs text-[var(--text-muted)]">
                            (
                            {selectedIsDirect
                              ? 'requis pour le paiement direct'
                              : 'facultatives sur WhatsApp'}
                            )
                          </span>
                        </legend>
                        <label className="block text-xs font-semibold">
                          Nom
                          <input
                            type="text"
                            autoComplete="name"
                            maxLength={100}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className="jc-checkout-input"
                            placeholder="Votre nom complet"
                          />
                        </label>
                        <label className="block text-xs font-semibold">
                          Contact WhatsApp
                          <input
                            type="tel"
                            autoComplete="tel"
                            maxLength={40}
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            className="jc-checkout-input"
                            placeholder="+226… ou 8 chiffres"
                          />
                        </label>
                        <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                          Conservées uniquement le temps de votre visite (jamais enregistrées dans
                          le stockage local). Ne communiquez aucun code secret.
                        </p>
                      </fieldset>
                      {mobile && selectedIsDirect && !direct.canStart && (
                        <p role="status" className="text-sm text-[var(--jc-warn-fg)]">
                          Indiquez votre nom et un numéro WhatsApp valide, avec +226 ou 8 chiffres.
                        </p>
                      )}
                    </>
                  )}
                  {mobile && stage === 'direct' && (
                    <div className="phone-summary">
                      <h3>Vérifiez votre demande</h3>
                      {cart.map((item) => (
                        <p key={item.service.id + item.selectedDuration}>
                          {item.quantity} × {item.service.name} · {item.selectedDuration}
                          <strong>{formatFCFA(item.quantity * item.unitPrice)}</strong>
                        </p>
                      ))}
                      <p>
                        {currentMethod?.name} · {name} · {phone}
                      </p>
                      <p>
                        Les instructions de transfert s’afficheront à l’étape suivante. JC Services
                        vérifie chaque règlement avant activation.
                      </p>
                      <button
                        type="button"
                        className="phone-continue"
                        disabled={direct.busy}
                        onClick={() => setStage('items')}
                      >
                        Modifier ma sélection
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <h3 className="font-extrabold text-lg">Vérifiez votre demande</h3>
                    <p className="mt-1.5 text-sm text-[var(--text-muted)] leading-relaxed">
                      Contrôlez le récapitulatif avant d’ouvrir WhatsApp. Aucun paiement ni commande
                      n’est confirmé à cette étape.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 space-y-1 text-xs">
                    <strong className="flex items-center gap-1.5 text-[var(--text-main)]">
                      <ShieldCheck
                        size={15}
                        className="text-[var(--jc-amber-text)]"
                        aria-hidden="true"
                      />
                      <span>Confirmation sur WhatsApp</span>
                    </strong>
                    <p className="text-[var(--text-muted)] leading-relaxed">
                      Réglez seulement selon les instructions confirmées. JC Services vérifie la
                      réception réelle du transfert Mobile Money avant livraison. Ne partagez jamais
                      de code PIN, OTP ou mot de passe.
                    </p>
                  </div>

                  <label className="block text-xs font-bold">
                    Message préparé
                    <textarea
                      readOnly
                      value={message ?? ''}
                      rows={11}
                      className="jc-checkout-input resize-y font-mono text-xs leading-relaxed"
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      className="jc-secondary rounded-lg px-4 py-2.5 flex gap-2 items-center text-xs font-bold cursor-pointer"
                      onClick={copy}
                    >
                      {copyStatus ? (
                        <Check size={15} className="text-[var(--jc-ok-fg)]" aria-hidden="true" />
                      ) : (
                        <Copy size={15} aria-hidden="true" />
                      )}
                      <span>{copyStatus ? 'Copié' : 'Copier le message'}</span>
                    </button>
                    <button
                      type="button"
                      className="text-xs font-semibold flex items-center gap-1.5 underline underline-offset-4 cursor-pointer"
                      onClick={() => {
                        setStage('items');
                        setCopyStatus('');
                      }}
                    >
                      <ArrowLeft size={14} aria-hidden="true" />
                      <span>Modifier ma sélection</span>
                    </button>
                  </div>
                  {copyStatus && (
                    <p role="status" className="text-xs font-medium text-[var(--jc-ok-fg)]">
                      {copyStatus}
                    </p>
                  )}
                </>
              )}
            </div>

            <footer className="p-4 sm:p-5 border-t border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              {promoSavings > 0 && (
                <div className="flex justify-between items-baseline gap-2 text-xs font-semibold text-[var(--jc-ok-fg)]">
                  <span>Économies promo appliquées</span>
                  <span className="tabular-nums">−{formatFCFA(promoSavings)}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline gap-2">
                <span className="text-sm font-semibold">Total indicatif</span>
                <strong className="font-mono text-xl font-bold tabular-nums text-[var(--text-main)]">
                  {formatFCFA(cartTotal)}
                </strong>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Aucun montant débité ici. Vérifiez le montant définitif et le bénéficiaire avant
                transfert.
              </p>

              {priceNotice ? (
                <>
                  <p
                    role="alert"
                    className="rounded-lg bg-[var(--jc-warn-bg)] text-[var(--jc-warn-fg)] border border-[var(--jc-warn-border)] px-3 py-2 text-xs font-medium"
                  >
                    Les tarifs du panier ont changé. Vérifiez le nouveau total avant de continuer.
                  </p>
                  <button
                    type="button"
                    className="jc-primary w-full py-3.5 rounded-lg font-bold text-sm cursor-pointer"
                    onClick={() => setPriceNotice(false)}
                  >
                    Confirmer les nouveaux tarifs
                  </button>
                </>
              ) : !catalogueCanOrder ? (
                <>
                  <p
                    role="alert"
                    className="rounded-lg bg-[var(--jc-warn-bg)] text-[var(--jc-warn-fg)] border border-[var(--jc-warn-border)] px-3 py-2 text-xs font-medium"
                  >
                    Catalogue actualisé non confirmé. Les nouvelles commandes restent désactivées
                    jusqu’à actualisation.
                  </p>
                  {direct.resume && (
                    <a
                      className="jc-secondary flex items-center justify-center gap-2 rounded-lg p-3 text-center font-bold text-xs"
                      href={'/?paiement=1#' + direct.resume}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>Reprendre mon dernier paiement</span>
                    </a>
                  )}
                </>
              ) : step === 'cart' ? (
                <>
                  {mobile ? (
                    <div className="phone-checkout">
                      <button
                        type="button"
                        className="jc-primary"
                        disabled={
                          direct.busy ||
                          (stage === 'method' &&
                            direct.status === 'checking' &&
                            selectedPayment !== null) ||
                          (stage === 'contact' && selectedIsDirect && !canReviewDirect) ||
                          (stage === 'direct' && !canReviewDirect)
                        }
                        onClick={advance}
                      >
                        {stage === 'items'
                          ? 'Choisir mon paiement'
                          : stage === 'method'
                            ? 'Continuer'
                            : stage === 'contact'
                              ? 'Vérifier ma demande'
                              : direct.busy
                                ? 'Préparation…'
                                : 'Payer directement'}
                        <ArrowRight size={17} aria-hidden />
                      </button>
                      {((stage === 'contact' && selectedIsDirect) || stage === 'direct') && (
                        <button
                          type="button"
                          disabled={direct.busy}
                          onClick={() => setStage('whatsapp')}
                        >
                          <MessageCircle size={17} aria-hidden /> Passer par WhatsApp
                        </button>
                      )}
                    </div>
                  ) : directAvailable ? (
                    <>
                      <button
                        type="button"
                        className={`${
                          selectedIsDirect ? 'jc-primary' : 'jc-secondary'
                        } w-full py-3.5 rounded-lg flex items-center justify-center gap-2 font-bold text-sm cursor-pointer disabled:opacity-50`}
                        disabled={!direct.canStart}
                        onClick={() => void direct.start()}
                      >
                        <span>{direct.busy ? 'Préparation…' : 'Payer directement'}</span>
                        <ArrowRight size={17} aria-hidden="true" />
                      </button>
                      {!direct.canStart && !direct.busy && (
                        <p className="text-xs text-[var(--jc-warn-fg)]">
                          {!selectedIsDirect
                            ? 'Sélectionnez un opérateur Mobile Money actif, votre nom et votre numéro WhatsApp pour payer directement.'
                            : !name.trim() || !direct.phoneValid
                              ? 'Renseignez votre nom et un numéro WhatsApp valide (ex : +226… ou 8 chiffres).'
                              : 'Vérifiez le montant du panier.'}
                        </p>
                      )}
                      <button
                        type="button"
                        disabled={direct.busy}
                        className={`${
                          selectedIsDirect ? 'jc-secondary' : 'jc-primary'
                        } w-full py-3 rounded-lg flex items-center justify-center gap-2 font-bold text-sm cursor-pointer`}
                        onClick={() => setStage('whatsapp')}
                      >
                        <MessageCircle size={17} aria-hidden="true" />
                        <span>Vérifier ma demande</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={direct.busy}
                      className="jc-primary w-full py-3.5 rounded-lg flex items-center justify-center gap-2 font-bold text-sm cursor-pointer"
                      onClick={() => setStage('whatsapp')}
                    >
                      <MessageCircle size={17} aria-hidden="true" />
                      <span>Vérifier ma demande</span>
                    </button>
                  )}

                  {direct.error && (!mobile || stage === 'direct') && (
                    <p
                      role="alert"
                      className="rounded-lg bg-[var(--jc-danger-bg)] text-[var(--jc-danger-fg)] border border-[var(--jc-danger-border)] px-3 py-2 text-xs font-medium"
                    >
                      {direct.error}
                    </p>
                  )}

                  {direct.resume && (!mobile || stage === 'items') && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <a
                        className="inline-flex items-center gap-1.5 text-xs font-semibold underline underline-offset-4 text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
                        href={'/?paiement=1#' + direct.resume}
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        <span>Reprendre mon dernier paiement</span>
                      </a>
                    </div>
                  )}
                </>
              ) : (
                message && (
                  <a
                    href={whatsappUrl(message)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="jc-primary w-full py-3.5 rounded-lg flex items-center justify-center gap-2 font-bold text-sm"
                  >
                    <MessageCircle size={17} aria-hidden="true" />
                    <span>Ouvrir WhatsApp</span>
                  </a>
                )
              )}
            </footer>
          </>
        )}
      </div>
    </dialog>
  );
};
