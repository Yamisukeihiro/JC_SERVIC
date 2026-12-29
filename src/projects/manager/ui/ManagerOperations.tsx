import React, { useEffect, useState, useRef } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Plus, X, RefreshCw, MessageCircle, Eye, Archive, RotateCcw, Search, Download, ArrowUpDown } from 'lucide-react';
import type { StaffRole } from '../domain/dashboard';
import { customerPhoneValue, customerSearchTerm } from '../domain/customerEdit';
import { CustomerPhoneInput } from './CustomerPhoneInput';
import { ManagerRecordDetail } from './ManagerRecordDetail';
import { CustomerAuditPanel } from './CustomerAuditPanel';
import { searchPattern, PAGE_SIZE, subscriptionStatus } from '../domain/operationHelpers';
import { ManagerCatalogueWorkspace } from '../../../manager/ManagerCatalogueWorkspace';
import { ManagerPromotions } from '../../catalogue/ui/ManagerPromotions';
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
  buildClientsCsv,
  buildLegacySubscriptionsCsv,
  csvExportFilename,
  downloadCsvFile,
} from '../domain/managerCsvExport';
import {
  CLIENT_SORT_OPTIONS,
  LEGACY_SUBSCRIPTION_SORT_OPTIONS,
  clientOrderColumn,
  sortLegacySubscriptions,
  type ClientSortKey,
  type LegacySubscriptionSortKey,
} from '../domain/managerSorting';

