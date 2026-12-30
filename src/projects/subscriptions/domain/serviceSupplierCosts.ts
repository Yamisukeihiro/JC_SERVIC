export interface ServiceSupplierCostEntry {
  serviceFamily: string;
  monthlyCostXof: number;
}

export type ServiceSupplierCostMap = Record<string, ServiceSupplierCostEntry>;

export const SERVICE_SUPPLIER_COSTS_STORAGE_KEY = 'jc_service_supplier_costs_v1';

export function extractServiceCostFamily(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return '';
  return (cleaned.split(/\s+[—–-]\s+/)[0] || cleaned).trim();
}

export function normalizeServiceCostKey(label: string): string {
  return extractServiceCostFamily(label)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function getSafeStorage(storage?: Pick<Storage, 'getItem' | 'setItem'> | null) {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage contexts
  }
  return null;
}

export function readServiceSupplierCosts(
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): ServiceSupplierCostMap {
  const store = getSafeStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(SERVICE_SUPPLIER_COSTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: ServiceSupplierCostMap = {};
    for (const value of Object.values(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const item = value as { serviceFamily?: unknown; monthlyCostXof?: unknown };
      if (typeof item.serviceFamily !== 'string') continue;
      const cost = Number(item.monthlyCostXof);
      const key = normalizeServiceCostKey(item.serviceFamily);
      if (!key || !Number.isFinite(cost) || cost < 0) continue;
      result[key] = {
        serviceFamily: extractServiceCostFamily(item.serviceFamily),
        monthlyCostXof: Math.round(cost),
      };
    }
    return result;
  } catch {
    return {};
  }
}

export function writeServiceSupplierCosts(
  entries: ServiceSupplierCostMap,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): boolean {
  const store = getSafeStorage(storage);
  if (!store) return false;
  try {
    store.setItem(SERVICE_SUPPLIER_COSTS_STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

export function upsertServiceSupplierCost(
  current: ServiceSupplierCostMap,
  serviceFamily: string,
  monthlyCostXof: number
): ServiceSupplierCostMap {
  const key = normalizeServiceCostKey(serviceFamily);
  if (!key || !Number.isFinite(monthlyCostXof) || monthlyCostXof < 0) {
    return { ...current };
  }
  return {
    ...current,
    [key]: {
      serviceFamily: extractServiceCostFamily(serviceFamily),
      monthlyCostXof: Math.round(monthlyCostXof),
    },
  };
}

export function removeServiceSupplierCost(
  current: ServiceSupplierCostMap,
  serviceFamily: string
): ServiceSupplierCostMap {
  const key = normalizeServiceCostKey(serviceFamily);
  if (!key || !(key in current)) return { ...current };
  const next = { ...current };
  delete next[key];
  return next;
}

export function resolveServiceSupplierCost(
  costs: ServiceSupplierCostMap | null | undefined,
  serviceFamily: string
): number | null {
  if (!costs) return null;
  const key = normalizeServiceCostKey(serviceFamily);
  if (!key) return null;
  const direct = costs[key];
  if (direct && Number.isFinite(direct.monthlyCostXof) && direct.monthlyCostXof >= 0) {
    return Math.round(direct.monthlyCostXof);
  }
  return null;
}

export function resolveEffectiveAccountMonthlyCost(
  accountCostXof: number | null | undefined,
  serviceFamily: string,
  serviceCosts?: ServiceSupplierCostMap | null
): { costXof: number | null; source: 'account' | 'service' | 'none' } {
  if (typeof accountCostXof === 'number' && Number.isFinite(accountCostXof) && accountCostXof >= 0) {
    return { costXof: Math.round(accountCostXof), source: 'account' };
  }
  const fallback = resolveServiceSupplierCost(serviceCosts, serviceFamily);
  if (fallback !== null) {
    return { costXof: fallback, source: 'service' };
  }
  return { costXof: null, source: 'none' };
}
