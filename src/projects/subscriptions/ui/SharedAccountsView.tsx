import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Copy,
  Download,
  Eye,
  EyeOff,
  Mail,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { downloadExcelWorkbook } from '../../manager/domain/excelWorkbook';
import { buildSharedAccountsExcelSheets } from '../../manager/domain/managerExcelExports';
import { SupplierExpiryEditor } from './SupplierExpiry';
import { EmailAccountMigrationModal } from './EmailAccountMigrationModal';
import { AccountProfitabilityPanel } from './AccountProfitabilityPanel';
import { hasLaterPeriod } from '../domain/subscriptionLifecycle';
import { reminderLabel } from '../domain/localManager';
import { readTrackingRows } from '../domain/subscriptionTracking';
import {
  computeAccountProfitability,
  PROFITABILITY_STATUS_LABELS,
  PROFITABILITY_STATUS_TONES,
  type AccountCataloguePrice,
} from '../domain/accountProfitability';
import {
  buildSharedAccountsSummary,
  defaultCapacityForService,
  exceedsSupplierValidity,
  seatEnd,
  type AccountHealthState,
  type SharedAccountGroup,
  type SharedAccountSeatRow,
} from '../domain/sharedAccounts';
import {
  emailRegistryError,
  MAIL_STATUS_LABELS,
  MAIL_STATUS_TONES,
  mergeRegistryWithSharedGroups,
  validateManagedEmailInput,
  type MailAccountStatus,
  type ManagedEmailAccount,
  type UnifiedEmailAccount,
} from '../domain/emailRegistry';
import {
  EMAIL_ACCOUNT_SORT_OPTIONS,
  sortEmailAccounts,
  type EmailAccountSortKey,
} from '../../manager/domain/managerSorting';
import {
  readMailListPrefs,
  writeMailListPrefs,
} from '../../manager/domain/managerPreferences';
import {
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
  type ConfirmRequest,
  type StatusTone,
} from '../../../shared/ui/ManagerPrimitives';
import {
  extractServiceCostFamily,
  isAnnualOfferHint,
  normalizeServiceCostKey,
  readServiceSupplierCosts,
  removeServiceSupplierCost,
  resolveServiceSupplierCost,
  resolveServiceSupplierCostEntry,
  resolveSubscriptionOfferName,
  SERVICE_SUPPLIER_COSTS_EVENT,
  SERVICE_SUPPLIER_COSTS_STORAGE_KEY,
  upsertServiceSupplierCost,
  writeServiceSupplierCosts,
  type ServiceCostBillingMode,
  type ServiceSupplierCostMap,
} from '../domain/serviceSupplierCosts';
import {
  clearExcludedMailKeys,
  EXCLUDED_MAIL_ACCOUNTING_EVENT,
  EXCLUDED_MAIL_ACCOUNTING_STORAGE_KEY,
  isMailAccountExcluded,
  mailAccountingKey,
  readExcludedMailKeys,
  toggleExcludedMailKey,
} from '../domain/excludedMailAccounting';

type AccountsFilter =
  | 'all'
  | 'alerts'
  | 'underfilled'
  | 'reserve'
  | 'watch'
  | 'available'
  | 'retired'
  | 'unassigned';

type MailSectionTab = 'fleet' | 'profitability';

const SERVICE_PRESETS = [
  'Netflix 4K Ultra HD',
  'ChatGPT Plus',
  'Canva Pro',
  'Spotify Premium',
  'Prime Video',
  'CapCut Pro',
  'Microsoft 365',
  'Google One 2 To',
] as const;

const HIDE_CLIENTS_STORAGE_KEY = 'jc_mail_hide_clients_v1';

function readHideClientsPreference(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return true;
    const stored = window.localStorage.getItem(HIDE_CLIENTS_STORAGE_KEY);
    return stored !== '0';
  } catch {
    return true;
  }
}

function writeHideClientsPreference(hidden: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HIDE_CLIENTS_STORAGE_KEY, hidden ? '1' : '0');
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

function normalizeSearchText(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const HEALTH_LABEL: Record<AccountHealthState, string> = {
  available: 'Disponible',
  full: 'Complet',
  overloaded: 'Surcharge',
  expired: 'Expiré',
};

const HEALTH_TONE: Record<AccountHealthState, StatusTone> = {
  available: 'ok',
  full: 'warn',
  overloaded: 'danger',
  expired: 'danger',
};

const STATUS_LABELS: Record<string, string> = {
  active: 'Actif',
  due_soon: 'Sous 7 j',
  pending_activation: 'À activer',
  planned: 'Planifié',
};

const STATUS_TONE: Record<string, StatusTone> = {
  active: 'ok',
  due_soon: 'warn',
  pending_activation: 'info',
  planned: 'neutral',
};

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(iso + 'T00:00:00Z'));
  } catch {
    return iso;
  }
}

function formatXof(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  const sign = amount < 0 ? '−' : '';
  return (
    sign +
    Math.abs(Math.round(amount))
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ' ') +
    ' FCFA'
  );
}

function formatSignedXof(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return amount > 0 ? '+' + formatXof(amount) : formatXof(amount);
}

interface MailFormState {
  id: string | null;
  email: string;
  service_family: string;
  capacity: string;
  supplier_expires_on: string;
  monthly_cost_xof: string;
  status: MailAccountStatus;
  notes: string;
}

const EMPTY_FORM: MailFormState = {
  id: null,
  email: '',
  service_family: 'Netflix 4K Ultra HD',
  capacity: '5',
  supplier_expires_on: '',
  monthly_cost_xof: '',
  status: 'reserve',
  notes: '',
};

