import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RefreshCw } from 'lucide-react';
import { formatFCFA } from '../../../data/services';
import { parseFinance, validPeriod, type Expense } from '../domain/finance';
import {
  parseCostReport,
  isUuid,
  validAllocation,
  type CostReport,
} from '../domain/supplierCosts';
import {
  financePeriodRange,
  type FinancePreset,
} from '../../manager/domain/phase4Helpers';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
} from '../../../shared/ui/ManagerPrimitives';

type Order = { id: string; total: number; created_at: string };
type Item = {
  id: string;
  product_name: string;
  duration: string;
  quantity: number;
  line_total: number;
};

const PRESETS: { id: FinancePreset; label: string }[] = [
  { id: 'month', label: 'Ce mois' },
  { id: '30d', label: '30 jours' },
  { id: 'quarter', label: 'Trimestre' },
  { id: 'year', label: 'Année' },
];

export function ManagerSupplierCosts({
  client,
  onDenied,
}: {
  client: SupabaseClient;
  onDenied: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderPage, setOrderPage] = useState(0);
  const [orderCount, setOrderCount] = useState(0);
  const [order, setOrder] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [item, setItem] = useState('');

  const [from, setFrom] = useState(today.slice(0, 7) + '-01');
  const [to, setTo] = useState(today);
  const [expensePage, setExpensePage] = useState(0);
  const [expenseCount, setExpenseCount] = useState(0);
  const [expenses, setExpenses] = useState<Expense[]>([]);

  const [report, setReport] = useState<CostReport | null>(null);
  const [expense, setExpense] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [attest, setAttest] = useState(false);
  const [confirmReason, setConfirmReason] = useState('');

  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'error' | 'info'>('info');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const [orderReady, setOrderReady] = useState(false);
  const [itemReady, setItemReady] = useState(false);
  const [expenseReady, setExpenseReady] = useState(false);
  const [reportReady, setReportReady] = useState(false);

  const alive = useRef(true);
  const lock = useRef(false);
  const pending = useRef<{ key: string; id: string } | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const authorized = async () => {
    const a = await client.rpc('jc_my_role');
    if (a.error || a.data !== 'owner') {
      if (alive.current) onDenied();
      throw Error('Access denied');
    }
  };

  useEffect(() => {
    let active = true;
    setOrderReady(false);
    setOrders([]);
    setOrderCount(0);
    void (async () => {
      try {
        await authorized();
        const q = await client
          .from('jc_orders')
          .select('id,total,created_at', { count: 'exact' })
          .eq('status', 'fulfilled')
          .order('created_at', { ascending: false })
          .order('id')
          .range(orderPage * 30, orderPage * 30 + 29);
        if (
          q.error ||
          q.count === null ||
          q.data.length !== Math.min(30, Math.max(0, q.count - orderPage * 30))
        )
          throw Error();
        await authorized();
        if (active) {
          setOrders(q.data);
          setOrderCount(q.count);
          setOrderReady(true);
        }
      } catch {
        if (active) {
          setMessageTone('error');
          setMessage('Commandes livrées indisponibles.');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [client, orderPage, refresh]);

  useEffect(() => {
    let active = true;
    setItems([]);
    setItemReady(false);
    setItem('');
    if (!isUuid(order)) return;
    void (async () => {
      try {
        await authorized();
        const q = await client
          .from('jc_order_items')
          .select('id,product_name,duration,quantity,line_total', {
            count: 'exact',
          })
          .eq('order_id', order)
          .order('id')
          .limit(50);
        if (q.error || q.count !== q.data.length) throw Error();
        await authorized();
        if (active) {
          setItems(q.data);
          setItemReady(true);
        }
      } catch {
        if (active) {
          setMessageTone('error');
          setMessage('Lignes de commande indisponibles.');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [client, order]);

  useEffect(() => {
    let active = true;
    setExpenses([]);
    setExpenseCount(0);
    setExpenseReady(false);
    if (!validPeriod(from, to, today)) return;
    void (async () => {
      try {
        await authorized();
        const q = await client.rpc('jc_finance_snapshot', {
          p_from: from,
          p_to: to,
          p_offset: expensePage * 30,
        });
        if (q.error) throw Error();
        const s = parseFinance(q.data, from, to, expensePage * 30);
        await authorized();
        if (active) {
          setExpenses(
            s.rows.filter((e) => e.category === 'supplier' && !e.voided_at)
          );
          setExpenseCount(s.count);
          setExpenseReady(true);
        }
      } catch {
        if (active) {
          setMessageTone('error');
          setMessage('Dépenses indisponibles.');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [client, from, to, expensePage, refresh, today]);

  useEffect(() => {
    let active = true;
    setReport(null);
    setReportReady(false);
    setExpense('');
    setAmount('');
    setReason('');
    setAttest(false);
    setConfirmReason('');
    if (!isUuid(item)) return;
    void (async () => {
      try {
        await authorized();
        const q = await client.rpc('jc_supplier_cost_report', { p_item: item });
        if (q.error) throw Error();
        const next = parseCostReport(q.data, item);
        await authorized();
        if (active) {
          setReport(next);
          setReportReady(true);
        }
      } catch {
        if (active) {
          setMessageTone('error');
          setMessage(
            'Module coûts indisponible. Vérifiez la migration ou votre accès.'
          );
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [client, item, refresh]);

  const current = report?.evidence.find((e) => e.expenseId === expense);
  const selectable = expenses.find((e) => e.id === expense);
  const valid =
    reportReady &&
    report?.itemId === item &&
    isUuid(expense) &&
    validAllocation(amount) &&
    Number(amount) !== (current?.amount ?? 0) &&
    reason.trim().length >= 3 &&
    reason.trim().length <= 200 &&
    (Number(amount) === 0
      ? !!current
      : !current?.expenseVoided &&
        !!selectable &&
        Number(amount) <= selectable.amount);

  const chooseExpense = (id: string) => {
    setExpense(id);
    setAmount(
      String(report?.evidence.find((e) => e.expenseId === id)?.amount ?? 0)
    );
    setReason('');
  };

  const applyPreset = (preset: FinancePreset) => {
    const range = financePeriodRange(preset, today);
    setFrom(range.from);
    setTo(range.to);
    setExpensePage(0);
    chooseExpense('');
  };

  const isPresetActive = (preset: FinancePreset) => {
    const range = financePeriodRange(preset, today);
    return range.from === from && range.to === to;
  };

  const mutate = async (name: string, payload: Record<string, unknown>) => {
    if (lock.current || busy) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      await authorized();
      const key = JSON.stringify([name, payload]);
      const id =
        pending.current?.key === key ? pending.current.id : crypto.randomUUID();
      pending.current = { key, id };
      const q = await client.rpc(name, { p_request: id, ...payload });
      if (q.error || q.data !== id) throw Error();
      pending.current = null;
      await authorized();
      if (alive.current) {
        setReport(null);
        setReportReady(false);
        setRefresh((n) => n + 1);
        setMessageTone('success');
        setMessage('Écriture confirmée. Rapport actualisé.');
      }
    } catch {
      if (alive.current) {
        setReport(null);
        setReportReady(false);
        setRefresh((n) => n + 1);
        setMessageTone('error');
        setMessage(
          'Écriture non confirmée. Vérifiez le rapport avant de recommencer.'
        );
      }
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const resetOrder = (n: number) => {
    setOrder('');
    setItem('');
    setOrderPage(n);
    setReport(null);
  };

  return (
    <section
      className="manager-panel jc-supplier-costs"
      aria-label="Coûts fournisseurs et marges"
    >
      <div className="jc-sub-panel-head">
        <div>
          <h3>Coûts fournisseurs et marges</h3>
          <p className="manager-footnote">
            Lignes de commandes livrées uniquement. Sélectionnez une dépense
            fournisseur réglée, puis son montant affecté à cette vente. La marge
            n’est affichée qu’après confirmation des coûts directs complets.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setMessage('');
            setReport(null);
            setRefresh((n) => n + 1);
          }}
        >
          <RefreshCw size={15} aria-hidden="true" />
          Actualiser les coûts
        </button>
      </div>

      <div className="manager-form jc-form-structured">
        <div className="jc-form-grid">
          <label>
            <span id="cost-order-label">1. Commande livrée</span>
            <select
              aria-labelledby="cost-order-label"
              disabled={busy || !orderReady}
              value={order}
              onChange={(e) => {
                setOrder(e.target.value);
                setItem('');
                setReport(null);
              }}
            >
              <option value="">Choisir une commande</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.id.slice(0, 8)} · {o.created_at.slice(0, 10)} ·{' '}
                  {formatFCFA(o.total)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span id="cost-item-label">2. Ligne de vente</span>
            <select
              aria-labelledby="cost-item-label"
              disabled={busy || !itemReady}
              value={item}
              onChange={(e) => {
                setItem(e.target.value);
                setReport(null);
              }}
            >
              <option value="">Choisir une ligne</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.product_name} · {i.duration} × {i.quantity} ·{' '}
                  {formatFCFA(i.line_total)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="manager-line jc-pagination">
          <button
            type="button"
            disabled={busy || orderPage === 0}
            onClick={() => resetOrder(orderPage - 1)}
          >
            Commandes précédentes
          </button>
          <span>
            Page {orderPage + 1} · {orderCount} commandes livrées
          </span>
          <button
            type="button"
            disabled={busy || (orderPage + 1) * 30 >= orderCount}
            onClick={() => resetOrder(orderPage + 1)}
          >
            Commandes suivantes
          </button>
        </div>
      </div>

      {message && (
        <FeedbackBanner
          tone={messageTone}
          message={message}
          onDismiss={() => setMessage('')}
        />
      )}

      {item && !reportReady && (
        <LoadingState label="Chargement du rapport de coûts…" rows={2} />
      )}

      {reportReady && report && report.itemId === item && (
        <div className="jc-cost-report-body">
          <div className="jc-sub-panel-head">
            <h4>
              {report.productName} · {report.duration}
            </h4>
            <StatusBadge tone={report.complete ? 'ok' : 'warn'}>
              {report.complete
                ? 'Coûts directs confirmés'
                : 'En attente de confirmation'}
            </StatusBadge>
          </div>

          <div className="manager-grid">
            <article className="manager-card">
              <p>Vente historique</p>
              <strong>{formatFCFA(report.revenue)}</strong>
            </article>
            <article className="manager-card">
              <p>Coûts affectés valides</p>
              <strong>{formatFCFA(report.allocatedCost)}</strong>
            </article>
            <article className="manager-card jc-kpi-accent-ok">
              <p>Marge brute confirmée</p>
              <strong>
                {report.grossMargin === null
                  ? 'Non confirmée'
                  : formatFCFA(report.grossMargin)}
              </strong>
            </article>
          </div>

          {report.invalidAllocations > 0 && (
            <FeedbackBanner
              tone="error"
              message="Une dépense neutralisée est encore affectée. Retirez cette affectation (montant 0) avant de confirmer les coûts."
            />
          )}

          <h4>Affectations existantes ({report.evidence.length})</h4>
          {report.evidence.length === 0 ? (
            <EmptyState
              title="Aucune dépense fournisseur affectée"
              description="Sélectionnez une dépense fournisseur ci-dessous pour l’affecter à cette vente."
            />
          ) : (
            <div className="manager-list">
              {report.evidence.map((e) => (
                <article key={e.expenseId} className="jc-cost-evidence-card">
                  <div className="jc-offer-added-head">
                    <div>
                      <strong>
                        {formatFCFA(e.amount)} · Révision {e.revision}
                      </strong>
                      <span>Dépense {e.expenseId.slice(0, 8)}</span>
                    </div>
                    <StatusBadge tone={e.expenseVoided ? 'danger' : 'ok'}>
                      {e.expenseVoided ? 'Neutralisée' : 'Valide'}
                    </StatusBadge>
                  </div>
                  <div className="manager-line">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => chooseExpense(e.expenseId)}
                    >
                      Modifier cette affectation
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          <h4>3. Choisir une dépense fournisseur</h4>
          <div
            className="jc-period-presets"
            role="group"
            aria-label="Périodes des dépenses fournisseurs"
          >
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={isPresetActive(p.id)}
                disabled={busy}
                onClick={() => applyPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="manager-filterbar">
            <label>
              Du (coûts)
              <input
                type="date"
                value={from}
                disabled={busy}
                max={to}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setExpensePage(0);
                  chooseExpense('');
                }}
              />
            </label>
            <label>
              Au (coûts)
              <input
                type="date"
                value={to}
                disabled={busy}
                max={today}
                min={from}
                onChange={(e) => {
                  setTo(e.target.value);
                  setExpensePage(0);
                  chooseExpense('');
                }}
              />
            </label>
          </div>

          <p className="manager-footnote">
            Seules les dépenses fournisseurs valides sont proposées. Une
            affectation ancienne peut être retirée en saisissant 0.
          </p>

          <div className="manager-line jc-pagination">
            <button
              type="button"
              disabled={busy || expensePage === 0}
              onClick={() => {
                setExpensePage((n) => n - 1);
                chooseExpense('');
              }}
            >
              Dépenses précédentes
            </button>
            <span>Page {expensePage + 1}</span>
            <button
              type="button"
              disabled={busy || (expensePage + 1) * 30 >= expenseCount}
              onClick={() => {
                setExpensePage((n) => n + 1);
                chooseExpense('');
              }}
            >
              Dépenses suivantes
            </button>
          </div>

          <form
            className="manager-form jc-form-structured"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid)
                void mutate('jc_allocate_supplier_cost', {
                  p_expense: expense,
                  p_item: item,
                  p_expected_revision: current?.revision ?? 0,
                  p_amount: Number(amount),
                  p_reason: reason.trim(),
                });
            }}
          >
            <div className="jc-form-grid">
              <label>
                <span id="cost-expense-label">Dépense fournisseur</span>
                <select
                  aria-labelledby="cost-expense-label"
                  disabled={busy || !expenseReady}
                  value={expense}
                  onChange={(e) => chooseExpense(e.target.value)}
                >
                  <option value="">Choisir une dépense</option>
                  {expenses.map((e) => (
                    <option value={e.id} key={e.id}>
                      {e.reference} · {e.description} · {formatFCFA(e.amount)}
                    </option>
                  ))}
                  {current && !selectable && (
                    <option value={current.expenseId}>
                      Affectation existante {current.expenseId.slice(0, 8)}
                    </option>
                  )}
                </select>
              </label>
              <label>
                Montant affecté (FCFA)
                <input
                  inputMode="numeric"
                  maxLength={10}
                  value={amount}
                  disabled={busy}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            </div>
            <label>
              Motif d’affectation
              <input
                maxLength={200}
                value={reason}
                disabled={busy}
                placeholder="Ex. Quote-part abonnement mensuel fournisseur"
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <div className="manager-line">
              <button
                type="submit"
                className="jc-v2-primary"
                disabled={busy || !valid}
              >
                Enregistrer l’affectation
              </button>
            </div>
          </form>

          <form
            className="manager-form jc-form-structured"
            onSubmit={(e) => {
              e.preventDefault();
              if (
                attest &&
                confirmReason.trim().length >= 3 &&
                report.allocatedCost > 0 &&
                !report.invalidAllocations &&
                !report.complete
              )
                void mutate('jc_confirm_supplier_cost', {
                  p_item: item,
                  p_expected: report.evidence,
                  p_reason: confirmReason.trim(),
                });
            }}
          >
            <h4>4. Confirmation des coûts directs</h4>
            <label className="manager-checkbox">
              <input
                type="checkbox"
                disabled={busy || report.complete}
                checked={attest}
                onChange={(e) => setAttest(e.target.checked)}
              />
              Tous les coûts directs de cette ligne ont été vérifiés et
              affectés.
            </label>
            <label>
              Motif de confirmation
              <input
                maxLength={200}
                value={confirmReason}
                disabled={busy || report.complete}
                placeholder="Ex. Facture fournisseur vérifiée"
                onChange={(e) => setConfirmReason(e.target.value)}
              />
            </label>
            <div className="manager-line">
              <button
                type="submit"
                className="jc-v2-primary"
                disabled={
                  busy ||
                  !attest ||
                  confirmReason.trim().length < 3 ||
                  report.allocatedCost <= 0 ||
                  report.invalidAllocations > 0 ||
                  report.complete
                }
              >
                Confirmer les coûts complets
              </button>
            </div>
          </form>

          <p className="manager-footnote">
            Marge brute directe, hors charges indirectes et fiscalité. Actualisez
            après tout changement de dépense. Une vente à coût nul n’est pas
            attestable dans cette version.
          </p>
        </div>
      )}
    </section>
  );
}
