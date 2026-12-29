import { nextMonth } from './localManager.ts';
import {
  buildSharedAccountsSummary,
  extractAccountServiceFamily,
  type SharedAccountGroup,
  type SharedAccountSeatRow,
} from './sharedAccounts.ts';
import { hasLaterPeriod } from './subscriptionLifecycle.ts';

export interface ExpressPriceOption {
  product_id: string;
  duration: string;
  months: number | null;
  unit_price: number;
}

export interface ExpressRenewalRow {
  id: string;
  customer_id: string;
  customer_name: string;
  historical_label: string;
  product_id: string | null;
  formula_label: string | null;
  latest_period_id: string | null;
  starts_on: string | null;
  latest_starts_on?: string | null;
  ends_on: string | null;
  latest_ends_on: string | null;
  latest_activation_state: string | null;
  latest_catalogue_price?: number | null;
  state: string;
  source: string;
}

export interface ExpressRenewalPlan {
  subscriptionId: string;
  previousPeriodId: string;
  customerId: string;
  customerName: string;
  serviceLabel: string;
  mode: 'catalogue' | 'manual';
  productId: string | null;
  formulaLabel: string | null;
  durationLabel: string;
  months: number | null;
  days: number | null;
  start: string;
  end: string;
  expectedPrice: number | null;
}

export interface SharedAccountSuggestion {
  key: string;
  email: string;
  serviceFamily: string;
  committedCount: number;
  capacity: number;
  availableSeats: number;
  supplierEnd: string | null;
  coversPeriod: boolean;
  isCurrent: boolean;
  recommended: boolean;
  statusTone: 'ok' | 'warn' | 'danger';
  statusText: string;
  validityText: string;
}

export interface DailyInboxRow extends SharedAccountSeatRow {
  source?: string;
  state?: string;
  period_id?: string | null;
  activation_state?: string | null;
  latest_period_id?: string | null;
  latest_starts_on?: string | null;
  latest_catalogue_price?: number | null;
  product_id?: string | null;
  formula_label?: string | null;
  displayed_formula_label?: string | null;
  contacted_on?: string | null;
}

export interface DailyUrgentDeadline {
  row: DailyInboxRow;
  daysDelta: number;
  urgencyTone: 'danger' | 'warn';
  urgencyLabel: string;
}

export interface DailySupplierAlert {
  group: SharedAccountGroup;
  severity: 'danger' | 'warn';
  alertReason: string;
}

export interface DailyActionsInbox {
  pendingActivations: DailyInboxRow[];
  urgentDeadlines: DailyUrgentDeadline[];
  supplierAlerts: DailySupplierAlert[];
  counts: {
    total: number;
    pending: number;
    urgent: number;
    supplier: number;
  };
}

function normalizeCompare(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function addIsoDays(iso: string, days: number): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return dt.toISOString().slice(0, 10);
}

