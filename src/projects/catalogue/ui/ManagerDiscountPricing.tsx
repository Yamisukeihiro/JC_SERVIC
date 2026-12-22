import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Percent, RefreshCw, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { SERVICES_DATA, formatFCFA } from '../../../data/services';
import {
  parseHistoricalCatalogue,
  type HistoricalState,
} from '../domain/historicalCatalogue';
import {
  DEFAULT_DISCOUNT_3M,
  DEFAULT_DISCOUNT_6M,
  buildGlobalDiscountRows,
  detectOfferDiscounts,
  formatSignedFCFA,
  isMonthlyMultiFormulaOffer,
  parseDiscountPercent,
} from '../domain/discountPricing';
import { publishStoreSync } from '../../../shared/domain/storeSync';
import {
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
  SummaryBox,
  type ConfirmRequest,
} from '../../../shared/ui/ManagerPrimitives';

type DraftMap = Record<string, { discount3m: string; discount6m: string }>;

function buildInitialDrafts(offers: readonly HistoricalState[]): DraftMap {
  const map: DraftMap = {};
  for (const offer of offers) {
    if (!isMonthlyMultiFormulaOffer(offer)) continue;
    const d = detectOfferDiscounts(offer);
    map[offer.id] = {
      discount3m: String(d.discount3m),
      discount6m: String(d.discount6m),
    };
  }
  return map;
}

