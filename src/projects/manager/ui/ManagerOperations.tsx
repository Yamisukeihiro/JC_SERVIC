import { orderActions } from '../domain/settlements';
import React, { useEffect, useState, useRef } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Plus,
  Wallet,
  X,
  RefreshCw,
  MessageCircle,
  Eye,
  CheckCircle2,
  XCircle,
  Archive,
  RotateCcw,
  CalendarClock,
  Search,
} from 'lucide-react';
import type { StaffRole } from '../domain/dashboard';
import { formatFCFA } from '../../../data/services';
import { ManagerRecordDetail } from './ManagerRecordDetail';
import {
  searchPattern,
  PAGE_SIZE,
  subscriptionStatus,
  remaining,
} from '../domain/operationHelpers';
import { ManagerCatalogueWorkspace } from '../../../manager/ManagerCatalogueWorkspace';
import { ManagerPromotions } from '../../catalogue/ui/ManagerPromotions';
import { prepareRenewal, type RenewalPrefill } from '../../../manager/renewal';
import {
  requestFor,
  type PendingOperation,
  type OperationAction,
} from '../domain/operationRequest';
import type {
  CatalogueProduct,
  CataloguePrice,
  CatalogueCounts,
} from '../../../manager/catalogueReconciliation';
import {
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
  SummaryBox,
  type ConfirmRequest,
  type StatusTone,
} from '../../../shared/ui/ManagerPrimitives';
import {
  clientWhatsAppLink,
  orderNeedsAction,
  subscriptionWhatsAppLink,
} from '../domain/phase4Helpers';

import {classifyProductFormula, productNatureLabel} from '../domain/saleClassification';

type Customer = { id: string; name: string; phone: string; archived_at?: string | null };
type Product = CatalogueProduct;
type Price = CataloguePrice;
type Order = {
  settlement?: unknown;
  id: string;
  customer_id: string;
  status: string;
  total: number;
  created_at: string;
  jc_customers?: { name: string; phone: string } | null;
};
type Payment = {
  id: string;
  order_id: string;
  amount: number;
  method: string;
  reference: string;
  verified_at: string;
};
type Item = {
  id: string;
  order_id: string;
  product_name: string;
  duration: string;
  months: number | null;
  quantity: number;
};
type Subscription = {
  id: string;
  order_item_id: string;
  unit_number: number;
  starts_on: string;
  expires_on: string;
  jc_order_items?: {
    product_name: string;
    duration: string;
    order_id: string;
    jc_orders?: {
      customer_id: string;
      jc_customers?: { name: string; phone: string } | null;
    } | null;
  } | null;
};
type Data = {
  customers: Customer[];
  products: Product[];
  prices: Price[];
  orders: Order[];
  payments: Payment[];
  items: Item[];
  subscriptions: Subscription[];
};

const blank: Data = {
  customers: [],
  products: [],
  prices: [],
  orders: [],
  payments: [],
  items: [],
  subscriptions: [],
};

const statusLabels: Record<string, string> = {
  pending: 'En attente',
  confirmed: 'Confirmée',
  fulfilled: 'Livrée',
  cancelled: 'Annulée',
};

const methodLabels: Record<string, string> = {
  wave: 'Wave',
  orange: 'Orange Money',
  moov: 'Moov Money',
  mtn: 'MTN MoMo',
  card: 'Carte',
  cash: 'Espèces',
};

const orderTone = (status: string): StatusTone => {
  if (status === 'fulfilled') return 'ok';
  if (status === 'confirmed') return 'info';
  if (status === 'pending') return 'warn';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
};

export type ManagerModule =
  | 'clients'
  | 'commandes'
  | 'paiements'
  | 'abonnements'
  | 'catalogue'
  | 'promotions';