export function diffIsoDays(fromIso: string, toIso: string): number {
  const a = Date.parse(fromIso + 'T00:00:00Z');
  const b = Date.parse(toIso + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

function parseDaysFromLabel(label: string | null | undefined): number | null {
  if (!label) return null;
  const match = /\b(\d+)\s*jours?\b/i.exec(label);
  if (!match) return null;
  const count = Number(match[1]);
  return Number.isInteger(count) && count > 0 && count <= 366 ? count : null;
}

function parseMonthsFromLabel(label: string | null | undefined): number | null {
  if (!label) return null;
  const yearMatch = /\b(\d+)\s*ans?\b/i.exec(label);
  if (yearMatch) {
    const months = Number(yearMatch[1]) * 12;
    if (months >= 1 && months <= 24) return months;
  }
  const monthMatch = /\b(\d+)\s*mois\b/i.exec(label);
  if (!monthMatch) return null;
  const count = Number(monthMatch[1]);
  return Number.isInteger(count) && count >= 1 && count <= 24 ? count : null;
}

function inferMonthsBetween(start: string | null | undefined, end: string): number {
  if (!start || start >= end) return 1;
  for (let m = 1; m <= 24; m += 1) {
    if (nextMonth(start, m) === end) return m;
  }
  const approx = Math.round(diffIsoDays(start, end) / 30);
  return Math.max(1, Math.min(24, approx || 1));
}

/**
 * Builds a 1-click renewal plan preserving the subscription's formula, duration,
 * and catalogue price when available.
 */
export function buildExpressRenewalPlan(
  row: ExpressRenewalRow,
  prices: readonly ExpressPriceOption[],
  today: string
): ExpressRenewalPlan | null {
  const prevEnd = row.latest_ends_on || row.ends_on;
  if (!prevEnd || !row.latest_period_id || row.state !== 'open') return null;

  const start = prevEnd > today ? prevEnd : today;
  const prevStart = row.latest_starts_on || row.starts_on;

  if (row.product_id && row.formula_label) {
    const match = prices.find(
      (p) => p.product_id === row.product_id && p.duration === row.formula_label && p.months !== null
    );
    if (match) {
      const fixedDays = parseDaysFromLabel(match.duration);
      if (fixedDays !== null) {
        const end = addIsoDays(start, fixedDays);
        if (!end || end <= start) return null;
        return {
          subscriptionId: row.id,
          previousPeriodId: row.latest_period_id,
          customerId: row.customer_id,
          customerName: row.customer_name,
          serviceLabel: row.historical_label,
          mode: 'catalogue',
          productId: row.product_id,
          formulaLabel: match.duration,
          durationLabel: match.duration,
          months: null,
          days: fixedDays,
          start,
          end,
          expectedPrice: match.unit_price,
        };
      }
      const months = Math.max(1, Math.min(24, match.months ?? 1));
      const end = nextMonth(start, months);
      if (!end || end <= start) return null;
      return {
        subscriptionId: row.id,
        previousPeriodId: row.latest_period_id,
        customerId: row.customer_id,
        customerName: row.customer_name,
        serviceLabel: row.historical_label,
        mode: 'catalogue',
        productId: row.product_id,
        formulaLabel: match.duration,
        durationLabel: match.duration,
        months,
        days: null,
        start,
        end,
        expectedPrice: match.unit_price,
      };
    }
  }

  const labelDays = parseDaysFromLabel(row.formula_label);
  if (labelDays !== null) {
    const end = addIsoDays(start, labelDays);
    if (!end || end <= start) return null;
    return {
      subscriptionId: row.id,
      previousPeriodId: row.latest_period_id,
      customerId: row.customer_id,
      customerName: row.customer_name,
      serviceLabel: row.historical_label,
      mode: 'manual',
      productId: null,
      formulaLabel: row.formula_label,
      durationLabel: `${labelDays} jours`,
      months: null,
      days: labelDays,
      start,
      end,
      expectedPrice: row.latest_catalogue_price ?? null,
    };
  }

  const months =
    parseMonthsFromLabel(row.formula_label) ?? inferMonthsBetween(prevStart, prevEnd);
  const end = nextMonth(start, months);
  if (!end || end <= start) return null;

  return {
    subscriptionId: row.id,
    previousPeriodId: row.latest_period_id,
    customerId: row.customer_id,
    customerName: row.customer_name,
    serviceLabel: row.historical_label,
    mode: 'manual',
    productId: null,
    formulaLabel: row.formula_label,
    durationLabel: row.formula_label || `${months} mois`,
    months,
    days: null,
    start,
    end,
    expectedPrice: row.latest_catalogue_price ?? null,
  };
}

export function formatExpressRenewalMessage(plan: ExpressRenewalPlan): string {
  const parts = [
    `${plan.customerName} — ${plan.serviceLabel} (${plan.durationLabel})`,
    `Nouvelle période : du ${plan.start} au ${plan.end}`,
  ];
  if (plan.expectedPrice !== null) {
    const formatted = Math.round(plan.expectedPrice)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    parts.push(`Tarif catalogue : ${formatted} FCFA`);
  }
  parts.push('Le compte confié et les notes restent inchangés.');
  return parts.join(' · ');
}

/**
 * Ranks existing shared accounts matching the selected service so operators
 * can assign a free slot in 1 click instead of manually typing an email.
 */
export function suggestSharedAccountsForService(
  groups: readonly SharedAccountGroup[],
  options: {
    serviceLabel?: string | null;
    periodEnd?: string | null;
    today: string;
    currentEmail?: string | null;
  }
): SharedAccountSuggestion[] {
  const targetFamily = options.serviceLabel?.trim()
    ? extractAccountServiceFamily(options.serviceLabel)
    : '';
  const targetNorm = normalizeCompare(targetFamily);
  const currentNorm = normalizeCompare(options.currentEmail);

  const filtered =
    targetNorm && targetNorm !== normalizeCompare('Service')
      ? groups.filter((g) => normalizeCompare(g.serviceFamily) === targetNorm)
      : [...groups];

  const mapped: SharedAccountSuggestion[] = filtered.map((group) => {
    const coversPeriod =
      !group.supplierEnd || !options.periodEnd || group.supplierEnd >= options.periodEnd;
    const isCurrent = Boolean(currentNorm) && normalizeCompare(group.email) === currentNorm;

    let statusTone: 'ok' | 'warn' | 'danger' = 'ok';
    let statusText = `${group.committedCount}/${group.capacity} · ${group.availableSeats} libre${group.availableSeats > 1 ? 's' : ''}`;

    if (group.validity === 'expired' || group.health === 'expired') {
      statusTone = 'danger';
      statusText = `Compte expiré (${group.committedCount}/${group.capacity})`;
    } else if (group.health === 'overloaded') {
      statusTone = 'danger';
      statusText = `Surcharge (${group.committedCount}/${group.capacity})`;
    } else if (group.health === 'full') {
      statusTone = 'warn';
      statusText = `Complet (${group.committedCount}/${group.capacity})`;
    } else if (!coversPeriod || group.validity === 'soon') {
      statusTone = 'warn';
    }

    let validityText = '';
    if (group.supplierEnd) {
      if (group.validity === 'expired') {
        validityText = `Expiré le ${group.supplierEnd}`;
      } else if (!coversPeriod && options.periodEnd) {
        validityText = `Valide jusqu’au ${group.supplierEnd} (avant la fin de période)`;
      } else {
        validityText = `Valide jusqu’au ${group.supplierEnd}`;
      }
    } else {
      validityText = 'Validité fournisseur non renseignée';
    }

    return {
      key: group.key,
      email: group.email,
      serviceFamily: group.serviceFamily,
      committedCount: group.committedCount,
      capacity: group.capacity,
      availableSeats: group.availableSeats,
      supplierEnd: group.supplierEnd,
      coversPeriod,
      isCurrent,
      recommended: false,
      statusTone,
      statusText,
      validityText,
    };
  });

  mapped.sort((a, b) => {
    const aExpired = a.statusText.startsWith('Compte expiré') ? 1 : 0;
    const bExpired = b.statusText.startsWith('Compte expiré') ? 1 : 0;
    if (aExpired !== bExpired) return aExpired - bExpired;

    const aHasSeat = a.availableSeats > 0 ? 0 : 1;
    const bHasSeat = b.availableSeats > 0 ? 0 : 1;
    if (aHasSeat !== bHasSeat) return aHasSeat - bHasSeat;

    const aCovers = a.coversPeriod ? 0 : 1;
    const bCovers = b.coversPeriod ? 0 : 1;
    if (aCovers !== bCovers) return aCovers - bCovers;

    if (b.availableSeats !== a.availableSeats) return b.availableSeats - a.availableSeats;
    if ((b.supplierEnd ?? '') !== (a.supplierEnd ?? '')) {
      return (b.supplierEnd ?? '').localeCompare(a.supplierEnd ?? '');
    }
    return a.email.localeCompare(b.email, 'fr', { sensitivity: 'base' });
  });

  const best = mapped[0];
  if (best && best.availableSeats > 0 && best.coversPeriod && best.statusTone === 'ok') {
    best.recommended = true;
  }

  return mapped.slice(0, 6);
}

/**
 * Builds the centralized "Actions du jour" inbox gathering:
 * 1. Pending activations
 * 2. Urgent deadlines (expired + due within 3 days, without a later period)
 * 3. Supplier shared-account alerts (expired, soon expiring, overloaded, or uncovered)
 */
export function buildDailyActionsInbox(
  rows: readonly DailyInboxRow[],
  today: string
): DailyActionsInbox {
  const pendingActivations: DailyInboxRow[] = [];
  const urgentDeadlines: DailyUrgentDeadline[] = [];

  for (const row of rows) {
    if (row.state && row.state !== 'open') continue;

    if (row.status === 'pending_activation' && row.ends_on && row.ends_on > today) {
      pendingActivations.push(row);
      continue;
    }

    if (hasLaterPeriod(row)) continue;

    if (row.status === 'expired' && row.ends_on) {
      const daysDelta = diffIsoDays(today, row.ends_on);
      const elapsed = Math.abs(daysDelta);
      urgentDeadlines.push({
        row,
        daysDelta,
        urgencyTone: 'danger',
        urgencyLabel:
          elapsed === 0
            ? 'Expiré aujourd’hui'
            : elapsed === 1
              ? 'Expiré depuis 1 j'
              : `Expiré depuis ${elapsed} j`,
      });
      continue;
    }

    if (row.status === 'due_soon' && row.ends_on) {
      const daysDelta = diffIsoDays(today, row.ends_on);
      if (daysDelta <= 3) {
        urgentDeadlines.push({
          row,
          daysDelta,
          urgencyTone: daysDelta <= 1 ? 'danger' : 'warn',
          urgencyLabel:
            daysDelta <= 0
              ? 'Expire aujourd’hui'
              : daysDelta === 1
                ? 'Expire demain'
                : `Expire dans ${daysDelta} j`,
        });
      }
    }
  }

  pendingActivations.sort((a, b) => (a.starts_on ?? '').localeCompare(b.starts_on ?? ''));
  urgentDeadlines.sort((a, b) => a.daysDelta - b.daysDelta);

  const sharedSummary = buildSharedAccountsSummary(rows, {}, today);
  const supplierAlerts: DailySupplierAlert[] = [];

  for (const group of sharedSummary.groups) {
    const reasons: string[] = [];
    let severity: 'danger' | 'warn' = 'warn';

    if (group.validity === 'expired') {
      severity = 'danger';
      reasons.push(`Compte fournisseur expiré (${group.supplierEnd})`);
    } else if (group.validity === 'soon') {
      reasons.push(`Expire bientôt (${group.supplierEnd})`);
    }

    if (group.health === 'overloaded') {
      severity = 'danger';
      reasons.push(`Surcharge : ${group.committedCount}/${group.capacity} places`);
    }

    if (group.uncoveredCount > 0) {
      if (group.validity === 'expired') severity = 'danger';
      reasons.push(
        `${group.uncoveredCount} client${group.uncoveredCount > 1 ? 's' : ''} dépasse${group.uncoveredCount > 1 ? 'nt' : ''} la validité`
      );
    }

    if (reasons.length > 0) {
      supplierAlerts.push({
        group,
        severity,
        alertReason: reasons.join(' · '),
      });
    }
  }

  supplierAlerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'danger' ? -1 : 1;
    if (b.group.uncoveredCount !== a.group.uncoveredCount) {
      return b.group.uncoveredCount - a.group.uncoveredCount;
    }
    return (a.group.supplierEnd ?? '9999').localeCompare(b.group.supplierEnd ?? '9999');
  });

  const pending = pendingActivations.length;
  const urgent = urgentDeadlines.length;
  const supplier = supplierAlerts.length;

  return {
    pendingActivations,
    urgentDeadlines,
    supplierAlerts,
    counts: {
      total: pending + urgent + supplier,
      pending,
      urgent,
      supplier,
    },
  };
}
