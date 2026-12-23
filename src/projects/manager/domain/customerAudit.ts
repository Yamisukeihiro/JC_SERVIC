export interface AuditCustomerInput {
  id: string;
  name: string;
  phone?: string | null;
  archived_at?: string | null;
  created_at?: string | null;
}

export interface AuditSubscriptionInput {
  id: string;
  customer_id: string;
  customer_name?: string;
  historical_label: string;
  status: string;
  state?: string;
  ends_on?: string | null;
}

export interface AuditedCustomerEntry {
  id: string;
  name: string;
  phone: string;
  createdAt: string | null;
  activeSubscriptions: number;
  totalCurrentSubscriptions: number;
}

export type DuplicateReason = 'same_phone' | 'same_name' | 'similar_name';

export interface DuplicateCustomerGroup {
  key: string;
  reason: DuplicateReason;
  reasonLabel: string;
  matchValue: string;
  customers: AuditedCustomerEntry[];
}

export interface DuplicateClientOfferEntry {
  key: string;
  customerId: string;
  customerName: string;
  serviceLabel: string;
  count: number;
  subscriptionIds: string[];
}

export interface CustomerAuditReport {
  totalActiveCustomers: number;
  duplicateGroups: DuplicateCustomerGroup[];
  duplicateCustomersCount: number;
  missingPhoneCustomers: AuditedCustomerEntry[];
  duplicateClientOffers: DuplicateClientOfferEntry[];
}

const VALID_INTL_PHONE = /^\+[1-9][0-9]{7,14}$/;
const ACTIVE_SUB_STATUSES = new Set(['active', 'due_soon', 'pending_activation', 'planned']);

export function normalizeAuditText(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeAuditNameTokens(name: string | null | undefined): string {
  const norm = normalizeAuditText(name);
  if (!norm) return '';
  return norm.split(' ').filter(Boolean).sort().join(' ');
}

export function normalizeAuditPhone(phone: string | null | undefined): string {
  const cleaned = (phone ?? '').trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('00') && cleaned.length >= 10) {
    return '+' + cleaned.slice(2);
  }
  return cleaned;
}

export function isValidInternationalPhone(phone: string | null | undefined): boolean {
  const norm = normalizeAuditPhone(phone);
  return VALID_INTL_PHONE.test(norm);
}

