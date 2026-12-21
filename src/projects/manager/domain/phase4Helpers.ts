export type FinancePreset = 'month' | '30d' | 'quarter' | 'year';

export function financePeriodRange(
  preset: FinancePreset,
  todayIso: string
): { from: string; to: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayIso)) {
    throw new Error('Invalid reference date');
  }
  const base = new Date(todayIso + 'T00:00:00Z');
  if (Number.isNaN(base.getTime()) || base.toISOString().slice(0, 10) !== todayIso) {
    throw new Error('Invalid reference date');
  }

  if (preset === 'month') {
    return { from: todayIso.slice(0, 7) + '-01', to: todayIso };
  }

  if (preset === '30d') {
    const start = new Date(base.getTime());
    start.setUTCDate(start.getUTCDate() - 29);
    return { from: start.toISOString().slice(0, 10), to: todayIso };
  }

  if (preset === 'quarter') {
    const start = new Date(base.getTime());
    start.setUTCDate(start.getUTCDate() - 89);
    return { from: start.toISOString().slice(0, 10), to: todayIso };
  }

  // Rolling 365 days (strictly <= 366 days limit enforced by validPeriod)
  const start = new Date(base.getTime());
  start.setUTCDate(start.getUTCDate() - 364);
  return { from: start.toISOString().slice(0, 10), to: todayIso };
}

export function sanitizeInternationalPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const cleaned = phone.trim().replace(/[\s\-().]/g, '');
  if (!/^\+[1-9][0-9]{7,14}$/.test(cleaned)) return null;
  return cleaned;
}

export function clientWhatsAppLink(phone: string | null | undefined): string | null {
  const valid = sanitizeInternationalPhone(phone);
  if (!valid) return null;
  return 'https://wa.me/' + valid.slice(1);
}

export function subscriptionWhatsAppLink(
  phone: string | null | undefined,
  customerName: string,
  serviceLabel: string,
  endsOn: string | null | undefined,
  today?: string
): string | null {
  const valid = sanitizeInternationalPhone(phone);
  if (!valid) return null;
  const name = customerName.trim().slice(0, 80) || 'client';
  const service = serviceLabel.trim().slice(0, 100) || 'abonnement';
  const datePart = endsOn && /^\d{4}-\d{2}-\d{2}$/.test(endsOn)
    ? today && endsOn <= today
      ? ` a expiré le ${endsOn}`
      : ` arrive à échéance le ${endsOn}`
    : '';
  const text = `Bonjour ${name}, votre abonnement ${service}${datePart}. Souhaitez-vous le renouveler ? JC Services.`;
  return 'https://wa.me/' + valid.slice(1) + '?text=' + encodeURIComponent(text);
}

export function orderNeedsAction(status: string): boolean {
  return status === 'pending' || status === 'confirmed';
}

export function summarizeExpenseShare(amount: number, total: number): number | null {
  if (!Number.isFinite(amount) || !Number.isFinite(total) || amount < 0 || total <= 0) {
    return null;
  }
  return Math.min(100, Math.max(0, Math.round((amount / total) * 100)));
}
