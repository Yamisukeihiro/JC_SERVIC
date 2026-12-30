import { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Coins,
  Copy,
  Download,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  compareYears,
  computeAnnualSummary,
  computeMonthMetrics,
  parseCustomerStatisticsSnapshot,
  type CustomerStatsSnapshot,
  type MetricDelta,
} from '../domain/customerStatistics';
import {
  buildFilteredCustomerMonths,
  buildMonthlyPricingSeries,
  computeAnnualPricingSummary,
  computePortfolioValuation,
  computeSelectedMonthPricing,
  computeServicePerformanceTable,
  computeSupplierMonthlyCost,
  computeTopCustomers,
  extractAvailableServices,
  filterSubscriptionsByService,
  formatCompactFcfa,
  listPeriodClients,
  type CataloguePriceRef,
  type EmailAccountCostRef,
  type PeriodClientMatchMode,
  type PricedSubscriptionRow,
  type ServiceAlertKind,
} from '../domain/statisticsPricing';
import {
  buildPeriodClientsExcelSheets,
  buildStatisticsExcelSheets,
} from '../domain/statisticsExcelExport';
import { subscriptionServiceLabel } from '../../subscriptions/domain/subscriptionPricing';
import { downloadExcelWorkbook } from '../domain/excelWorkbook';
import {
  extractServiceCostFamily,
  normalizeServiceCostKey,
  readServiceSupplierCosts,
  removeServiceSupplierCost,
  resolveEffectiveAccountMonthlyCost,
  resolveServiceSupplierCostEntry,
  SERVICE_SUPPLIER_COSTS_EVENT,
  SERVICE_SUPPLIER_COSTS_STORAGE_KEY,
  upsertServiceSupplierCost,
  writeServiceSupplierCosts,
  type ServiceCostBillingMode,
  type ServiceSupplierCostMap,
} from '../../subscriptions/domain/serviceSupplierCosts';
import {
  clearExcludedMailKeys,
  EXCLUDED_MAIL_ACCOUNTING_EVENT,
  EXCLUDED_MAIL_ACCOUNTING_STORAGE_KEY,
  formatMonthlyStatsSummary,
  isMailAccountExcluded,
  mailAccountingKey,
  readExcludedMailKeys,
  sliceChartWindow,
  toggleExcludedMailKey,
} from '../../subscriptions/domain/excludedMailAccounting';
import { readTrackingRows } from '../../subscriptions/domain/subscriptionTracking';
import { StatusBadge, type StatusTone } from '../../../shared/ui/ManagerPrimitives';
import {
  MiniSparkArea,
  NetMarginColumnChart,
  RevenueColumnChart,
  VerticalColumnChart,
} from './CustomerStatisticsCharts';
import { StoreConversions } from './StoreConversions';
import './customer-statistics.css';

const formatInt = (n: number) => Math.round(n).toLocaleString('fr-FR');
const formatDecimal = (n: number, digits = 1) =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: digits });
const formatFcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
const formatSignedFcfa = (n: number) => {
  const rounded = Math.round(n);
  if (rounded > 0) return `+${rounded.toLocaleString('fr-FR')} FCFA`;
  if (rounded < 0) return `−${Math.abs(rounded).toLocaleString('fr-FR')} FCFA`;
  return '0 FCFA';
};
const marginToneClass = (v: number | null | undefined) =>
  v === null || v === undefined ? undefined : v > 0 ? 'is-ok' : v < 0 ? 'is-danger' : undefined;

const monthName = (id: string, short = false) =>
  new Intl.DateTimeFormat('fr-FR', {
    month: short ? 'short' : 'long',
    timeZone: 'UTC',
  }).format(new Date(id + '-01T00:00:00Z'));

type ChartMetricKey = 'startedValue' | 'netMargin' | 'customers';

const CHART_METRIC_LABELS: Record<ChartMetricKey, string> = {
  startedValue: 'Ventes (FCFA)',
  netMargin: 'Bénéfice net',
  customers: 'Clients',
};

const SUBSCRIPTIONS_PAGE_SIZE = 30;
const SUBSCRIPTIONS_MAX_PAGES = 20;

type PeriodRangePreset = 'single' | 'range' | 'year';
type StatsSectionTab = 'summary' | 'services' | 'clients';
type ChartWindowSize = 6 | 12;

function getDefaultChartWindow(): ChartWindowSize {
  if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)').matches) {
    return 6;
  }
  return 12;
}

const SERVICE_ALERT_TONES: Record<ServiceAlertKind, StatusTone> = {
  deficit: 'danger',
  free_seats: 'warn',
  cost_missing: 'warn',
  ok: 'ok',
  idle: 'neutral',
};

const PERIOD_CLIENT_STATUS_LABELS: Record<string, string> = {
  active: 'Actif',
  due_soon: 'Sous 7 j',
  expired: 'Expiré',
  pending_activation: 'À activer',
  planned: 'Planifié',
  suspended: 'Suspendu',
  archived: 'Archivé',
};

const PERIOD_CLIENT_STATUS_TONES: Record<string, StatusTone> = {
  active: 'ok',
  due_soon: 'warn',
  expired: 'danger',
  pending_activation: 'info',
  planned: 'neutral',
  suspended: 'danger',
  archived: 'neutral',
};

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    }).format(new Date(iso + 'T00:00:00Z'));
  } catch {
    return iso;
  }
}

function normalizeClientSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function DeltaInline({
  delta,
  suffix = '',
  compactFcfa = false,
}: {
  delta: MetricDelta;
  suffix?: string;
  compactFcfa?: boolean;
}) {
  if (delta.diff === null) {
    return <span className="jc-stat-delta is-neutral">—</span>;
  }
  const positive = delta.diff > 0;
  const negative = delta.diff < 0;
  const tone = positive ? 'is-up' : negative ? 'is-down' : 'is-neutral';
  const sign = positive ? '+' : '';
  const Icon = positive ? ArrowUpRight : negative ? ArrowDownRight : Minus;
  const formattedDiff = compactFcfa
    ? `${sign}${formatCompactFcfa(delta.diff)} F`
    : `${sign}${formatInt(delta.diff)}`;

  return (
    <span className={`jc-stat-delta ${tone}`}>
      <Icon size={13} aria-hidden="true" />
      <span>
        {formattedDiff}
        {delta.percent !== null ? ` (${sign}${formatDecimal(delta.percent)} %)` : ''}
        {suffix}
      </span>
    </span>
  );
}