type Customer = { id: string; name: string; phone: string; archived_at?: string | null };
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
  catalogueRevision = 0,
  initialFilter,
  initialQuery = '',
  initialClientId = null,
  onDueChange,
  onChanged,
  onDenied,
  onOpenPromotions,
}: {
  client: SupabaseClient;
  role: StaffRole;
  tab: ManagerModule;
  catalogueRevision?: number;
  initialFilter?: string;
  initialQuery?: string;
  initialClientId?: string | null;
  onDueChange?: (selected: boolean) => void;
  onChanged: () => void;
  onDenied: () => void;
  onOpenPromotions?: () => void;
}) {
  const v2Owner = role === 'owner' && import.meta.env.VITE_MANAGER_V2 === 'true';
  const [archivedClients, setArchivedClients] = useState(false);
  const [auditMode, setAuditMode] = useState(false);
  const [auditRev, setAuditRev] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  const [data, setData] = useState<Data>(blank);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState(initialQuery);
  const [searchField, setSearchField] = useState('name');
  const searchValue = searchField === 'phone' ? customerSearchTerm(query) : query;
  const [clientSort, setClientSort] = useState<ClientSortKey>('recent');
  const [subSort, setSubSort] = useState<LegacySubscriptionSortKey>('expiry_asc');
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
    let customersQuery = client
      .from('jc_customers')
      .select(v2Owner ? 'id,name,phone,archived_at' : 'id,name,phone', { count: 'exact' })
      .order(cOrder.column, { ascending: cOrder.ascending })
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
        searchPattern(searchValue)
      );
    }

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
      tab === 'clients' ? customersQuery : empty,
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
  }, [page, filter, query, searchField, archivedClients, clientSort, subSort]);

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

  const requestClientArchive = (c: Customer) => {
    const restore = !!c.archived_at;
    setConfirmRequest({
      title: restore ? 'Restaurer ce client' : 'Archiver ce client',
      message: restore
        ? `Restaurer « ${c.name} » dans la liste courante des clients ?`
        : `Supprimer « ${c.name} » de la liste courante ? Archivez ses abonnements au préalable. Les clients avec un historique Store ne peuvent pas être archivés ici.`,
      confirmLabel: restore ? 'Restaurer le client' : 'Archiver le client',
      tone: restore ? 'primary' : 'danger',
      onConfirm: async () => {
        if (busy || writing.current) return;
        writing.current = true;
        setBusy(true);
        setMessage('');
        try {
          const r = await client.rpc(
            restore ? 'jc_restore_customer_v2' : 'jc_archive_customer_v2',
            {
              p_id: c.id,
            }
          );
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

  const createCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const number = customerPhoneValue(phone, true);
    if (number === null || !name.trim() || [name.trim(), firstName.trim()].filter(Boolean).join(' ').length > 100) {
      return;
    }
    void run(async () => {
      await submitOperation('customer', {
        name: [name.trim(), firstName.trim()].filter(Boolean).join(' '),
        phone: number,
      });
      setName('');
      setFirstName('');
      setPhone('');
      setFormOpen(false);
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
            .select(v2Owner ? 'id,name,phone,archived_at' : 'id,name,phone')
            .order(cOrder.column, { ascending: cOrder.ascending })
            .order('id')
            .range(offset, offset + batchSize - 1);
          if (v2Owner) {
            q = archivedClients ? q.not('archived_at', 'is', null) : q.is('archived_at', null);
          }
          if (query.trim()) {
            q = q.ilike(searchField === 'phone' ? 'phone' : 'name', searchPattern(searchValue));
          }
          const res = await q;
          if (res.error || !res.data) throw Error();
          const batch = res.data as unknown as Customer[];
          collected.push(...batch);
          if (batch.length < batchSize) break;
          offset += batchSize;
        }
        downloadCsvFile(
          csvExportFilename('clients', archivedClients ? 'archives' : 'actifs'),
          buildClientsCsv(collected)
        );
        if (mounted.current) {
          setMessage(`Export CSV prêt (${collected.length} client${collected.length > 1 ? 's' : ''}).`);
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
          `Export CSV prêt (${collectedSubs.length} abonnement${collectedSubs.length > 1 ? 's' : ''}).`
        );
      }
    } catch {
      if (mounted.current) {
        setMessage('Export CSV indisponible. Vérifiez la connexion et réessayez.');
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
                  setPage(0);
                  setQuery(String(v ?? ''));
                }}
              >
                <label>
                  <span className="jc-inline-label">
                    <Search size={14} aria-hidden="true" />
                    Rechercher un client
                  </span>
                  <input name="q" defaultValue={initialQuery} placeholder="Nom ou téléphone" maxLength={100} />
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
                title="Exporter la liste filtrée au format CSV (Excel)"
              >
                <Download size={15} aria-hidden="true" />
                <span>{exportingCsv ? 'Export…' : 'Exporter CSV'}</span>
              </button>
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
              <div className="jc-quick-filters">
                <button
                  type="button"
                  className="jc-quick-filter-btn"
                  aria-pressed={!archivedClients && !auditMode}
                  onClick={() => {
                    setPage(0);
                    setAuditMode(false);
                    setArchivedClients(false);
                  }}
                >
                  Clients courants
                </button>
                <button
                  type="button"
                  className="jc-quick-filter-btn"
                  aria-pressed={archivedClients && !auditMode}
                  onClick={() => {
                    setPage(0);
                    setAuditMode(false);
                    setArchivedClients(true);
                  }}
                >
                  Clients archivés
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
            )}

            {auditMode && v2Owner ? (
              <CustomerAuditPanel
                client={client}
                revision={auditRev}
                onOpenClient={(id) => setDetail({ kind: 'client', id })}
                onArchiveClient={requestClientArchive}
              />
            ) : (
              <>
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
                    <CustomerPhoneInput value={phone} onChange={setPhone} required />
                  </label>
                </div>
                <div className="manager-line">
                  <button
                    type="submit"
                    className="jc-v2-primary"
                    disabled={
                      [name.trim(), firstName.trim()].filter(Boolean).join(' ').length > 100
                    }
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
                title={
                  query ? 'Aucun client trouvé.' : archivedClients ? 'Aucun client archivé.' : 'Aucun client enregistré.'
                }
                description={
                  query
                    ? 'Modifiez votre recherche pour retrouver un client.'
                    : archivedClients
                      ? 'Les fiches archivées apparaîtront ici.'
                      : 'Choisissez « Nouveau client » pour créer votre première fiche.'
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
          onClose={() => setDetail(null)}
          onArchiveClient={v2Owner ? requestClientArchive : undefined}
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

      <ConfirmDialog request={confirmRequest} busy={busy} onClose={() => setConfirmRequest(null)} />
    </section>
  );
}
