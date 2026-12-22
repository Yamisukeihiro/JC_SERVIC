import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SERVICES_DATA, formatFCFA } from '../../../data/services';
import { durationOptions } from '../../../domain/catalogue';
import type { CatalogueProduct } from '../domain/catalogueReconciliation';
import {
  groupedDraftRows,
  groupedTargetWithDiscount,
} from '../domain/groupedPriceDraft';
import {
  DEFAULT_DISCOUNT_3M,
  DEFAULT_DISCOUNT_6M,
  formatFormulaDisplayLabel,
  formatSignedFCFA,
  parseDiscountPercent,
} from '../domain/discountPricing';
import { parseProposedPrice } from '../domain/priceDraft';

export function ManagerGroupedPriceDrafts({
  client,
  products,
}: {
  client: SupabaseClient;
  products: CatalogueProduct[];
}) {
  const [product, setProduct] = useState('');
  const [rows, setRows] = useState<ReturnType<typeof groupedDraftRows>>([]);
  const [base, setBase] = useState('');
  const [discount3m, setDiscount3m] = useState(String(DEFAULT_DISCOUNT_3M));
  const [discount6m, setDiscount6m] = useState(String(DEFAULT_DISCOUNT_6M));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const epoch = useRef(0);
  const locked = useRef(false);
  const pending = useRef<{ signature: string; id: string } | null>(null);

  useEffect(() => () => { epoch.current++; }, []);

  const load = async (id: string) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setRows([]);
    setMessage('');
    setReason('');
    setDiscount3m(String(DEFAULT_DISCOUNT_3M));
    setDiscount6m(String(DEFAULT_DISCOUNT_6M));
    pending.current = null;
    const token = ++epoch.current;
    try {
      const service = SERVICES_DATA.find((s) => s.id === id);
      if (!service) throw Error();
      const entries = await Promise.all(
        durationOptions(service).map(async (o) => {
          const r = await client.rpc('jc_price_draft_history', {
            p_product: id,
            p_duration: o.label,
          });
          if (r.error) throw Error();
          return [o.label, r.data] as const;
        })
      );
      const next = groupedDraftRows(id, Object.fromEntries(entries));
      if (token === epoch.current) {
        setRows(next);
        setBase(String(next[0].previous ?? next[0].live_price));
      }
    } catch {
      if (token === epoch.current) {
        setMessage('Impossible de charger toutes les formules. Actualisez et réessayez.');
      }
    } finally {
      if (token === epoch.current) {
        locked.current = false;
        setBusy(false);
      }
    }
  };

  const has3m6m =
    rows.some((r) => r.duration === '3 mois (-5%)') &&
    rows.some((r) => r.duration === '6 mois (-10%)');
  const value = parseProposedPrice(base);
  const parsed3m = has3m6m ? parseDiscountPercent(discount3m) : DEFAULT_DISCOUNT_3M;
  const parsed6m = has3m6m ? parseDiscountPercent(discount6m) : DEFAULT_DISCOUNT_6M;
  const targets = rows.map((r) =>
    value === null || parsed3m === null || parsed6m === null
      ? null
      : groupedTargetWithDiscount(value, r.duration, r.ratio, parsed3m, parsed6m)
  );
  const customDiscounts =
    has3m6m && (parsed3m !== DEFAULT_DISCOUNT_3M || parsed6m !== DEFAULT_DISCOUNT_6M);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      locked.current ||
      value === null ||
      !rows.length ||
      targets.some((x) => x === null) ||
      reason.trim().length < 3 ||
      reason.trim().length > 240
    ) {
      return;
    }

    const expected = rows.map(({ duration, revision, live_price }) => ({
      duration,
      revision,
      live_price,
    }));
    const signature = JSON.stringify([
      product,
      value,
      parsed3m,
      parsed6m,
      expected,
      reason.trim(),
    ]);
    const request =
      pending.current?.signature === signature
        ? pending.current.id
        : crypto.randomUUID();
    pending.current = { signature, id: request };
    locked.current = true;
    setBusy(true);
    setMessage('');
    const token = ++epoch.current;
    try {
      if (!customDiscounts) {
        const r = await client.rpc('jc_save_price_group', {
          p_request: request,
          p_product: product,
          p_base: value,
          p_expected: expected,
          p_reason: reason.trim(),
        });
        if (r.error) throw Error(r.error.code === '40001' ? 'conflict' : 'unconfirmed');
        if (token !== epoch.current) return;
        const n = r.data?.changed;
        if (!Number.isInteger(n) || n < 0 || n > rows.length) throw Error('unconfirmed');
        pending.current = null;
        setRows([]);
        setReason('');
        setMessage(
          `${n} brouillon(s) mis à jour. Aucun tarif actif modifié. Rechargez pour consulter les nouvelles révisions.`
        );
      } else {
        let changed = 0;
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const target = targets[i]!;
          const proposed = target === row.live_price ? null : target;
          if (proposed === null && row.previous === null) continue;
          if (proposed === row.previous) continue;
          const r = await client.rpc('jc_save_price_draft', {
            p_request: crypto.randomUUID(),
            p_product: product,
            p_duration: row.duration,
            p_expected_revision: row.revision,
            p_expected_price: row.live_price,
            p_proposed_price: proposed,
            p_reason: reason.trim(),
          });
          if (r.error) throw Error(r.error.code === '40001' ? 'conflict' : 'unconfirmed');
          changed++;
        }
        if (token !== epoch.current) return;
        pending.current = null;
        setRows([]);
        setReason('');
        setMessage(
          `${changed} brouillon(s) mis à jour avec vos remises personnalisées (−${parsed3m} % / −${parsed6m} %). Aucun tarif actif modifié.`
        );
      }
    } catch (err) {
      if (token === epoch.current) {
        if (err instanceof Error && err.message === 'conflict') {
          setRows([]);
          pending.current = null;
          setMessage('Les révisions ont changé. Rechargez toutes les formules avant de réessayer.');
        } else {
          setMessage(
            'Résultat non confirmé. Vous pouvez réessayer la même opération ou recharger les historiques.'
          );
        }
      }
    } finally {
      if (token === epoch.current) {
        locked.current = false;
        setBusy(false);
      }
    }
  };

  return (
    <section className="manager-price-drafts" aria-labelledby="group-title">
      <h3 id="group-title">Préparer tous les tarifs d’une offre</h3>
      <p className="manager-footnote">
        Un seul prix de base, ajustement des pourcentages à 3 et 6 mois et recalcul automatique
        des brouillons avant validation. La boutique et les commandes restent inchangées.
      </p>
      <div className="manager-form">
        <label>
          Offre
          <select
            disabled={busy}
            value={product}
            onChange={(e) => {
              setProduct(e.target.value);
              setRows([]);
              setBase('');
              setReason('');
              setMessage('');
              pending.current = null;
            }}
          >
            <option value="">Choisir une offre</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={busy || !product} onClick={() => void load(product)}>
          Charger toutes les formules
        </button>
      </div>
      {rows.length > 0 && (
        <form className="manager-form" onSubmit={save}>
          <div className="jc-form-grid">
            <label>
              Nouveau prix de base (FCFA)
              <input
                inputMode="numeric"
                value={base}
                maxLength={10}
                required
                disabled={busy}
                onChange={(e) => setBase(e.target.value)}
              />
            </label>
            {has3m6m && (
              <>
                <label>
                  Remise 3 mois (%)
                  <input
                    type="number"
                    min={0}
                    max={90}
                    step={1}
                    inputMode="numeric"
                    value={discount3m}
                    disabled={busy}
                    onChange={(e) => setDiscount3m(e.target.value)}
                  />
                </label>
                <label>
                  Remise 6 mois (%)
                  <input
                    type="number"
                    min={0}
                    max={90}
                    step={1}
                    inputMode="numeric"
                    value={discount6m}
                    disabled={busy}
                    onChange={(e) => setDiscount6m(e.target.value)}
                  />
                </label>
              </>
            )}
          </div>
          <div className="manager-catalogue-table">
            <table>
              <thead>
                <tr>
                  <th>Formule</th>
                  <th className="jc-num">Actif</th>
                  <th className="jc-num">Brouillon actuel</th>
                  <th className="jc-num">Proposé</th>
                  <th className="jc-num">Écart</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const pct =
                    r.duration === '3 mois (-5%)'
                      ? parsed3m
                      : r.duration === '6 mois (-10%)'
                        ? parsed6m
                        : null;
                  const target = targets[i];
                  const delta = target === null ? null : target - r.live_price;
                  return (
                    <tr key={r.duration}>
                      <td>{formatFormulaDisplayLabel(r.duration, pct)}</td>
                      <td className="jc-num">{formatFCFA(r.live_price)}</td>
                      <td className="jc-num">
                        {r.previous === null ? '—' : formatFCFA(r.previous)}
                      </td>
                      <td className="jc-num">
                        <strong>{target === null ? 'Invalide' : formatFCFA(target)}</strong>
                      </td>
                      <td className="jc-num">{formatSignedFCFA(delta)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <label>
            Motif
            <input
              value={reason}
              required
              minLength={3}
              maxLength={240}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <button
            type="submit"
            disabled={busy || targets.some((x) => x === null) || reason.trim().length < 3}
          >
            Enregistrer tous les brouillons
          </button>
        </form>
      )}
      {message && (
        <p role="status" className="manager-message">
          {message}
        </p>
      )}
    </section>
  );
}