export function ManagerDiscountPricing({
  client,
  onChanged,
}: {
  client: SupabaseClient;
  onChanged: () => Promise<void>;
}) {
  const [offers, setOffers] = useState<HistoricalState[]>([]);
  const [drafts, setDrafts] = useState<DraftMap>({});
  const [global3m, setGlobal3m] = useState(String(DEFAULT_DISCOUNT_3M));
  const [global6m, setGlobal6m] = useState(String(DEFAULT_DISCOUNT_6M));
  const [search, setSearch] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'error' | 'info' | 'warning'>('info');
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const lock = useRef(false);
  const pendingReq = useRef<{ signature: string; id: string } | null>(null);

  const load = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setLoading(true);
    setMessage('');
    try {
      const r = await client.rpc('jc_historical_catalogue_v3');
      if (r.error) throw Error();
      const parsed = parseHistoricalCatalogue(r.data, SERVICES_DATA);
      setOffers(parsed);
      setDrafts(buildInitialDrafts(parsed));
      setConfirmed(false);
      pendingReq.current = null;
    } catch {
      setOffers([]);
      setDrafts({});
      setMessageTone('error');
      setMessage('Catalogue indisponible. Actualisez avant de modifier les pourcentages.');
    } finally {
      lock.current = false;
      setBusy(false);
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [client]);

  const rows = useMemo(() => buildGlobalDiscountRows(offers, drafts), [offers, drafts]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('fr');
    return rows.filter((row) => {
      if (onlyChanged && !row.changed) return false;
      if (!q) return true;
      return `${row.offer.name} ${row.offer.id} ${row.offer.category}`
        .toLocaleLowerCase('fr')
        .includes(q);
    });
  }, [rows, search, onlyChanged]);

  const parsedGlobal3m = parseDiscountPercent(global3m);
  const parsedGlobal6m = parseDiscountPercent(global6m);
  const globalValid = parsedGlobal3m !== null && parsedGlobal6m !== null;

  const changedRows = useMemo(() => rows.filter((r) => r.changed), [rows]);
  const invalidRows = useMemo(() => rows.filter((r) => !r.valid), [rows]);
  const changedFormulaCount = useMemo(
    () =>
      changedRows.reduce(
        (sum, row) => sum + (row.changed3m ? 1 : 0) + (row.changed6m ? 1 : 0),
        0
      ),
    [changedRows]
  );

  const applyGlobalToAll = () => {
    if (!globalValid) return;
    setDrafts((prev) => {
      const next: DraftMap = { ...prev };
      for (const row of rows) {
        next[row.offer.id] = {
          discount3m: String(parsedGlobal3m),
          discount6m: String(parsedGlobal6m),
        };
      }
      return next;
    });
    setConfirmed(false);
    setMessageTone('info');
    setMessage(
      `Aperçu recalculé : −${parsedGlobal3m} % à 3 mois et −${parsedGlobal6m} % à 6 mois appliqués aux ${rows.length} offres mensuelles. Vérifiez les nouveaux tarifs puis confirmez la publication.`
    );
  };

  const resetStandard = () => {
    setGlobal3m(String(DEFAULT_DISCOUNT_3M));
    setGlobal6m(String(DEFAULT_DISCOUNT_6M));
    setDrafts((prev) => {
      const next: DraftMap = { ...prev };
      for (const row of rows) {
        next[row.offer.id] = {
          discount3m: String(DEFAULT_DISCOUNT_3M),
          discount6m: String(DEFAULT_DISCOUNT_6M),
        };
      }
      return next;
    });
    setConfirmed(false);
    setMessage('');
  };

  const revertChanges = () => {
    setDrafts(buildInitialDrafts(offers));
    setConfirmed(false);
    setMessage('');
    pendingReq.current = null;
  };

  const updateRowDraft = (
    offerId: string,
    field: 'discount3m' | 'discount6m',
    value: string
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [offerId]: {
        discount3m: prev[offerId]?.discount3m ?? String(DEFAULT_DISCOUNT_3M),
        discount6m: prev[offerId]?.discount6m ?? String(DEFAULT_DISCOUNT_6M),
        [field]: value,
      },
    }));
    setConfirmed(false);
  };

  const canPublish =
    !busy &&
    !loading &&
    confirmed &&
    changedRows.length > 0 &&
    invalidRows.length === 0;

  const executePublish = async () => {
    if (!canPublish || lock.current) return;
    const items = changedRows.map((row) => ({
      id: row.offer.id,
      discount3m: row.targetDiscount3m!,
      discount6m: row.targetDiscount6m!,
    }));
    const signature = JSON.stringify(items);
    const requestId =
      pendingReq.current?.signature === signature
        ? pendingReq.current.id
        : crypto.randomUUID();
    pendingReq.current = { signature, id: requestId };

    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const r = await client.rpc('jc_apply_global_discounts_v1', {
        p_request: requestId,
        p_items: items,
        p_confirmed: true,
      });

      if (r.error) {
        const isMissingRpc =
          r.error.code === 'PGRST202' ||
          r.error.code === '42883' ||
          r.error.message.toLowerCase().includes('jc_apply_global_discounts_v1');
        setMessageTone(isMissingRpc ? 'warning' : 'error');
        setMessage(
          isMissingRpc
            ? 'La fonction serveur jc_apply_global_discounts_v1 n’est pas encore déployée sur Supabase (voir docs/sql/manager-v2-discount-pricing.candidate.sql).'
            : r.error.message === 'Pending direct payment'
              ? 'Une demande de paiement directe est en cours sur l’une des offres modifiées. La mise à jour est bloquée.'
              : 'Mise à jour non confirmée. Rechargez les tarifs avant de réessayer.'
        );
        return;
      }

      const rawCatalogue =
        r.data && typeof r.data === 'object' && 'catalogue' in r.data
          ? (r.data as { catalogue: unknown }).catalogue
          : null;

      if (rawCatalogue) {
        const parsed = parseHistoricalCatalogue(rawCatalogue, SERVICES_DATA);
        setOffers(parsed);
        setDrafts(buildInitialDrafts(parsed));
      } else {
        const refreshed = await client.rpc('jc_historical_catalogue_v3');
        if (!refreshed.error) {
          const parsed = parseHistoricalCatalogue(refreshed.data, SERVICES_DATA);
          setOffers(parsed);
          setDrafts(buildInitialDrafts(parsed));
        }
      }

      pendingReq.current = null;
      setConfirmed(false);
      publishStoreSync('catalogue', `${items.length} offre(s) recalculée(s)`);
      setMessageTone('success');
      setMessage(
        `${items.length} offre(s) et ${changedFormulaCount} formule(s) mises à jour et synchronisées avec JC Store.`
      );
      await onChanged();
    } catch {
      setMessageTone('error');
      setMessage('Mise à jour non confirmée. Vérifiez le catalogue avant de réessayer.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <section
      className="manager-panel jc-discount-pricing"
      aria-label="Gestion des pourcentages à 3 et 6 mois"
    >
      <div className="jc-sub-panel-head">
        <div>
          <h3>Remises à 3 et 6 mois</h3>
          <p className="manager-footnote">
            Ajustez les pourcentages globalement ou individuellement par offre. Les tarifs en FCFA
            sont recalculés et prévisualisés en direct avant publication sur JC Store.
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Recharger les tarifs</span>
        </button>
      </div>

      {loading && offers.length === 0 ? (
        <LoadingState label="Chargement des tarifs mensuels…" rows={4} />
      ) : (
        <>
          {/* Global discount controls */}
          <div className="jc-discount-global-box" role="region" aria-label="Modification globale des pourcentages">
            <div className="jc-discount-global-head">
              <div className="jc-inline-label">
                <SlidersHorizontal size={16} aria-hidden="true" />
                <strong>Modification globale des pourcentages</strong>
              </div>
              <span className="manager-footnote">
                S’applique aux {rows.length} offres mensuelles éligibles (modifiables individuellement ci-dessous).
              </span>
            </div>

            <div className="jc-discount-global-controls">
              <label>
                Remise globale 3 mois (%)
                <input
                  type="number"
                  min={0}
                  max={90}
                  step={1}
                  inputMode="numeric"
                  value={global3m}
                  disabled={busy}
                  onChange={(e) => setGlobal3m(e.target.value)}
                />
              </label>
              <label>
                Remise globale 6 mois (%)
                <input
                  type="number"
                  min={0}
                  max={90}
                  step={1}
                  inputMode="numeric"
                  value={global6m}
                  disabled={busy}
                  onChange={(e) => setGlobal6m(e.target.value)}
                />
              </label>
              <div className="jc-discount-global-actions">
                <button
                  type="button"
                  className="jc-v2-primary"
                  disabled={busy || !globalValid || rows.length === 0}
                  onClick={applyGlobalToAll}
                >
                  <Percent size={15} aria-hidden="true" />
                  <span>Appliquer à toutes les offres</span>
                </button>
                <button
                  type="button"
                  disabled={busy || rows.length === 0}
                  onClick={resetStandard}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>Standards (5 % / 10 %)</span>
                </button>
              </div>
            </div>
            {!globalValid && (
              <p className="jc-field-error" role="alert">
                Saisissez des pourcentages entiers compris entre 0 et 90 %.
              </p>
            )}
          </div>

          {/* Search & filter bar */}
          <div className="manager-form jc-discount-filters">
            <label>
              <span className="jc-inline-label">
                <Search size={14} aria-hidden="true" />
                <span>Rechercher une offre</span>
              </span>
              <input
                type="search"
                value={search}
                disabled={busy}
                placeholder="Netflix, ChatGPT, Spotify…"
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <label className="manager-checkbox">
              <input
                type="checkbox"
                checked={onlyChanged}
                disabled={busy}
                onChange={(e) => setOnlyChanged(e.target.checked)}
              />
              <span>Afficher uniquement les offres modifiées ({changedRows.length})</span>
            </label>
          </div>

          {/* Individual per-offer table + live recalculated tariff preview */}
          {visibleRows.length === 0 ? (
            <EmptyState
              title="Aucune offre à afficher"
              description={
                onlyChanged
                  ? 'Aucune modification en attente. Ajustez un pourcentage global ou individuel pour voir l’aperçu.'
                  : 'Aucune offre mensuelle ne correspond à votre recherche.'
              }
            />
          ) : (
            <div className="manager-catalogue-table jc-discount-table-wrap">
              <table className="jc-discount-table">
                <thead>
                  <tr>
                    <th>Offre · Base 1 mois</th>
                    <th>Remise 3 mois (%)</th>
                    <th className="jc-num">Tarif 3 mois (aperçu)</th>
                    <th>Remise 6 mois (%)</th>
                    <th className="jc-num">Tarif 6 mois (aperçu)</th>
                    <th>État</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const draft = drafts[row.offer.id] ?? {
                      discount3m: String(row.currentDiscount3m),
                      discount6m: String(row.currentDiscount6m),
                    };
                    return (
                      <tr
                        key={row.offer.id}
                        className={
                          !row.valid
                            ? 'is-invalid'
                            : row.changed
                              ? 'is-changed'
                              : undefined
                        }
                      >
                        <td>
                          <strong>{row.offer.name}</strong>
                          <small className="jc-discount-sub">
                            1 mois : {formatFCFA(row.basePrice)}
                          </small>
                        </td>
                        <td>
                          <div className="jc-percent-input">
                            <input
                              type="number"
                              min={0}
                              max={90}
                              step={1}
                              inputMode="numeric"
                              aria-label={`Remise 3 mois pour ${row.offer.name}`}
                              value={draft.discount3m}
                              disabled={busy}
                              onChange={(e) =>
                                updateRowDraft(row.offer.id, 'discount3m', e.target.value)
                              }
                            />
                            <span aria-hidden="true">%</span>
                          </div>
                        </td>
                        <td className="jc-num">
                          <div className="jc-price-preview-cell">
                            {row.changed3m && (
                              <s className="jc-price-old">
                                {formatFCFA(row.previousPrice3m)}
                              </s>
                            )}
                            <strong className="jc-price-new">
                              {row.nextPrice3m !== null
                                ? formatFCFA(row.nextPrice3m)
                                : 'Invalide'}
                            </strong>
                            {row.changed3m && row.delta3m !== null && (
                              <small
                                className={
                                  row.delta3m < 0 ? 'jc-delta-down' : 'jc-delta-up'
                                }
                              >
                                {formatSignedFCFA(row.delta3m)}
                              </small>
                            )}
                          </div>
                        </td>
                        <td>
                          <div className="jc-percent-input">
                            <input
                              type="number"
                              min={0}
                              max={90}
                              step={1}
                              inputMode="numeric"
                              aria-label={`Remise 6 mois pour ${row.offer.name}`}
                              value={draft.discount6m}
                              disabled={busy}
                              onChange={(e) =>
                                updateRowDraft(row.offer.id, 'discount6m', e.target.value)
                              }
                            />
                            <span aria-hidden="true">%</span>
                          </div>
                        </td>
                        <td className="jc-num">
                          <div className="jc-price-preview-cell">
                            {row.changed6m && (
                              <s className="jc-price-old">
                                {formatFCFA(row.previousPrice6m)}
                              </s>
                            )}
                            <strong className="jc-price-new">
                              {row.nextPrice6m !== null
                                ? formatFCFA(row.nextPrice6m)
                                : 'Invalide'}
                            </strong>
                            {row.changed6m && row.delta6m !== null && (
                              <small
                                className={
                                  row.delta6m < 0 ? 'jc-delta-down' : 'jc-delta-up'
                                }
                              >
                                {formatSignedFCFA(row.delta6m)}
                              </small>
                            )}
                          </div>
                        </td>
                        <td>
                          {!row.valid ? (
                            <StatusBadge tone="danger">Invalide</StatusBadge>
                          ) : row.changed ? (
                            <StatusBadge tone="warn">Modifié</StatusBadge>
                          ) : (
                            <StatusBadge tone="neutral">Inchangé</StatusBadge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Live summary & publish controls */}
          <SummaryBox
            title="Prévisualisation avant synchronisation"
            items={[
              { label: 'Offres mensuelles éligibles', value: String(rows.length) },
              {
                label: 'Offres modifiées',
                value: String(changedRows.length),
                strong: changedRows.length > 0,
              },
              {
                label: 'Formules recalculées',
                value: String(changedFormulaCount),
              },
              {
                label: 'Diffusion',
                value: 'Mise à jour immédiate sur JC Store',
              },
            ]}
          />

          {invalidRows.length > 0 && (
            <FeedbackBanner
              tone="error"
              message={`${invalidRows.length} offre(s) comportent un pourcentage invalide (entier entre 0 et 90 % requis).`}
            />
          )}

          <label className="manager-checkbox">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy || changedRows.length === 0 || invalidRows.length > 0}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>
              Je confirme les nouveaux pourcentages et tarifs prévisualisés pour diffusion sur JC Store.
            </span>
          </label>

          <div className="manager-line">
            <button
              type="button"
              className="jc-v2-primary"
              disabled={!canPublish}
              onClick={() =>
                setConfirmRequest({
                  title: `Synchroniser ${changedRows.length} offre(s) sur JC Store ?`,
                  message: `${changedFormulaCount} tarif(s) à 3 et 6 mois seront mis à jour en base et diffusés immédiatement sur la boutique publique JC Store. Les commandes déjà enregistrées restent inchangées.`,
                  confirmLabel: 'Appliquer et synchroniser',
                  tone: 'primary',
                  onConfirm: executePublish,
                })
              }
            >
              Appliquer et synchroniser sur JC Store
            </button>
            {changedRows.length > 0 && (
              <button type="button" disabled={busy} onClick={revertChanges}>
                Annuler les modifications
              </button>
            )}
          </div>
        </>
      )}

      {message && (
        <FeedbackBanner
          tone={messageTone}
          message={message}
          onDismiss={() => setMessage('')}
        />
      )}

      <ConfirmDialog
        request={confirmRequest}
        busy={busy}
        onClose={() => setConfirmRequest(null)}
      />
    </section>
  );
}