export function ManagerOperations({
  client,
  role,
  tab,
  initialFilter,
  onDueChange,
  onChanged,
  onDenied,
  prefillOrder,
  onOpenPayment,
  prefillRenewal,
  onRenewal,
  onOpenPromotions,
}: {
  client: SupabaseClient;
  role: StaffRole;
  tab: ManagerModule;
  initialFilter?: string;
  onDueChange?: (selected: boolean) => void;
  onChanged: () => void;
  onDenied: () => void;
  prefillOrder?: string;
  onOpenPayment: (id: string) => void;
  prefillRenewal?: RenewalPrefill;
  onRenewal: (r: RenewalPrefill) => void;
  onOpenPromotions?: () => void;
}) {
  const v2Owner = role === 'owner' && (import.meta.env.VITE_MANAGER_V2 === 'true');
  const [archivedClients, setArchivedClients] = useState(false);
  const [formOpen, setFormOpen] = useState(Boolean(prefillRenewal || prefillOrder));
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const [data, setData] = useState<Data>(blank);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  const [searchField, setSearchField] = useState('name');
  const [filter, setFilter] = useState(initialFilter ?? '');
  useEffect(() => {
    onDueChange?.(filter === 'due');
  }, [filter, onDueChange]);
  const [count, setCount] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ kind: 'client' | 'order'; id: string } | null>(null);

  const [lookup, setLookup] = useState(prefillRenewal?.customerName ?? '');
  const [customerOptions, setCustomerOptions] = useState<Customer[]>([]);
  const [lookupError, setLookupError] = useState(false);
  const [catalogueCounts, setCatalogueCounts] = useState<CatalogueCounts>({
    products: null,
    prices: null,
  });

  const [name, setName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [phone, setPhone] = useState('');
  const [customer, setCustomer] = useState(prefillRenewal?.customerId ?? '');
  const [product, setProduct] = useState(prefillRenewal?.productId ?? '');
  const [duration, setDuration] = useState(prefillRenewal?.duration ?? '');
  const [quantity, setQuantity] = useState('1');
  const [lines, setLines] = useState<
    { product_id: string; duration: string; quantity: number }[]
  >(
    prefillRenewal
      ? [{ product_id: prefillRenewal.productId, duration: prefillRenewal.duration, quantity: 1 }]
      : []
  );

  const [order, setOrder] = useState(prefillOrder ?? '');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('wave');
  const [reference, setReference] = useState('');
  const [verified, setVerified] = useState(false);

  const [item, setItem] = useState('');
  const [unit, setUnit] = useState('1');
  const [start, setStart] = useState(new Date().toISOString().slice(0, 10));

  const [selectionSearch, setSelectionSearch] = useState('');
  const [orderOptions, setOrderOptions] = useState<Order[]>([]);
  const [itemOptions, setItemOptions] = useState<
    (Item & {
      jc_orders?: { jc_customers?: { name: string } | null } | null;
      jc_subscriptions?: { unit_number: number }[];
    })[]
  >([]);
  const [selectionError, setSelectionError] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [lookupRevision, setLookupRevision] = useState(0);

  const mounted = useRef(true);
  const writing = useRef(false);
  const pendingRequest = useRef<PendingOperation | null>(null);
  const [renewalSource, setRenewalSource] = useState(prefillRenewal);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = async () => {
    const access = await client.rpc('jc_my_role');
    if (access.error || access.data !== role) {
      onDenied();
      throw Error('Access denied');
    }
    const offset = page * PAGE_SIZE;

    let customersQuery = client
      .from('jc_customers')
      .select(v2Owner ? 'id,name,phone,archived_at' : 'id,name,phone', { count: 'exact' })
      .order('created_at', { ascending: false })
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (tab === 'clients' && v2Owner) {
      customersQuery = archivedClients
        ? customersQuery.not('archived_at', 'is', null)
        : customersQuery.is('archived_at', null);
    }
    if (tab === 'clients' && query.trim()) {
      customersQuery = customersQuery.ilike(
        searchField === 'phone' ? 'phone' : 'name',
        searchPattern(query)
      );
    }

    let ordersQuery = client
      .from('jc_orders')
      .select('id,customer_id,status,total,created_at,jc_customers(name,phone)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (tab === 'commandes' && filter) {
      ordersQuery =
        filter === 'open'
          ? ordersQuery.in('status', ['pending', 'confirmed'])
          : ordersQuery.eq('status', filter);
    }

    let paymentsQuery = client
      .from('jc_payments')
      .select('id,order_id,amount,method,reference,verified_at', { count: 'exact' })
      .order('verified_at', { ascending: false })
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (tab === 'paiements' && filter) paymentsQuery = paymentsQuery.eq('method', filter);

    const today = new Date().toISOString().slice(0, 10);
    const week = new Date(today + 'T00:00:00Z');
    week.setUTCDate(week.getUTCDate() + 7);

    let subscriptionQuery = client
      .from('jc_subscriptions')
      .select(
        'id,order_item_id,unit_number,starts_on,expires_on,jc_order_items!inner(product_name,duration,order_id,jc_orders!inner(customer_id,jc_customers!inner(name,phone)))',
        { count: 'exact' }
      )
      .order('expires_on')
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (tab === 'abonnements' && query.trim()) {
      const field =
        searchField === 'phone'
          ? 'jc_order_items.jc_orders.jc_customers.phone'
          : searchField === 'product'
            ? 'jc_order_items.product_name'
            : 'jc_order_items.jc_orders.jc_customers.name';
      subscriptionQuery = subscriptionQuery.ilike(field, searchPattern(query));
    }
    if (tab === 'abonnements' && filter === 'planned')
      subscriptionQuery = subscriptionQuery.gt('starts_on', today);
    if (tab === 'abonnements' && filter === 'due') {
      subscriptionQuery = subscriptionQuery
        .lte('starts_on', today)
        .gt('expires_on', today)
        .lte('expires_on', week.toISOString().slice(0, 10));
    }
    if (tab === 'abonnements' && filter === 'expired')
      subscriptionQuery = subscriptionQuery.lte('expires_on', today);
    if (tab === 'abonnements' && filter === 'active') {
      subscriptionQuery = subscriptionQuery.lte('starts_on', today).gt('expires_on', today);
    }

    const empty = Promise.resolve({ data: [], error: null, count: 0 });
    const results = await Promise.all([
      tab === 'clients' ? customersQuery : empty,
      tab === 'catalogue' || tab === 'promotions' || tab === 'commandes'
        ? client
            .from('jc_products')
            .select('id,name,category,active,availability,base_price,base_duration', {
              count: 'exact',
            })
            .order('name')
            .order('id')
            .limit(200)
        : empty,
      tab === 'catalogue' || tab === 'promotions' || tab === 'commandes'
        ? client
            .from('jc_prices')
            .select('product_id,duration,unit_price,months,active', { count: 'exact' })
            .order('product_id')
            .order('duration')
            .limit(500)
        : empty,
      tab === 'commandes' ? ordersQuery : empty,
      tab === 'paiements' ? paymentsQuery : empty,
      empty,
      tab === 'abonnements' ? subscriptionQuery : empty,
    ]);

    if (results.some((r) => r.error)) {
      if (mounted.current) setData(blank);
      throw Error('Data unavailable');
    }
    const orders = (results[3].data ?? []) as unknown as Order[];
    if (role === 'owner' && tab === 'commandes' && orders.length) {
      const result = await client.rpc('jc_order_settlements', { p_orders: orders.map(o => o.id) });
      if (!result.error) {
        for (const order of orders) order.settlement = result.data?.[order.id];
      }
    }
    const recheck = await client.rpc('jc_my_role');
    if (recheck.error || recheck.data !== role) {
      onDenied();
      throw Error('Access denied');
    }
    if (mounted.current) {
      setCount(
        tab === 'clients'
          ? results[0].count
          : tab === 'commandes'
            ? results[3].count
            : tab === 'paiements'
              ? results[4].count
              : tab === 'abonnements'
                ? results[6].count
                : null
      );
      setCatalogueCounts({ products: results[1].count, prices: results[2].count });
      setData(
        Object.fromEntries(
          Object.keys(blank).map((key, i) => [key, results[i].data ?? []])
        ) as unknown as Data
      );
    }
  };

  useEffect(() => {
    setData(blank);
    setMessage('');
    setFailed(false);
    setBusy(true);
    load()
      .catch(() => {
        if (mounted.current) setFailed(true);
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  }, [page, filter, query, searchField, archivedClients]);

  useEffect(() => {
    if (tab !== 'commandes') return;
    let current = true;
    setCustomerOptions([]);
    setLookupError(false);
    const timer = window.setTimeout(() => {
      let q = client.from('jc_customers').select('id,name,phone').order('name').order('id').limit(50);
      if (v2Owner) q = q.is('archived_at', null);
      if (lookup.trim()) q = q.ilike('name', searchPattern(lookup));
      void q.then((r) => {
        if (current) {
          if (r.error) setLookupError(true);
          else setCustomerOptions(r.data ?? []);
        }
      });
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [client, tab, lookup]);

  const run = async (action: () => Promise<void>) => {
    if (busy || writing.current) return;
    writing.current = true;
    setBusy(true);
    setMessage('');
    try {
      await action();
      if (!mounted.current) return;
      setMessage('Opération enregistrée.');
      setLookupRevision((n) => n + 1);
      onChanged();
      try {
        await load();
      } catch {
        setFailed(true);
        setMessage('Opération enregistrée ; actualisation des listes indisponible.');
      }
    } catch {
      if (mounted.current) {
        setMessage(
          'Résultat non confirmé. Actualisez les listes et vérifiez si l’opération existe avant toute nouvelle tentative.'
        );
        setFailed(true);
        setData(blank);
      }
    } finally {
      writing.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const r = await client.rpc(fn, args);
    if (r.error) throw Error('RPC denied');
  };

  const submitOperation = async (action: OperationAction, payload: Record<string, unknown>) => {
    const request = requestFor(pendingRequest.current, action, payload, () => crypto.randomUUID());
    pendingRequest.current = request;
    const r = await client.rpc('jc_submit_operation', {
      p_request: request.id,
      p_action: action,
      p_payload: payload,
    });
    if (r.error) throw Error('Operation not confirmed');
    pendingRequest.current = null;
  };

  const requestClientArchive = (c: Customer) => {
    const restore = !!c.archived_at;
    setConfirmRequest({
      title: restore ? 'Restaurer ce client' : 'Archiver ce client',
      message: restore
        ? `Restaurer « ${c.name} » dans la liste courante des clients ?`
        : `Supprimer « ${c.name} » de la liste courante ? Archivez ses abonnements au préalable. Les clients liés à des commandes Store ne peuvent pas être archivés ici.`,
      confirmLabel: restore ? 'Restaurer le client' : 'Archiver le client',
      tone: restore ? 'primary' : 'danger',
      onConfirm: async () => {
        if (busy || writing.current) return;
        writing.current = true;
        setBusy(true);
        setMessage('');
        try {
          const r = await client.rpc(restore ? 'jc_restore_customer_v2' : 'jc_archive_customer_v2', {
            p_id: c.id,
          });
          if (r.error) {
            setMessage(
              r.error.message === 'Archive subscriptions first'
                ? 'Archivez d’abord les abonnements de ce client.'
                : r.error.message === 'Store history prevents customer archive'
                  ? 'Ce client possède un historique de commandes Store : archivage impossible.'
                  : 'Opération non confirmée. Actualisez avant de réessayer.'
            );
            return;
          }
          if (r.data !== c.id) throw Error();
          setDetail(null);
          setMessage(restore ? 'Client restauré.' : 'Client archivé.');
          onChanged();
          await load();
        } catch {
          setMessage('Opération non confirmée. Actualisez avant de réessayer.');
        } finally {
          writing.current = false;
          if (mounted.current) setBusy(false);
        }
      },
    });
  };

  const requestCancelOrder = (o: Order) => {
    setConfirmRequest({
      title: 'Annuler la commande',
      message: `Annuler la commande ${o.id.slice(0, 8)} (${formatFCFA(o.total)}) non réglée pour ${o.jc_customers?.name ?? 'ce client'} ?`,
      confirmLabel: 'Annuler la commande',
      tone: 'danger',
      onConfirm: () =>
        void run(() => rpc('jc_set_order_status', { p_order: o.id, p_status: 'cancelled' })),
    });
  };

  const createCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || [name.trim(), firstName.trim()].filter(Boolean).join(' ').length > 100) {
      return;
    }
    void run(async () => {
      await submitOperation('customer', {
        name: [name.trim(), firstName.trim()].filter(Boolean).join(' '),
        phone: phone.trim(),
      });
      setName('');
      setFirstName('');
      setPhone('');
      setFormOpen(false);
    });
  };

  const selectedPrice = data.prices.find(
    (p) => p.product_id === product && p.duration === duration && p.active
  );
  const append = () => {
    if (
      renewalSource ||
      !selectedPrice ||
      !Number.isInteger(+quantity) ||
      +quantity < 1 ||
      +quantity > 99 ||
      lines.length >= 50 ||
      lines.some((l) => l.product_id === product && l.duration === duration)
    ) {
      return;
    }
    setLines((old) => [...old, { product_id: product, duration, quantity: +quantity }]);
  };

  const validLines =
    lines.length > 0 &&
    lines.every(
      (l) =>
        data.products.some(
          (p) => p.id === l.product_id && p.active && p.availability !== 'unavailable'
        ) &&
        data.prices.some(
          (p) => p.product_id === l.product_id && p.duration === l.duration && p.active
        )
    );

  const newOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer || !validLines) return;
    void run(async () => {
      if (renewalSource) {
        await submitOperation('renewal', { subscription_id: renewalSource.subscriptionId });
        setRenewalSource(undefined);
      } else {
        await submitOperation('order', { customer_id: customer, items: lines });
      }
      setLines([]);
      setCustomer('');
      setFormOpen(false);
    });
  };

  const pay = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      role !== 'owner' ||
      !verified ||
      !Number.isSafeInteger(+amount) ||
      +amount <= 0 ||
      balance === null ||
      +amount > balance
    ) {
      return;
    }
    void run(async () => {
      await rpc('jc_record_payment', {
        p_order: order,
        p_amount: +amount,
        p_method: method,
        p_reference: reference,
      });
      setAmount('');
      setReference('');
      setVerified(false);
      setFormOpen(false);
    });
  };

  const activate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!freeUnits.includes(+unit)) return;
    void run(async () => {
      await rpc('jc_activate_subscription', { p_item: item, p_unit: +unit, p_start: start });
      setItem('');
      setFormOpen(false);
    });
  };

  useEffect(() => {
    if (tab !== 'paiements' && tab !== 'abonnements') return;
    let alive = true;
    setSelectionError(false);
    setOrderOptions([]);
    setItemOptions([]);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const auth = await client.rpc('jc_my_role');
          if (auth.error || auth.data !== role) throw Error();
          if (tab === 'paiements' && role === 'owner') {
            let q = client
              .from('jc_orders')
              .select('id,customer_id,status,total,created_at,jc_customers!inner(name,phone)')
              .eq('status', 'confirmed')
              .order('created_at', { ascending: false })
              .order('id')
              .limit(50);
            if (selectionSearch.trim())
              q = q.ilike('jc_customers.name', searchPattern(selectionSearch));
            const r = await q;
            if (r.error) throw Error();
            const rows = (r.data ?? []) as unknown as Order[];
            if (prefillOrder && !rows.some((o) => o.id === prefillOrder)) {
              const x = await client
                .from('jc_orders')
                .select('id,customer_id,status,total,created_at,jc_customers(name,phone)')
                .eq('id', prefillOrder)
                .eq('status', 'confirmed')
                .maybeSingle();
              if (x.error) throw Error();
              if (x.data) rows.unshift(x.data as unknown as Order);
            }
            if (alive) setOrderOptions(rows);
          } else if (tab === 'abonnements') {
            let q = client
              .from('jc_order_items')
              .select(
                'id,order_id,product_name,duration,months,quantity,jc_orders!inner(status,jc_customers(name)),jc_subscriptions(unit_number)'
              )
              .eq('jc_orders.status', 'fulfilled')
              .not('months', 'is', null)
              .order('id')
              .limit(50);
            if (selectionSearch.trim()) q = q.ilike('product_name', searchPattern(selectionSearch));
            const r = await q;
            if (r.error) throw Error();
            if (alive) setItemOptions((r.data ?? []) as unknown as typeof itemOptions);
          }
        } catch {
          if (alive) setSelectionError(true);
        }
      })();
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [client, tab, role, selectionSearch, prefillOrder, lookupRevision]);

  useEffect(() => {
    setBalance(null);
    if (tab !== 'paiements' || role !== 'owner' || !order) return;
    let alive = true;
    void (async () => {
      try {
        const [o, p] = await Promise.all([
          client.from('jc_orders').select('total,status').eq('id', order).single(),
          client
            .from('jc_payments')
            .select('amount', { count: 'exact' })
            .eq('order_id', order)
            .limit(1000),
        ]);
        if (o.error || p.error || o.data.status !== 'confirmed') throw Error();
        if (alive) setBalance(remaining(o.data.total, p.data ?? [], p.count));
      } catch {
        if (alive) setBalance(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [client, tab, role, order, lookupRevision]);

  const renew = async (id: string) => {
    if (busy || writing.current) return;
    writing.current = true;
    setBusy(true);
    setMessage('');
    try {
      const a = await client.rpc('jc_my_role');
      if (a.error || a.data !== role) {
        onDenied();
        return;
      }
      const r = await client
        .from('jc_subscriptions')
        .select(
          'id,expires_on,jc_order_items!inner(product_id,duration,months,jc_orders!inner(customer_id,jc_customers!inner(name)))'
        )
        .eq('id', id)
        .single();
      if (r.error) throw Error();
      const next = prepareRenewal(r.data, new Date().toISOString().slice(0, 10));
      if (!next) throw Error();
      const c = await client.rpc('jc_my_role');
      if (c.error || c.data !== role) {
        onDenied();
        return;
      }
      if (mounted.current) onRenewal(next);
    } catch {
      if (mounted.current) {
        setMessage('Préparation du renouvellement indisponible. Vérifiez l’abonnement.');
      }
    } finally {
      writing.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const chosenItem = itemOptions.find((i) => i.id === item);
  const freeUnits = chosenItem
    ? Array.from({ length: chosenItem.quantity }, (_, i) => i + 1).filter(
        (n) => !chosenItem.jc_subscriptions?.some((s) => s.unit_number === n)
      )
    : [];
  const orderTotal = lines.reduce(
    (n, l) =>
      n +
      (data.prices.find((p) => p.product_id === l.product_id && p.duration === l.duration)
        ?.unit_price ?? 0) *
        l.quantity,
    0
  );

  const filterOptions =
    tab === 'commandes'
      ? [['open', 'À traiter'], ...Object.entries(statusLabels)]
      : tab === 'paiements'
        ? ['wave', 'orange', 'moov', 'mtn', 'card', 'cash'].map((m) => [m, methodLabels[m] ?? m])
        : tab === 'abonnements'
          ? [
              ['due', 'À renouveler sous 7 jours'],
              ['active', 'Actifs'],
              ['planned', 'Planifiés'],
              ['expired', 'Expirés'],
            ]
          : [];

  const createLabel =
    tab === 'clients'
      ? 'Nouveau client'
      : tab === 'commandes'
        ? 'Nouvelle commande'
        : tab === 'paiements'
          ? 'Enregistrer un règlement'
          : tab === 'abonnements'
            ? 'Activer un abonnement'
            : '';

  const showCreateButton =
    tab === 'clients' ||
    tab === 'commandes' ||
    tab === 'abonnements' ||
    (tab === 'paiements' && role === 'owner');


  return (
    <section className="manager-operations">
      <h2 className="sr-only">Gestion opérationnelle</h2>

      {failed && (
        <FeedbackBanner
          tone="error"
          message="Chargement indisponible. Les listes ne sont pas utilisables."
        />
      )}
      {message && (
        <FeedbackBanner
          tone={
            message.includes('non confirmé') ||
            message.includes('impossible') ||
            message.includes('indisponible')
              ? 'warning'
              : 'success'
          }
          message={message}
          onDismiss={() => setMessage('')}
        />
      )}

      {tab !== 'catalogue' && tab !== 'promotions' && (
        <div className="jc-module-bar">
          <div className="manager-filterbar">
            {tab === 'clients' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = new FormData(e.currentTarget).get('q');
                  setPage(0);
                  setQuery(String(v ?? ''));
                }}
              >
                <label>
                  <span className="jc-inline-label">
                    <Search size={14} aria-hidden="true" />
                    Rechercher un client
                  </span>
                  <input name="q" placeholder="Nom ou téléphone" maxLength={100} />
                </label>
                <label>
                  Rechercher par
                  <select
                    aria-label="Rechercher par"
                    value={searchField}
                    onChange={(e) => {
                      setPage(0);
                      setSearchField(e.target.value);
                    }}
                  >
                    <option value="name">Nom et prénom</option>
                    <option value="phone">Téléphone</option>
                  </select>
                </label>
                <button type="submit" disabled={busy}>
                  Rechercher
                </button>
              </form>
            ) : (
              filterOptions.length > 0 && (tab !== 'commandes' || role !== 'owner') && (
                <label>
                  Filtrer la liste
                  <select
                    aria-label="Filtrer la liste"
                    value={filter}
                    disabled={busy}
                    onChange={(e) => {
                      setPage(0);
                      setFilter(e.target.value);
                    }}
                  >
                    <option value="">Tous</option>
                    {filterOptions.map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              )
            )}
            <div className="jc-module-bar-right">
              <span className="jc-count-pill">
                {count === null ? '—' : count} résultat(s)
              </span>
              {showCreateButton && (
                <button
                  type="button"
                  className="jc-v2-primary"
                  disabled={busy}
                  aria-expanded={formOpen}
                  onClick={() => setFormOpen((v) => !v)}
                >
                  {formOpen ? (
                    <X size={15} aria-hidden="true" />
                  ) : (
                    <Plus size={15} aria-hidden="true" />
                  )}
                  <span>{formOpen ? 'Fermer la saisie' : createLabel}</span>
                </button>
              )}
            </div>
          </div>

          {tab === 'commandes' && (
            <div className="jc-quick-filters" role="group" aria-label="Filtres rapides des commandes">
              {[
                { id: '', label: 'Toutes' },
                { id: 'open', label: 'À traiter' },
                { id: 'pending', label: 'En attente' },
                { id: 'confirmed', label: 'Confirmées' },
                { id: 'fulfilled', label: 'Livrées' },
                { id: 'cancelled', label: 'Annulées' },
              ].map((t) => (
                <button
                  key={t.id || 'all'}
                  type="button"
                  className="jc-quick-filter-btn"
                  aria-pressed={filter === t.id}
                  onClick={() => {
                    setPage(0);
                    setFilter(t.id);
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <fieldset disabled={busy || failed} className="manager-workspace">
        <legend className="sr-only">Module {tab}</legend>

        {/* ===================== CLIENTS ===================== */}
        {tab === 'clients' && (
          <>
            {v2Owner && (
              <div className="jc-quick-filters">
                <button
                  type="button"
                  className="jc-quick-filter-btn"
                  aria-pressed={!archivedClients}
                  onClick={() => {
                    setPage(0);
                    setArchivedClients(false);
                  }}
                >
                  Clients courants
                </button>
                <button
                  type="button"
                  className="jc-quick-filter-btn"
                  aria-pressed={archivedClients}
                  onClick={() => {
                    setPage(0);
                    setArchivedClients(true);
                  }}
                >
                  Clients archivés
                </button>
              </div>
            )}

            {formOpen && (
              <form className="manager-form jc-form-structured" onSubmit={createCustomer}>
                <div className="jc-form-header">
                  <h3>Nouveau client</h3>
                  <button type="button" onClick={() => setFormOpen(false)}>
                    <X size={15} aria-hidden="true" />
                    <span>Fermer</span>
                  </button>
                </div>
                <div className="jc-form-grid">
                  <label>
                    Nom
                    <input
                      required
                      maxLength={100}
                      value={name}
                      placeholder="Ex. Ouédraogo"
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label>
                    Prénom
                    <input
                      maxLength={100}
                      value={firstName}
                      placeholder="Ex. Aminata"
                      onChange={(e) => setFirstName(e.target.value)}
                    />
                  </label>
                  <label className="jc-form-span-full">
                    Téléphone international
                    <input
                      type="tel"
                      required
                      pattern="\+[1-9][0-9]{7,14}"
                      placeholder="+226…"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </label>
                </div>
                <div className="manager-line">
                  <button
                    type="submit"
                    className="jc-v2-primary"
                    disabled={[name.trim(), firstName.trim()].filter(Boolean).join(' ').length > 100}
                  >
                    Enregistrer le client
                  </button>
                  <button type="button" onClick={() => setFormOpen(false)}>
                    Annuler
                  </button>
                </div>
              </form>
            )}

            {busy && data.customers.length === 0 ? (
              <LoadingState label="Chargement des clients…" rows={4} />
            ) : data.customers.length === 0 ? (
              <EmptyState
                title="Aucun client enregistré."
                description="Créez votre première fiche client ou ajustez vos critères de recherche."
                action={
                  <button
                    type="button"
                    className="jc-v2-primary"
                    onClick={() => setFormOpen(true)}
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>Nouveau client</span>
                  </button>
                }
              />
            ) : (
              <div className="jc-data-table">
                <div className="jc-table-head jc-clients-cols" aria-hidden="true">
                  <span>Identité</span>
                  <span>Téléphone</span>
                  <span>Statut</span>
                  <span>Actions</span>
                </div>
                <div className="manager-list jc-table-body">
                  {data.customers.map((c) => {
                    const waLink = clientWhatsAppLink(c.phone);
                    return (
                      <article key={c.id} className="jc-table-row jc-clients-cols">
                        <div className="jc-cell-main">
                          <strong>{c.name}</strong>
                          <span className="jc-cell-sub">Réf. {c.id.slice(0, 8)}</span>
                        </div>
                        <div className="jc-cell-meta">
                          <span>{c.phone || 'Non renseigné'}</span>
                        </div>
                        <div className="jc-cell-status">
                          <StatusBadge tone={c.archived_at ? 'neutral' : 'ok'}>
                            {c.archived_at ? 'Archivé' : 'Actif'}
                          </StatusBadge>
                        </div>
                        <div className="manager-line jc-cell-actions">
                          <button
                            type="button"
                            onClick={() => setDetail({ kind: 'client', id: c.id })}
                          >
                            <Eye size={14} aria-hidden="true" />
                            <span>Consulter la fiche</span>
                          </button>
                          {waLink && (
                            <a
                              className="jc-row-link-btn"
                              href={waLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Contacter ${c.name} sur WhatsApp`}
                            >
                              <MessageCircle size={14} aria-hidden="true" />
                              <span>WhatsApp</span>
                            </a>
                          )}
                          {v2Owner && (
                            <button
                              type="button"
                              className={c.archived_at ? '' : 'jc-v2-danger'}
                              disabled={busy}
                              onClick={() => requestClientArchive(c)}
                            >
                              {c.archived_at ? (
                                <RotateCcw size={14} aria-hidden="true" />
                              ) : (
                                <Archive size={14} aria-hidden="true" />
                              )}
                              <span>
                                {c.archived_at ? 'Restaurer le client' : 'Supprimer le client'}
                              </span>
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {/* ===================== COMMANDES ===================== */}
        {tab === 'commandes' && (
          <>
            {formOpen && (
              <form className="manager-form jc-form-structured" onSubmit={newOrder}>
                <div className="jc-form-header">
                  <h3>Nouvelle commande</h3>
                  <button type="button" onClick={() => setFormOpen(false)}>
                    <X size={15} aria-hidden="true" />
                    <span>Fermer</span>
                  </button>
                </div>
                <p className="manager-footnote">
                  Saisissez les offres convenues avec le client. Une demande WhatsApp ne crée pas
                  automatiquement une commande et ne prouve pas un règlement.
                </p>
                {renewalSource && (
                  <div className="jc-active-filter-bar">
                    <span>
                      Renouvellement lié à l’abonnement échéance {renewalSource.expiresOn}. Le
                      client et la formule d’origine sont imposés ; le prix actif est calculé en
                      base.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setRenewalSource(undefined);
                        setLines([]);
                        setCustomer('');
                        setProduct('');
                        setDuration('');
                      }}
                    >
                      Quitter le renouvellement
                    </button>
                  </div>
                )}

                <div className="jc-form-grid">
                  <label>
                    Rechercher le client
                    <input
                      disabled={!!renewalSource}
                      value={lookup}
                      onChange={(e) => {
                        setLookup(e.target.value);
                        setCustomer('');
                      }}
                      placeholder="Nom du client"
                    />
                  </label>
                  <label>
                    Client
                    <select
                      disabled={!!renewalSource}
                      required
                      value={customer}
                      onChange={(e) => setCustomer(e.target.value)}
                    >
                      <option value="">Sélectionner</option>
                      {renewalSource &&
                        !customerOptions.some((c) => c.id === renewalSource.customerId) && (
                          <option value={renewalSource.customerId}>
                            {renewalSource.customerName}
                          </option>
                        )}
                      {customerOptions.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} — {c.phone}
                        </option>
                      ))}
                    </select>
                  </label>
                  {lookupError && (
                    <p role="alert" className="jc-form-span-full">
                      Recherche indisponible.
                    </p>
                  )}

                  <label>
                    Offre
                    <select
                      disabled={!!renewalSource}
                      value={product}
                      onChange={(e) => {
                        setProduct(e.target.value);
                        setDuration('');
                      }}
                    >
                      <option value="">Sélectionner</option>
                      {data.products
                        .filter((p) => p.active && p.availability !== 'unavailable')
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Formule
                    <select
                      disabled={!!renewalSource}
                      value={duration}
                      onChange={(e) => setDuration(e.target.value)}
                    >
                      <option value="">Sélectionner</option>
                      {data.prices
                        .filter((p) => p.product_id === product && p.active)
                        .map((p) => (
                          <option key={p.duration} value={p.duration}>
                            {p.duration} — {formatFCFA(p.unit_price)} ({productNatureLabel(classifyProductFormula({months:p.months,duration:p.duration}))})
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Quantité
                    <input
                      type="number"
                      min={1}
                      max={99}
                      step={1}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                    />
                  </label>
                  <div className="jc-form-inline-action">
                    <button
                      type="button"
                      disabled={!!renewalSource || !selectedPrice}
                      onClick={append}
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>Ajouter une ligne</span>
                    </button>
                  </div>
                </div>

                {lines.length > 0 && (
                  <div className="jc-order-lines-list">
                    {lines.map((l, i) => (
                      <div className="manager-line" key={l.product_id + l.duration}>
                        <span>
                          <strong>{data.products.find((p) => p.id === l.product_id)?.name}</strong> ·{' '}
                          {l.duration} × {l.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={!!renewalSource}
                          onClick={() => setLines((old) => old.filter((_, j) => j !== i))}
                        >
                          Retirer
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <SummaryBox
                  title="Récapitulatif de la commande"
                  items={[
                    {
                      label: 'Client',
                      value:
                        renewalSource?.customerName ??
                        customerOptions.find((c) => c.id === customer)?.name ??
                        'À sélectionner',
                    },
                    { label: 'Lignes', value: String(lines.length) },
                    { label: 'Total indicatif', value: formatFCFA(orderTotal), strong: true },
                  ]}
                  note="Le total définitif est calculé en base selon les tarifs actifs."
                />

                {lines.length > 0 && !validLines && !busy && (
                  <FeedbackBanner
                    tone="error"
                    message="Une formule de la commande n’est plus disponible. Retirez-la ou sélectionnez une formule active."
                  />
                )}

                <div className="manager-line">
                  <button
                    disabled={!customer || !validLines}
                    type="submit"
                    className="jc-v2-primary"
                  >
                    Créer la commande
                  </button>
                  <button type="button" onClick={() => setFormOpen(false)}>
                    Annuler
                  </button>
                </div>
              </form>
            )}

            {busy && data.orders.length === 0 ? (
              <LoadingState label="Chargement des commandes…" rows={4} />
            ) : data.orders.length === 0 ? (
              <EmptyState
                title="Aucune commande enregistrée."
                description="Créez une commande manuelle ou ajustez le filtre de statut."
              />
            ) : (
              <div className="jc-data-table">
                <div className="jc-table-head jc-orders-cols" aria-hidden="true">
                  <span>Commande &amp; client</span>
                  <span>Statut</span>
                  <span>Date</span>
                  <span>Montant</span>
                  <span>Actions</span>
                </div>
                <div className="manager-list jc-table-body">
                  {data.orders.map((o) => {
                    const needsAction = orderNeedsAction(o.status);
                    const actions = orderActions(o, o.settlement);
                    return (
                      <article
                        key={o.id}
                        className={`jc-table-row jc-orders-cols${needsAction ? ' is-attention' : ''}`}
                      >
                        <div className="jc-cell-main">
                          <strong>
                            {o.id.slice(0, 8)} · {o.jc_customers?.name ?? 'Client'}
                          </strong>
                          <span className="jc-cell-sub">
                            {o.jc_customers?.phone || 'Téléphone non renseigné'}
                          </span>
                        </div>
                        <div className="jc-cell-status">
                          <StatusBadge tone={orderTone(o.status)}>
                            {statusLabels[o.status] ?? o.status}
                          </StatusBadge>
                          {role === 'owner' && <span className="jc-settlement-label">{actions.label}</span>}
                        </div>
                        <div className="jc-cell-meta">
                          <span>{o.created_at.slice(0, 10)}</span>
                        </div>
                        <div className="jc-cell-amount">
                          <strong>{formatFCFA(o.total)}</strong>
                        </div>
                        <div className="manager-line jc-cell-actions">
                          <button
                            type="button"
                            onClick={() => setDetail({ kind: 'order', id: o.id })}
                          >
                            <Eye size={14} aria-hidden="true" />
                            <span>Détails</span>
                          </button>
                          {actions.canPay && (
                            <button type="button" disabled={busy} onClick={() => onOpenPayment(o.id)}>
                              <Wallet size={14} aria-hidden="true" /> Enregistrer un règlement
                            </button>
                          )}
                          {(role === 'owner' ? actions.canConfirm || actions.canDeliver : needsAction) && (
                            <button
                              type="button"
                              className="jc-v2-primary"
                              onClick={() =>
                                void run(() =>
                                  rpc('jc_set_order_status', {
                                    p_order: o.id,
                                    p_status: o.status === 'pending' ? 'confirmed' : 'fulfilled',
                                  })
                                )
                              }
                            >
                              <CheckCircle2 size={14} aria-hidden="true" />
                              <span>{o.status === 'pending' ? 'Confirmer' : 'Marquer livrée'}</span>
                            </button>
                          )}
                          {(role === 'owner' ? actions.canCancel : needsAction) && (
                            <button
                              type="button"
                              className="jc-v2-danger"
                              onClick={() => requestCancelOrder(o)}
                            >
                              <XCircle size={14} aria-hidden="true" />
                              <span>Annuler</span>
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {/* ===================== PAIEMENTS ===================== */}
        {tab === 'paiements' &&
          (role === 'owner' ? (
            <>
              {formOpen && (
                <form className="manager-form jc-form-structured" onSubmit={pay}>
                  <div className="jc-form-header">
                    <h3>Enregistrer un règlement vérifié</h3>
                    <button type="button" onClick={() => setFormOpen(false)}>
                      <X size={15} aria-hidden="true" />
                      <span>Fermer</span>
                    </button>
                  </div>
                  <p className="manager-footnote">
                    Le paiement est réalisé hors de Manager, selon les modalités convenues sur
                    WhatsApp. Vérifiez la transaction dans votre compte prestataire avant de la
                    saisir. Une capture d’écran seule ne suffit pas.
                  </p>
                  <div className="jc-form-grid">
                    <label>
                      Rechercher une commande par client
                      <input
                        value={selectionSearch}
                        onChange={(e) => {
                          setSelectionSearch(e.target.value);
                          setOrder('');
                          setVerified(false);
                        }}
                        placeholder="Nom du client"
                      />
                    </label>
                    <label>
                      Commande confirmée
                      <select
                        required
                        value={order}
                        onChange={(e) => {
                          setOrder(e.target.value);
                          setVerified(false);
                        }}
                      >
                        <option value="">Sélectionner</option>
                        {orderOptions.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.jc_customers?.name ?? 'Client'} · {o.id.slice(0, 8)} —{' '}
                            {formatFCFA(o.total)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {selectionError && (
                      <p role="alert" className="jc-form-span-full">
                        Recherche indisponible.
                      </p>
                    )}
                    {order && (
                      <p className="manager-footnote jc-form-span-full">
                        Solde vérifié :{' '}
                        <strong>{balance === null ? 'Indisponible' : formatFCFA(balance)}</strong>
                      </p>
                    )}
                    <label>
                      Montant FCFA
                      <input
                        type="number"
                        min={1}
                        max={balance ?? undefined}
                        step={1}
                        required
                        value={amount}
                        onChange={(e) => {
                          setAmount(e.target.value);
                          setVerified(false);
                        }}
                      />
                    </label>
                    <label>
                      Moyen
                      <select
                        value={method}
                        onChange={(e) => {
                          setMethod(e.target.value);
                          setVerified(false);
                        }}
                      >
                        {['wave', 'orange', 'moov', 'mtn', 'card', 'cash'].map((m) => (
                          <option key={m} value={m}>
                            {methodLabels[m] ?? m}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="jc-form-span-full">
                      Référence du règlement
                      <input
                        required
                        maxLength={120}
                        value={reference}
                        onChange={(e) => {
                          setReference(e.target.value);
                          setVerified(false);
                        }}
                      />
                    </label>
                  </div>
                  <label className="manager-checkbox">
                    <input
                      type="checkbox"
                      checked={verified}
                      onChange={(e) => setVerified(e.target.checked)}
                    />
                    J’ai vérifié le règlement auprès du prestataire.
                  </label>
                  <div className="manager-line">
                    <button
                      type="submit"
                      className="jc-v2-primary"
                      disabled={!verified || balance === null || balance <= 0 || +amount > balance}
                    >
                      Enregistrer le règlement
                    </button>
                    <button type="button" onClick={() => setFormOpen(false)}>
                      Annuler
                    </button>
                  </div>
                </form>
              )}

              <p className="manager-footnote">
                Règlements vérifiés, classés du plus récent au plus ancien.
              </p>

              {busy && data.payments.length === 0 ? (
                <LoadingState label="Chargement des règlements…" rows={4} />
              ) : data.payments.length === 0 ? (
                <EmptyState title="Aucun règlement enregistré." />
              ) : (
                <div className="jc-data-table">
                  <div className="jc-table-head jc-payments-cols" aria-hidden="true">
                    <span>Montant</span>
                    <span>Moyen</span>
                    <span>Date &amp; référence</span>
                    <span>Actions</span>
                  </div>
                  <div className="manager-list jc-table-body">
                    {data.payments.map((p) => (
                      <article key={p.id} className="jc-table-row jc-payments-cols">
                        <div className="jc-cell-amount">
                          <strong>{formatFCFA(p.amount)}</strong>
                        </div>
                        <div className="jc-cell-status">
                          <StatusBadge tone="ok">{methodLabels[p.method] ?? p.method}</StatusBadge>
                        </div>
                        <div className="jc-cell-meta">
                          <span>
                            {p.verified_at.slice(0, 10)} · Réf. {p.reference}
                          </span>
                        </div>
                        <div className="manager-line jc-cell-actions">
                          <button
                            type="button"
                            onClick={() => setDetail({ kind: 'order', id: p.order_id })}
                          >
                            <Eye size={14} aria-hidden="true" />
                            <span>Détail de la commande</span>
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <FeedbackBanner
              tone="info"
              message="Seul le propriétaire peut enregistrer les règlements."
            />
          ))}

        {/* ===================== ABONNEMENTS STORE ===================== */}
        {tab === 'abonnements' && (
          <>
            <div className="jc-office-toolbar">
              <form
                className="manager-filterbar"
                onSubmit={(e) => {
                  e.preventDefault();
                  setPage(0);
                  setQuery(String(new FormData(e.currentTarget).get('q') ?? ''));
                }}
              >
                <label>
                  <span className="jc-inline-label">
                    <Search size={14} aria-hidden="true" />
                    Rechercher un abonnement
                  </span>
                  <input name="q" placeholder="Client, téléphone ou service" maxLength={100} />
                </label>
                <label>
                  Rechercher par
                  <select
                    aria-label="Rechercher par"
                    value={searchField}
                    onChange={(e) => {
                      setPage(0);
                      setSearchField(e.target.value);
                    }}
                  >
                    <option value="name">Nom et prénom</option>
                    <option value="phone">Téléphone</option>
                    <option value="product">Service</option>
                  </select>
                </label>
                <button type="submit" disabled={busy}>
                  Rechercher
                </button>
              </form>
            </div>

            {formOpen && (
              <form className="manager-form jc-form-structured" onSubmit={activate}>
                <div className="jc-form-header">
                  <h3>Activer un abonnement livré</h3>
                  <button type="button" onClick={() => setFormOpen(false)}>
                    <X size={15} aria-hidden="true" />
                    <span>Fermer</span>
                  </button>
                </div>
                <div className="jc-form-grid">
                  <label>
                    Rechercher un article livré
                    <input
                      value={selectionSearch}
                      onChange={(e) => {
                        setSelectionSearch(e.target.value);
                        setItem('');
                      }}
                      placeholder="Nom de l’offre"
                    />
                  </label>
                  <label>
                    Article de commande
                    <select
                      required
                      value={item}
                      onChange={(e) => {
                        setItem(e.target.value);
                        setUnit('1');
                      }}
                    >
                      <option value="">Sélectionner</option>
                      {itemOptions
                        .filter((i) => (i.jc_subscriptions?.length ?? 0) < i.quantity)
                        .map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.jc_orders?.jc_customers?.name ?? 'Client'} · {i.product_name} ·{' '}
                            {i.duration} · {i.order_id.slice(0, 8)}
                          </option>
                        ))}
                    </select>
                  </label>
                  {selectionError && (
                    <p role="alert" className="jc-form-span-full">
                      Recherche indisponible.
                    </p>
                  )}
                  <label>
                    Numéro d’unité
                    <select
                      required
                      value={freeUnits.includes(+unit) ? unit : ''}
                      onChange={(e) => setUnit(e.target.value)}
                    >
                      <option value="">Choisir une unité</option>
                      {freeUnits.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Date de début
                    <input
                      type="date"
                      required
                      value={start}
                      onChange={(e) => setStart(e.target.value)}
                    />
                  </label>
                </div>
                <div className="manager-line">
                  <button
                    type="submit"
                    className="jc-v2-primary"
                    disabled={!item || !freeUnits.includes(+unit)}
                  >
                    Activer
                  </button>
                  <button type="button" onClick={() => setFormOpen(false)}>
                    Annuler
                  </button>
                </div>
              </form>
            )}

            {busy && data.subscriptions.length === 0 ? (
              <LoadingState label="Chargement des abonnements Store…" rows={4} />
            ) : data.subscriptions.length === 0 ? (
              <EmptyState title="Aucun abonnement activé." />
            ) : (
              <div className="jc-data-table">
                <div className="jc-table-head jc-subs-cols" aria-hidden="true">
                  <span>Client &amp; offre</span>
                  <span>Statut</span>
                  <span>Validité</span>
                  <span>Unité &amp; contact</span>
                  <span>Actions</span>
                </div>
                <div className="manager-list jc-table-body">
                  {data.subscriptions.map((s) => {
                    const todayStr = new Date().toISOString().slice(0, 10);
                    const st = subscriptionStatus(s.starts_on, s.expires_on, todayStr);
                    const tone: StatusTone =
                      st === 'Actif'
                        ? 'ok'
                        : st === 'À renouveler'
                          ? 'warn'
                          : st === 'Expiré'
                            ? 'danger'
                            : 'info';
                    const customerName =
                      s.jc_order_items?.jc_orders?.jc_customers?.name ?? 'Client non renseigné';
                    const customerPhone = s.jc_order_items?.jc_orders?.jc_customers?.phone;
                    const waLink = subscriptionWhatsAppLink(
                      customerPhone,
                      customerName,
                      s.jc_order_items?.product_name ?? 'Abonnement',
                      s.expires_on
                    );

                    return (
                      <article
                        key={s.id}
                        className="jc-subscription-card jc-table-row jc-subs-cols"
                      >
                        <div className="jc-cell-main">
                          <strong>
                            {customerName} · {s.jc_order_items?.product_name ?? 'Abonnement'}
                          </strong>
                          <span className="jc-cell-sub">{s.jc_order_items?.duration}</span>
                        </div>
                        <div className="jc-cell-status">
                          <StatusBadge
                            tone={tone}
                            className={
                              'jc-status jc-status-' +
                              ({
                                Expiré: 'expired',
                                'À renouveler': 'due',
                                Actif: 'active',
                                Planifié: 'planned',
                              }[st] ?? 'active')
                            }
                          >
                            {st}
                          </StatusBadge>
                        </div>
                        <div className="jc-cell-dates">
                          <dl className="jc-subscription-dates">
                            <div>
                              <dt>Date de début</dt>
                              <dd>{s.starts_on}</dd>
                            </div>
                            <div>
                              <dt>Fin de validité (non incluse)</dt>
                              <dd>{s.expires_on}</dd>
                            </div>
                          </dl>
                        </div>
                        <div className="jc-cell-meta">
                          <span>Téléphone : {customerPhone ?? 'Non renseigné'}</span>
                          <span>Unité {s.unit_number}</span>
                        </div>
                        <div className="manager-line jc-cell-actions">
                          {s.jc_order_items?.jc_orders?.customer_id && (
                            <button
                              type="button"
                              onClick={() =>
                                setDetail({
                                  kind: 'client',
                                  id: s.jc_order_items!.jc_orders!.customer_id,
                                })
                              }
                            >
                              Fiche client
                            </button>
                          )}
                          {s.jc_order_items?.order_id && (
                            <button
                              type="button"
                              onClick={() =>
                                setDetail({ kind: 'order', id: s.jc_order_items!.order_id })
                              }
                            >
                              Voir la commande et le règlement
                            </button>
                          )}
                          {waLink && (
                            <a
                              className="jc-row-link-btn"
                              href={waLink}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <MessageCircle size={14} aria-hidden="true" />
                              <span>WhatsApp</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => void renew(s.id)}
                            disabled={s.starts_on > todayStr}
                          >
                            <CalendarClock size={14} aria-hidden="true" />
                            <span>Préparer le renouvellement</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {/* ===================== CATALOGUE ===================== */}
        {tab === 'catalogue' &&
          (busy ? (
            <LoadingState label="Chargement du catalogue…" rows={4} />
          ) : failed ? (
            <FeedbackBanner tone="error" message="Contrôle indisponible." />
          ) : (
            <ManagerCatalogueWorkspace
              client={client}
              role={role}
              products={data.products}
              prices={data.prices}
              counts={catalogueCounts}
              onOpenPromotions={role === 'owner' ? onOpenPromotions : undefined}
              onCreated={async () => {
                await load();
                onChanged();
              }}
            />
          ))}

        {/* ===================== PROMOTIONS ===================== */}
        {tab === 'promotions' &&
          role === 'owner' &&
          (busy ? (
            <LoadingState label="Chargement des promotions…" rows={4} />
          ) : failed ? (
            <FeedbackBanner tone="error" message="Promotions indisponibles." />
          ) : (
            <ManagerPromotions
              client={client}
              products={data.products}
              prices={data.prices}
            />
          ))}
      </fieldset>

      {detail && !busy && !failed && (
        <ManagerRecordDetail
          key={detail.kind + detail.id}
          client={client}
          role={role}
          kind={detail.kind}
          id={detail.id}
          onClose={() => setDetail(null)}
          onOrder={(id) => setDetail({ kind: 'order', id })}
          onPayment={onOpenPayment}
          onArchiveClient={v2Owner ? requestClientArchive : undefined}
        />
      )}

      {tab !== 'catalogue' && tab !== 'promotions' && (
        <div className="manager-line jc-pagination-bar">
          <button
            type="button"
            disabled={busy || page === 0}
            onClick={() => setPage((n) => n - 1)}
          >
            Page précédente
          </button>
          <span>
            Page {page + 1} · {PAGE_SIZE} entrées maximum
          </span>
          <button
            type="button"
            disabled={busy || count === null || (page + 1) * PAGE_SIZE >= count}
            onClick={() => setPage((n) => n + 1)}
          >
            Page suivante
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setFailed(false);
              setMessage('');
              load()
                .catch(() => setFailed(true))
                .finally(() => setBusy(false));
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Actualiser les listes</span>
          </button>
        </div>
      )}

      <ConfirmDialog
        request={confirmRequest}
        busy={busy}
        onClose={() => setConfirmRequest(null)}
      />
    </section>
  );
}
