import React, { useEffect, useMemo, useState, useRef } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Plus, X, RefreshCw, MessageCircle, Eye, Archive, RotateCcw, Search, Download, ArrowUpDown, Copy, Check, CalendarPlus, Trash2, ChevronDown, MoreHorizontal } from 'lucide-react';
import type { StaffRole } from '../domain/dashboard';
import {
  customerRemovalError,
  customerRemovalPrompt,
  type CustomerLifecycleView,
  type CustomerRemovalAction,
} from '../domain/customerRemovals';
import { customerPhoneValue, customerSearchTerm } from '../domain/customerEdit';
import { CustomerPhoneInput } from './CustomerPhoneInput';
import { ManagerRecordDetail } from './ManagerRecordDetail';
import { CustomerAuditPanel } from './CustomerAuditPanel';
import { searchPattern, PAGE_SIZE, subscriptionStatus } from '../domain/operationHelpers';
import { ManagerCatalogueWorkspace } from '../../../manager/ManagerCatalogueWorkspace';
import { ManagerPromotions } from '../../catalogue/ui/ManagerPromotions';
import {
  buildClientSubscriptionIndex,
  computeClientPortfolioMetrics,
  filterClientsBySegment,
  type ClientSegmentFilter,
  type InsightSubscriptionRow,
} from '../../subscriptions/domain/clientSubscriptionInsights';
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
  type ConfirmRequest,
  type StatusTone,
} from '../../../shared/ui/ManagerPrimitives';
import { clientWhatsAppLink, subscriptionWhatsAppLink } from '../domain/phase4Helpers';
import {
  buildLegacySubscriptionsCsv,
  csvExportFilename,
  downloadCsvFile,
} from '../domain/managerCsvExport';
import { downloadExcelWorkbook } from '../domain/excelWorkbook';
import { buildClientsExcelSheets } from '../domain/managerExcelExports';
import {
  CLIENT_SORT_OPTIONS,
  LEGACY_SUBSCRIPTION_SORT_OPTIONS,
  clientOrderColumn,
  sortLegacySubscriptions,
  type ClientSortKey,
  type LegacySubscriptionSortKey,
} from '../domain/managerSorting';
import {
  readClientListPrefs,
  writeClientListPrefs,
} from '../domain/managerPreferences';

type Customer = {
  id: string;
  name: string;
  phone: string;
  archived_at?: string | null;
  trashed_at?: string | null;
  trash_from?: string | null;
};
type Product = CatalogueProduct;
type Price = CataloguePrice;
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
  subscriptions: Subscription[];
};

const blank: Data = {
  customers: [],
  products: [],
  prices: [],
  subscriptions: [],
};

// PostgREST can return fewer rows than requested. Keep the server totals and
// follow the stable order so added offers remain searchable beyond page one.
async function cataloguePages<T>(read: (start: number, end: number) => PromiseLike<{
  data: T[] | null;
  count: number | null;
  error: unknown;
}>) {
  const data: T[] = [];
  let total: number | null = null;
  do {
    const page = await read(data.length, data.length + 199);
    if (page.error || !page.data || page.count === null ||
        (total !== null && total !== page.count)) {
      throw Error('Catalogue unavailable or changed while loading');
    }
    total = page.count;
    if (!page.data.length && data.length < total) throw Error('Incomplete catalogue');
    data.push(...page.data);
  } while (data.length < total);
  return { data, count: total, error: null };
}

export type ManagerModule = 'clients' | 'abonnements' | 'catalogue' | 'promotions';

