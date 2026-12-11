import type {SupabaseClient} from '@supabase/supabase-js';
import {SERVICES_DATA} from '../data/services.ts';
import {durationOptions,unitPriceFor} from '../domain/catalogue.ts';
import {nextMonth} from '../projects/subscriptions/domain/localManager.ts';
import {
  DEMO_STATE_KEY,
  getDemoAuthState,
  getDemoRole,
  setDemoAuthState,
  setDemoRole,
} from './demoMode.ts';
import {
  DEMO_ACTOR_OPERATOR,
  DEMO_ACTOR_OWNER,
  createDemoDatabase,
  shiftUtcDays,
  utcToday,
  type DemoDatabase,
  type DemoDirectRequest,
  type DemoOrderItem,
  type DemoV2Period,
  type DemoV2Subscription,
} from './demoSeed.ts';
import type {DirectMethod} from '../projects/payments/domain/paymentLink.ts';
import type {ExpenseCategory} from '../projects/finance/domain/finance.ts';
import type {Candidate} from '../projects/catalogue/domain/catalogueCandidate.ts';

type RpcResponse<T = unknown> = {data: T; error: {message: string; code?: string} | null; count?: number | null};

const MONTHS_BY_LABEL: Record<string, number> = {
  '1 mois': 1,
  '3 mois (-5%)': 3,
  '6 mois (-10%)': 6,
  '1 an (365 jours)': 12,
  '2 ans (Remise)': 24,
};

const ok = <T>(data: T, count?: number | null): RpcResponse<T> =>
  count === undefined ? {data, error: null} : {data, error: null, count};

const fail = (message: string, code?: string): RpcResponse<null> => ({
  data: null,
  error: code ? {message, code} : {message},
});

let memoryDb: DemoDatabase | null = null;

function hasSessionStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined';
  } catch {
    return false;
  }
}

export function loadDemoDb(today = utcToday()): DemoDatabase {
  if (hasSessionStorage()) {
    try {
      const raw = window.sessionStorage.getItem(DEMO_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoDatabase;
        if (parsed && typeof parsed.seedDate === 'string' && Array.isArray(parsed.customers)) {
          memoryDb = parsed;
          return parsed;
        }
      }
    } catch {
      // Fall through to seed
    }
  }
  if (!memoryDb) {
    memoryDb = createDemoDatabase(today);
    saveDemoDb(memoryDb);
  }
  return memoryDb;
}

export function saveDemoDb(db: DemoDatabase): void {
  memoryDb = db;
  if (hasSessionStorage()) {
    try {
      window.sessionStorage.setItem(DEMO_STATE_KEY, JSON.stringify(db));
    } catch {
      // Ignore storage quota issues in demo mode
    }
  }
}

