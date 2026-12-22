import { GOOGLE_ONE_ID } from '../../../domain/catalogue.ts';
import type { HistoricalState } from './historicalCatalogue.ts';

export const DEFAULT_DISCOUNT_3M = 5;
export const DEFAULT_DISCOUNT_6M = 10;
export const MIN_DISCOUNT_PERCENT = 0;
export const MAX_DISCOUNT_PERCENT = 90;
export const MAX_TARIFF_FCFA = 2147483647;

export const LABEL_1M = '1 mois';
export const LABEL_3M = '3 mois (-5%)';
export const LABEL_6M = '6 mois (-10%)';

export interface OfferDiscountInput {
  discount3m: number;
  discount6m: number;
}

export interface FormulaPreviewRow {
  label: string;
  displayLabel: string;
  months: number | null;
  discountPercent: number | null;
  previousPrice: number;
  nextPrice: number | null;
  delta: number | null;
  changed: boolean;
  savingsVsMonthly: number | null;
}

export interface GlobalDiscountRow {
  offer: HistoricalState;
  basePrice: number;
  currentDiscount3m: number;
  currentDiscount6m: number;
  targetDiscount3m: number | null;
  targetDiscount6m: number | null;
  previousPrice3m: number;
  nextPrice3m: number | null;
  delta3m: number | null;
  previousPrice6m: number;
  nextPrice6m: number | null;
  delta6m: number | null;
  changed3m: boolean;
  changed6m: boolean;
  changed: boolean;
  valid: boolean;
}

export function parseDiscountPercent(raw: string | number): number | null {
  if (typeof raw === 'number') {
    if (
      !Number.isSafeInteger(raw) ||
      raw < MIN_DISCOUNT_PERCENT ||
      raw > MAX_DISCOUNT_PERCENT
    ) {
      return null;
    }
    return raw;
  }
  const trimmed = raw.trim();
  if (!/^(?:0|[1-9][0-9]?)$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < MIN_DISCOUNT_PERCENT ||
    parsed > MAX_DISCOUNT_PERCENT
  ) {
    return null;
  }
  return parsed;
}

export function computeDiscountedDurationPrice(
  basePrice: number,
  months: 1 | 3 | 6 | 12 | 24,
  discountPercent: number
): number | null {
  if (
    !Number.isSafeInteger(basePrice) ||
    basePrice < 1 ||
    basePrice > MAX_TARIFF_FCFA
  ) {
    return null;
  }
  if (parseDiscountPercent(discountPercent) === null) return null;
  const multiplier = months === 24 ? 2 : months === 12 ? 1 : months;
  const price = Math.round((basePrice * multiplier * (100 - discountPercent)) / 100);
  if (!Number.isSafeInteger(price) || price < 1 || price > MAX_TARIFF_FCFA) {
    return null;
  }
  return price;
}

export function inferDiscountPercent(
  basePrice: number,
  formulaPrice: number,
  months: 3 | 6
): number {
  if (
    !Number.isSafeInteger(basePrice) ||
    basePrice <= 0 ||
    !Number.isSafeInteger(formulaPrice) ||
    formulaPrice <= 0
  ) {
    return months === 3 ? DEFAULT_DISCOUNT_3M : DEFAULT_DISCOUNT_6M;
  }
  const raw = Math.round((1 - formulaPrice / (basePrice * months)) * 100);
  if (raw < MIN_DISCOUNT_PERCENT) return MIN_DISCOUNT_PERCENT;
  if (raw > MAX_DISCOUNT_PERCENT) return MAX_DISCOUNT_PERCENT;
  return raw;
}

export function isMonthlyMultiFormulaOffer(
  offer: Pick<HistoricalState, 'id' | 'baseDuration' | 'formulas'>
): boolean {
  if (offer.id === GOOGLE_ONE_ID || offer.baseDuration !== LABEL_1M) return false;
  return (
    offer.formulas.some((f) => f.label === LABEL_3M) &&
    offer.formulas.some((f) => f.label === LABEL_6M)
  );
}

export function formatFormulaDisplayLabel(
  label: string,
  discountPercent: number | null
): string {
  if (label === LABEL_3M) {
    if (discountPercent === null) return '3 mois';
    return discountPercent > 0 ? `3 mois (−${discountPercent}%)` : '3 mois (sans remise)';
  }
  if (label === LABEL_6M) {
    if (discountPercent === null) return '6 mois';
    return discountPercent > 0 ? `6 mois (−${discountPercent}%)` : '6 mois (sans remise)';
  }
  return label;
}