export function CustomerStatistics({
  client,
  compact = false,
  initialMonth,
  onOpen,
}: {
  client: SupabaseClient;
  compact?: boolean;
  initialMonth?: string;
  onOpen?: () => void;
}) {
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;
  const parsedInitial = initialMonth?.match(/^(\d{4})-(\d{2})$/);
  const initYear = parsedInitial ? Number(parsedInitial[1]) : currentYear;
  const initMonth =
    parsedInitial && Number(parsedInitial[2]) >= 1 && Number(parsedInitial[2]) <= 12
      ? Number(parsedInitial[2])
      : currentMonth;

  const [year, setYear] = useState(initYear);
  const [month, setMonth] = useState(initMonth);
  const [metric, setMetric] = useState<ChartMetricKey>('startedValue');
  const [chartWindow, setChartWindow] = useState<ChartWindowSize>(() => getDefaultChartWindow());
  const chartWindowManualRef = useRef(false);
  const [statsTab, setStatsTab] = useState<StatsSectionTab>('summary');
  const [selectedService, setSelectedService] = useState<string>('all');
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'copied' | 'error'>('idle');
  const copyTimerRef = useRef<number | null>(null);
  const mailExclusionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(max-width: 640px)');
    const syncWindow = () => {
      if (!chartWindowManualRef.current) {
        setChartWindow(mql.matches ? 6 : 12);
      }
    };
    syncWindow();
    mql.addEventListener?.('change', syncWindow);
    return () => mql.removeEventListener?.('change', syncWindow);
  }, []);

  useEffect(() => {
    const match = initialMonth?.match(/^(\d{4})-(\d{2})$/);
    if (!match) return;
    const nextY = Number(match[1]);
    const nextM = Number(match[2]);
    if (nextY >= 2000 && nextY <= 2100 && nextM >= 1 && nextM <= 12) {
      setYear(nextY);
      setMonth(nextM);
    }
  }, [initialMonth]);

  useEffect(() => {
    if (!mobileOptionsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOptionsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOptionsOpen]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const [snapshot, setSnapshot] = useState<CustomerStatsSnapshot | null>(null);
  const [prevYearSnapshot, setPrevYearSnapshot] = useState<CustomerStatsSnapshot | null>(null);
  const [pricedSubscriptions, setPricedSubscriptions] = useState<PricedSubscriptionRow[]>([]);
  const [cataloguePrices, setCataloguePrices] = useState<CataloguePriceRef[]>([]);
  const [emailAccounts, setEmailAccounts] = useState<EmailAccountCostRef[]>([]);
  const [serviceDefaultCosts, setServiceDefaultCosts] = useState<ServiceSupplierCostMap>(() =>
    readServiceSupplierCosts()
  );
  const [excludedMailKeys, setExcludedMailKeys] = useState<Set<string>>(() =>
    readExcludedMailKeys()
  );
  const [pricingReady, setPricingReady] = useState(false);
  const [registryFailed, setRegistryFailed] = useState(false);
  const usableCosts = registryFailed ? null : serviceDefaultCosts;
  const [failed, setFailed] = useState(false);
  const [revision, refresh] = useState(0);

  // Period clients explorer state (1 month / multi-month / full year)
  const [periodPreset, setPeriodPreset] = useState<PeriodRangePreset>('single');
  const [rangeStartMonth, setRangeStartMonth] = useState<number>(Math.max(1, initMonth - 2));
  const [rangeEndMonth, setRangeEndMonth] = useState<number>(initMonth);
  const [periodMatchMode, setPeriodMatchMode] = useState<PeriodClientMatchMode>('started');
  const [periodClientsOpen, setPeriodClientsOpen] = useState(false);
  const [periodSearch, setPeriodSearch] = useState('');
  const periodClientsRef = useRef<HTMLDivElement | null>(null);

  // Inline per-service purchase cost editor inside Statistiques -> Services
  const [serviceCostsOpen, setServiceCostsOpen] = useState(false);
  const [focusedCostServiceKey, setFocusedCostServiceKey] = useState<string | null>(null);
  const [serviceCostDrafts, setServiceCostDrafts] = useState<Record<string, string>>({});
  const [serviceModeDrafts, setServiceModeDrafts] = useState<
    Record<string, ServiceCostBillingMode>
  >({});
  const [customCostName, setCustomCostName] = useState('');
  const [customCostAmount, setCustomCostAmount] = useState('');
  const [customCostMode, setCustomCostMode] =
    useState<ServiceCostBillingMode>('per_subscriber');
  const [costNotice, setCostNotice] = useState('');
  const serviceCostsRef = useRef<HTMLElement | null>(null);

  // Keep per-service default supplier costs & mail exclusions synchronized with Comptes & mails
  useEffect(() => {
    setServiceDefaultCosts(readServiceSupplierCosts());
    setExcludedMailKeys(readExcludedMailKeys());
    const syncStorage = (e?: StorageEvent) => {
      if (!e || !e.key || e.key === SERVICE_SUPPLIER_COSTS_STORAGE_KEY) {
        setServiceDefaultCosts(readServiceSupplierCosts());
      }
      if (!e || !e.key || e.key === EXCLUDED_MAIL_ACCOUNTING_STORAGE_KEY) {
        setExcludedMailKeys(readExcludedMailKeys());
      }
    };
    const onCustomExcluded = () => setExcludedMailKeys(readExcludedMailKeys());
    const onCustomCosts = () => setServiceDefaultCosts(readServiceSupplierCosts());
    const onFocus = () => {
      setServiceDefaultCosts(readServiceSupplierCosts());
      setExcludedMailKeys(readExcludedMailKeys());
    };
    window.addEventListener('storage', syncStorage);
    window.addEventListener(EXCLUDED_MAIL_ACCOUNTING_EVENT, onCustomExcluded);
    window.addEventListener(SERVICE_SUPPLIER_COSTS_EVENT, onCustomCosts);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('storage', syncStorage);
      window.removeEventListener(EXCLUDED_MAIL_ACCOUNTING_EVENT, onCustomExcluded);
      window.removeEventListener(SERVICE_SUPPLIER_COSTS_EVENT, onCustomCosts);
      window.removeEventListener('focus', onFocus);
    };
  }, [revision]);

  const handleToggleExcludedMail = (email: string, serviceFamily: string) => {
    const key = mailAccountingKey(email, serviceFamily);
    if (!key) return;
    setExcludedMailKeys(toggleExcludedMailKey(key));
  };

  const openServiceCostEditor = (serviceFamily?: string) => {
    setMobileOptionsOpen(false);
    setStatsTab('services');
    setServiceCostsOpen(true);
    const key = serviceFamily ? normalizeServiceCostKey(serviceFamily) : null;
    setFocusedCostServiceKey(key);
    window.requestAnimationFrame(() => {
      serviceCostsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const getStatsCostDraftValue = (serviceKey: string, serviceFamily: string): string => {
    if (serviceKey in serviceCostDrafts) return serviceCostDrafts[serviceKey];
    const existing = resolveServiceSupplierCostEntry(serviceDefaultCosts, serviceFamily);
    return existing ? String(existing.monthlyCostXof) : '';
  };

  const getStatsCostDraftMode = (
    serviceKey: string,
    serviceFamily: string,
    totalAccounts: number
  ): ServiceCostBillingMode => {
    if (serviceKey in serviceModeDrafts) return serviceModeDrafts[serviceKey];
    const existing = resolveServiceSupplierCostEntry(serviceDefaultCosts, serviceFamily);
    if (existing) return existing.billingMode;
    return totalAccounts === 0 ? 'per_subscriber' : 'per_account';
  };

  const storeDefaults = (next: ServiceSupplierCostMap) => {
    if (!writeServiceSupplierCosts(next)) {
      setCostNotice('Coût non enregistré. Le stockage de ce navigateur est indisponible ou plein.');
      return false;
    }
    setServiceDefaultCosts(next);
    return true;
  };

  const handleSaveStatsServiceCost = (
    serviceFamily: string,
    serviceKey: string,
    totalAccounts: number,
    overrideMode?: ServiceCostBillingMode
  ) => {
    const raw = getStatsCostDraftValue(serviceKey, serviceFamily).trim();
    const mode = overrideMode ?? getStatsCostDraftMode(serviceKey, serviceFamily, totalAccounts);
    if (!raw) {
      const next = removeServiceSupplierCost(serviceDefaultCosts, serviceFamily);
      if (!storeDefaults(next)) return;
      setServiceCostDrafts((prev) => {
        const copy = { ...prev };
        delete copy[serviceKey];
        return copy;
      });
      setServiceModeDrafts((prev) => {
        const copy = { ...prev };
        delete copy[serviceKey];
        return copy;
      });
      setCostNotice(`Coût retiré pour ${serviceFamily}.`);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setCostNotice(`Montant invalide pour ${serviceFamily}.`);
      return;
    }
    const next = upsertServiceSupplierCost(serviceDefaultCosts, serviceFamily, parsed, mode);
    if (!storeDefaults(next)) return;
    setServiceCostDrafts((prev) => ({ ...prev, [serviceKey]: String(Math.round(parsed)) }));
    setServiceModeDrafts((prev) => ({ ...prev, [serviceKey]: mode }));
    const modeLabel = mode === 'per_subscriber' ? '/ abonné' : '/ compte / mois';
    setCostNotice(
      `Coût de ${serviceFamily} enregistré (${formatFcfa(Math.round(parsed))} ${modeLabel}). Marges mises à jour.`
    );
  };

  const handleClearStatsServiceCost = (serviceFamily: string, serviceKey: string) => {
    const next = removeServiceSupplierCost(serviceDefaultCosts, serviceFamily);
    if (!storeDefaults(next)) return;
    setServiceCostDrafts((prev) => {
      const copy = { ...prev };
      delete copy[serviceKey];
      return copy;
    });
    setServiceModeDrafts((prev) => {
      const copy = { ...prev };
      delete copy[serviceKey];
      return copy;
    });
    setCostNotice(`Coût retiré pour ${serviceFamily}.`);
  };

  const handleAddCustomStatsCost = (e: React.FormEvent) => {
    e.preventDefault();
    const family = extractServiceCostFamily(customCostName);
    const parsed = Number(customCostAmount.trim());
    if (!family) {
      setCostNotice('Indiquez le nom du service (ex. Snapchat L).');
      return;
    }
    if (!customCostAmount.trim() || !Number.isFinite(parsed) || parsed < 0) {
      setCostNotice(`Saisissez un montant valide en FCFA pour ${family}.`);
      return;
    }
    const key = normalizeServiceCostKey(family);
    const next = upsertServiceSupplierCost(serviceDefaultCosts, family, parsed, customCostMode);
    if (!storeDefaults(next)) return;
    setServiceCostDrafts((prev) => ({ ...prev, [key]: String(Math.round(parsed)) }));
    setServiceModeDrafts((prev) => ({ ...prev, [key]: customCostMode }));
    setFocusedCostServiceKey(key);
    setCustomCostName('');
    setCustomCostAmount('');
    const modeLabel = customCostMode === 'per_subscriber' ? '/ abonné' : '/ compte / mois';
    setCostNotice(`Coût de ${family} enregistré (${formatFcfa(Math.round(parsed))} ${modeLabel}).`);
  };

  const handleClearExcludedMails = () => {
    setExcludedMailKeys(clearExcludedMailKeys());
  };

  useEffect(() => {
    let live = true;
    setSnapshot(null);
    setPrevYearSnapshot(null);
    setPricingReady(false);
    setRegistryFailed(false);
    setFailed(false);

    void (async () => {
      try {
        const primaryPromise = client.rpc('jc_customer_statistics_v2', { p_year: year });
        const prevPromise =
          !compact && year > 2000
            ? Promise.resolve(
                client.rpc('jc_customer_statistics_v2', { p_year: year - 1 })
              ).catch(() => ({ data: null, error: true }))
            : Promise.resolve({ data: null, error: null });

        const [primaryRes, prevRes] = await Promise.all([primaryPromise, prevPromise]);
        const parsed = parseCustomerStatisticsSnapshot(primaryRes.data, year);
        if (primaryRes.error || !parsed) throw Error();

        const parsedPrev =
          !prevRes.error && prevRes.data
            ? parseCustomerStatisticsSnapshot(prevRes.data, year - 1)
            : null;

        if (live) {
          setSnapshot(parsed);
          setPrevYearSnapshot(parsedPrev);
        }
      } catch {
        if (live) setFailed(true);
      }
    })();

    return () => {
      live = false;
    };
  }, [client, year, revision, compact]);

  // Hydrate FCFA subscription valuations + email account supplier costs
  useEffect(() => {
    if (!snapshot || snapshot.year !== year) return;
    let live = true;

    void (async () => {
      try {
        const cataloguePromise = (async (): Promise<CataloguePriceRef[]> => {
          try {
            const [prodRes, priceRes] = await Promise.all([
              client.from('jc_products').select('id,name'),
              client.from('jc_prices').select('product_id,duration,months,unit_price'),
            ]);
            if (prodRes.error || priceRes.error) return [];
            const nameById = new Map<string, string>(
              (prodRes.data ?? []).map((p: { id: string; name: string }) => [p.id, p.name])
            );
            return (priceRes.data ?? [])
              .map(
                (q: {
                  product_id: string;
                  duration: string;
                  months: number | null;
                  unit_price: number;
                }) => ({
                  productId: q.product_id,
                  productName: nameById.get(q.product_id) ?? '',
                  duration: q.duration,
                  months: typeof q.months === 'number' ? q.months : null,
                  unitPrice: Number(q.unit_price) || 0,
                })
              )
              .filter((item) => item.unitPrice > 0 && item.productName.length > 0);
          } catch {
            return [];
          }
        })();

        const subsPromise = (async (): Promise<PricedSubscriptionRow[]> => {
          const all: PricedSubscriptionRow[] = [];
          const maxPages = compact ? 5 : SUBSCRIPTIONS_MAX_PAGES;
          const statusParam = compact ? 'active' : 'all';

          for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
            try {
              const res = await client.rpc('jc_list_subscriptions_v2', {
                p_query: '',
                p_status: statusParam,
                p_offset: pageIndex * SUBSCRIPTIONS_PAGE_SIZE,
                p_customer: null,
              });
              if (res.error || !res.data || typeof res.data !== 'object') break;
              const payload = res.data as {
                count?: number;
                rows?: PricedSubscriptionRow[];
              };
              const chunk = Array.isArray(payload.rows) ? payload.rows : [];
              all.push(...chunk);
              const total = typeof payload.count === 'number' ? payload.count : all.length;
              if (chunk.length < SUBSCRIPTIONS_PAGE_SIZE || all.length >= total) break;
            } catch {
              break;
            }
          }
          return all;
        })();

        const emailsPromise = compact
          ? Promise.resolve([] as EmailAccountCostRef[])
          : Promise.resolve(client.rpc('jc_list_email_accounts_v2'))
              .then((res) =>
                res.error || !Array.isArray(res.data)
                  ? null
                  : (res.data as EmailAccountCostRef[])
              )
              .catch(() => null);

        const trackingEmailsPromise = compact
          ? Promise.resolve(new Map<string, string>())
          : readTrackingRows<{ id: string; assigned_email?: string | null }>(client, 'accounts')
              .then((res) => {
                const map = new Map<string, string>();
                for (const row of res.rows) {
                  const em = (row.assigned_email ?? '').trim();
                  if (row.id && em) map.set(row.id, em);
                }
                return map;
              })
              .catch(() => new Map<string, string>());

        const [catPrices, subs, emails, trackingEmailById] = await Promise.all([
          cataloguePromise,
          subsPromise,
          emailsPromise,
          trackingEmailsPromise,
        ]);
        if (!live) return;

        const hydratedSubs = subs.map((sub) => {
          const email = (sub.assigned_email ?? '').trim() || trackingEmailById.get(sub.id) || '';
          return email ? { ...sub, assigned_email: email } : sub;
        });

        setCataloguePrices(catPrices);
        setPricedSubscriptions(hydratedSubs);
        setRegistryFailed(emails === null);
        setEmailAccounts(emails ?? []);
        setPricingReady(true);
      } catch {
        if (live) setPricingReady(true);
      }
    })();

    return () => {
      live = false;
    };
  }, [client, snapshot, year, compact, revision]);

  const availableServices = useMemo(
    () => extractAvailableServices(pricedSubscriptions, emailAccounts),
    [pricedSubscriptions, emailAccounts]
  );

  // Build unified list of toggleable mail accounts (registry + any email seen on subscriptions)
  const accountingMailItems = useMemo(() => {
    const byKey = new Map<
      string,
      {
        key: string;
        email: string;
        serviceFamily: string;
        monthlyCostXof: number | null;
        activeCount: number;
      }
    >();

    for (const acc of emailAccounts) {
      if (acc.status === 'retired') continue;
      const email = (acc.email ?? '').trim().toLowerCase();
      if (!email) continue;
      const key = mailAccountingKey(email, acc.service_family);
      if (!key || byKey.has(key)) continue;
      const resolved = resolveEffectiveAccountMonthlyCost(
        acc.monthly_cost_xof,
        acc.service_family,
        serviceDefaultCosts
      );
      byKey.set(key, {
        key,
        email,
        serviceFamily: acc.service_family,
        monthlyCostXof: resolved.costXof,
        activeCount: 0,
      });
    }

    for (const sub of pricedSubscriptions) {
      if (sub.status === 'cancelled' || sub.status === 'draft') continue;
      const email = (sub.assigned_email ?? '').trim().toLowerCase();
      if (!email) continue;
      const rawLabel = subscriptionServiceLabel(sub);
      const family = (rawLabel.split(/\s+[—–-]\s+/)[0] || rawLabel).trim() || 'Service';
      const key = mailAccountingKey(email, rawLabel);
      if (!key) continue;
      let item = byKey.get(key);
      if (!item) {
        const resolved = resolveEffectiveAccountMonthlyCost(null, family, serviceDefaultCosts);
        item = {
          key,
          email,
          serviceFamily: family,
          monthlyCostXof: resolved.costXof,
          activeCount: 0,
        };
        byKey.set(key, item);
      }
      if (sub.status === 'active' || sub.status === 'due_soon') {
        item.activeCount += 1;
      }
    }

    return Array.from(byKey.values()).sort(
      (a, b) =>
        a.serviceFamily.localeCompare(b.serviceFamily, 'fr') ||
        a.email.localeCompare(b.email, 'fr')
    );
  }, [emailAccounts, pricedSubscriptions, serviceDefaultCosts]);

  const includedEmailAccounts = useMemo(
    () =>
      excludedMailKeys.size === 0
        ? emailAccounts
        : emailAccounts.filter(
            (acc) => !isMailAccountExcluded(acc.email, acc.service_family, excludedMailKeys)
          ),
    [emailAccounts, excludedMailKeys]
  );

  const includedSubscriptions = useMemo(
    () =>
      excludedMailKeys.size === 0
        ? pricedSubscriptions
        : pricedSubscriptions.filter((sub) => {
            const label =
              subscriptionServiceLabel(sub);
            return !isMailAccountExcluded(sub.assigned_email, label, excludedMailKeys);
          }),
    [pricedSubscriptions, excludedMailKeys]
  );

  const excludedLiveMailCount = useMemo(
    () => accountingMailItems.filter((item) => excludedMailKeys.has(item.key)).length,
    [accountingMailItems, excludedMailKeys]
  );

  const isServiceFiltered = !compact && selectedService !== 'all';

  const activeSubscriptions = useMemo(
    () =>
      isServiceFiltered
        ? filterSubscriptionsByService(includedSubscriptions, selectedService)
        : includedSubscriptions,
    [isServiceFiltered, includedSubscriptions, selectedService]
  );

  const supplierCostSummary = useMemo(
    () =>
      computeSupplierMonthlyCost(
        includedEmailAccounts,
        isServiceFiltered ? selectedService : 'all',
        usableCosts,
        activeSubscriptions,
        cataloguePrices
      ),
    [
      includedEmailAccounts,
      isServiceFiltered,
      selectedService,
      usableCosts,
      activeSubscriptions,
      cataloguePrices,
    ]
  );

  const allEffectiveSnapshotMonths = useMemo(() => {
    if (!snapshot || snapshot.year !== year) return [];
    return isServiceFiltered
      ? buildFilteredCustomerMonths(snapshot.months, activeSubscriptions)
      : snapshot.months;
  }, [snapshot, year, isServiceFiltered, activeSubscriptions]);

  const months = useMemo(
    () => allEffectiveSnapshotMonths.filter((m) => m.month.startsWith(year + '-')),
    [allEffectiveSnapshotMonths, year]
  );

  const prevYearMonths = useMemo(
    () =>
      !isServiceFiltered && prevYearSnapshot?.year === year - 1
        ? prevYearSnapshot.months.filter((m) => m.month.startsWith(year - 1 + '-'))
        : [],
    [isServiceFiltered, prevYearSnapshot, year]
  );

  const prevByMonthNum = useMemo(
    () => new Map(prevYearMonths.map((m) => [Number(m.month.slice(5, 7)), m])),
    [prevYearMonths]
  );

  const selectedId = year + '-' + String(month).padStart(2, '0');
  const analysis = useMemo(
    () =>
      snapshot?.year === year
        ? computeMonthMetrics(allEffectiveSnapshotMonths, selectedId)
        : null,
    [snapshot, year, allEffectiveSnapshotMonths, selectedId]
  );

  const annual = useMemo(() => computeAnnualSummary(months), [months]);
  const yoy = useMemo(
    () => compareYears(months, prevYearMonths, month, year - 1),
    [months, prevYearMonths, month, year]
  );

  const pricingSeries = useMemo(
    () =>
      buildMonthlyPricingSeries(
        months,
        activeSubscriptions,
        cataloguePrices,
        supplierCostSummary
      ),
    [months, activeSubscriptions, cataloguePrices, supplierCostSummary]
  );

  const pricingByMonth = useMemo(
    () => new Map(pricingSeries.map((p) => [p.month, p])),
    [pricingSeries]
  );

  const selectedPricing = useMemo(
    () => computeSelectedMonthPricing(pricingSeries, selectedId),
    [pricingSeries, selectedId]
  );

  const annualPricing = useMemo(
    () => computeAnnualPricingSummary(pricingSeries, supplierCostSummary),
    [pricingSeries, supplierCostSummary]
  );

  const portfolio = useMemo(
    () => computePortfolioValuation(activeSubscriptions, cataloguePrices, 6),
    [activeSubscriptions, cataloguePrices]
  );

  const serviceTable = useMemo(
    () =>
      computeServicePerformanceTable(
        includedSubscriptions,
        includedEmailAccounts,
        cataloguePrices,
        year,
        usableCosts
      ),
    [includedSubscriptions, includedEmailAccounts, cataloguePrices, year, usableCosts]
  );

  const visiblePricingSeries = useMemo(
    () => sliceChartWindow(pricingSeries, selectedId, chartWindow),
    [pricingSeries, selectedId, chartWindow]
  );

  const visibleCustomerMonths = useMemo(
    () => sliceChartWindow(months, selectedId, chartWindow),
    [months, selectedId, chartWindow]
  );

  const topCustomers = useMemo(
    () => computeTopCustomers(activeSubscriptions, cataloguePrices, 6),
    [activeSubscriptions, cataloguePrices]
  );

  const maxMonthForYear = year === currentYear ? currentMonth : 12;

  // Clamp multi-month bounds when changing year
  const clampedRangeStart = Math.min(rangeStartMonth, maxMonthForYear);
  const clampedRangeEnd = Math.min(rangeEndMonth, maxMonthForYear);
  const effectiveFromMonth =
    periodPreset === 'year'
      ? 1
      : periodPreset === 'single'
        ? month
        : Math.min(clampedRangeStart, clampedRangeEnd);
  const effectiveToMonth =
    periodPreset === 'year'
      ? maxMonthForYear
      : periodPreset === 'single'
        ? month
        : Math.max(clampedRangeStart, clampedRangeEnd);

  const fromMonthId = `${year}-${String(effectiveFromMonth).padStart(2, '0')}`;
  const toMonthId = `${year}-${String(effectiveToMonth).padStart(2, '0')}`;

  const periodLabel = useMemo(() => {
    if (periodPreset === 'year') return `Année ${year}`;
    if (fromMonthId === toMonthId) {
      const m = monthName(fromMonthId);
      return `${m.charAt(0).toUpperCase() + m.slice(1)} ${year}`;
    }
    const startLabel = monthName(fromMonthId, true);
    const endLabel = monthName(toMonthId, true);
    return `${startLabel.charAt(0).toUpperCase() + startLabel.slice(1)} – ${endLabel.charAt(0).toUpperCase() + endLabel.slice(1)} ${year}`;
  }, [periodPreset, fromMonthId, toMonthId, year]);

  const periodClients = useMemo(
    () =>
      listPeriodClients(
        activeSubscriptions,
        cataloguePrices,
        fromMonthId,
        toMonthId,
        periodMatchMode
      ),
    [activeSubscriptions, cataloguePrices, fromMonthId, toMonthId, periodMatchMode]
  );

  const filteredPeriodClients = useMemo(() => {
    const q = normalizeClientSearch(periodSearch);
    if (!q) return periodClients;
    return periodClients.filter(
      (row) =>
        normalizeClientSearch(row.name).includes(q) ||
        normalizeClientSearch(row.phone).includes(q) ||
        normalizeClientSearch(row.service).includes(q) ||
        normalizeClientSearch(row.formula).includes(q)
    );
  }, [periodClients, periodSearch]);

  const periodUniqueClientsCount = useMemo(
    () => new Set(filteredPeriodClients.map((r) => r.customerKey)).size,
    [filteredPeriodClients]
  );

  const periodSalesXof = useMemo(
    () => filteredPeriodClients.reduce((sum, r) => sum + (r.saleXof ?? 0), 0),
    [filteredPeriodClients]
  );

  const exportPeriodClientsExcel = () => {
    if (filteredPeriodClients.length === 0) return;
    const rangeSlug =
      periodPreset === 'year'
        ? `${year}`
        : fromMonthId === toMonthId
          ? fromMonthId
          : `${fromMonthId}_a_${toMonthId}`;
    const serviceSlug = isServiceFiltered
      ? '-' +
        selectedService
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
      : '';
    const sheets = buildPeriodClientsExcelSheets(filteredPeriodClients, periodLabel);
    downloadExcelWorkbook(`jc-clients-${rangeSlug}${serviceSlug}.xlsx`, sheets);
  };

  const jumpToPeriodClients = () => {
    setStatsTab('clients');
    setPeriodClientsOpen(true);
    window.setTimeout(() => {
      periodClientsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const jumpToMailExclusions = () => {
    setMobileOptionsOpen(false);
    setStatsTab('services');
    window.setTimeout(() => {
      mailExclusionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const copyMonthlySummary = async () => {
    if (!analysis) return;
    const topService = isServiceFiltered
      ? serviceTable.rows.find((row) => row.service === selectedService)
      : serviceTable.rows[0];
    const text = formatMonthlyStatsSummary({
      monthLabel: monthName(selectedId),
      year,
      serviceFilter: isServiceFiltered ? selectedService : null,
      salesXof: pricingReady && selectedPricing ? selectedPricing.month.startedValue : null,
      startedCount: pricingReady && selectedPricing ? selectedPricing.month.startedCount : null,
      supplierCostXof:
        pricingReady && selectedPricing && supplierCostSummary.costedAccountCount > 0
          ? selectedPricing.month.supplierCost
          : null,
      hasSupplierCost: pricingReady && supplierCostSummary.costedAccountCount > 0,
      netMarginXof:
        pricingReady && selectedPricing?.month.hasSupplierCost
          ? selectedPricing.month.netMargin
          : null,
      marginPercent:
        pricingReady && selectedPricing?.month.hasSupplierCost
          ? selectedPricing.month.marginPercent
          : null,
      customers: analysis.month.customers,
      newCustomers: analysis.month.new_customers,
      renewedCustomers: analysis.month.renewed,
      renewalRate: analysis.renewalRate,
      topService: topService
        ? {
            service: topService.service,
            activeCount: topService.activeCount,
            monthlyProfitXof: topService.monthlyProfitXof,
          }
        : null,
      excludedMailCount: excludedLiveMailCount,
    });

    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }

    setCopyFeedback(copied ? 'copied' : 'error');
    setMobileOptionsOpen(false);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopyFeedback('idle'), 2600);
  };

  const stepMonth = (delta: number) => {
    const nextMonth = month + delta;
    if (nextMonth < 1) {
      if (year > 2000) {
        setYear(year - 1);
        setMonth(12);
      }
      return;
    }
    if (nextMonth > maxMonthForYear) {
      if (year < currentYear) {
        setYear(year + 1);
        setMonth(1);
      }
      return;
    }
    setMonth(nextMonth);
  };

  const exportExcel = () => {
    if (!months.length) return;
    const serviceSlug = isServiceFiltered
      ? '-' +
        selectedService
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
      : '';
    const sheets = buildStatisticsExcelSheets({
      year,
      selectedId,
      selectedMonthLabel: monthName(selectedId),
      serviceFilter: isServiceFiltered ? selectedService : null,
      excludedMailCount: excludedLiveMailCount,
      analysis,
      annual,
      yoy,
      months,
      pricingReady,
      pricingByMonth,
      selectedPricing,
      annualPricing,
      supplierCostSummary,
      serviceTable,
      topCustomers,
    });
    downloadExcelWorkbook(`jc-statistiques-${year}${serviceSlug}.xlsx`, sheets);
  };

  if (compact) {
    const recentSix = months.slice(-6);

    return (
      <section
        className="manager-panel jc-customer-stats jc-customer-stats-compact"
        aria-label="Résumé des statistiques clients"
      >
        <div className="jc-customer-stats-head">
          <div>
            <h2>Clients ce mois-ci</h2>
            {analysis ? (
              <div className="jc-compact-metric-row">
                <strong className="jc-customer-stats-count">
                  {formatInt(analysis.month.customers)}
                </strong>
                <DeltaInline delta={analysis.deltas.customers} suffix=" vs mois préc." />
              </div>
            ) : (
              <p className="jc-customer-stats-count">—</p>
            )}
          </div>
          <button type="button" onClick={onOpen}>
            <span>Voir les statistiques</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </button>
        </div>

        {failed && (
          <p role="alert" className="jc-stats-alert">
            Statistiques indisponibles.{' '}
            <button type="button" onClick={() => refresh((n) => n + 1)}>
              Réessayer
            </button>
          </p>
        )}
        {!snapshot && !failed && <p role="status">Chargement des statistiques…</p>}

        {analysis && (
          <div className="jc-compact-details">
            <div className="jc-compact-submetrics">
              <span>
                Nouveaux <strong>{formatInt(analysis.month.new_customers)}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Renouvellements <strong>{formatInt(analysis.month.renewed)}</strong>
              </span>
              {pricingReady && portfolio.activeValue > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Actifs <strong>{formatFcfa(portfolio.activeValue)}</strong>
                  </span>
                </>
              )}
            </div>
            <MiniSparkArea months={recentSix} selectedId={selectedId} />
          </div>
        )}
      </section>
    );
  }

  const selectedMonthHasMargin = Boolean(
    pricingReady &&
      selectedPricing &&
      selectedPricing.month.hasSupplierCost &&
      selectedPricing.month.netMargin !== null
  );

  return (
    <div className="jc-stats-page">
      <section
        className="manager-panel jc-customer-stats"
        aria-label="Statistiques mensuelles des ventes, services et clients"
      >
        <header className="jc-customer-stats-head">
          <div className="jc-stats-title-block">
            <h2>Statistiques · {year}</h2>
            <p className="jc-stats-meta-line">
              <span>
                {monthName(selectedId)} {year}
              </span>
              {year === currentYear && month === currentMonth && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Mois en cours</span>
                </>
              )}
              {isServiceFiltered && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{selectedService}</span>
                </>
              )}
            </p>
          </div>
          <div className="jc-stats-head-actions">
            <button
              type="button"
              disabled={!analysis}
              onClick={() => void copyMonthlySummary()}
              title="Copier le bilan mensuel prêt à partager"
            >
              {copyFeedback === 'copied' ? (
                <Check size={15} aria-hidden="true" />
              ) : (
                <Copy size={15} aria-hidden="true" />
              )}
              <span>{copyFeedback === 'copied' ? 'Bilan copié' : 'Copier le bilan'}</span>
            </button>
            <button
              type="button"
              disabled={!months.length}
              onClick={exportExcel}
              title="Exporter les statistiques en classeur Excel (.xlsx) avec onglets et colonnes distincts"
            >
              <Download size={15} aria-hidden="true" />
              <span>Exporter Excel</span>
            </button>
            <button type="button" onClick={() => refresh((n) => n + 1)}>
              <RefreshCw size={15} aria-hidden="true" />
              <span>Actualiser</span>
            </button>
          </div>
        </header>

        <div className="jc-stats-toolbar jc-stats-toolbar-simple">
          <div className="jc-stats-nav-group">
            <button
              type="button"
              aria-label="Mois précédent"
              disabled={year <= 2000 && month <= 1}
              onClick={() => stepMonth(-1)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>

            <label className="jc-stats-month-select">
              <span className="sr-only">Mois</span>
              <select
                aria-label="Mois"
                value={String(month).padStart(2, '0')}
                onChange={(e) => setMonth(Number(e.target.value))}
              >
                {Array.from({ length: maxMonthForYear }, (_, i) => i + 1).map((m) => {
                  const value = String(m).padStart(2, '0');
                  return (
                    <option key={m} value={value}>
                      {monthName(year + '-' + value)}
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="jc-stats-year-select">
              <span className="sr-only">Année</span>
              <select
                aria-label="Année"
                value={year}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setSnapshot(null);
                  setYear(next);
                  setMonth((m) => (next === currentYear ? Math.min(m, currentMonth) : m));
                }}
              >
                {Array.from(
                  { length: Math.max(1, currentYear - 1999) },
                  (_, i) => currentYear - i
                ).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              aria-label="Mois suivant"
              disabled={year >= currentYear && month >= currentMonth}
              onClick={() => stepMonth(1)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>

          <div className="jc-stats-filter-row">
            {availableServices.length > 0 && (
              <div className="jc-stats-service-filter">
                <label>
                  <span className="sr-only">Filtrer par service</span>
                  <select
                    aria-label="Filtrer par service"
                    value={selectedService}
                    onChange={(e) => setSelectedService(e.target.value)}
                  >
                    <option value="all">Tous les services</option>
                    {availableServices.map((svc) => (
                      <option key={svc} value={svc}>
                        {svc}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <button
              type="button"
              className="jc-stats-mobile-options-btn"
              aria-expanded={mobileOptionsOpen}
              aria-haspopup="dialog"
              onClick={() => setMobileOptionsOpen(true)}
            >
              <SlidersHorizontal size={15} aria-hidden="true" />
              <span>Options</span>
            </button>
          </div>
        </div>

        {copyFeedback !== 'idle' && (
          <div className="jc-stats-copy-toast" role="status" aria-live="polite">
            {copyFeedback === 'copied'
              ? `Bilan de ${monthName(selectedId)} ${year} copié dans le presse-papiers.`
              : 'Impossible de copier automatiquement le bilan sur cet appareil.'}
          </div>
        )}

        {isServiceFiltered && (
          <div className="jc-stats-filter-banner" role="status">
            <span>
              Service affiché : <strong>{selectedService}</strong> · {activeSubscriptions.length}{' '}
              abonnement{activeSubscriptions.length > 1 ? 's' : ''}
            </span>
            <button
              type="button"
              className="jc-stats-service-reset"
              onClick={() => setSelectedService('all')}
            >
              Tous les services
            </button>
          </div>
        )}

        {excludedLiveMailCount > 0 && (
          <div className="jc-excluded-accounting-bar" role="status">
            <span>
              <strong>
                {excludedLiveMailCount} mail{excludedLiveMailCount > 1 ? 's' : ''}
              </strong>{' '}
              exclu{excludedLiveMailCount > 1 ? 's' : ''} des calculs (coûts fournisseurs &amp;
              revenus).
            </span>
            <div className="jc-excluded-bar-actions">
              <button type="button" onClick={jumpToMailExclusions}>
                Gérer
              </button>
              <button type="button" onClick={handleClearExcludedMails}>
                Tout réinclure
              </button>
            </div>
          </div>
        )}

        {failed && (
          <div role="alert" className="jc-stats-alert">
            <span>Statistiques indisponibles. Actualisez pour réessayer.</span>
            <button type="button" onClick={() => refresh((n) => n + 1)}>
              Réessayer
            </button>
          </div>
        )}

        {registryFailed && !failed && (
          <div role="alert" className="jc-stats-alert">
            <span>Répertoire indisponible. Les coûts, places et marges ne peuvent pas être vérifiés.</span>
            <button type="button" onClick={() => refresh((n) => n + 1)}>
              Réessayer
            </button>
          </div>
        )}

        {!snapshot && !failed && (
          <div className="jc-stats-skeleton" role="status" aria-label="Chargement des statistiques">
            <div className="jc-skel-hero" />
            <div className="jc-skel-chart" />
          </div>
        )}

        {analysis && (
          <div className="jc-stats-unified">
            {/* Sous-onglets Statistiques : Synthèse · Services · Clients & période */}
            <div
              className="jc-stats-subtabs"
              role="tablist"
              aria-label="Sections des statistiques"
            >
              <button
                type="button"
                role="tab"
                aria-selected={statsTab === 'summary'}
                onClick={() => setStatsTab('summary')}
              >
                Synthèse
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statsTab === 'services'}
                onClick={() => setStatsTab('services')}
              >
                Services ({formatInt(serviceTable.rows.length)})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statsTab === 'clients'}
                onClick={() => setStatsTab('clients')}
              >
                Clients &amp; période
              </button>
            </div>

            {statsTab === 'summary' && (
              <>
                {/* 1. Ventes, coûts, bénéfice net & clients du mois */}
                <div
                  className="jc-finance-strip"
                  role="group"
                  aria-label={`Indicateurs clés · ${monthName(selectedId)} ${year}`}
                >
                  <div>
                    <span>Ventes · {monthName(selectedId, true)}</span>
                    <strong>
                      {pricingReady && selectedPricing
                        ? formatFcfa(selectedPricing.month.startedValue)
                        : '—'}
                    </strong>
                    {pricingReady && selectedPricing ? (
                      <>
                        <DeltaInline delta={selectedPricing.startedDelta} compactFcfa />
                        <small>
                          {formatInt(selectedPricing.month.startedCount)} abonnement
                          {selectedPricing.month.startedCount > 1 ? 's' : ''} démarré
                          {selectedPricing.month.startedCount > 1 ? 's' : ''}
                          {selectedPricing.month.annualSales > 0 &&
                            ` · dont ${formatFcfa(selectedPricing.month.annualSales)} en offres annuelles`}
                        </small>
                      </>
                    ) : (
                      <small>Chargement…</small>
                    )}
                  </div>

                  <div>
                    <span>Coûts fournisseurs · {monthName(selectedId, true)}</span>
                    <strong>
                      {pricingReady
                        ? supplierCostSummary.costedAccountCount > 0
                          ? formatFcfa(selectedPricing?.month.supplierCost ?? 0)
                          : 'Non saisi'
                        : '—'}
                    </strong>
                    <small>
                      {pricingReady
                        ? supplierCostSummary.costedAccountCount > 0
                          ? `${supplierCostSummary.costedAccountCount} source${
                              supplierCostSummary.costedAccountCount > 1 ? 's' : ''
                            } renseignée${supplierCostSummary.costedAccountCount > 1 ? 's' : ''}${
                              supplierCostSummary.missingCostAccountCount > 0
                                ? ` · ${supplierCostSummary.missingCostAccountCount} sans coût`
                                : ''
                            }${selectedPricing?.month.annualSupplierCost
                              ? ` · dont ${formatFcfa(selectedPricing.month.annualSupplierCost)} d’achats annuels`
                              : ''}`
                          : (
                              <button
                                type="button"
                                className="jc-kpi-inline-link"
                                onClick={() => openServiceCostEditor()}
                              >
                                Définir les coûts d’achat →
                              </button>
                            )
                        : 'Calcul en cours…'}
                    </small>
                  </div>

                  <div>
                    <span>Bénéfice net · {monthName(selectedId, true)}</span>
                    <strong
                      className={
                        selectedMonthHasMargin
                          ? marginToneClass(selectedPricing?.month.netMargin)
                          : undefined
                      }
                    >
                      {selectedMonthHasMargin && selectedPricing?.month.netMargin !== null
                        ? formatSignedFcfa(selectedPricing!.month.netMargin!)
                        : '—'}
                    </strong>
                    <small>
                      {selectedMonthHasMargin && selectedPricing
                        ? `${
                            selectedPricing.month.marginPercent !== null
                              ? `${formatDecimal(selectedPricing.month.marginPercent)} % de marge · `
                              : ''
                          }Revenu récurrent ${formatCompactFcfa(selectedPricing.month.normalizedCoveredValue)} F/mois`
                        : pricingReady
                          ? supplierCostSummary.costedAccountCount === 0
                            ? (
                                <button
                                  type="button"
                                  className="jc-kpi-inline-link"
                                  onClick={() => openServiceCostEditor()}
                                >
                                  Saisir les coûts d’achat →
                                </button>
                              )
                            : 'Aucune activité sur ce mois'
                          : 'Calcul en cours…'}
                    </small>
                  </div>

                  <div>
                    <span>Clients · {monthName(selectedId, true)}</span>
                    <strong>{formatInt(analysis.month.customers)}</strong>
                    <DeltaInline delta={analysis.deltas.customers} suffix=" vs mois préc." />
                    <small className="jc-kpi-client-foot">
                      <span>
                        {formatInt(analysis.month.new_customers)} nouv. ·{' '}
                        {formatInt(analysis.month.renewed)} renouv.
                        {analysis.renewalRate !== null
                          ? ` (${formatDecimal(analysis.renewalRate, 0)} %)`
                          : ''}
                      </span>
                      <button
                        type="button"
                        className="jc-kpi-link-btn"
                        onClick={jumpToPeriodClients}
                      >
                        Liste clients ↓
                      </button>
                    </small>
                  </div>
                </div>

                {/* 2. Graphique mensuel épuré (3 indicateurs + fenêtre 6 mois / 12 mois) */}
                <div className="jc-section-block">
                  <div className="jc-section-head">
                    <div>
                      <h3>
                        Évolution mensuelle · {CHART_METRIC_LABELS[metric]} (
                        {chartWindow === 6 && months.length > 6 ? '6 mois' : year})
                      </h3>
                      <div className="jc-legend-items">
                        {metric === 'customers' ? (
                          <>
                            <span className="jc-legend-item">
                              <i className="jc-swatch is-forest" aria-hidden="true" />
                              Renouvellements
                            </span>
                            <span className="jc-legend-item">
                              <i className="jc-swatch is-amber" aria-hidden="true" />
                              Nouveaux clients
                            </span>
                          </>
                        ) : metric === 'netMargin' ? (
                          <>
                            <span className="jc-legend-item">
                              <i className="jc-swatch is-forest" aria-hidden="true" />
                              {annualPricing.hasSupplierCost ? 'Bénéfice mensuel' : 'Revenu mensuel récurrent'}
                            </span>
                            {annualPricing.hasSupplierCost && (
                              <span className="jc-legend-item">
                                <i className="jc-swatch is-danger" aria-hidden="true" />
                                Déficit mensuel
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="jc-legend-item">
                            <i className="jc-swatch is-amber" aria-hidden="true" />
                            Ventes démarrées chaque mois · cliquez sur un mois pour le sélectionner
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="jc-stats-metric-controls">
                      <div
                        className="jc-stats-metric-seg"
                        role="group"
                        aria-label="Indicateur du graphique"
                      >
                        {(Object.keys(CHART_METRIC_LABELS) as ChartMetricKey[]).map((key) => (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={metric === key}
                            onClick={() => setMetric(key)}
                          >
                            {CHART_METRIC_LABELS[key]}
                          </button>
                        ))}
                      </div>
                      {months.length > 6 && (
                        <div
                          className="jc-stats-metric-seg jc-stats-window-seg"
                          role="group"
                          aria-label="Fenêtre du graphique"
                        >
                          <button
                            type="button"
                            aria-pressed={chartWindow === 6}
                            onClick={() => {
                              chartWindowManualRef.current = true;
                              setChartWindow(6);
                            }}
                          >
                            6 mois
                          </button>
                          <button
                            type="button"
                            aria-pressed={chartWindow === 12}
                            onClick={() => {
                              chartWindowManualRef.current = true;
                              setChartWindow(12);
                            }}
                          >
                            12 mois
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {metric === 'netMargin' ? (
                    <NetMarginColumnChart
                      series={visiblePricingSeries}
                      selectedId={selectedId}
                      year={year}
                      onSelectMonth={setMonth}
                      showMonthStrip={false}
                    />
                  ) : metric === 'startedValue' ? (
                    <RevenueColumnChart
                      series={visiblePricingSeries}
                      field="startedValue"
                      selectedId={selectedId}
                      year={year}
                      onSelectMonth={setMonth}
                      showMonthStrip={false}
                    />
                  ) : (
                    <VerticalColumnChart
                      months={visibleCustomerMonths}
                      prevByMonthNum={prevByMonthNum}
                      metric="customers"
                      selectedId={selectedId}
                      comparePrevYear={false}
                      year={year}
                      onSelectMonth={setMonth}
                      showMonthStrip={false}
                    />
                  )}
                </div>

                {/* 3. Fidélité & bilan annuel */}
                <div className="jc-section-block jc-section-divided">
                  <div className="jc-loyalty-panel">
                    <h3>Fidélité &amp; bilan · {year}</h3>
                    <dl className="jc-key-figures">
                      <div>
                        <dt>Ventes cumulées ({year})</dt>
                        <dd>
                          {pricingReady ? formatFcfa(annualPricing.totalStartedValue) : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt>Clients cumulés ({year})</dt>
                        <dd>{formatInt(annual.totalCustomerMonths)}</dd>
                      </div>
                      <div>
                        <dt>Nouveaux clients</dt>
                        <dd>
                          {formatInt(annual.totalNewCustomers)}
                          {annual.totalCustomerMonths > 0
                            ? ` (${formatDecimal(
                                (annual.totalNewCustomers / annual.totalCustomerMonths) * 100,
                                0
                              )} %)`
                            : ''}
                        </dd>
                      </div>
                      <div>
                        <dt>Taux de renouvellement moyen</dt>
                        <dd>
                          {annual.avgRenewalRate !== null
                            ? `${formatDecimal(annual.avgRenewalRate)} %`
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt>Meilleur mois</dt>
                        <dd>
                          {annual.bestMonth
                            ? `${monthName(annual.bestMonth.month)} · ${formatInt(
                                annual.bestMonth.customers
                              )} clients`
                            : '—'}
                        </dd>
                      </div>
                      {yoy && yoy.ytdPreviousCustomers > 0 && yoy.ytdPercent !== null && (
                        <div>
                          <dt>Évolution vs {yoy.previousYear}</dt>
                          <dd className={marginToneClass(yoy.ytdPercent)}>
                            {yoy.ytdPercent > 0 ? '+' : ''}
                            {formatDecimal(yoy.ytdPercent)} %
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>
                </div>
              </>
            )}

            {/* Onglet Services : performance par service + 1-clic exclusion comptable des mails */}
            {statsTab === 'services' && (
              <>
                <div className="jc-section-block">
                  <div className="jc-section-head">
                    <div>
                      <h3>Performance par service</h3>
                      <p className="jc-section-sub">
                        Pour une offre annuelle, la vente et l’achat par abonné comptent une seule fois
                        au démarrage. Les colonnes mensuelles indiquent les montants récurrents.
                      </p>
                    </div>
                    <div className="jc-section-head-actions">
                      <button
                        type="button"
                        className="jc-stats-cost-toggle-btn"
                        aria-expanded={serviceCostsOpen}
                        onClick={() => {
                          setServiceCostsOpen((open) => !open);
                          setFocusedCostServiceKey(null);
                        }}
                      >
                        <Coins size={14} aria-hidden="true" />
                        <span>
                          {serviceCostsOpen
                            ? 'Fermer coûts'
                            : Object.keys(serviceDefaultCosts).length > 0
                              ? `Coûts d’achat (${Object.keys(serviceDefaultCosts).length})`
                              : 'Coûts d’achat'}
                        </span>
                      </button>
                      {(serviceTable.deficitServiceCount > 0 || serviceTable.totalFreeSeats > 0) && (
                        <div className="jc-service-alert-summary" role="status">
                          {serviceTable.deficitServiceCount > 0 && (
                            <span className="is-danger">
                              {formatInt(serviceTable.deficitServiceCount)} service
                              {serviceTable.deficitServiceCount > 1 ? 's' : ''} déficitaire
                              {serviceTable.deficitServiceCount > 1 ? 's' : ''}
                            </span>
                          )}
                          {serviceTable.deficitServiceCount > 0 && serviceTable.totalFreeSeats > 0 && (
                            <span aria-hidden="true">·</span>
                          )}
                          {serviceTable.totalFreeSeats > 0 && (
                            <span>
                              {formatInt(serviceTable.totalFreeSeats)} place
                              {serviceTable.totalFreeSeats > 1 ? 's' : ''} libre
                              {serviceTable.totalFreeSeats > 1 ? 's' : ''} à remplir
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {serviceCostsOpen && (
                    <section
                      ref={serviceCostsRef}
                      className="jc-service-costs-panel"
                      aria-label="Coûts d’achat par service"
                    >
                      <div className="jc-service-costs-head">
                        <div>
                          <h3>
                            <Coins size={15} aria-hidden="true" />
                            <span>Coûts d’achat par service</span>
                          </h3>
                          <p>
                            Pour Snapchat+ annuel, choisissez <strong>Par abonné</strong> et saisissez le coût pour l’année entière.
                            Le tarif <strong>Par compte / mois</strong> reste mensuel. Ces réglages sont propres à ce navigateur.
                          </p>
                        </div>
                        <button type="button" onClick={() => setServiceCostsOpen(false)}>
                          <X size={14} aria-hidden="true" />
                          <span>Fermer</span>
                        </button>
                      </div>

                      {costNotice && (
                        <p className="jc-service-cost-notice" role="status">
                          {costNotice}
                        </p>
                      )}

                      <form className="jc-service-cost-add-bar" onSubmit={handleAddCustomStatsCost}>
                        <input
                          type="text"
                          aria-label="Nom d’une autre offre"
                          placeholder="Autre offre (ex. Snapchat L)"
                          value={customCostName}
                          onChange={(e) => setCustomCostName(e.target.value)}
                        />
                        <select
                          className="jc-service-cost-mode"
                          aria-label="Mode de calcul pour la nouvelle offre"
                          value={customCostMode}
                          onChange={(e) =>
                            setCustomCostMode(e.target.value as ServiceCostBillingMode)
                          }
                        >
                          <option value="per_subscriber">Par abonné</option>
                          <option value="per_account">Par compte / mois</option>
                        </select>
                        <div className="jc-service-cost-input-wrap">
                          <input
                            type="number"
                            min={0}
                            step={100}
                            aria-label="Coût d’achat de la nouvelle offre"
                            placeholder="Ex. 1500"
                            value={customCostAmount}
                            onChange={(e) => setCustomCostAmount(e.target.value)}
                          />
                          <span className="jc-service-cost-unit">
                            {customCostMode === 'per_subscriber' ? 'F/abonné' : 'F/mois'}
                          </span>
                        </div>
                        <button type="submit" className="jc-v2-primary">
                          <Plus size={14} aria-hidden="true" />
                          <span>Ajouter</span>
                        </button>
                      </form>

                      <div className="jc-service-costs-list">
                        {(() => {
                          const byKey = new Map<
                            string,
                            {
                              key: string;
                              serviceFamily: string;
                              activeCount: number;
                              totalAccounts: number;
                            }
                          >();
                          for (const r of serviceTable.rows) {
                            const key = normalizeServiceCostKey(r.service);
                            if (!key) continue;
                            byKey.set(key, {
                              key,
                              serviceFamily: r.service,
                              activeCount: r.activeCount,
                              totalAccounts: r.totalAccounts,
                            });
                          }
                          for (const p of cataloguePrices) {
                            const fam = extractServiceCostFamily(p.productName);
                            const key = normalizeServiceCostKey(fam);
                            if (key && !byKey.has(key)) {
                              byKey.set(key, {
                                key,
                                serviceFamily: fam,
                                activeCount: 0,
                                totalAccounts: 0,
                              });
                            }
                          }
                          for (const saved of Object.values(serviceDefaultCosts)) {
                            const key = normalizeServiceCostKey(saved.serviceFamily);
                            if (key && !byKey.has(key)) {
                              byKey.set(key, {
                                key,
                                serviceFamily: saved.serviceFamily,
                                activeCount: 0,
                                totalAccounts: 0,
                              });
                            }
                          }
                          const items = Array.from(byKey.values()).sort(
                            (a, b) =>
                              (b.key === focusedCostServiceKey ? 1 : 0) -
                                (a.key === focusedCostServiceKey ? 1 : 0) ||
                              b.activeCount - a.activeCount ||
                              a.serviceFamily.localeCompare(b.serviceFamily, 'fr')
                          );
                          return items.map((item) => {
                            const savedEntry = resolveServiceSupplierCostEntry(
                              serviceDefaultCosts,
                              item.serviceFamily
                            );
                            const draft = getStatsCostDraftValue(item.key, item.serviceFamily);
                            const mode = getStatsCostDraftMode(
                              item.key,
                              item.serviceFamily,
                              item.totalAccounts
                            );
                            const isHighlighted = focusedCostServiceKey === item.key;
                            return (
                              <div
                                key={item.key}
                                className={`jc-service-cost-row${isHighlighted ? ' is-highlighted' : ''}`}
                              >
                                <div className="jc-service-cost-info">
                                  <strong>{item.serviceFamily}</strong>
                                  <small>
                                    {item.totalAccounts > 0
                                      ? `${item.totalAccounts} compte${item.totalAccounts > 1 ? 's' : ''} mail`
                                      : 'Sans adresse mail'}
                                    {item.activeCount > 0
                                      ? ` · ${item.activeCount} actif${item.activeCount > 1 ? 's' : ''}`
                                      : ''}
                                    {savedEntry !== null
                                      ? ` · Fixé : ${formatFcfa(savedEntry.monthlyCostXof)} ${
                                          savedEntry.billingMode === 'per_subscriber'
                                            ? '/ abonné'
                                            : '/ mois'
                                        }`
                                      : ''}
                                  </small>
                                </div>
                                <div className="jc-service-cost-controls">
                                  <select
                                    className="jc-service-cost-mode"
                                    aria-label={`Mode de calcul pour ${item.serviceFamily}`}
                                    value={mode}
                                    onChange={(e) => {
                                      const nextMode = e.target.value as ServiceCostBillingMode;
                                      setServiceModeDrafts((prev) => ({
                                        ...prev,
                                        [item.key]: nextMode,
                                      }));
                                      if (savedEntry !== null && draft.trim()) {
                                        handleSaveStatsServiceCost(
                                          item.serviceFamily,
                                          item.key,
                                          item.totalAccounts,
                                          nextMode
                                        );
                                      }
                                    }}
                                  >
                                    <option value="per_account">Par compte / mois</option>
                                    <option value="per_subscriber">Par abonné</option>
                                  </select>
                                  <div className="jc-service-cost-input-wrap">
                                    <input
                                      type="number"
                                      min={0}
                                      step={100}
                                      aria-label={`Coût d’achat pour ${item.serviceFamily}`}
                                      placeholder={mode === 'per_subscriber' ? 'Ex. 1500' : 'Ex. 12000'}
                                      value={draft}
                                      onChange={(e) =>
                                        setServiceCostDrafts((prev) => ({
                                          ...prev,
                                          [item.key]: e.target.value,
                                        }))
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleSaveStatsServiceCost(
                                            item.serviceFamily,
                                            item.key,
                                            item.totalAccounts
                                          );
                                        }
                                      }}
                                    />
                                    <span className="jc-service-cost-unit">
                                      {mode === 'per_subscriber' ? 'F/abonné' : 'F/mois'}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    className="jc-v2-primary"
                                    onClick={() =>
                                      handleSaveStatsServiceCost(
                                        item.serviceFamily,
                                        item.key,
                                        item.totalAccounts
                                      )
                                    }
                                  >
                                    Fixer
                                  </button>
                                  {savedEntry !== null && (
                                    <button
                                      type="button"
                                      className="jc-v2-danger"
                                      aria-label={`Effacer le coût de ${item.serviceFamily}`}
                                      onClick={() =>
                                        handleClearStatsServiceCost(item.serviceFamily, item.key)
                                      }
                                    >
                                      <Trash2 size={13} aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </section>
                  )}

              {serviceTable.rows.length === 0 ? (
                <p className="jc-stats-muted-note">
                  Aucun service enregistré pour le moment.
                </p>
              ) : (
                <div className="jc-stats-table-wrap">
                  <table className="jc-stats-table">
                    <thead>
                      <tr>
                        <th>Service</th>
                        <th className="is-num">Actifs</th>
                        <th className="is-num">Places</th>
                        <th className="is-num">Ventes ({year})</th>
                        <th className="is-num">Revenu / mois</th>
                        <th className="is-num">Coût / mois</th>
                        <th className="is-num">Bénéfice / mois</th>
                        <th>Alerte</th>
                      </tr>
                    </thead>
                    <tbody>
                      {serviceTable.rows.map((row) => {
                        const isSelected =
                          isServiceFiltered &&
                          selectedService.toLowerCase() === row.service.toLowerCase();
                        return (
                          <tr
                            key={row.service}
                            className={[
                              isSelected ? 'is-selected' : '',
                              row.alertKind === 'deficit' ? 'jc-row-deficit' : '',
                            ]
                              .filter(Boolean)
                              .join(' ') || undefined}
                            onClick={() =>
                              setSelectedService(isSelected ? 'all' : row.service)
                            }
                          >
                            <td>
                              <button
                                type="button"
                                className="jc-table-month-btn jc-service-row-btn"
                                aria-pressed={isSelected}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedService(isSelected ? 'all' : row.service);
                                }}
                              >
                                {row.service}
                              </button>
                            </td>
                            <td className="is-num">
                              <strong>{formatInt(row.activeCount)}</strong>
                            </td>
                            <td className="is-num">
                              {row.totalCapacity > 0 ? (
                                <div className="jc-cell-stack">
                                  <span>
                                    {formatInt(row.activeCount)} / {formatInt(row.totalCapacity)}
                                  </span>
                                  {row.freeSeats > 0 && (
                                    <small className="jc-cell-sub">
                                      {formatInt(row.freeSeats)} libre
                                      {row.freeSeats > 1 ? 's' : ''}
                                    </small>
                                  )}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="is-num">
                              {row.yearSalesXof > 0 ? formatFcfa(row.yearSalesXof) : '—'}
                            </td>
                            <td className="is-num">
                              {row.monthlyRevenueXof > 0 || row.annualActiveCount > 0
                                ? formatFcfa(row.monthlyRevenueXof)
                                : '—'}
                            </td>
                            <td className="is-num">
                              {row.costedAccounts > 0 ? (
                                <div className="jc-cell-stack">
                                  <span className="jc-cost-cell-inline">
                                    <span>{formatFcfa(row.monthlyCostXof)}</span>
                                    <button
                                      type="button"
                                      className="jc-inline-cost-icon-btn"
                                      aria-label={`Modifier le coût d’achat de ${row.service}`}
                                      title={`Modifier le coût d’achat de ${row.service}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openServiceCostEditor(row.service);
                                      }}
                                    >
                                      <Pencil size={11} aria-hidden="true" />
                                    </button>
                                  </span>
                                  {row.costSource === 'per_subscriber' &&
                                  row.unitSupplierCostXof !== null &&
                                  row.unitSupplierCostXof !== undefined ? (
                                    <small className="jc-cell-sub">
                                      {row.annualActiveCount === row.activeCount
                                        ? 'Achat unique'
                                        : `${formatCompactFcfa(row.unitSupplierCostXof)} F × ${formatInt(row.activeCount - row.annualActiveCount)}`}
                                    </small>
                                  ) : (row.costSource === 'service_default' ||
                                      row.costSource === 'mixed') ? (
                                    <small className="jc-cell-sub">tarif service</small>
                                  ) : null}
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  className="jc-inline-cost-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openServiceCostEditor(row.service);
                                  }}
                                >
                                  Fixer coût
                                </button>
                              )}
                            </td>
                            <td className="is-num">
                              <div className="jc-cell-stack">
                                <strong className={marginToneClass(row.monthlyProfitXof)}>
                                  {row.monthlyProfitXof !== null
                                    ? formatSignedFcfa(row.monthlyProfitXof)
                                    : '—'}
                                </strong>
                                {row.marginPercent !== null && (
                                  <small className="jc-cell-sub">
                                    {formatInt(row.marginPercent)} %
                                  </small>
                                )}
                              </div>
                            </td>
                            <td>
                              <StatusBadge tone={SERVICE_ALERT_TONES[row.alertKind]}>
                                {row.alertLabel}
                              </StatusBadge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th>Total</th>
                        <th className="is-num">{formatInt(serviceTable.totals.activeCount)}</th>
                        <th className="is-num">
                          {serviceTable.totals.totalCapacity > 0
                            ? `${formatInt(serviceTable.totals.activeCount)} / ${formatInt(
                                serviceTable.totals.totalCapacity
                              )}`
                            : '—'}
                        </th>
                        <th className="is-num">
                          {formatFcfa(serviceTable.totals.yearSalesXof)}
                        </th>
                        <th className="is-num">
                          {formatFcfa(serviceTable.totals.monthlyRevenueXof)}
                        </th>
                        <th className="is-num">
                          {serviceTable.totals.costedAccounts > 0
                            ? formatFcfa(serviceTable.totals.monthlyCostXof)
                            : '—'}
                        </th>
                        <th className="is-num">
                          <span className={marginToneClass(serviceTable.totals.monthlyProfitXof)}>
                            {serviceTable.totals.monthlyProfitXof !== null
                              ? formatSignedFcfa(serviceTable.totals.monthlyProfitXof)
                              : '—'}
                          </span>
                        </th>
                        <th>
                          {serviceTable.totals.marginPercent !== null
                            ? `${formatInt(serviceTable.totals.marginPercent)} %`
                            : '—'}
                        </th>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
                </div>

                {/* Gestion 1-clic des mails comptabilisés (coûts fournisseurs & revenus) */}
                {accountingMailItems.length > 0 && (
                  <div
                    ref={mailExclusionRef}
                    className="jc-section-block jc-section-divided jc-mail-accounting-panel"
                  >
                    <div className="jc-section-head">
                      <div>
                        <h3>Mails comptabilisés (coûts &amp; revenus)</h3>
                        <p className="jc-section-sub">
                          Décochez un mail en 1 clic pour ne pas compter son coût fournisseur ni
                          ses revenus dans les statistiques et la rentabilité.
                        </p>
                      </div>
                      {excludedLiveMailCount > 0 && (
                        <button
                          type="button"
                          className="jc-stats-service-reset"
                          onClick={handleClearExcludedMails}
                        >
                          Tout réinclure ({excludedLiveMailCount})
                        </button>
                      )}
                    </div>

                    <ul className="jc-mail-accounting-list">
                      {accountingMailItems.map((item) => {
                        const isExcluded = excludedMailKeys.has(item.key);
                        return (
                          <li
                            key={item.key}
                            className={`jc-mail-accounting-row${isExcluded ? ' is-excluded' : ''}`}
                          >
                            <div className="jc-mail-accounting-info">
                              <strong>{item.email}</strong>
                              <span>
                                {item.serviceFamily}
                                {item.monthlyCostXof !== null
                                  ? ` · Coût ${formatFcfa(item.monthlyCostXof)}/mois`
                                  : ''}
                                {item.activeCount > 0
                                  ? ` · ${item.activeCount} actif${item.activeCount > 1 ? 's' : ''}`
                                  : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              className={`jc-mail-accounting-toggle${isExcluded ? ' is-excluded' : ''}`}
                              aria-pressed={isExcluded}
                              onClick={() =>
                                handleToggleExcludedMail(item.email, item.serviceFamily)
                              }
                            >
                              <Calculator size={14} aria-hidden="true" />
                              <span>{isExcluded ? 'Exclu · Réinclure' : 'Comptabilisé'}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </>
            )}

            {/* Onglet Clients & période */}
            {statsTab === 'clients' && (
              <>
                <div className="jc-top-clients-panel">
                  <h3>
                    Meilleurs clients{isServiceFiltered ? ` · ${selectedService}` : ''}
                  </h3>
                  {topCustomers.length === 0 ? (
                    <p className="jc-stats-muted-note">
                      Aucun client enregistré sur ce périmètre.
                    </p>
                  ) : (
                    <div className="jc-stats-table-wrap">
                      <table className="jc-stats-table">
                        <thead>
                          <tr>
                            <th>Client</th>
                            <th>Services</th>
                            <th className="is-num">Actifs</th>
                            <th className="is-num">Valeur cumulée</th>
                          </tr>
                        </thead>
                        <tbody>
                          {topCustomers.map((cust) => (
                            <tr key={cust.customerKey} className="jc-row-static">
                              <td>
                                <div className="jc-top-client-name">
                                  <strong>{cust.name}</strong>
                                  {cust.phone && (
                                    <span className="jc-top-client-sub">{cust.phone}</span>
                                  )}
                                </div>
                              </td>
                              <td>
                                <span className="jc-top-client-services">
                                  {cust.services.slice(0, 2).join(', ')}
                                  {cust.services.length > 2
                                    ? ` +${cust.services.length - 2}`
                                    : ''}
                                </span>
                              </td>
                              <td className="is-num">
                                {formatInt(cust.activeCount)} / {formatInt(cust.totalCount)}
                              </td>
                              <td className="is-num">
                                <strong>
                                  {cust.totalValueXof > 0 ? formatFcfa(cust.totalValueXof) : '—'}
                                </strong>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Clients de la période (1 mois, plusieurs mois ou année) + Export Excel */}
                <div
                  id="jc-period-clients"
                  ref={periodClientsRef}
                  className="jc-section-block jc-section-divided jc-period-clients-block"
                >
              <div className="jc-section-head">
                <div>
                  <h3>
                    Clients de la période{isServiceFiltered ? ` · ${selectedService}` : ''}
                  </h3>
                  <p className="jc-section-sub">
                    {periodLabel} · {formatInt(periodUniqueClientsCount)} client
                    {periodUniqueClientsCount > 1 ? 's' : ''} ·{' '}
                    {formatInt(filteredPeriodClients.length)} abonnement
                    {filteredPeriodClients.length > 1 ? 's' : ''}
                    {` · Ventes de la période ${formatFcfa(periodSalesXof)}`}
                  </p>
                </div>

                <div className="jc-period-clients-actions">
                  <button
                    type="button"
                    disabled={filteredPeriodClients.length === 0}
                    onClick={exportPeriodClientsExcel}
                    title="Exporter la liste des clients de cette période au format Excel (.xlsx)"
                  >
                    <Download size={14} aria-hidden="true" />
                    <span>Exporter clients Excel</span>
                  </button>
                  <button
                    type="button"
                    className="jc-period-toggle-btn"
                    aria-expanded={periodClientsOpen}
                    onClick={() => setPeriodClientsOpen((open) => !open)}
                  >
                    <Users size={14} aria-hidden="true" />
                    <span>
                      {periodClientsOpen
                        ? 'Masquer la liste'
                        : `Afficher la liste (${formatInt(filteredPeriodClients.length)})`}
                    </span>
                    {periodClientsOpen ? (
                      <ChevronUp size={14} aria-hidden="true" />
                    ) : (
                      <ChevronDown size={14} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="jc-period-controls">
                <div
                  className="jc-stats-metric-seg"
                  role="group"
                  aria-label="Plage de mois des clients"
                >
                  <button
                    type="button"
                    aria-pressed={periodPreset === 'single'}
                    onClick={() => setPeriodPreset('single')}
                  >
                    Ce mois ({monthName(selectedId, true)})
                  </button>
                  <button
                    type="button"
                    aria-pressed={periodPreset === 'range'}
                    onClick={() => {
                      setPeriodPreset('range');
                      setRangeEndMonth(month);
                      setRangeStartMonth(Math.max(1, month - 2));
                    }}
                  >
                    Plusieurs mois
                  </button>
                  <button
                    type="button"
                    aria-pressed={periodPreset === 'year'}
                    onClick={() => setPeriodPreset('year')}
                  >
                    Année {year}
                  </button>
                </div>

                {periodPreset === 'range' && (
                  <div className="jc-period-range-selects">
                    <label>
                      <span>De</span>
                      <select
                        aria-label="Mois de début"
                        value={String(clampedRangeStart).padStart(2, '0')}
                        onChange={(e) => setRangeStartMonth(Number(e.target.value))}
                      >
                        {Array.from({ length: maxMonthForYear }, (_, i) => i + 1).map((m) => {
                          const val = String(m).padStart(2, '0');
                          return (
                            <option key={m} value={val}>
                              {monthName(`${year}-${val}`)}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                    <label>
                      <span>À</span>
                      <select
                        aria-label="Mois de fin"
                        value={String(clampedRangeEnd).padStart(2, '0')}
                        onChange={(e) => setRangeEndMonth(Number(e.target.value))}
                      >
                        {Array.from({ length: maxMonthForYear }, (_, i) => i + 1).map((m) => {
                          const val = String(m).padStart(2, '0');
                          return (
                            <option key={m} value={val}>
                              {monthName(`${year}-${val}`)}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                  </div>
                )}

                <label className="jc-period-mode-select">
                  <span className="sr-only">Critère d’inclusion</span>
                  <select
                    aria-label="Critère d’inclusion des clients"
                    value={periodMatchMode}
                    onChange={(e) => setPeriodMatchMode(e.target.value as PeriodClientMatchMode)}
                  >
                    <option value="started">Démarrés sur la période</option>
                    <option value="covered">Actifs sur la période</option>
                  </select>
                </label>
              </div>

              {periodClientsOpen && (
                <div className="jc-period-clients-body">
                  <div className="jc-period-search-wrap">
                    <Search size={14} aria-hidden="true" />
                    <input
                      type="search"
                      value={periodSearch}
                      onChange={(e) => setPeriodSearch(e.target.value)}
                      placeholder="Rechercher un client, téléphone, service ou formule…"
                      aria-label="Rechercher dans la liste des clients de la période"
                    />
                  </div>

                  {filteredPeriodClients.length === 0 ? (
                    <p className="jc-stats-muted-note">
                      Aucun client trouvé sur {periodLabel} avec ces critères.
                    </p>
                  ) : (
                    <div className="jc-stats-table-wrap">
                      <table className="jc-stats-table">
                        <thead>
                          <tr>
                            <th>Client</th>
                            <th>Service &amp; formule</th>
                            <th>Période</th>
                            <th>Statut</th>
                            <th className="is-num">Vente sur la période</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredPeriodClients.map((row) => (
                            <tr key={row.subscriptionId} className="jc-row-static">
                              <td>
                                <div className="jc-top-client-name">
                                  <strong>{row.name}</strong>
                                  {row.phone && (
                                    <span className="jc-top-client-sub">{row.phone}</span>
                                  )}
                                </div>
                              </td>
                              <td>
                                <div className="jc-top-client-name">
                                  <strong>{row.service}</strong>
                                  {row.formula !== row.service && (
                                    <span className="jc-top-client-services">{row.formula}</span>
                                  )}
                                </div>
                              </td>
                              <td className="jc-period-date-cell">
                                {formatShortDate(row.startsOn)} → {formatShortDate(row.endsOn)}
                              </td>
                              <td>
                                <StatusBadge
                                  tone={PERIOD_CLIENT_STATUS_TONES[row.status] ?? 'neutral'}
                                >
                                  {PERIOD_CLIENT_STATUS_LABELS[row.status] ?? row.status}
                                </StatusBadge>
                              </td>
                              <td className="is-num">
                                <strong>
                                  {row.saleXof !== null ? formatFcfa(row.saleXof) : '—'}
                                </strong>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
                </div>
              </>
            )}
          </div>
        )}
      </section>

      {statsTab === 'summary' && <StoreConversions client={client} revision={revision} />}

      {mobileOptionsOpen && (
        <div
          className="manager-mobile-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Options des statistiques"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileOptionsOpen(false);
          }}
        >
          <div className="manager-mobile-sheet jc-mobile-action-sheet">
            <div className="manager-mobile-sheet-head">
              <div>
                <strong>
                  Options · {monthName(selectedId)} {year}
                </strong>
                <small>Bilan rapide, export Excel et mails comptabilisés</small>
              </div>
              <button
                type="button"
                aria-label="Fermer"
                onClick={() => setMobileOptionsOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="jc-mobile-action-sheet-list">
              <button
                type="button"
                disabled={!analysis}
                onClick={() => void copyMonthlySummary()}
              >
                <Copy size={16} aria-hidden="true" />
                <span>Copier le bilan du mois</span>
              </button>
              <button
                type="button"
                disabled={!months.length}
                onClick={() => {
                  setMobileOptionsOpen(false);
                  exportExcel();
                }}
              >
                <Download size={16} aria-hidden="true" />
                <span>Exporter en Excel (.xlsx)</span>
              </button>
              <button type="button" onClick={() => openServiceCostEditor()}>
                <Coins size={16} aria-hidden="true" />
                <span>
                  Coûts d’achat par service
                  {Object.keys(serviceDefaultCosts).length > 0
                    ? ` (${Object.keys(serviceDefaultCosts).length})`
                    : ''}
                </span>
              </button>
              {accountingMailItems.length > 0 && (
                <button type="button" onClick={jumpToMailExclusions}>
                  <Calculator size={16} aria-hidden="true" />
                  <span>
                    Mails comptabilisés
                    {excludedLiveMailCount > 0
                      ? ` (${excludedLiveMailCount} exclu${excludedLiveMailCount > 1 ? 's' : ''})`
                      : ''}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileOptionsOpen(false);
                  refresh((n) => n + 1);
                }}
              >
                <RefreshCw size={16} aria-hidden="true" />
                <span>Actualiser les données</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