export function SharedAccountsView({
  client,
  revision,
  openCreateSeq = 0,
  reminderKey = null,
  onClearReminder,
  onBackToReminders,
  onOpenSubscription,
  onDataChanged,
}: {
  client: SupabaseClient;
  revision: number;
  openCreateSeq?: number;
  reminderKey?: string | null;
  onClearReminder?: () => void;
  onBackToReminders?: () => void;
  onOpenSubscription: (subscriptionId: string) => void;
  onDataChanged?: () => void;
}) {
  void reminderKey;
  void onClearReminder;
  void onBackToReminders;
  const [rows, setRows] = useState<SharedAccountSeatRow[]>([]);
  const [registry, setRegistry] = useState<ManagedEmailAccount[]>([]);
  const [cataloguePrices, setCataloguePrices] = useState<AccountCataloguePrice[]>([]);
  const [today, setToday] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [sectionTab, setSectionTab] = useState<MailSectionTab>('fleet');
  const savedMailPrefs = useRef(readMailListPrefs()).current;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AccountsFilter>(() => savedMailPrefs.filter);
  const [sortKey, setSortKey] = useState<EmailAccountSortKey>(() => savedMailPrefs.sortKey);
  useEffect(() => {
    writeMailListPrefs({ sortKey, filter });
  }, [sortKey, filter]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [supplierNotice, setSupplierNotice] = useState('');
  const [copiedEmail, setCopiedEmail] = useState('');
  const [hideAllClients, setHideAllClients] = useState<boolean>(() => readHideClientsPreference());
  const [clientVisibilityOverrides, setClientVisibilityOverrides] = useState<Record<string, boolean>>({});

  // Registry create/edit form state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorFocusSeq, setEditorFocusSeq] = useState(0);
  const [form, setForm] = useState<MailFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const editorRef = useRef<HTMLDivElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  // Per-service default monthly supplier costs
  const [serviceCosts, setServiceCosts] = useState<ServiceSupplierCostMap>(() =>
    readServiceSupplierCosts()
  );
  // 1-click accounting exclusion (revenues + supplier costs) per mail account
  const [excludedMailKeys, setExcludedMailKeys] = useState<Set<string>>(() =>
    readExcludedMailKeys()
  );
  const [serviceCostsOpen, setServiceCostsOpen] = useState(false);
  const [serviceCostsFocusSeq, setServiceCostsFocusSeq] = useState(0);
  const [serviceCostDrafts, setServiceCostDrafts] = useState<Record<string, string>>({});
  const [serviceModeDrafts, setServiceModeDrafts] = useState<
    Record<string, ServiceCostBillingMode>
  >({});
  const [customServiceName, setCustomServiceName] = useState('');
  const [customServiceCost, setCustomServiceCost] = useState('');
  const [customServiceMode, setCustomServiceMode] =
    useState<ServiceCostBillingMode>('per_subscriber');
  const [applyingServiceKey, setApplyingServiceKey] = useState<string | null>(null);
  const serviceCostsRef = useRef<HTMLElement | null>(null);

  // Migration drawer & delete confirmation state
  const [migrationSource, setMigrationSource] = useState<UnifiedEmailAccount | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ConfirmRequest | null>(null);
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);

  useEffect(() => {
    const syncStorage = (e?: StorageEvent) => {
      if (!e || !e.key || e.key === EXCLUDED_MAIL_ACCOUNTING_STORAGE_KEY) {
        setExcludedMailKeys(readExcludedMailKeys());
      }
      if (!e || !e.key || e.key === SERVICE_SUPPLIER_COSTS_STORAGE_KEY) {
        setServiceCosts(readServiceSupplierCosts());
      }
    };
    const onCustomExcluded = () => setExcludedMailKeys(readExcludedMailKeys());
    const onCustomCosts = () => setServiceCosts(readServiceSupplierCosts());
    window.addEventListener('storage', syncStorage);
    window.addEventListener(EXCLUDED_MAIL_ACCOUNTING_EVENT, onCustomExcluded);
    window.addEventListener(SERVICE_SUPPLIER_COSTS_EVENT, onCustomCosts);
    return () => {
      window.removeEventListener('storage', syncStorage);
      window.removeEventListener(EXCLUDED_MAIL_ACCOUNTING_EVENT, onCustomExcluded);
      window.removeEventListener(SERVICE_SUPPLIER_COSTS_EVENT, onCustomCosts);
    };
  }, []);

  const handleToggleExcludedMail = (email: string, serviceFamily: string) => {
    const key = mailAccountingKey(email, serviceFamily);
    if (!key) return;
    setExcludedMailKeys(toggleExcludedMailKey(key));
  };

  const handleClearExcludedMails = () => {
    setExcludedMailKeys(clearExcludedMailKeys());
  };

  useEffect(() => {
    if (!mobileOptionsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOptionsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOptionsOpen]);

  const lastCreateSeq = useRef(0);

  useEffect(() => {
    if (!openCreateSeq || openCreateSeq === lastCreateSeq.current) return;
    lastCreateSeq.current = openCreateSeq;
    const defaultCost = resolveServiceSupplierCost(
      readServiceSupplierCosts(),
      EMPTY_FORM.service_family
    );
    setForm({
      ...EMPTY_FORM,
      monthly_cost_xof: defaultCost !== null ? String(defaultCost) : '',
    });
    setFormError('');
    setServiceCostsOpen(false);
    setEditorOpen(true);
    setEditorFocusSeq((n) => n + 1);
  }, [openCreateSeq]);

  useEffect(() => {
    if (!editorOpen) return;
    const isMobile =
      typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches;
    const raf = window.requestAnimationFrame(() => {
      if (!isMobile) {
        editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      emailInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [editorOpen, editorFocusSeq]);

  useEffect(() => {
    if (!serviceCostsOpen || serviceCostsFocusSeq === 0) return;
    const raf = window.requestAnimationFrame(() => {
      serviceCostsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [serviceCostsOpen, serviceCostsFocusSeq]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setRows([]);
    setFailed(false);
    setSaveError('');
    const loadCataloguePrices = async (): Promise<AccountCataloguePrice[]> => {
      try {
        const [prodRes, priceRes] = await Promise.all([
          Promise.resolve(client.from('jc_products').select('id,name,base_duration,base_price')),
          Promise.resolve(client.from('jc_prices').select('product_id,duration,months,unit_price')),
        ]);
        if (prodRes.error) return [];
        const products = (prodRes.data ?? []) as Array<{
          id: string;
          name: string;
          base_duration?: string | null;
          base_price?: number | null;
        }>;
        const nameById = new Map<string, string>(products.map((p) => [p.id, p.name]));
        const prices: AccountCataloguePrice[] = priceRes.error
          ? []
          : (priceRes.data ?? [])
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
        const coveredIds = new Set(prices.map((p) => p.productId));
        for (const prod of products) {
          if (coveredIds.has(prod.id) || !prod.name?.trim()) continue;
          const dur = (prod.base_duration || '1 mois').trim();
          const months = /\b(an|ans|année|annees|annuel|12\s*mois)\b/i.test(dur) ? 12 : 1;
          prices.push({
            productId: prod.id,
            productName: prod.name.trim(),
            duration: dur,
            months,
            unitPrice: Number(prod.base_price) || 0,
          });
        }
        return prices;
      } catch {
        return [];
      }
    };

    void Promise.all([
      readTrackingRows<SharedAccountSeatRow>(client, 'accounts', controller.signal),
      Promise.resolve(client.rpc('jc_list_email_accounts_v2'))
        .then((res) => (res.error || !Array.isArray(res.data) ? [] : (res.data as ManagedEmailAccount[])))
        .catch(() => [] as ManagedEmailAccount[]),
      loadCataloguePrices(),
    ])
      .then(([tracking, regList, pricesList]) => {
        if (!controller.signal.aborted) {
          setToday(tracking.today);
          setRows(tracking.rows);
          setRegistry(regList);
          setCataloguePrices(pricesList);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, revision, localRefresh]);

  const summary = useMemo(() => buildSharedAccountsSummary(rows, {}, today), [rows, today]);
  const inventory = useMemo(
    () => mergeRegistryWithSharedGroups(summary, registry, today),
    [summary, registry, today]
  );
  const profitability = useMemo(
    () =>
      computeAccountProfitability(
        inventory.accounts,
        cataloguePrices,
        serviceCosts,
        excludedMailKeys,
        summary.unassigned
      ),
    [inventory.accounts, cataloguePrices, serviceCosts, excludedMailKeys, summary.unassigned]
  );
  const excludedLiveCount = profitability.excludedAccountCount ?? 0;
  const accountsByKey = useMemo(
    () => new Map(inventory.accounts.map((a) => [a.key, a])),
    [inventory.accounts]
  );

  const productNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of cataloguePrices) {
      if (item.productId && item.productName && !map.has(item.productId)) {
        map.set(item.productId, item.productName);
      }
    }
    return map;
  }, [cataloguePrices]);

  const serviceCostCatalog = useMemo(() => {
    const byKey = new Map<
      string,
      {
        key: string;
        serviceFamily: string;
        liveAccounts: UnifiedEmailAccount[];
        activeSubscribers: number;
      }
    >();
    const ensure = (raw: string) => {
      const family = extractServiceCostFamily(raw);
      const key = normalizeServiceCostKey(family);
      if (!key) return null;
      let entry = byKey.get(key);
      if (!entry) {
        entry = { key, serviceFamily: family, liveAccounts: [], activeSubscribers: 0 };
        byKey.set(key, entry);
      }
      return entry;
    };

    for (const preset of SERVICE_PRESETS) ensure(preset);
    for (const price of cataloguePrices) ensure(price.productName);
    for (const saved of Object.values(serviceCosts)) ensure(saved.serviceFamily);
    for (const row of rows) {
      if (row.status === 'cancelled' || row.status === 'draft') continue;
      const label = resolveSubscriptionOfferName(row, productNameById);
      const entry = ensure(label);
      if (
        entry &&
        (row.status === 'active' || row.status === 'due_soon')
      ) {
        entry.activeSubscribers += 1;
      }
    }
    for (const acc of inventory.accounts) {
      if (acc.status === 'retired') continue;
      const entry = ensure(acc.serviceFamily);
      if (entry) entry.liveAccounts.push(acc);
    }

    return Array.from(byKey.values()).sort(
      (a, b) =>
        b.activeSubscribers - a.activeSubscribers ||
        b.liveAccounts.length - a.liveAccounts.length ||
        a.serviceFamily.localeCompare(b.serviceFamily, 'fr')
    );
  }, [inventory.accounts, cataloguePrices, productNameById, serviceCosts, rows]);

  const configuredServiceCostsCount = Object.keys(serviceCosts).length;

  const normalizedQuery = normalizeSearchText(query);

  const visibleAccounts = useMemo(() => {
    if (filter === 'unassigned') return [];
    const filtered = inventory.accounts.filter((account) => {
      if (filter === 'retired') {
        if (account.status !== 'retired') return false;
      } else {
        if (account.status === 'retired') return false;
      }
      if (filter === 'reserve' && account.status !== 'reserve' && !account.isReserveEmpty) {
        return false;
      }
      if (filter === 'watch' && account.health !== 'full' && account.health !== 'overloaded') {
        return false;
      }
      if (filter === 'alerts' && !account.needsAttention) return false;
      if (filter === 'underfilled') {
        const prof = profitability.byAccount.get(account.key);
        if (!prof || (!prof.underfilled && prof.profitabilityStatus !== 'loss')) return false;
      }
      if (filter === 'available' && (account.health !== 'available' || account.status === 'replace')) {
        return false;
      }
      if (!normalizedQuery) return true;
      if (normalizeSearchText(account.email).includes(normalizedQuery)) return true;
      if (normalizeSearchText(account.serviceFamily).includes(normalizedQuery)) return true;
      if (normalizeSearchText(account.notes).includes(normalizedQuery)) return true;
      return account.members.some(
        (m) =>
          normalizeSearchText(m.assigned_email).includes(normalizedQuery) ||
          normalizeSearchText(m.customer_name).includes(normalizedQuery) ||
          normalizeSearchText(m.phone).includes(normalizedQuery) ||
          normalizeSearchText(m.historical_label).includes(normalizedQuery) ||
          normalizeSearchText(m.displayed_formula_label).includes(normalizedQuery) ||
          normalizeSearchText(m.formula_label).includes(normalizedQuery) ||
          normalizeSearchText(m.note).includes(normalizedQuery)
      );
    });
    return sortEmailAccounts(filtered, sortKey);
  }, [inventory.accounts, profitability.byAccount, filter, normalizedQuery, sortKey]);

  const visibleUnassigned = useMemo(() => {
    if (filter !== 'all' && filter !== 'unassigned') return [];
    return summary.unassigned.filter((item) => {
      if (!normalizedQuery) return true;
      return (
        normalizeSearchText(item.customer_name).includes(normalizedQuery) ||
        normalizeSearchText(item.phone).includes(normalizedQuery) ||
        normalizeSearchText(item.historical_label).includes(normalizedQuery) ||
        normalizeSearchText(item.displayed_formula_label).includes(normalizedQuery) ||
        normalizeSearchText(item.formula_label).includes(normalizedQuery) ||
        normalizeSearchText(item.note).includes(normalizedQuery)
      );
    });
  }, [summary.unassigned, filter, normalizedQuery]);

  const openCreateForm = () => {
    const defaultCost = resolveServiceSupplierCost(serviceCosts, EMPTY_FORM.service_family);
    setForm({
      ...EMPTY_FORM,
      monthly_cost_xof: defaultCost !== null ? String(defaultCost) : '',
    });
    setFormError('');
    setServiceCostsOpen(false);
    setEditorOpen(true);
    setEditorFocusSeq((n) => n + 1);
  };

  const getServiceDraftValue = (serviceKey: string, serviceFamily: string): string => {
    if (serviceKey in serviceCostDrafts) return serviceCostDrafts[serviceKey];
    const existing = resolveServiceSupplierCost(serviceCosts, serviceFamily);
    return existing !== null ? String(existing) : '';
  };

  const getServiceDraftMode = (
    serviceKey: string,
    serviceFamily: string,
    liveAccountCount: number
  ): ServiceCostBillingMode => {
    if (serviceKey in serviceModeDrafts) return serviceModeDrafts[serviceKey];
    const existing = resolveServiceSupplierCostEntry(serviceCosts, serviceFamily);
    if (existing) return existing.billingMode;
    if (liveAccountCount === 0) {
      return isAnnualOfferHint(serviceFamily) ? 'per_subscriber_annual' : 'per_subscriber';
    }
    return 'per_account';
  };

  const handleSaveServiceCost = (
    serviceFamily: string,
    serviceKey: string,
    liveAccountCount: number,
    overrideMode?: ServiceCostBillingMode
  ) => {
    const raw = getServiceDraftValue(serviceKey, serviceFamily).trim();
    const mode = overrideMode ?? getServiceDraftMode(serviceKey, serviceFamily, liveAccountCount);
    if (!raw) {
      const next = removeServiceSupplierCost(serviceCosts, serviceFamily);
      setServiceCosts(next);
      writeServiceSupplierCosts(next);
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
      setSupplierNotice(`Coût fournisseur effacé pour ${serviceFamily}.`);
      onDataChanged?.();
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setSaveError(`Veuillez saisir un montant valide en FCFA pour ${serviceFamily}.`);
      return;
    }
    setSaveError('');
    const next = upsertServiceSupplierCost(serviceCosts, serviceFamily, parsed, mode);
    setServiceCosts(next);
    writeServiceSupplierCosts(next);
    setServiceCostDrafts((prev) => ({ ...prev, [serviceKey]: String(Math.round(parsed)) }));
    setServiceModeDrafts((prev) => ({ ...prev, [serviceKey]: mode }));
    const modeSuffix =
      mode === 'per_subscriber_annual'
        ? '/ abonné / an'
        : mode === 'per_subscriber'
          ? '/ abonné / mois'
          : '/ compte / mois';
    setSupplierNotice(
      `Coût d’achat de ${serviceFamily} fixé à ${formatXof(Math.round(parsed))} ${modeSuffix} (comptabilisé dans Rentabilité et Statistiques).`
    );
    onDataChanged?.();
  };

  const handleAddCustomServiceCost = (e: React.FormEvent) => {
    e.preventDefault();
    const name = extractServiceCostFamily(customServiceName);
    const parsed = Number(customServiceCost.trim());
    if (!name) {
      setSaveError('Saisissez le nom de l’offre (ex. Snapchat+ Exclusif (annuel)).');
      return;
    }
    if (!customServiceCost.trim() || !Number.isFinite(parsed) || parsed < 0) {
      setSaveError(`Saisissez un coût d’achat valide en FCFA pour ${name}.`);
      return;
    }
    setSaveError('');
    const key = normalizeServiceCostKey(name);
    const next = upsertServiceSupplierCost(serviceCosts, name, parsed, customServiceMode);
    setServiceCosts(next);
    writeServiceSupplierCosts(next);
    setServiceCostDrafts((prev) => ({ ...prev, [key]: String(Math.round(parsed)) }));
    setServiceModeDrafts((prev) => ({ ...prev, [key]: customServiceMode }));
    setCustomServiceName('');
    setCustomServiceCost('');
    const modeSuffix =
      customServiceMode === 'per_subscriber_annual'
        ? '/ abonné / an'
        : customServiceMode === 'per_subscriber'
          ? '/ abonné / mois'
          : '/ compte / mois';
    setSupplierNotice(
      `Offre ${name} ajoutée à ${formatXof(Math.round(parsed))} ${modeSuffix} (marges recalculées automatiquement).`
    );
    onDataChanged?.();
  };

  const handleClearServiceCost = (serviceFamily: string, serviceKey: string) => {
    const next = removeServiceSupplierCost(serviceCosts, serviceFamily);
    setServiceCosts(next);
    writeServiceSupplierCosts(next);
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
    setSupplierNotice(`Coût retiré pour ${serviceFamily}.`);
    onDataChanged?.();
  };

  const handleApplyServiceCostToAccounts = async (
    serviceFamily: string,
    serviceKey: string,
    liveAccounts: UnifiedEmailAccount[]
  ) => {
    const raw = getServiceDraftValue(serviceKey, serviceFamily).trim();
    const parsed = Number(raw);
    if (!raw || !Number.isFinite(parsed) || parsed < 0) {
      setSaveError(`Saisissez d’abord un coût mensuel valide pour ${serviceFamily}.`);
      return;
    }
    const rounded = Math.round(parsed);
    setApplyingServiceKey(serviceKey);
    setSaving(true);
    setSaveError('');
    setSupplierNotice('');
    try {
      // Save service-level default as well so new accounts & Statistics stay synced
      const next = upsertServiceSupplierCost(serviceCosts, serviceFamily, rounded, 'per_account');
      setServiceCosts(next);
      writeServiceSupplierCosts(next);
      setServiceCostDrafts((prev) => ({ ...prev, [serviceKey]: String(rounded) }));
      setServiceModeDrafts((prev) => ({ ...prev, [serviceKey]: 'per_account' }));

      for (const acc of liveAccounts) {
        const res = await client.rpc('jc_upsert_email_account_v2', {
          p_id: acc.registryId,
          p_email: acc.email,
          p_service_family: acc.serviceFamily,
          p_capacity: acc.capacity,
          p_supplier_expires_on: acc.supplierEnd || null,
          p_monthly_cost_xof: rounded,
          p_status: acc.status,
          p_notes: acc.notes || '',
        });
        if (res.error) throw res.error;
      }

      setSupplierNotice(
        `Coût de ${formatXof(rounded)} / mois appliqué à ${liveAccounts.length} adresse${liveAccounts.length > 1 ? 's' : ''} ${serviceFamily}.`
      );
      setLocalRefresh((v) => v + 1);
      onDataChanged?.();
    } catch (err) {
      const errObj = err as { code?: string; message?: string };
      setSaveError(emailRegistryError(errObj?.code, errObj?.message));
    } finally {
      setSaving(false);
      setApplyingServiceKey(null);
    }
  };

  const openEditForm = (account: UnifiedEmailAccount) => {
    setForm({
      id: account.registryId,
      email: account.email,
      service_family: account.serviceFamily,
      capacity: String(account.capacity),
      supplier_expires_on: account.supplierEnd ?? '',
      monthly_cost_xof:
        account.monthlyCostXof !== null ? String(account.monthlyCostXof) : '',
      status: account.status,
      notes: account.notes,
    });
    setFormError('');
    setServiceCostsOpen(false);
    setEditorOpen(true);
    setEditorFocusSeq((n) => n + 1);
  };

  const saveEmailAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const validated = validateManagedEmailInput({
      id: form.id,
      email: form.email,
      service_family: form.service_family,
      capacity: Number(form.capacity),
      supplier_expires_on: form.supplier_expires_on || null,
      monthly_cost_xof: form.monthly_cost_xof.trim()
        ? Number(form.monthly_cost_xof)
        : null,
      status: form.status,
      notes: form.notes,
    });
    if (!validated.ok) {
      setFormError(validated.error);
      return;
    }

    setSaving(true);
    setFormError('');
    setSaveError('');
    setSupplierNotice('');
    void (async () => {
      try {
        const res = await client.rpc('jc_upsert_email_account_v2', {
          p_id: validated.value.id,
          p_email: validated.value.email,
          p_service_family: validated.value.service_family,
          p_capacity: validated.value.capacity,
          p_supplier_expires_on: validated.value.supplier_expires_on,
          p_monthly_cost_xof: validated.value.monthly_cost_xof,
          p_status: validated.value.status,
          p_notes: validated.value.notes,
        });
        if (res.error) throw res.error;
        setEditorOpen(false);
        setForm(EMPTY_FORM);
        setSupplierNotice(
          validated.value.id
            ? `Adresse ${validated.value.email} mise à jour.`
            : `Adresse ${validated.value.email} enregistrée dans le répertoire.`
        );
        setLocalRefresh((v) => v + 1);
        onDataChanged?.();
      } catch (err) {
        const errObj = err as { code?: string; message?: string };
        setFormError(emailRegistryError(errObj?.code, errObj?.message));
      } finally {
        setSaving(false);
      }
    })();
  };

  const requestDeleteAccount = (account: UnifiedEmailAccount) => {
    if (!account.registryId || account.members.length > 0) return;
    setConfirmDelete({
      title: `Supprimer ${account.email}`,
      message: `Retirer l’adresse ${account.email} (${account.serviceFamily}) du répertoire des comptes ? Aucun abonnement actif n’y est rattaché.`,
      confirmLabel: 'Supprimer du répertoire',
      tone: 'danger',
      onConfirm: () => {
        setSaving(true);
        setSaveError('');
        setSupplierNotice('');
        void (async () => {
          try {
            const res = await client.rpc('jc_delete_email_account_v2', {
              p_id: account.registryId,
            });
            if (res.error) throw res.error;
            setSupplierNotice(`Adresse ${account.email} retirée du répertoire.`);
            setLocalRefresh((v) => v + 1);
            onDataChanged?.();
          } catch (err) {
            const errObj = err as { code?: string; message?: string };
            setSaveError(emailRegistryError(errObj?.code, errObj?.message));
          } finally {
            setSaving(false);
          }
        })();
      },
    });
  };

  async function adjustCapacity(member: SharedAccountSeatRow, capacity: number) {
    if (saving || !member.account_key) return;
    setSaving(true);
    setSaveError('');
    try {
      const res = await client.rpc('jc_set_account_capacity_v2', {
        p_id: member.id,
        p_key: member.account_key,
        p_old: member.capacity ?? null,
        p_capacity: capacity,
      });
      if (res.error || res.data !== capacity) throw Error();
      setRows((list) =>
        list.map((row) =>
          row.account_key === member.account_key ? { ...row, capacity } : row
        )
      );
      setRegistry((list) =>
        list.map((item) =>
          item.email.toLowerCase() === member.assigned_email.toLowerCase()
            ? { ...item, capacity }
            : item
        )
      );
    } catch {
      setSaveError('Capacité non confirmée. Actualisez les comptes avant de réessayer.');
    } finally {
      setSaving(false);
    }
  }

  const copyEmail = (email: string) => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(email).then(() => {
        setCopiedEmail(email);
        window.setTimeout(() => setCopiedEmail((c) => (c === email ? '' : c)), 1800);
      });
    }
  };

  const toSharedGroup = (account: UnifiedEmailAccount): SharedAccountGroup => ({
    key: account.key,
    email: account.email,
    serviceFamily: account.serviceFamily,
    defaultCapacity: account.defaultCapacity,
    capacity: account.capacity,
    occupiedCount: account.occupiedCount,
    reservedCount: account.reservedCount,
    committedCount: account.committedCount,
    supplierEnd: account.supplierEnd,
    supplierStart: account.supplierStart,
    gaps: account.gaps,
    interrupted: account.interrupted,
    validity: account.validity,
    uncoveredCount: account.uncoveredCount,
    needsAttention: account.needsAttention,
    dueSoonCount: account.dueSoonCount,
    availableSeats: account.availableSeats,
    occupancyPercent: account.occupancyPercent,
    health: account.health,
    nextExpiry: account.nextExpiry,
    members: account.members,
  });

  return (
    <div className="jc-shared-accounts">
      <div className="jc-mail-section-bar">
        <div className="jc-sub-view-switch" role="group" aria-label="Mode d’affichage des comptes et mails">
          <button
            type="button"
            aria-pressed={sectionTab === 'fleet'}
            onClick={() => setSectionTab('fleet')}
          >
            <Mail size={14} aria-hidden="true" />
            <span>Parc &amp; places</span>
          </button>
          <button
            type="button"
            aria-pressed={sectionTab === 'profitability'}
            onClick={() => setSectionTab('profitability')}
          >
            <TrendingUp size={14} aria-hidden="true" />
            <span>Rentabilité</span>
          </button>
        </div>

        <button
          type="button"
          className="jc-mail-mobile-options-btn"
          aria-label="Options des comptes et mails"
          aria-expanded={mobileOptionsOpen}
          aria-haspopup="dialog"
          onClick={() => setMobileOptionsOpen(true)}
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>Options</span>
        </button>

        <div className="manager-line jc-mail-desktop-actions">
          <button
            type="button"
            disabled={saving}
            aria-expanded={serviceCostsOpen}
            onClick={() => setServiceCostsOpen((open) => !open)}
          >
            <Coins size={15} aria-hidden="true" />
            <span>
              {serviceCostsOpen
                ? 'Fermer coûts'
                : configuredServiceCostsCount > 0
                  ? `Coûts par service (${configuredServiceCostsCount})`
                  : 'Coûts par service'}
            </span>
          </button>
          <button
            type="button"
            disabled={loading || saving || inventory.accounts.length === 0}
            onClick={() => {
              const dateTag = (today || new Date().toISOString().slice(0, 10)).slice(0, 10);
              const sheets = buildSharedAccountsExcelSheets(
                inventory.accounts,
                profitability,
                excludedMailKeys,
                { todayIso: dateTag }
              );
              downloadExcelWorkbook(`jc-comptes-mails-${dateTag}.xlsx`, sheets);
            }}
            title="Exporter le parc comptes & mails au format Excel (.xlsx)"
          >
            <Download size={15} aria-hidden="true" />
            <span>Exporter Excel</span>
          </button>
          <button
            type="button"
            disabled={loading || saving}
            onClick={() => setLocalRefresh((v) => v + 1)}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : undefined} aria-hidden="true" />
            <span>Actualiser</span>
          </button>
          <button
            type="button"
            className="jc-v2-primary"
            disabled={saving}
            aria-expanded={editorOpen}
            onClick={() => (editorOpen ? setEditorOpen(false) : openCreateForm())}
          >
            {editorOpen ? <X size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
            <span>{editorOpen ? 'Fermer' : 'Nouvelle adresse e-mail'}</span>
          </button>
        </div>
      </div>

      {serviceCostsOpen && (
        <section
          ref={serviceCostsRef}
          className="jc-service-costs-panel"
          aria-label="Coûts fournisseurs mensuels par service"
        >
          <div className="jc-service-costs-head">
            <div>
              <h3>
                <Coins size={15} aria-hidden="true" />
                <span>Coûts fournisseurs par service</span>
              </h3>
              <p>
                Choisissez librement le mode de calcul pour chaque offre : <strong>Par compte / forfait</strong> (ex. Netflix, Amazon, Spotify), <strong>Par abonné / mois</strong> (ex. Snapchat mensuel) ou <strong>Par abonné / an</strong> (ex. Snapchat annuel, compté une fois au mois de démarrage ou de renouvellement).
              </p>
            </div>
            <button type="button" onClick={() => setServiceCostsOpen(false)}>
              <X size={14} aria-hidden="true" />
              <span>Fermer</span>
            </button>
          </div>

          <form className="jc-service-cost-add-bar" onSubmit={handleAddCustomServiceCost}>
            <input
              type="text"
              aria-label="Nom d’une autre offre"
              placeholder="Autre offre (ex. Snapchat+ Exclusif (annuel))"
              value={customServiceName}
              onChange={(e) => {
                const nextName = e.target.value;
                setCustomServiceName(nextName);
                if (isAnnualOfferHint(nextName) && customServiceMode === 'per_subscriber') {
                  setCustomServiceMode('per_subscriber_annual');
                }
              }}
            />
            <select
              className="jc-service-cost-mode"
              aria-label="Mode de calcul pour la nouvelle offre"
              value={customServiceMode}
              onChange={(e) => setCustomServiceMode(e.target.value as ServiceCostBillingMode)}
            >
              <option value="per_subscriber">Par abonné / mois</option>
              <option value="per_subscriber_annual">Par abonné / an</option>
              <option value="per_account">Par compte / forfait</option>
            </select>
            <div className="jc-service-cost-input-wrap">
              <input
                type="number"
                min={0}
                step={100}
                aria-label="Coût d’achat de la nouvelle offre"
                placeholder={customServiceMode === 'per_subscriber_annual' ? 'Ex. 4500' : 'Ex. 1500'}
                value={customServiceCost}
                onChange={(e) => setCustomServiceCost(e.target.value)}
              />
              <span className="jc-service-cost-unit">
                {customServiceMode === 'per_subscriber_annual'
                  ? 'F/an'
                  : customServiceMode === 'per_subscriber'
                    ? 'F/abonné'
                    : 'F/mois'}
              </span>
            </div>
            <button type="submit" className="jc-v2-primary" disabled={saving}>
              <Plus size={14} aria-hidden="true" />
              <span>Ajouter</span>
            </button>
          </form>

          <div className="jc-service-costs-list">
            {serviceCostCatalog.map((item) => {
              const savedEntry = resolveServiceSupplierCostEntry(serviceCosts, item.serviceFamily);
              const draft = getServiceDraftValue(item.key, item.serviceFamily);
              const mode = getServiceDraftMode(
                item.key,
                item.serviceFamily,
                item.liveAccounts.length
              );
              const isApplying = applyingServiceKey === item.key;
              return (
                <div key={item.key} className="jc-service-cost-row">
                  <div className="jc-service-cost-info">
                    <strong>{item.serviceFamily}</strong>
                    <small>
                      {item.liveAccounts.length > 0
                        ? `${item.liveAccounts.length} adresse${item.liveAccounts.length > 1 ? 's' : ''} suivie${item.liveAccounts.length > 1 ? 's' : ''}`
                        : 'Sans adresse mail'}
                      {item.activeSubscribers > 0
                        ? ` · ${item.activeSubscribers} abonné${item.activeSubscribers > 1 ? 's' : ''} actif${item.activeSubscribers > 1 ? 's' : ''}`
                        : ''}
                      {savedEntry !== null
                        ? ` · Fixé : ${formatXof(savedEntry.monthlyCostXof)} ${
                            savedEntry.billingMode === 'per_subscriber_annual'
                              ? '/ abonné / an'
                              : savedEntry.billingMode === 'per_subscriber'
                                ? '/ abonné / mois'
                                : '/ mois'
                          }`
                        : ''}
                    </small>
                  </div>
                  <div className="jc-service-cost-controls">
                    <select
                      className="jc-service-cost-mode"
                      disabled={saving}
                      aria-label={`Mode de calcul pour ${item.serviceFamily}`}
                      value={mode}
                      onChange={(e) => {
                        const nextMode = e.target.value as ServiceCostBillingMode;
                        setServiceModeDrafts((prev) => ({ ...prev, [item.key]: nextMode }));
                        if (savedEntry !== null && draft.trim()) {
                          handleSaveServiceCost(
                            item.serviceFamily,
                            item.key,
                            item.liveAccounts.length,
                            nextMode
                          );
                        }
                      }}
                    >
                      <option value="per_account">Par compte / forfait</option>
                      <option value="per_subscriber">Par abonné / mois</option>
                      <option value="per_subscriber_annual">Par abonné / an</option>
                    </select>
                    <div className="jc-service-cost-input-wrap">
                      <input
                        type="number"
                        min={0}
                        step={100}
                        disabled={saving}
                        aria-label={`Coût fournisseur pour ${item.serviceFamily}`}
                        placeholder={
                          mode === 'per_subscriber_annual'
                            ? 'Ex. 4500'
                            : mode === 'per_subscriber'
                              ? 'Ex. 1500'
                              : 'Ex. 12000'
                        }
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
                            handleSaveServiceCost(
                              item.serviceFamily,
                              item.key,
                              item.liveAccounts.length
                            );
                          }
                        }}
                      />
                      <span className="jc-service-cost-unit">
                        {mode === 'per_subscriber_annual'
                          ? 'F/an'
                          : mode === 'per_subscriber'
                            ? 'F/abonné'
                            : 'F/mois'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="jc-v2-primary"
                      disabled={saving}
                      onClick={() =>
                        handleSaveServiceCost(
                          item.serviceFamily,
                          item.key,
                          item.liveAccounts.length
                        )
                      }
                    >
                      Fixer
                    </button>
                    {item.liveAccounts.length > 0 && mode === 'per_account' && (
                      <button
                        type="button"
                        disabled={saving || !draft.trim()}
                        title={`Enregistrer ce coût sur les ${item.liveAccounts.length} adresse(s) existante(s)`}
                        onClick={() =>
                          void handleApplyServiceCostToAccounts(
                            item.serviceFamily,
                            item.key,
                            item.liveAccounts
                          )
                        }
                      >
                        {isApplying
                          ? 'Application…'
                          : `Appliquer (${item.liveAccounts.length})`}
                      </button>
                    )}
                    {savedEntry !== null && (
                      <button
                        type="button"
                        className="jc-v2-danger"
                        disabled={saving}
                        aria-label={`Effacer le coût par défaut de ${item.serviceFamily}`}
                        onClick={() => handleClearServiceCost(item.serviceFamily, item.key)}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {sectionTab === 'fleet' && (
        <>
          <div className="jc-shared-kpi-strip" role="group" aria-label="Synthèse du répertoire des mails">
            <button
              type="button"
              className={`jc-shared-kpi-cell jc-kpi-btn${filter === 'all' ? ' is-selected' : ''}`}
              onClick={() => setFilter('all')}
            >
              <span className="jc-shared-kpi-label">Adresses suivies</span>
              <strong className="jc-shared-kpi-value">{loading ? '—' : inventory.totalAccounts}</strong>
              <small className="jc-shared-kpi-sub">{inventory.attentionCount} à vérifier</small>
            </button>
            <button
              type="button"
              className={`jc-shared-kpi-cell jc-kpi-btn${filter === 'reserve' ? ' is-selected' : ''}`}
              onClick={() => setFilter((cur) => (cur === 'reserve' ? 'all' : 'reserve'))}
            >
              <span className="jc-shared-kpi-label">En réserve</span>
              <strong className="jc-shared-kpi-value">{loading ? '—' : inventory.reserveAccounts}</strong>
              <small className="jc-shared-kpi-sub">Prêtes à attribuer</small>
            </button>
            <button
              type="button"
              className={`jc-shared-kpi-cell jc-kpi-btn${filter === 'available' ? ' is-selected' : ''}`}
              onClick={() => setFilter((cur) => (cur === 'available' ? 'all' : 'available'))}
            >
              <span className="jc-shared-kpi-label">Places libres</span>
              <strong className="jc-shared-kpi-value">{loading ? '—' : inventory.totalAvailableSeats}</strong>
              <small className="jc-shared-kpi-sub">
                {inventory.totalOccupiedSeats} occupées · {inventory.totalReservedSeats} réservées
              </small>
            </button>
            <button
              type="button"
              className="jc-shared-kpi-cell jc-kpi-btn"
              onClick={() => setSectionTab('profitability')}
            >
              <span className="jc-shared-kpi-label">Marge nette / mois</span>
              <strong
                className={`jc-shared-kpi-value jc-mono-num ${
                  !loading && profitability.totalNetMarginXof !== null
                    ? profitability.totalNetMarginXof > 0
                      ? 'is-ok'
                      : profitability.totalNetMarginXof < 0
                        ? 'is-danger'
                        : ''
                    : ''
                }`}
              >
                {loading
                  ? '—'
                  : profitability.totalNetMarginXof !== null
                    ? formatSignedXof(profitability.totalNetMarginXof)
                    : formatXof(profitability.totalMonthlyRevenueXof)}
              </strong>
              <small className="jc-shared-kpi-sub">
                {loading
                  ? 'Calcul en cours…'
                  : `Rev. ${formatXof(profitability.totalMonthlyRevenueXof)} · Coût ${formatXof(profitability.totalMonthlyCostXof)}`}
              </small>
            </button>
          </div>

          <div className="jc-office-toolbar jc-mail-toolbar">
            <label>
              <span className="jc-inline-label">
                <Search size={14} aria-hidden="true" />
                Rechercher une adresse, un service ou un client
              </span>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="E-mail, service, nom du client…"
                maxLength={120}
              />
            </label>
            <label>
              <span className="jc-inline-label">
                <ArrowUpDown size={14} aria-hidden="true" />
                Trier par
              </span>
              <select
                aria-label="Trier les comptes et mails"
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as EmailAccountSortKey)}
              >
                {EMAIL_ACCOUNT_SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="jc-mail-clients-toggle jc-mail-desktop-actions"
              aria-pressed={hideAllClients}
              onClick={() => {
                const next = !hideAllClients;
                setHideAllClients(next);
                setClientVisibilityOverrides({});
                writeHideClientsPreference(next);
              }}
            >
              {hideAllClients ? (
                <Eye size={15} aria-hidden="true" />
              ) : (
                <EyeOff size={15} aria-hidden="true" />
              )}
              <span>{hideAllClients ? 'Afficher les clients' : 'Masquer les clients'}</span>
            </button>
          </div>
        </>
      )}

      {editorOpen && (
        <div
          ref={editorRef}
          className="jc-v2-editor jc-mobile-sheet-host"
          role="region"
          aria-label="Enregistrer une adresse e-mail"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setEditorOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !saving) {
              e.preventDefault();
              setEditorOpen(false);
            }
          }}
        >
          <form
            className="manager-form jc-form-structured jc-mobile-sheet-form"
            onSubmit={saveEmailAccount}
          >
            <div className="jc-form-header">
              <h3>{form.id ? `Modifier ${form.email}` : 'Ajouter une adresse e-mail au répertoire'}</h3>
              <button type="button" disabled={saving} onClick={() => setEditorOpen(false)}>
                <X size={15} aria-hidden="true" />
                <span>Fermer</span>
              </button>
            </div>

            <div className="jc-sheet-scroll-body">
              {formError && <FeedbackBanner tone="error" message={formError} />}

              <div className="jc-form-grid">
              <label>
                Adresse e-mail
                <input
                  ref={emailInputRef}
                  type="email"
                  required
                  disabled={saving}
                  value={form.email}
                  placeholder="Ex. netflix.famille2@jcservices.bf"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={254}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                />
              </label>

              <label>
                Service associé
                <input
                  required
                  list="jc-mail-service-presets"
                  disabled={saving}
                  value={form.service_family}
                  placeholder="Ex. Netflix 4K Ultra HD"
                  maxLength={80}
                  onChange={(e) => {
                    const nextService = e.target.value;
                    const defaultCost = resolveServiceSupplierCost(serviceCosts, nextService);
                    setForm((f) => ({
                      ...f,
                      service_family: nextService,
                      capacity: f.id ? f.capacity : String(defaultCapacityForService(nextService)),
                      monthly_cost_xof:
                        !f.id && defaultCost !== null ? String(defaultCost) : f.monthly_cost_xof,
                    }));
                  }}
                />
                <datalist id="jc-mail-service-presets">
                  {SERVICE_PRESETS.map((preset) => (
                    <option key={preset} value={preset} />
                  ))}
                </datalist>
              </label>

              <label>
                Capacité maximale (places)
                <input
                  type="number"
                  required
                  min={1}
                  max={50}
                  disabled={saving}
                  value={form.capacity}
                  onChange={(e) => setForm((f) => ({ ...f, capacity: e.target.value }))}
                />
              </label>

              <label>
                Statut du compte
                <select
                  aria-label="Statut du compte"
                  disabled={saving}
                  value={form.status}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, status: e.target.value as MailAccountStatus }))
                  }
                >
                  <option value="reserve">En réserve (prêt à attribuer)</option>
                  <option value="active">Actif (en production)</option>
                  <option value="replace">À remplacer</option>
                  <option value="retired">Retiré (clôturé)</option>
                </select>
              </label>

              <label>
                Expiration fournisseur (facultatif)
                <input
                  type="date"
                  min="2000-01-01"
                  max="2102-12-31"
                  disabled={saving}
                  value={form.supplier_expires_on}
                  onChange={(e) => setForm((f) => ({ ...f, supplier_expires_on: e.target.value }))}
                />
              </label>

              <label>
                Coût mensuel fournisseur (FCFA, facultatif)
                <input
                  type="number"
                  min={0}
                  step={100}
                  disabled={saving}
                  value={form.monthly_cost_xof}
                  placeholder="Ex. 12000"
                  onChange={(e) => setForm((f) => ({ ...f, monthly_cost_xof: e.target.value }))}
                />
              </label>

              <label className="jc-form-span-full">
                Notes internes (facultatif)
                <input
                  maxLength={1000}
                  disabled={saving}
                  value={form.notes}
                  placeholder="Ex. Compte famille secondaire, fournisseur principal…"
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </label>
              <small className="jc-form-span-full">
                Ne saisissez aucun mot de passe ni code de connexion dans ce champ.
              </small>
              </div>
            </div>

            <div className="manager-line jc-sheet-footer">
              <button type="submit" className="jc-v2-primary" disabled={saving}>
                {form.id ? 'Enregistrer les modifications' : 'Enregistrer l’adresse'}
              </button>
              <button type="button" disabled={saving} onClick={() => setEditorOpen(false)}>
                Annuler
              </button>
            </div>
          </form>
        </div>
      )}

      {sectionTab === 'fleet' && (
        <div className="jc-shared-filter-seg" role="group" aria-label="Filtrer les adresses e-mail">
          <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            Toutes ({inventory.totalAccounts})
          </button>
          <button type="button" aria-pressed={filter === 'alerts'} onClick={() => setFilter('alerts')}>
            À vérifier ({inventory.attentionCount})
          </button>
          {profitability.underfilledCount > 0 && (
            <button
              type="button"
              aria-pressed={filter === 'underfilled'}
              onClick={() => setFilter('underfilled')}
            >
              À optimiser ({profitability.underfilledCount})
            </button>
          )}
          <button type="button" aria-pressed={filter === 'reserve'} onClick={() => setFilter('reserve')}>
            En réserve ({inventory.reserveAccounts})
          </button>
          <button type="button" aria-pressed={filter === 'watch'} onClick={() => setFilter('watch')}>
            Complets / surcharge ({inventory.fullAccounts + inventory.overloadedAccounts})
          </button>
          <button type="button" aria-pressed={filter === 'available'} onClick={() => setFilter('available')}>
            Disponibles ({inventory.availableAccounts})
          </button>
          {inventory.retiredAccounts > 0 && (
            <button type="button" aria-pressed={filter === 'retired'} onClick={() => setFilter('retired')}>
              Retirées ({inventory.retiredAccounts})
            </button>
          )}
          <button type="button" aria-pressed={filter === 'unassigned'} onClick={() => setFilter('unassigned')}>
            Sans e-mail ({summary.unassigned.length})
          </button>
        </div>
      )}

      {supplierNotice && (
        <FeedbackBanner tone="success" message={supplierNotice} onDismiss={() => setSupplierNotice('')} />
      )}
      {saveError && (
        <FeedbackBanner tone="error" message={saveError} onDismiss={() => setSaveError('')} />
      )}
      {failed && (
        <FeedbackBanner
          tone="error"
          message="Impossible de charger la répartition des comptes partagés. Actualisez pour réessayer."
        />
      )}

      {excludedLiveCount > 0 && (
        <div className="jc-excluded-accounting-bar" role="status">
          <span>
            <strong>
              {excludedLiveCount} mail{excludedLiveCount > 1 ? 's' : ''}
            </strong>{' '}
            exclu{excludedLiveCount > 1 ? 's' : ''} des calculs (coûts fournisseurs &amp; revenus).
          </span>
          <button type="button" onClick={handleClearExcludedMails}>
            Tout réinclure
          </button>
        </div>
      )}

      {loading ? (
        <LoadingState label="Analyse du répertoire des adresses et des places…" />
      ) : failed ? null : sectionTab === 'profitability' ? (
        <AccountProfitabilityPanel
          profitability={profitability}
          accountsByKey={accountsByKey}
          onEditAccount={(account) => openEditForm(account)}
          onMigrateAccount={(account) => setMigrationSource(account)}
          onToggleExcludedMail={handleToggleExcludedMail}
          onOpenServiceCosts={() => {
            setEditorOpen(false);
            setServiceCostsOpen(true);
            setServiceCostsFocusSeq((n) => n + 1);
          }}
        />
      ) : (
        <>
          {filter !== 'unassigned' &&
            (visibleAccounts.length > 0 ? (
              <div className="jc-shared-account-list">
                {visibleAccounts.map((account) => {
                  const occupiedWidth = Math.min(100, (account.occupiedCount / account.capacity) * 100);
                  const reservedWidth = Math.min(
                    100 - occupiedWidth,
                    (account.reservedCount / account.capacity) * 100
                  );
                  const hasMembers = account.members.length > 0;
                  const showMembers = clientVisibilityOverrides[account.key] ?? !hideAllClients;
                  const isExcluded = isMailAccountExcluded(
                    account.email,
                    account.serviceFamily,
                    excludedMailKeys
                  );
                  return (
                    <article
                      key={account.key}
                      className={`jc-shared-account-block${account.status === 'replace' ? ' is-replace' : ''}${isExcluded ? ' is-accounting-excluded' : ''}`}
                    >
                      <header className="jc-shared-account-head">
                        <div className="jc-shared-account-id">
                          <div className="jc-shared-email-row">
                            <Mail size={15} aria-hidden="true" />
                            <strong>{account.email}</strong>
                            <button
                              type="button"
                              className="jc-shared-copy-btn"
                              onClick={() => copyEmail(account.email)}
                              aria-label={`Copier l’adresse ${account.email}`}
                              title="Copier l’adresse e-mail"
                            >
                              {copiedEmail === account.email ? (
                                <Check size={13} aria-hidden="true" />
                              ) : (
                                <Copy size={13} aria-hidden="true" />
                              )}
                              <span>{copiedEmail === account.email ? 'Copié' : 'Copier'}</span>
                            </button>
                          </div>
                          <p className="jc-shared-account-meta">
                            <span>{account.serviceFamily}</span>
                            {account.monthlyCostXof !== null && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="jc-mono-num">
                                  {formatXof(account.monthlyCostXof)} / mois
                                </span>
                              </>
                            )}
                            {account.nextExpiry && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Prochaine échéance client le {formatDate(account.nextExpiry)}</span>
                              </>
                            )}
                            {account.dueSoonCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{account.dueSoonCount} à renouveler sous 7 j</span>
                              </>
                            )}
                            {account.notes && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{account.notes}</span>
                              </>
                            )}
                            {isExcluded && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="jc-excluded-inline-note">
                                  Hors stats (coût &amp; revenus)
                                </span>
                              </>
                            )}
                          </p>
                        </div>

                        <div className="jc-shared-account-capacity">
                          {account.status !== 'active' && (
                            <StatusBadge tone={MAIL_STATUS_TONES[account.status]}>
                              {MAIL_STATUS_LABELS[account.status]}
                            </StatusBadge>
                          )}
                          {account.status !== 'retired' && (
                            <StatusBadge tone={HEALTH_TONE[account.health]}>
                              {account.interrupted ? 'Interrompu' : HEALTH_LABEL[account.health]}
                            </StatusBadge>
                          )}
                          <div className="jc-shared-ratio-block">
                            <strong className="jc-shared-ratio">
                              {account.committedCount} / {account.capacity} place
                              {account.capacity > 1 ? 's' : ''}
                            </strong>
                            {account.health === 'overloaded' && (
                              <span className="jc-shared-seats-left">
                                {account.committedCount - account.capacity} en trop
                              </span>
                            )}
                          </div>
                          {hasMembers && (
                            <div
                              className="jc-shared-cap-stepper"
                              role="group"
                              aria-label={`Capacité maximale pour ${account.serviceFamily} de ${account.email}`}
                            >
                              <button
                                type="button"
                                aria-label="Réduire la capacité maximale"
                                disabled={saving || !account.members[0].account_key || account.capacity <= 1}
                                onClick={() => void adjustCapacity(account.members[0], account.capacity - 1)}
                              >
                                <Minus size={13} aria-hidden="true" />
                              </button>
                              <span title="Capacité maximale (places)">Max {account.capacity}</span>
                              <button
                                type="button"
                                aria-label="Augmenter la capacité maximale"
                                disabled={saving || !account.members[0].account_key || account.capacity >= 50}
                                onClick={() => void adjustCapacity(account.members[0], account.capacity + 1)}
                              >
                                <Plus size={13} aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </div>
                      </header>

                      <div className="jc-mail-card-actions manager-line">
                        {hasMembers && (
                          <button
                            type="button"
                            className={account.needsAttention ? 'jc-v2-primary' : undefined}
                            disabled={saving}
                            aria-label={`Remplacer et migrer ${account.email}`}
                            onClick={() => setMigrationSource(account)}
                          >
                            <ArrowLeftRight size={14} aria-hidden="true" />
                            <span>Remplacer / migrer ({account.members.length})</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={saving}
                          aria-label={`Modifier ${account.email}`}
                          onClick={() => openEditForm(account)}
                        >
                          <Pencil size={14} aria-hidden="true" />
                          <span>Modifier</span>
                        </button>
                        {hasMembers && (
                          <button
                            type="button"
                            aria-expanded={showMembers}
                            aria-label={
                              showMembers
                                ? `Masquer les clients de ${account.email}`
                                : `Afficher les clients de ${account.email}`
                            }
                            onClick={() =>
                              setClientVisibilityOverrides((prev) => ({
                                ...prev,
                                [account.key]: !showMembers,
                              }))
                            }
                          >
                            <Users size={14} aria-hidden="true" />
                            <span>
                              {showMembers
                                ? 'Masquer clients'
                                : `Clients (${account.members.length})`}
                            </span>
                            {showMembers ? (
                              <ChevronUp size={14} aria-hidden="true" />
                            ) : (
                              <ChevronDown size={14} aria-hidden="true" />
                            )}
                          </button>
                        )}
                        {account.status !== 'retired' && (
                          <button
                            type="button"
                            className={isExcluded ? 'is-excluded-toggle' : undefined}
                            disabled={saving}
                            aria-pressed={isExcluded}
                            aria-label={
                              isExcluded
                                ? `Réinclure ${account.email} dans les statistiques`
                                : `Exclure ${account.email} des statistiques`
                            }
                            onClick={() =>
                              handleToggleExcludedMail(account.email, account.serviceFamily)
                            }
                          >
                            <Calculator size={14} aria-hidden="true" />
                            <span>{isExcluded ? 'Hors stats · Réinclure' : 'Exclure des stats'}</span>
                          </button>
                        )}
                        {account.registryId && !hasMembers && (
                          <button
                            type="button"
                            className="jc-v2-danger"
                            disabled={saving}
                            aria-label={`Supprimer ${account.email}`}
                            onClick={() => requestDeleteAccount(account)}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            <span>Supprimer</span>
                          </button>
                        )}
                      </div>

                      <svg
                        className="jc-shared-progress-svg"
                        viewBox="0 0 100 6"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <rect x="0" y="0" width="100" height="6" rx="2" className="jc-shared-bar-bg" />
                        <rect x="0" y="0" width={occupiedWidth} height="6" className="jc-shared-bar-ok" />
                        <rect
                          x={occupiedWidth}
                          y="0"
                          width={reservedWidth}
                          height="6"
                          className="jc-shared-bar-warn"
                        />
                      </svg>
                      <div className="jc-places-summary">
                        <span>
                          {account.occupiedCount} occupée{account.occupiedCount === 1 ? '' : 's'}
                        </span>
                        <span>
                          {account.reservedCount} réservée{account.reservedCount === 1 ? '' : 's'}
                        </span>
                        <span>
                          {account.availableSeats} libre{account.availableSeats === 1 ? '' : 's'}
                        </span>
                      </div>

                      {(() => {
                        const prof = profitability.byAccount.get(account.key);
                        if (!prof) return null;
                        return (
                          <div className="jc-mail-profit-strip">
                            <div className="jc-mail-profit-metrics">
                              <span>
                                Revenu est.{' '}
                                <strong className="jc-mono-num">
                                  {formatXof(prof.monthlyRevenueXof)} / mois
                                </strong>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                Coût{' '}
                                <strong className="jc-mono-num">
                                  {prof.monthlyCostXof !== null
                                    ? `${formatXof(prof.monthlyCostXof)} / mois`
                                    : 'Non saisi'}
                                </strong>
                                {prof.costSource === 'service' && (
                                  <span className="jc-cost-source-note"> (tarif service)</span>
                                )}
                              </span>
                              {prof.netMarginXof !== null && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    Marge{' '}
                                    <strong
                                      className={`jc-mono-num ${
                                        prof.netMarginXof > 0
                                          ? 'is-ok'
                                          : prof.netMarginXof < 0
                                            ? 'is-danger'
                                            : ''
                                      }`}
                                    >
                                      {formatSignedXof(prof.netMarginXof)}
                                      {prof.marginPercent !== null ? ` (${prof.marginPercent} %)` : ''}
                                    </strong>
                                  </span>
                                </>
                              )}
                            </div>
                            <StatusBadge tone={PROFITABILITY_STATUS_TONES[prof.profitabilityStatus]}>
                              {PROFITABILITY_STATUS_LABELS[prof.profitabilityStatus]}
                            </StatusBadge>
                          </div>
                        );
                      })()}

                      {hasMembers ? (
                        <>
                          <SupplierExpiryEditor
                            client={client}
                            group={toSharedGroup(account)}
                            today={today}
                            onSaved={(expires, renewed) => {
                              setSupplierNotice('');
                              if (expires && (renewed || account.gaps.length || account.supplierStart)) {
                                setSupplierNotice(
                                  renewed
                                    ? 'Renouvellement fournisseur enregistré.'
                                    : 'Date fournisseur enregistrée.'
                                );
                                setLocalRefresh((v) => v + 1);
                                return;
                              }
                              setRows((list) =>
                                list.map((row) =>
                                  row.account_key === account.key
                                    ? {
                                        ...row,
                                        supplier_expires_on: expires,
                                        supplier_renewed_from: null,
                                        supplier_gaps: [],
                                        supplier_gap: false,
                                      }
                                    : row
                                )
                              );
                            }}
                          />

                          {showMembers && (
                            <div className="jc-shared-members-wrap">
                              <table className="jc-shared-members-table">
                                <thead>
                                  <tr>
                                    <th>Client</th>
                                    <th>Formule</th>
                                    <th>Statut</th>
                                    <th className="is-num">Échéance</th>
                                    <th className="is-num">Action</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {account.members.map((member) => (
                                    <tr key={member.id}>
                                      <td>
                                        <strong>{member.customer_name}</strong>
                                        <small>{member.phone}</small>
                                      </td>
                                      <td>
                                        {member.displayed_formula_label ||
                                          member.formula_label ||
                                          member.historical_label}
                                      </td>
                                      <td>
                                        {member.status === 'due_soon' && hasLaterPeriod(member) ? (
                                          <StatusBadge tone="ok">Actif</StatusBadge>
                                        ) : (
                                          <StatusBadge tone={STATUS_TONE[member.status] ?? 'neutral'}>
                                            {STATUS_LABELS[member.status] ?? member.status}
                                          </StatusBadge>
                                        )}
                                      </td>
                                      <td className="is-num">
                                        {formatDate(seatEnd(member))}
                                        {hasLaterPeriod(member) && <small>Renouvellement inclus</small>}
                                        {exceedsSupplierValidity(seatEnd(member), account.supplierEnd) && (
                                          <small className="jc-provider-overrun">Dépasse la validité</small>
                                        )}
                                        {member.supplier_gap && (
                                          <small className="jc-provider-overrun">
                                            Interruption fournisseur
                                          </small>
                                        )}
                                      </td>
                                      <td className="is-num">
                                        <button
                                          type="button"
                                          className="jc-shared-open-btn"
                                          aria-label={'Fiche de ' + member.customer_name}
                                          onClick={() => onOpenSubscription(member.id)}
                                        >
                                          <Eye size={13} aria-hidden="true" />
                                          <span>Fiche</span>
                                        </button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="jc-mail-reserve-footer">
                          <span>
                            Validité fournisseur :{' '}
                            <strong className="jc-mono-num">{formatDate(account.supplierEnd)}</strong>
                          </span>
                          <small>
                            {account.status === 'retired'
                              ? 'Compte retiré — masqué du sélecteur lors de la création d’abonnements.'
                              : 'Aucun client rattaché — disponible directement dans le sélecteur d’un nouvel abonnement ou pour une migration.'}
                          </small>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                title={
                  query || filter !== 'all'
                    ? filter === 'alerts' && !query
                      ? 'Aucune alerte sur les comptes suivis.'
                      : 'Aucune adresse ne correspond à ce filtre.'
                    : 'Aucune adresse e-mail suivie pour le moment.'
                }
                description={
                  query || filter !== 'all'
                    ? 'Modifiez votre recherche ou affichez toutes les adresses.'
                    : 'Ajoutez une adresse e-mail en réserve ou attribuez un e-mail sur un abonnement pour commencer le suivi.'
                }
              />
            ))}

          {visibleUnassigned.length > 0 && (
            <section className="jc-shared-unassigned" aria-label="Abonnements sans adresse e-mail">
              <div className="jc-shared-unassigned-head">
                <div>
                  <h3>
                    <Users size={16} aria-hidden="true" />
                    <span>Abonnements sans e-mail attribué ({visibleUnassigned.length})</span>
                  </h3>
                  <p>
                    Ouvrez une fiche pour renseigner l’e-mail du compte partagé afin de l’inclure
                    dans le calcul des places.
                  </p>
                </div>
              </div>
              <div className="jc-shared-members-wrap">
                <table className="jc-shared-members-table">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Service / formule</th>
                      <th>Statut</th>
                      <th className="is-num">Échéance</th>
                      <th className="is-num">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleUnassigned.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.customer_name}</strong>
                          <small>{item.phone}</small>
                        </td>
                        <td>
                          {reminderLabel(
                            item.historical_label,
                            item.displayed_formula_label || item.formula_label
                          )}
                        </td>
                        <td>
                          <StatusBadge tone={STATUS_TONE[item.status] ?? 'neutral'}>
                            {STATUS_LABELS[item.status] ?? item.status}
                          </StatusBadge>
                        </td>
                        <td className="is-num">
                          {formatDate(item.ends_on ?? item.latest_ends_on)}
                        </td>
                        <td className="is-num">
                          <button
                            type="button"
                            className="jc-shared-open-btn"
                            onClick={() => onOpenSubscription(item.id)}
                          >
                            <Mail size={13} aria-hidden="true" />
                            <span>Attribuer un e-mail</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {migrationSource && (
        <EmailAccountMigrationModal
          client={client}
          source={migrationSource}
          allAccounts={inventory.accounts}
          onClose={() => setMigrationSource(null)}
          onMigrated={(targetEmail, count) => {
            setSupplierNotice(
              `${count} abonnement${count > 1 ? 's' : ''} migré${count > 1 ? 's' : ''} vers ${targetEmail}.`
            );
            setLocalRefresh((v) => v + 1);
            onDataChanged?.();
          }}
        />
      )}

      {mobileOptionsOpen && (
        <div
          className="manager-mobile-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Options des comptes et mails"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileOptionsOpen(false);
          }}
        >
          <div className="manager-mobile-sheet jc-mobile-action-sheet">
            <div className="manager-mobile-sheet-head">
              <div>
                <strong>Options · Comptes &amp; mails</strong>
                <small>Affichage, coûts fournisseurs et actualisation</small>
              </div>
              <button
                type="button"
                aria-label="Fermer les options"
                onClick={() => setMobileOptionsOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="jc-mobile-action-sheet-list">
              <button
                type="button"
                onClick={() => {
                  const next = !hideAllClients;
                  setHideAllClients(next);
                  setClientVisibilityOverrides({});
                  writeHideClientsPreference(next);
                  setMobileOptionsOpen(false);
                }}
              >
                {hideAllClients ? (
                  <Eye size={17} aria-hidden="true" />
                ) : (
                  <EyeOff size={17} aria-hidden="true" />
                )}
                <span>
                  {hideAllClients ? 'Afficher les clients des mails' : 'Masquer les clients des mails'}
                </span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setMobileOptionsOpen(false);
                  setServiceCostsOpen((open) => !open);
                  setServiceCostsFocusSeq((n) => n + 1);
                }}
              >
                <Coins size={17} aria-hidden="true" />
                <span>
                  {serviceCostsOpen
                    ? 'Fermer les coûts par service'
                    : configuredServiceCostsCount > 0
                      ? `Coûts par service (${configuredServiceCostsCount})`
                      : 'Coûts par service'}
                </span>
              </button>
              <button
                type="button"
                disabled={loading || saving || inventory.accounts.length === 0}
                onClick={() => {
                  const dateTag = (today || new Date().toISOString().slice(0, 10)).slice(0, 10);
                  const sheets = buildSharedAccountsExcelSheets(
                    inventory.accounts,
                    profitability,
                    excludedMailKeys,
                    { todayIso: dateTag }
                  );
                  downloadExcelWorkbook(`jc-comptes-mails-${dateTag}.xlsx`, sheets);
                  setMobileOptionsOpen(false);
                }}
              >
                <Download size={17} aria-hidden="true" />
                <span>Exporter le parc en Excel</span>
              </button>
              <button
                type="button"
                disabled={loading || saving}
                onClick={() => {
                  setMobileOptionsOpen(false);
                  setLocalRefresh((v) => v + 1);
                }}
              >
                <RefreshCw size={17} aria-hidden="true" />
                <span>Actualiser le répertoire</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setMobileOptionsOpen(false);
                  openCreateForm();
                }}
              >
                <Plus size={17} aria-hidden="true" />
                <span>Nouvelle adresse e-mail</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        request={confirmDelete}
        busy={saving}
        onClose={() => setConfirmDelete(null)}
      />
    </div>
  );
}
