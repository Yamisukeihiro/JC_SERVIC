export type ServiceCostBillingMode =
  | 'per_account'
  | 'per_subscriber'
  | 'per_subscriber_annual';

export interface ServiceSupplierCostEntry {
  serviceFamily: string;
  monthlyCostXof: number;
  billingMode?: ServiceCostBillingMode;
}

export type ServiceSupplierCostMap = Record<string, ServiceSupplierCostEntry>;

export const SERVICE_SUPPLIER_COSTS_STORAGE_KEY = 'jc_service_supplier_costs_v1';
export const SERVICE_SUPPLIER_COSTS_EVENT = 'jc:service-supplier-costs-changed';

export function normalizeBillingMode(value: unknown): ServiceCostBillingMode {
  if (value === 'per_subscriber') return 'per_subscriber';
  if (value === 'per_subscriber_annual') return 'per_subscriber_annual';
  return 'per_account';
}

export function isPerSubscriberBillingMode(mode: ServiceCostBillingMode | undefined): boolean {
  return mode === 'per_subscriber' || mode === 'per_subscriber_annual';
}

export function extractServiceCostFamily(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return '';
  return (cleaned.split(/\s+[—–-]\s+/)[0] || cleaned).trim();
}

export function normalizeServiceCostKey(label: string): string {
  return extractServiceCostFamily(label)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Returns true when a label only describes a plan duration or generic format
 * (e.g. "1 an", "1 an (365 jours)", "1 mois", "3 mois (-5%)", "Formule Complète", "1 article")
 * rather than an actual service/product name.
 */
export function isPureDurationLabel(label: string | null | undefined): boolean {
  if (!label) return true;
  const norm = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!norm) return true;
  return /^(?:(?:\d+|un|une|deux|trois|six|douze)\s*(?:an|ans|annee|annees|mois|jour|jours|semaine|semaines|article|articles)|annuel|annuelle|mensuel|mensuelle|trimestriel|semestriel|formule\s+complete|pack|forfait|standard)$/.test(
    norm
  );
}

