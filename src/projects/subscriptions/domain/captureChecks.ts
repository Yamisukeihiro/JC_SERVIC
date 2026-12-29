import type { SupabaseClient } from '@supabase/supabase-js';
import { sameCustomer, sameService } from './subscriptionCapture.ts';

type Customer = { id: string; name: string; phone: string };
type Subscription = { id: string; status: string; product_id: string | null; historical_label: string };
type Period = { id: string; starts_on: string; ends_on: string; activation_state: string };
export type CheckInput = {
  customer: string; name: string; phone: string; product: string; label: string; start: string; end: string;
};

export type CheckResult = { customers: Customer[]; overlap: boolean; incomplete: boolean };

async function* pages<T extends { id: string }>(client: SupabaseClient, rpc: string, args: object,
  key: 'rows' | 'periods', signal: AbortSignal) {
  let count: number | undefined;
  const seen = new Set<string>();
  do {
    signal.throwIfAborted();
    const { data, error } = await client.rpc(rpc, { ...args, p_offset: seen.size }).abortSignal(signal);
    if (error || !Array.isArray(data?.[key]) || !Number.isSafeInteger(data.count) ||
      (count !== undefined && data.count !== count) || data.count < seen.size ||
      (data.count > seen.size && !data[key].length)) throw Error('Registre incomplet');
    count = data.count;
    for (const row of data[key] as T[]) {
      if (!row?.id || seen.has(row.id) || seen.size >= data.count) throw Error('Registre modifié');
      seen.add(row.id);
      yield row;
    }
  } while (count !== undefined && seen.size < count);
}

// Lecture uniquement, après validation du préremplissage. Limiter les recherches
// aux clients concernés, y compris leurs anciennes périodes et les renouvellements.
export async function checkCapture(client: SupabaseClient, draft: CheckInput, signal: AbortSignal): Promise<CheckResult> {
  const { customer, name, phone, product, label, start, end } = draft;
  const matches = new Map<string, Customer>();
  let incomplete = false;
  if (!customer) {
    for (const query of [name.trim(), phone.trim()].filter(Boolean)) {
      const { data, error } = await client.rpc('jc_find_customers_v2', { p_query: query }).abortSignal(signal);
      if (error || !Array.isArray(data)) throw Error('Recherche indisponible');
      if (data.length >= 50) incomplete = true;
      for (const c of data) if (sameCustomer(name, phone, c.name, c.phone)) matches.set(c.id, c);
    }
  }
  const customers = [...matches.values()];
  if (customers.length > 5) return { customers, overlap: false, incomplete: true };
  if (label && start && end) {
    for (const id of customer ? [customer] : matches.keys()) {
      const args = { p_query: '', p_status: 'all', p_customer: id };
      for await (const sub of pages<Subscription>(client, 'jc_list_subscriptions_v2', args, 'rows', signal)) {
        if (['cancelled', 'archived', 'trash'].includes(sub.status) ||
          !sameService(product, label, sub.product_id, sub.historical_label)) continue;
        for await (const p of pages<Period>(client, 'jc_subscription_detail_v2', { p_subscription: sub.id }, 'periods', signal)) {
          if (p.activation_state !== 'cancelled' && p.starts_on < end && p.ends_on > start) {
            return { customers, overlap: true, incomplete };
          }
        }
      }
    }
  }
  return { customers, overlap: false, incomplete };
}
