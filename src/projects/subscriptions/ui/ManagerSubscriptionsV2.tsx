import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { customerPhoneValue, customerSearchTerm } from '../../manager/domain/customerEdit';
import { CustomerPhoneInput } from '../../manager/ui/CustomerPhoneInput';
import {
  Plus,
  RefreshCw,
  CalendarClock,
  MessageCircle,
  Download,
  CheckCircle2,
  Trash2,
  Eye,
  X,
  Search,
  ArrowUpDown,
  Users,
  List,
  Pencil,
  CalendarDays,
} from 'lucide-react';
import { CaptureImport, useCaptureReview } from './CaptureImport';
import { DeviceReminders } from './DeviceReminders';
import { SupplierExpiryNotice } from './SupplierExpiry';
import { SharedAccountsView } from './SharedAccountsView';
import { DailyFollowUpsView } from './DailyFollowUpsView';
import { RenewalsCalendarView } from './RenewalsCalendarView';
import { nextMonth, calendarFilename, reminderTitle, reminderDay, subscriptionCalendar } from '../domain/localManager';
import {
  ConfirmDialog,
  DangerZone,
  EmptyState,
  FeedbackBanner,
  LoadingState,
  ManagerDrawer,
  StatusBadge,
  SummaryBox,
  type ConfirmRequest,
  type StatusTone,
} from '../../../shared/ui/ManagerPrimitives';
import {
  AccountFields,
  DateCorrection,
  OfferChangeForm,
  emptyAccount,
  type Account,
  type OfferChangeRequest,
} from './SubscriptionManagement';
import { subscriptionFollowUp } from '../domain/subscriptionLifecycle';
import { removalError, removalPrompt, type RemovalAction, type RemovalPeriod, type RemovalSubject } from '../domain/removals';
import { clientWhatsAppLink, subscriptionWhatsAppLink } from '../../manager/domain/phase4Helpers';
import {
  buildSubscriptionsV2Csv,
  csvExportFilename,
  downloadCsvFile,
} from '../../manager/domain/managerCsvExport';
import {
  SUBSCRIPTION_V2_SORT_OPTIONS,
  sortSubscriptionsV2,
  type SubscriptionV2SortKey,
} from '../../manager/domain/managerSorting';

function CalendarTitleHelp({ title }: { title: string }) {
  const [message, setMessage] = useState('');
  async function copyTitle() {
    try {
      await navigator.clipboard.writeText(title);
      setMessage('Titre copié. Collez-le dans le titre du rappel existant.');
    } catch {
      setMessage('Sélectionnez le titre au-dessus du bouton pour le copier manuellement.');
    }
  }

  return (
    <details>
      <summary>Le calendrier affiche encore un code ?</summary>
      <small>Si le rappel est déjà enregistré, remplacez son titre dans le calendrier pour éviter un doublon.</small>
      <button type="button" className="manager-secondary-action" onClick={copyTitle}>
        Copier le titre
      </button>
      <small role="status">{message}</small>
    </details>
  );
}

const labels: Record<string, string> = {
  all: 'Tous sauf archivés',
  draft: 'Brouillon',
  planned: 'Planifié',
  pending_activation: 'Activation en attente',
  active: 'Actif',
  due_soon: 'Échéance sous 7 jours',
  expired: 'Expiré',
  suspended: 'Suspendu',
  cancelled: 'Annulé',
  archived: 'Archivés',
  trash: 'Corbeille',
};

const statusTone = (status: string): StatusTone => {
  if (status === 'active') return 'ok';
  if (status === 'due_soon' || status === 'pending_activation') return 'warn';
  if (status === 'expired' || status === 'cancelled') return 'danger';
  if (status === 'planned') return 'info';
  return 'neutral';
};

type Row = RemovalSubject & {
  trashed_count: number;
  id: string;
  source: string;
  state: string;
  historical_label: string;
  customer_id: string;
  customer_name: string;
  phone: string;
  status: string;
  period_id: string | null;
  starts_on: string | null;
  ends_on: string | null;
  activation_state: string | null;
  latest_period_id: string | null;
  latest_ends_on: string | null;
  latest_activation_state: string | null;
  product_id: string | null;
  formula_label: string | null;
  displayed_formula_label: string | null;
  latest_catalogue_price: number | null;
  catalogue_price: number | null;
};

type Result = { today: string; count: number; rows: Row[] };
type Customer = { id: string; name: string; phone: string };
type Product = { id: string; name: string };
type Price = { product_id: string; duration: string; months: number | null; unit_price: number };
type Detail = RemovalSubject & {
  trashed_periods: RemovalPeriod[];
  id: string;
  customer: Customer;
  label: string;
  source: string;
  state: string;
  note: string;
  assigned_email: string;
  count: number;
  customer_subscription_count: number;
  periods: {
    id: string;
    starts_on: string;
    ends_on: string;
    activation_state: string;
    activated_at: string | null;
    previous_period_id: string | null;
    agreed_price_xof: number | null;
    formula_label: string | null;
    catalogue_price: number | null;
    formula_version: number | null;
  }[];
  events: { id: string; kind: string; occurred_at: string }[];
};

const eventLabels: Record<string, string> = {
  created: 'Création',
  activated: 'Activation',
  renewed: 'Renouvellement',
  suspended: 'Suspension',
  resumed: 'Reprise',
  cancelled: 'Annulation',
  archived: 'Archivage',
  imported: 'Importation',
  corrected: 'Correction',
};

const sourceLabel = (source: string) =>
  source === 'manual'
    ? 'Manuel'
    : source === 'store'
      ? 'Store'
      : source === 'legacy_local'
        ? 'Ancien Manager'
        : 'Migration';

const today = () => new Date().toISOString().slice(0, 10);
const DURATION_PRESETS = [1, 3, 6, 12] as const;

