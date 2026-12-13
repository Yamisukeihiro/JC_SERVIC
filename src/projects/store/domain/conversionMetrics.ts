export type MetricAvailability = 'ready' | 'not_configured' | 'unavailable';

export interface ConversionMetricResult {
  status: MetricAvailability;
  ratePercent: number | null;
  displayValue: string;
  caveat: string;
}

function unavailableResult(
  status: Exclude<MetricAvailability, 'ready'>,
  caveat: string
): ConversionMetricResult {
  return {
    status,
    ratePercent: null,
    displayValue: status === 'not_configured' ? 'Collecte non configurée' : 'Données indisponibles',
    caveat,
  };
}

function validNonNegativeInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}

/**
 * 1. Taux de contact : visiteurs ayant effectué une action de contact / visiteurs mesurés
 * sur le même périmètre et la même période (source unique Umami).
 */
export function computeContactRate(input: {
  umamiConfigured: boolean;
  measuredVisitors: number | null;
  contactVisitors: number | null;
}): ConversionMetricResult {
  if (!input.umamiConfigured) {
    return unavailableResult(
      'not_configured',
      'Configurez Umami pour mesurer les visiteurs et les clics de contact.'
    );
  }
  if (
    !validNonNegativeInt(input.measuredVisitors) ||
    !validNonNegativeInt(input.contactVisitors) ||
    input.measuredVisitors === 0 ||
    input.contactVisitors > input.measuredVisitors
  ) {
    return unavailableResult(
      'unavailable',
      'Nombre de visiteurs mesurés insuffisant ou périmètre incohérent.'
    );
  }
  const rate = Math.round((input.contactVisitors / input.measuredVisitors) * 1000) / 10;
  return {
    status: 'ready',
    ratePercent: rate,
    displayValue: `${rate.toFixed(1)} %`,
    caveat: 'Un clic WhatsApp ou un contact ne constitue pas une vente.',
  };
}

/**
 * 2. Taux de transformation des demandes : demandes avec paiement vérifié / demandes
 * de la même cohorte (source unique Supabase).
 */
export function computeRequestTransformationRate(input: {
  cohortRequests: number | null;
  verifiedPaidRequests: number | null;
}): ConversionMetricResult {
  if (
    !validNonNegativeInt(input.cohortRequests) ||
    !validNonNegativeInt(input.verifiedPaidRequests) ||
    input.cohortRequests === 0 ||
    input.verifiedPaidRequests > input.cohortRequests
  ) {
    return unavailableResult(
      'unavailable',
      'Aucune cohorte exploitable ou volume incohérent.'
    );
  }
  const rate = Math.round((input.verifiedPaidRequests / input.cohortRequests) * 1000) / 10;
  return {
    status: 'ready',
    ratePercent: rate,
    displayValue: `${rate.toFixed(1)} %`,
    caveat: 'Inclut uniquement les paiements réellement vérifiés dans Supabase.',
  };
}

/**
 * 3. Taux de conversion commerciale : acheteurs attribuables ayant un paiement vérifié /
 * visiteurs mesurés sur la même période. Refusé si l’attribution entre Umami et Supabase
 * n’est pas techniquement fiable.
 */
export function computeCommercialConversionRate(input: {
  umamiConfigured: boolean;
  reliableAttribution: boolean;
  measuredVisitors: number | null;
  attributableVerifiedBuyers: number | null;
}): ConversionMetricResult {
  if (!input.umamiConfigured) {
    return unavailableResult(
      'not_configured',
      'Collecte analytique non configurée.'
    );
  }
  if (!input.reliableAttribution) {
    return unavailableResult(
      'unavailable',
      'Attribution anonyme Umami ↔ Supabase non reliée : le taux global ne doit pas être présenté comme exact.'
    );
  }
  if (
    !validNonNegativeInt(input.measuredVisitors) ||
    !validNonNegativeInt(input.attributableVerifiedBuyers) ||
    input.measuredVisitors === 0 ||
    input.attributableVerifiedBuyers > input.measuredVisitors
  ) {
    return unavailableResult(
      'unavailable',
      'Périmètre visiteurs / acheteurs insuffisant ou incohérent.'
    );
  }
  const rate = Math.round((input.attributableVerifiedBuyers / input.measuredVisitors) * 1000) / 10;
  return {
    status: 'ready',
    ratePercent: rate,
    displayValue: `${rate.toFixed(1)} %`,
    caveat: 'Basé uniquement sur des paiements vérifiés attribuables sur la même période.',
  };
}

/**
 * 4. Taux d'activation : abonnements réellement activés / abonnements payés de la cohorte
 * (source unique Supabase).
 */
export function computeActivationRate(input: {
  paidSubscriptions: number | null;
  activatedSubscriptions: number | null;
}): ConversionMetricResult {
  if (
    !validNonNegativeInt(input.paidSubscriptions) ||
    !validNonNegativeInt(input.activatedSubscriptions) ||
    input.paidSubscriptions === 0 ||
    input.activatedSubscriptions > input.paidSubscriptions
  ) {
    return unavailableResult(
      'unavailable',
      'Aucun abonnement payé dans la cohorte sélectionnée.'
    );
  }
  const rate = Math.round((input.activatedSubscriptions / input.paidSubscriptions) * 1000) / 10;
  return {
    status: 'ready',
    ratePercent: rate,
    displayValue: `${rate.toFixed(1)} %`,
    caveat: 'Un abonnement payé mais non activé n’est jamais compté comme actif.',
  };
}

type StoreCohort = {
  from_day: string;
  to_day: string;
  requests: number;
  proofs: number;
  paid: number;
  subscriptions: number;
  activated: number;
};

export function parseStoreCohort(input: unknown, days: 1 | 7): StoreCohort | null {
  if (!input || typeof input !== 'object') return null;
  const row = input as StoreCohort;
  const validDay = (s: string) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  if (!validDay(row.from_day) || !validDay(row.to_day) ||
      Date.parse(row.to_day) - Date.parse(row.from_day) !== (days - 1) * 86400000 ||
      ![row.requests, row.proofs, row.paid, row.subscriptions, row.activated].every(validNonNegativeInt) ||
      row.paid > row.proofs || row.proofs > row.requests || row.activated > row.subscriptions ||
      (row.paid === 0 && row.subscriptions > 0)) return null;
  return row;
}
