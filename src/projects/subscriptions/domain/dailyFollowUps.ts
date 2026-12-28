import { hasLaterPeriod, type RenewalFields } from './subscriptionLifecycle.ts';
import { reminderLabel } from './localManager.ts';

export type FollowUpCategory = 'due_soon' | 'expired' | 'pending_activation' | 'active';

export type FollowUpTemplateId = 'auto' | 'due_soon' | 'expired' | 'pending_activation' | 'promo';

export type FollowUpFilter = 'priority' | 'due_soon' | 'expired' | 'pending_activation' | 'active';

export interface FollowUpSubscriptionInput extends RenewalFields {
  handled_today?: boolean;
  displayed_formula_label?: string | null;
  id: string;
  customer_id: string;
  customer_name: string;
  phone?: string | null;
  historical_label: string;
  status: string;
  starts_on?: string | null;
}

export interface FollowUpWhatsAppTarget {
  url: string;
  mode: 'direct' | 'picker';
  cleanPhone: string | null;
}

export interface FollowUpQueueItem {
  periodId: string | null;
  id: string;
  customerId: string;
  customerName: string;
  firstName: string;
  phone: string;
  cleanPhone: string | null;
  hasDirectPhone: boolean;
  serviceLabel: string;
  status: string;
  category: FollowUpCategory;
  endsOn: string | null;
  daysUntilEnd: number | null;
  urgencyLabel: string;
  urgencyRank: number;
}

export interface FollowUpQueueSummary {
  today: string;
  items: FollowUpQueueItem[];
  priorityCount: number;
  dueSoonCount: number;
  expiredCount: number;
  pendingCount: number;
  activeCount: number;
  missingPhonePriorityCount: number;
}

export const DEFAULT_FOLLOWUP_TEMPLATES: Record<Exclude<FollowUpTemplateId, 'auto'>, string> = {
  due_soon:
    'Bonjour {prenom}, votre abonnement {service} arrive à échéance {echeance}. Souhaitez-vous le renouveler pour garder votre accès sans coupure ? — JC Services',
  expired:
    'Bonjour {prenom}, votre abonnement {service} a expiré {echeance}. Souhaitez-vous le réactiver dès aujourd’hui ? — JC Services',
  pending_activation:
    'Bonjour {prenom}, nous préparons l’activation de votre abonnement {service}. Nous vous transmettons vos accès très rapidement. — JC Services',
  promo:
    'Bonjour {prenom}, nous avons actuellement une offre promotionnelle chez JC Services sur {service}. Dites-nous si vous souhaitez en profiter !',
};

export const FOLLOWUP_TEMPLATE_LABELS: Record<FollowUpTemplateId, string> = {
  auto: 'Auto selon statut',
  due_soon: 'Échéance proche',
  expired: 'Expiré',
  pending_activation: 'Activation',
  promo: 'Offre promo',
};

const FR_MONTHS = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
];

export function sanitizeFollowUpPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/[\s\-().]/g, '');
  if (/^\+[1-9][0-9]{7,14}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^00[1-9][0-9]{7,14}$/.test(cleaned)) {
    return '+' + cleaned.slice(2);
  }
  return null;
}

export function extractFirstName(fullName: string | null | undefined): string {
  const clean = (fullName ?? '').trim();
  if (!clean) return 'client';
  const first = clean.split(/\s+/)[0] ?? 'client';
  return first.slice(0, 60);
}

export function formatShortFrenchDate(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-').map((n) => Number(n));
  const monthLabel = FR_MONTHS[m - 1];
  if (!monthLabel || !Number.isFinite(d) || !Number.isFinite(y)) return iso;
  return `${d} ${monthLabel} ${y}`;
}