export function ManagerSubscriptionsV2({
  client,
  openFollowups = false,
  initialStatus = 'all',
  initialQuery = '',
  initialDetailId = null,
  onStatusChange,
}: {
  client: SupabaseClient;
  openFollowups?: boolean;
  initialStatus?: string;
  initialQuery?: string;
  initialDetailId?: string | null;
  onStatusChange?: (status: string) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [status, setStatus] = useState(Object.hasOwn(labels, initialStatus) ? initialStatus : 'all');
  const [sortKey, setSortKey] = useState<SubscriptionV2SortKey>('default');
  const [viewMode, setViewMode] = useState<'list' | 'calendar' | 'followups' | 'accounts'>(openFollowups ? 'followups' : 'list');
  useEffect(() => {
    onStatusChange?.(status);
  }, [status, onStatusChange]);
  const [page, setPage] = useState(0);
  const [rev, reload] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removalFailure, setRemovalFailure] = useState('');
  const [periodMessage, setPeriodMessage] = useState('');
  const clearRemovalFeedback = () => {
    setRemovalFailure('');
    setPeriodMessage('');
  };
  const [busy, setBusy] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [customerFilter, setCustomerFilter] = useState<Customer | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const [account, setAccount] = useState<Account>(emptyAccount);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [editingPeriod, setEditingPeriod] = useState<string | null>(null);
  const [editingOffer, setEditingOffer] = useState(false);
  const [manageError, setManageError] = useState('');
  const cancelEdit = () => {
    setEditingAccount(null);
    setEditingPeriod(null);
    setEditingOffer(false);
    setManageError('');
  };

  const openSubscriptionDetail = (
    id: string,
    trigger?: HTMLButtonElement | null
  ) => {
    if (trigger) detailTrigger.current = trigger;
    clearRemovalFeedback();
    cancelEdit();
    setDetailPage(0);
    setDetailId(id);
  };

  const detailHeading = useRef<HTMLHeadingElement>(null);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const editorToggle = useRef<HTMLButtonElement>(null);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  const searchField = useRef<HTMLInputElement>(null);

  const restoreFocus = () => requestAnimationFrame(() => editorToggle.current?.focus());
  const closeEditor = () => {
    reset();
    setEditorOpen(false);
    restoreFocus();
  };
  const closeDetail = () => {
    clearRemovalFeedback();
    cancelEdit();
    setDetailId(null);
    requestAnimationFrame(() => {
      if (detailTrigger.current?.isConnected) detailTrigger.current.focus();
      else searchField.current?.focus();
    });
  };

  useEffect(() => {
    if (editorOpen) editorHeading.current?.focus();
  }, [editorOpen]);

  const [detailId, setDetailId] = useState<string | null>(initialDetailId);
  const [detailPage, setDetailPage] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailActiveSubCount, setDetailActiveSubCount] = useState<number | null>(null);
  const [detailError, setDetailError] = useState(false);

  const [lookup, setLookup] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customer, setCustomer] = useState('');
  const [lookupError, setLookupError] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(true);
  const [newCustomer, setNewCustomer] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const customerRequest = useRef<{ signature: string; id: string } | null>(null);

  const [label, setLabel] = useState('');
  const [start, setStart] = useState(today);
  const [months, setMonths] = useState(1);
  const [renew, setRenew] = useState<Row | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [prices, setPrices] = useState<Price[]>([]);
  const [product, setProduct] = useState('');
  const [formula, setFormula] = useState('');
  const [catalogError, setCatalogError] = useState(false);
  const [days, setDays] = useState<number | null>(null);
  const [reviewingCapture, setReviewingCapture] = useState(false);
  const [imported, setImported] = useState(false);
  const [manualEnd, setManualEnd] = useState<string | null>(null);

  const lock = useRef(false);
  const request = useRef<{ signature: string; id: string; period: string } | null>(null);

  // Re-read server dates after midnight, including when the app resumes from sleep.
  useEffect(() => {
    let day = today();
    const checkDay = () => {
      const next = today();
      if (document.visibilityState !== 'visible' || day === next) return;
      day = next;
      reload((v) => v + 1);
    };
    const timer = window.setInterval(checkDay, 60000);
    document.addEventListener('visibilitychange', checkDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', checkDay);
    };
  }, []);

  const owner = async () => {
    const r = await client.rpc('jc_my_role');
    if (r.error || r.data !== 'owner') throw Error('Denied');
  };

  useEffect(() => {
    let live = true;
    setResult(null);
    setError('');
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          await owner();
          const r = await client.rpc('jc_list_subscriptions_v2', {
            p_query: customerSearchTerm(query),
            p_status: status,
            p_offset: sortKey === 'default' ? page * 30 : 0,
            p_customer: customerFilter?.id ?? null,
          });
          if (
            r.error ||
            !r.data ||
            !Array.isArray(r.data.rows) ||
            !Number.isSafeInteger(r.data.count) ||
            typeof r.data.today !== 'string'
          ) {
            throw Error();
          }

          let finalData: Result = r.data as Result;
          if (sortKey !== 'default') {
            let allRows: Row[] = [...finalData.rows];
            if (finalData.count > 30 && finalData.count <= 300) {
              const offsets: number[] = [];
              for (let off = 30; off < finalData.count; off += 30) offsets.push(off);
              const extras = await Promise.all(
                offsets.map((off) =>
                  client.rpc('jc_list_subscriptions_v2', {
                    p_query: customerSearchTerm(query),
                    p_status: status,
                    p_offset: off,
                    p_customer: customerFilter?.id ?? null,
                  })
                )
              );
              for (const extra of extras) {
                if (!extra.error && Array.isArray(extra.data?.rows)) {
                  allRows.push(...(extra.data.rows as Row[]));
                }
              }
            }
            const sorted = sortSubscriptionsV2(allRows, sortKey);
            finalData = {
              ...finalData,
              rows:
                finalData.count <= 300
                  ? sorted.slice(page * 30, page * 30 + 30)
                  : sorted,
            };
          }

          await owner();
          if (live) setResult(finalData);
        } catch {
          if (live) {
            setError(
              'Registre indisponible. Les anciens registres restent accessibles dans le module Abonnements.'
            );
          }
        }
      })();
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [client, query, status, page, rev, customerFilter, sortKey]);

  useEffect(() => {
    let live = true;
    setCustomers([]);
    setLookupError(false);
    if (!editorOpen || newCustomer || renew) {
      setLookupBusy(false);
      return;
    }
    setLookupBusy(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          await owner();
          const r = await client.rpc('jc_find_customers_v2', { p_query: customerSearchTerm(lookup) });
          if (r.error || !Array.isArray(r.data)) throw Error();
          await owner();
          if (live) setCustomers(r.data);
        } catch {
          if (live) setLookupError(true);
        } finally {
          if (live) setLookupBusy(false);
        }
      })();
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [client, lookup, rev, editorOpen, newCustomer, renew]);

  useEffect(() => {
    let live = true;
    setDetail(null);
    setDetailActiveSubCount(null);
    setDetailError(false);
    if (!detailId) return;
    void (async () => {
      try {
        await owner();
        const r = await client.rpc('jc_subscription_detail_v2', {
          p_subscription: detailId,
          p_offset: detailPage * 20,
        });
        if (
          r.error ||
          r.data?.id !== detailId ||
          !Array.isArray(r.data.periods) ||
          !Array.isArray(r.data.events)
        ) {
          throw Error();
        }
        let activeCount: number | null = null;
        if (r.data.customer?.id) {
          const activeRes = await client.rpc('jc_list_subscriptions_v2', {
            p_query: '',
            p_status: 'all',
            p_offset: 0,
            p_customer: r.data.customer.id,
          });
          if (
            !activeRes.error &&
            activeRes.data &&
            typeof (activeRes.data as { count?: unknown }).count === 'number'
          ) {
            activeCount = (activeRes.data as { count: number }).count;
          }
        }
        await owner();
        if (live) {
          setDetail(r.data);
          setDetailActiveSubCount(activeCount);
        }
      } catch {
        if (live) setDetailError(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [client, detailId, detailPage, rev]);

  useEffect(() => {
    if (!editorOpen && !editingOffer) return;
    let live = true;
    setCatalogLoading(true);
    setCatalogError(false);
    void (async () => {
      try {
        await owner();
        const [p, q] = await Promise.all([
          client
            .from('jc_products')
            .select('id,name')
            .eq('active', true)
            .neq('availability', 'unavailable')
            .order('name'),
          client
            .from('jc_prices')
            .select('product_id,duration,months,unit_price')
            .eq('active', true)
            .order('months'),
        ]);
        if (p.error || q.error) throw Error();
        if (live) {
          setProducts(p.data ?? []);
          setPrices(q.data ?? []);
          if (renew?.product_id) {
            const price = (q.data ?? []).find(
              (x) => x.product_id === renew.product_id && x.duration === renew.formula_label
            );
            if (price) {
              setFormula(price.duration);
              const fixed = price.duration.match(/\b(\d+)\s*jours\b/i);
              setDays(fixed ? Number(fixed[1]) : null);
              setMonths(price.months ?? 1);
            }
          }
        }
      } catch {
        if (live) setCatalogError(true);
      } finally {
        if (live) setCatalogLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [client, editorOpen, editingOffer, renew]);

  let end = '';
  try {
    if (manualEnd !== null && !product && !renew) {
      if (start && manualEnd > start && manualEnd <= nextMonth(start, 24)) end = manualEnd;
    } else if (days !== null) {
      const d = new Date(start + 'T00:00:00Z');
      if (d.toISOString().slice(0, 10) !== start) throw Error();
      d.setUTCDate(d.getUTCDate() + days);
      end = d.toISOString().slice(0, 10);
      if (imported && end > nextMonth(start, 24)) end = '';
    } else {
      end = nextMonth(start, months);
    }
  } catch {}

  const chooseFormula = (value: string, productId = product) => {
    setFormula(value);
    const p = products.find((x) => x.id === productId);
    const q = prices.find((x) => x.product_id === productId && x.duration === value);
    if (!p || !q) {
      setLabel('');
      setDays(null);
      return;
    }
    setLabel(p.name + ' — ' + q.duration);
    const fixed = q.duration.match(/\b(\d+)\s*jours\b/i);
    if (fixed) {
      setDays(Number(fixed[1]));
      return;
    }
    setDays(null);
    setMonths(q.months ?? 1);
  };

  const selectedPrice = prices.find((p) => p.product_id === product && p.duration === formula);
  const selectedCustomerObj = customers.find((c) => c.id === customer);
  const catalogueReady = !product || (!catalogLoading && !catalogError && !!selectedPrice);

  const phone = newCustomer ? customerPhoneValue(newPhone) : '';
  const capture = useCaptureReview(client, imported, busy, {
    customer: newCustomer ? '' : customer,
    name: newCustomer ? newName : '',
    phone: phone ?? '',
    product, label, start, end,
  }, (id, query) => {
    setNewCustomer(false);
    setLookup(query);
    setCustomer(id);
  });
  const captureReady = !reviewingCapture && capture.validated &&
    (!imported || newCustomer || (!lookupBusy && !lookupError && !!selectedCustomerObj));

  const run = async (action: () => Promise<void>, success = 'Opération enregistrée.', removal = false) => {
    if (lock.current || !result) return;
    lock.current = true;
    clearRemovalFeedback();
    setBusy(true);
    setNotice('');
    try {
      await owner();
      await action();
      setNotice(success);
      reload((v) => v + 1);
    } catch (err) {
      if (removal) setRemovalFailure(removalError((err as {code?: string})?.code));
      else setNotice('Opération non confirmée. Actualisez et vérifiez avant de réessayer.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const reset = () => {
    setReviewingCapture(false);
    setImported(false);
    setManualEnd(null);
    setProduct('');
    setFormula('');
    setDays(null);
    setNewCustomer(false);
    setNewName('');
    setNewPhone('');
    customerRequest.current = null;
    setRenew(null);
    setAccount(emptyAccount);
    setCustomer('');
    setLookup('');
    setLabel('');
    setStart(today());
    setMonths(1);
    request.current = null;
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !captureReady ||
      phone === null ||
      !end ||
      !catalogueReady ||
      (!renew && (!(newCustomer ? newName.trim() : customer) || !label.trim()))
    ) {
      return;
    }
    void run(async () => {
      let selected = renew?.customer_id ?? customer;
      if (!renew && newCustomer) {
        const sig = JSON.stringify([newName.trim(), phone]);
        if (customerRequest.current?.signature !== sig) {
          customerRequest.current = { signature: sig, id: crypto.randomUUID() };
        }
        const cr = customerRequest.current;
        const x = await client.rpc('jc_create_customer_v2', {
          p_id: cr.id,
          p_name: newName.trim(),
          p_phone: phone || null,
        });
        if (x.error || x.data !== cr.id) throw Error();
        selected = cr.id;
      }
      const signature = JSON.stringify([
        renew?.id,
        renew?.latest_period_id,
        selected,
        label,
        start,
        end,
        product,
        formula,
        selectedPrice?.unit_price,
      ]);
      if (request.current?.signature !== signature) {
        request.current = { signature, id: crypto.randomUUID(), period: crypto.randomUUID() };
      }
      const req = request.current;
      const r = !renew
        ? await client.rpc('jc_create_subscription_v2', {
            p_id: req.id,
            p_period: req.period,
            p_customer: selected,
            p_label: label,
            p_start: start,
            p_end: end,
            p_product: product || null,
            p_duration: product ? formula : null,
            p_expected_price: selectedPrice?.unit_price ?? null,
            p_email: account.email.trim(),
            p_note: account.note.trim(),
          })
        : product && selectedPrice
          ? await client.rpc('jc_save_catalogue_period_v2', {
              p_id: renew.id,
              p_period: req.period,
              p_customer: selected,
              p_product: product,
              p_duration: formula,
              p_expected_price: selectedPrice.unit_price,
              p_start: start,
              p_end: end,
              p_previous: renew.latest_period_id,
            })
          : await client.rpc('jc_renew_manual_v2', {
              p_subscription: renew.id,
              p_previous: renew.latest_period_id,
              p_period: req.period,
              p_start: start,
              p_end: end,
            });
      if (r.error || r.data !== (renew ? req.period : req.id)) throw Error();
      reset();
      setEditorOpen(false);
      restoreFocus();
      setCustomerFilter(null);
      setQuery('');
      setStatus('all');
      setPage(0);
    });
  };

  const manage = (rpc: 'jc_correct_period_v2' | 'jc_edit_account_v2' | 'jc_set_suspended_v2',
    params: Record<string, string | boolean>) => {
    if (!detail) return;
    setManageError('');
    void run(async () => {
      try {
        const { data, error } = await client.rpc(rpc, { p_id: detail.id, ...params });
        if (error || data !== detail.id) {
          if (error?.code === '23P01') throw new Error('overlap');
          if (error?.code === '40001') throw new Error('stale');
          throw new Error();
        }
        cancelEdit();
      } catch (e) {
        setManageError(e instanceof Error && e.message === 'overlap'
          ? 'Ces dates empiètent sur une autre période. Vérifiez les dates de début et de fin.'
          : e instanceof Error && e.message === 'stale'
            ? 'Cette fiche a changé. Fermez-la puis rouvrez-la avant de modifier les données.'
            : 'Modification non confirmée. Rouvrez la fiche pour vérifier les informations.');
        throw e;
      }
    });
  };

  const offerRequest = useRef<{ signature: string; id: string; period: string } | null>(null);
  const changeOffer = (req: OfferChangeRequest) => {
    if (!detail) return;
    const previous = detail.periods.find(p => p.activation_state !== 'cancelled');
    if (!previous || detailPage !== 0) return;
    setManageError('');
    void run(async () => {
      try {
        const signature = JSON.stringify([detail.id, previous.id, req]);
        if (offerRequest.current?.signature !== signature) {
          offerRequest.current = { signature, id: crypto.randomUUID(), period: crypto.randomUUID() };
        }
        const { id: newSubId, period } = offerRequest.current;
        const changed = await client.rpc('jc_change_offer_v2', {
          p_id: detail.id, p_previous: previous.id, p_new_id: newSubId, p_period: period,
          p_label: req.label, p_start: req.start, p_end: req.end,
          p_product: req.productId, p_duration: req.formula, p_expected_price: req.expectedPrice,
        });
        if (changed.error || changed.data !== newSubId) {
          throw new Error(changed.error?.message || 'change_failed');
        }
        offerRequest.current = null;
        cancelEdit();
        setDetailId(newSubId);
        setDetailPage(0);
      } catch (e) {
        const msg = e instanceof Error ? e.message : '';
        setManageError(
          msg.includes('Catalogue price changed')
            ? 'Le tarif catalogue de cette offre vient de changer. Fermez puis rouvrez le formulaire.'
            : msg.includes('Catalogue duration mismatch')
              ? 'La durée ne correspond pas à la formule catalogue choisie.'
              : 'Changement d’offre non confirmé. Vérifiez les informations avant de réessayer.'
        );
        throw e;
      }
    });
  };

  const requestSuspension = (suspend: boolean) => {
    setConfirmRequest({
      title: suspend ? 'Suspendre le suivi ?' : 'Reprendre le suivi ?',
      message: suspend
        ? 'Cet abonnement sortira des échéances dans Manager. Les dates, les rappels déjà importés et l’accès chez le fournisseur restent inchangés.'
        : 'Manager recalculera le statut selon les dates enregistrées. La date de fin ne sera pas décalée.',
      confirmLabel: suspend ? 'Confirmer la suspension' : 'Confirmer la reprise',
      tone: 'primary',
      onConfirm: () => manage('jc_set_suspended_v2', { p_suspended: suspend }),
    });
  };

  const requestArchive = (id: string, titleLabel: string) => {
    setConfirmRequest({
      title: 'Archiver cet abonnement',
      message: `Archiver « ${titleLabel} » ? Cette fiche et ses périodes resteront consultables dans les archives. Le service chez le fournisseur reste inchangé.`,
      confirmLabel: 'Archiver l’abonnement',
      tone: 'danger',
      onConfirm: () =>
        void run(async () => {
          const r = await client.rpc('jc_archive_subscription_v2', { p_id: id });
          if (r.error || r.data !== id) throw Error();
          if (detailId === id) closeDetail();
          if (renew?.id === id) closeEditor();
          setPage(0);
        }),
    });
  };

  function requestRemoval(action: RemovalAction, record: RemovalSubject, name: string, period?: RemovalPeriod) {
    const prompt = removalPrompt(action, record, name, period);
    setConfirmRequest({
      ...prompt,
      tone: ['restore', 'reinstate', 'unarchive'].includes(action) ? 'primary' : 'danger',
      onConfirm: () => run(async () => {
        const {data, error} = await client.rpc('jc_manage_removal_v2', {
          p_id: record.id, p_period: period?.id ?? null, p_action: action, p_state: record.state,
          p_revision: record.period_revision, p_confirm: prompt.confirmationWord ?? null,
        });
        if (error || data !== record.id) throw error ?? Error();
        if (renew?.id === record.id) closeEditor();
        if (period) {
          setDetailPage(0);
          setPeriodMessage(prompt.success);
        } else if (detailId === record.id) closeDetail();
        setPage(0);
      }, prompt.success, true),
    });
  }

  const periodAction = (action: RemovalAction, period: RemovalPeriod) => {
    if (detail) requestRemoval(action, detail, detail.customer.name + ' · ' + detail.label, period);
  };
  const showPeriodActions = detail && ['open','suspended','cancelled'].includes(detail.state) &&
    !editingOffer && !editingAccount && !editingPeriod;

  const requestActivatePeriod = (periodId: string, labelText: string) => {
    setConfirmRequest({
      title: 'Confirmer l’activation du service',
      message: `Le client a-t-il bien reçu son accès à « ${labelText} » ? Cette confirmation met uniquement à jour le suivi dans Manager.`,
      confirmLabel: 'Confirmer l’activation',
      tone: 'primary',
      onConfirm: () =>
        void run(async () => {
          const q = await client.rpc('jc_activate_period_v2', { p_period: periodId });
          if (q.error || q.data !== periodId) throw Error();
        }),
    });
  };

  const prepare = (r: Row) => {
    if (!r.latest_ends_on) return;
    reset();
    setRenew(r);
    setEditorOpen(true);
    if (r.product_id) {
      setProduct(r.product_id);
      chooseFormula(r.formula_label ?? '', r.product_id);
    }
    setStart(r.latest_ends_on > today() ? r.latest_ends_on : today());
  };

  const summaryClient = renew
    ? renew.customer_name
    : newCustomer
      ? newName.trim() || 'Nouveau client à renseigner'
      : selectedCustomerObj?.name || 'À sélectionner';
  const summaryOffer = renew
    ? formula
      ? `${renew.historical_label} (${formula})`
      : renew.historical_label
    : label.trim() || 'À renseigner';
  const summaryDuration = manualEnd !== null && !product ? "Dates choisies" : imported && !months && !days ? "À préciser" : days !== null ? `${days} jours` : `${months} mois`;

  const deadlines = status === 'due_soon' || status === 'expired';
  const quickStatusTabs: { id: string; label: string }[] = [
    { id: 'all', label: 'Tous sauf archivés' },
    { id: 'due_soon', label: 'Sous 7 jours' },
    { id: 'expired', label: 'Expirés' },
    { id: 'pending_activation', label: 'À activer' },
    { id: 'archived', label: 'Archivés' },
    { id: 'trash', label: 'Corbeille' },
  ];

  // Keep the reminder tied to the displayed period, never to a page of history.
  const detailRow = result?.rows.find((row) => row.id === detail?.id);
  const detailReminder = detail && detailRow && result && detail.state === 'open' &&
    detailPage === 0 && detail.periods[0]?.id === detailRow.period_id &&
    detail.periods[0]?.activation_state === 'activated' &&
    subscriptionFollowUp(detailRow, result.today).canRemind;
  const detailWa = detail && detailReminder && detailRow && result
    ? subscriptionWhatsAppLink(detail.customer.phone, detail.customer.name, detail.label,
        detailRow.ends_on, result.today)
    : clientWhatsAppLink(detail?.customer.phone);

  return (
    <section
      className="manager-panel jc-register jc-v2-panel jc-v2-register"
      aria-label="Registre canonique V2"
    >
      <div className="jc-v2-register-head">
        <div>
          <h2>
            {viewMode === 'accounts'
              ? 'Comptes partagés (places)'
              : viewMode === 'calendar'
                ? 'Calendrier des échéances'
                : viewMode === 'followups'
                  ? 'Relances WhatsApp du jour'
                  : 'Registre des abonnements'}
          </h2>
          <p>
            {viewMode === 'accounts'
              ? 'Suivez les places et la validité de chaque compte par service et adresse e-mail.'
              : viewMode === 'calendar'
                ? 'Visualisez jour par jour les renouvellements prévus sur le mois et leur valeur catalogue estimée.'
                : viewMode === 'followups'
                  ? 'Vérifiez les débuts planifiés et les échéances. Vous choisissez quand contacter un client sur WhatsApp.'
                  : 'Après votre échange sur WhatsApp, enregistrez la formule et les dates convenues.'}
          </p>
        </div>
        <div className="manager-line">
          <div
            className="jc-sub-view-switch"
            role="group"
            aria-label="Affichage du registre des abonnements"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
            >
              <List size={14} aria-hidden="true" />
              <span>Liste</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'calendar'}
              onClick={() => setViewMode('calendar')}
            >
              <CalendarDays size={14} aria-hidden="true" />
              <span>Calendrier</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'followups'}
              onClick={() => setViewMode('followups')}
            >
              <MessageCircle size={14} aria-hidden="true" />
              <span>Relances</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'accounts'}
              onClick={() => setViewMode('accounts')}
            >
              <Users size={14} aria-hidden="true" />
              <span>Comptes partagés</span>
            </button>
          </div>
          <button
            type="button"
            disabled={busy || exportingCsv || !result || result.count === 0}
            onClick={() => {
              if (exportingCsv || !result) return;
              setExportingCsv(true);
              setNotice('');
              void (async () => {
                try {
                  await owner();
                  const collected: Row[] = [];
                  const maxRows = 3000;
                  let offset = 0;
                  while (collected.length < maxRows) {
                    const r = await client.rpc('jc_list_subscriptions_v2', {
                      p_query: customerSearchTerm(query),
                      p_status: status,
                      p_offset: offset,
                      p_customer: customerFilter?.id ?? null,
                    });
                    if (r.error || !r.data || !Array.isArray(r.data.rows)) throw Error();
                    const batch = r.data.rows as Row[];
                    collected.push(...batch);
                    if (batch.length < 30 || collected.length >= r.data.count) break;
                    offset += 30;
                  }
                  const sortedForCsv = sortSubscriptionsV2(collected, sortKey);
                  downloadCsvFile(
                    csvExportFilename('abonnements', status),
                    buildSubscriptionsV2Csv(sortedForCsv)
                  );
                  setNotice(
                    `Export CSV prêt (${collected.length} abonnement${collected.length > 1 ? 's' : ''}).`
                  );
                } catch {
                  setNotice('Export CSV non confirmé. Vérifiez la connexion et réessayez.');
                } finally {
                  setExportingCsv(false);
                }
              })();
            }}
            title="Exporter la liste filtrée des abonnements au format CSV (Excel)"
          >
            <Download size={15} aria-hidden="true" />
            <span>{exportingCsv ? 'Export…' : 'Exporter CSV'}</span>
          </button>
          <button
            type="button"
            className="jc-v2-primary"
            ref={editorToggle}
            disabled={busy}
            aria-expanded={editorOpen}
            aria-controls="jc-v2-editor"
            onClick={() => {
              if (editorOpen) {
                closeEditor();
              } else {
                reset();
                setEditorOpen(true);
              }
            }}
          >
            {editorOpen ? <X size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
            <span>{editorOpen ? 'Fermer la saisie' : 'Nouvel abonnement'}</span>
          </button>
        </div>
      </div>

      {/* On-demand creation / renewal editor with live pre-validation summary */}
      <div
        id="jc-v2-editor"
        hidden={!editorOpen}
        className="jc-v2-editor"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) {
            e.preventDefault();
            closeEditor();
          }
        }}
      >
        <form className="manager-form jc-form-structured" id="jc-v2-form" onSubmit={save}>
          <div className="jc-form-header">
            <h3 ref={editorHeading} tabIndex={-1}>
              {renew ? 'Renouveler ' + renew.historical_label : 'Nouvel abonnement'}
            </h3>
            <button type="button" disabled={busy} onClick={closeEditor}>
              <X size={15} aria-hidden="true" />
              <span>Fermer</span>
            </button>
          </div>

          {editorOpen && !renew && !imported && (
            <CaptureImport products={products} prices={prices} busy={busy || catalogLoading}
              onReview={setReviewingCapture} onApply={(data, match) => {
                setNewName(data.name);
                setNewPhone(data.phone);
                setNewCustomer(false);
                setLookup(data.phone || data.name);
                setCustomer('');
                setProduct(match?.product.id || '');
                setFormula('');
                setDays(null);
                setLabel(data.label);
                setStart(data.start);
                setMonths(data.months ?? 0);
                if (match) chooseFormula(match.price.duration, match.product.id);
                else if (data.end || (data.days && data.expectedEnd)) {
                  setManualEnd(data.invalidRange ? '' : data.end || data.expectedEnd);
                } else if (data.days) setDays(data.days);
                setImported(true);
              }} />
          )}
          {!reviewingCapture && <>
          {imported && <p className="jc-form-span-full" role="status">
            Fiche préremplie. Sélectionnez le client trouvé ou cochez « Nouveau client » pour compléter ses coordonnées.
          </p>}
          {renew ? (
            <div className="jc-form-grid">
              <p className="jc-form-span-full">
                <strong>{renew.customer_name}</strong> · Fin de période précédente :{' '}
                <strong>{renew.latest_ends_on}</strong>
              </p>
              <small className="jc-form-span-full">Le compte et les notes sont conservés. Vous pouvez les modifier dans la fiche.</small>
              {renew.product_id && (
                <label className="jc-form-span-full">
                  Formule de renouvellement
                  <select
                    aria-label="Formule de renouvellement"
                    required
                    value={formula}
                    disabled={busy || catalogError || catalogLoading}
                    onChange={(e) => chooseFormula(e.target.value)}
                  >
                    <option value="">Sélectionner</option>
                    {prices
                      .filter((p) => p.product_id === renew.product_id && p.months !== null)
                      .map((p) => (
                        <option key={p.duration} value={p.duration}>
                          {p.duration}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            </div>
          ) : (
            <div className="jc-form-grid">
              <label className="manager-checkbox jc-form-span-full">
                <input
                  type="checkbox"
                  checked={newCustomer}
                  disabled={busy}
                  onChange={(e) => setNewCustomer(e.target.checked)}
                />
                Nouveau client
              </label>

              {newCustomer ? (
                <>
                  <label>
                    Nom du client
                    <input
                      required
                      maxLength={100}
                      value={newName}
                      disabled={busy}
                      placeholder="Nom complet du client"
                      onChange={(e) => setNewName(e.target.value)}
                    />
                  </label>
                  <label>
                    Téléphone (facultatif, format international)
                    <CustomerPhoneInput value={newPhone} onChange={setNewPhone} disabled={busy} />
                  </label>
                </>
              ) : (
                <>
                  <label>
                    Rechercher un client
                    <input
                      value={lookup}
                      maxLength={100}
                      disabled={busy}
                      placeholder="Filtrer par nom…"
                      onChange={(e) => {
                        setLookup(e.target.value);
                        setCustomer('');
                        setCustomers([]);
                        setLookupBusy(true);
                      }}
                    />
                  </label>
                  <label>
                    Client
                    <select
                      id="jc-v2-customer"
                      aria-label="Client"
                      required
                      value={customer}
                      disabled={busy || lookupBusy || lookupError}
                      onChange={(e) => setCustomer(e.target.value)}
                    >
                      <option value="">Sélectionner</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} · {c.phone || 'Sans téléphone'}
                        </option>
                      ))}
                    </select>
                  </label>
                  {lookupError && (
                    <p role="alert" className="jc-form-span-full">
                      Recherche client indisponible.{' '}
                      <button type="button" onClick={() => reload((v) => v + 1)}>
                        Réessayer
                      </button>
                    </p>
                  )}
                  {lookupBusy && (
                    <p role="status" className="jc-form-span-full">
                      Recherche client en cours…
                    </p>
                  )}
                  {!lookupBusy && !lookupError && !customers.length && (
                    <p className="jc-form-span-full">Aucun client correspondant.</p>
                  )}
                </>
              )}

              <AccountFields value={account} onChange={setAccount} busy={busy} part="account" />

              <label>
                Offre du catalogue (facultatif)
                <select
                  id="jc-v2-product"
                  aria-label="Offre du catalogue (facultatif)"
                  value={product}
                  disabled={busy || catalogError}
                  onChange={(e) => {
                    setProduct(e.target.value);
                    setManualEnd(null);
                    setFormula('');
                    setLabel('');
                    setDays(null);
                  }}
                >
                  <option value="">Saisie personnalisée</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>

              {product ? (
                <label>
                  Formule
                  <select
                    id="jc-v2-formula"
                    aria-label="Formule"
                    required
                    value={formula}
                    disabled={busy}
                    onChange={(e) => chooseFormula(e.target.value)}
                  >
                    <option value="">Sélectionner</option>
                    {prices
                      .filter((p) => p.product_id === product && p.months !== null)
                      .map((p) => (
                        <option key={p.duration} value={p.duration}>
                          {p.duration}
                        </option>
                      ))}
                  </select>
                </label>
              ) : (
                <label>
                  Service ou formule
                  <input
                    required
                    maxLength={120}
                    value={label}
                    disabled={busy}
                    placeholder="Ex. Netflix 4K — 1 mois"
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </label>
              )}

              {product && (
                <>
                  <label className="jc-form-span-full">
                    Service ou formule
                    <input
                      required
                      maxLength={120}
                      value={label}
                      disabled
                      onChange={(e) => setLabel(e.target.value)}
                    />
                  </label>
                </>
              )}
              <AccountFields value={account} onChange={setAccount} busy={busy} part="notes" />
              {catalogError && (
                <p role="status" className="jc-form-span-full">
                  Catalogue indisponible, saisie manuelle possible.
                </p>
              )}
            </div>
          )}

          <div className="jc-form-grid">
            <label>
              Date de début
              <input
                type="date"
                required
                value={start}
                min={renew?.latest_ends_on ?? '2000-01-01'}
                max="2100-01-01"
                disabled={busy}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>

            {manualEnd !== null && !product ? (
              <label>
                Fin de validité (non incluse)
                <input type="date" required value={manualEnd} disabled={busy}
                  onChange={e => setManualEnd(e.target.value)} />
                {start && manualEnd && !end && <small role="alert">Choisissez une fin après le début et dans les 24 mois.</small>}
              </label>
            ) : days !== null ? (
              <div className="jc-readonly-field">
                <span>Durée fixe</span>
                <strong>{days} jours</strong>
              </div>
            ) : (
              <label>
                Durée (mois)
                <input
                  type="number"
                  required
                  min={1}
                  max={24}
                  value={imported && !months ? '' : months}
                  disabled={busy || !!product}
                  onChange={(e) => setMonths(Number(e.target.value))}
                />
              </label>
            )}
          </div>

          {imported && !product && <button type="button" className="manager-secondary-action" disabled={busy}
            onClick={() => {
              setDays(null);
              setManualEnd(manualEnd === null ? end : null);
            }}>{manualEnd === null ? 'Choisir la date de fin' : 'Choisir une durée en mois'}</button>}
          {!product && days === null && manualEnd === null && (
            <div className="jc-preset-row" aria-label="Durées rapides">
              {DURATION_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className="jc-preset-btn"
                  aria-pressed={months === m}
                  disabled={busy}
                  onClick={() => setMonths(m)}
                >
                  {m} mois
                </button>
              ))}
            </div>
          )}

          <SupplierExpiryNotice client={client} start={start} end={end} subscriptionId={renew?.id}
            email={renew ? undefined : account.email} product={renew ? undefined : product}
            label={renew ? undefined : label} />
          <SummaryBox
            title="Récapitulatif avant validation"
            items={[
              { label: 'Client', value: summaryClient },
              { label: 'Service / formule', value: summaryOffer },
              { label: 'Début', value: start || '—' },
              { label: 'Durée', value: summaryDuration },
              { label: 'Fin de validité (non incluse)', value: end || '—', strong: true },
            ]}
            note="Après avoir remis l’accès au client, cliquez sur « Activer » pour le confirmer dans Manager."
          />

          {capture.review}
          <div className="manager-line">
            <button
              type="submit"
              className="jc-v2-primary"
              disabled={
                busy ||
                !captureReady ||
                !result ||
                !end ||
                !catalogueReady ||
                (!renew && (!(newCustomer ? newName.trim() : customer) || !label.trim()))
              }
            >
              {renew ? 'Créer la nouvelle période' : 'Enregistrer l’abonnement'}
            </button>
            <button type="button" disabled={busy} onClick={closeEditor}>
              Annuler
            </button>
          </div>
          </>}
        </form>
      </div>

      {removalFailure && !detailId && (
        <FeedbackBanner tone="error" message={removalFailure} onDismiss={clearRemovalFeedback} />
      )}
      {notice && (
        <FeedbackBanner
          tone={notice.includes('non confirmée') ? 'warning' : 'success'}
          message={notice}
          onDismiss={() => setNotice('')}
        />
      )}
      {error && <FeedbackBanner tone="error" message={error} />}

      {viewMode === 'accounts' ? (
        <SharedAccountsView
          client={client}
          revision={rev}
          onOpenSubscription={(id) => openSubscriptionDetail(id)}
        />
      ) : viewMode === 'calendar' ? (
        <RenewalsCalendarView
          client={client}
          revision={rev}
          onOpenSubscription={(id) => openSubscriptionDetail(id)}
        />
      ) : viewMode === 'followups' ? (
        <DailyFollowUpsView
          client={client}
          revision={rev}
          onOpenSubscription={(id) => openSubscriptionDetail(id)}
        />
      ) : (
        <>
          {customerFilter && (
            <div className="jc-active-filter-bar">
              <span>
                Client filtré : <strong>{customerFilter.name}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setCustomerFilter(null);
                  setPage(0);
                }}
              >
                Tous les clients
              </button>
            </div>
          )}

          {import.meta.env.VITE_MANAGER_V2_DASHBOARD === 'true' && (
            <DeviceReminders client={client} today={result?.today} compact visible={deadlines || status === 'planned'} />
          )}

          {/* Quick status tabs + Search & exact Statut de l’abonnement select */}
          <div className={deadlines ? 'jc-quick-filters is-deadlines' : 'jc-quick-filters'}
            role="group" aria-label="Filtres rapides des abonnements">
        {quickStatusTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className="jc-quick-filter-btn"
            data-deadline={t.id === 'due_soon' || t.id === 'expired'}
            aria-pressed={status === t.id}
            onClick={() => {
              setStatus(t.id);
              setPage(0);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="jc-office-toolbar">
        <label>
          <span className="jc-inline-label">
            <Search size={14} aria-hidden="true" />
            Rechercher un abonnement
          </span>
          <input
            ref={searchField}
            value={query}
            maxLength={120}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Client, service, téléphone"
          />
        </label>
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setPage(0);
              searchField.current?.focus();
            }}
          >
            Effacer la recherche
          </button>
        )}
        <label>
          Statut de l’abonnement
          <select
            aria-label="Statut de l’abonnement"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(0);
            }}
          >
            {Object.entries(labels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="jc-inline-label">
            <ArrowUpDown size={14} aria-hidden="true" />
            Trier par
          </span>
          <select
            aria-label="Trier les abonnements"
            value={sortKey}
            onChange={(e) => {
              setSortKey(e.target.value as SubscriptionV2SortKey);
              setPage(0);
            }}
          >
            {SUBSCRIPTION_V2_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={busy} onClick={() => reload((v) => v + 1)}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Actualiser</span>
        </button>
      </div>

      {status === 'trash' && (
        <p className="jc-bin-description">Ouvrez une fiche pour restaurer ou supprimer définitivement ses éléments. La corbeille ne se vide pas automatiquement.</p>
      )}
      {status === 'pending_activation' && (
        <p className="manager-footnote">
          Une fois l’accès remis au client, choisissez « Activer » pour démarrer le suivi des échéances.
          Les dates convenues restent inchangées.
        </p>
      )}

      {!result && !error && <LoadingState label="Chargement du registre…" rows={4} />}

      {result && (
        <>
          <div className="jc-results-meta">
            <p role="status" aria-live="polite">
              <strong>{result.count}</strong> {result.count > 1 ? 'abonnements' : 'abonnement'} ·{' '}
              {new Date(result.today + 'T00:00:00Z').toLocaleDateString('fr-FR', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
              })}
            </p>
          </div>

          {result.rows.length > 0 ? (
            <div className="jc-data-table jc-subscriptions-table">
              <div className="jc-table-head jc-subs-cols" aria-hidden="true">
                <span>Client &amp; offre</span>
                <span>Statut</span>
                <span>Validité</span>
                <span>Formule et source</span>
                <span>Actions</span>
              </div>
              <div className="manager-list jc-table-body">
                {result.rows.map((r) => {
                  const followUp = subscriptionFollowUp(r, result.today);
                  const waLink = followUp.canRemind
                    ? subscriptionWhatsAppLink(r.phone, r.customer_name, r.historical_label,
                        r.ends_on, result.today)
                    : clientWhatsAppLink(r.phone);
                  const canActivate =
                    r.state === 'open' &&
                    r.period_id &&
                    r.activation_state === 'pending' &&
                    r.ends_on &&
                    r.ends_on > result.today;
                  const canRenew =
                    r.state === 'open' &&
                    (r.source === 'manual' || (import.meta.env.VITE_MANAGER_V2_MIGRATION === 'true')) &&
                    (r.latest_activation_state === 'activated' ||
                      ((import.meta.env.VITE_MANAGER_V2_MIGRATION === 'true') &&
                        ['migration', 'legacy_local'].includes(r.source) &&
                        r.latest_activation_state === 'pending' &&
                        !!r.latest_ends_on &&
                        r.latest_ends_on <= result.today));

                  return (
                    <article
                      className={`jc-subscription-card jc-table-row jc-subs-cols${
                        r.status === 'expired' || (r.status === 'due_soon' && !followUp.laterPeriod) ? ' is-attention' : ''
                      }`}
                      key={r.id}
                    >
                      <div className="jc-cell-main">
                        <strong>
                          {r.customer_name} · {r.historical_label}
                        </strong>
                        <span className="jc-cell-sub">
                          {r.phone || 'Téléphone non renseigné'}
                        </span>
                      </div>

                      <div className="jc-cell-status">
                        <StatusBadge
                          tone={followUp.laterPeriod ? 'info' : statusTone(r.status)}
                          className={
                            'jc-status ' +
                            (followUp.laterPeriod ? '' : r.status === 'active'
                              ? 'jc-status-active'
                              : r.status === 'due_soon'
                                ? 'jc-status-due'
                                : r.status === 'expired'
                                  ? 'jc-status-expired'
                                  : '')
                          }
                        >
                          {followUp.laterPeriod ? 'Période prévue' : labels[r.status] ?? r.status}
                        </StatusBadge>
                        {status === 'trash' && r.state !== 'trash' && (
                          <strong>{r.trashed_count} période{r.trashed_count > 1 ? 's supprimées' : ' supprimée'}</strong>
                        )}
                        {followUp.laterPeriod
                          ? <small>Prochaine fin de validité · {r.latest_ends_on}</small>
                          : followUp.caption && <small>{followUp.caption}</small>}
                      </div>

                      <div className="jc-cell-dates">
                        <dl className="jc-subscription-dates">
                          <div>
                            <dt>Début</dt>
                            <dd>{r.starts_on ?? '—'}</dd>
                          </div>
                          <div>
                            <dt>{followUp.laterPeriod ? 'Fin de la période en cours' : 'Fin de validité'}</dt>
                            <dd>{r.ends_on ?? '—'}</dd>
                          </div>
                        </dl>
                      </div>

                      <div className="jc-cell-meta">
                        <span>Source : {sourceLabel(r.source)}</span>
                        {r.displayed_formula_label && <span>{r.displayed_formula_label}</span>}
                        {followUp.laterPeriod && (
                          <strong>
                            Période suivante {r.latest_activation_state === 'pending' ? 'à activer' : 'activée'}
                            {r.formula_label && ' · ' + r.formula_label}
                          </strong>
                        )}
                      </div>

                      <div className="manager-line jc-cell-actions">
                        <button
                          type="button"
                          onClick={(e) => openSubscriptionDetail(r.id, e.currentTarget)}
                        >
                          <Eye size={14} aria-hidden="true" />
                          <span>Consulter la fiche</span>
                        </button>

                        {status !== 'trash' && canActivate && (
                          <button
                            type="button"
                            className="jc-v2-primary"
                            disabled={busy}
                            onClick={() =>
                              requestActivatePeriod(
                                r.period_id!,
                                `${r.customer_name} — ${r.historical_label}`
                              )
                            }
                          >
                            <CheckCircle2 size={14} aria-hidden="true" />
                            <span>Activer</span>
                          </button>
                        )}

                        {status !== 'trash' && canRenew && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => prepare(r)}
                          >
                            <CalendarClock size={14} aria-hidden="true" />
                            <span>{followUp.laterPeriod ? 'Prolonger encore' : 'Renouveler'}</span>
                          </button>
                        )}

                        {status !== 'trash' && r.state !== 'trash' && (
                          <button
                            type="button"
                            className="jc-v2-danger"
                            disabled={busy}
                            onClick={() =>
                              requestRemoval('trash', r, r.customer_name + ' · ' + r.historical_label)
                            }
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            <span>Supprimer l’abonnement</span>
                          </button>
                        )}
                        {r.state === 'trash' && (
                          <button type="button" disabled={busy || !result}
                            onClick={() => requestRemoval('restore', r, r.customer_name + ' · ' + r.historical_label)}>
                            Restaurer l’abonnement
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <EmptyState
              title={
                deadlines && !query && !customerFilter
                  ? status === 'expired'
                    ? 'Aucun abonnement expiré.'
                    : 'Aucune expiration prévue dans les 7 prochains jours.'
                  : 'Aucun abonnement dans cette sélection.'
              }
              description={
                query || customerFilter || status !== 'all'
                  ? 'Modifiez la recherche ou le statut pour afficher d’autres abonnements.'
                  : 'Après votre échange sur WhatsApp, choisissez « Nouvel abonnement ».'
              }
            />
          )}

          {(page > 0 || result.count > 30) && (
            <div className="manager-line jc-pagination-bar">
              <button
                type="button"
                disabled={page === 0 || busy}
                onClick={() => setPage((v) => v - 1)}
              >
                Précédente
              </button>
              <span>Page {page + 1}</span>
              <button
                type="button"
                disabled={(page + 1) * 30 >= result.count || busy}
                onClick={() => setPage((v) => v + 1)}
              >
                Suivante
              </button>
            </div>
          )}
        </>
      )}
        </>
      )}

      {/* Side Drawer for Fiche abonnement V2 (stays inside register section for accessibility & tests) */}
      {detailId && (
        <ManagerDrawer
          ariaLabel="Fiche abonnement V2"
          title="Fiche abonnement et client"
          subtitle={detail ? `${detail.customer.name} — ${detail.label}` : undefined}
          closeLabel="Fermer la fiche"
          headingRef={detailHeading}
          canCloseOnEscape={!confirmRequest}
          onClose={() => { if (!busy) closeDetail(); }}
        >
          {detailError && <FeedbackBanner tone="error" message="Fiche indisponible." />}
          {!detail && !detailError && <LoadingState label="Chargement de la fiche…" rows={3} />}
          {detail && (
            <div className="jc-drawer-stack">
              {removalFailure && <FeedbackBanner tone="error" message={removalFailure} onDismiss={clearRemovalFeedback} />}
              {periodMessage && <FeedbackBanner tone="success" message={periodMessage} onDismiss={clearRemovalFeedback} />}
              {detail.state === 'trash' && (
                <DangerZone title="Abonnement dans la corbeille"
                  description="Une suppression définitive inclut toutes les périodes, même celles déjà dans la corbeille.">
                  <div className="jc-bin-actions">
                    <button type="button" disabled={busy || !result}
                      onClick={() => requestRemoval('restore', detail, detail.customer.name + ' · ' + detail.label)}>Restaurer l’abonnement</button>
                    <button type="button" className="jc-v2-danger" disabled={busy || !result}
                      onClick={() => requestRemoval('purge', detail, detail.customer.name + ' · ' + detail.label)}>Supprimer définitivement l’abonnement</button>
                  </div>
                </DangerZone>
              )}
              {detail.state === 'archived' && (
                <button type="button" disabled={busy || !result}
                  onClick={() => requestRemoval('unarchive', detail, detail.customer.name + ' · ' + detail.label)}>
                  Désarchiver l’abonnement
                </button>
              )}
              {!!detail.trashed_periods?.length && (
                <section className="jc-period-bin" aria-label="Corbeille des périodes">
                  <h4>Périodes supprimées ({detail.trashed_periods.length})</h4>
                  {detail.trashed_periods.map(p => <article key={p.id}>
                    <strong>{p.starts_on} — {p.ends_on}</strong>
                    <small>Avant suppression · {p.trash_from === 'activated' ? 'Activée' : p.trash_from === 'pending' ? 'En attente' : 'Annulée'}</small>
                    {showPeriodActions ? <div className="jc-bin-actions">
                      <button type="button" disabled={busy || !result} onClick={() => periodAction('restore', p)}>Restaurer la période</button>
                      <button type="button" disabled={busy || !result} className="jc-v2-danger"
                        onClick={() => periodAction('purge', p)}>Supprimer définitivement la période</button>
                    </div> : ['trash','archived'].includes(detail.state) && <small>Restaurez ou désarchivez l’abonnement pour gérer cette période.</small>}
                  </article>)}
                </section>
              )}
              <div className="jc-drawer-summary-card">
                <h4>
                  {detail.customer.name} — {detail.label}
                </h4>
                <dl className="jc-kv-list">
                  <div>
                    <dt>Téléphone</dt>
                    <dd>{detail.customer.phone || 'Non renseigné'}</dd>
                  </div>
                  <div>
                    <dt>Abonnements du client</dt>
                    <dd>
                      {detailActiveSubCount !== null ? (
                        <>
                          {detailActiveSubCount} abonnement{detailActiveSubCount > 1 ? 's' : ''} courant
                          {detailActiveSubCount > 1 ? 's' : ''}
                          {detail.customer_subscription_count > detailActiveSubCount && (
                            <span className="jc-v2-muted">
                              {' '}
                              (+ {detail.customer_subscription_count - detailActiveSubCount}{' '}
                              archivé
                              {detail.customer_subscription_count - detailActiveSubCount > 1
                                ? 's'
                                : ''}
                              )
                            </span>
                          )}
                        </>
                      ) : (
                        `${detail.customer_subscription_count} abonnement(s) pour ce client.`
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Compte confié</dt>
                    <dd>{detail.assigned_email || 'Non renseigné'}</dd>
                  </div>
                  <div>
                    <dt>Notes internes</dt>
                    <dd className="jc-pre-wrap">{detail.note || 'Aucune'}</dd>
                  </div>
                </dl>
                {detail.state === 'suspended' && (
                  <p role="status">Suivi suspendu. La date de fin reste inchangée.</p>
                )}
                {editingOffer && (
                  <OfferChangeForm
                    client={client} email={detail.assigned_email}
                    currentLabel={detail.label}
                    defaultStart={
                      detail.periods.find((p) => p.activation_state !== 'cancelled')?.starts_on ??
                      result?.today ??
                      today()
                    }
                    defaultEnd={
                      detail.periods.find((p) => p.activation_state !== 'cancelled')?.ends_on ??
                      nextMonth(result?.today ?? today(), 1)
                    }
                    products={products}
                    prices={prices}
                    catalogLoading={catalogLoading}
                    catalogError={catalogError}
                    busy={busy || !result}
                    onSave={changeOffer}
                    onCancel={cancelEdit}
                  />
                )}
                {editingAccount && (
                  <form className="manager-form" onSubmit={(e) => {
                    e.preventDefault();
                    manage('jc_edit_account_v2', {
                      p_email: editingAccount.email.trim(), p_note: editingAccount.note.trim(),
                      p_old_email: detail.assigned_email, p_old_note: detail.note,
                    });
                  }}>
                    <AccountFields value={editingAccount} onChange={setEditingAccount} busy={busy} />
                    <SupplierExpiryNotice client={client} subscriptionId={detail.id} email={editingAccount.email}
                      start={detail.periods.find(p => p.activation_state !== 'cancelled')?.starts_on ?? ''}
                      end={detail.periods.find(p => p.activation_state !== 'cancelled')?.ends_on ?? ''} />
                    <div className="manager-line">
                      <button type="submit" className="jc-v2-primary" disabled={busy || !result}>Enregistrer les modifications</button>
                      <button type="button" disabled={busy} onClick={cancelEdit}>Annuler</button>
                    </div>
                  </form>
                )}
                {manageError && !editingPeriod && <p role="alert">{manageError}</p>}
                {!editingOffer && !editingAccount && !editingPeriod && (
                  <div className="jc-drawer-suboptions">
                    {(detail.state === 'open' || detail.state === 'suspended') && (
                      <>
                        <div className="jc-drawer-suboption-group">
                          <span className="jc-drawer-suboption-label">Offre</span>
                          {detailPage !== 0 && <small>Revenez aux périodes récentes pour changer d’offre.</small>}
                          <div className="manager-line">
                            <button
                              type="button"
                              disabled={busy || !result || detailPage !== 0 ||
                                !detail.periods.some(p => p.activation_state !== 'cancelled')}
                              onClick={() => {
                                setManageError('');
                                setEditingOffer(true);
                              }}
                            >
                              <Pencil size={14} aria-hidden="true" />
                              <span>Modifier l’offre</span>
                            </button>
                          </div>
                        </div>

                        <div className="jc-drawer-suboption-group">
                          <span className="jc-drawer-suboption-label">Compte et notes</span>
                          <div className="manager-line">
                            <button
                              type="button"
                              disabled={busy || !result}
                              onClick={() => {
                                setManageError('');
                                setEditingAccount({ email: detail.assigned_email, note: detail.note });
                              }}
                            >
                              Modifier le compte et les notes
                            </button>
                          </div>
                        </div>

                        <div className="jc-drawer-suboption-group">
                          <span className="jc-drawer-suboption-label">Suivi</span>
                          <div className="manager-line">
                            <button
                              type="button"
                              disabled={busy || !result}
                              onClick={() => requestSuspension(detail.state === 'open')}
                            >
                              {detail.state === 'open' ? 'Suspendre le suivi' : 'Reprendre le suivi'}
                            </button>
                          </div>
                        </div>
                      </>
                    )}

                    <div className="jc-drawer-suboption-group">
                      <span className="jc-drawer-suboption-label">Client &amp; contact</span>
                      <div className="manager-line">
                        <button
                          type="button"
                          onClick={() => {
                            cancelEdit();
                            setCustomerFilter(detail.customer);
                            setQuery('');
                            setStatus('all');
                            setPage(0);
                            setDetailId(null);
                          }}
                        >
                          Rechercher les abonnements de ce client
                        </button>
                        {detailWa && (
                          <a
                            className="manager-action-link"
                            href={detailWa}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <MessageCircle size={15} aria-hidden="true" />
                            <span>{detailReminder ? 'Rappel WhatsApp' : 'Contacter sur WhatsApp'}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <h4>Historique des périodes ({detail.count})</h4>
                <div className="manager-list">
                  {detail.periods.map((p) => (
                    <article key={p.id}>
                      <div className="jc-period-head">
                        <strong>
                          {p.starts_on} — {p.ends_on}
                        </strong>
                        <StatusBadge
                          tone={
                            p.activation_state === 'activated'
                              ? 'ok'
                              : p.activation_state === 'pending'
                                ? 'warn'
                                : 'danger'
                          }
                        >
                          {p.activation_state === 'activated'
                            ? 'Activée'
                            : p.activation_state === 'pending'
                              ? 'En attente'
                              : 'Annulée'}
                        </StatusBadge>
                      </div>
                      {p.formula_label && <span>Formule d’origine · {p.formula_label}</span>}
                      {editingPeriod === p.id && (
                        <>
                          <DateCorrection client={client} subscriptionId={detail.id} period={p} busy={busy || !result} onCancel={cancelEdit}
                            onSave={(start, end) => manage('jc_correct_period_v2', {
                              p_period: p.id, p_old_start: p.starts_on, p_old_end: p.ends_on,
                              p_start: start, p_end: end,
                            })} />
                          {manageError && <p role="alert">{manageError}</p>}
                        </>
                      )}
                      <div className="manager-line jc-period-actions">
                        {!editingOffer && !editingAccount && !editingPeriod && p.activation_state !== 'cancelled' &&
                          (detail.state === 'open' || detail.state === 'suspended') && (
                            <button type="button" disabled={busy || !result} onClick={() => {
                              setManageError('');
                              setEditingPeriod(p.id);
                            }}>Modifier les dates et la durée</button>
                          )}
                        {(import.meta.env.VITE_MANAGER_V2_DASHBOARD === 'true') &&
                          detail.state === 'open' &&
                          detailPage === 0 && detail.periods.find(item => item.activation_state !== 'cancelled')?.id === p.id &&
                          p.activation_state === 'activated' &&
                          p.ends_on > (result?.today ?? today()) && (
                            <div className="jc-calendar-reminder">
                              <strong>{reminderTitle(detail.customer.name, detail.label, p.formula_label)}</strong>
                              <small>{reminderDay(p.ends_on, result?.today ?? today())}</small>
                              <button
                                type="button"
                                onClick={() => {
                                  const ics = subscriptionCalendar({
                                    id: p.id,
                                    clientName: detail.customer.name,
                                    offer: detail.label,
                                    formula: p.formula_label,
                                    due: p.ends_on,
                                  });
                                  const url = URL.createObjectURL(
                                    new Blob([ics], { type: 'text/calendar;charset=utf-8' })
                                  );
                                  const a = document.createElement('a');
                                  a.href = url;
                                  a.download = calendarFilename(p.ends_on);
                                  a.click();
                                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                                }}
                              >
                                <Download size={14} aria-hidden="true" />
                                <span>Ajouter un rappel au calendrier</span>
                              </button>
                              <small>Ouvrez le nouveau fichier daté dans votre agenda privé. Enregistrez-le uniquement si ce rappel est absent.</small>
                              <CalendarTitleHelp title={reminderTitle(detail.customer.name, detail.label, p.formula_label)} />
                            </div>
                          )}
                        {!editingOffer && !editingAccount && !editingPeriod && detail.state === 'open' &&
                          p.activation_state === 'pending' &&
                          p.ends_on > (result?.today ?? today()) && (
                            <button
                              type="button"
                              className="jc-v2-primary"
                              disabled={busy || !result}
                              onClick={() =>
                                requestActivatePeriod(
                                  p.id,
                                  `${detail.label} (${p.starts_on} — ${p.ends_on})`
                                )
                              }
                            >
                              <CheckCircle2 size={14} aria-hidden="true" />
                              <span>Activer cette période</span>
                            </button>
                          )}
                        {showPeriodActions && <>
                          {p.activation_state !== 'cancelled'
                            ? <button type="button" disabled={busy || !result}
                                onClick={() => periodAction('cancel', p)}>Annuler la période</button>
                            : <button type="button" disabled={busy || !result}
                                onClick={() => periodAction('reinstate', p)}>Rétablir la période</button>}
                          <button type="button" className="jc-v2-danger" disabled={busy || !result}
                            onClick={() => periodAction('trash', p)}>Supprimer la période</button>
                        </>}
                      </div>
                    </article>
                  ))}
                </div>
                <div className="manager-line jc-pagination-bar">
                  <button
                    type="button"
                    disabled={editingOffer || !!editingAccount || !!editingPeriod || busy || detailPage === 0}
                    onClick={() => setDetailPage((v) => v - 1)}
                  >
                    Périodes précédentes
                  </button>
                  <button
                    type="button"
                    disabled={editingOffer || !!editingAccount || !!editingPeriod || busy || (detailPage + 1) * 20 >= detail.count}
                    onClick={() => setDetailPage((v) => v + 1)}
                  >
                    Périodes suivantes
                  </button>
                </div>
              </div>


              <div>
                <h4>20 dernières opérations</h4>
                <div className="manager-list">
                  {detail.events.map((e) => (
                    <article key={e.id}>
                      <strong>{eventLabels[e.kind] ?? e.kind}</strong>
                      <span>
                        {new Date(e.occurred_at).toLocaleString('fr-FR', { timeZone: 'UTC' })} UTC
                      </span>
                    </article>
                  ))}
                </div>
              </div>

              {!editingOffer && !editingAccount && !editingPeriod && detail.state !== 'trash' && (
                <DangerZone
                  title="Retirer l’abonnement"
                  description="L’archivage conserve la fiche dans les archives. La suppression la place dans la corbeille. Ces actions concernent uniquement JC Manager."
                >
                  <div className="jc-bin-actions">
                  {detail.state !== 'archived' && <button
                    type="button"
                    className="jc-v2-danger"
                    disabled={busy}
                    onClick={() =>
                      requestArchive(detail.id, `${detail.customer.name} · ${detail.label}`)
                    }
                  >
                    <span>Archiver cet abonnement</span>
                  </button>}
                  <button type="button" className="jc-v2-danger" disabled={busy || !result}
                    onClick={() => requestRemoval('trash', detail, detail.customer.name + ' · ' + detail.label)}>Supprimer l’abonnement</button>
                  </div>
                </DangerZone>
              )}
            </div>
          )}
        </ManagerDrawer>
      )}

      <ConfirmDialog
        request={confirmRequest}
        busy={busy}
        onClose={() => setConfirmRequest(null)}
      />
    </section>
  );
}
