import { whatsappOnly } from '../../../domain/catalogue';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Trash2,
  Plus,
  Minus,
  ShoppingBag,
  ArrowLeft,
  MessageCircle,
  Copy,
  Check,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandIconBadge } from '../../../components/ServiceIcons';
import { formatFCFA } from '../../../data/services';
import {
  resolveDuration,
  promotionFor,
  baseUnitPriceFor,
  displayDurationLabel,
} from '../../../domain/catalogue';
import { MAX_QUANTITY } from '../../../domain/cart';
import { lockDialogScroll } from '../../../domain/dialogScroll';
import { whatsappUrl } from '../../../config/business';
import {trackStoreEvent} from '../domain/analytics';
import {
  cartSavingsTotal,
  complementaryServices,
  familyOf,
  whatsappOrderMessage,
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
    verifyBasket,
    checkingBasket,
    setSelectedServiceModal,
    catalogue,
    catalogueCanOrder,
  } = useApp();

  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<'cart' | 'review'>('cart');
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

  const message = ready ? whatsappOrderMessage(cart) : null;

  const promoSavings = useMemo(() => cartSavingsTotal(cart), [cart]);
  const cartSuggestion = useMemo(
    () => (cart.length > 0 ? complementaryServices(catalogue.filter(s => !whatsappOnly(s)), cart.map((i) => i.service), 1)[0] : undefined),
    [catalogue, cart]
  );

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
    dialog.current?.close();
    setIsCartOpen(false);
  };

  const handleClearCart = () => {
    clearCart();
    setConfirmClear(false);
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
            <h2
              id="cart-title"
              className="text-xl font-medium leading-tight tracking-tight"
            >
              Votre panier
            </h2>
            <p className="text-sm text-[var(--text-muted)] mt-0.5 tabular-nums">
              {cartCount} article{cartCount === 1 ? '' : 's'}
              {cart.length > 0 ? ` · ${step === 'cart' ? '1. Sélection' : '2. Vérification WhatsApp'}` : ''}
            </p>
          </div>
          <button
            type="button"
            autoFocus
            className="jc-icon-btn"
            aria-label="Fermer le panier"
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
          </div>
        ) : (
          <>
            <div key={step} className="jc-cart-body min-h-0 flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {step === 'cart' ? (
                <>
                  <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                    {cart.map((item) => (
                      <article
                        key={item.service.id + '-' + item.selectedDuration}
                        className="py-4 flex items-start gap-3"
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
                            {(() => {
                              const o = resolveDuration(item.service, item.selectedDuration);
                              const p = o && promotionFor(item.service, o);
                              const label = o
                                ? displayDurationLabel(item.service, o)
                                : item.selectedDuration;
                              return (
                                <>
                                  {label} ·{' '}
                                  {p ? (
                                    <s className="mr-1 opacity-75">{formatFCFA(p.regularPrice)}</s>
                                  ) : null}
                                </>
                              );
                            })()}
                            {formatFCFA(item.unitPrice)} / unité
                          </p>
                          <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                            <div className="inline-flex items-center border border-[var(--border-subtle)] rounded-lg bg-[var(--bg-subtle)]">
                              <button
                                type="button"
                                aria-label={'Diminuer la quantité de ' + item.service.name}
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
                                disabled={item.service.availability === 'unavailable' || item.quantity >= MAX_QUANTITY}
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
                          onClick={close}
                        >
                          Continuer mes achats
                        </button>
                        <button
                          type="button"
                          className="text-sm text-[var(--text-muted)] min-h-11 cursor-pointer"
                          onClick={() => setConfirmClear(true)}
                        >
                          Vider le panier
                        </button>
                      </>
                    )}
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
                    <p>JC Services vous confirmera la disponibilité et le montant sur WhatsApp. Ne partagez jamais vos codes secrets.</p>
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
                  Vous pourrez modifier le message dans WhatsApp avant de l’envoyer.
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
                </>
              ) : step === 'cart' ? (
                <>
                  {message && (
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
                      className="min-h-11 underline underline-offset-4 cursor-pointer"
                      onClick={() => setStep('review')}
                    >
                      Vérifier ma demande
                    </button>
                  </div>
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
