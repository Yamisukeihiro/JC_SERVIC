import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  CatalogueProduct,
  CataloguePrice,
} from '../domain/catalogueReconciliation';
import { formatFCFA } from '../../../data/services';
import {
  parseDraftHistory,
  parseProposedPrice,
  type DraftHistory,
} from '../domain/priceDraft';
import {
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  type ConfirmRequest,
} from '../../../shared/ui/ManagerPrimitives';

export function ManagerPriceDrafts({
  client,
  products,
  prices,
}: {
  client: SupabaseClient;
  products: CatalogueProduct[];
  prices: CataloguePrice[];
}) {
  const [product, setProduct] = useState('');
  const [duration, setDuration] = useState('');
  const [history, setHistory] = useState<DraftHistory | null>(null);
  const [price, setPrice] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'error' | 'info'>('info');
  const [busy, setBusy] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const generation = useRef(0);
  const locked = useRef(false);

  useEffect(() => () => { generation.current++; }, []);

  const reset = () => {
    generation.current++;
    setHistory(null);
    setPrice('');
    setReason('');
    setMessage('');
  };

  const load = async (p = product, d = duration) => {
    const token = ++generation.current;
    setHistory(null);
    setBusy(true);
    locked.current = true;
    try {
      const r = await client.rpc('jc_price_draft_history', {
        p_product: p,
        p_duration: d,
      });
      if (r.error) throw Error();
      const h = parseDraftHistory(r.data);
      if (token === generation.current) {
        setHistory(h);
        setPrice(String(h.history[0]?.proposedPrice ?? h.activePrice));
        setReason('');
      }
    } catch {
      if (token === generation.current) {
        setMessageTone('error');
        setMessage(
          'Historique indisponible. Vérifiez la migration et vos autorisations.'
        );
      }
    } finally {
      if (token === generation.current) {
        setBusy(false);
        locked.current = false;
      }
    }
  };

  const proposed = parseProposedPrice(price);

  const save = async (discard: boolean) => {
    if (
      locked.current ||
      !history ||
      reason.trim().length < 3 ||
      reason.trim().length > 240 ||
      (!discard && (proposed === null || proposed === history.activePrice)) ||
      (discard && history.history[0]?.proposedPrice == null)
    )
      return;
    const token = ++generation.current;
    locked.current = true;
    setBusy(true);
    setMessage('');
    const request = crypto.randomUUID();
    try {
      const r = await client.rpc('jc_save_price_draft', {
        p_request: request,
        p_product: product,
        p_duration: duration,
        p_expected_revision: history.history[0]?.revision ?? 0,
        p_expected_price: history.activePrice,
        p_proposed_price: discard ? null : proposed,
        p_reason: reason.trim(),
      });
      if (token !== generation.current) return;
      if (r.error) throw Error(r.error.code === '40001' ? 'conflict' : 'save');
      setMessageTone('success');
      setMessage(
        discard
          ? 'Brouillon abandonné. Tarif actif inchangé.'
          : 'Brouillon enregistré. Tarif actif inchangé.'
      );
      await load();
    } catch (e) {
      if (token === generation.current) {
        setHistory(null);
        setMessageTone('error');
        setMessage(
          e instanceof Error && e.message === 'conflict'
            ? 'Conflit : le tarif ou le brouillon a changé. Rechargez avant de proposer un nouveau prix.'
            : 'Résultat non confirmé. Rechargez l’historique avant de réessayer.'
        );
      }
    } finally {
      if (token === generation.current) {
        locked.current = false;
        setBusy(false);
      }
    }
  };

  const requestDiscard = () => {
    setConfirmRequest({
      title: 'Abandonner le brouillon tarifaire ?',
      message:
        'La proposition de prix en attente sera abandonnée. Le tarif actif reste inchangé.',
      confirmLabel: 'Abandonner le brouillon',
      tone: 'danger',
      onConfirm: () => save(true),
    });
  };

  return (
    <section
      className="manager-price-drafts"
      aria-labelledby="price-drafts-title"
    >
      <h4 id="price-drafts-title">Brouillons tarifaires individuels</h4>
      <p className="manager-footnote">
        Réservé au propriétaire. Les propositions sont enregistrées dans un
        journal privé ; elles ne changent ni le prix actif, ni les commandes, ni
        la boutique.
      </p>

      <form
        className="manager-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (product && duration && !locked.current) {
            setMessage('');
            void load();
          }
        }}
      >
        <div className="jc-form-grid">
          <label>
            Référence à modifier
            <select
              value={product}
              disabled={busy}
              onChange={(e) => {
                reset();
                setProduct(e.target.value);
                setDuration('');
              }}
            >
              <option value="">Choisir une référence</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Formule à modifier
            <select
              value={duration}
              disabled={busy || !product}
              onChange={(e) => {
                reset();
                setDuration(e.target.value);
              }}
            >
              <option value="">Choisir une formule</option>
              {prices
                .filter((p) => p.product_id === product)
                .map((p) => (
                  <option key={p.duration} value={p.duration}>
                    {p.duration} — {formatFCFA(p.unit_price)}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <div className="manager-line">
          <button type="submit" disabled={busy || !product || !duration}>
            Charger l’historique
          </button>
        </div>
      </form>

      {message && (
        <FeedbackBanner
          tone={messageTone}
          message={message}
          onDismiss={() => setMessage('')}
        />
      )}

      {history && (
        <>
          <div className="manager-grid">
            <article className="manager-card">
              <p>Tarif actif ({history.active ? 'Formule active' : 'Formule inactive'})</p>
              <strong>{formatFCFA(history.activePrice)}</strong>
            </article>
            <article className="manager-card">
              <p>Dernier brouillon</p>
              <strong>
                {history.history[0]?.proposedPrice != null
                  ? formatFCFA(history.history[0].proposedPrice)
                  : 'Aucun'}
              </strong>
            </article>
          </div>

          <form
            className="manager-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save(false);
            }}
          >
            <div className="jc-form-grid">
              <label>
                Prix proposé (FCFA)
                <input
                  inputMode="numeric"
                  required
                  value={price}
                  maxLength={10}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </label>
              <label>
                Motif de modification
                <input
                  required
                  minLength={3}
                  maxLength={240}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
            </div>
            <div className="manager-line">
              <button
                type="submit"
                className="jc-v2-primary"
                disabled={
                  busy ||
                  proposed === null ||
                  proposed === history.activePrice ||
                  reason.trim().length < 3
                }
              >
                Enregistrer le brouillon
              </button>
              <button
                type="button"
                className="jc-v2-danger"
                disabled={
                  busy ||
                  history.history[0]?.proposedPrice == null ||
                  reason.trim().length < 3
                }
                onClick={requestDiscard}
              >
                Abandonner le brouillon
              </button>
            </div>
          </form>

          <h4>Historique (50 dernières révisions)</h4>
          {history.history.length === 0 ? (
            <EmptyState title="Aucune révision enregistrée" />
          ) : (
            <div className="manager-list">
              {history.history.map((r) => (
                <article key={r.revision}>
                  <strong>
                    Révision {r.revision} ·{' '}
                    {r.proposedPrice === null
                      ? 'Abandon'
                      : formatFCFA(r.proposedPrice)}
                  </strong>
                  <span>
                    Prix actif lors de la révision : {formatFCFA(r.basePrice)} ·{' '}
                    {new Date(r.createdAt).toLocaleString('fr-FR')}
                  </span>
                  <span>{r.reason}</span>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        request={confirmRequest}
        busy={busy}
        onClose={() => setConfirmRequest(null)}
      />
    </section>
  );
}
