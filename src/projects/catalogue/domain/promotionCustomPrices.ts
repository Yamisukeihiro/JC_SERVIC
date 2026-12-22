import {
  discountedPrice,
  validatePromotion,
  type PromotionTarget,
} from './promotions.ts';
import { promotionTargetKey, type SavedPromotion } from './promotionManager.ts';

export type PromotionPricingMode = 'target_price' | 'percent' | 'fixed';

export interface FormulaOption {
  productId: string;
  duration: string;
  regularPrice: number;
  name: string;
}

export interface CustomPriceEntry {
  formula: FormulaOption;
  key: string;
  rawInput: string;
  promoPrice: number | null;
  savings: number | null;
  discountPercent: number | null;
  error: string | null;
}

export interface PlannedCustomCampaign extends SavedPromotion {
  savings: number;
  items: {
    productId: string;
    name: string;
    duration: string;
    regularPrice: number;
    promoPrice: number;
  }[];
}

const MAX_CAMPAIGN_NAME = 120;

export function parsePromoAmountInput(raw: string): number | null {
  const cleaned = String(raw ?? '').replace(/[\s\u00A0\u202F]/g, '');
  if (!/^\d+$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isSafeInteger(value) || value < 1 || value > 999999998) return null;
  return value;
}

export function evaluateCustomPriceEntry(
  formula: FormulaOption,
  rawInput: string
): CustomPriceEntry {
  const key = promotionTargetKey(formula);
  const trimmed = String(rawInput ?? '').trim();
  if (!trimmed) {
    return {
      formula,
      key,
      rawInput,
      promoPrice: null,
      savings: null,
      discountPercent: null,
      error: 'Saisissez le montant promo en FCFA.',
    };
  }

  const parsed = parsePromoAmountInput(trimmed);
  if (parsed === null) {
    return {
      formula,
      key,
      rawInput,
      promoPrice: null,
      savings: null,
      discountPercent: null,
      error: 'Montant entier positif requis.',
    };
  }

  if (parsed >= formula.regularPrice) {
    return {
      formula,
      key,
      rawInput,
      promoPrice: parsed,
      savings: null,
      discountPercent: null,
      error: `Doit être inférieur à ${formula.regularPrice.toLocaleString('fr-FR')} FCFA.`,
    };
  }

  const savings = formula.regularPrice - parsed;
  const discountPercent = Math.max(1, Math.round((savings / formula.regularPrice) * 100));

  return {
    formula,
    key,
    rawInput,
    promoPrice: parsed,
    savings,
    discountPercent,
    error: null,
  };
}

export function applyBulkTargetPrice(
  formulas: readonly FormulaOption[],
  rawTargetPrice: string
): { applied: number; skipped: number; nextValues: Record<string, string> } {
  const target = parsePromoAmountInput(rawTargetPrice);
  const nextValues: Record<string, string> = {};
  if (target === null) {
    return { applied: 0, skipped: formulas.length, nextValues };
  }
  let applied = 0;
  let skipped = 0;
  for (const formula of formulas) {
    const key = promotionTargetKey(formula);
    if (target < formula.regularPrice) {
      nextValues[key] = String(target);
      applied += 1;
    } else {
      skipped += 1;
    }
  }
  return { applied, skipped, nextValues };
}

export function applyBulkPercentToCustomPrices(
  formulas: readonly FormulaOption[],
  percent: number
): Record<string, string> {
  const nextValues: Record<string, string> = {};
  if (!Number.isSafeInteger(percent) || percent < 1 || percent > 99) return nextValues;
  for (const formula of formulas) {
    const price = discountedPrice(formula.regularPrice, { kind: 'percent', value: percent });
    if (price !== null) {
      nextValues[promotionTargetKey(formula)] = String(price);
    }
  }
  return nextValues;
}