export function auditCustomers(
  customers: readonly AuditCustomerInput[],
  subscriptions: readonly AuditSubscriptionInput[]
): CustomerAuditReport {
  const activeCustomers = customers.filter((c) => !c.archived_at);

  const subCountsByCustomer = new Map<
    string,
    { active: number; totalCurrent: number }
  >();
  const offerBuckets = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      serviceLabel: string;
      ids: string[];
    }
  >();

  for (const sub of subscriptions) {
    if (sub.state === 'archived' || sub.status === 'archived' || sub.status === 'cancelled') {
      continue;
    }
    const counts = subCountsByCustomer.get(sub.customer_id) ?? { active: 0, totalCurrent: 0 };
    counts.totalCurrent += 1;
    if (ACTIVE_SUB_STATUSES.has(sub.status)) {
      counts.active += 1;
      const serviceKey = normalizeAuditText(sub.historical_label);
      if (serviceKey) {
        const key = `${sub.customer_id}::${serviceKey}`;
        const bucket = offerBuckets.get(key) ?? {
          customerId: sub.customer_id,
          customerName: (sub.customer_name ?? '').trim(),
          serviceLabel: sub.historical_label.trim(),
          ids: [],
        };
        bucket.ids.push(sub.id);
        offerBuckets.set(key, bucket);
      }
    }
    subCountsByCustomer.set(sub.customer_id, counts);
  }

  const customerById = new Map<string, AuditedCustomerEntry>();
  const missingPhoneCustomers: AuditedCustomerEntry[] = [];

  for (const c of activeCustomers) {
    const counts = subCountsByCustomer.get(c.id) ?? { active: 0, totalCurrent: 0 };
    const entry: AuditedCustomerEntry = {
      id: c.id,
      name: (c.name ?? '').trim() || 'Client sans nom',
      phone: (c.phone ?? '').trim(),
      createdAt: c.created_at ?? null,
      activeSubscriptions: counts.active,
      totalCurrentSubscriptions: counts.totalCurrent,
    };
    customerById.set(c.id, entry);
    if (!isValidInternationalPhone(entry.phone)) {
      missingPhoneCustomers.push(entry);
    }
  }

  // Group duplicates by normalized phone first, then by exact/token-sorted normalized name
  const byPhone = new Map<string, AuditedCustomerEntry[]>();
  const byTokenName = new Map<string, AuditedCustomerEntry[]>();

  for (const entry of customerById.values()) {
    const normPhone = normalizeAuditPhone(entry.phone);
    if (normPhone && VALID_INTL_PHONE.test(normPhone)) {
      const list = byPhone.get(normPhone) ?? [];
      list.push(entry);
      byPhone.set(normPhone, list);
    }
    const tokenKey = normalizeAuditNameTokens(entry.name);
    if (tokenKey.length >= 3) {
      const list = byTokenName.get(tokenKey) ?? [];
      list.push(entry);
      byTokenName.set(tokenKey, list);
    }
  }

  const duplicateGroups: DuplicateCustomerGroup[] = [];
  const seenCustomerPairs = new Set<string>();
  const duplicateCustomerIds = new Set<string>();

  const sortGroupMembers = (list: AuditedCustomerEntry[]) =>
    [...list].sort((a, b) => {
      if (b.activeSubscriptions !== a.activeSubscriptions) {
        return b.activeSubscriptions - a.activeSubscriptions;
      }
      if (b.totalCurrentSubscriptions !== a.totalCurrentSubscriptions) {
        return b.totalCurrentSubscriptions - a.totalCurrentSubscriptions;
      }
      return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
    });

  for (const [phone, members] of byPhone.entries()) {
    if (members.length < 2) continue;
    const sorted = sortGroupMembers(members);
    const pairSig = sorted.map((m) => m.id).sort().join('|');
    seenCustomerPairs.add(pairSig);
    for (const m of sorted) duplicateCustomerIds.add(m.id);
    duplicateGroups.push({
      key: `phone::${phone}`,
      reason: 'same_phone',
      reasonLabel: 'Même numéro de téléphone',
      matchValue: phone,
      customers: sorted,
    });
  }

  for (const [tokenKey, members] of byTokenName.entries()) {
    if (members.length < 2) continue;
    const sorted = sortGroupMembers(members);
    const pairSig = sorted.map((m) => m.id).sort().join('|');
    if (seenCustomerPairs.has(pairSig)) continue;
    seenCustomerPairs.add(pairSig);
    for (const m of sorted) duplicateCustomerIds.add(m.id);
    const exactSame = new Set(sorted.map((m) => normalizeAuditText(m.name))).size === 1;
    duplicateGroups.push({
      key: `name::${tokenKey}`,
      reason: exactSame ? 'same_name' : 'similar_name',
      reasonLabel: exactSame ? 'Même nom complet' : 'Nom très proche (ordre inversé)',
      matchValue: sorted[0].name,
      customers: sorted,
    });
  }

  duplicateGroups.sort((a, b) => {
    if (a.reason === 'same_phone' && b.reason !== 'same_phone') return -1;
    if (b.reason === 'same_phone' && a.reason !== 'same_phone') return 1;
    return b.customers.length - a.customers.length;
  });

  missingPhoneCustomers.sort((a, b) => {
    if (b.activeSubscriptions !== a.activeSubscriptions) {
      return b.activeSubscriptions - a.activeSubscriptions;
    }
    return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  });

  const duplicateClientOffers: DuplicateClientOfferEntry[] = [];
  for (const [key, bucket] of offerBuckets.entries()) {
    if (bucket.ids.length < 2) continue;
    const cName = bucket.customerName || customerById.get(bucket.customerId)?.name || 'Client';
    duplicateClientOffers.push({
      key,
      customerId: bucket.customerId,
      customerName: cName,
      serviceLabel: bucket.serviceLabel,
      count: bucket.ids.length,
      subscriptionIds: bucket.ids,
    });
  }
  duplicateClientOffers.sort((a, b) => b.count - a.count);

  return {
    totalActiveCustomers: activeCustomers.length,
    duplicateGroups,
    duplicateCustomersCount: duplicateCustomerIds.size,
    missingPhoneCustomers,
    duplicateClientOffers,
  };
}
