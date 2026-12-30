import type { RenewalFields } from './subscriptionLifecycle.ts';

export interface CataloguePriceRef {
  productId: string;
  productName: string;
  duration: string;
  months: number | null;
  unitPrice: number;
}

export interface PricedPeriod extends RenewalFields {
  historical_label: string;
  product_id?: string | null;
  displayed_formula_label?: string | null;
  formula_label?: string | null;
  starts_on?: string | null;
  catalogue_price?: number | null;
  latest_catalogue_price?: number | null;
}

export function normalizeMatchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function separateRenewal(row: PricedPeriod): boolean {
  return Boolean(row.period_id && row.latest_period_id && row.period_id !== row.latest_period_id);
}

function currentFormula(row: PricedPeriod): string {
  return row.displayed_formula_label?.trim() ||
    (!separateRenewal(row) && row.formula_label?.trim()) || '';
}

// Supabase renvoie souvent la durée seule dans la formule, par exemple « 1 an (365 jours) ».
export function subscriptionServiceLabel(row: PricedPeriod): string {
  const formula = currentFormula(row);
  if (!formula || /^(?:\d+\s*(?:mois|ans?|annees?|jours?)|annuel(?:le)?s?|mensuel(?:le)?s?)\b/.test(normalizeMatchText(formula))) {
    return row.historical_label || formula;
  }
  return formula;
}

function labelMonths(label = ''): number | null {
  const text = normalizeMatchText(label);
  if (/\b(?:2\s*(?:ans?|annees?)|24\s*mois|73[01]\s*jours)\b/.test(text)) return 24;
  if (/\b(?:1\s*(?:an|annee)|12\s*mois|36[56]\s*jours)\b/.test(text)) return 12;
  if (/\b6\s*mois\b/.test(text)) return 6;
  if (/\b3\s*mois\b/.test(text)) return 3;
  if (/\b1\s*mois\b/.test(text)) return 1;
  if (/\b(?:annuel(?:le)?s?|annual|yearly)\b/.test(text)) return 12;
  return null;
}

export function inferSubscriptionDurationMonths(row: PricedPeriod): number | null {
  const labelled = labelMonths(currentFormula(row)) ?? labelMonths(row.historical_label ?? '');
  if (labelled !== null) return labelled;

  const end = row.ends_on ?? (separateRenewal(row) ? null : row.latest_ends_on);
  if (row.starts_on && end) {
    const days = (Date.parse(end + 'T00:00:00Z') - Date.parse(row.starts_on + 'T00:00:00Z')) / 86_400_000;
    if (days >= 650) return 24;
    if (days >= 300) return 12;
    if (days >= 150) return 6;
    if (days >= 75) return 3;
    if (days > 0) return 1;
  }
  return labelMonths(row.product_id ?? '');
}

function catalogueMonths(price: CataloguePriceRef): number | null {
  return price.months && price.months > 0
    ? price.months
    : labelMonths(price.duration) ?? labelMonths(price.productName);
}

function isAnnualDuration(months: number | null): boolean {
  return months !== null && months >= 12;
}

function recurringAmount(price: number, months: number | null): number {
  return isAnnualDuration(months) ? 0 : Math.round(price / (months ?? 1));
}

export function catalogueMonthlyRevenue(price: CataloguePriceRef): number {
  return recurringAmount(price.unitPrice, catalogueMonths(price));
}

function findCataloguePrice(
  row: PricedPeriod,
  target: number | null,
  prices: readonly CataloguePriceRef[]
): CataloguePriceRef | undefined {
  let candidates = row.product_id
    ? prices.filter((p) => p.productId === row.product_id && p.unitPrice > 0)
    : [];
  if (!candidates.length) {
    const label = subscriptionServiceLabel(row);
    const family = normalizeMatchText(label.split(/\s+[—–-]\s+/)[0]);
    const full = normalizeMatchText(label);
    if (!family) return undefined;
    candidates = prices.filter((p) => {
      const product = normalizeMatchText(p.productName);
      return p.unitPrice > 0 && product &&
        (product === family || full.includes(product) || product.includes(family));
    });
  }
  if (target !== null) {
    const exact = candidates.find((p) => catalogueMonths(p) === target);
    if (exact) return exact;
    // Ne jamais remplacer un prix annuel manquant par le tarif mensuel, ou inversement.
    if (isAnnualDuration(target)) return undefined;
    candidates = candidates.filter((p) => !isAnnualDuration(catalogueMonths(p)));
  }
  return candidates.sort(
    (a, b) => (catalogueMonths(a) ?? 999) - (catalogueMonths(b) ?? 999) || a.unitPrice - b.unitPrice
  )[0];
}

// Une vente annuelle figure une seule fois dans les ventes du mois de début.
// Son prix reste disponible pour le portefeuille, le calendrier et le renouvellement.
export function resolvePeriodPricing(row: PricedPeriod, prices: readonly CataloguePriceRef[] = []) {
  const direct = row.catalogue_price ?? (separateRenewal(row) ? null : row.latest_catalogue_price);
  const snapshot = typeof direct === 'number' && Number.isFinite(direct) && direct > 0
    ? Math.round(direct) : null;
  const inferred = inferSubscriptionDurationMonths(row);
  const match = prices.length && (snapshot === null || inferred === null)
    ? findCataloguePrice(row, inferred, prices) : undefined;
  const price = snapshot ?? (match ? Math.round(match.unitPrice) : null);
  const months = inferred ?? (match ? catalogueMonths(match) : null);
  const annual = isAnnualDuration(months);
  const monthlyRevenue = price === null ? null : recurringAmount(price, months);
  return { price, months, annual, monthlyRevenue };
}

export function subscriptionRowPrice(row: PricedPeriod, prices: readonly CataloguePriceRef[] = []) {
  return resolvePeriodPricing(row, prices).price;
}
