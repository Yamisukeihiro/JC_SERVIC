import type { PaymentMethodId } from '../../../types';
import { whatsappOnly } from '../../../domain/catalogue';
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
import {trackStoreEvent} from '../domain/analytics';
import {
  cartSavingsTotal,
  complementaryServices,
  familyOf,
  OPERATOR_CHECKOUT_GUIDES,
} from '../domain/storeCatalogue';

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
    directMethods,
    verifyBasket,
    checkingBasket,
    setSelectedServiceModal,
    catalogue,
    catalogueCanOrder,
  } = useApp();

  const dialog = useRef<HTMLDialogElement>(null);
  const paymentSectionRef = useRef<HTMLFieldSetElement>(null);
  const [step, setStep] = useState<'cart' | 'review'>('cart');
  // Temporary in-memory fields only (never persisted to localStorage/sessionStorage).
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  // Retain the price seen for each line while the drawer is closed. Only
  // explicit acceptance or removing the line clears an outstanding change.
  const prices = useMemo(() => new Map(cart.map(item => [
    JSON.stringify([item.service.id, item.selectedDuration]), item.unitPrice,
  ])), [cart]);
  const [accepted, setAccepted] = useState(prices);
  const priceNotice = Array.from(prices).some(([key, price]) =>
    accepted.has(key) && accepted.get(key) !== price
  );
  const unavailable = cart.some(item => item.service.availability === 'unavailable');
  const hasItems = cart.length > 0;
  // Capture the quoted prices before the lazy drawer starts its server check.
  React.useLayoutEffect(() => {
    if (isCartOpen && hasItems) verifyBasket();
  }, [isCartOpen, hasItems, verifyBasket]);
  const ready = catalogueCanOrder && !checkingBasket && !priceNotice && !unavailable;
  useEffect(() => {
    setAccepted(previous => {
      const next = new Map(prices);
      for (const [key, price] of previous) {
        if (next.has(key)) next.set(key, price);
      }
      return next;
    });
  }, [prices]);
  useEffect(() => {
    if (!ready || cart.length === 0) {
      setStep('cart');
      setCopyStatus('');
    }
  }, [ready, cart.length]);

  const direct = useDirectCheckout(
    directMethods,
    ready && isCartOpen && cart.length > 0,
    cart,
    cartTotal,
    name,
    phone,
    selectedPayment
  );

  const directAvailable = direct.status === 'ready' && direct.methods.length > 0;
  const selectedIsDirect =
    directAvailable && selectedPayment !== null && direct.methods.includes(selectedPayment);
  const [expectedDirect, setExpectedDirect] = useState<PaymentMethodId | null>(null);
  useEffect(() => {
    if (!selectedPayment) setExpectedDirect(null);
    else if (selectedIsDirect) setExpectedDirect(selectedPayment);
  }, [selectedPayment, selectedIsDirect]);
  const methodChanged = !!selectedPayment && selectedPayment === expectedDirect && !selectedIsDirect;
  useEffect(() => {
    if (methodChanged) setStep('cart');
    if (!cart.length) { setName(''); setPhone(''); }
  }, [methodChanged, cart.length]);
  const message =
    ready && !methodChanged ? prepareOrder(cart, selectedPayment, { name, phone }) : null;

  const promoSavings = useMemo(() => cartSavingsTotal(cart), [cart]);
  const cartSuggestion = useMemo(
    () => (cart.length > 0 ? complementaryServices(catalogue.filter(s => !whatsappOnly(s)), cart.map((i) => i.service), 1)[0] : undefined),
    [catalogue, cart]
  );
  const activeGuide = selectedIsDirect && selectedPayment ? OPERATOR_CHECKOUT_GUIDES[selectedPayment] : null;

  useEffect(() => {
    const el = dialog.current;
    if (!isCartOpen) {
      if (el?.open) el.close();
      setStep('cart');
      setConfirmClear(false);
      setCopyStatus('');
      return;
    }
    if (el && !el.open) el.showModal();
    return lockDialogScroll();
  }, [isCartOpen]);

  useEffect(() => {
    // In landscape the dialog itself scrolls. Start each step at its heading.
    if (isCartOpen) dialog.current?.scrollTo(0, 0);
  }, [step, isCartOpen]);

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
            <p className="text-sm text-[var(--text-muted)] mt-0.5 tabular-nums">
              {cartCount} article{cartCount === 1 ? '' : 's'}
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
              onClick={() => {
                trackStoreEvent('view_catalogue', { source: 'empty_cart' });
                close();
              }}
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
            <div key={step} className="jc-cart-body min-h-0 flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {step === 'cart' ? (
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
                          <h3 className="text-sm font-bold leading-snug">{item.service.name}</h3>
                          {item.service.availability === 'unavailable' && (
                            <p className="text-sm font-bold text-[var(--jc-danger-fg)]">Indisponible</p>
                          )}
                          <p className="text-sm text-[var(--text-muted)] mt-0.5 tabular-nums">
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
                                className="w-11 h-11 flex items-center justify-center cursor-pointer hover:bg-[var(--bg-elevated)] rounded-l-lg"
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
                                disabled={direct.busy || item.service.availability === 'unavailable' || item.quantity >= MAX_QUANTITY}
                                onClick={() =>
                                  updateQuantity(item.service.id, item.selectedDuration, 1)
                                }
                                className="w-11 h-11 flex items-center justify-center cursor-pointer hover:bg-[var(--bg-elevated)] rounded-r-lg disabled:opacity-40"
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
                      <>
                        <button
                          type="button"
                          className="text-sm font-semibold underline underline-offset-4 min-h-11 cursor-pointer"
                          disabled={direct.busy}
                          onClick={close}
                        >
                          Continuer mes achats
                        </button>
                        <button
                          type="button"
                          className="text-sm text-[var(--text-muted)] min-h-11 cursor-pointer"
                          disabled={direct.busy}
                          onClick={() => setConfirmClear(true)}
                        >
                          Vider le panier
                        </button>
                      </>
                    )}
                  </div>

                  <fieldset ref={paymentSectionRef} className="scroll-mt-4" disabled={direct.busy}>
                    <legend className="font-bold text-base mb-2">Mode souhaité</legend>
                    <p className="mb-3 text-sm text-[var(--text-muted)]">Sur WhatsApp, JC Services confirme le destinataire et le montant avant tout transfert.</p>
                    <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2">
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
                        <span className="text-sm font-bold">À convenir sur WhatsApp</span>
                      </label>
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
                              onChange={() => {
                                setExpectedDirect(isDirect ? m.id : null);
                                setSelectedPayment(m.id);
                              }}
                              className="accent-[var(--jc-forest)] dark:accent-[var(--jc-amber)] w-4 h-4 shrink-0"
                            />
                            <BrandIconBadge iconKey={m.iconKey} size="sm" />
                            <span className="min-w-0">
                              <span className="block text-sm font-bold leading-snug break-words">
                                {m.name}
                              </span>
                              <small
                                className={`text-sm font-medium ${
                                  isDirect ? 'text-[var(--jc-ok-fg)]' : 'text-[var(--text-muted)]'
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
                    </div>
                    <p role="status" className="mt-2 text-sm text-[var(--text-muted)]">
                      {direct.status === 'checking'
                        ? 'Vérification du paiement direct…'
                        : directAvailable
                          ? 'Paiement direct disponible avec les opérateurs indiqués.'
                          : 'Paiement direct indisponible. Vous pouvez commander sur WhatsApp.'}
                      {direct.status === 'unavailable' && (
                        <button type="button" className="ml-1 underline cursor-pointer" onClick={direct.retry}>
                          Réessayer
                        </button>
                      )}
                    </p>
                  </fieldset>

                  {activeGuide && (
                    <details key={selectedPayment} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5 text-sm space-y-1">
                      <summary className="cursor-pointer font-bold">{activeGuide.title}</summary>
                      <p>Vérifiez le montant reçu par le bénéficiaire et les frais dans l’application de l’opérateur avant de valider.</p>
                      <ul className="space-y-0.5 text-[var(--text-muted)] list-disc pl-4 leading-snug">
                        {activeGuide.steps.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ul>
                    </details>
                  )}

                  <fieldset className="space-y-3" disabled={direct.busy}>
                    <legend className="text-sm font-bold mb-1">
                      Vos coordonnées{' '}
                      <span className="font-normal text-xs text-[var(--text-muted)]">
                        (
                        {selectedIsDirect
                          ? 'obligatoires pour le paiement direct'
                          : 'facultatives sur WhatsApp'}
                        )
                      </span>
                    </legend>
                    <label className="block text-sm font-semibold">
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
                    <label className="block text-sm font-semibold">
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
                    <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                      Ne communiquez jamais votre code secret.
                    </p>
                  </fieldset>

                  {cartSuggestion && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <BrandIconBadge
                          iconKey={cartSuggestion.iconKey}
                          logoUrl={cartSuggestion.logoUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <span className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                            Suggestion complémentaire
                          </span>
                          <span className="block text-sm font-bold break-words">
                            {familyOf(cartSuggestion).title} ·{' '}
                            <span className="tabular-nums">
                              {formatFCFA(baseUnitPriceFor(cartSuggestion))}
                            </span>
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={direct.busy}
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
                </>
              ) : (
                <>
                  <div>
                    <h3 className="font-extrabold text-lg">Vérifiez votre demande</h3>
                    <p className="mt-1.5 text-sm text-[var(--text-muted)]">
                      Relisez le message avant l’envoi. La commande reste à confirmer.
                    </p>
                  </div>

                  <label className="block text-sm font-bold">
                    Message préparé
                    <textarea
                      readOnly
                      value={message ?? ''}
                      rows={8}
                      className="jc-checkout-input resize-y text-base leading-relaxed"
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
                      className="min-h-11 text-sm font-semibold flex items-center gap-1.5 underline underline-offset-4 cursor-pointer"
                      onClick={() => {
                        setStep('cart');
                        setCopyStatus('');
                      }}
                    >
                      <ArrowLeft size={14} aria-hidden="true" />
                      <span>Modifier ma sélection</span>
                    </button>
                  </div>
                  <div className="flex items-start gap-2 rounded-xl bg-[var(--bg-subtle)] p-3 text-sm">
                    <ShieldCheck className="shrink-0" size={18} aria-hidden="true" />
                    <p>Vérifiez le bénéficiaire avant tout transfert. Ne partagez jamais de code secret.
                      JC Services vérifie la réception du paiement avant livraison.</p>
                  </div>
                  {copyStatus && (
                    <p role="status" className="text-xs font-medium text-[var(--jc-ok-fg)]">
                      {copyStatus}
                    </p>
                  )}
                </>
              )}
            </div>

            <footer className="max-h-[55dvh] shrink-0 overflow-y-auto px-4 py-3 sm:p-5 border-t border-[var(--border-subtle)] bg-[var(--bg-card)] space-y-2.5">
              {promoSavings > 0 && (
                <div className="flex justify-between items-baseline gap-2 text-sm font-semibold text-[var(--jc-ok-fg)]">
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
              {ready && (
                <p className="text-sm text-[var(--text-muted)]">
                  {selectedIsDirect && step === 'cart'
                    ? 'Vérifiez le montant et le bénéficiaire avant tout transfert.'
                    : 'Vous pourrez modifier le message avant de l’envoyer sur WhatsApp.'}
                </p>
              )}

              {checkingBasket ? (
                <p role="status">Vérification des tarifs du panier…</p>
              ) : catalogueCanOrder && unavailable ? (
                <p role="alert" className="rounded-lg bg-[var(--jc-warn-bg)] text-[var(--jc-warn-fg)] px-3 py-2 text-sm">
                  Retirez les articles indisponibles pour continuer.
                </p>
              ) : catalogueCanOrder && priceNotice ? (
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
                    onClick={() => setAccepted(prices)}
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
              ) : methodChanged ? (
                direct.status === 'checking' ? <p role="status">Vérification du mode choisi…</p> :
                <div role="alert" className="space-y-2 text-sm">
                  <p>Le paiement direct choisi n’est plus disponible. Choisissez un autre mode ou confirmez votre préférence sur WhatsApp.</p>
                  <button type="button" className="jc-secondary w-full min-h-11 rounded-lg font-bold" onClick={() => setExpectedDirect(null)}>
                    Confirmer ce mode via WhatsApp
                  </button>
                </div>
              ) : step === 'cart' ? (
                <>
                  {selectedIsDirect ? (
                    <>
                      <button
                        type="button"
                        className="jc-primary w-full py-3.5 rounded-lg flex items-center justify-center gap-2 font-bold text-base cursor-pointer disabled:opacity-50"
                        disabled={!direct.canStart}
                        onClick={() => {
                          trackStoreEvent('start_direct_payment', { item_count: cartCount });
                          void direct.start();
                        }}
                      >
                        <span>{direct.busy ? 'Préparation…' : 'Payer directement'}</span>
                        <ArrowRight size={17} aria-hidden="true" />
                      </button>
                      {!direct.canStart && !direct.busy && (
                        <p className="text-sm text-[var(--jc-warn-fg)]">
                          {!name.trim() || !direct.phoneValid
                            ? 'Indiquez votre nom et un numéro WhatsApp valide.'
                            : 'Vérifiez le montant du panier.'}
                        </p>
                      )}
                    </>
                  ) : message && !direct.busy && (
                    <a
                      href={whatsappUrl(message)}
                      onClick={() => trackStoreEvent('open_whatsapp_order', { item_count: cartCount })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="jc-primary w-full py-3.5 rounded-lg flex items-center justify-center gap-2 font-bold text-base"
                    >
                      <MessageCircle size={18} aria-hidden="true" />
                      Continuer sur WhatsApp
                    </a>
                  )}
                  <div className="flex flex-wrap justify-evenly gap-x-3 text-sm font-semibold">
                    <button
                      type="button"
                      disabled={direct.busy}
                      className="min-h-11 underline underline-offset-4 cursor-pointer"
                      onClick={() => setStep('review')}
                    >
                      {selectedIsDirect ? 'Passer par WhatsApp' : 'Vérifier ma demande'}
                    </button>
                    {directAvailable && !selectedIsDirect && (
                      <button
                        type="button"
                        disabled={direct.busy}
                        className="min-h-11 underline underline-offset-4 cursor-pointer"
                        onClick={() => {
                          paymentSectionRef.current?.querySelector<HTMLInputElement>('input:checked')?.focus({ preventScroll: true });
                          paymentSectionRef.current?.scrollIntoView({ block: 'start' });
                        }}
                      >
                        Mobile Money
                      </button>
                    )}
                  </div>

                  {direct.error && (
                    <p
                      role="alert"
                      className="rounded-lg bg-[var(--jc-danger-bg)] text-[var(--jc-danger-fg)] border border-[var(--jc-danger-border)] px-3 py-2 text-xs font-medium"
                    >
                      {direct.error}
                    </p>
                  )}

                  {direct.resume && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <a
                        className="inline-flex items-center gap-1.5 text-sm font-semibold underline underline-offset-4 text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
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
                    onClick={() => trackStoreEvent('open_whatsapp_order',{item_count:cartCount})}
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
