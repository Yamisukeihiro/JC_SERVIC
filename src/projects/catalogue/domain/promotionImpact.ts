import { discountedPrice, promotionStatus, type PromotionDiscount, type PromotionTarget } from './promotions.ts';

export interface ImpactCampaignInput {
  id: string;
  name: string;
  enabled: boolean;
  startsAt: string;
  endsAt: string;
  discount: PromotionDiscount;
  targets: readonly PromotionTarget[];
}

export interface ImpactSubscriptionRow {
  id: string;
  customer_id: string;
  status: string;
  historical_label: string;
  product_id?: string | null;
  displayed_formula_label?: string | null;
  formula_label?: string | null;
  starts_on?: string | null;
  catalogue_price?: number | null;
  latest_catalogue_price?: number | null;
}

export interface ImpactCatalogueProduct {
  id: string;
  name: string;
}

export interface ImpactCataloguePrice {
  product_id: string;
  duration: string;
  unit_price: number;
}

export interface CampaignImpactMetrics {
  campaignId: string;
  campaignName: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  targetedSubscriptions: number;
  totalPeriodSubscriptions: number;
  uniqueCustomers: number;
  regularCatalogueValue: number;
  estimatedPromoValue: number;
  estimatedDiscountGiven: number;
  dailyRate: number;
}

export interface PromotionsImpactOverview {
  activeCampaigns: number;
  totalCampaigns: number;
  totalTargetedSubscriptions: number;
  totalUniqueCustomers: number;
  totalEstimatedPromoValue: number;
  totalEstimatedDiscountGiven: number;
  bestCampaign: CampaignImpactMetrics | null;
  byCampaignId: Map<string, CampaignImpactMetrics>;
}

