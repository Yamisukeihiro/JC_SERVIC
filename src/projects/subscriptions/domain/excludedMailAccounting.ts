export const EXCLUDED_MAIL_ACCOUNTING_STORAGE_KEY = 'jc.manager.excluded_mail_accounting.v1';
export const EXCLUDED_MAIL_ACCOUNTING_EVENT = 'jc:excluded-mail-accounting-changed';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function normalizeMatchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractFamilyLabel(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return '';
  return (cleaned.split(/\s+[—–-]\s+/)[0] || cleaned).trim();
}

/**
 * Produces a stable cross-screen identity key for an email account's financial accounting
 * (matching both SharedAccountsView email accounts and CustomerStatistics subscriptions/costs).
 */
export function mailAccountingKey(
  email: string | null | undefined,
  serviceFamilyOrLabel: string | null | undefined
): string {
  const normEmail = (email ?? '').trim().toLowerCase();
  if (!normEmail) return '';
  const normFamily = normalizeMatchText(extractFamilyLabel(serviceFamilyOrLabel ?? ''));
  return `${normEmail}::${normFamily}`;
}

export function isMailAccountExcluded(
  email: string | null | undefined,
  serviceFamilyOrLabel: string | null | undefined,
  excludedKeys: ReadonlySet<string> | null | undefined
): boolean {
  if (!excludedKeys || excludedKeys.size === 0) return false;
  const key = mailAccountingKey(email, serviceFamilyOrLabel);
  if (!key) return false;
  return excludedKeys.has(key);
}

export function readExcludedMailKeys(storage?: StorageLike | null): Set<string> {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return new Set();
  try {
    const raw = target.getItem(EXCLUDED_MAIL_ACCOUNTING_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const out = new Set<string>();
    for (const item of parsed) {
      if (typeof item === 'string') {
        const cleaned = item.trim();
        if (cleaned) out.add(cleaned);
      }
    }
    return out;
  } catch {
    return new Set();
  }
}

function notifyExcludedMailAccountingChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(EXCLUDED_MAIL_ACCOUNTING_EVENT));
  } catch {
    // Ignore environments without CustomEvent support
  }
}

export function writeExcludedMailKeys(
  keys: ReadonlySet<string> | readonly string[],
  storage?: StorageLike | null
): Set<string> {
  const normalized = new Set<string>();
  for (const key of keys) {
    const cleaned = key.trim();
    if (cleaned) normalized.add(cleaned);
  }
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (target) {
    try {
      const sorted = Array.from(normalized).sort();
      target.setItem(EXCLUDED_MAIL_ACCOUNTING_STORAGE_KEY, JSON.stringify(sorted));
    } catch {
      // Ignore storage quota or private-browsing errors
    }
  }
  notifyExcludedMailAccountingChanged();
  return normalized;
}

export function toggleExcludedMailKey(
  key: string,
  storage?: StorageLike | null
): Set<string> {
  const cleaned = key.trim();
  const next = readExcludedMailKeys(storage);
  if (!cleaned) return next;
  if (next.has(cleaned)) {
    next.delete(cleaned);
  } else {
    next.add(cleaned);
  }
  return writeExcludedMailKeys(next, storage);
}

export function clearExcludedMailKeys(storage?: StorageLike | null): Set<string> {
  return writeExcludedMailKeys([], storage);
}

/**
 * Slices a monthly chart series to either 6 months (anchored around selectedId so the active
 * month is always visible) or the full 12-month series.
 */
export function sliceChartWindow<T extends { month: string }>(
  items: readonly T[],
  selectedId: string,
  windowSize: 6 | 12
): T[] {
  if (windowSize === 12 || items.length <= windowSize) {
    return [...items];
  }
  const selectedIdx = items.findIndex((item) => item.month === selectedId);
  if (selectedIdx < 0) {
    return items.slice(-windowSize);
  }
  if (selectedIdx < windowSize - 1) {
    return items.slice(0, windowSize);
  }
  const start = selectedIdx - windowSize + 1;
  return items.slice(start, selectedIdx + 1);
}

export interface MonthlyStatsSummaryInput {
  monthLabel: string;
  year: number;
  serviceFilter?: string | null;
  salesXof: number | null;
  startedCount: number | null;
  supplierCostXof: number | null;
  hasSupplierCost: boolean;
  netMarginXof: number | null;
  marginPercent: number | null;
  customers: number;
  newCustomers: number;
  renewedCustomers: number;
  renewalRate: number | null;
  topService?: {
    service: string;
    activeCount: number;
    monthlyProfitXof: number | null;
  } | null;
  excludedMailCount?: number;
}

function formatAmount(value: number): string {
  return `${Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;
}

function formatSignedAmount(value: number): string {
  const rounded = Math.round(value);
  if (rounded > 0) return `+${formatAmount(rounded)}`;
  if (rounded < 0) return `−${formatAmount(Math.abs(rounded))}`;
  return '0 FCFA';
}

export function formatMonthlyStatsSummary(input: MonthlyStatsSummaryInput): string {
  const capitalizedMonth =
    input.monthLabel.charAt(0).toUpperCase() + input.monthLabel.slice(1);
  const serviceSuffix =
    input.serviceFilter && input.serviceFilter !== 'all' ? ` · ${input.serviceFilter}` : '';

  const lines: string[] = [`Bilan ${capitalizedMonth} ${input.year}${serviceSuffix}`];

  if (input.salesXof !== null) {
    const countSuffix =
      input.startedCount !== null
        ? ` (${input.startedCount} ab. démarré${input.startedCount > 1 ? 's' : ''})`
        : '';
    lines.push(`• Ventes : ${formatAmount(input.salesXof)}${countSuffix}`);
  } else {
    lines.push('• Ventes : —');
  }

  lines.push(
    `• Coût fournisseurs / mois : ${
      input.hasSupplierCost && input.supplierCostXof !== null
        ? formatAmount(input.supplierCostXof)
        : 'Non saisi'
    }`
  );

  if (input.hasSupplierCost && input.netMarginXof !== null) {
    const pctSuffix =
      input.marginPercent !== null ? ` (${Math.round(input.marginPercent)} % de marge)` : '';
    lines.push(`• Bénéfice net : ${formatSignedAmount(input.netMarginXof)}${pctSuffix}`);
  } else {
    lines.push('• Bénéfice net : —');
  }

  const renewalSuffix =
    input.renewalRate !== null ? ` · ${Math.round(input.renewalRate)} % renouv.` : '';
  lines.push(
    `• Clients : ${input.customers} (${input.newCustomers} nouv., ${input.renewedCustomers} renouv.${renewalSuffix})`
  );

  if (input.topService) {
    const profitText =
      input.topService.monthlyProfitXof !== null
        ? ` · ${formatSignedAmount(input.topService.monthlyProfitXof)}/mois`
        : '';
    lines.push(
      `• Top service : ${input.topService.service} (${input.topService.activeCount} actifs${profitText})`
    );
  }

  if (input.excludedMailCount && input.excludedMailCount > 0) {
    const n = input.excludedMailCount;
    lines.push(
      `• Note : ${n} mail${n > 1 ? 's' : ''} exclu${n > 1 ? 's' : ''} des calculs (coûts & revenus)`
    );
  }

  return lines.join('\n');
}