export function diffCalendarDays(fromIso: string, toIso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromIso) || !/^\d{4}-\d{2}-\d{2}$/.test(toIso)) {
    return null;
  }
  const fromMs = Date.parse(fromIso + 'T00:00:00Z');
  const toMs = Date.parse(toIso + 'T00:00:00Z');
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return null;
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function describeDeadlinePhrase(
  endsOn: string | null,
  daysUntilEnd: number | null,
  category: FollowUpCategory
): string {
  const formatted = formatShortFrenchDate(endsOn);
  if (daysUntilEnd === null) {
    return formatted ? `le ${formatted}` : 'prochainement';
  }
  if (daysUntilEnd === 0) {
    return 'aujourd’hui';
  }
  if (daysUntilEnd === 1) {
    return formatted ? `demain (${formatted})` : 'demain';
  }
  if (daysUntilEnd > 1) {
    if (category === 'due_soon' || daysUntilEnd <= 7) {
      return formatted
        ? `dans ${daysUntilEnd} jours (${formatted})`
        : `dans ${daysUntilEnd} jours`;
    }
    return formatted ? `le ${formatted}` : `dans ${daysUntilEnd} jours`;
  }
  if (daysUntilEnd === -1) {
    return formatted ? `hier (${formatted})` : 'hier';
  }
  return formatted ? `le ${formatted}` : `il y a ${Math.abs(daysUntilEnd)} jours`;
}

export function describeUrgencyBadge(
  category: FollowUpCategory,
  daysUntilEnd: number | null,
  endsOn: string | null
): string {
  if (category === 'pending_activation') {
    return 'Activation en attente';
  }
  if (daysUntilEnd === 0) {
    return 'Expire aujourd’hui';
  }
  if (daysUntilEnd === 1) {
    return 'Expire demain';
  }
  if (daysUntilEnd !== null && daysUntilEnd > 1 && daysUntilEnd <= 7) {
    return `Expire dans ${daysUntilEnd} j`;
  }
  if (daysUntilEnd === -1) {
    return 'Expiré hier';
  }
  if (daysUntilEnd !== null && daysUntilEnd < -1) {
    const abs = Math.abs(daysUntilEnd);
    return abs <= 60 ? `Expiré depuis ${abs} j` : `Expiré (${formatShortFrenchDate(endsOn)})`;
  }
  if (category === 'expired') {
    return 'Expiré';
  }
  return endsOn ? `Actif jusqu’au ${formatShortFrenchDate(endsOn)}` : 'Actif';
}

function classifyFollowUp(
  status: string,
  daysUntilEnd: number | null
): FollowUpCategory | null {
  if (status === 'due_soon') return 'due_soon';
  if (status === 'expired') return 'expired';
  if (status === 'pending_activation') return 'pending_activation';
  if (status === 'active') {
    if (daysUntilEnd !== null && daysUntilEnd >= 0 && daysUntilEnd <= 7) {
      return 'due_soon';
    }
    return 'active';
  }
  return null;
}

function computeUrgencyRank(category: FollowUpCategory, daysUntilEnd: number | null): number {
  if (category === 'due_soon') {
    // 0 days => rank 0, 1 day => 1, ..., 7 days => 7
    const d = daysUntilEnd === null ? 7 : Math.max(0, Math.min(30, daysUntilEnd));
    return d;
  }
  if (category === 'expired') {
    // Recently expired first (1 day ago => 101, 10 days ago => 110)
    const elapsed = daysUntilEnd === null ? 999 : Math.max(0, Math.abs(daysUntilEnd));
    return 100 + Math.min(900, elapsed);
  }
  if (category === 'pending_activation') {
    return 1100;
  }
  // active: soonest ending first
  const future = daysUntilEnd === null ? 9999 : Math.max(0, daysUntilEnd);
  return 2000 + Math.min(9999, future);
}

