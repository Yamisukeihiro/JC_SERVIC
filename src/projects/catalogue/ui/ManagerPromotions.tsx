import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BarChart3,
  CheckSquare,
  History,
  Pencil,
  Plus,
  PowerOff,
  RefreshCw,
  Search,
  Tag,
  XSquare,
} from 'lucide-react';
import { formatFCFA } from '../../../data/services';
import type { CatalogueProduct, CataloguePrice } from '../domain/catalogueReconciliation';
import {
  checkCampaignPrices,
  discountedPrice,
  promotionStatus,
  validatePromotion,
  type PromotionStatus,
  type PromotionTarget,
} from '../domain/promotions';
import {
  parseSavedPromotion,
  parsePromotionList,
  toUtcInput,
  fromUtcInput,
  promotionTargetKey,
  type SavedPromotion,
} from '../domain/promotionManager';
import { parsePromotionStats, type PromotionStats } from '../domain/promotionStats';
import {
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
  type ConfirmRequest,
  type StatusTone,
} from '../../../shared/ui/ManagerPrimitives';

const statuses: Record<PromotionStatus, string> = {
  active: 'Active',
  scheduled: 'Programmée',
  expired: 'Expirée',
  disabled: 'Désactivée',
  invalid: 'Invalide',
};

const statusTone = (status: PromotionStatus): StatusTone => {
  if (status === 'active') return 'ok';
  if (status === 'scheduled') return 'info';
  if (status === 'expired') return 'warn';
  if (status === 'invalid') return 'danger';
  return 'neutral';
};

const dateLabel = (v: string) =>
  new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Ouagadougou',
  }).format(new Date(v));

const fresh = (): SavedPromotion => {
  const now = new Date();
  now.setUTCSeconds(0, 0);
  return {
    id: crypto.randomUUID(),
    version: 0,
    name: '',
    enabled: false,
    startsAt: now.toISOString(),
    endsAt: new Date(now.getTime() + 7 * 86400000).toISOString(),
    discount: { kind: 'percent', value: 10 },
    targets: [],
  };
};