function formatGroupCampaignName(
  baseName: string,
  items: readonly { productId: string; name: string; duration: string }[],
  savings: number,
  totalGroups: number,
  allEntries: readonly CustomPriceEntry[]
): string {
  const cleanBase = baseName.trim();
  if (totalGroups <= 1) return cleanBase.slice(0, MAX_CAMPAIGN_NAME).trim();

  let suffix: string;
  if (items.length === 1) {
    const item = items[0];
    const sameProductMultipleTimes =
      allEntries.filter((e) => e.formula.productId === item.productId).length > 1;
    suffix = sameProductMultipleTimes ? `${item.name} (${item.duration})` : item.name;
  } else {
    suffix = `−${savings.toLocaleString('fr-FR')} F`;
  }

  const combined = `${cleanBase} · ${suffix}`;
  if (combined.length <= MAX_CAMPAIGN_NAME) return combined;
  const maxSuffix = Math.max(8, MAX_CAMPAIGN_NAME - cleanBase.length - 4);
  return `${cleanBase} · ${suffix.slice(0, maxSuffix).trim()}`.slice(0, MAX_CAMPAIGN_NAME).trim();
}

export function buildCustomPriceCampaigns(params: {
  baseId: string;
  baseVersion: number;
  baseName: string;
  enabled: boolean;
  startsAt: string;
  endsAt: string;
  entries: readonly CustomPriceEntry[];
  makeId?: () => string;
}): {
  valid: boolean;
  errors: string[];
  campaigns: PlannedCustomCampaign[];
} {
  const errors: string[] = [];
  const cleanName = params.baseName.trim();
  if (!cleanName || cleanName.length > MAX_CAMPAIGN_NAME) {
    errors.push('Indiquez un nom de campagne valide.');
  }
  if (!params.entries.length) {
    errors.push('Sélectionnez au moins un service.');
  }
  const invalidEntries = params.entries.filter((e) => e.error !== null || e.savings === null);
  if (invalidEntries.length > 0) {
    errors.push(
      invalidEntries.length === 1
        ? `Corrigez le montant de ${invalidEntries[0].formula.name} (${invalidEntries[0].formula.duration}).`
        : `Corrigez les montants de ${invalidEntries.length} formules sélectionnées.`
    );
  }
  if (errors.length > 0) {
    return { valid: false, errors, campaigns: [] };
  }

  const groups = new Map<number, CustomPriceEntry[]>();
  for (const entry of params.entries) {
    const savings = entry.savings!;
    const bucket = groups.get(savings);
    if (bucket) bucket.push(entry);
    else groups.set(savings, [entry]);
  }

  const makeId =
    params.makeId ??
    (() =>
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : '00000000-0000-4000-8000-' + String(Date.now()).padStart(12, '0').slice(-12));

  const groupList = [...groups.entries()];
  const campaigns: PlannedCustomCampaign[] = [];

  groupList.forEach(([savings, groupEntries], index) => {
    const targets: PromotionTarget[] = groupEntries.map((e) => ({
      productId: e.formula.productId,
      duration: e.formula.duration,
    }));
    const items = groupEntries.map((e) => ({
      productId: e.formula.productId,
      name: e.formula.name,
      duration: e.formula.duration,
      regularPrice: e.formula.regularPrice,
      promoPrice: e.promoPrice!,
    }));
    const name = formatGroupCampaignName(
      cleanName,
      items,
      savings,
      groupList.length,
      params.entries
    );
    const campaign: PlannedCustomCampaign = {
      id: index === 0 ? params.baseId : makeId(),
      version: index === 0 ? params.baseVersion : 0,
      name,
      enabled: params.enabled,
      startsAt: params.startsAt,
      endsAt: params.endsAt,
      discount: { kind: 'fixed', value: savings },
      targets,
      savings,
      items,
    };

    const validationErrors = validatePromotion(campaign);
    if (validationErrors.length > 0) {
      errors.push('Vérifiez les dates et paramètres de la campagne.');
    }
    for (const item of items) {
      if (discountedPrice(item.regularPrice, campaign.discount) !== item.promoPrice) {
        errors.push(`Montant incohérent pour ${item.name} (${item.duration}).`);
      }
    }

    campaigns.push(campaign);
  });

  return {
    valid: errors.length === 0 && campaigns.length > 0,
    errors: [...new Set(errors)],
    campaigns: errors.length === 0 ? campaigns : [],
  };
}