export function isAnnualOfferHint(label: string, durationHint?: string | null): boolean {
  const combined = `${label} ${durationHint ?? ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return /\b(annuel|annuelle|1\s*an|12\s*mois|365\s*jours)\b/.test(combined);
}

export interface SubscriptionLabelLike {
  product_id?: string | null;
  historical_label?: string | null;
  displayed_formula_label?: string | null;
  formula_label?: string | null;
}

/**
 * Resolves the real service/offer name for a subscription row.
 * In Supabase, `displayed_formula_label` / `formula_label` store the plan duration
 * (e.g. "1 an (365 jours)", "1 mois"), while `product_id` (linked to `jc_products.name`)
 * and `historical_label` carry the true offer name (e.g. "Snapchat+ Exclusif (annuel)").
 */
export function resolveSubscriptionOfferName(
  sub: SubscriptionLabelLike,
  productNameById?: ReadonlyMap<string, string> | null
): string {
  if (sub.product_id && productNameById) {
    const productName = productNameById.get(sub.product_id)?.trim();
    if (productName && !isPureDurationLabel(productName)) {
      return extractServiceCostFamily(productName);
    }
  }

  const hist = (sub.historical_label ?? '').trim();
  if (hist) {
    const histFamily = extractServiceCostFamily(hist);
    if (histFamily && !isPureDurationLabel(histFamily)) {
      return histFamily;
    }
  }

  for (const candidate of [sub.displayed_formula_label, sub.formula_label]) {
    const raw = (candidate ?? '').trim();
    if (!raw) continue;
    const family = extractServiceCostFamily(raw);
    if (family && !isPureDurationLabel(family)) {
      return family;
    }
  }

  return (
    extractServiceCostFamily(hist) ||
    extractServiceCostFamily(sub.displayed_formula_label ?? '') ||
    extractServiceCostFamily(sub.formula_label ?? '') ||
    'Service personnalisé'
  );
}

/**
 * Produces a readable "Service — Durée" formula label without duplicating the service name.
 */
export function formatSubscriptionDisplayFormula(
  sub: SubscriptionLabelLike,
  productNameById?: ReadonlyMap<string, string> | null
): string {
  const service = resolveSubscriptionOfferName(sub, productNameById);
  const plan = (sub.displayed_formula_label || sub.formula_label || '').trim();
  if (!plan) return service;
  const normService = normalizeServiceCostKey(service);
  const normPlan = normalizeServiceCostKey(plan);
  if (!normPlan || normPlan === normService) return service;
  if (normPlan.startsWith(normService)) return plan;
  return `${service} — ${plan}`;
}

function getSafeStorage(storage?: Pick<Storage, 'getItem' | 'setItem'> | null) {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage contexts
  }
  return null;
}

export function readServiceSupplierCosts(
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): ServiceSupplierCostMap {
  const store = getSafeStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(SERVICE_SUPPLIER_COSTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: ServiceSupplierCostMap = {};
    for (const value of Object.values(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const item = value as {
        serviceFamily?: unknown;
        monthlyCostXof?: unknown;
        billingMode?: unknown;
      };
      if (typeof item.serviceFamily !== 'string') continue;
      const cost = Number(item.monthlyCostXof);
      const key = normalizeServiceCostKey(item.serviceFamily);
      if (!key || !Number.isFinite(cost) || cost < 0) continue;
      result[key] = {
        serviceFamily: extractServiceCostFamily(item.serviceFamily),
        monthlyCostXof: Math.round(cost),
        billingMode: normalizeBillingMode(item.billingMode),
      };
    }
    return result;
  } catch {
    return {};
  }
}

export function writeServiceSupplierCosts(
  entries: ServiceSupplierCostMap,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): boolean {
  const store = getSafeStorage(storage);
  if (!store) return false;
  try {
    store.setItem(SERVICE_SUPPLIER_COSTS_STORAGE_KEY, JSON.stringify(entries));
    if (storage === undefined && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SERVICE_SUPPLIER_COSTS_EVENT));
    }
    return true;
  } catch {
    return false;
  }
}

export function upsertServiceSupplierCost(
  current: ServiceSupplierCostMap,
  serviceFamily: string,
  monthlyCostXof: number,
  billingMode?: ServiceCostBillingMode
): ServiceSupplierCostMap {
  const key = normalizeServiceCostKey(serviceFamily);
  if (!key || !Number.isFinite(monthlyCostXof) || monthlyCostXof < 0) {
    return { ...current };
  }
  const existing = current[key];
  const resolvedMode = billingMode
    ? normalizeBillingMode(billingMode)
    : existing?.billingMode
      ? normalizeBillingMode(existing.billingMode)
      : 'per_account';
  return {
    ...current,
    [key]: {
      serviceFamily: extractServiceCostFamily(serviceFamily),
      monthlyCostXof: Math.round(monthlyCostXof),
      billingMode: resolvedMode,
    },
  };
}

export function removeServiceSupplierCost(
  current: ServiceSupplierCostMap,
  serviceFamily: string
): ServiceSupplierCostMap {
  const key = normalizeServiceCostKey(serviceFamily);
  if (!key || !(key in current)) return { ...current };
  const next = { ...current };
  delete next[key];
  return next;
}

const QUALIFIER_STOPWORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'pour', 'compte']);

function extractQualifierSignature(normKey: string): {
  period: 'annual' | 'monthly' | null;
  ownership: 'personal' | 'shared' | null;
} {
  const hasAnnual = /\b(annuel|annuelle|1\s*an|12\s*mois|365\s*jours)\b/.test(normKey);
  const hasMonthly = /\b(mensuel|mensuelle|1\s*mois)\b/.test(normKey);
  const hasPersonal = /\b(personnel|personnelle|individuel|individuelle|prive|privee)\b/.test(normKey);
  const hasShared = /\b(partage|partagee|famille|equipe)\b/.test(normKey);
  return {
    period: hasAnnual && !hasMonthly ? 'annual' : hasMonthly && !hasAnnual ? 'monthly' : null,
    ownership: hasPersonal && !hasShared ? 'personal' : hasShared && !hasPersonal ? 'shared' : null,
  };
}

function hasConflictingQualifiers(aKey: string, bKey: string): boolean {
  const qa = extractQualifierSignature(aKey);
  const qb = extractQualifierSignature(bKey);
  if (qa.period && qb.period && qa.period !== qb.period) return true;
  if (qa.ownership && qb.ownership && qa.ownership !== qb.ownership) return true;
  return false;
}

function meaningfulTokens(normKey: string): string[] {
  return normKey
    .split(/\s+/)
    .filter((tok) => tok.length > 0 && !QUALIFIER_STOPWORDS.has(tok));
}

export function resolveServiceSupplierCostEntry(
  costs: ServiceSupplierCostMap | null | undefined,
  serviceFamily: string
): { serviceFamily: string; monthlyCostXof: number; billingMode: ServiceCostBillingMode } | null {
  if (!costs) return null;
  const key = normalizeServiceCostKey(serviceFamily);
  if (!key) return null;
  const direct = costs[key];
  if (direct && Number.isFinite(direct.monthlyCostXof) && direct.monthlyCostXof >= 0) {
    return {
      serviceFamily: direct.serviceFamily,
      monthlyCostXof: Math.round(direct.monthlyCostXof),
      billingMode: normalizeBillingMode(direct.billingMode),
    };
  }

  // Safe token-subset fallback (e.g. saved "Snapchat annuel" -> "Snapchat+ Exclusif (annuel)",
  // or saved "Netflix" -> "Netflix Premium UHD 4K") without ever crossing annual/monthly or personal/shared tiers.
  const targetTokens = meaningfulTokens(key);
  if (targetTokens.length === 0) return null;
  const targetTokenSet = new Set(targetTokens);

  let bestMatch: {
    entry: ServiceSupplierCostEntry;
    score: number;
  } | null = null;

  for (const [savedKey, entry] of Object.entries(costs)) {
    if (!entry || !Number.isFinite(entry.monthlyCostXof) || entry.monthlyCostXof < 0) continue;
    if (hasConflictingQualifiers(key, savedKey)) continue;

    const savedTokens = meaningfulTokens(savedKey);
    if (savedTokens.length === 0) continue;

    const allSavedInTarget = savedTokens.every((t) => targetTokenSet.has(t));
    if (allSavedInTarget) {
      const score = savedTokens.length * 10 + savedKey.length;
      if (!bestMatch || score > bestMatch.score) {
        bestMatch = { entry, score };
      }
      continue;
    }

    // Reverse match when an email account uses a short brand family (e.g. "Netflix")
    // and the user saved the full catalogue name (e.g. "Netflix Premium UHD 4K")
    const savedTokenSet = new Set(savedTokens);
    const allTargetInSaved = targetTokens.every((t) => savedTokenSet.has(t));
    if (allTargetInSaved && targetTokens[0] === savedTokens[0]) {
      const savedQual = extractQualifierSignature(savedKey);
      const targetQual = extractQualifierSignature(key);
      if (
        (savedQual.period === null || savedQual.period === targetQual.period) &&
        (savedQual.ownership === null || savedQual.ownership === targetQual.ownership)
      ) {
        const score = targetTokens.length * 5;
        if (!bestMatch || score > bestMatch.score) {
          bestMatch = { entry, score };
        }
      }
    }
  }

  if (bestMatch) {
    return {
      serviceFamily: bestMatch.entry.serviceFamily,
      monthlyCostXof: Math.round(bestMatch.entry.monthlyCostXof),
      billingMode: normalizeBillingMode(bestMatch.entry.billingMode),
    };
  }

  return null;
}

export function resolveServiceSupplierCost(
  costs: ServiceSupplierCostMap | null | undefined,
  serviceFamily: string
): number | null {
  const entry = resolveServiceSupplierCostEntry(costs, serviceFamily);
  return entry ? entry.monthlyCostXof : null;
}

/**
 * Computes the normalized monthly supplier cost (FCFA/mois) for a per-subscriber entry.
 * For `per_subscriber_annual`, divides the annual purchase price by 12 months.
 */
export function computePerSubscriberMonthlyCostXof(
  unitCostXof: number,
  billingMode: ServiceCostBillingMode,
  subscriberCount: number
): number {
  const count = Math.max(0, Math.round(subscriberCount));
  if (count === 0 || !Number.isFinite(unitCostXof) || unitCostXof < 0) return 0;
  if (billingMode === 'per_subscriber_annual') {
    return Math.round((unitCostXof / 12) * count);
  }
  return Math.round(unitCostXof * count);
}

export function resolveEffectiveAccountMonthlyCost(
  accountCostXof: number | null | undefined,
  serviceFamily: string,
  serviceCosts?: ServiceSupplierCostMap | null
): { costXof: number | null; source: 'account' | 'service' | 'none' } {
  if (typeof accountCostXof === 'number' && Number.isFinite(accountCostXof) && accountCostXof >= 0) {
    return { costXof: Math.round(accountCostXof), source: 'account' };
  }
  const entry = resolveServiceSupplierCostEntry(serviceCosts, serviceFamily);
  if (entry && entry.billingMode === 'per_account') {
    return { costXof: entry.monthlyCostXof, source: 'service' };
  }
  return { costXof: null, source: 'none' };
}

export interface ServiceCostPreview {
  monthlyCostXof: number;
  estimatedProfitXof: number | null;
  estimatedMarginPercent: number | null;
  formulaText: string;
}

function formatSpacedInt(n: number): string {
  return Math.round(Math.abs(n))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function computeServiceCostPreview(params: {
  unitCostXof: number;
  billingMode: ServiceCostBillingMode;
  activeCount: number;
  totalAccounts: number;
  monthlyRevenueXof: number;
}): ServiceCostPreview {
  const unit = Number.isFinite(params.unitCostXof) && params.unitCostXof >= 0
    ? Math.round(params.unitCostXof)
    : 0;
  const active = Math.max(0, Math.round(params.activeCount));
  const accounts = Math.max(0, Math.round(params.totalAccounts));
  const revenue = Math.max(0, Math.round(params.monthlyRevenueXof));

  if (params.billingMode === 'per_subscriber_annual') {
    const monthlyUnit = Math.round(unit / 12);
    if (active === 0) {
      return {
        monthlyCostXof: 0,
        estimatedProfitXof: null,
        estimatedMarginPercent: null,
        formulaText: `${formatSpacedInt(unit)} F/an (soit ${formatSpacedInt(monthlyUnit)} F/mois par abonné dès le 1er actif)`,
      };
    }
    const monthlyCostXof = Math.round((unit / 12) * active);
    const estimatedProfitXof = revenue - monthlyCostXof;
    const estimatedMarginPercent =
      revenue > 0 ? Math.round((estimatedProfitXof / revenue) * 100) : null;
    return {
      monthlyCostXof,
      estimatedProfitXof,
      estimatedMarginPercent,
      formulaText: `${formatSpacedInt(unit)} F/an ÷ 12 × ${active} abonné${active > 1 ? 's' : ''} actif${active > 1 ? 's' : ''} = ${formatSpacedInt(monthlyCostXof)} F/mois`,
    };
  }

  if (params.billingMode === 'per_subscriber') {
    if (active === 0) {
      return {
        monthlyCostXof: 0,
        estimatedProfitXof: null,
        estimatedMarginPercent: null,
        formulaText: `${formatSpacedInt(unit)} F par abonné actif (s’appliquera dès le 1er abonné actif)`,
      };
    }
    const monthlyCostXof = unit * active;
    const estimatedProfitXof = revenue - monthlyCostXof;
    const estimatedMarginPercent =
      revenue > 0 ? Math.round((estimatedProfitXof / revenue) * 100) : null;
    return {
      monthlyCostXof,
      estimatedProfitXof,
      estimatedMarginPercent,
      formulaText: `${formatSpacedInt(unit)} F × ${active} abonné${active > 1 ? 's' : ''} actif${active > 1 ? 's' : ''} = ${formatSpacedInt(monthlyCostXof)} F/mois`,
    };
  }

  // per_account mode
  if (accounts > 0) {
    const monthlyCostXof = unit * accounts;
    const estimatedProfitXof = revenue - monthlyCostXof;
    const estimatedMarginPercent =
      revenue > 0 ? Math.round((estimatedProfitXof / revenue) * 100) : null;
    return {
      monthlyCostXof,
      estimatedProfitXof,
      estimatedMarginPercent,
      formulaText: `${formatSpacedInt(unit)} F × ${accounts} compte${accounts > 1 ? 's' : ''} mail = ${formatSpacedInt(monthlyCostXof)} F/mois`,
    };
  }

  if (active === 0) {
    return {
      monthlyCostXof: unit,
      estimatedProfitXof: null,
      estimatedMarginPercent: null,
      formulaText: `Forfait fixe : ${formatSpacedInt(unit)} F/mois (appliqué dès le 1er abonné actif)`,
    };
  }

  const monthlyCostXof = unit;
  const estimatedProfitXof = revenue - monthlyCostXof;
  const estimatedMarginPercent =
    revenue > 0 ? Math.round((estimatedProfitXof / revenue) * 100) : null;
  return {
    monthlyCostXof,
    estimatedProfitXof,
    estimatedMarginPercent,
    formulaText: `Forfait mensuel fixe = ${formatSpacedInt(monthlyCostXof)} F/mois`,
  };
}
