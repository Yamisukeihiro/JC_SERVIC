import { hasLaterPeriod, type RenewalFields } from './subscriptionLifecycle.ts';
import { reminderLabel } from './localManager.ts';
import {
  subscriptionRowPrice,
  type CataloguePriceRef,
} from '../../manager/domain/statisticsPricing.ts';

export interface CalendarProductInput {
  id: string;
  name: string;
}

export interface CalendarPriceInput {
  product_id: string;
  duration: string;
  unit_price: number;
  months: number | null;
}

export interface CalendarSubscriptionInput extends RenewalFields {
  id: string;
  customer_id: string;
  customer_name: string;
  phone?: string | null;
  historical_label: string;
  product_id?: string | null;
  displayed_formula_label?: string | null;
  formula_label?: string | null;
  status: string;
  starts_on?: string | null;
  catalogue_price?: number | null;
  latest_catalogue_price?: number | null;
}

export interface CalendarRenewalItem {
  id: string;
  customerId: string;
  customerName: string;
  phone: string;
  serviceLabel: string;
  status: string;
  endsOn: string;
  estimatedPriceXof: number;
}

export interface CalendarDayCell {
  iso: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isPast: boolean;
  items: CalendarRenewalItem[];
  totalValueXof: number;
}

export interface MonthlyRenewalsCalendar {
  year: number;
  month: number; // 1..12
  today: string;
  cells: CalendarDayCell[]; // Always 35 or 42 Monday-first cells
  monthCount: number;
  monthUniqueCustomers: number;
  monthRenewalValueXof: number;
  peakDay: { iso: string; count: number; totalValueXof: number } | null;
  next7DaysCount: number;
  next7DaysValueXof: number;
  byDate: Map<string, CalendarRenewalItem[]>;
}

const EXCLUDED_STATUSES = new Set(['cancelled', 'archived', 'suspended', 'draft']);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function addDaysIso(iso: string, deltaDays: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function shiftYearMonth(
  year: number,
  month: number,
  deltaMonths: number
): { year: number; month: number } {
  const total = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

export function buildMonthlyRenewalsCalendar(
  rows: readonly CalendarSubscriptionInput[],
  year: number,
  month: number,
  products: readonly CalendarProductInput[],
  prices: readonly CalendarPriceInput[],
  todayIso: string
): MonthlyRenewalsCalendar {
  const safeToday = /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
    ? todayIso
    : new Date().toISOString().slice(0, 10);
  const next7Limit = addDaysIso(safeToday, 7);

  const productNameById = new Map(products.map((p) => [p.id, p.name]));
  const cataloguePrices: CataloguePriceRef[] = prices.map((q) => ({
    productId: q.product_id,
    productName: productNameById.get(q.product_id) ?? '',
    duration: q.duration,
    months: q.months ?? null,
    unitPrice: q.unit_price,
  }));

  const byDate = new Map<string, CalendarRenewalItem[]>();
  const monthPrefix = `${year}-${pad2(month)}-`;

  let monthCount = 0;
  let monthRenewalValueXof = 0;
  const monthCustomers = new Set<string>();
  let next7DaysCount = 0;
  let next7DaysValueXof = 0;

  for (const row of rows) {
    if (EXCLUDED_STATUSES.has(row.status) || row.state === 'archived' || row.state === 'suspended') {
      continue;
    }
    const later = hasLaterPeriod(row);
    const endsOn = later ? row.latest_ends_on : row.ends_on || row.latest_ends_on;
    if (!endsOn || !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) continue;

    const formula = later ? row.formula_label : row.displayed_formula_label || row.formula_label;
    const estimatedPriceXof = subscriptionRowPrice(later ? {
      ...row, starts_on: row.latest_starts_on, ends_on: endsOn,
      displayed_formula_label: formula, catalogue_price: row.latest_catalogue_price,
    } : row, cataloguePrices) ?? 0;
    const item: CalendarRenewalItem = {
      id: row.id,
      customerId: row.customer_id,
      customerName: (row.customer_name || 'Client').trim(),
      phone: (row.phone ?? '').trim(),
      serviceLabel: reminderLabel(row.historical_label || 'Abonnement', formula),
      status: !later ? row.status : row.latest_activation_state === 'pending' ? 'pending_activation' : 'planned',
      endsOn,
      estimatedPriceXof,
    };

    const bucket = byDate.get(endsOn) ?? [];
    bucket.push(item);
    byDate.set(endsOn, bucket);

    if (endsOn.startsWith(monthPrefix)) {
      monthCount += 1;
      monthRenewalValueXof += estimatedPriceXof;
      monthCustomers.add(row.customer_id);
    }

    if (endsOn >= safeToday && endsOn <= next7Limit) {
      next7DaysCount += 1;
      next7DaysValueXof += estimatedPriceXof;
    }
  }

  for (const list of byDate.values()) {
    list.sort((a, b) => {
      if (b.estimatedPriceXof !== a.estimatedPriceXof) {
        return b.estimatedPriceXof - a.estimatedPriceXof;
      }
      return a.customerName.localeCompare(b.customerName, 'fr', { sensitivity: 'base' });
    });
  }

  // Build Monday-first calendar grid
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // getUTCDay(): 0=Sun..6=Sat -> Monday-first offset: Mon=0..Sun=6
  const leadingBlanks = (firstOfMonth.getUTCDay() + 6) % 7;
  const totalCells = leadingBlanks + daysInMonth <= 35 ? 35 : 42;

  const cells: CalendarDayCell[] = [];
  const startGridIso = addDaysIso(formatIsoDate(year, month, 1), -leadingBlanks);
  let peakDay: { iso: string; count: number; totalValueXof: number } | null = null;

  for (let i = 0; i < totalCells; i += 1) {
    const iso = addDaysIso(startGridIso, i);
    const dayNumber = Number(iso.slice(8, 10));
    const inCurrentMonth = iso.startsWith(monthPrefix);
    const items = byDate.get(iso) ?? [];
    const totalValueXof = items.reduce((sum, x) => sum + x.estimatedPriceXof, 0);

    if (inCurrentMonth && items.length > 0) {
      if (
        !peakDay ||
        items.length > peakDay.count ||
        (items.length === peakDay.count && totalValueXof > peakDay.totalValueXof)
      ) {
        peakDay = { iso, count: items.length, totalValueXof };
      }
    }

    cells.push({
      iso,
      dayNumber,
      inCurrentMonth,
      isToday: iso === safeToday,
      isPast: iso < safeToday,
      items,
      totalValueXof,
    });
  }

  return {
    year,
    month,
    today: safeToday,
    cells,
    monthCount,
    monthUniqueCustomers: monthCustomers.size,
    monthRenewalValueXof,
    peakDay,
    next7DaysCount,
    next7DaysValueXof,
    byDate,
  };
}
