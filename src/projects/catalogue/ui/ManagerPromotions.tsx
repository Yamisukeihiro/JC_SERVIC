import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Banknote,
  CheckSquare,
  History,
  Pencil,
  Percent,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Trash2,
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
import {
  applyBulkPercentToCustomPrices,
  applyBulkTargetPrice,
  buildCustomPriceCampaigns,
  evaluateCustomPriceEntry,
  type FormulaOption,
  type PromotionPricingMode,
} from '../domain/promotionCustomPrices';
import {
  PROMOTION_PURGE_CONFIRMATION,
  buildPromotionRelaunchDraft,
  canDeletePromotionPermanently,
  canRelaunchPromotion,
  promotionDeleteError,
  promotionDeletePrompt,
} from '../domain/promotionLifecycle';
import {
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  LoadingState,
  ManagerDrawer,
  StatusBadge,
  type ConfirmRequest,
  type StatusTone,
} from '../../../shared/ui/ManagerPrimitives';
import { publishStoreSync } from '../../../shared/domain/storeSync';
import { StoreSyncBar } from './StoreSyncBar';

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
    discount: { kind: 'fixed', value: 500 },
    targets: [],
  };
};

const DURATION_PRESETS = [
  { label: '24 h', days: 1 },
  { label: '3 jours', days: 3 },
  { label: '7 jours', days: 7 },
  { label: '14 jours', days: 14 },
  { label: '30 jours', days: 30 },
];

const QUICK_PERCENTS = [10, 15, 20, 25];