export function detectOfferDiscounts(offer: HistoricalState): OfferDiscountInput {
  const f3 = offer.formulas.find((f) => f.label === LABEL_3M);
  const f6 = offer.formulas.find((f) => f.label === LABEL_6M);
  return {
    discount3m: f3
      ? inferDiscountPercent(offer.basePrice, f3.price, 3)
      : DEFAULT_DISCOUNT_3M,
    discount6m: f6
      ? inferDiscountPercent(offer.basePrice, f6.price, 6)
      : DEFAULT_DISCOUNT_6M,
  };
}

export function buildOfferTariffPreview(
  offer: HistoricalState,
  basePrice: number | null,
  discount3m: number | null,
  discount6m: number | null
): FormulaPreviewRow[] {
  return offer.formulas.map((f) => {
    let nextPrice: number | null = null;
    let discountPercent: number | null = null;
    let savingsVsMonthly: number | null = null;

    if (f.label === LABEL_3M) {
      discountPercent = discount3m;
      if (basePrice !== null && discount3m !== null) {
        nextPrice = computeDiscountedDurationPrice(basePrice, 3, discount3m);
        if (nextPrice !== null) {
          savingsVsMonthly = Math.max(0, basePrice * 3 - nextPrice);
        }
      }
    } else if (f.label === LABEL_6M) {
      discountPercent = discount6m;
      if (basePrice !== null && discount6m !== null) {
        nextPrice = computeDiscountedDurationPrice(basePrice, 6, discount6m);
        if (nextPrice !== null) {
          savingsVsMonthly = Math.max(0, basePrice * 6 - nextPrice);
        }
      }
    } else if (f.label === '2 ans (Remise)') {
      discountPercent = 10;
      if (basePrice !== null) {
        nextPrice = computeDiscountedDurationPrice(basePrice, 24, 10);
      }
    } else {
      discountPercent = 0;
      if (basePrice !== null && Number.isSafeInteger(basePrice) && basePrice > 0) {
        nextPrice = basePrice;
      }
    }

    const delta = nextPrice !== null ? nextPrice - f.price : null;
    return {
      label: f.label,
      displayLabel: formatFormulaDisplayLabel(f.label, discountPercent),
      months: f.months,
      discountPercent,
      previousPrice: f.price,
      nextPrice,
      delta,
      changed: nextPrice !== null && nextPrice !== f.price,
      savingsVsMonthly,
    };
  });
}

export function buildGlobalDiscountRows(
  offers: readonly HistoricalState[],
  draftInputs: Record<string, { discount3m: string; discount6m: string }>
): GlobalDiscountRow[] {
  return offers.filter(isMonthlyMultiFormulaOffer).map((offer) => {
    const current = detectOfferDiscounts(offer);
    const input = draftInputs[offer.id];
    const targetDiscount3m = parseDiscountPercent(
      input ? input.discount3m : current.discount3m
    );
    const targetDiscount6m = parseDiscountPercent(
      input ? input.discount6m : current.discount6m
    );

    const previousPrice3m =
      offer.formulas.find((f) => f.label === LABEL_3M)?.price ?? 0;
    const previousPrice6m =
      offer.formulas.find((f) => f.label === LABEL_6M)?.price ?? 0;

    const nextPrice3m =
      targetDiscount3m !== null
        ? computeDiscountedDurationPrice(offer.basePrice, 3, targetDiscount3m)
        : null;
    const nextPrice6m =
      targetDiscount6m !== null
        ? computeDiscountedDurationPrice(offer.basePrice, 6, targetDiscount6m)
        : null;

    const delta3m = nextPrice3m !== null ? nextPrice3m - previousPrice3m : null;
    const delta6m = nextPrice6m !== null ? nextPrice6m - previousPrice6m : null;
    const changed3m = nextPrice3m !== null && nextPrice3m !== previousPrice3m;
    const changed6m = nextPrice6m !== null && nextPrice6m !== previousPrice6m;

    return {
      offer,
      basePrice: offer.basePrice,
      currentDiscount3m: current.discount3m,
      currentDiscount6m: current.discount6m,
      targetDiscount3m,
      targetDiscount6m,
      previousPrice3m,
      nextPrice3m,
      delta3m,
      previousPrice6m,
      nextPrice6m,
      delta6m,
      changed3m,
      changed6m,
      changed: changed3m || changed6m,
      valid: nextPrice3m !== null && nextPrice6m !== null,
    };
  });
}

export function formatSignedFCFA(delta: number | null): string {
  if (delta === null) return '—';
  if (delta === 0) return '0 FCFA';
  const abs = Math.abs(delta).toLocaleString('fr-FR');
  return `${delta > 0 ? '+' : '−'}${abs} FCFA`;
}