function normalizeLabel(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isoDateOnly(isoTimestamp: string): string {
  return isoTimestamp.slice(0, 10);
}

function computeCampaignDays(startDate: string, endDate: string): number {
  const s = new Date(startDate + 'T00:00:00Z').getTime();
  const e = new Date(endDate + 'T00:00:00Z').getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 1;
  return Math.max(1, Math.floor((e - s) / 86400000) + 1);
}

function matchTargetForSubscription(
  sub: ImpactSubscriptionRow,
  targets: readonly PromotionTarget[],
  productNameById: ReadonlyMap<string, string>
): PromotionTarget | null {
  const subFormulaNorm = normalizeLabel(
    sub.displayed_formula_label || sub.formula_label || sub.historical_label || ''
  );

  // 1. Exact product_id match (prefer matching duration if formula label contains it)
  if (sub.product_id) {
    const byProd = targets.filter((t) => t.productId === sub.product_id);
    if (byProd.length > 0) {
      const exactDur = byProd.find((t) => subFormulaNorm.includes(normalizeLabel(t.duration)));
      return exactDur ?? byProd[0];
    }
  }

  // 2. Fallback: match by normalized product name in historical_label
  if (!subFormulaNorm) return null;
  for (const target of targets) {
    const prodName = productNameById.get(target.productId);
    if (!prodName) continue;
    const prodNorm = normalizeLabel(prodName);
    if (prodNorm && subFormulaNorm.includes(prodNorm)) {
      const durNorm = normalizeLabel(target.duration);
      if (durNorm && subFormulaNorm.includes(durNorm)) return target;
    }
  }

  for (const target of targets) {
    const prodName = productNameById.get(target.productId);
    if (!prodName) continue;
    const prodNorm = normalizeLabel(prodName);
    if (prodNorm && subFormulaNorm.includes(prodNorm)) {
      return target;
    }
  }

  return null;
}

export function computeCampaignImpact(
  campaign: ImpactCampaignInput,
  subscriptions: readonly ImpactSubscriptionRow[],
  products: readonly ImpactCatalogueProduct[],
  prices: readonly ImpactCataloguePrice[]
): CampaignImpactMetrics {
  const startDate = isoDateOnly(campaign.startsAt);
  const endDate = isoDateOnly(campaign.endsAt);
  const durationDays = computeCampaignDays(startDate, endDate);

  const productNameById = new Map(products.map((p) => [p.id, p.name]));
  const regularPriceByKey = new Map(
    prices.map((q) => [`${q.product_id}::${q.duration}`, q.unit_price])
  );

  let targetedSubscriptions = 0;
  let totalPeriodSubscriptions = 0;
  let regularCatalogueValue = 0;
  let estimatedPromoValue = 0;
  const customers = new Set<string>();

  for (const sub of subscriptions) {
    if (sub.status === 'cancelled' || sub.status === 'draft') continue;
    const started = sub.starts_on?.slice(0, 10);
    if (!started || started < startDate || started > endDate) continue;

    totalPeriodSubscriptions += 1;

    const matchedTarget = matchTargetForSubscription(sub, campaign.targets, productNameById);
    if (!matchedTarget) continue;

    targetedSubscriptions += 1;
    customers.add(sub.customer_id);

    const targetRegular =
      regularPriceByKey.get(`${matchedTarget.productId}::${matchedTarget.duration}`) ??
      sub.catalogue_price ??
      sub.latest_catalogue_price ??
      0;

    if (targetRegular > 0) {
      regularCatalogueValue += targetRegular;
      const promoPrice = discountedPrice(targetRegular, campaign.discount);
      estimatedPromoValue += promoPrice !== null ? promoPrice : targetRegular;
    }
  }

  const estimatedDiscountGiven = Math.max(0, regularCatalogueValue - estimatedPromoValue);

  return {
    campaignId: campaign.id,
    campaignName: campaign.name,
    startDate,
    endDate,
    durationDays,
    targetedSubscriptions,
    totalPeriodSubscriptions,
    uniqueCustomers: customers.size,
    regularCatalogueValue,
    estimatedPromoValue,
    estimatedDiscountGiven,
    dailyRate: targetedSubscriptions / durationDays,
  };
}

export function computePromotionsImpactOverview(
  campaigns: readonly ImpactCampaignInput[],
  subscriptions: readonly ImpactSubscriptionRow[],
  products: readonly ImpactCatalogueProduct[],
  prices: readonly ImpactCataloguePrice[],
  nowMs = Date.now()
): PromotionsImpactOverview {
  const byCampaignId = new Map<string, CampaignImpactMetrics>();
  let totalTargetedSubscriptions = 0;
  let totalEstimatedPromoValue = 0;
  let totalEstimatedDiscountGiven = 0;
  let bestCampaign: CampaignImpactMetrics | null = null;
  const allCustomers = new Set<string>();

  const activeCampaigns = campaigns.filter((c) => promotionStatus(c, nowMs) === 'active').length;

  for (const campaign of campaigns) {
    const metrics = computeCampaignImpact(campaign, subscriptions, products, prices);
    byCampaignId.set(campaign.id, metrics);

    totalTargetedSubscriptions += metrics.targetedSubscriptions;
    totalEstimatedPromoValue += metrics.estimatedPromoValue;
    totalEstimatedDiscountGiven += metrics.estimatedDiscountGiven;

    if (
      metrics.targetedSubscriptions > 0 &&
      (!bestCampaign ||
        metrics.estimatedPromoValue > bestCampaign.estimatedPromoValue ||
        (metrics.estimatedPromoValue === bestCampaign.estimatedPromoValue &&
          metrics.targetedSubscriptions > bestCampaign.targetedSubscriptions))
    ) {
      bestCampaign = metrics;
    }
  }

  // Approximate deduplicated customer reach across campaigns
  const productNameById = new Map(products.map((p) => [p.id, p.name]));
  for (const sub of subscriptions) {
    if (sub.status === 'cancelled' || sub.status === 'draft') continue;
    const started = sub.starts_on?.slice(0, 10);
    if (!started) continue;
    for (const campaign of campaigns) {
      const s = isoDateOnly(campaign.startsAt);
      const e = isoDateOnly(campaign.endsAt);
      if (started >= s && started <= e && matchTargetForSubscription(sub, campaign.targets, productNameById)) {
        allCustomers.add(sub.customer_id);
        break;
      }
    }
  }

  return {
    activeCampaigns,
    totalCampaigns: campaigns.length,
    totalTargetedSubscriptions,
    totalUniqueCustomers: allCustomers.size,
    totalEstimatedPromoValue,
    totalEstimatedDiscountGiven,
    bestCampaign,
    byCampaignId,
  };
}