function durationMatchesFilter(duration: string, filter: string): boolean {
  if (filter === 'all') return true;
  const normalized = duration.toLocaleLowerCase('fr');
  return normalized.startsWith(filter);
}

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
  const [relaunching, setRelaunching] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'scheduled' | 'expired' | 'disabled'>('all');
  const [pricingMode, setPricingMode] = useState<PromotionPricingMode>('target_price');
  const [customPrices, setCustomPrices] = useState<Record<string, string>>({});
  const [bulkPriceInput, setBulkPriceInput] = useState('');
  const [bulkNote, setBulkNote] = useState('');
  const [durationFilter, setDurationFilter] = useState('all');
  const [history, setHistory] = useState<SavedPromotion[] | null>(null);
  const [historyId, setHistoryId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'error' | 'info' | 'warning'>('info');
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(Date.now);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const lock = useRef(false);
  const pending = useRef<{ signature: string; id: string } | null>(null);
  const pendingBatch = useRef<{ signature: string; ids: string[]; campaignIds: string[] } | null>(
    null
  );

  const formulas: FormulaOption[] = useMemo(
    () =>
      prices.flatMap((q) => {
        const p = products.find((x) => x.id === q.product_id);
        return p && p.active && p.availability === 'available' && q.active
          ? [{ productId: p.id, duration: q.duration, regularPrice: q.unit_price, name: p.name }]
          : [];
      }),
    [products, prices]
  );

  const formulaByKey = useMemo(
    () => new Map(formulas.map((f) => [promotionTargetKey(f), f])),
    [formulas]
  );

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
  };

  const prefillCustomPricesFromDraft = (p: SavedPromotion) => {
    const map: Record<string, string> = {};
    for (const target of p.targets) {
      const key = promotionTargetKey(target);
      const formula = formulaByKey.get(key);
      if (!formula) continue;
      const computed = discountedPrice(formula.regularPrice, p.discount);
      if (computed !== null) {
        map[key] = String(computed);
      }
    }
    return map;
  };

  const openCreate = () => {
    setDraft(fresh());
    setRelaunching(false);
    setPricingMode('target_price');
    setCustomPrices({});
    setBulkPriceInput('');
    setBulkNote('');
    setDurationFilter('all');
    setSearch('');
    setMessage('');
    setHistory(null);
    pending.current = null;
    pendingBatch.current = null;
  };

  const edit = (p: SavedPromotion) => {
    setDraft({
      ...p,
      discount: { ...p.discount },
      targets: p.targets.map((t) => ({ ...t })),
    });
    setRelaunching(false);
    setPricingMode(p.discount.kind === 'percent' ? 'percent' : 'fixed');
    setCustomPrices(prefillCustomPricesFromDraft(p));
    setBulkPriceInput('');
    setBulkNote('');
    setDurationFilter('all');
    setSearch('');
    setMessage('');
    setHistory(null);
    pending.current = null;
    pendingBatch.current = null;
  };

  const openRelaunch = (p: SavedPromotion) => {
    const relaunched = buildPromotionRelaunchDraft(p, Date.now());
    setDraft(relaunched);
    setRelaunching(true);
    setPricingMode(p.discount.kind === 'percent' ? 'percent' : 'fixed');
    setCustomPrices(prefillCustomPricesFromDraft(relaunched));
    setBulkPriceInput('');
    setBulkNote('');
    setDurationFilter('all');
    setSearch('');
    setMessage('');
    setHistory(null);
    pending.current = null;
    pendingBatch.current = null;
  };

  const requestDeletePromotion = (p: SavedPromotion) => {
    const check = canDeletePromotionPermanently(p, now);
    if (!check.allowed) {
      setMessageTone('warning');
      setMessage(
        check.reason ??
          'Désactivez d’abord cette campagne avant de la supprimer définitivement.'
      );
      return;
    }
    const prompt = promotionDeletePrompt(p.name);
    setConfirmRequest({
      title: prompt.title,
      message: prompt.message,
      confirmLabel: prompt.confirmLabel,
      confirmationWord: prompt.confirmationWord,
      tone: prompt.tone,
      onConfirm: async () => {
        if (lock.current || !loaded) return;
        lock.current = true;
        setBusy(true);
        setMessage('');
        try {
          const r = await client.rpc('jc_delete_promotion_v33', {
            p_id: p.id,
            p_expected_version: p.version,
            p_confirm: PROMOTION_PURGE_CONFIRMATION,
          });
          if (r.error) {
            setMessageTone('error');
            setMessage(promotionDeleteError(r.error.code, r.error.message));
            return;
          }
          if (r.data !== p.id) throw Error();
          setRows((old) => old.filter((x) => x.id !== p.id));
          if (historyId === p.id) {
            setHistory(null);
            setHistoryId('');
          }
          if (draft?.id === p.id) {
            setDraft(null);
            setRelaunching(false);
          }
          setNow(Date.now());
          publishStoreSync('promotions', p.name);
          setMessageTone('success');
          setMessage(prompt.success);
        } catch {
          setMessageTone('error');
          setMessage('Suppression définitive non confirmée. Rechargez la liste avant de réessayer.');
        } finally {
          lock.current = false;
          setBusy(false);
        }
      },
    });
  };

  const switchPricingMode = (nextMode: PromotionPricingMode) => {
    setPricingMode(nextMode);
    setBulkNote('');
    if (!draft) return;
    if (nextMode === 'target_price') {
      setCustomPrices((prev) => {
        const next = { ...prev };
        for (const target of draft.targets) {
          const key = promotionTargetKey(target);
          if (next[key]) continue;
          const formula = formulaByKey.get(key);
          if (!formula) continue;
          const computed = discountedPrice(formula.regularPrice, draft.discount);
          if (computed !== null) next[key] = String(computed);
        }
        return next;
      });
    } else if (nextMode === 'percent') {
      change({
        discount: {
          kind: 'percent',
          value: draft.discount.kind === 'percent' ? draft.discount.value : 10,
        },
      });
    } else {
      change({
        discount: {
          kind: 'fixed',
          value: draft.discount.kind === 'fixed' ? draft.discount.value : 500,
        },
      });
    }
  };

  const selectedFormulas = useMemo(() => {
    if (!draft) return [];
    const seen = new Set<string>();
    const list: FormulaOption[] = [];
    for (const target of draft.targets) {
      const key = promotionTargetKey(target);
      if (seen.has(key)) continue;
      seen.add(key);
      const formula = formulaByKey.get(key);
      if (formula) list.push(formula);
    }
    return list;
  }, [draft, formulaByKey]);

  const unavailableTargets = useMemo(() => {
    if (!draft) return [];
    return draft.targets.filter((t) => !formulaByKey.has(promotionTargetKey(t)));
  }, [draft, formulaByKey]);

  const customEntries = useMemo(
    () =>
      selectedFormulas.map((formula) =>
        evaluateCustomPriceEntry(formula, customPrices[promotionTargetKey(formula)] ?? '')
      ),
    [selectedFormulas, customPrices]
  );

  const customPlan = useMemo(() => {
    if (!draft || pricingMode !== 'target_price') return null;
    return buildCustomPriceCampaigns({
      baseId: draft.id,
      baseVersion: draft.version,
      baseName: draft.name,
      enabled: draft.enabled,
      startsAt: draft.startsAt,
      endsAt: draft.endsAt,
      entries: customEntries,
      makeId: () => '00000000-0000-4000-8000-000000000000',
    });
  }, [draft, pricingMode, customEntries]);

  const assessment = draft && pricingMode !== 'target_price' ? checkCampaignPrices(draft, formulas) : null;

  const canSaveDraft = (forceEnabled?: boolean): boolean => {
    if (!draft || !loaded) return false;
    const enabled = forceEnabled ?? draft.enabled;
    const trimmedName = draft.name.trim();
    if (!trimmedName) return false;
    if (pricingMode === 'target_price') {
      if (unavailableTargets.length > 0 && enabled) return false;
      const plan = buildCustomPriceCampaigns({
        baseId: draft.id,
        baseVersion: draft.version,
        baseName: trimmedName,
        enabled,
        startsAt: draft.startsAt,
        endsAt: draft.endsAt,
        entries: customEntries,
        makeId: () => '00000000-0000-4000-8000-000000000000',
      });
      return plan.valid && (!enabled || plan.campaigns.every((c) => checkCampaignPrices(c, formulas).valid));
    }
    const candidate = { ...draft, name: trimmedName, enabled };
    return (
      validatePromotion(candidate).length === 0 &&
      (!enabled || checkCampaignPrices(candidate, formulas).valid)
    );
  };

  const saveSingle = async (p: SavedPromotion) => {
    if (lock.current || !loaded || validatePromotion(p).length) return;
    if (p.enabled && !checkCampaignPrices(p, formulas).valid) return;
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
      setRelaunching(false);
      setHistory(null);
      pending.current = null;
      const savedNow = Date.now();
      setNow(savedNow);
      publishStoreSync('promotions', saved.name);
      const nextStatus = promotionStatus(saved, savedNow);
      setMessageTone('success');
      setMessage(
        saved.enabled
          ? nextStatus === 'active'
            ? `Campagne « ${saved.name} » activée et synchronisée avec JC Store.`
            : nextStatus === 'scheduled'
              ? `Campagne « ${saved.name} » programmée et synchronisée avec JC Store.`
              : `Campagne « ${saved.name} » enregistrée (période expirée).`
          : `Campagne « ${saved.name} » désactivée et synchronisée avec JC Store.`
      );
    } catch {
      setMessageTone('error');
      setMessage('Enregistrement non confirmé. Rechargez pour vérifier le résultat.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const saveCustomCampaigns = async (forceEnabled?: boolean) => {
    if (lock.current || !draft || !loaded) return;
    const enabled = forceEnabled ?? draft.enabled;
    const trimmedName = draft.name.trim();
    const signature = JSON.stringify({
      baseId: draft.id,
      baseVersion: draft.version,
      baseName: trimmedName,
      enabled,
      startsAt: draft.startsAt,
      endsAt: draft.endsAt,
      entries: customEntries.map((e) => [e.key, e.promoPrice]),
    });

    const previewPlan = buildCustomPriceCampaigns({
      baseId: draft.id,
      baseVersion: draft.version,
      baseName: trimmedName,
      enabled,
      startsAt: draft.startsAt,
      endsAt: draft.endsAt,
      entries: customEntries,
      makeId: () => '00000000-0000-4000-8000-000000000000',
    });
    if (!previewPlan.valid) {
      setMessageTone('error');
      setMessage(previewPlan.errors[0] ?? 'Vérifiez les montants saisis.');
      return;
    }

    if (
      !pendingBatch.current ||
      pendingBatch.current.signature !== signature ||
      pendingBatch.current.ids.length !== previewPlan.campaigns.length
    ) {
      pendingBatch.current = {
        signature,
        ids: previewPlan.campaigns.map(() => crypto.randomUUID()),
        campaignIds: previewPlan.campaigns.map((c, idx) =>
          idx === 0 ? draft.id : crypto.randomUUID()
        ),
      };
    }

    const batchIds = pendingBatch.current;
    let nextIdIndex = 1;
    const finalPlan = buildCustomPriceCampaigns({
      baseId: draft.id,
      baseVersion: draft.version,
      baseName: trimmedName,
      enabled,
      startsAt: draft.startsAt,
      endsAt: draft.endsAt,
      entries: customEntries,
      makeId: () => batchIds.campaignIds[nextIdIndex++] ?? crypto.randomUUID(),
    });
    if (!finalPlan.valid) return;

    lock.current = true;
    setBusy(true);
    setMessage('');
    const savedRows: SavedPromotion[] = [];
    try {
      for (let i = 0; i < finalPlan.campaigns.length; i += 1) {
        const campaign = finalPlan.campaigns[i];
        const r = await client.rpc('jc_save_promotion_v33', {
          p_request: batchIds.ids[i],
          p_id: campaign.id,
          p_expected_version: campaign.version,
          p_name: campaign.name,
          p_enabled: campaign.enabled,
          p_starts: campaign.startsAt,
          p_ends: campaign.endsAt,
          p_kind: campaign.discount.kind,
          p_value: campaign.discount.value,
          p_targets: campaign.targets,
        });
        if (r.error) {
          throw new Error(
            r.error.message === 'Promotion changed'
              ? 'Campagne modifiée ailleurs. Rechargez la liste avant de réessayer.'
              : 'Enregistrement non confirmé. Vérifiez les montants et réessayez.'
          );
        }
        const saved = parseSavedPromotion(r.data);
        savedRows.push(saved);
      }

      const savedIds = new Set(savedRows.map((x) => x.id));
      setRows((old) => [...savedRows, ...old.filter((x) => !savedIds.has(x.id))]);
      setDraft(null);
      setRelaunching(false);
      setHistory(null);
      pendingBatch.current = null;
      const savedNow = Date.now();
      setNow(savedNow);
      publishStoreSync('promotions', trimmedName);
      const count = savedRows.length;
      const statusSample = promotionStatus(savedRows[0], savedNow);
      setMessageTone('success');
      if (count === 1) {
        setMessage(
          enabled
            ? statusSample === 'active'
              ? `Campagne « ${savedRows[0].name} » activée (${selectedFormulas.length} service(s)) et synchronisée avec JC Store.`
              : statusSample === 'scheduled'
                ? `Campagne « ${savedRows[0].name} » programmée (${selectedFormulas.length} service(s)) et synchronisée avec JC Store.`
                : `Campagne « ${savedRows[0].name} » enregistrée (période expirée).`
            : `Campagne « ${savedRows[0].name} » enregistrée comme brouillon.`
        );
      } else {
        setMessage(
          enabled
            ? `${count} lots de la campagne « ${trimmedName} » (${selectedFormulas.length} services) activés et synchronisés avec JC Store.`
            : `${count} lots de la campagne « ${trimmedName} » (${selectedFormulas.length} services) enregistrés.`
        );
      }
    } catch (err) {
      if (savedRows.length > 0) {
        const savedIds = new Set(savedRows.map((x) => x.id));
        setRows((old) => [...savedRows, ...old.filter((x) => !savedIds.has(x.id))]);
      }
      setMessageTone('error');
      setMessage(
        err instanceof Error && err.message
          ? err.message
          : 'Enregistrement non confirmé. Rechargez pour vérifier le résultat.'
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const handleSubmitForm = (forceEnabled?: boolean) => {
    if (!draft) return;
    if (pricingMode === 'target_price') {
      void saveCustomCampaigns(forceEnabled);
      return;
    }
    const enabled = forceEnabled ?? draft.enabled;
    void saveSingle({ ...draft, name: draft.name.trim(), enabled });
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
    const exists = draft.targets.some((x) => promotionTargetKey(x) === k);
    change({
      targets: exists
        ? draft.targets.filter((x) => promotionTargetKey(x) !== k)
        : [...draft.targets, t],
    });
  };

  const applyDurationPreset = (days: number) => {
    if (!draft) return;
    const startMs = Date.parse(draft.startsAt);
    const baseMs = Number.isFinite(startMs) ? startMs : Date.now();
    const endDate = new Date(baseMs + days * 86400000);
    endDate.setUTCSeconds(0, 0);
    change({ endsAt: endDate.toISOString() });
  };

  const filtered = formulas.filter((f) => {
    if (!durationMatchesFilter(f.duration, durationFilter)) return false;
    return `${f.name} ${f.duration}`.toLocaleLowerCase('fr').includes(search.toLocaleLowerCase('fr'));
  });
  const selected = new Set(draft?.targets.map(promotionTargetKey) ?? []);

  const validSave = canSaveDraft();
  const validSaveAndActivate = canSaveDraft(true);
  const campaignBatchCount = pricingMode === 'target_price' ? customPlan?.campaigns.length ?? 0 : 1;

  const displayedRows = useMemo(() => {
    if (statusFilter === 'all') return rows;
    return rows.filter((p) => promotionStatus(p, now) === statusFilter);
  }, [rows, statusFilter, now]);

  return (
    <section className="manager-panel jc-promotions-panel" aria-label="Gestion des promotions">
      <div className="jc-sub-panel-head">
        <div>
          <h3>Promotions</h3>
          <p className="manager-footnote">
            Définissez directement le montant promo de chaque service sélectionné, ou appliquez une
            réduction en pourcentage / montant fixe. Les prix normaux restent inchangés.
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
            onClick={openCreate}
          >
            <Plus size={15} aria-hidden="true" />
            <span>Créer une promotion</span>
          </button>
        </div>
      </div>

      <StoreSyncBar client={client} scope="promotions" onSync={load} />

      {busy && !loaded && (
        <LoadingState label="Chargement des campagnes promotionnelles…" rows={3} />
      )}

      {loaded && (
        <>
          <div className="jc-shared-kpi-strip jc-promo-kpi-strip" role="region" aria-label="Synthèse des promotions">
            {(
              [
                { id: 'active', label: 'Actives', sub: 'En cours sur JC Store', tone: '' },
                { id: 'scheduled', label: 'Programmées', sub: 'Début planifié', tone: '' },
                { id: 'expired', label: 'Expirées', sub: 'Relançables ou purgeables', tone: 'is-warn' },
                { id: 'disabled', label: 'Désactivées', sub: 'Hors ligne', tone: '' },
              ] as const
            ).map((kpi) => {
              const countForStatus = rows.filter((p) => promotionStatus(p, now) === kpi.id).length;
              return (
                <button
                  key={kpi.id}
                  type="button"
                  className={`jc-shared-kpi-cell jc-kpi-btn${statusFilter === kpi.id ? ' is-selected' : ''}`}
                  onClick={() => setStatusFilter((cur) => (cur === kpi.id ? 'all' : kpi.id))}
                >
                  <span className="jc-shared-kpi-label">{kpi.label}</span>
                  <strong
                    className={`jc-shared-kpi-value${kpi.tone && countForStatus > 0 ? ' ' + kpi.tone : ''}`}
                  >
                    {countForStatus}
                  </strong>
                  <small className="jc-shared-kpi-sub">{kpi.sub}</small>
                </button>
              );
            })}
          </div>

          <div className="jc-quick-filters" role="group" aria-label="Filtrer les campagnes par statut">
            {(
              [
                ['all', `Toutes (${rows.length})`],
                ['active', 'Actives'],
                ['scheduled', 'Programmées'],
                ['expired', 'Expirées'],
                ['disabled', 'Désactivées'],
              ] as const
            ).map(([filterId, filterLabel]) => (
              <button
                key={filterId}
                type="button"
                className="jc-quick-filter-btn"
                aria-pressed={statusFilter === filterId}
                onClick={() => setStatusFilter(filterId)}
              >
                {filterLabel}
              </button>
            ))}
          </div>
        </>
      )}

      {draft && (
        <ManagerDrawer
          ariaLabel={
            relaunching
              ? 'Relancer la campagne'
              : draft.version
                ? 'Modifier la campagne'
                : 'Nouvelle campagne'
          }
          title={
            relaunching
              ? 'Relancer la campagne'
              : draft.version
                ? 'Modifier la campagne'
                : 'Nouvelle campagne'
          }
          subtitle={
            relaunching
              ? `${draft.name.trim() || 'Campagne'} · Nouvelles dates proposées`
              : draft.name.trim() || undefined
          }
          closeLabel="Fermer l’éditeur de campagne"
          canCloseOnEscape={!confirmRequest && !busy}
          onClose={() => {
            if (!busy) {
              setDraft(null);
              setRelaunching(false);
            }
          }}
        >
        <form
          className="manager-form jc-form-structured jc-promo-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (validSave) handleSubmitForm();
          }}
        >
          {relaunching && (
            <p className="jc-bin-description jc-archive-description">
              Nouvelle période pré-remplie à partir de maintenant. Ajustez la durée si besoin puis
              validez pour relancer immédiatement cette promotion sur JC Store.
            </p>
          )}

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

          <div className="jc-promo-duration-presets" role="group" aria-label="Durée rapide de la campagne">
            <span className="jc-promo-presets-label">Durée rapide :</span>
            {DURATION_PRESETS.map((preset) => (
              <button
                key={preset.days}
                type="button"
                disabled={busy}
                onClick={() => applyDurationPreset(preset.days)}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <fieldset disabled={busy} className="jc-promo-targets">
            <legend>1. Sélectionnez les services et formules ({draft.targets.length})</legend>
            <div className="jc-promo-target-controls">
              <label>
                <span className="jc-inline-label">
                  <Search size={14} aria-hidden="true" />
                  <span>Rechercher une offre</span>
                </span>
                <input
                  value={search}
                  placeholder="Ex. Netflix, Canva, 3 mois…"
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>

              <div className="jc-promo-duration-filter" role="group" aria-label="Filtrer par durée">
                {[
                  ['all', 'Toutes'],
                  ['1 mois', '1 mois'],
                  ['3 mois', '3 mois'],
                  ['6 mois', '6 mois'],
                  ['1 an', '1 an'],
                ].map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={durationFilter === val}
                    onClick={() => setDurationFilter(val)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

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
                <button
                  type="button"
                  onClick={() => {
                    change({ targets: [] });
                    setBulkNote('');
                  }}
                >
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
                    {f.name} · {f.duration} · <strong>{formatFCFA(f.regularPrice)}</strong>
                  </span>
                </label>
              ))}
            </div>

            {unavailableTargets.map((t) => (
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

          <fieldset disabled={busy} className="jc-promo-pricing-box">
            <legend>2. Définissez le tarif de la campagne</legend>

            <div className="jc-promo-mode-switch" role="group" aria-label="Méthode de tarification">
              <button
                type="button"
                aria-pressed={pricingMode === 'target_price'}
                onClick={() => switchPricingMode('target_price')}
              >
                <Banknote size={15} aria-hidden="true" />
                <span>Montant promo par service (FCFA)</span>
              </button>
              <button
                type="button"
                aria-pressed={pricingMode === 'percent'}
                onClick={() => switchPricingMode('percent')}
              >
                <Percent size={15} aria-hidden="true" />
                <span>Pourcentage global (%)</span>
              </button>
              <button
                type="button"
                aria-pressed={pricingMode === 'fixed'}
                onClick={() => switchPricingMode('fixed')}
              >
                <Tag size={15} aria-hidden="true" />
                <span>Réduction fixe (− FCFA)</span>
              </button>
            </div>

            {pricingMode === 'target_price' ? (
              <div className="jc-promo-custom-section">
                {selectedFormulas.length === 0 ? (
                  <p className="manager-footnote">
                    Sélectionnez un ou plusieurs services ci-dessus pour saisir leur montant
                    promotionnel en FCFA.
                  </p>
                ) : (
                  <>
                    <div className="jc-promo-bulk-bar">
                      <label className="jc-promo-bulk-input">
                        <span>Appliquer un montant promo commun (FCFA)</span>
                        <div className="jc-promo-bulk-row">
                          <input
                            type="text"
                            inputMode="numeric"
                            placeholder="Ex. 2000"
                            value={bulkPriceInput}
                            onChange={(e) => {
                              setBulkPriceInput(e.target.value);
                              setBulkNote('');
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const res = applyBulkTargetPrice(selectedFormulas, bulkPriceInput);
                              if (res.applied === 0) {
                                setBulkNote(
                                  'Saisissez un montant entier inférieur au prix normal des services sélectionnés.'
                                );
                                return;
                              }
                              setCustomPrices((prev) => ({ ...prev, ...res.nextValues }));
                              setBulkNote(
                                res.skipped > 0
                                  ? `Appliqué à ${res.applied} service(s) (${res.skipped} ignoré(s) car déjà à ce prix ou moins).`
                                  : `Montant appliqué à ${res.applied} service(s). Vous pouvez ajuster chaque ligne.`
                              );
                            }}
                          >
                            Appliquer
                          </button>
                        </div>
                      </label>

                      <div className="jc-promo-quick-percents">
                        <span>Ou pré-remplir par remise :</span>
                        <div className="manager-line">
                          {QUICK_PERCENTS.map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => {
                                const filled = applyBulkPercentToCustomPrices(
                                  selectedFormulas,
                                  pct
                                );
                                setCustomPrices((prev) => ({ ...prev, ...filled }));
                                setBulkNote(
                                  `Montants pré-remplis à −${pct} %. Ajustez librement chaque service ci-dessous.`
                                );
                              }}
                            >
                              <Sparkles size={13} aria-hidden="true" />
                              <span>−{pct}%</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {bulkNote && <p className="jc-promo-bulk-note">{bulkNote}</p>}

                    <div className="jc-promo-custom-list">
                      {customEntries.map((entry) => (
                        <article
                          key={entry.key}
                          className={`jc-promo-custom-row${entry.error ? ' is-error' : ' is-valid'}`}
                        >
                          <div className="jc-promo-custom-info">
                            <strong>{entry.formula.name}</strong>
                            <span>
                              {entry.formula.duration} · Prix normal :{' '}
                              <b className="jc-mono">{formatFCFA(entry.formula.regularPrice)}</b>
                            </span>
                          </div>

                          <label className="jc-promo-amount-field">
                            <span className="sr-only">
                              Montant promo pour {entry.formula.name} ({entry.formula.duration})
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              placeholder={`< ${entry.formula.regularPrice}`}
                              value={entry.rawInput}
                              aria-invalid={Boolean(entry.error)}
                              onChange={(e) =>
                                setCustomPrices((prev) => ({
                                  ...prev,
                                  [entry.key]: e.target.value,
                                }))
                              }
                            />
                            <span className="jc-promo-currency">FCFA</span>
                          </label>

                          <div className="jc-promo-custom-result">
                            {entry.error ? (
                              <span className="jc-promo-row-error">{entry.error}</span>
                            ) : (
                              <span className="jc-promo-row-ok">
                                −{formatFCFA(entry.savings!)} (−{entry.discountPercent}%)
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            className="jc-promo-row-remove"
                            aria-label={`Retirer ${entry.formula.name} (${entry.formula.duration})`}
                            onClick={() =>
                              toggle({
                                productId: entry.formula.productId,
                                duration: entry.formula.duration,
                              })
                            }
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </article>
                      ))}
                    </div>

                    {customPlan && customPlan.valid && customPlan.campaigns.length > 1 && (
                      <div className="jc-promo-split-summary" role="note">
                        <strong>
                          {customPlan.campaigns.length} lots de campagne seront enregistrés
                          automatiquement
                        </strong>
                        <p>
                          Vos services ont des montants de réduction différents : JC Manager les
                          regroupe automatiquement pour appliquer chaque tarif exact sur JC Store.
                        </p>
                        <ul>
                          {customPlan.campaigns.map((c) => (
                            <li key={c.name}>
                              <strong>{c.name}</strong> — −{formatFCFA(c.savings)} sur{' '}
                              {c.items
                                .map(
                                  (i) =>
                                    `${i.name} (${i.duration}) → ${formatFCFA(i.promoPrice)}`
                                )
                                .join(', ')}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="jc-promo-global-section">
                <div className="jc-form-grid">
                  <label>
                    {pricingMode === 'percent'
                      ? 'Pourcentage de réduction (%)'
                      : 'Montant déduit sur chaque service (FCFA)'}
                    <input
                      type="number"
                      min={1}
                      max={pricingMode === 'percent' ? 99 : 999999998}
                      step={1}
                      value={draft.discount.value || ''}
                      disabled={busy}
                      onChange={(e) =>
                        change({
                          discount: {
                            kind: pricingMode,
                            value: Number(e.target.value),
                          },
                        })
                      }
                    />
                  </label>

                  {pricingMode === 'percent' && (
                    <div className="jc-promo-quick-percents">
                      <span>Raccourcis :</span>
                      <div className="manager-line">
                        {[5, 10, 15, 20, 25].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            aria-pressed={draft.discount.value === pct}
                            onClick={() => change({ discount: { kind: 'percent', value: pct } })}
                          >
                            −{pct}%
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {selectedFormulas.length > 0 && (
                  <div className="jc-promo-preview-block">
                    <h4>Aperçu des prix ({selectedFormulas.length})</h4>
                    <div className="manager-list">
                      {selectedFormulas.map((f) => {
                        const price = discountedPrice(f.regularPrice, draft.discount);
                        return (
                          <article className="jc-promo-preview-item" key={promotionTargetKey(f)}>
                            <strong>
                              {f.name} · {f.duration}
                            </strong>
                            <span>
                              <s>{formatFCFA(f.regularPrice)}</s> →{' '}
                              {price === null ? (
                                'Réduction invalide'
                              ) : (
                                <>
                                  <strong>{formatFCFA(price)}</strong>{' '}
                                  <small>(−{formatFCFA(f.regularPrice - price)})</small>
                                </>
                              )}
                            </span>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </fieldset>

          {pricingMode !== 'target_price' && assessment?.invalidTargets.length ? (
            <FeedbackBanner
              tone="error"
              message="Certaines formules sont indisponibles ou la réduction est invalide."
            />
          ) : null}

          <label className="manager-checkbox">
            <input
              type="checkbox"
              checked={draft.enabled}
              disabled={busy}
              onChange={(e) => change({ enabled: e.target.checked })}
            />
            <span>Activer ou programmer la campagne dès l’enregistrement</span>
          </label>

          <div className="manager-line">
            <button
              type="submit"
              className="jc-v2-primary"
              disabled={busy || !loaded || !validSave}
            >
              {relaunching
                ? 'Relancer et activer'
                : campaignBatchCount > 1
                  ? `Enregistrer les ${campaignBatchCount} lots`
                  : 'Enregistrer la campagne'}
            </button>
            {!draft.enabled && (
              <button
                type="button"
                className="jc-v2-primary"
                disabled={busy || !loaded || !validSaveAndActivate}
                onClick={() => handleSubmitForm(true)}
              >
                <Power size={14} aria-hidden="true" />
                <span>
                  {campaignBatchCount > 1
                    ? `Enregistrer et activer (${campaignBatchCount} lots)`
                    : 'Enregistrer et activer'}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft(null);
                setRelaunching(false);
              }}
            >
              Annuler
            </button>
          </div>
        </form>
        </ManagerDrawer>
      )}

      {loaded && (
        <div className="jc-promo-campaigns">
          <h3>
            Campagnes ({displayedRows.length}
            {statusFilter !== 'all' ? ` / ${rows.length}` : ''})
          </h3>
          {!displayedRows.length ? (
            <EmptyState
              title={
                statusFilter !== 'all'
                  ? 'Aucune campagne dans ce statut.'
                  : 'Aucune campagne enregistrée.'
              }
              description={
                statusFilter !== 'all'
                  ? 'Affichez toutes les campagnes ou choisissez un autre statut.'
                  : 'Créez une promotion pour saisir un montant promotionnel ou appliquer une remise sur les services de votre choix.'
              }
              action={
                statusFilter !== 'all' ? (
                  <button type="button" onClick={() => setStatusFilter('all')}>
                    Voir toutes les campagnes
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="manager-list">
              {displayedRows.map((p) => {
                const status = promotionStatus(p, now);
                const isExpired = canRelaunchPromotion(p, now);
                const canPurge = canDeletePromotionPermanently(p, now).allowed;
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
                        ? `−${p.discount.value} %`
                        : `−${formatFCFA(p.discount.value)}`}{' '}
                      · {p.targets.length} formule(s)
                    </span>
                    <span className="jc-mono-num">
                      {dateLabel(p.startsAt)} → {dateLabel(p.endsAt)}
                    </span>
                    <div className="manager-line">
                      {isExpired && (
                        <button
                          type="button"
                          className="jc-v2-primary"
                          disabled={busy}
                          aria-label={`Relancer ${p.name}`}
                          onClick={() => openRelaunch(p)}
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                          <span>Relancer</span>
                        </button>
                      )}
                      <button type="button" disabled={busy} onClick={() => edit(p)}>
                        <Pencil size={14} aria-hidden="true" />
                        <span>Modifier</span>
                      </button>
                      {!isExpired && !p.enabled && (
                        <button
                          type="button"
                          className="jc-v2-primary"
                          disabled={busy}
                          onClick={() => {
                            const expired = Date.parse(p.endsAt) <= now;
                            if (expired) {
                              openRelaunch(p);
                              return;
                            }
                            const check = checkCampaignPrices({ ...p, enabled: true }, formulas);
                            if (!check.valid) {
                              setMessageTone('error');
                              setMessage(
                                `Impossible d’activer « ${p.name} » : certaines formules ciblées sont indisponibles ou la réduction est invalide.`
                              );
                              return;
                            }
                            const startsInFuture = Date.parse(p.startsAt) > now;
                            setConfirmRequest({
                              title: 'Activer cette promotion ?',
                              message: startsInFuture
                                ? `La campagne « ${p.name} » sera programmée à partir du ${dateLabel(p.startsAt)} et synchronisée avec JC Store.`
                                : `La campagne « ${p.name} » sera activée immédiatement et les tarifs promotionnels s’appliqueront sur JC Store.`,
                              confirmLabel: 'Activer la promotion',
                              tone: 'primary',
                              onConfirm: () => saveSingle({ ...p, enabled: true }),
                            });
                          }}
                        >
                          <Power size={14} aria-hidden="true" />
                          <span>Activer</span>
                        </button>
                      )}
                      {!isExpired && p.enabled && (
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
                              onConfirm: () => saveSingle({ ...p, enabled: false }),
                            })
                          }
                        >
                          <PowerOff size={14} aria-hidden="true" />
                          <span>Désactiver</span>
                        </button>
                      )}
                      {canPurge && (
                        <button
                          type="button"
                          className="jc-v2-danger-solid"
                          disabled={busy}
                          aria-label={`Supprimer définitivement ${p.name}`}
                          onClick={() => requestDeletePromotion(p)}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          <span>Supprimer définitivement</span>
                        </button>
                      )}
                      <details>
                        <summary>Options avancées</summary>
                        <div className="manager-line">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void showHistory(p.id)}
                          >
                            <History size={14} aria-hidden="true" />
                            <span>Historique</span>
                          </button>
                        </div>
                      </details>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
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
                    ? `−${p.discount.value} %`
                    : `−${formatFCFA(p.discount.value)}`}{' '}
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