export function resetDemoDb(today = utcToday()): DemoDatabase {
  const fresh = createDemoDatabase(today);
  saveDemoDb(fresh);
  return fresh;
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getNestedValue(row: Record<string, unknown>, path: string): unknown {
  const parts = path.split('.');
  let cur: unknown = row;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function matchIlike(value: unknown, pattern: string): boolean {
  if (typeof value !== 'string') return false;
  // Convert SQL ILIKE %...% pattern with backslash escapes into regex
  let regexStr = '^';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length) {
      regexStr += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    } else if (ch === '%') {
      regexStr += '.*';
    } else if (ch === '_') {
      regexStr += '.';
    } else {
      regexStr += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  regexStr += '$';
  return new RegExp(regexStr, 'i').test(value);
}

function computeV2Status(sub: DemoV2Subscription, today: string): {
  status: string;
  displayed: DemoV2Period | null;
  latest: DemoV2Period | null;
} {
  const periods = [...sub.periods].sort((a, b) => a.ends_on.localeCompare(b.ends_on));
  const latest = periods.at(-1) ?? null;
  const activePeriods = periods.filter((p) => p.activation_state !== 'cancelled');
  const current =
    activePeriods.find((p) => p.starts_on <= today && p.ends_on > today) ??
    activePeriods.at(-1) ??
    latest;
  if (sub.state === 'archived') return {status: 'archived', displayed: current, latest};
  if (sub.state === 'suspended') return {status: 'suspended', displayed: current, latest};
  if (sub.state === 'cancelled') return {status: 'cancelled', displayed: current, latest};
  if (!current) return {status: 'draft', displayed: null, latest};
  if (current.activation_state === 'pending' && current.ends_on > today) {
    return {status: 'pending_activation', displayed: current, latest};
  }
  if (current.ends_on <= today) return {status: 'expired', displayed: current, latest};
  if (current.starts_on > today) return {status: 'planned', displayed: current, latest};
  const week = shiftUtcDays(today, 7);
  if (current.ends_on <= week) return {status: 'due_soon', displayed: current, latest};
  return {status: 'active', displayed: current, latest};
}

function appendAudit(db: DemoDatabase, action: string, entityId: string): void {
  db.audit.unshift({
    id: makeUuid(),
    actor: getDemoRole() === 'owner' ? DEMO_ACTOR_OWNER : DEMO_ACTOR_OPERATOR,
    action,
    entity_id: entityId,
    created_at: new Date().toISOString(),
  });
}

function orderPaidAmount(db: DemoDatabase, orderId: string): number {
  return db.payments.filter((p) => p.order_id === orderId).reduce((sum, p) => sum + p.amount, 0);
}

function buildTableRows(db: DemoDatabase, table: string): Record<string, unknown>[] {
  if (table === 'jc_customers') {
    return db.customers.map((c) => ({...c}));
  }
  if (table === 'jc_products') {
    return db.products.map((p) => ({...p}));
  }
  if (table === 'jc_prices') {
    return db.prices.map((p) => ({...p}));
  }
  if (table === 'jc_orders') {
    return db.orders.map((o) => {
      const cust = db.customers.find((c) => c.id === o.customer_id);
      return {
        ...o,
        jc_customers: cust ? {name: cust.name, phone: cust.phone} : null,
      };
    });
  }
  if (table === 'jc_order_items') {
    return db.orderItems.map((item) => {
      const order = db.orders.find((o) => o.id === item.order_id);
      const cust = order ? db.customers.find((c) => c.id === order.customer_id) : null;
      const subs = db.storeSubscriptions
        .filter((s) => s.order_item_id === item.id)
        .map((s) => ({unit_number: s.unit_number}));
      return {
        ...item,
        jc_orders: order
          ? {
              status: order.status,
              customer_id: order.customer_id,
              jc_customers: cust ? {name: cust.name, phone: cust.phone} : null,
            }
          : null,
        jc_subscriptions: subs,
      };
    });
  }
  if (table === 'jc_payments') {
    return db.payments.map((p) => ({...p}));
  }
  if (table === 'jc_subscriptions') {
    return db.storeSubscriptions.map((sub) => {
      const item = db.orderItems.find((i) => i.id === sub.order_item_id);
      const order = item ? db.orders.find((o) => o.id === item.order_id) : null;
      const cust = order ? db.customers.find((c) => c.id === order.customer_id) : null;
      return {
        ...sub,
        jc_order_items: item
          ? {
              product_id: item.product_id,
              product_name: item.product_name,
              duration: item.duration,
              months: item.months,
              order_id: item.order_id,
              jc_orders: order
                ? {
                    customer_id: order.customer_id,
                    jc_customers: cust ? {name: cust.name, phone: cust.phone} : null,
                  }
                : null,
            }
          : null,
      };
    });
  }
  if (table === 'jc_audit') {
    return db.audit.map((a) => ({...a}));
  }
  return [];
}

function makeQueryBuilder(db: DemoDatabase, table: string) {
  let wantCount = false;
  const filters: Array<(row: Record<string, unknown>) => boolean> = [];
  const orders: Array<{col: string; ascending: boolean}> = [];
  let rangeStart: number | null = null;
  let rangeEnd: number | null = null;
  let limitCount: number | null = null;
  let mode: 'many' | 'single' | 'maybeSingle' = 'many';

  const execute = async (): Promise<RpcResponse<unknown>> => {
    const freshDb = loadDemoDb();
    let rows = buildTableRows(freshDb, table);
    for (const f of filters) {
      rows = rows.filter(f);
    }
    const totalCount = rows.length;
    if (orders.length > 0) {
      rows.sort((a, b) => {
        for (const ord of orders) {
          const av = getNestedValue(a, ord.col);
          const bv = getNestedValue(b, ord.col);
          if (av === bv) continue;
          if (av === null || av === undefined) return ord.ascending ? 1 : -1;
          if (bv === null || bv === undefined) return ord.ascending ? -1 : 1;
          const cmp =
            typeof av === 'number' && typeof bv === 'number'
              ? av - bv
              : String(av).localeCompare(String(bv));
          if (cmp !== 0) return ord.ascending ? cmp : -cmp;
        }
        return 0;
      });
    }
    if (rangeStart !== null && rangeEnd !== null) {
      rows = rows.slice(rangeStart, rangeEnd + 1);
    } else if (limitCount !== null) {
      rows = rows.slice(0, limitCount);
    }
    if (mode === 'single') {
      if (rows.length !== 1) return fail('Row not found');
      return ok(rows[0], wantCount ? totalCount : null);
    }
    if (mode === 'maybeSingle') {
      return ok(rows[0] ?? null, wantCount ? totalCount : null);
    }
    return ok(rows, wantCount ? totalCount : null);
  };

  const builder: Record<string, unknown> = {
    select(_columns?: string, opts?: {count?: 'exact'}) {
      if (opts?.count === 'exact') wantCount = true;
      return builder;
    },
    eq(col: string, val: unknown) {
      filters.push((r) => getNestedValue(r, col) === val);
      return builder;
    },
    neq(col: string, val: unknown) {
      filters.push((r) => getNestedValue(r, col) !== val);
      return builder;
    },
    in(col: string, vals: unknown[]) {
      filters.push((r) => vals.includes(getNestedValue(r, col)));
      return builder;
    },
    is(col: string, val: unknown) {
      filters.push((r) => (getNestedValue(r, col) ?? null) === val);
      return builder;
    },
    not(col: string, op: string, val: unknown) {
      if (op === 'is') {
        filters.push((r) => (getNestedValue(r, col) ?? null) !== val);
      } else if (op === 'eq') {
        filters.push((r) => getNestedValue(r, col) !== val);
      }
      return builder;
    },
    gt(col: string, val: unknown) {
      filters.push((r) => {
        const v = getNestedValue(r, col);
        return v !== null && v !== undefined && String(v) > String(val);
      });
      return builder;
    },
    lte(col: string, val: unknown) {
      filters.push((r) => {
        const v = getNestedValue(r, col);
        return v !== null && v !== undefined && String(v) <= String(val);
      });
      return builder;
    },
    ilike(col: string, pattern: string) {
      filters.push((r) => matchIlike(getNestedValue(r, col), pattern));
      return builder;
    },
    order(col: string, opts?: {ascending?: boolean}) {
      orders.push({col, ascending: opts?.ascending !== false});
      return builder;
    },
    range(from: number, to: number) {
      rangeStart = from;
      rangeEnd = to;
      return builder;
    },
    limit(n: number) {
      limitCount = n;
      return builder;
    },
    single() {
      mode = 'single';
      return builder;
    },
    maybeSingle() {
      mode = 'maybeSingle';
      return builder;
    },
    abortSignal(_signal: AbortSignal) {
      return builder;
    },
    then(onFulfilled: (v: RpcResponse<unknown>) => unknown, onRejected?: (e: unknown) => unknown) {
      return execute().then(onFulfilled, onRejected);
    },
    catch(onRejected: (e: unknown) => unknown) {
      return execute().catch(onRejected);
    },
    finally(onFinally: () => void) {
      return execute().finally(onFinally);
    },
  };
  void db;
  return builder;
}

function handleRpc(fn: string, args: Record<string, unknown> = {}): RpcResponse<unknown> {
  const db = loadDemoDb();
  const today = utcToday();
  const week = shiftUtcDays(today, 7);
  const role = getDemoAuthState() === 'denied' ? null : getDemoRole();
  const isOwner = role === 'owner';

  switch (fn) {
    case 'jc_my_role':
      return ok(role);

    case 'jc_dashboard': {
      if (!role) return fail('Access denied');
      const monthPrefix = today.slice(0, 7);
      const receivedAllTime = db.payments.reduce((s, p) => s + p.amount, 0);
      const receivedThisMonth = db.payments
        .filter((p) => p.verified_at.startsWith(monthPrefix))
        .reduce((s, p) => s + p.amount, 0);
      const pendingCount = db.orders.filter((o) => o.status === 'pending' || o.status === 'confirmed').length;
      const outstandingConfirmed = db.orders
        .filter((o) => o.status === 'confirmed')
        .reduce((s, o) => s + Math.max(0, o.total - orderPaidAmount(db, o.id)), 0);
      const customerCount = db.customers.filter((c) => !c.archived_at).length;
      const activeSubs = db.storeSubscriptions.filter((s) => s.starts_on <= today && s.expires_on > today);
      const dueWithin7Days = activeSubs.filter((s) => s.expires_on <= week).length;
      const expiredCount = db.storeSubscriptions.filter((s) => s.expires_on <= today).length;
      return ok({
        role,
        today,
        receivedThisMonth: Math.min(receivedThisMonth, receivedAllTime),
        receivedAllTime,
        pendingCount,
        outstandingConfirmed,
        customerCount,
        activeSubscriptions: activeSubs.length,
        dueWithin7Days,
        expiredCount,
      });
    }

    case 'jc_dashboard_v2': {
      if (!isOwner) return fail('Access denied');
      const openSubs = db.v2Subscriptions.filter((s) => s.state !== 'archived');
      const statuses = openSubs.map((s) => ({sub: s, info: computeV2Status(s, today)}));
      const activeCount = statuses.filter((x) => x.info.status === 'active' || x.info.status === 'due_soon').length;
      const dueSoonCount = statuses.filter((x) => x.info.status === 'due_soon').length;
      const expiredCount = statuses.filter((x) => x.info.status === 'expired').length;
      const pendingActCount = statuses.filter((x) => x.info.status === 'pending_activation').length;
      const plannedCount = statuses.filter((x) => x.info.status === 'planned').length;
      const otherCount = openSubs.length - (activeCount + expiredCount + pendingActCount + plannedCount);
      const distinctCustomers = new Set(openSubs.map((s) => s.customer_id)).size;

      const d1 = shiftUtcDays(today, 1);
      const d3 = shiftUtcDays(today, 3);
      const d7 = shiftUtcDays(today, 7);
      const activeOpen = statuses.filter((x) => x.info.status === 'active' || x.info.status === 'due_soon');
      const within1 = activeOpen.filter((x) => x.info.displayed && x.info.displayed.ends_on <= d1).length;
      const within3 = activeOpen.filter((x) => x.info.displayed && x.info.displayed.ends_on <= d3).length;
      const within7 = activeOpen.filter((x) => x.info.displayed && x.info.displayed.ends_on <= d7).length;

      const storeVerified = db.payments.reduce((s, p) => s + p.amount, 0);
      const manualVerified = db.v2Receipts
        .filter((r) => !r.store && !r.correction)
        .reduce((s, r) => s + r.amount_xof, 0);
      const validAllocs = db.v2Allocations.filter((a) => {
        if (a.reversal) return false;
        const r = db.v2Receipts.find((x) => x.id === a.receipt_id);
        return !!r && !r.correction;
      });
      const storeAllocated = validAllocs
        .filter((a) => db.v2Receipts.find((x) => x.id === a.receipt_id)?.store)
        .reduce((s, a) => s + a.amount_xof, 0);
      const manualAllocated = validAllocs
        .filter((a) => !db.v2Receipts.find((x) => x.id === a.receipt_id)?.store)
        .reduce((s, a) => s + a.amount_xof, 0);
      const storeRefunded = db.v2Receipts.filter((r) => r.store).reduce((s, r) => s + r.refunded, 0);
      const manualRefunded = db.v2Receipts.filter((r) => !r.store).reduce((s, r) => s + r.refunded, 0);
      const allPeriods = openSubs.flatMap((s) => s.periods);
      const unknownPricePeriods = allPeriods.filter((p) => p.agreed_price_xof === null).length;
      const allocatedPeriodIds = new Set(validAllocs.map((a) => a.period_id));
      const unallocatedPeriods = allPeriods.filter((p) => !allocatedPeriodIds.has(p.id)).length;

      return ok({
        today,
        counts: {
          total: openSubs.length,
          customers: distinctCustomers,
          active: activeCount,
          due_soon: dueSoonCount,
          expired: expiredCount,
          pending_activation: pendingActCount,
          planned: plannedCount,
          other: Math.max(0, otherCount),
        },
        upcoming: {
          within_one_day: within1,
          within_three_days: within3,
          within_seven_days: within7,
        },
        finance: {
          store_verified: storeVerified,
          manual_verified: manualVerified,
          store_allocated: storeAllocated,
          manual_allocated: manualAllocated,
          unknown_price_periods: unknownPricePeriods,
          unallocated_periods: unallocatedPeriods,
          manual_refunded: manualRefunded,
          store_refunded: storeRefunded,
          reference_conflicts: 0,
        },
      });
    }

    case 'jc_submit_operation': {
      if (!role) return fail('Access denied');
      const reqId = String(args.p_request ?? '');
      if (reqId && db.processedRequests[reqId]) return ok(db.processedRequests[reqId]);
      const action = String(args.p_action ?? '');
      const payload = (args.p_payload ?? {}) as Record<string, unknown>;
      if (action === 'customer') {
        const name = String(payload.name ?? '').trim();
        const phone = String(payload.phone ?? '').trim();
        if (!name || !phone) return fail('Invalid customer');
        const id = makeUuid();
        db.customers.unshift({id, name, phone, archived_at: null, created_at: new Date().toISOString()});
        appendAudit(db, 'customer.created', id);
        if (reqId) db.processedRequests[reqId] = id;
        saveDemoDb(db);
        return ok(id);
      }
      if (action === 'order') {
        const customerId = String(payload.customer_id ?? '');
        const items = Array.isArray(payload.items) ? (payload.items as Array<{product_id: string; duration: string; quantity: number}>) : [];
        if (!customerId || !items.length) return fail('Invalid order');
        const orderId = makeUuid();
        let total = 0;
        const createdItems: DemoOrderItem[] = [];
        for (const line of items) {
          const prod = db.products.find((p) => p.id === line.product_id && p.active && p.availability !== 'unavailable');
          const price = db.prices.find((p) => p.product_id === line.product_id && p.duration === line.duration && p.active);
          if (!prod || !price) return fail('Unavailable item');
          const qty = Number(line.quantity);
          const lineTotal = price.unit_price * qty;
          total += lineTotal;
          createdItems.push({
            id: makeUuid(),
            order_id: orderId,
            product_id: prod.id,
            product_name: prod.name,
            duration: price.duration,
            months: price.months,
            quantity: qty,
            unit_price: price.unit_price,
            line_total: lineTotal,
          });
        }
        db.orders.unshift({id: orderId, customer_id: customerId, status: 'pending', total, created_at: new Date().toISOString()});
        db.orderItems.push(...createdItems);
        appendAudit(db, 'order.created', orderId);
        if (reqId) db.processedRequests[reqId] = orderId;
        saveDemoDb(db);
        return ok(orderId);
      }
      if (action === 'renewal') {
        const subId = String(payload.subscription_id ?? '');
        const sub = db.storeSubscriptions.find((s) => s.id === subId);
        const origItem = sub ? db.orderItems.find((i) => i.id === sub.order_item_id) : null;
        const origOrder = origItem ? db.orders.find((o) => o.id === origItem.order_id) : null;
        if (!sub || !origItem || !origOrder) return fail('Subscription not found');
        const price = db.prices.find((p) => p.product_id === origItem.product_id && p.duration === origItem.duration && p.active);
        if (!price) return fail('Price unavailable');
        const orderId = makeUuid();
        db.orders.unshift({
          id: orderId,
          customer_id: origOrder.customer_id,
          status: 'pending',
          total: price.unit_price,
          created_at: new Date().toISOString(),
        });
        db.orderItems.push({
          id: makeUuid(),
          order_id: orderId,
          product_id: origItem.product_id,
          product_name: origItem.product_name,
          duration: price.duration,
          months: price.months,
          quantity: 1,
          unit_price: price.unit_price,
          line_total: price.unit_price,
        });
        sub.renewed_by_order_id = orderId;
        appendAudit(db, 'subscription.renewal_order_created', orderId);
        if (reqId) db.processedRequests[reqId] = orderId;
        saveDemoDb(db);
        return ok(orderId);
      }
      return fail('Unknown operation');
    }

    case 'jc_set_order_status': {
      if (!role) return fail('Access denied');
      const orderId = String(args.p_order ?? '');
      const status = String(args.p_status ?? '') as 'pending' | 'confirmed' | 'fulfilled' | 'cancelled';
      const order = db.orders.find((o) => o.id === orderId);
      if (!order) return fail('Order not found');
      order.status = status;
      appendAudit(db, 'order.' + status, orderId);
      saveDemoDb(db);
      return ok(orderId);
    }

    case 'jc_record_payment': {
      if (!isOwner) return fail('Access denied');
      const orderId = String(args.p_order ?? '');
      const amount = Number(args.p_amount);
      const method = String(args.p_method ?? 'wave');
      const reference = String(args.p_reference ?? '').trim();
      const order = db.orders.find((o) => o.id === orderId && o.status === 'confirmed');
      if (!order || !Number.isSafeInteger(amount) || amount <= 0 || !reference) return fail('Invalid payment');
      const rem = order.total - orderPaidAmount(db, order.id);
      if (amount > rem) return fail('Amount exceeds balance');
      const id = makeUuid();
      db.payments.unshift({id, order_id: order.id, amount, method, reference, verified_at: new Date().toISOString()});
      appendAudit(db, 'payment.manually_verified', id);
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_activate_subscription': {
      if (!role) return fail('Access denied');
      const itemId = String(args.p_item ?? '');
      const unit = Number(args.p_unit);
      const start = String(args.p_start ?? today);
      const item = db.orderItems.find((i) => i.id === itemId);
      if (!item || !item.months) return fail('Invalid item');
      if (db.storeSubscriptions.some((s) => s.order_item_id === itemId && s.unit_number === unit)) {
        return fail('Unit already active');
      }
      const id = makeUuid();
      db.storeSubscriptions.push({
        id,
        order_item_id: itemId,
        unit_number: unit,
        starts_on: start,
        expires_on: nextMonth(start, item.months),
      });
      appendAudit(db, 'subscription.activated', id);
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_archive_customer_v2': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? '');
      const cust = db.customers.find((c) => c.id === id);
      if (!cust) return fail('Not found');
      if (db.v2Subscriptions.some((s) => s.customer_id === id && s.state !== 'archived')) {
        return fail('Archive subscriptions first');
      }
      if (db.orders.some((o) => o.customer_id === id)) {
        return fail('Store history prevents customer archive');
      }
      cust.archived_at = new Date().toISOString();
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_restore_customer_v2': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? '');
      const cust = db.customers.find((c) => c.id === id);
      if (!cust) return fail('Not found');
      cust.archived_at = null;
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_list_subscriptions_v2': {
      if (!isOwner) return fail('Access denied');
      const query = String(args.p_query ?? '').trim().toLowerCase();
      const statusFilter = String(args.p_status ?? 'all');
      const offset = Number(args.p_offset ?? 0);
      const customerId = args.p_customer ? String(args.p_customer) : null;
      const mapped = db.v2Subscriptions
        .map((sub) => {
          const cust = db.customers.find((c) => c.id === sub.customer_id);
          const {status, displayed, latest} = computeV2Status(sub, today);
          return {
            id: sub.id,
            source: sub.source,
            state: sub.state,
            historical_label: sub.historical_label,
            customer_id: sub.customer_id,
            customer_name: cust?.name ?? 'Client',
            phone: cust?.phone ?? '',
            status,
            period_id: displayed?.id ?? null,
            starts_on: displayed?.starts_on ?? null,
            ends_on: displayed?.ends_on ?? null,
            activation_state: displayed?.activation_state ?? null,
            latest_period_id: latest?.id ?? null,
            latest_ends_on: latest?.ends_on ?? null,
            latest_activation_state: latest?.activation_state ?? null,
            product_id: latest?.product_id ?? displayed?.product_id ?? null,
            formula_label: latest?.formula_label ?? null,
            displayed_formula_label: displayed?.formula_label ?? null,
            latest_catalogue_price: latest?.catalogue_price ?? null,
            catalogue_price: displayed?.catalogue_price ?? null,
          };
        })
        .filter((row) => {
          if (customerId && row.customer_id !== customerId) return false;
          if (statusFilter === 'all') {
            if (row.state === 'archived') return false;
          } else if (statusFilter === 'active') {
            if (row.status !== 'active' && row.status !== 'due_soon') return false;
          } else if (row.status !== statusFilter) {
            return false;
          }
          if (query) {
            const hay = `${row.customer_name} ${row.historical_label} ${row.phone}`.toLowerCase();
            if (!hay.includes(query)) return false;
          }
          return true;
        });
      return ok({
        today,
        count: mapped.length,
        rows: mapped.slice(offset, offset + 30),
      });
    }

    case 'jc_find_customers_v2': {
      if (!isOwner) return fail('Access denied');
      const q = String(args.p_query ?? '').trim().toLowerCase();
      const rows = db.customers
        .filter((c) => !c.archived_at)
        .filter((c) => !q || `${c.name} ${c.phone}`.toLowerCase().includes(q))
        .slice(0, 50)
        .map((c) => ({id: c.id, name: c.name, phone: c.phone}));
      return ok(rows);
    }

    case 'jc_create_customer_v2': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? makeUuid());
      const name = String(args.p_name ?? '').trim();
      const phone = args.p_phone ? String(args.p_phone).trim() : '';
      if (!name) return fail('Name required');
      if (!db.customers.some((c) => c.id === id)) {
        db.customers.unshift({id, name, phone, archived_at: null, created_at: new Date().toISOString()});
        appendAudit(db, 'customer.created', id);
        saveDemoDb(db);
      }
      return ok(id);
    }

    case 'jc_subscription_detail_v2': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_subscription ?? '');
      const offset = Number(args.p_offset ?? 0);
      const sub = db.v2Subscriptions.find((s) => s.id === id);
      if (!sub) return fail('Not found');
      const cust = db.customers.find((c) => c.id === sub.customer_id);
      const periods = [...sub.periods].sort((a, b) => b.starts_on.localeCompare(a.starts_on));
      const custSubCount = db.v2Subscriptions.filter(
        (s) => s.customer_id === sub.customer_id && s.state !== 'archived',
      ).length;
      return ok({
        id: sub.id,
        customer: {id: sub.customer_id, name: cust?.name ?? 'Client', phone: cust?.phone ?? ''},
        label: sub.historical_label,
        source: sub.source,
        state: sub.state,
        note: sub.note,
        assigned_email: sub.assigned_email,
        count: periods.length,
        customer_subscription_count: custSubCount,
        periods: periods.slice(offset, offset + 20),
        events: [...sub.events].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)).slice(0, 20),
      });
    }

    case 'jc_create_manual_v2': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? makeUuid());
      const periodId = String(args.p_period ?? makeUuid());
      const customerId = String(args.p_customer ?? '');
      const label = String(args.p_label ?? '').trim();
      const start = String(args.p_start ?? today);
      const end = String(args.p_end ?? '');
      if (!customerId || !label || !end) return fail('Invalid subscription');
      if (!db.v2Subscriptions.some((s) => s.id === id)) {
        db.v2Subscriptions.unshift({
          id,
          source: 'manual',
          state: 'open',
          historical_label: label,
          customer_id: customerId,
          note: '',
          assigned_email: '',
          periods: [
            {
              id: periodId,
              starts_on: start,
              ends_on: end,
              activation_state: 'pending',
              activated_at: null,
              previous_period_id: null,
              agreed_price_xof: null,
              product_id: null,
              formula_label: null,
              catalogue_price: null,
              formula_version: null,
            },
          ],
          events: [{id: makeUuid(), kind: 'created', occurred_at: new Date().toISOString()}],
        });
        saveDemoDb(db);
      }
      return ok(id);
    }

    case 'jc_renew_manual_v2': {
      if (!isOwner) return fail('Access denied');
      const subId = String(args.p_subscription ?? '');
      const periodId = String(args.p_period ?? makeUuid());
      const previous = args.p_previous ? String(args.p_previous) : null;
      const start = String(args.p_start ?? today);
      const end = String(args.p_end ?? '');
      const sub = db.v2Subscriptions.find((s) => s.id === subId);
      if (!sub || !end) return fail('Not found');
      if (!sub.periods.some((p) => p.id === periodId)) {
        sub.periods.push({
          id: periodId,
          starts_on: start,
          ends_on: end,
          activation_state: 'pending',
          activated_at: null,
          previous_period_id: previous,
          agreed_price_xof: null,
          product_id: null,
          formula_label: null,
          catalogue_price: null,
          formula_version: null,
        });
        sub.events.unshift({id: makeUuid(), kind: 'renewed', occurred_at: new Date().toISOString()});
        saveDemoDb(db);
      }
      return ok(periodId);
    }

    case 'jc_save_catalogue_period_v2': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? makeUuid());
      const periodId = String(args.p_period ?? makeUuid());
      const customerId = String(args.p_customer ?? '');
      const productId = String(args.p_product ?? '');
      const duration = String(args.p_duration ?? '');
      const expectedPrice = Number(args.p_expected_price);
      const start = String(args.p_start ?? today);
      const end = String(args.p_end ?? '');
      const previous = args.p_previous ? String(args.p_previous) : null;
      const prod = db.products.find((p) => p.id === productId);
      if (!prod || !end) return fail('Invalid catalogue period');

      const existing = db.v2Subscriptions.find((s) => s.id === id);
      const newPeriod: DemoV2Period = {
        id: periodId,
        starts_on: start,
        ends_on: end,
        activation_state: 'pending',
        activated_at: null,
        previous_period_id: previous,
        agreed_price_xof: null,
        product_id: productId,
        formula_label: duration,
        catalogue_price: expectedPrice,
        formula_version: 1,
      };
      if (existing) {
        if (!existing.periods.some((p) => p.id === periodId)) {
          existing.periods.push(newPeriod);
          existing.events.unshift({id: makeUuid(), kind: 'renewed', occurred_at: new Date().toISOString()});
          saveDemoDb(db);
        }
        return ok(periodId);
      }
      db.v2Subscriptions.unshift({
        id,
        source: 'manual',
        state: 'open',
        historical_label: `${prod.name} — ${duration}`,
        customer_id: customerId,
        note: '',
        assigned_email: '',
        periods: [newPeriod],
        events: [{id: makeUuid(), kind: 'created', occurred_at: new Date().toISOString()}],
      });
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_activate_period_v2': {
      if (!isOwner) return fail('Access denied');
      const periodId = String(args.p_period ?? '');
      for (const sub of db.v2Subscriptions) {
        const period = sub.periods.find((p) => p.id === periodId);
        if (period) {
          period.activation_state = 'activated';
          period.activated_at = new Date().toISOString();
          sub.events.unshift({id: makeUuid(), kind: 'activated', occurred_at: new Date().toISOString()});
          saveDemoDb(db);
          return ok(periodId);
        }
      }
      return fail('Period not found');
    }

    case 'jc_archive_subscription_v2': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? '');
      const sub = db.v2Subscriptions.find((s) => s.id === id);
      if (!sub) return fail('Not found');
      sub.state = 'archived';
      sub.events.unshift({id: makeUuid(), kind: 'archived', occurred_at: new Date().toISOString()});
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_period_finance_v2': {
      if (!isOwner) return fail('Access denied');
      const periodId = String(args.p_period ?? '');
      const ownerSub = db.v2Subscriptions.find((s) => s.periods.some((p) => p.id === periodId));
      if (!ownerSub) return fail('Period not found');
      const isStore = ownerSub.source === 'store';
      const allocs = db.v2Allocations.filter((a) => a.period_id === periodId);
      const receipts = allocs
        .map((a) => {
          const rec = db.v2Receipts.find((r) => r.id === a.receipt_id);
          if (!rec) return null;
          return {
            id: rec.id,
            reference: rec.reference,
            method: rec.method,
            amount_xof: a.amount_xof,
            store: rec.store,
            correction: rec.correction,
            allocation_id: a.id,
            reversal: a.reversal,
            refunded: rec.refunded,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      const allocated = receipts
        .filter((r) => !r.correction && !r.reversal)
        .reduce((s, r) => s + r.amount_xof, 0);

      const remainingFor = (recId: string, total: number, refunded: number) => {
        const used = db.v2Allocations
          .filter((a) => a.receipt_id === recId && !a.reversal)
          .reduce((s, a) => s + a.amount_xof, 0);
        return Math.max(0, total - used - refunded);
      };

      const store_receipts = db.v2Receipts
        .filter((r) => r.store && !r.correction)
        .map((r) => ({
          id: r.id,
          reference: r.reference,
          amount: r.amount_xof,
          method: r.method,
          remaining: remainingFor(r.id, r.amount_xof, r.refunded),
        }))
        .filter((r) => r.remaining > 0);

      const manual_receipts = db.v2Receipts
        .filter((r) => !r.store && !r.correction)
        .map((r) => ({
          id: r.id,
          reference: r.reference,
          amount: r.amount_xof,
          method: r.method,
          remaining: remainingFor(r.id, r.amount_xof, r.refunded),
        }))
        .filter((r) => r.remaining > 0);

      return ok({period: periodId, store: isStore, allocated, receipts, store_receipts, manual_receipts});
    }

    case 'jc_record_receipt_v2': {
      if (!isOwner) return fail('Access denied');
      const periodId = String(args.p_period ?? '');
      const allocate = Number(args.p_allocate);
      const storeId = args.p_store ? String(args.p_store) : null;
      const reqId = String(args.p_id ?? makeUuid());
      if (!periodId || !Number.isSafeInteger(allocate) || allocate <= 0) return fail('Invalid allocation');
      let receiptId = storeId ?? reqId;
      if (!storeId && !db.v2Receipts.some((r) => r.id === receiptId)) {
        const amount = Number(args.p_amount);
        const method = String(args.p_method ?? 'wave');
        const reference = String(args.p_reference ?? '').trim();
        if (!Number.isSafeInteger(amount) || amount < allocate || reference.length < 3) return fail('Invalid receipt');
        db.v2Receipts.push({
          id: receiptId,
          reference,
          method,
          amount_xof: amount,
          store: false,
          correction: null,
          refunded: 0,
        });
      }
      const allocId = makeUuid();
      db.v2Allocations.push({id: allocId, period_id: periodId, receipt_id: receiptId, amount_xof: allocate, reversal: null});
      saveDemoDb(db);
      return ok(allocId);
    }

    case 'jc_reverse_allocation_v2': {
      if (!isOwner) return fail('Access denied');
      const allocId = String(args.p_allocation ?? '');
      const reason = String(args.p_reason ?? '').trim();
      const alloc = db.v2Allocations.find((a) => a.id === allocId);
      if (!alloc || reason.length < 3) return fail('Not found');
      alloc.reversal = reason;
      saveDemoDb(db);
      return ok(allocId);
    }

    case 'jc_record_refund_v2': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? makeUuid());
      const eventId = String(args.p_event ?? '');
      const amount = Number(args.p_amount);
      const rec = db.v2Receipts.find((r) => r.id === eventId);
      if (!rec || !Number.isSafeInteger(amount) || amount <= 0) return fail('Invalid refund');
      const used = db.v2Allocations
        .filter((a) => a.receipt_id === rec.id && !a.reversal)
        .reduce((s, a) => s + a.amount_xof, 0);
      if (amount > rec.amount_xof - used - rec.refunded) return fail('Exceeds unallocated balance');
      rec.refunded += amount;
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_correct_receipt_v2': {
      if (!isOwner) return fail('Access denied');
      const eventId = String(args.p_event ?? '');
      const reason = String(args.p_reason ?? '').trim();
      const rec = db.v2Receipts.find((r) => r.id === eventId && !r.store);
      if (!rec || reason.length < 3) return fail('Not found');
      rec.correction = reason;
      saveDemoDb(db);
      return ok(eventId);
    }

    case 'jc_subscription_register': {
      if (!isOwner) return fail('Access denied');
      const query = String(args.p_query ?? '').trim().toLowerCase();
      const filter = String(args.p_filter ?? 'all');
      const offset = Number(args.p_offset ?? 0);
      const activeRows = db.registerRows.filter((r) => !r.archived);
      const expired = activeRows.filter((r) => r.expires_on <= today).length;
      const due = activeRows.filter((r) => r.starts_on <= today && r.expires_on > today && r.expires_on <= week).length;
      const filtered = db.registerRows.filter((r) => {
        if (filter === 'archived') {
          if (!r.archived) return false;
        } else {
          if (r.archived) return false;
          if (filter === 'expired' && r.expires_on > today) return false;
          if (filter === 'due' && !(r.starts_on <= today && r.expires_on > today && r.expires_on <= week)) return false;
          if (filter === 'active' && !(r.starts_on <= today && r.expires_on > today)) return false;
          if (filter === 'planned' && r.starts_on <= today) return false;
        }
        if (query) {
          const hay = `${r.last_name} ${r.first_name} ${r.service} ${r.phone} ${r.assigned_email}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      });
      return ok({
        today,
        count: filtered.length,
        expired,
        due,
        rows: filtered.slice(offset, offset + 30),
      });
    }

    case 'jc_register_subscription': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? makeUuid());
      const startsOn = String(args.p_start ?? today);
      const months = Number(args.p_months ?? 1);
      const expiresOn = nextMonth(startsOn, months);
      const updated = new Date().toISOString();
      const row = {
        id,
        last_name: String(args.p_last ?? '').trim(),
        first_name: String(args.p_first ?? '').trim(),
        phone: String(args.p_phone ?? '').trim(),
        assigned_email: String(args.p_email ?? '').trim(),
        service: String(args.p_service ?? '').trim(),
        starts_on: startsOn,
        months,
        expires_on: expiresOn,
        note: String(args.p_note ?? '').trim(),
        archived: false,
        updated_at: updated,
        imported_subscription_id: null,
      };
      const idx = db.registerRows.findIndex((r) => r.id === id);
      if (idx >= 0) db.registerRows[idx] = {...db.registerRows[idx], ...row};
      else db.registerRows.unshift(row);
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_archive_registered_subscription': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? '');
      const row = db.registerRows.find((r) => r.id === id);
      if (!row) return fail('Not found');
      row.archived = true;
      row.updated_at = new Date().toISOString();
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_preview_import_v2': {
      if (!isOwner) return fail('Access denied');
      const source = String(args.p_source ?? 'manual_register');
      const offset = Number(args.p_offset ?? 0);
      if (source === 'manual_register') {
        const rows = db.registerRows.map((r) => ({
          id: r.id,
          source_hash: 'demo-hash-' + r.id.slice(0, 8),
          service: r.service,
          starts_on: r.starts_on,
          expires_on: r.expires_on,
          customer_id: null,
          last_name: r.last_name,
          first_name: r.first_name,
          phone: r.phone || null,
          archived: r.archived,
          status: r.imported_subscription_id ? 'imported' : 'match_customer',
          imported_subscription_id: r.imported_subscription_id,
        }));
        return ok({count: rows.length, rows: rows.slice(offset, offset + 30)});
      }
      const rows = db.storeSubscriptions.map((s) => {
        const item = db.orderItems.find((i) => i.id === s.order_item_id);
        const order = item ? db.orders.find((o) => o.id === item.order_id) : null;
        const cust = order ? db.customers.find((c) => c.id === order.customer_id) : null;
        const importedId = db.importedStoreSubIds[s.id] ?? null;
        return {
          id: s.id,
          source_hash: 'demo-store-' + s.id.slice(0, 8),
          service: item ? `${item.product_name} — ${item.duration}` : 'Abonnement Store',
          starts_on: s.starts_on,
          expires_on: s.expires_on,
          customer_id: order?.customer_id ?? null,
          last_name: cust?.name ?? null,
          first_name: null,
          phone: cust?.phone ?? null,
          archived: false,
          status: importedId ? 'imported' : 'ready',
          imported_subscription_id: importedId,
        };
      });
      return ok({count: rows.length, rows: rows.slice(offset, offset + 30)});
    }

    case 'jc_import_subscription_v2': {
      if (!isOwner) return fail('Access denied');
      const source = String(args.p_source ?? 'manual_register');
      const legacyId = String(args.p_legacy ?? '');
      const newSubId = makeUuid();
      const newPeriodId = makeUuid();
      if (source === 'manual_register') {
        const reg = db.registerRows.find((r) => r.id === legacyId);
        const customerId = String(args.p_customer ?? '');
        if (!reg || !customerId) return fail('Invalid import');
        db.v2Subscriptions.unshift({
          id: newSubId,
          source: 'migration',
          state: reg.archived ? 'archived' : 'open',
          historical_label: reg.service,
          customer_id: customerId,
          note: reg.note,
          assigned_email: reg.assigned_email,
          periods: [
            {
              id: newPeriodId,
              starts_on: reg.starts_on,
              ends_on: reg.expires_on,
              activation_state: args.p_confirm_activation ? 'activated' : 'pending',
              activated_at: args.p_confirm_activation ? new Date().toISOString() : null,
              previous_period_id: null,
              agreed_price_xof: null,
              product_id: null,
              formula_label: null,
              catalogue_price: null,
              formula_version: null,
            },
          ],
          events: [{id: makeUuid(), kind: 'imported', occurred_at: new Date().toISOString()}],
        });
        reg.imported_subscription_id = newSubId;
        saveDemoDb(db);
        return ok(newSubId);
      }
      const storeSub = db.storeSubscriptions.find((s) => s.id === legacyId);
      const item = storeSub ? db.orderItems.find((i) => i.id === storeSub.order_item_id) : null;
      const order = item ? db.orders.find((o) => o.id === item.order_id) : null;
      if (!storeSub || !item || !order) return fail('Store subscription not found');
      db.v2Subscriptions.unshift({
        id: newSubId,
        source: 'store',
        state: 'open',
        historical_label: `${item.product_name} — ${item.duration}`,
        customer_id: order.customer_id,
        note: 'Repris depuis Store',
        assigned_email: '',
        periods: [
          {
            id: newPeriodId,
            starts_on: storeSub.starts_on,
            ends_on: storeSub.expires_on,
            activation_state: 'activated',
            activated_at: new Date().toISOString(),
            previous_period_id: null,
            agreed_price_xof: item.unit_price,
            product_id: item.product_id,
            formula_label: item.duration,
            catalogue_price: item.unit_price,
            formula_version: 1,
          },
        ],
        events: [{id: makeUuid(), kind: 'imported', occurred_at: new Date().toISOString()}],
      });
      db.importedStoreSubIds[storeSub.id] = newSubId;
      saveDemoDb(db);
      return ok(newSubId);
    }

    case 'jc_import_local_period_v2': {
      if (!isOwner) return fail('Access denied');
      const legacyId = String(args.p_legacy ?? '');
      const customerId = String(args.p_customer ?? '');
      const label = String(args.p_label ?? 'Abonnement local');
      const start = String(args.p_start ?? today);
      const end = String(args.p_end ?? '');
      if (!legacyId || !customerId || !end) return fail('Invalid local period');
      const id = makeUuid();
      db.v2Subscriptions.unshift({
        id,
        source: 'legacy_local',
        state: 'open',
        historical_label: label,
        customer_id: customerId,
        note: 'Repris depuis sauvegarde locale',
        assigned_email: '',
        periods: [
          {
            id: makeUuid(),
            starts_on: start,
            ends_on: end,
            activation_state: args.p_confirm_activation ? 'activated' : 'pending',
            activated_at: args.p_confirm_activation ? new Date().toISOString() : null,
            previous_period_id: null,
            agreed_price_xof: null,
            product_id: null,
            formula_label: null,
            catalogue_price: null,
            formula_version: null,
          },
        ],
        events: [{id: makeUuid(), kind: 'imported', occurred_at: new Date().toISOString()}],
      });
      db.importedLocalLegacyIds[legacyId] = id;
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_automation_queue': {
      if (!role) return fail('Access denied');
      const kind = String(args.p_kind ?? 'pending');
      const offset = Number(args.p_offset ?? 0);
      let rows: Record<string, unknown>[] = [];
      if (kind === 'pending') {
        rows = db.orders
          .filter((o) => o.status === 'pending')
          .map((o) => {
            const cust = db.customers.find((c) => c.id === o.customer_id);
            return {
              id: o.id,
              orderId: o.id,
              customerName: cust?.name ?? 'Client',
              phone: cust?.phone ?? '+22670000000',
              day: o.created_at.slice(0, 10),
              total: o.total,
              balance: o.total,
              subscriptionId: null,
              productName: null,
              duration: null,
            };
          });
      } else if (kind === 'balance') {
        rows = db.orders
          .filter((o) => o.status === 'confirmed' && o.total - orderPaidAmount(db, o.id) > 0)
          .map((o) => {
            const cust = db.customers.find((c) => c.id === o.customer_id);
            return {
              id: o.id,
              orderId: o.id,
              customerName: cust?.name ?? 'Client',
              phone: cust?.phone ?? '+22670000000',
              day: o.created_at.slice(0, 10),
              total: o.total,
              balance: o.total - orderPaidAmount(db, o.id),
              subscriptionId: null,
              productName: null,
              duration: null,
            };
          });
      } else if (kind === 'delivery') {
        rows = db.orders
          .filter((o) => o.status === 'confirmed' && o.total - orderPaidAmount(db, o.id) === 0)
          .map((o) => {
            const cust = db.customers.find((c) => c.id === o.customer_id);
            return {
              id: o.id,
              orderId: o.id,
              customerName: cust?.name ?? 'Client',
              phone: cust?.phone ?? '+22670000000',
              day: o.created_at.slice(0, 10),
              total: o.total,
              balance: 0,
              subscriptionId: null,
              productName: null,
              duration: null,
            };
          });
      } else if (kind === 'renewal') {
        const minDay = shiftUtcDays(today, -30);
        const maxDay = shiftUtcDays(today, 7);
        rows = db.storeSubscriptions
          .filter((s) => !s.renewed_by_order_id && s.expires_on >= minDay && s.expires_on <= maxDay)
          .map((s) => {
            const item = db.orderItems.find((i) => i.id === s.order_item_id);
            const order = item ? db.orders.find((o) => o.id === item.order_id) : null;
            const cust = order ? db.customers.find((c) => c.id === order.customer_id) : null;
            if (!item || !order || !cust) return null;
            return {
              id: s.id,
              orderId: order.id,
              customerName: cust.name,
              phone: cust.phone,
              day: s.expires_on,
              total: null,
              balance: null,
              subscriptionId: s.id,
              productName: item.product_name,
              duration: item.duration,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);
      }
      return ok({kind, today, offset, count: rows.length, rows: rows.slice(offset, offset + 30)});
    }

    case 'jc_direct_methods': {
      if (!db.directPublicEnabled) return ok([]);
      return ok(db.directAccounts.filter((a) => a.enabled).map((a) => a.method));
    }

    case 'jc_direct_safety_status': {
      if (!isOwner) return fail('Access denied');
      return ok({publicEnabled: db.directPublicEnabled});
    }

    case 'jc_pause_direct_checkout': {
      if (!isOwner) return fail('Access denied');
      db.directPublicEnabled = false;
      saveDemoDb(db);
      return ok(true);
    }

    case 'jc_resume_direct_checkout': {
      if (!isOwner) return fail('Access denied');
      if (!args.p_confirmed) return fail('Confirmation required');
      db.directPublicEnabled = true;
      saveDemoDb(db);
      return ok(true);
    }

    case 'jc_direct_accounts': {
      if (!isOwner) return fail('Access denied');
      return ok(db.directAccounts.map((a) => ({...a})));
    }

    case 'jc_set_direct_account': {
      if (!isOwner) return fail('Access denied');
      const method = String(args.p_method ?? '') as DirectMethod;
      const recipient = String(args.p_recipient ?? '').trim();
      const holder = String(args.p_holder ?? '').trim();
      const enabled = Boolean(args.p_enabled);
      const acc = db.directAccounts.find((a) => a.method === method);
      if (!acc) return fail('Unknown method');
      acc.recipient = recipient;
      acc.holder = holder;
      acc.enabled = enabled;
      saveDemoDb(db);
      return ok(true);
    }

    case 'jc_start_direct_payment': {
      if (!db.directPublicEnabled) return fail('Checkout disabled');
      const token = String(args.p_token ?? '');
      const method = String(args.p_method ?? '') as DirectMethod;
      const name = String(args.p_name ?? '').trim();
      const phone = String(args.p_phone ?? '').trim();
      const expectedAmount = Number(args.p_expected_amount);
      const rawItems = Array.isArray(args.p_items)
        ? (args.p_items as Array<{product_id: string; duration: string; quantity: number}>)
        : [];
      const account = db.directAccounts.find((a) => a.method === method && a.enabled);
      if (!account) return fail('Method unavailable');
      const existing = db.directRequests.find((r) => r.token === token);
      if (existing) return ok(existing.id);

      let computedTotal = 0;
      const resolvedItems: DemoDirectRequest['items'] = [];
      for (const item of rawItems) {
        const prod = db.products.find((p) => p.id === item.product_id);
        const price = db.prices.find((p) => p.product_id === item.product_id && p.duration === item.duration && p.active);
        const unitPrice = price?.unit_price ?? prod?.base_price ?? 0;
        if (!prod || unitPrice <= 0) return fail('Price changed');
        computedTotal += unitPrice * item.quantity;
        resolvedItems.push({
          product_id: prod.id,
          product_name: prod.name,
          duration: item.duration,
          quantity: item.quantity,
          unit_price: unitPrice,
        });
      }
      if (computedTotal !== expectedAmount) return fail('Price changed');

      const id = makeUuid();
      const now = new Date();
      const exp = new Date(now.getTime() + 48 * 3600 * 1000);
      db.directRequests.unshift({
        id,
        token,
        requestId: 'REQ-DEMO-' + String(db.directRequests.length + 1).padStart(3, '0'),
        name,
        phone,
        method,
        recipient: account.recipient,
        holder: account.holder,
        amount: computedTotal,
        reference: '',
        createdAt: now.toISOString(),
        expiresAt: exp.toISOString(),
        proofSubmitted: false,
        proofMime: null,
        proofBase64: null,
        items: resolvedItems,
        orderId: null,
      });
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_payment_link_status': {
      const token = String(args.p_token ?? '');
      const req = db.directRequests.find((r) => r.token === token);
      if (!req) return fail('Not found');
      const verified = Boolean(req.orderId);
      const account = db.directAccounts.find((a) => a.method === req.method && a.enabled);
      const canPay = !req.proofSubmitted && !verified && db.directPublicEnabled && Boolean(account) && Date.parse(req.expiresAt) > Date.now();
      return ok({
        id: req.id,
        amount: req.amount,
        currency: 'XOF',
        method: req.method,
        recipient: canPay ? (account?.recipient ?? req.recipient) : null,
        holder: canPay ? (account?.holder ?? req.holder) : null,
        expiresAt: req.expiresAt,
        proofSubmitted: req.proofSubmitted,
        verified,
        canPay,
      });
    }

    case 'jc_submit_payment_proof': {
      const token = String(args.p_token ?? '');
      const reference = String(args.p_reference ?? '').trim();
      const mime = String(args.p_mime ?? '') as 'image/png' | 'image/jpeg';
      const base64 = String(args.p_base64 ?? '');
      const req = db.directRequests.find((r) => r.token === token);
      if (!req || req.proofSubmitted || reference.length < 3) return fail('Cannot submit proof');
      req.proofSubmitted = true;
      req.reference = reference;
      req.proofMime = mime;
      req.proofBase64 = base64;
      saveDemoDb(db);
      return ok(req.id);
    }

    case 'jc_list_direct_requests': {
      if (!isOwner) return fail('Access denied');
      const offset = Number(args.p_offset ?? 0);
      const submitted = db.directRequests.filter((r) => r.proofSubmitted);
      const rows = submitted.slice(offset, offset + 30).map((r) => ({
        id: r.id,
        requestId: r.requestId,
        name: r.name,
        phone: r.phone,
        method: r.method,
        recipient: r.recipient,
        holder: r.holder,
        amount: r.amount,
        reference: r.reference,
        createdAt: r.createdAt,
        items: r.items.map(({product_name, duration, quantity, unit_price}) => ({
          product_name,
          duration,
          quantity,
          unit_price,
        })),
        orderId: r.orderId,
      }));
      return ok({count: submitted.length, rows});
    }

    case 'jc_download_payment_proof': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? '');
      const req = db.directRequests.find((r) => r.id === id && r.proofSubmitted && r.proofMime && r.proofBase64);
      if (!req) return fail('Proof not found');
      return ok({mime: req.proofMime, base64: req.proofBase64});
    }

    case 'jc_accept_direct_payment': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? '');
      const verifiedRef = String(args.p_verified_reference ?? '').trim();
      const req = db.directRequests.find((r) => r.id === id && r.proofSubmitted && !r.orderId);
      if (!req || verifiedRef !== req.reference) return fail('Cannot accept');

      let customer = db.customers.find((c) => c.phone === req.phone);
      if (!customer) {
        customer = {
          id: makeUuid(),
          name: req.name,
          phone: req.phone,
          archived_at: null,
          created_at: new Date().toISOString(),
        };
        db.customers.unshift(customer);
        appendAudit(db, 'customer.created', customer.id);
      }
      const orderId = makeUuid();
      db.orders.unshift({
        id: orderId,
        customer_id: customer.id,
        status: 'confirmed',
        total: req.amount,
        created_at: new Date().toISOString(),
      });
      for (const item of req.items) {
        const price = db.prices.find((p) => p.product_id === item.product_id && p.duration === item.duration);
        db.orderItems.push({
          id: makeUuid(),
          order_id: orderId,
          product_id: item.product_id,
          product_name: item.product_name,
          duration: item.duration,
          months: price?.months ?? null,
          quantity: item.quantity,
          unit_price: item.unit_price,
          line_total: item.unit_price * item.quantity,
        });
      }
      const payId = makeUuid();
      db.payments.unshift({
        id: payId,
        order_id: orderId,
        amount: req.amount,
        method: req.method,
        reference: req.reference,
        verified_at: new Date().toISOString(),
      });
      req.orderId = orderId;
      appendAudit(db, 'order.created', orderId);
      appendAudit(db, 'payment.manually_verified', payId);
      saveDemoDb(db);
      return ok(orderId);
    }

    case 'jc_finance_snapshot': {
      if (!isOwner) return fail('Access denied');
      const from = String(args.p_from ?? '');
      const to = String(args.p_to ?? '');
      const offset = Number(args.p_offset ?? 0);
      const received = db.payments
        .filter((p) => {
          const day = p.verified_at.slice(0, 10);
          return day >= from && day <= to;
        })
        .reduce((s, p) => s + p.amount, 0);
      const matchingExpenses = db.expenses
        .filter((e) => e.paid_on >= from && e.paid_on <= to)
        .sort((a, b) => b.paid_on.localeCompare(a.paid_on) || a.id.localeCompare(b.id));
      const spent = matchingExpenses.filter((e) => !e.voided_at).reduce((s, e) => s + e.amount, 0);
      return ok({
        from,
        to,
        received,
        spent,
        net: received - spent,
        count: matchingExpenses.length,
        rows: matchingExpenses.slice(offset, offset + 30),
      });
    }

    case 'jc_record_expense': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_request ?? makeUuid());
      if (db.expenses.some((e) => e.id === id)) return ok(id);
      const amount = Number(args.p_amount);
      const category = String(args.p_category ?? 'other') as ExpenseCategory;
      const paidOn = String(args.p_paid_on ?? today);
      const description = String(args.p_description ?? '').trim();
      const reference = String(args.p_reference ?? '').trim();
      if (!Number.isSafeInteger(amount) || amount <= 0 || description.length < 3 || reference.length < 3) {
        return fail('Invalid expense');
      }
      if (db.expenses.some((e) => e.reference === reference)) return fail('Duplicate reference');
      db.expenses.unshift({
        id,
        amount,
        category,
        paid_on: paidOn,
        description,
        reference,
        voided_at: null,
        void_reason: null,
      });
      appendAudit(db, 'expense.recorded', id);
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_void_expense': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? '');
      const reason = String(args.p_reason ?? '').trim();
      const exp = db.expenses.find((e) => e.id === id && !e.voided_at);
      if (!exp || reason.length < 3) return fail('Cannot void expense');
      exp.voided_at = new Date().toISOString();
      exp.void_reason = reason;
      appendAudit(db, 'expense.voided', id);
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_supplier_cost_report': {
      if (!isOwner) return fail('Access denied');
      const itemId = String(args.p_item ?? '');
      const item = db.orderItems.find((i) => i.id === itemId);
      if (!item) return fail('Item not found');
      const allocs = db.supplierAllocations.filter((a) => a.itemId === itemId);
      let allocatedCost = 0;
      let invalidAllocations = 0;
      const evidence = allocs.map((a) => {
        const exp = db.expenses.find((e) => e.id === a.expenseId);
        const voided = Boolean(exp?.voided_at);
        if (voided) {
          if (a.amount > 0) invalidAllocations++;
        } else {
          allocatedCost += a.amount;
        }
        return {
          expenseId: a.expenseId,
          revision: a.revision,
          allocationId: a.allocationId,
          amount: a.amount,
          expenseVoided: voided,
        };
      });
      const complete = Boolean(db.confirmedCostItems[itemId]) && invalidAllocations === 0 && allocatedCost > 0;
      return ok({
        itemId: item.id,
        productName: item.product_name,
        duration: item.duration,
        quantity: item.quantity,
        revenue: item.line_total,
        allocatedCost,
        invalidAllocations,
        complete,
        grossMargin: complete ? item.line_total - allocatedCost : null,
        evidence,
      });
    }

    case 'jc_allocate_supplier_cost': {
      if (!isOwner) return fail('Access denied');
      const reqId = String(args.p_request ?? makeUuid());
      const expenseId = String(args.p_expense ?? '');
      const itemId = String(args.p_item ?? '');
      const amount = Number(args.p_amount);
      const reason = String(args.p_reason ?? '').trim();
      if (!Number.isSafeInteger(amount) || amount < 0 || reason.length < 3) return fail('Invalid allocation');
      const existing = db.supplierAllocations.find((a) => a.itemId === itemId && a.expenseId === expenseId);
      if (existing) {
        existing.amount = amount;
        existing.revision += 1;
        existing.reason = reason;
      } else if (amount > 0) {
        db.supplierAllocations.push({
          itemId,
          expenseId,
          allocationId: makeUuid(),
          revision: 1,
          amount,
          reason,
        });
      }
      delete db.confirmedCostItems[itemId];
      saveDemoDb(db);
      return ok(reqId);
    }

    case 'jc_confirm_supplier_cost': {
      if (!isOwner) return fail('Access denied');
      const reqId = String(args.p_request ?? makeUuid());
      const itemId = String(args.p_item ?? '');
      const reason = String(args.p_reason ?? '').trim();
      if (reason.length < 3) return fail('Reason required');
      db.confirmedCostItems[itemId] = reason;
      saveDemoDb(db);
      return ok(reqId);
    }

    case 'jc_profitability_report': {
      if (!isOwner) return fail('Access denied');
      const from = String(args.p_from ?? '');
      const to = String(args.p_to ?? '');
      const fulfilledOrders = new Set(
        db.orders
          .filter((o) => o.status === 'fulfilled' && o.created_at.slice(0, 10) >= from && o.created_at.slice(0, 10) <= to)
          .map((o) => o.id),
      );
      const items = db.orderItems.filter((i) => fulfilledOrders.has(i.order_id));
      const byProduct = new Map<
        string,
        {productId: string; productName: string; lines: number; coveredLines: number; revenue: number; coveredRevenue: number; coveredCost: number}
      >();
      for (const item of items) {
        const entry = byProduct.get(item.product_id) ?? {
          productId: item.product_id,
          productName: item.product_name,
          lines: 0,
          coveredLines: 0,
          revenue: 0,
          coveredRevenue: 0,
          coveredCost: 0,
        };
        entry.lines += 1;
        entry.revenue += item.line_total;
        const allocs = db.supplierAllocations.filter((a) => a.itemId === item.id);
        const invalid = allocs.some((a) => {
          const exp = db.expenses.find((e) => e.id === a.expenseId);
          return Boolean(exp?.voided_at) && a.amount > 0;
        });
        const cost = allocs
          .filter((a) => !db.expenses.find((e) => e.id === a.expenseId)?.voided_at)
          .reduce((s, a) => s + a.amount, 0);
        if (db.confirmedCostItems[item.id] && !invalid && cost > 0) {
          entry.coveredLines += 1;
          entry.coveredRevenue += item.line_total;
          entry.coveredCost += cost;
        }
        byProduct.set(item.product_id, entry);
      }
      const products = Array.from(byProduct.values()).map((p) => {
        const coveredMargin = p.coveredLines > 0 ? p.coveredRevenue - p.coveredCost : null;
        const grossMargin = p.lines > 0 && p.lines === p.coveredLines ? coveredMargin : null;
        return {...p, coveredMargin, grossMargin};
      });
      const lines = products.reduce((s, p) => s + p.lines, 0);
      const coveredLines = products.reduce((s, p) => s + p.coveredLines, 0);
      const revenue = products.reduce((s, p) => s + p.revenue, 0);
      const coveredRevenue = products.reduce((s, p) => s + p.coveredRevenue, 0);
      const coveredCost = products.reduce((s, p) => s + p.coveredCost, 0);
      const coveredMargin = coveredLines > 0 ? coveredRevenue - coveredCost : null;
      const grossMargin = lines > 0 && lines === coveredLines ? coveredMargin : null;
      return ok({
        from,
        to,
        basis: 'created_utc_fulfilled_now',
        currency: 'XOF',
        lines,
        coveredLines,
        revenue,
        coveredRevenue,
        coveredCost,
        coveredMargin,
        grossMargin,
        products,
      });
    }

    case 'jc_public_manager_offers_v2': {
      const offers = db.products
        .filter((p) => p.id.startsWith('manager-') && p.active && p.availability === 'available')
        .map((p) => {
          const content = db.offerContents[p.id];
          if (!content || !content.published) return null;
          const formulas = db.prices
            .filter((pr) => pr.product_id === p.id && pr.active && pr.months !== null)
            .map((pr) => ({months: pr.months!, label: `${pr.months} mois`, price: pr.unit_price}))
            .sort((a, b) => a.months - b.months);
          if (!formulas.length) return null;
          return {
            id: p.id,
            name: p.name,
            category: p.category,
            description: content.description,
            mime: content.mime,
            logo: content.logo,
            formulas,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      return ok(offers);
    }

    case 'jc_historical_catalogue_v3': {
      return ok(db.historicalOffers.map((h) => ({...h, formulas: h.formulas.map((f) => ({...f}))})));
    }

    case 'jc_save_historical_offer_v3': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? '');
      const base = Number(args.p_base);
      const description = String(args.p_description ?? '').trim();
      const mime = (args.p_mime as 'image/png' | 'image/jpeg' | null) ?? null;
      const logo = (args.p_logo as string | null) ?? null;
      const service = SERVICES_DATA.find((s) => s.id === id);
      const idx = db.historicalOffers.findIndex((h) => h.id === id);
      if (!service || idx < 0 || !Number.isSafeInteger(base) || base <= 0) return fail('Invalid offer');
      const updatedFormulas = durationOptions(service).map((o) => ({
        label: o.label,
        months: MONTHS_BY_LABEL[o.label] ?? null,
        price: unitPriceFor({...service, basePrice: base}, o),
        active: true,
      }));
      const next = {
        ...db.historicalOffers[idx],
        basePrice: base,
        description,
        mime: logo ? mime : null,
        logo: logo ?? null,
        formulas: updatedFormulas,
      };
      db.historicalOffers[idx] = next;
      const prod = db.products.find((p) => p.id === id);
      if (prod) prod.base_price = base;
      for (const f of updatedFormulas) {
        const pr = db.prices.find((p) => p.product_id === id && p.duration === f.label);
        if (pr) pr.unit_price = f.price;
      }
      saveDemoDb(db);
      return ok(next);
    }

    case 'jc_create_complete_offer_v3': {
      if (!isOwner) return fail('Access denied');
      const reqId = String(args.p_request ?? makeUuid());
      const name = String(args.p_name ?? '').trim();
      const category = String(args.p_category ?? 'other');
      const description = String(args.p_description ?? '').trim();
      const mime = String(args.p_mime ?? 'image/png') as 'image/png' | 'image/jpeg';
      const logo = String(args.p_logo ?? '');
      const publish = Boolean(args.p_publish);
      const formulas = Array.isArray(args.p_formulas) ? (args.p_formulas as Array<{months: number; price: number}>) : [];
      const id = 'manager-' + reqId;
      if (db.products.some((p) => p.name.toLowerCase() === name.toLowerCase() && p.id !== id)) {
        return fail('Offer name already exists');
      }
      if (!db.products.some((p) => p.id === id) && formulas.length > 0) {
        const sorted = [...formulas].sort((a, b) => a.months - b.months);
        db.products.push({
          id,
          name,
          category,
          active: true,
          availability: publish ? 'available' : 'unknown',
          base_price: sorted[0].price,
          base_duration: `${sorted[0].months} mois`,
        });
        for (const f of sorted) {
          db.prices.push({
            product_id: id,
            duration: `${f.months} mois`,
            unit_price: f.price,
            months: f.months,
            active: true,
          });
        }
        db.offerContents[id] = {id, description, mime, logo, published: publish};
        saveDemoDb(db);
      }
      return ok(id);
    }

    case 'jc_manager_offer_content_v2': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? '');
      return ok(db.offerContents[id] ?? null);
    }

    case 'jc_save_manager_offer_content_v2': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? '');
      const description = String(args.p_description ?? '').trim();
      const mime = String(args.p_mime ?? 'image/png') as 'image/png' | 'image/jpeg';
      const logo = String(args.p_logo ?? '');
      const publish = Boolean(args.p_publish);
      db.offerContents[id] = {id, description, mime, logo, published: publish};
      const prod = db.products.find((p) => p.id === id);
      if (prod) prod.availability = publish ? 'available' : 'unknown';
      saveDemoDb(db);
      return ok(id);
    }

    case 'jc_price_draft_history': {
      if (!isOwner) return fail('Access denied');
      const productId = String(args.p_product ?? '');
      const duration = String(args.p_duration ?? '');
      const pr = db.prices.find((p) => p.product_id === productId && p.duration === duration);
      if (!pr) return fail('Formula not found');
      const key = `${productId}::${duration}`;
      const history = [...(db.priceDrafts[key] ?? [])].sort((a, b) => b.revision - a.revision);
      return ok({activePrice: pr.unit_price, active: pr.active, history});
    }

    case 'jc_save_price_draft': {
      if (!isOwner) return fail('Access denied');
      const productId = String(args.p_product ?? '');
      const duration = String(args.p_duration ?? '');
      const expectedRev = Number(args.p_expected_revision ?? 0);
      const expectedPrice = Number(args.p_expected_price);
      const proposed = args.p_proposed_price === null ? null : Number(args.p_proposed_price);
      const reason = String(args.p_reason ?? '').trim();
      const key = `${productId}::${duration}`;
      const list = db.priceDrafts[key] ?? [];
      const currentRev = list.length ? Math.max(...list.map((r) => r.revision)) : 0;
      if (currentRev !== expectedRev) return fail('Conflict', '40001');
      list.unshift({
        revision: currentRev + 1,
        basePrice: expectedPrice,
        proposedPrice: proposed,
        reason,
        createdAt: new Date().toISOString(),
      });
      db.priceDrafts[key] = list;
      appendAudit(db, proposed === null ? 'price_draft.discarded' : 'price_draft.proposed', makeUuid());
      saveDemoDb(db);
      return ok(true);
    }

    case 'jc_save_price_group': {
      if (!isOwner) return fail('Access denied');
      const productId = String(args.p_product ?? '');
      const base = Number(args.p_base);
      const reason = String(args.p_reason ?? '').trim();
      const expected = Array.isArray(args.p_expected)
        ? (args.p_expected as Array<{duration: string; revision: number; live_price: number}>)
        : [];
      const service = SERVICES_DATA.find((s) => s.id === productId);
      if (!service) return fail('Unknown product');
      let changed = 0;
      for (const item of expected) {
        const opt = durationOptions(service).find((o) => o.label === item.duration);
        if (!opt) continue;
        const target = Math.round(base * opt.multiplier);
        const proposed = target === item.live_price ? null : target;
        const key = `${productId}::${item.duration}`;
        const list = db.priceDrafts[key] ?? [];
        const currentRev = list.length ? Math.max(...list.map((r) => r.revision)) : 0;
        if (currentRev !== item.revision) return fail('Conflict', '40001');
        const prevProposed = list[0]?.proposedPrice ?? null;
        if (prevProposed !== proposed) {
          list.unshift({
            revision: currentRev + 1,
            basePrice: item.live_price,
            proposedPrice: proposed,
            reason,
            createdAt: new Date().toISOString(),
          });
          db.priceDrafts[key] = list;
          changed++;
        }
      }
      appendAudit(db, 'price_draft.group_prepared', makeUuid());
      saveDemoDb(db);
      return ok({changed});
    }

    case 'jc_catalogue_candidate_preview': {
      if (!isOwner) return fail('Access denied');
      const snapshot: Candidate = {
        parentId: db.candidates[0]?.meta.id ?? null,
        products: SERVICES_DATA.map((s) => ({
          id: s.id,
          name: s.name,
          category: s.category,
          base_duration: s.duration,
          base_price: s.basePrice,
          active: true,
          availability: 'available',
        })),
        prices: SERVICES_DATA.flatMap((s) =>
          durationOptions(s).map((o) => {
            const live = unitPriceFor(s, o);
            const drafts = db.priceDrafts[`${s.id}::${o.label}`] ?? [];
            const top = drafts[0];
            return {
              product_id: s.id,
              duration: o.label,
              months: MONTHS_BY_LABEL[o.label] ?? null,
              active: true,
              live_price: live,
              candidate_price: top?.proposedPrice ?? live,
              revision: top?.revision ?? 0,
              conflict: false,
            };
          }),
        ),
      };
      return ok(snapshot);
    }

    case 'jc_catalogue_candidate_history': {
      if (!isOwner) return fail('Access denied');
      return ok(db.candidates.slice(0, 30).map((c) => c.meta));
    }

    case 'jc_catalogue_candidate_read': {
      if (!isOwner) return fail('Access denied');
      const id = String(args.p_id ?? '');
      const found = db.candidates.find((c) => c.meta.id === id);
      if (!found) return fail('Candidate not found');
      return ok(found.snapshot);
    }

    case 'jc_create_catalogue_candidate': {
      if (!isOwner) return fail('Access denied');
      const expected = args.p_expected as Candidate;
      const reason = String(args.p_reason ?? '').trim();
      const changes = expected.prices.filter((p) => p.candidate_price !== p.live_price).length;
      if (changes < 1 || reason.length < 3) return fail('Invalid candidate');
      const id = makeUuid();
      db.candidates.unshift({
        meta: {id, createdAt: new Date().toISOString(), reason, parentId: expected.parentId, changes},
        snapshot: expected,
      });
      appendAudit(db, 'catalogue.candidate_created', id);
      saveDemoDb(db);
      return ok(id);
    }

    default:
      return fail(`Demo RPC not implemented: ${fn}`);
  }
}

export function createDemoClient(): SupabaseClient {
  const listeners = new Set<(event: string, session: unknown) => void>();

  const buildDemoUser = () => {
    const role = getDemoRole();
    const isOwner = role === 'owner';
    return {
      id: isOwner ? DEMO_ACTOR_OWNER : DEMO_ACTOR_OPERATOR,
      email: isOwner ? 'proprietaire-demo@jc-services.local' : 'operateur-demo@jc-services.local',
      email_confirmed_at: '2026-01-10T08:00:00Z',
      invited_at: '2026-01-09T08:00:00Z',
    };
  };

  const auth = {
    onAuthStateChange(cb: (event: string, session: unknown) => void) {
      listeners.add(cb);
      return {
        data: {
          subscription: {
            unsubscribe() {
              listeners.delete(cb);
            },
          },
        },
      };
    },
    async stopAutoRefresh() {
      return;
    },
    async getSession() {
      if (getDemoAuthState() === 'signed_out') {
        return {data: {session: null}, error: null};
      }
      return {
        data: {
          session: {
            access_token: 'demo-access-token',
            refresh_token: 'demo-refresh-token',
            user: buildDemoUser(),
          },
        },
        error: null,
      };
    },
    async getUser() {
      if (getDemoAuthState() === 'signed_out') {
        return {data: {user: null}, error: {message: 'Signed out'}};
      }
      return {data: {user: buildDemoUser()}, error: null};
    },
    async setSession(_tokens: {access_token: string; refresh_token: string}) {
      return {
        data: {
          session: {access_token: 'demo-invite', refresh_token: 'demo-invite-refresh', user: buildDemoUser()},
          user: buildDemoUser(),
        },
        error: null,
      };
    },
    async signInWithPassword({email}: {email: string; password: string}) {
      const normalized = email.trim().toLowerCase();
      if (normalized.includes('refus') || normalized.includes('denied')) {
        setDemoAuthState('denied');
      } else {
        if (normalized.includes('operat')) setDemoRole('operator');
        else setDemoRole('owner');
        setDemoAuthState('signed_in');
      }
      const user = buildDemoUser();
      const session = {access_token: 'demo-access-token', refresh_token: 'demo-refresh-token', user};
      for (const cb of listeners) cb('SIGNED_IN', session);
      return {data: {user, session}, error: null};
    },
    async signOut() {
      setDemoAuthState('signed_out');
      for (const cb of listeners) cb('SIGNED_OUT', null);
      return {error: null};
    },
    async resetPasswordForEmail(_email: string, _opts?: {redirectTo?: string}) {
      return {data: {}, error: null};
    },
    async updateUser(_attrs: {password?: string}) {
      return {data: {user: buildDemoUser()}, error: null};
    },
  };

  const client = {
    auth,
    from(table: string) {
      return makeQueryBuilder(loadDemoDb(), table);
    },
    rpc(fn: string, args?: Record<string, unknown>) {
      const run = () => Promise.resolve(handleRpc(fn, args));
      const rpcCall = {
        abortSignal(_signal: AbortSignal) {
          return rpcCall;
        },
        then(onFulfilled: (v: RpcResponse<unknown>) => unknown, onRejected?: (e: unknown) => unknown) {
          return run().then(onFulfilled, onRejected);
        },
        catch(onRejected: (e: unknown) => unknown) {
          return run().catch(onRejected);
        },
        finally(onFinally: () => void) {
          return run().finally(onFinally);
        },
      };
      return rpcCall;
    },
  };

  return client as unknown as SupabaseClient;
}