export function ManagerOperations({
  client,
  role,
  tab,
  v2Enabled,
  catalogueRevision = 0,
  initialFilter,
  initialQuery = '',
  initialClientId = null,
  openCreateSeq = 0,
  onDueChange,
  onChanged,
  onDenied,
  onOpenPromotions,
  onCreateSubscriptionForClient,
  onOpenSubscription,
}: {
  client: SupabaseClient;
  role: StaffRole;
  tab: ManagerModule;
  v2Enabled?: boolean;
  catalogueRevision?: number;
  initialFilter?: string;
  initialQuery?: string;
  initialClientId?: string | null;
  openCreateSeq?: number;
  onDueChange?: (selected: boolean) => void;
  onChanged: () => void;
  onDenied: () => void;
  onOpenPromotions?: () => void;
  onCreateSubscriptionForClient?: (customer: { id: string; name: string; phone: string }) => void;
  onOpenSubscription?: (subscriptionId: string, customerName?: string) => void;
}) {
  const v2Owner = role === 'owner' && (v2Enabled ?? import.meta.env.VITE_MANAGER_V2 === 'true');
  const [clientView, setClientView] = useState<CustomerLifecycleView>('active');
  const [auditMode, setAuditMode] = useState(false);
  const [auditRev, setAuditRev] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [mobileViewsOpen, setMobileViewsOpen] = useState(false);
  const [mobileClientMenu, setMobileClientMenu] = useState<Customer | null>(null);
  const lastCreateSeq = useRef(0);
  const clientNameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!mobileViewsOpen && !mobileClientMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileViewsOpen(false);
        setMobileClientMenu(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileViewsOpen, mobileClientMenu]);

  useEffect(() => {
    if (tab !== 'clients' || !openCreateSeq || openCreateSeq === lastCreateSeq.current) return;
    lastCreateSeq.current = openCreateSeq;
    setAuditMode(false);
    setClientView('active');
    setFormOpen(true);
  }, [tab, openCreateSeq]);

  useEffect(() => {
    if (!formOpen || tab !== 'clients') return;
    const raf = window.requestAnimationFrame(() => {
      clientNameInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [formOpen, tab]);
  const savedClientPrefs = useRef(readClientListPrefs()).current;
  const hasExplicitClientJump = Boolean(initialQuery) || Boolean(initialFilter);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [clientSegment, setClientSegment] = useState<ClientSegmentFilter>(() =>
    hasExplicitClientJump ? 'all' : savedClientPrefs.clientSegment
  );
  const [copiedPhoneId, setCopiedPhoneId] = useState<string | null>(null);
  const [portfolioSubs, setPortfolioSubs] = useState<InsightSubscriptionRow[]>([]);
  const [portfolioToday, setPortfolioToday] = useState(() => new Date().toISOString().slice(0, 10));
  const [portfolioReady, setPortfolioReady] = useState(false);

  const [data, setData] = useState<Data>(blank);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState(initialQuery);
  const [searchDraft, setSearchDraft] = useState(initialQuery);
  const [searchField, setSearchField] = useState<string>(() =>
    tab === 'clients' ? savedClientPrefs.searchField : 'name'
  );
  const searchValue = searchField === 'phone' ? customerSearchTerm(query) : query;
  const [clientSort, setClientSort] = useState<ClientSortKey>(() => savedClientPrefs.clientSort);
  const [subSort, setSubSort] = useState<LegacySubscriptionSortKey>('start_desc');
  const didMountClientPrefs = useRef(false);
  useEffect(() => {
    if (tab !== 'clients') return;
    if (!didMountClientPrefs.current) {
      didMountClientPrefs.current = true;
      return;
    }
    writeClientListPrefs({ clientSort, searchField, clientSegment });
  }, [tab, clientSort, searchField, clientSegment]);
  const [filter, setFilter] = useState(initialFilter ?? '');
  useEffect(() => {
    onDueChange?.(filter === 'due');
  }, [filter, onDueChange]);
  const [count, setCount] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ kind: 'client'; id: string } | null>(
    initialClientId ? { kind: 'client', id: initialClientId } : null
  );
  const [catalogueCounts, setCatalogueCounts] = useState<CatalogueCounts>({
    products: null,
    prices: null,
  });

  const [name, setName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [phone, setPhone] = useState('');
  const cleanPhone = customerPhoneValue(phone, true);
  const mounted = useRef(true);
  const writing = useRef(false);
  const pendingRequest = useRef<PendingOperation | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const lastCatalogueRevision = useRef(catalogueRevision);
  const catalogueRequest = useRef(0);
  const load = async () => {
    const request = ++catalogueRequest.current;
    const access = await client.rpc('jc_my_role');
    if (access.error || access.data !== role) {
      onDenied();
      throw Error('Access denied');
    }
    const offset = page * PAGE_SIZE;

    const cOrder = clientOrderColumn(clientSort);
    const buildCustomersQuery = (withTrashCols: boolean) => {
      let q = client
        .from('jc_customers')
        .select(
          v2Owner
            ? withTrashCols
              ? 'id,name,phone,archived_at,trashed_at,trash_from'
              : 'id,name,phone,archived_at'
            : 'id,name,phone',
          { count: 'exact' }
        )
        .order(cOrder.column, { ascending: cOrder.ascending })
        .order('id')
        .range(offset, offset + PAGE_SIZE - 1);
      if (tab === 'clients' && v2Owner) {
        if (withTrashCols) {
          if (clientView === 'trash') {
            q = q.not('trashed_at', 'is', null);
          } else if (clientView === 'archived') {
            q = q.not('archived_at', 'is', null).is('trashed_at', null);
          } else {
            q = q.is('archived_at', null).is('trashed_at', null);
          }
        } else if (clientView === 'archived') {
          q = q.not('archived_at', 'is', null);
        } else {
          q = q.is('archived_at', null);
        }
      }
      if (tab === 'clients' && query.trim()) {
        q = q.ilike(searchField === 'phone' ? 'phone' : 'name', searchPattern(searchValue));
      }
      return q;
    };

    const loadCustomers = async () => {
      const primary = await buildCustomersQuery(true);
      if (
        primary.error &&
        v2Owner &&
        (String(primary.error.code ?? '') === '42703' ||
          String(primary.error.message ?? '').toLowerCase().includes('trashed_at'))
      ) {
        if (clientView === 'trash') {
          return { data: [], error: null, count: 0 };
        }
        return buildCustomersQuery(false);
      }
      return primary;
    };

    const today = new Date().toISOString().slice(0, 10);
    const week = new Date(today + 'T00:00:00Z');
    week.setUTCDate(week.getUTCDate() + 7);

    let subscriptionQuery = client
      .from('jc_subscriptions')
      .select(
        'id,order_item_id,unit_number,starts_on,expires_on,jc_order_items!inner(product_name,duration,order_id,jc_orders!inner(customer_id,jc_customers!inner(name,phone)))',
        { count: 'exact' }
      )
      .order(subSort === 'start_desc' ? 'starts_on' : 'expires_on', {
        ascending: subSort !== 'expiry_desc' && subSort !== 'start_desc',
      })
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (tab === 'abonnements' && query.trim()) {
      const field =
        searchField === 'phone'
          ? 'jc_order_items.jc_orders.jc_customers.phone'
          : searchField === 'product'
            ? 'jc_order_items.product_name'
            : 'jc_order_items.jc_orders.jc_customers.name';
      subscriptionQuery = subscriptionQuery.ilike(field, searchPattern(searchValue));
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
      tab === 'clients' ? loadCustomers() : empty,
      tab === 'catalogue' || tab === 'promotions'
        ? cataloguePages<Product>((start, end) => client
            .from('jc_products')
            .select('id,name,category,active,availability,base_price,base_duration', {
              count: 'exact',
            })
            .order('name')
            .order('id')
            .range(start, end))
        : empty,
      tab === 'catalogue' || tab === 'promotions'
        ? cataloguePages<Price>((start, end) => client
            .from('jc_prices')
            .select('product_id,duration,unit_price,months,active', { count: 'exact' })
            .order('product_id')
            .order('duration')
            .range(start, end))
        : empty,
      tab === 'abonnements' ? subscriptionQuery : empty,
    ]);

    if (results.some((r) => r.error)) {
      if (mounted.current && tab !== 'catalogue') setData(blank);
      throw Error('Data unavailable');
    }
    const recheck = await client.rpc('jc_my_role');
    if (recheck.error || recheck.data !== role) {
      onDenied();
      throw Error('Access denied');
    }
    if (mounted.current && (tab !== 'catalogue' || request === catalogueRequest.current)) {
      setCount(
        tab === 'clients' ? results[0].count : tab === 'abonnements' ? results[3].count : null
      );
      setCatalogueCounts({ products: results[1].count, prices: results[2].count });
      const loaded = Object.fromEntries(
        Object.keys(blank).map((key, i) => [key, results[i].data ?? []])
      ) as unknown as Data;
      if (tab === 'abonnements' && ['name_asc', 'name_desc', 'service_asc'].includes(subSort)) {
        loaded.subscriptions = sortLegacySubscriptions(loaded.subscriptions, subSort);
      }
      setData(loaded);
    }
  };

  useEffect(() => {
    if (tab !== 'clients') return;
    if (searchDraft === query) return;
    const timer = window.setTimeout(() => {
      setPage(0);
      setQuery(searchDraft);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [searchDraft, query, tab]);

  useEffect(() => {
    if (tab !== 'clients' || !v2Owner || clientView !== 'active' || auditMode) return;
    let live = true;
    void (async () => {
      try {
        const collected: InsightSubscriptionRow[] = [];
        let serverToday = new Date().toISOString().slice(0, 10);
        for (let pageIndex = 0; pageIndex < 15; pageIndex += 1) {
          const res = await client.rpc('jc_list_subscriptions_v2', {
            p_query: '',
            p_status: 'all',
            p_offset: pageIndex * 30,
            p_customer: null,
          });
          if (res.error || !res.data || typeof res.data !== 'object') break;
          const payload = res.data as {
            today?: string;
            count?: number;
            rows?: InsightSubscriptionRow[];
          };
          if (typeof payload.today === 'string') serverToday = payload.today;
          const chunk = Array.isArray(payload.rows) ? payload.rows : [];
          collected.push(...chunk);
          const total = typeof payload.count === 'number' ? payload.count : collected.length;
          if (chunk.length < 30 || collected.length >= total) break;
        }
        if (live) {
          setPortfolioToday(serverToday);
          setPortfolioSubs(collected);
          setPortfolioReady(true);
        }
      } catch {
        // Non-blocking enrichment; Clients table still works without subscription overlay.
      }
    })();
    return () => {
      live = false;
    };
  }, [client, tab, v2Owner, clientView, auditMode, auditRev]);

  const subscriptionIndex = useMemo(
    () => buildClientSubscriptionIndex(portfolioSubs, portfolioToday),
    [portfolioSubs, portfolioToday]
  );

  const portfolioMetrics = useMemo(
    () => computeClientPortfolioMetrics(data.customers, subscriptionIndex),
    [data.customers, subscriptionIndex]
  );

  const displayedCustomers = useMemo(() => {
    if (tab !== 'clients' || !v2Owner || clientView !== 'active') return data.customers;
    return filterClientsBySegment(data.customers, subscriptionIndex, clientSegment);
  }, [tab, v2Owner, clientView, data.customers, subscriptionIndex, clientSegment]);

  const copyClientPhone = (id: string, phoneVal: string) => {
    if (!phoneVal || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(phoneVal).then(() => {
      setCopiedPhoneId(id);
      window.setTimeout(() => setCopiedPhoneId((cur) => (cur === id ? null : cur)), 1800);
    });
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
  }, [page, filter, query, searchField, clientView, clientSort, subSort]);

  // Refresh totals without clearing a draft or leaving the selected catalogue tab.
  useEffect(() => {
    if (tab !== 'catalogue' || lastCatalogueRevision.current === catalogueRevision) return;
    lastCatalogueRevision.current = catalogueRevision;
    void load().then(() => {
      if (mounted.current) setFailed(false);
    }).catch(() => {
      if (mounted.current) setMessage('Catalogue indisponible. Les totaux peuvent avoir changé.');
    });
  }, [catalogueRevision, tab]);

  const run = async (action: () => Promise<void>) => {
    if (busy || writing.current) return;
    writing.current = true;
    setBusy(true);
    setMessage('');
    try {
      await action();
      if (!mounted.current) return;
      setMessage('Opération enregistrée.');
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

  const requestClientRemoval = (c: Customer, action: CustomerRemovalAction) => {
    const prompt = customerRemovalPrompt(action, c.name, c.trash_from);
    setConfirmRequest({
      title: prompt.title,
      message: prompt.message,
      confirmLabel: prompt.confirmLabel,
      confirmationWord: prompt.confirmationWord,
      tone: prompt.tone,
      onConfirm: async () => {
        if (busy || writing.current) return;
        writing.current = true;
        setBusy(true);
        setMessage('');
        try {
          const r =
            action === 'archive'
              ? await client.rpc('jc_archive_customer_v2', { p_id: c.id })
              : action === 'unarchive'
                ? await client.rpc('jc_restore_customer_v2', { p_id: c.id })
                : await client.rpc('jc_manage_customer_removal_v2', {
                    p_id: c.id,
                    p_action: action,
                    p_confirm: prompt.confirmationWord ?? null,
                  });
          if (r.error) {
            setMessage(customerRemovalError(r.error.code, r.error.message));
            return;
          }
          if (r.data !== c.id) throw Error();
          setDetail(null);
          setMessage(prompt.success);
          setAuditRev((v) => v + 1);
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

  const requestClientArchive = (c: Customer) => {
    requestClientRemoval(c, c.archived_at ? 'unarchive' : 'archive');
  };

  const createCustomer = (e: React.FormEvent, openSubAfter = false) => {
    e.preventDefault();
    const fullName = [name.trim(), firstName.trim()].filter(Boolean).join(' ');
    if (cleanPhone === null || !name.trim() || fullName.length > 100) {
      return;
    }
    void run(async () => {
      let createdCustomer: { id: string; name: string; phone: string } | null = null;
      if (openSubAfter && v2Owner && onCreateSubscriptionForClient) {
        const newId = crypto.randomUUID();
        const r = await client.rpc('jc_create_customer_v2', {
          p_id: newId,
          p_name: fullName,
          p_phone: cleanPhone || null,
        });
        if (r.error || r.data !== newId) throw Error('Customer create failed');
        createdCustomer = { id: newId, name: fullName, phone: cleanPhone };
      } else {
        await submitOperation('customer', {
          name: fullName,
          phone: cleanPhone,
        });
      }
      setName('');
      setFirstName('');
      setPhone('');
      setFormOpen(false);
      setAuditRev((v) => v + 1);
      if (createdCustomer && onCreateSubscriptionForClient) {
        onCreateSubscriptionForClient(createdCustomer);
      }
    });
  };

  const filterOptions =
    tab === 'abonnements'
      ? [
          ['due', 'À renouveler sous 7 jours'],
          ['active', 'Actifs'],
          ['planned', 'Planifiés'],
          ['expired', 'Expirés'],
        ]
      : [];

  const showCreateButton = tab === 'clients';

  const exportCurrentTabCsv = async () => {
    if (exportingCsv || (tab !== 'clients' && tab !== 'abonnements')) return;
    setExportingCsv(true);
    setMessage('');
    try {
      const access = await client.rpc('jc_my_role');
      if (access.error || access.data !== role) {
        onDenied();
        return;
      }

      const maxRows = 5000;
      const batchSize = 200;

      if (tab === 'clients') {
        const cOrder = clientOrderColumn(clientSort);
        const collected: Customer[] = [];
        let offset = 0;
        while (collected.length < maxRows) {
          let q = client
            .from('jc_customers')
            .select(v2Owner ? 'id,name,phone,archived_at,trashed_at' : 'id,name,phone')
            .order(cOrder.column, { ascending: cOrder.ascending })
            .order('id')
            .range(offset, offset + batchSize - 1);
          if (v2Owner) {
            if (clientView === 'trash') {
              q = q.not('trashed_at', 'is', null);
            } else if (clientView === 'archived') {
              q = q.not('archived_at', 'is', null).is('trashed_at', null);
            } else {
              q = q.is('archived_at', null).is('trashed_at', null);
            }
          }
          if (query.trim()) {
            q = q.ilike(searchField === 'phone' ? 'phone' : 'name', searchPattern(searchValue));
          }
          let res: {
            data: unknown[] | null;
            error: { code?: string; message?: string } | null;
          } = await q;
          if (
            res.error &&
            v2Owner &&
            (String(res.error.code ?? '') === '42703' ||
              String(res.error.message ?? '').toLowerCase().includes('trashed_at'))
          ) {
            if (clientView === 'trash') break;
            let fallbackQ = client
              .from('jc_customers')
              .select('id,name,phone,archived_at')
              .order(cOrder.column, { ascending: cOrder.ascending })
              .order('id')
              .range(offset, offset + batchSize - 1);
            fallbackQ =
              clientView === 'archived'
                ? fallbackQ.not('archived_at', 'is', null)
                : fallbackQ.is('archived_at', null);
            if (query.trim()) {
              fallbackQ = fallbackQ.ilike(
                searchField === 'phone' ? 'phone' : 'name',
                searchPattern(searchValue)
              );
            }
            res = await fallbackQ;
          }
          if (res.error || !res.data) throw Error();
          const batch = res.data as unknown as Customer[];
          collected.push(...batch);
          if (batch.length < batchSize) break;
          offset += batchSize;
        }
        const viewLabel =
          clientView === 'trash'
            ? 'Corbeille'
            : clientView === 'archived'
              ? 'Archivés'
              : 'Actifs';
        const cumulativeValueByCustomerId = new Map<string, number>();
        for (const sub of portfolioSubs as Array<{
          customer_id?: string;
          catalogue_price?: number | null;
          latest_catalogue_price?: number | null;
          status?: string;
        }>) {
          if (!sub.customer_id || sub.status === 'cancelled' || sub.status === 'draft') continue;
          const amount = Number(sub.latest_catalogue_price ?? sub.catalogue_price ?? 0);
          if (Number.isFinite(amount) && amount > 0) {
            cumulativeValueByCustomerId.set(
              sub.customer_id,
              (cumulativeValueByCustomerId.get(sub.customer_id) ?? 0) + amount
            );
          }
        }
        downloadExcelWorkbook(
          csvExportFilename(
            'clients',
            clientView === 'trash' ? 'corbeille' : clientView === 'archived' ? 'archives' : 'actifs'
          ),
          buildClientsExcelSheets(collected, subscriptionIndex, {
            viewLabel,
            cumulativeValueByCustomerId,
          })
        );
        if (mounted.current) {
          setMessage(`Export Excel (.xlsx) prêt (${collected.length} client${collected.length > 1 ? 's' : ''}).`);
        }
        return;
      }

      const todayStr = new Date().toISOString().slice(0, 10);
      const weekDate = new Date(todayStr + 'T00:00:00Z');
      weekDate.setUTCDate(weekDate.getUTCDate() + 7);
      const collectedSubs: Subscription[] = [];
      let offset = 0;
      while (collectedSubs.length < maxRows) {
        let q = client
          .from('jc_subscriptions')
          .select(
            'id,order_item_id,unit_number,starts_on,expires_on,jc_order_items!inner(product_name,duration,order_id,jc_orders!inner(customer_id,jc_customers!inner(name,phone)))'
          )
          .order(subSort === 'start_desc' ? 'starts_on' : 'expires_on', {
            ascending: subSort !== 'expiry_desc' && subSort !== 'start_desc',
          })
          .order('id')
          .range(offset, offset + batchSize - 1);
        if (query.trim()) {
          const field =
            searchField === 'phone'
              ? 'jc_order_items.jc_orders.jc_customers.phone'
              : searchField === 'product'
                ? 'jc_order_items.product_name'
                : 'jc_order_items.jc_orders.jc_customers.name';
          q = q.ilike(field, searchPattern(searchValue));
        }
        if (filter === 'planned') q = q.gt('starts_on', todayStr);
        if (filter === 'due') {
          q = q
            .lte('starts_on', todayStr)
            .gt('expires_on', todayStr)
            .lte('expires_on', weekDate.toISOString().slice(0, 10));
        }
        if (filter === 'expired') q = q.lte('expires_on', todayStr);
        if (filter === 'active') q = q.lte('starts_on', todayStr).gt('expires_on', todayStr);
        const res = await q;
        if (res.error || !res.data) throw Error();
        const batch = res.data as unknown as Subscription[];
        collectedSubs.push(...batch);
        if (batch.length < batchSize) break;
        offset += batchSize;
      }

      const sortedExportSubs = sortLegacySubscriptions(collectedSubs, subSort);

      downloadCsvFile(
        csvExportFilename('abonnements-store', filter || 'tous'),
        buildLegacySubscriptionsCsv(
          sortedExportSubs.map((s) => ({
            id: s.id,
            customer_name: s.jc_order_items?.jc_orders?.jc_customers?.name ?? '',
            phone: s.jc_order_items?.jc_orders?.jc_customers?.phone ?? '',
            product_name: s.jc_order_items?.product_name ?? '',
            duration: s.jc_order_items?.duration ?? '',
            status: subscriptionStatus(s.starts_on, s.expires_on, todayStr),
            starts_on: s.starts_on,
            expires_on: s.expires_on,
          }))
        )
      );
      if (mounted.current) {
        setMessage(
          `Export Excel (.xlsx) prêt (${collectedSubs.length} abonnement${collectedSubs.length > 1 ? 's' : ''}).`
        );
      }
    } catch {
      if (mounted.current) {
        setMessage('Export Excel indisponible. Vérifiez la connexion et réessayez.');
      }
    } finally {
      if (mounted.current) setExportingCsv(false);
    }
  };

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

      {tab !== 'catalogue' && tab !== 'promotions' && !(tab === 'clients' && auditMode) && (
        <div className="jc-module-bar">
          <div className="manager-filterbar">
            {tab === 'clients' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = new FormData(e.currentTarget).get('q');
                  const text = String(v ?? '');
                  setSearchDraft(text);
                  setPage(0);
                  setQuery(text);
                }}
              >
                <label>
                  <span className="jc-inline-label">
                    <Search size={14} aria-hidden="true" />
                    Rechercher un client
                  </span>
                  <input
                    name="q"
                    value={searchDraft}
                    onChange={(e) => setSearchDraft(e.target.value)}
                    placeholder="Nom ou téléphone"
                    maxLength={100}
                  />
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
                <label>
                  <span className="jc-inline-label">
                    <ArrowUpDown size={14} aria-hidden="true" />
                    Trier par
                  </span>
                  <select
                    aria-label="Trier les clients"
                    value={clientSort}
                    disabled={busy}
                    onChange={(e) => {
                      setPage(0);
                      setClientSort(e.target.value as ClientSortKey);
                    }}
                  >
                    {CLIENT_SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" disabled={busy}>
                  Rechercher
                </button>
              </form>
            ) : (
              <>
                {filterOptions.length > 0 && (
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
                )}
                {tab === 'abonnements' && (
                  <label>
                    <span className="jc-inline-label">
                      <ArrowUpDown size={14} aria-hidden="true" />
                      Trier par
                    </span>
                    <select
                      aria-label="Trier les abonnements"
                      value={subSort}
                      disabled={busy}
                      onChange={(e) => {
                        setPage(0);
                        setSubSort(e.target.value as LegacySubscriptionSortKey);
                      }}
                    >
                      {LEGACY_SUBSCRIPTION_SORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            <div className="jc-module-bar-right">
              <span className="jc-count-pill">{count ?? '—'} {count !== null && count > 1 ? 'résultats' : 'résultat'}</span>
              <button
                type="button"
                disabled={busy || exportingCsv || (count !== null && count === 0)}
                onClick={() => void exportCurrentTabCsv()}
                title="Exporter la liste filtrée au format Excel (.xlsx)"
              >
                <Download size={15} aria-hidden="true" />
                <span>{exportingCsv ? 'Export…' : 'Exporter Excel'}</span>
              </button>
              {showCreateButton && (
                <button
                  type="button"
                  className={v2Owner ? 'jc-v2-primary jc-v2-mobile-hide' : 'jc-v2-primary'}
                  disabled={busy}
                  aria-expanded={formOpen}
                  onClick={() => setFormOpen((v) => !v)}
                >
                  {formOpen ? (
                    <X size={15} aria-hidden="true" />
                  ) : (
                    <Plus size={15} aria-hidden="true" />
                  )}
                  <span>{formOpen ? 'Fermer la saisie' : 'Nouveau client'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <fieldset disabled={busy || failed} className="manager-workspace">
        <legend className="sr-only">Module {tab}</legend>

        {/* ===================== CLIENTS ===================== */}
        {tab === 'clients' && (
          <>
            {v2Owner && (
              <>
                <div className="jc-quick-filters jc-desktop-client-views" role="group" aria-label="Vues des fiches clients">
                  <button
                    type="button"
                    className="jc-quick-filter-btn"
                    aria-pressed={clientView === 'active' && !auditMode}
                    onClick={() => {
                      setPage(0);
                      setAuditMode(false);
                      setClientView('active');
                    }}
                  >
                    Clients courants
                  </button>
                  <button
                    type="button"
                    className="jc-quick-filter-btn"
                    aria-pressed={clientView === 'archived' && !auditMode}
                    onClick={() => {
                      setPage(0);
                      setAuditMode(false);
                      setClientView('archived');
                      setClientSegment('all');
                    }}
                  >
                    Clients archivés
                  </button>
                  <button
                    type="button"
                    className="jc-quick-filter-btn"
                    aria-pressed={clientView === 'trash' && !auditMode}
                    onClick={() => {
                      setPage(0);
                      setAuditMode(false);
                      setClientView('trash');
                      setClientSegment('all');
                    }}
                  >
                    Corbeille
                  </button>
                  <button
                    type="button"
                    className="jc-quick-filter-btn"
                    aria-pressed={auditMode}
                    onClick={() => {
                      setFormOpen(false);
                      setAuditMode(true);
                    }}
                  >
                    Contrôle &amp; doublons
                  </button>
                </div>

                <div className="jc-mobile-client-views-bar">
                  {clientView !== 'active' || auditMode ? (
                    <button
                      type="button"
                      className="jc-mobile-views-back"
                      onClick={() => {
                        setPage(0);
                        setAuditMode(false);
                        setClientView('active');
                      }}
                    >
                      ← Clients courants
                    </button>
                  ) : (
                    <span className="jc-mobile-views-current">Clients courants</span>
                  )}
                  <button
                    type="button"
                    className="jc-mobile-views-btn"
                    aria-expanded={mobileViewsOpen}
                    aria-haspopup="dialog"
                    onClick={() => setMobileViewsOpen(true)}
                  >
                    <span>
                      {auditMode
                        ? 'Vue : Contrôle & doublons'
                        : clientView === 'archived'
                          ? 'Vue : Clients archivés'
                          : clientView === 'trash'
                            ? 'Vue : Corbeille'
                            : 'Autres vues'}
                    </span>
                    <ChevronDown size={15} aria-hidden="true" />
                  </button>
                </div>
              </>
            )}

            {auditMode && v2Owner ? (
              <CustomerAuditPanel
                client={client}
                revision={auditRev}
                onOpenClient={(id) => setDetail({ kind: 'client', id })}
                onArchiveClient={requestClientArchive}
                onMerged={() => {
                  setAuditRev((v) => v + 1);
                  onChanged();
                  void load();
                }}
              />
            ) : (
              <>
            {v2Owner && clientView === 'archived' && (
              <p className="jc-bin-description jc-archive-description">
                Archives clients : fiches conservées dans l’historique et restaurables à tout moment.
                Pour supprimer définitivement une fiche, placez-la d’abord dans la corbeille.
              </p>
            )}
            {v2Owner && clientView === 'trash' && (
              <p className="jc-bin-description">
                Corbeille clients : fiches retirées en attente de restauration ou de suppression
                définitive. La corbeille ne se vide pas automatiquement.
              </p>
            )}
            {v2Owner && clientView === 'active' && (
              <>
                <div className="jc-shared-kpi-strip jc-client-kpi-strip" role="region" aria-label="Synthèse du portefeuille clients">
                  <button
                    type="button"
                    className={`jc-shared-kpi-cell jc-kpi-btn${clientSegment === 'all' ? ' is-selected' : ''}`}
                    onClick={() => setClientSegment('all')}
                  >
                    <span className="jc-shared-kpi-label">Clients courants</span>
                    <strong className="jc-shared-kpi-value">{count ?? '—'}</strong>
                    <small className="jc-shared-kpi-sub">Fiches actives affichées</small>
                  </button>
                  <button
                    type="button"
                    className={`jc-shared-kpi-cell jc-kpi-btn${clientSegment === 'with_active' ? ' is-selected' : ''}`}
                    onClick={() => setClientSegment('with_active')}
                  >
                    <span className="jc-shared-kpi-label">Abonnés actifs</span>
                    <strong className="jc-shared-kpi-value">
                      {portfolioReady ? portfolioMetrics.clientsWithActiveSub : '—'}
                    </strong>
                    <small className="jc-shared-kpi-sub">
                      {portfolioReady ? `${portfolioMetrics.activeCoverageRate}% sur cette page` : 'Analyse…'}
                    </small>
                  </button>
                  <button
                    type="button"
                    className={`jc-shared-kpi-cell jc-kpi-btn${clientSegment === 'attention' ? ' is-selected' : ''}`}
                    onClick={() => setClientSegment('attention')}
                  >
                    <span className="jc-shared-kpi-label">À relancer / activer</span>
                    <strong
                      className={`jc-shared-kpi-value${
                        portfolioReady && portfolioMetrics.clientsNeedingAttention > 0 ? ' is-warn' : ''
                      }`}
                    >
                      {portfolioReady ? portfolioMetrics.clientsNeedingAttention : '—'}
                    </strong>
                    <small className="jc-shared-kpi-sub">Échéance proche, expiré ou attente</small>
                  </button>
                  <button
                    type="button"
                    className={`jc-shared-kpi-cell jc-kpi-btn${clientSegment === 'missing_phone' ? ' is-selected' : ''}`}
                    onClick={() => setClientSegment('missing_phone')}
                  >
                    <span className="jc-shared-kpi-label">Sans numéro WhatsApp</span>
                    <strong
                      className={`jc-shared-kpi-value${
                        portfolioMetrics.clientsMissingPhone > 0 ? ' is-warn' : ''
                      }`}
                    >
                      {portfolioMetrics.clientsMissingPhone}
                    </strong>
                    <small className="jc-shared-kpi-sub">Indicatif international manquant</small>
                  </button>
                </div>

                <div className="jc-segment-bar" role="group" aria-label="Filtrer les clients par situation">
                  {(
                    [
                      ['all', 'Tous'],
                      ['with_active', 'Abonnés actifs'],
                      ['attention', 'À relancer'],
                      ['no_subscription', 'Sans abonnement'],
                      ['missing_phone', 'Sans numéro'],
                    ] as const
                  ).map(([segId, segLabel]) => (
                    <button
                      key={segId}
                      type="button"
                      className="jc-segment-btn"
                      aria-pressed={clientSegment === segId}
                      onClick={() => setClientSegment(segId)}
                    >
                      {segLabel}
                    </button>
                  ))}
                </div>
              </>
            )}

            {formOpen && (
              <div
                className="jc-mobile-sheet-host jc-client-sheet-host"
                onClick={(e) => {
                  if (e.target === e.currentTarget && !busy) setFormOpen(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !busy) {
                    e.preventDefault();
                    setFormOpen(false);
                  }
                }}
              >
                <form
                  className="manager-form jc-form-structured jc-mobile-sheet-form"
                  onSubmit={(e) => createCustomer(e, false)}
                >
                  <div className="jc-form-header">
                    <h3>Nouveau client</h3>
                    <button type="button" onClick={() => setFormOpen(false)}>
                      <X size={15} aria-hidden="true" />
                      <span>Fermer</span>
                    </button>
                  </div>
                  <div className="jc-sheet-scroll-body">
                    <div className="jc-form-grid">
                      <label>
                        Nom
                        <input
                          ref={clientNameInputRef}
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
                      <CustomerPhoneInput label="Téléphone international" fullWidth
                        value={phone} onChange={setPhone} required />
                    </div>
                  </div>
                  <div className="manager-line jc-sheet-footer">
                    <button
                      type="submit"
                      className="jc-v2-primary"
                      disabled={
                        [name.trim(), firstName.trim()].filter(Boolean).join(' ').length > 100
                      }
                    >
                      Enregistrer le client
                    </button>
                    {v2Owner && onCreateSubscriptionForClient && (
                      <button
                        type="button"
                        disabled={
                          !name.trim() ||
                          cleanPhone === null ||
                          [name.trim(), firstName.trim()].filter(Boolean).join(' ').length > 100
                        }
                        onClick={(e) => createCustomer(e as unknown as React.FormEvent, true)}
                      >
                        <CalendarPlus size={15} aria-hidden="true" />
                        <span>Enregistrer + abonnement</span>
                      </button>
                    )}
                    <button type="button" onClick={() => setFormOpen(false)}>
                      Annuler
                    </button>
                  </div>
                </form>
              </div>
            )}

            {busy && data.customers.length === 0 ? (
              <LoadingState label="Chargement des clients…" rows={4} />
            ) : displayedCustomers.length === 0 ? (
              <EmptyState
                title={
                  clientSegment !== 'all'
                    ? 'Aucun client dans ce segment sur cette page.'
                    : query
                      ? 'Aucun client trouvé.'
                      : clientView === 'trash'
                        ? 'La corbeille clients est vide.'
                        : clientView === 'archived'
                          ? 'Aucun client archivé.'
                          : 'Aucun client enregistré.'
                }
                description={
                  clientSegment !== 'all'
                    ? 'Affichez tous les clients ou changez de filtre pour voir les autres fiches.'
                    : query
                      ? 'Modifiez votre recherche pour retrouver un client.'
                      : clientView === 'trash'
                        ? 'Les fiches placées à la corbeille apparaîtront ici pour être restaurées ou supprimées définitivement.'
                        : clientView === 'archived'
                          ? 'Les fiches archivées apparaîtront ici.'
                          : 'Choisissez « Nouveau client » pour créer votre première fiche.'
                }
                action={
                  clientSegment !== 'all' ? (
                    <button type="button" onClick={() => setClientSegment('all')}>
                      Voir tous les clients
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <div className="jc-data-table">
                <div
                  className={`jc-table-head ${v2Owner && clientView === 'active' ? 'jc-clients-cols-v2' : 'jc-clients-cols'}`}
                  aria-hidden="true"
                >
                  <span>Identité</span>
                  <span>Téléphone</span>
                  {v2Owner && clientView === 'active' && <span>Abonnements</span>}
                  <span>Statut</span>
                  <span>Actions</span>
                </div>
                <div className="manager-list jc-table-body">
                  {displayedCustomers.map((c) => {
                    const waLink = clientWhatsAppLink(c.phone);
                    const isTrashed = Boolean(c.trashed_at);
                    const isArchived = Boolean(c.archived_at) && !isTrashed;
                    const subSummary = v2Owner && clientView === 'active' ? subscriptionIndex.get(c.id) : undefined;
                    const needsAttention = subSummary?.health === 'attention' || subSummary?.health === 'pending';
                    return (
                      <article
                        key={c.id}
                        className={`jc-table-row ${v2Owner && clientView === 'active' ? 'jc-clients-cols-v2' : 'jc-clients-cols'}${
                          needsAttention ? ' is-attention' : ''
                        }`}
                      >
                        <div className="jc-cell-main">
                          <button
                            type="button"
                            className="jc-card-title-btn"
                            onClick={() => setDetail({ kind: 'client', id: c.id })}
                          >
                            <strong>{c.name}</strong>
                          </button>
                          <span className="jc-cell-sub">
                            {subSummary && subSummary.services.length > 0
                              ? subSummary.services.slice(0, 3).join(' · ') +
                                (subSummary.services.length > 3 ? ` +${subSummary.services.length - 3}` : '')
                              : `Réf. ${c.id.slice(0, 8)}`}
                          </span>
                        </div>
                        <div className="jc-cell-meta jc-phone-cell">
                          <span className="jc-mono-num">{c.phone || 'Non renseigné'}</span>
                          {c.phone && (
                            <button
                              type="button"
                              className="jc-inline-copy-btn"
                              onClick={() => copyClientPhone(c.id, c.phone)}
                              aria-label={`Copier le numéro de ${c.name}`}
                              title="Copier le numéro"
                            >
                              {copiedPhoneId === c.id ? (
                                <Check size={12} aria-hidden="true" />
                              ) : (
                                <Copy size={12} aria-hidden="true" />
                              )}
                            </button>
                          )}
                        </div>
                        {v2Owner && clientView === 'active' && (
                          <div className="jc-cell-subs">
                            {!portfolioReady ? (
                              <span className="jc-v2-muted">—</span>
                            ) : subSummary && subSummary.totalCount > 0 ? (
                              <>
                                <span className="jc-client-sub-line">
                                  {[
                                    subSummary.activeCount > 0 &&
                                      `${subSummary.activeCount} actif${subSummary.activeCount > 1 ? 's' : ''}`,
                                    subSummary.dueSoonCount > 0 && `${subSummary.dueSoonCount} sous 7 j`,
                                    subSummary.expiredCount > 0 &&
                                      `${subSummary.expiredCount} expiré${subSummary.expiredCount > 1 ? 's' : ''}`,
                                    subSummary.pendingCount > 0 && `${subSummary.pendingCount} à activer`,
                                    subSummary.plannedCount > 0 &&
                                      `${subSummary.plannedCount} planifié${subSummary.plannedCount > 1 ? 's' : ''}`,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                                {subSummary.nearestEndsOn && (
                                  <small className="jc-mono-num">
                                    Éch. {subSummary.nearestEndsOn}
                                    {subSummary.nearestCaption ? ` · ${subSummary.nearestCaption}` : ''}
                                  </small>
                                )}
                              </>
                            ) : (
                              <span className="jc-v2-muted">Aucun abonnement</span>
                            )}
                          </div>
                        )}
                        <div className="jc-cell-status">
                          <StatusBadge
                            tone={
                              isTrashed
                                ? 'danger'
                                : isArchived
                                  ? 'neutral'
                                  : subSummary?.expiredCount
                                    ? 'danger'
                                    : subSummary?.dueSoonCount || subSummary?.pendingCount
                                      ? 'warn'
                                      : 'ok'
                            }
                          >
                            {isTrashed
                              ? 'Corbeille'
                              : isArchived
                                ? 'Archivé'
                                : subSummary?.expiredCount
                                  ? 'Expiré'
                                  : subSummary?.dueSoonCount
                                    ? 'À renouveler'
                                    : subSummary?.pendingCount
                                      ? 'À activer'
                                      : 'Actif'}
                          </StatusBadge>
                        </div>
                        <div className="manager-line jc-cell-actions">
                          <button
                            type="button"
                            className="jc-mobile-overflow-action"
                            onClick={() => setDetail({ kind: 'client', id: c.id })}
                          >
                            <Eye size={14} aria-hidden="true" />
                            <span>Consulter la fiche</span>
                          </button>
                          {v2Owner && !isArchived && !isTrashed && onCreateSubscriptionForClient && (
                            <button
                              type="button"
                              className="jc-quick-add-sub-btn"
                              aria-label={`Nouvel abonnement pour ${c.name}`}
                              onClick={() => onCreateSubscriptionForClient(c)}
                            >
                              <CalendarPlus size={14} aria-hidden="true" />
                              <span>+ Abonnement</span>
                            </button>
                          )}
                          {!isTrashed && waLink && (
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
                          {!isTrashed && (
                            <button
                              type="button"
                              className="jc-card-more-btn"
                              disabled={busy}
                              aria-label={`Autres actions pour ${c.name}`}
                              aria-haspopup="dialog"
                              onClick={() => setMobileClientMenu(c)}
                            >
                              <MoreHorizontal size={16} aria-hidden="true" />
                            </button>
                          )}
                          {v2Owner && !isTrashed && !isArchived && (
                            <>
                              <button
                                type="button"
                                className="jc-mobile-overflow-action"
                                disabled={busy}
                                aria-label={`Archiver ${c.name}`}
                                onClick={() => requestClientRemoval(c, 'archive')}
                              >
                                <Archive size={14} aria-hidden="true" />
                                <span>Archiver</span>
                              </button>
                              <button
                                type="button"
                                className="jc-v2-danger jc-mobile-overflow-action"
                                disabled={busy}
                                aria-label={`Mettre ${c.name} à la corbeille`}
                                onClick={() => requestClientRemoval(c, 'trash')}
                              >
                                <Trash2 size={14} aria-hidden="true" />
                                <span>Corbeille</span>
                              </button>
                            </>
                          )}
                          {v2Owner && isArchived && (
                            <>
                              <button
                                type="button"
                                className="jc-mobile-overflow-action"
                                disabled={busy}
                                aria-label={`Désarchiver ${c.name}`}
                                onClick={() => requestClientRemoval(c, 'unarchive')}
                              >
                                <RotateCcw size={14} aria-hidden="true" />
                                <span>Désarchiver</span>
                              </button>
                              <button
                                type="button"
                                className="jc-v2-danger jc-mobile-overflow-action"
                                disabled={busy}
                                aria-label={`Mettre ${c.name} à la corbeille`}
                                onClick={() => requestClientRemoval(c, 'trash')}
                              >
                                <Trash2 size={14} aria-hidden="true" />
                                <span>Corbeille</span>
                              </button>
                            </>
                          )}
                          {v2Owner && isTrashed && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Restaurer ${c.name}`}
                                onClick={() => requestClientRemoval(c, 'restore')}
                              >
                                <RotateCcw size={14} aria-hidden="true" />
                                <span>Restaurer</span>
                              </button>
                              <button
                                type="button"
                                className="jc-v2-danger-solid"
                                disabled={busy}
                                aria-label={`Supprimer définitivement ${c.name}`}
                                onClick={() => requestClientRemoval(c, 'purge')}
                              >
                                <Trash2 size={14} aria-hidden="true" />
                                <span>Supprimer définitivement</span>
                              </button>
                            </>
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
          </>
        )}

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

            {busy && data.subscriptions.length === 0 ? (
              <LoadingState label="Chargement des abonnements…" rows={4} />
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
            <ManagerPromotions client={client} products={data.products} prices={data.prices} />
          ))}
      </fieldset>

      {detail && !busy && !failed && (
        <ManagerRecordDetail
          key={detail.kind + detail.id}
          client={client}
          role={role}
          id={detail.id}
          v2Enabled={v2Enabled}
          onClose={() => setDetail(null)}
          onArchiveClient={v2Owner ? requestClientArchive : undefined}
          onCustomerAction={v2Owner ? requestClientRemoval : undefined}
          onNewSubscription={
            v2Owner && onCreateSubscriptionForClient
              ? (c) => {
                  setDetail(null);
                  onCreateSubscriptionForClient(c);
                }
              : undefined
          }
          onOpenSubscription={
            v2Owner && onOpenSubscription
              ? (subId, custName) => {
                  setDetail(null);
                  onOpenSubscription(subId, custName);
                }
              : undefined
          }
          onCustomerUpdated={() => {
            setAuditRev((v) => v + 1);
            onChanged();
            void load();
          }}
        />
      )}

      {tab !== 'catalogue' && tab !== 'promotions' && !(tab === 'clients' && auditMode) && (
        <div className="manager-line jc-pagination-bar">
          {(page > 0 || (count ?? 0) > PAGE_SIZE) && (
            <>
              <button type="button" disabled={busy || page === 0} onClick={() => setPage((n) => n - 1)}>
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
            </>
          )}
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

      {mobileViewsOpen && (
        <div
          className="manager-mobile-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Choisir une vue clients"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileViewsOpen(false);
          }}
        >
          <div className="manager-mobile-sheet jc-mobile-action-sheet">
            <div className="manager-mobile-sheet-head">
              <div>
                <strong>Vues des fiches clients</strong>
                <small>Archives, corbeille et contrôle des doublons</small>
              </div>
              <button
                type="button"
                aria-label="Fermer les vues clients"
                onClick={() => setMobileViewsOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="jc-mobile-action-sheet-list">
              <button
                type="button"
                aria-pressed={clientView === 'active' && !auditMode}
                onClick={() => {
                  setPage(0);
                  setAuditMode(false);
                  setClientView('active');
                  setMobileViewsOpen(false);
                }}
              >
                <span>Clients courants</span>
              </button>
              <button
                type="button"
                aria-pressed={clientView === 'archived' && !auditMode}
                onClick={() => {
                  setPage(0);
                  setAuditMode(false);
                  setClientView('archived');
                  setClientSegment('all');
                  setMobileViewsOpen(false);
                }}
              >
                <Archive size={17} aria-hidden="true" />
                <span>Clients archivés</span>
              </button>
              <button
                type="button"
                aria-pressed={clientView === 'trash' && !auditMode}
                onClick={() => {
                  setPage(0);
                  setAuditMode(false);
                  setClientView('trash');
                  setClientSegment('all');
                  setMobileViewsOpen(false);
                }}
              >
                <Trash2 size={17} aria-hidden="true" />
                <span>Corbeille</span>
              </button>
              <button
                type="button"
                aria-pressed={auditMode}
                onClick={() => {
                  setFormOpen(false);
                  setAuditMode(true);
                  setMobileViewsOpen(false);
                }}
              >
                <Search size={17} aria-hidden="true" />
                <span>Contrôle &amp; doublons</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {mobileClientMenu && (
        <div
          className="manager-mobile-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Actions pour ${mobileClientMenu.name}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileClientMenu(null);
          }}
        >
          <div className="manager-mobile-sheet jc-mobile-action-sheet">
            <div className="manager-mobile-sheet-head">
              <div>
                <strong>{mobileClientMenu.name}</strong>
                <small>{mobileClientMenu.phone || 'Sans téléphone'}</small>
              </div>
              <button
                type="button"
                aria-label="Fermer les actions client"
                onClick={() => setMobileClientMenu(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="jc-mobile-action-sheet-list">
              <button
                type="button"
                onClick={() => {
                  const id = mobileClientMenu.id;
                  setMobileClientMenu(null);
                  setDetail({ kind: 'client', id });
                }}
              >
                <Eye size={17} aria-hidden="true" />
                <span>Consulter la fiche complète</span>
              </button>
              {v2Owner && !mobileClientMenu.archived_at && !mobileClientMenu.trashed_at && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const target = mobileClientMenu;
                    setMobileClientMenu(null);
                    requestClientRemoval(target, 'archive');
                  }}
                >
                  <Archive size={17} aria-hidden="true" />
                  <span>Archiver le client</span>
                </button>
              )}
              {v2Owner && Boolean(mobileClientMenu.archived_at) && !mobileClientMenu.trashed_at && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const target = mobileClientMenu;
                    setMobileClientMenu(null);
                    requestClientRemoval(target, 'unarchive');
                  }}
                >
                  <RotateCcw size={17} aria-hidden="true" />
                  <span>Désarchiver le client</span>
                </button>
              )}
              {v2Owner && !mobileClientMenu.trashed_at && (
                <button
                  type="button"
                  className="is-danger"
                  disabled={busy}
                  onClick={() => {
                    const target = mobileClientMenu;
                    setMobileClientMenu(null);
                    requestClientRemoval(target, 'trash');
                  }}
                >
                  <Trash2 size={17} aria-hidden="true" />
                  <span>Mettre à la corbeille</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog request={confirmRequest} busy={busy} onClose={() => setConfirmRequest(null)} />
    </section>
  );
}
