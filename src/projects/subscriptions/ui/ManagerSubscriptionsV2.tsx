import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Plus,
  RefreshCw,
  CalendarClock,
  MessageCircle,
  Download,
  Wallet,
  CheckCircle2,
  Trash2,
  Eye,
  X,
  Search,
} from 'lucide-react';
import { nextMonth, subscriptionCalendar } from '../domain/localManager';
import { ManagerPeriodFinance } from './ManagerPeriodFinance';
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
import { subscriptionWhatsAppLink } from '../../manager/domain/phase4Helpers';

const labels: Record<string, string> = {
  all: 'Tous sauf archivés',
  draft: 'Brouillon',
  planned: 'Planifié',
  pending_activation: 'Activation en attente',
  active: 'Actif',
  due_soon: 'À renouveler',
  expired: 'Expiré',
  suspended: 'Suspendu',
  cancelled: 'Annulé',
  archived: 'Archivés',
};

const statusTone = (status: string): StatusTone => {
  if (status === 'active') return 'ok';
  if (status === 'due_soon' || status === 'pending_activation') return 'warn';
  if (status === 'expired' || status === 'cancelled') return 'danger';
  if (status === 'planned') return 'info';
  return 'neutral';
};

type Row = {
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
type Detail = {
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
  initialStatus = 'all',
  onDueChange,
}: {
  client: SupabaseClient;
  initialStatus?: string;
  onDueChange?: (selected: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState(Object.hasOwn(labels, initialStatus) ? initialStatus : 'all');
  useEffect(() => {
    onDueChange?.(status === 'due_soon');
  }, [status, onDueChange]);
  const [page, setPage] = useState(0);
  const [rev, reload] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [customerFilter, setCustomerFilter] = useState<Customer | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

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
    setFinancePeriod(null);
    setDetailId(null);
    requestAnimationFrame(() => {
      if (detailTrigger.current?.isConnected) detailTrigger.current.focus();
      else searchField.current?.focus();
    });
  };

  useEffect(() => {
    if (editorOpen) editorHeading.current?.focus();
  }, [editorOpen]);

  const [financePeriod, setFinancePeriod] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailPage, setDetailPage] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null);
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

  const lock = useRef(false);
  const request = useRef<{ signature: string; id: string; period: string } | null>(null);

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
            p_query: query,
            p_status: status,
            p_offset: page * 30,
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
          await owner();
          if (live) setResult(r.data);
        } catch {
          if (live) {
            setError(
              'Registre V2 indisponible. Les anciens registres restent accessibles dans le module Abonnements.'
            );
          }
        }
      })();
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [client, query, status, page, rev, customerFilter]);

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
          const r = await client.rpc('jc_find_customers_v2', { p_query: lookup.trim() });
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
        await owner();
        if (live) setDetail(r.data);
      } catch {
        if (live) setDetailError(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [client, detailId, detailPage, rev]);

  useEffect(() => {
    if (!editorOpen) return;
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
  }, [client, editorOpen, renew]);

  let end = '';
  try {
    if (days !== null) {
      const d = new Date(start + 'T00:00:00Z');
      if (d.toISOString().slice(0, 10) !== start) throw Error();
      d.setUTCDate(d.getUTCDate() + days);
      end = d.toISOString().slice(0, 10);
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

  const run = async (action: () => Promise<void>) => {
    if (lock.current || !result) return;
    lock.current = true;
    setBusy(true);
    setNotice('');
    try {
      await owner();
      await action();
      setNotice('Opération enregistrée.');
      reload((v) => v + 1);
    } catch {
      setNotice('Opération non confirmée. Actualisez et vérifiez avant de réessayer.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const reset = () => {
    setProduct('');
    setFormula('');
    setDays(null);
    setNewCustomer(false);
    setNewName('');
    setNewPhone('');
    customerRequest.current = null;
    setRenew(null);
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
      !end ||
      !catalogueReady ||
      (!renew && (!(newCustomer ? newName.trim() : customer) || !label.trim()))
    ) {
      return;
    }
    void run(async () => {
      let selected = renew?.customer_id ?? customer;
      if (!renew && newCustomer) {
        const sig = JSON.stringify([newName.trim(), newPhone.trim()]);
        if (customerRequest.current?.signature !== sig) {
          customerRequest.current = { signature: sig, id: crypto.randomUUID() };
        }
        const cr = customerRequest.current;
        const x = await client.rpc('jc_create_customer_v2', {
          p_id: cr.id,
          p_name: newName.trim(),
          p_phone: newPhone.trim() || null,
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
      const r =
        product && selectedPrice
          ? await client.rpc('jc_save_catalogue_period_v2', {
              p_id: renew?.id ?? req.id,
              p_period: req.period,
              p_customer: selected,
              p_product: product,
              p_duration: formula,
              p_expected_price: selectedPrice.unit_price,
              p_start: start,
              p_end: end,
              p_previous: renew?.latest_period_id ?? null,
            })
          : renew
            ? await client.rpc('jc_renew_manual_v2', {
                p_subscription: renew.id,
                p_previous: renew.latest_period_id,
                p_period: req.period,
                p_start: start,
                p_end: end,
              })
            : await client.rpc('jc_create_manual_v2', {
                p_id: req.id,
                p_period: req.period,
                p_customer: selected,
                p_label: label,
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

  const requestArchive = (id: string, titleLabel: string) => {
    setConfirmRequest({
      title: 'Archiver cet abonnement',
      message: `Supprimer « ${titleLabel} » du registre courant ? Les périodes et règlements restent conservés dans les archives. Cette action ne résilie pas le service chez le fournisseur.`,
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

  const requestActivatePeriod = (periodId: string, labelText: string) => {
    setConfirmRequest({
      title: 'Confirmer l’activation du service',
      message: `Confirmez-vous que le service « ${labelText} » est réellement disponible et actif pour ce client ?`,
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
  const summaryDuration = days !== null ? `${days} jours` : `${months} mois`;

  const quickStatusTabs: { id: string; label: string }[] = [
    { id: 'all', label: 'Actifs & suivis' },
    { id: 'due_soon', label: 'À renouveler' },
    { id: 'expired', label: 'Expirés' },
    { id: 'pending_activation', label: 'À activer' },
    { id: 'archived', label: 'Archivés' },
  ];

  const detailWa =
    detail && detail.periods[0]
      ? subscriptionWhatsAppLink(
          detail.customer.phone,
          detail.customer.name,
          detail.label,
          detail.periods[0].ends_on
        )
      : detail
        ? subscriptionWhatsAppLink(detail.customer.phone, detail.customer.name, detail.label, null)
        : null;

  return (
    <section
      className="manager-panel jc-register jc-v2-panel jc-v2-register"
      aria-label="Registre canonique V2"
    >
      <div className="jc-v2-register-head">
        <div>
          <h2>Gestion des abonnements V2</h2>
          <p>
            Pilotez les clients, les dates de validité et les renouvellements au quotidien. Les
            règlements restent vérifiés séparément.
          </p>
        </div>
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

          {renew ? (
            <div className="jc-form-grid">
              <p className="jc-form-span-full">
                <strong>{renew.customer_name}</strong> · Fin de période précédente :{' '}
                <strong>{renew.latest_ends_on}</strong>
              </p>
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
                          {p.duration} — {p.unit_price.toLocaleString('fr-FR')} FCFA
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
                    <input
                      type="tel"
                      value={newPhone}
                      maxLength={16}
                      disabled={busy}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="+226…"
                    />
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

              <label>
                Offre du catalogue (facultatif)
                <select
                  id="jc-v2-product"
                  aria-label="Offre du catalogue (facultatif)"
                  value={product}
                  disabled={busy || catalogError}
                  onChange={(e) => {
                    setProduct(e.target.value);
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
                          {p.duration} — {p.unit_price.toLocaleString('fr-FR')} FCFA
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
                  <p className="manager-footnote jc-form-span-full">
                    Formule et tarif de référence conservés dans une version historique. Aucun
                    règlement ni prix convenu n’est déduit.
                  </p>
                </>
              )}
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

            {days !== null ? (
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
                  value={months}
                  disabled={busy || !!product}
                  onChange={(e) => setMonths(Number(e.target.value))}
                />
              </label>
            )}
          </div>

          {!product && days === null && (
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

          <SummaryBox
            title="Récapitulatif avant validation"
            items={[
              { label: 'Client', value: summaryClient },
              { label: 'Service / formule', value: summaryOffer },
              { label: 'Début', value: start || '—' },
              { label: 'Durée', value: summaryDuration },
              { label: 'Fin de validité (non incluse)', value: end || '—', strong: true },
              ...(selectedPrice
                ? [
                    {
                      label: 'Tarif de référence catalogue',
                      value: selectedPrice.unit_price.toLocaleString('fr-FR') + ' FCFA',
                      strong: true,
                    },
                  ]
                : []),
            ]}
            note="La date d’expiration est calculée selon les règles métier en vigueur. Aucun règlement n’est créé automatiquement."
          />

          <div className="manager-line">
            <button
              type="submit"
              className="jc-v2-primary"
              disabled={
                busy ||
                !result ||
                !end ||
                !catalogueReady ||
                (!renew && (!(newCustomer ? newName.trim() : customer) || !label.trim()))
              }
            >
              {renew ? 'Créer la nouvelle période' : 'Enregistrer sans paiement'}
            </button>
            <button type="button" disabled={busy} onClick={closeEditor}>
              Annuler
            </button>
          </div>
        </form>
      </div>

      {notice && (
        <FeedbackBanner
          tone={notice.includes('non confirmée') ? 'warning' : 'success'}
          message={notice}
          onDismiss={() => setNotice('')}
        />
      )}
      {error && <FeedbackBanner tone="error" message={error} />}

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

      {/* Quick status tabs + Search & exact Statut V2 select */}
      <div className="jc-quick-filters" role="group" aria-label="Filtres rapides des abonnements">
        {quickStatusTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className="jc-quick-filter-btn"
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
            Rechercher dans V2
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
          Statut V2
          <select
            aria-label="Statut V2"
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
        <button type="button" disabled={busy} onClick={() => reload((v) => v + 1)}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Actualiser</span>
        </button>
      </div>

      {!result && !error && <LoadingState label="Chargement du registre V2…" rows={4} />}

      {result && (
        <>
          <div className="jc-results-meta">
            <p role="status" aria-live="polite">
              <strong>{result.count}</strong> abonnement(s) · Au {result.today}
            </p>
            <span className="jc-results-hint">
              Tableau sur ordinateur · cartes compactes sur smartphone
            </span>
          </div>

          {result.rows.length > 0 ? (
            <div className="jc-data-table jc-subscriptions-table">
              <div className="jc-table-head jc-subs-cols" aria-hidden="true">
                <span>Client &amp; offre</span>
                <span>Statut</span>
                <span>Validité</span>
                <span>Tarif &amp; source</span>
                <span>Actions</span>
              </div>
              <div className="manager-list jc-table-body">
                {result.rows.map((r) => {
                  const waLink = subscriptionWhatsAppLink(
                    r.phone,
                    r.customer_name,
                    r.historical_label,
                    r.ends_on
                  );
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
                        r.status === 'expired' || r.status === 'due_soon' ? ' is-attention' : ''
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
                          tone={statusTone(r.status)}
                          className={
                            'jc-status ' +
                            (r.status === 'active'
                              ? 'jc-status-active'
                              : r.status === 'due_soon'
                                ? 'jc-status-due'
                                : r.status === 'expired'
                                  ? 'jc-status-expired'
                                  : '')
                          }
                        >
                          {labels[r.status] ?? r.status}
                        </StatusBadge>
                      </div>

                      <div className="jc-cell-dates">
                        <dl className="jc-subscription-dates">
                          <div>
                            <dt>Début</dt>
                            <dd>{r.starts_on ?? '—'}</dd>
                          </div>
                          <div>
                            <dt>Fin de validité</dt>
                            <dd>{r.ends_on ?? '—'}</dd>
                          </div>
                        </dl>
                      </div>

                      <div className="jc-cell-meta">
                        <span>Source : {sourceLabel(r.source)}</span>
                        {r.catalogue_price !== null && r.catalogue_price !== undefined && (
                          <span className="jc-cell-price">
                            Tarif de référence : {r.catalogue_price.toLocaleString('fr-FR')} FCFA ·{' '}
                            {r.displayed_formula_label}
                          </span>
                        )}
                        {r.latest_period_id !== r.period_id && r.latest_catalogue_price != null && (
                          <span>
                            Dernière période prévue : {r.formula_label} ·{' '}
                            {r.latest_catalogue_price.toLocaleString('fr-FR')} FCFA
                          </span>
                        )}
                        <span className="jc-cell-muted">Règlement : non déterminé dans V2</span>
                      </div>

                      <div className="manager-line jc-cell-actions">
                        <button
                          type="button"
                          onClick={(e) => {
                            detailTrigger.current = e.currentTarget;
                            setFinancePeriod(null);
                            setDetailId(r.id);
                            setDetailPage(0);
                          }}
                        >
                          <Eye size={14} aria-hidden="true" />
                          <span>Consulter la fiche</span>
                        </button>

                        {canActivate && (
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

                        {canRenew && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => prepare(r)}
                          >
                            <CalendarClock size={14} aria-hidden="true" />
                            <span>Renouveler</span>
                          </button>
                        )}

                        {waLink && (
                          <a
                            className="jc-row-link-btn"
                            href={waLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Contacter ${r.customer_name} sur WhatsApp`}
                          >
                            <MessageCircle size={14} aria-hidden="true" />
                            <span>WhatsApp</span>
                          </a>
                        )}

                        {r.state !== 'archived' && (
                          <button
                            type="button"
                            className="jc-v2-danger"
                            disabled={busy}
                            onClick={() =>
                              requestArchive(r.id, `${r.customer_name} · ${r.historical_label}`)
                            }
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            <span>Supprimer l’abonnement</span>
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
              title="Aucun abonnement V2 dans cette sélection."
              description="Ajustez les filtres ou créez un nouvel abonnement pour commencer le suivi."
              action={
                <button
                  type="button"
                  className="jc-v2-primary"
                  onClick={() => {
                    reset();
                    setEditorOpen(true);
                  }}
                >
                  <Plus size={15} aria-hidden="true" />
                  <span>Nouvel abonnement</span>
                </button>
              }
            />
          )}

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
          canCloseOnEscape={!financePeriod && !confirmRequest}
          onClose={closeDetail}
        >
          {detailError && <FeedbackBanner tone="error" message="Fiche indisponible." />}
          {!detail && !detailError && <LoadingState label="Chargement de la fiche…" rows={3} />}
          {detail && (
            <div className="jc-drawer-stack">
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
                    <dd>{detail.customer_subscription_count} abonnement(s) V2 pour ce client.</dd>
                  </div>
                  <div>
                    <dt>Compte attribué</dt>
                    <dd>{detail.assigned_email || 'Non renseigné'}</dd>
                  </div>
                  <div>
                    <dt>Notes</dt>
                    <dd>{detail.note || 'Aucune'}</dd>
                  </div>
                </dl>
                <div className="manager-line">
                  <button
                    type="button"
                    onClick={() => {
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
                      <span>Rappel WhatsApp</span>
                    </a>
                  )}
                </div>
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
                      {p.catalogue_price != null && (
                        <span>
                          Formule : {p.formula_label} · version {p.formula_version} · tarif de
                          référence {p.catalogue_price.toLocaleString('fr-FR')} FCFA
                        </span>
                      )}
                      <span>
                        Prix convenu :{' '}
                        {p.agreed_price_xof === null
                          ? 'Non renseigné'
                          : p.agreed_price_xof.toLocaleString('fr-FR') + ' FCFA'}
                      </span>
                      <div className="manager-line">
                        {(import.meta.env.VITE_MANAGER_V2_FINANCE === 'true') && (
                          <button type="button" onClick={() => setFinancePeriod(p.id)}>
                            <Wallet size={14} aria-hidden="true" />
                            <span>Gérer les règlements de cette période</span>
                          </button>
                        )}
                        {(import.meta.env.VITE_MANAGER_V2_DASHBOARD === 'true') &&
                          detail.state === 'open' &&
                          p.activation_state === 'activated' &&
                          p.ends_on > (result?.today ?? today()) && (
                            <button
                              type="button"
                              onClick={() => {
                                const ics = subscriptionCalendar({
                                  id: p.id,
                                  clientId: detail.customer.id,
                                  offer: '',
                                  amount: 0,
                                  paid: 0,
                                  due: p.ends_on,
                                });
                                const url = URL.createObjectURL(
                                  new Blob([ics], { type: 'text/calendar;charset=utf-8' })
                                );
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = 'jc-echeance-' + p.id.slice(0, 8) + '.ics';
                                a.click();
                                setTimeout(() => URL.revokeObjectURL(url), 1000);
                              }}
                            >
                              <Download size={14} aria-hidden="true" />
                              <span>Ajouter un rappel au calendrier</span>
                            </button>
                          )}
                        {detail.state === 'open' &&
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
                      </div>
                    </article>
                  ))}
                </div>
                <div className="manager-line jc-pagination-bar">
                  <button
                    type="button"
                    disabled={detailPage === 0}
                    onClick={() => setDetailPage((v) => v - 1)}
                  >
                    Périodes précédentes
                  </button>
                  <button
                    type="button"
                    disabled={(detailPage + 1) * 20 >= detail.count}
                    onClick={() => setDetailPage((v) => v + 1)}
                  >
                    Périodes suivantes
                  </button>
                </div>
              </div>

              {financePeriod && (import.meta.env.VITE_MANAGER_V2_FINANCE === 'true') && (
                <ManagerPeriodFinance key={financePeriod} client={client} period={financePeriod} />
              )}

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

              {detail.state !== 'archived' && (
                <DangerZone
                  title="Archivage de l’abonnement"
                  description="Retire cet abonnement du registre courant tout en préservant l’historique des périodes et des règlements. Aucune résiliation fournisseur n’est déclenchée."
                >
                  <button
                    type="button"
                    className="jc-v2-danger"
                    disabled={busy}
                    onClick={() =>
                      requestArchive(detail.id, `${detail.customer.name} · ${detail.label}`)
                    }
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>Archiver cet abonnement</span>
                  </button>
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