export function ManagerPromotions({
  client,
  products,
  prices,
}: {
  client: SupabaseClient;
  products: CatalogueProduct[];
  prices: CataloguePrice[];
}) {
  const [rows, setRows] = useState<SavedPromotion[]>([]);
  const [draft, setDraft] = useState<SavedPromotion | null>(null);
  const [history, setHistory] = useState<SavedPromotion[] | null>(null);
  const [historyId, setHistoryId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'error' | 'info' | 'warning'>('info');
  const [search, setSearch] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [stats, setStats] = useState<PromotionStats | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const lock = useRef(false);
  const pending = useRef<{ signature: string; id: string } | null>(null);

  const formulas = prices.flatMap((q) => {
    const p = products.find((x) => x.id === q.product_id);
    return p && p.active && p.availability === 'available' && q.active
      ? [{ productId: p.id, duration: q.duration, regularPrice: q.unit_price, name: p.name }]
      : [];
  });

  const load = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const r = await client.rpc('jc_list_promotions_v33');
      if (r.error) throw Error();
      setRows(parsePromotionList(r.data));
      setLoaded(true);
      setNow(Date.now());
    } catch {
      setLoaded(false);
      setMessageTone('error');
      setMessage('Promotions indisponibles. Rechargez avant toute modification.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [client]);

  const change = (patch: Partial<SavedPromotion>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setConfirmed(false);
  };

  const edit = (p: SavedPromotion) => {
    setDraft({ ...p });
    setConfirmed(false);
    setSearch('');
    setMessage('');
    setHistory(null);
    pending.current = null;
  };

  const assessment = draft ? checkCampaignPrices(draft, formulas) : null;
  const valid =
    !!draft &&
    validatePromotion(draft).length === 0 &&
    (!draft.enabled || !!assessment?.valid);

  const save = async (p: SavedPromotion) => {
    if (lock.current || !loaded || validatePromotion(p).length) return;
    if (p.enabled && (!checkCampaignPrices(p, formulas).valid || !confirmed)) return;
    const sig = JSON.stringify(p);
    const req = pending.current?.signature === sig ? pending.current.id : crypto.randomUUID();
    pending.current = { signature: sig, id: req };
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const r = await client.rpc('jc_save_promotion_v33', {
        p_request: req,
        p_id: p.id,
        p_expected_version: p.version,
        p_name: p.name,
        p_enabled: p.enabled,
        p_starts: p.startsAt,
        p_ends: p.endsAt,
        p_kind: p.discount.kind,
        p_value: p.discount.value,
        p_targets: p.targets,
      });
      if (r.error) {
        setMessageTone('error');
        setMessage(
          r.error.message === 'Promotion changed'
            ? 'Campagne modifiée ailleurs. Rechargez la liste avant de réessayer.'
            : 'Enregistrement non confirmé. Vérifiez les données et réessayez la même demande.'
        );
        return;
      }
      const saved = parseSavedPromotion(r.data);
      if (saved.id !== p.id || saved.version !== p.version + 1) throw Error();
      setRows((old) => [saved, ...old.filter((x) => x.id !== saved.id)]);
      setDraft(null);
      setConfirmed(false);
      setHistory(null);
      pending.current = null;
      setNow(Date.now());
      setMessageTone('success');
      setMessage(
        saved.enabled
          ? 'Campagne enregistrée. Son statut dépend de la période et des offres disponibles.'
          : 'Campagne enregistrée et désactivée.'
      );
    } catch {
      setMessageTone('error');
      setMessage('Enregistrement non confirmé. Rechargez pour vérifier le résultat.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const showStats = async (id: string) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setStats(null);
    setMessage('');
    try {
      const r = await client.rpc('jc_promotion_stats_v33', { p_id: id });
      if (r.error) throw Error();
      setStats(parsePromotionStats(r.data, id));
    } catch {
      setMessageTone('error');
      setMessage('Statistiques indisponibles.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const showHistory = async (id: string) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setHistory(null);
    setHistoryId(id);
    setMessage('');
    try {
      const r = await client.rpc('jc_promotion_history_v33', { p_id: id });
      if (r.error || !Array.isArray(r.data) || r.data.length > 100) throw Error();
      const parsed = r.data.map(parseSavedPromotion);
      if (parsed.some((p) => p.id !== id)) throw Error();
      setHistory(parsed);
    } catch {
      setMessageTone('error');
      setMessage('Historique indisponible.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const toggle = (t: PromotionTarget) => {
    if (!draft) return;
    const k = promotionTargetKey(t);
    change({
      targets: draft.targets.some((x) => promotionTargetKey(x) === k)
        ? draft.targets.filter((x) => promotionTargetKey(x) !== k)
        : [...draft.targets, t],
    });
  };

  const filtered = formulas.filter((f) =>
    `${f.name} ${f.duration}`.toLocaleLowerCase('fr').includes(search.toLocaleLowerCase('fr'))
  );
  const selected = new Set(draft?.targets.map(promotionTargetKey) ?? []);

  return (
    <section className="manager-panel jc-promotions-panel" aria-label="Gestion des promotions">
      <div className="jc-sub-panel-head">
        <div>
          <h3>Promotions</h3>
          <p className="manager-footnote">
            Programmez des réductions sur une ou plusieurs formules. Les prix normaux restent
            inchangés. Le meilleur prix valide s’applique, sans cumul.
          </p>
        </div>
        <div className="manager-line">
          <button type="button" disabled={busy} onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Actualiser</span>
          </button>
          <button
            type="button"
            className="jc-v2-primary"
            disabled={busy || !loaded}
            onClick={() => edit(fresh())}
          >
            <Plus size={15} aria-hidden="true" />
            <span>Créer une promotion</span>
          </button>
        </div>
      </div>

      {busy && !loaded && (
        <LoadingState label="Chargement des campagnes promotionnelles…" rows={3} />
      )}

      {loaded && (
        <div className="manager-grid jc-promo-kpis">
          {(['active', 'scheduled', 'expired', 'disabled'] as const).map((s) => (
            <div className="manager-card" key={s}>
              <p>{statuses[s]}</p>
              <strong>{rows.filter((p) => promotionStatus(p, now) === s).length}</strong>
            </div>
          ))}
        </div>
      )}

      {draft && (
        <form
          className="manager-form jc-form-structured jc-promo-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) void save({ ...draft, name: draft.name.trim() });
          }}
        >
          <h3>{draft.version ? 'Modifier la campagne' : 'Nouvelle campagne'}</h3>

          <div className="jc-form-grid">
            <label>
              Nom de la campagne
              <input
                required
                maxLength={120}
                value={draft.name}
                disabled={busy}
                placeholder="Ex. Promo Rentrée"
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>

            <label>
              Type de réduction
              <select
                value={draft.discount.kind}
                disabled={busy}
                onChange={(e) =>
                  change({
                    discount: {
                      kind: e.target.value as 'percent' | 'fixed',
                      value: e.target.value === 'percent' ? 10 : 500,
                    },
                  })
                }
              >
                <option value="percent">Pourcentage</option>
                <option value="fixed">Montant fixe (FCFA)</option>
              </select>
            </label>

            <label>
              Valeur de la réduction
              <input
                type="number"
                min={1}
                max={draft.discount.kind === 'percent' ? 99 : 999999998}
                step={1}
                value={draft.discount.value || ''}
                disabled={busy}
                onChange={(e) =>
                  change({ discount: { ...draft.discount, value: Number(e.target.value) } })
                }
              />
            </label>

            <label>
              Début (heure de Ouagadougou)
              <input
                type="datetime-local"
                required
                value={toUtcInput(draft.startsAt)}
                disabled={busy}
                onChange={(e) => change({ startsAt: fromUtcInput(e.target.value) })}
              />
            </label>

            <label>
              Fin exclusive (heure de Ouagadougou)
              <input
                type="datetime-local"
                required
                value={toUtcInput(draft.endsAt)}
                disabled={busy}
                onChange={(e) => change({ endsAt: fromUtcInput(e.target.value) })}
              />
            </label>
          </div>

          <fieldset disabled={busy} className="jc-promo-targets">
            <legend>Formules concernées ({draft.targets.length})</legend>
            <div className="jc-promo-target-controls">
              <label>
                <span className="jc-inline-label">
                  <Search size={14} aria-hidden="true" />
                  <span>Rechercher une offre</span>
                </span>
                <input
                  value={search}
                  placeholder="Ex. Netflix, 3 mois…"
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <div className="manager-line">
                <button
                  type="button"
                  onClick={() => {
                    const map = new Map(draft.targets.map((t) => [promotionTargetKey(t), t]));
                    for (const f of filtered) {
                      map.set(promotionTargetKey(f), {
                        productId: f.productId,
                        duration: f.duration,
                      });
                    }
                    change({ targets: [...map.values()].slice(0, 500) });
                  }}
                >
                  <CheckSquare size={14} aria-hidden="true" />
                  <span>Sélectionner les résultats</span>
                </button>
                <button type="button" onClick={() => change({ targets: [] })}>
                  <XSquare size={14} aria-hidden="true" />
                  <span>Tout désélectionner</span>
                </button>
              </div>
            </div>

            {!filtered.length && <p className="manager-footnote">Aucune formule disponible.</p>}

            <div className="manager-list jc-promo-formula-list">
              {filtered.map((f) => (
                <label className="manager-checkbox" key={promotionTargetKey(f)}>
                  <input
                    type="checkbox"
                    checked={selected.has(promotionTargetKey(f))}
                    onChange={() => toggle({ productId: f.productId, duration: f.duration })}
                  />
                  <span>
                    {f.name} · {f.duration} · {formatFCFA(f.regularPrice)}
                  </span>
                </label>
              ))}
            </div>

            {draft.targets
              .filter(
                (t) => !formulas.some((f) => promotionTargetKey(f) === promotionTargetKey(t))
              )
              .map((t) => (
                <div className="manager-line jc-promo-unavailable" key={promotionTargetKey(t)}>
                  <span>
                    {t.productId} · {t.duration} (indisponible)
                  </span>
                  <button type="button" onClick={() => toggle(t)}>
                    Retirer
                  </button>
                </div>
              ))}
          </fieldset>

          {selected.size > 0 && (
            <div className="jc-promo-preview-block">
              <h4>Aperçu des prix</h4>
              <div className="manager-list">
                {formulas
                  .filter((f) => selected.has(promotionTargetKey(f)))
                  .map((f) => {
                    const price = discountedPrice(f.regularPrice, draft.discount);
                    return (
                      <article className="jc-promo-preview-item" key={promotionTargetKey(f)}>
                        <strong>
                          {f.name} · {f.duration}
                        </strong>
                        <span>
                          <s>{formatFCFA(f.regularPrice)}</s> →{' '}
                          {price === null ? 'Réduction invalide' : formatFCFA(price)}
                        </span>
                      </article>
                    );
                  })}
              </div>
            </div>
          )}

          {assessment?.invalidTargets.length ? (
            <FeedbackBanner
              tone="error"
              message="Certaines formules sont indisponibles ou la réduction est invalide."
            />
          ) : null}

          {assessment?.unknownCostTargets.length ? (
            <FeedbackBanner
              tone="warning"
              message="Coût fournisseur par formule non renseigné : rentabilité non vérifiable. Contrôlez vos coûts avant activation."
            />
          ) : null}

          <label className="manager-checkbox">
            <input
              type="checkbox"
              checked={draft.enabled}
              disabled={busy}
              onChange={(e) => change({ enabled: e.target.checked })}
            />
            <span>Activer ou programmer la campagne</span>
          </label>

          {draft.enabled && (
            <label className="manager-checkbox">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={busy}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <span>Je confirme les prix, dates et la vérification de la rentabilité.</span>
            </label>
          )}

          <div className="manager-line">
            <button
              type="submit"
              className="jc-v2-primary"
              disabled={busy || !loaded || !valid || (draft.enabled && !confirmed)}
            >
              Enregistrer la campagne
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft(null);
                setConfirmed(false);
              }}
            >
              Annuler
            </button>
          </div>
        </form>
      )}

      {loaded && (
        <div className="jc-promo-campaigns">
          <h3>Campagnes ({rows.length})</h3>
          {!rows.length ? (
            <EmptyState
              title="Aucune campagne enregistrée."
              description="Créez une promotion pour appliquer une réduction temporaire sur les formules de votre choix."
            />
          ) : (
            <div className="manager-list">
              {rows.map((p) => {
                const status = promotionStatus(p, now);
                return (
                  <article className="jc-promo-card" key={p.id}>
                    <div className="jc-promo-card-head">
                      <div className="jc-promo-card-title">
                        <Tag size={15} aria-hidden="true" />
                        <strong>{p.name}</strong>
                      </div>
                      <StatusBadge tone={statusTone(status)}>{statuses[status]}</StatusBadge>
                    </div>
                    <span>
                      {p.discount.kind === 'percent'
                        ? `${p.discount.value} %`
                        : formatFCFA(p.discount.value)}{' '}
                      · {p.targets.length} formule(s)
                    </span>
                    <span>
                      {dateLabel(p.startsAt)} → {dateLabel(p.endsAt)}
                    </span>
                    <div className="manager-line">
                      <button type="button" disabled={busy} onClick={() => edit(p)}>
                        <Pencil size={14} aria-hidden="true" />
                        <span>Modifier</span>
                      </button>
                      {p.enabled && (
                        <button
                          type="button"
                          className="jc-v2-danger"
                          disabled={busy}
                          onClick={() =>
                            setConfirmRequest({
                              title: 'Désactiver cette campagne ?',
                              message: `La campagne « ${p.name} » sera désactivée immédiatement et les tarifs normaux s’appliqueront sur JC Store.`,
                              confirmLabel: 'Désactiver la campagne',
                              tone: 'danger',
                              onConfirm: () => save({ ...p, enabled: false }),
                            })
                          }
                        >
                          <PowerOff size={14} aria-hidden="true" />
                          <span>Désactiver</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void showHistory(p.id)}
                      >
                        <History size={14} aria-hidden="true" />
                        <span>Historique</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void showStats(p.id)}
                      >
                        <BarChart3 size={14} aria-hidden="true" />
                        <span>Statistiques</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {stats && (
        <section className="manager-panel jc-promo-stats" aria-label="Statistiques de campagne">
          <div className="jc-sub-panel-head">
            <div>
              <h3>
                Résultats — {rows.find((p) => p.id === stats.promotionId)?.name ?? 'Campagne'}
              </h3>
              <p className="manager-footnote">
                Ventes vérifiées, montant brut avant remboursements. Seules les lignes
                promotionnelles sont comptées.
              </p>
            </div>
            <div className="manager-line">
              <button
                type="button"
                disabled={busy}
                onClick={() => void showStats(stats.promotionId)}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>Actualiser les statistiques</span>
              </button>
              <button type="button" onClick={() => setStats(null)}>
                Fermer les statistiques
              </button>
            </div>
          </div>

          <div className="manager-grid">
            {[
              ['Demandes', String(stats.requests)],
              ['Commandes confirmées', String(stats.orders)],
              ['Unités vendues', String(stats.units)],
              ['Ventes brutes', formatFCFA(stats.revenue)],
              ['Remises accordées', formatFCFA(stats.savings)],
              [
                'Marge brute',
                stats.grossMargin === null ? 'Non déterminée' : formatFCFA(stats.grossMargin),
              ],
            ].map(([label, value]) => (
              <div className="manager-card" key={label}>
                <p>{label}</p>
                <strong>{value}</strong>
              </div>
            ))}
          </div>

          <p className="manager-footnote">
            Coûts attestés : {stats.coveredLines}/{stats.lines} ligne(s).{' '}
            {stats.coveredMargin === null
              ? 'Aucune marge attestée.'
              : `Marge sur les lignes couvertes : ${formatFCFA(stats.coveredMargin)}.`}
          </p>
        </section>
      )}

      {history && (
        <div className="manager-panel jc-promo-history">
          <div className="jc-sub-panel-head">
            <h4>Historique — {rows.find((p) => p.id === historyId)?.name ?? 'Campagne'}</h4>
            <button type="button" onClick={() => setHistory(null)}>
              Fermer l’historique
            </button>
          </div>
          <div className="manager-list">
            {history.map((p) => (
              <article key={p.version}>
                <strong>
                  Version {p.version} · {p.name}
                </strong>
                <span>
                  {p.enabled ? 'Activée' : 'Désactivée'} ·{' '}
                  {p.discount.kind === 'percent'
                    ? `${p.discount.value} %`
                    : formatFCFA(p.discount.value)}{' '}
                  · {p.targets.length} formule(s)
                </span>
                <span>
                  {dateLabel(p.startsAt)} → {dateLabel(p.endsAt)}
                </span>
              </article>
            ))}
          </div>
        </div>
      )}

      <FeedbackBanner
        tone={messageTone}
        message={message}
        onDismiss={() => setMessage('')}
      />

      <ConfirmDialog
        request={confirmRequest}
        busy={busy}
        onClose={() => setConfirmRequest(null)}
      />
    </section>
  );
}