export function buildDailyFollowUpQueue(
  rows: readonly FollowUpSubscriptionInput[],
  todayIso: string
): FollowUpQueueSummary {
  const safeToday = /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
    ? todayIso
    : new Date().toISOString().slice(0, 10);

  const items: FollowUpQueueItem[] = [];
  let dueSoonCount = 0;
  let expiredCount = 0;
  let pendingCount = 0;
  let activeCount = 0;
  let missingPhonePriorityCount = 0;

  for (const row of rows) {
    if (hasLaterPeriod(row) || (row.state && row.state !== 'open') ||
        (row.status === 'expired' && row.activation_state === 'pending')) continue;
    const endsOn = row.ends_on || row.latest_ends_on || null;
    const daysUntilEnd = endsOn ? diffCalendarDays(safeToday, endsOn) : null;
    const category = classifyFollowUp(row.status, daysUntilEnd);
    if (!category) continue;

    const rawPhone = (row.phone ?? '').trim();
    const cleanPhone = sanitizeFollowUpPhone(rawPhone);
    const hasDirectPhone = cleanPhone !== null;

    if (category === 'due_soon') dueSoonCount += 1;
    else if (category === 'expired') expiredCount += 1;
    else if (category === 'pending_activation') pendingCount += 1;
    else activeCount += 1;

    if ((category === 'due_soon' || category === 'expired') && !hasDirectPhone) {
      missingPhonePriorityCount += 1;
    }

    items.push({
      id: row.id,
      periodId: row.period_id ?? null,
      customerId: row.customer_id,
      customerName: (row.customer_name || 'Client').trim(),
      firstName: extractFirstName(row.customer_name),
      phone: rawPhone,
      cleanPhone,
      hasDirectPhone,
      serviceLabel: reminderLabel(row.historical_label || 'Abonnement', row.displayed_formula_label),
      status: row.status,
      category,
      endsOn,
      daysUntilEnd,
      urgencyLabel: describeUrgencyBadge(category, daysUntilEnd, endsOn),
      urgencyRank: computeUrgencyRank(category, daysUntilEnd),
    });
  }

  items.sort((a, b) => {
    if (a.urgencyRank !== b.urgencyRank) return a.urgencyRank - b.urgencyRank;
    return a.customerName.localeCompare(b.customerName, 'fr', { sensitivity: 'base' });
  });

  return {
    today: safeToday,
    items,
    priorityCount: dueSoonCount + expiredCount,
    dueSoonCount,
    expiredCount,
    pendingCount,
    activeCount,
    missingPhonePriorityCount,
  };
}

export function resolveTemplateKeyForItem(
  selectedTemplate: FollowUpTemplateId,
  category: FollowUpCategory
): Exclude<FollowUpTemplateId, 'auto'> {
  if (selectedTemplate !== 'auto') return selectedTemplate;
  if (category === 'expired') return 'expired';
  if (category === 'pending_activation') return 'pending_activation';
  if (category === 'active') return 'promo';
  return 'due_soon';
}

export function renderFollowUpMessage(
  templateText: string,
  item: Pick<
    FollowUpQueueItem,
    'customerName' | 'firstName' | 'serviceLabel' | 'endsOn' | 'daysUntilEnd' | 'category'
  >
): string {
  const dateLabel = formatShortFrenchDate(item.endsOn) || 'prochainement';
  const deadlinePhrase = describeDeadlinePhrase(item.endsOn, item.daysUntilEnd, item.category);
  const fullName = item.customerName.trim().slice(0, 80) || 'client';
  const firstName = item.firstName.trim().slice(0, 60) || 'client';
  const service = item.serviceLabel.trim().slice(0, 100) || 'abonnement';

  return templateText
    .replace(/\{nom\}/gi, fullName)
    .replace(/\{prenom\}/gi, firstName)
    .replace(/\{service\}/gi, service)
    .replace(/\{date\}/gi, dateLabel)
    .replace(/\{echeance\}/gi, deadlinePhrase)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function buildFollowUpWhatsAppLink(
  phone: string | null | undefined,
  message: string
): FollowUpWhatsAppTarget {
  const cleanPhone = sanitizeFollowUpPhone(phone);
  const encoded = encodeURIComponent(message.trim());
  if (cleanPhone) {
    return {
      url: `https://wa.me/${cleanPhone.slice(1)}?text=${encoded}`,
      mode: 'direct',
      cleanPhone,
    };
  }
  return {
    url: `https://wa.me/?text=${encoded}`,
    mode: 'picker',
    cleanPhone: null,
  };
}
