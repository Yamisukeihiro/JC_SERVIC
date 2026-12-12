import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Download, Plus, RefreshCw, X } from 'lucide-react';
import { formatFCFA } from '../../../data/services';
import {
  expenseCategories,
  validPeriod,
  validExpenseAmount,
  parseFinance,
  type ExpenseCategory,
  type FinanceSnapshot,
} from '../domain/finance';
import {
  collectFinanceJournal,
  expenseBreakdown,
  MAX_FINANCE_EXPORT_ROWS,
} from '../domain/financeFullJournal';
import {
  buildFinanceExport,
  buildCompleteFinanceExport,
  type FinanceExportKind,
} from '../domain/financeExport';
import {
  financePeriodRange,
  summarizeExpenseShare,
  type FinancePreset,
} from '../../manager/domain/phase4Helpers';
import { ManagerProfitability } from './ManagerProfitability';
import { ManagerSupplierCosts } from './ManagerSupplierCosts';
import {
  DangerZone,
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
  SummaryBox,
} from '../../../shared/ui/ManagerPrimitives';

const PRESETS: { id: FinancePreset; label: string }[] = [
  { id: 'month', label: 'Ce mois' },
  { id: '30d', label: '30 jours' },
  { id: 'quarter', label: 'Trimestre' },
  { id: 'year', label: 'Année' },
];

export function ManagerFinance({
  client,
  onDenied,
}: {
  client: SupabaseClient;
  onDenied: () => void;
}) {
  const [financeView, setFinanceView] = useState<'cash' | 'costs' | 'profit'>('cash');
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(today.slice(0, 7) + '-01');
  const [to, setTo] = useState(today);
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [snapshot, setSnapshot] = useState<FinanceSnapshot | null>(null);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'error' | 'info'>('info');
  const [showExpenseForm, setShowExpenseForm] = useState(false);

  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('supplier');
  const [paidOn, setPaidOn] = useState(today);
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [verified, setVerified] = useState(false);

  const [breakdown, setBreakdown] = useState<
    ReturnType<typeof expenseBreakdown> | null
  >(null);
  useEffect(() => setBreakdown(null), [from, to, refresh]);

  const [correction, setCorrection] = useState('');
  const [reason, setReason] = useState('');

  const lock = useRef(false);
  const alive = useRef(true);
  const pending = useRef<{ signature: string; id: string } | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setSnapshot(null);
    setBusy(true);
    if (!validPeriod(from, to, today)) {
      setBusy(false);
      return;
    }
    void (async () => {
      try {
        const role = await client.rpc('jc_my_role');
        if (role.error || role.data !== 'owner') {
          if (active) onDenied();
          return;
        }
        const r = await client.rpc('jc_finance_snapshot', {
          p_from: from,
          p_to: to,
          p_offset: page * 30,
        });
        if (r.error) throw Error();
        const check = await client.rpc('jc_my_role');
        if (check.error || check.data !== 'owner') {
          if (active) onDenied();
          return;
        }
        const next = parseFinance(r.data, from, to, page * 30);
        if (active) setSnapshot(next);
      } catch {
        if (active) {
          setMessageTone('error');
          setMessage(
            'Données financières indisponibles. Actualisez pour réessayer.'
          );
        }
      } finally {
        if (active) setBusy(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [client, from, to, page, refresh, today]);

  const applyPreset = (preset: FinancePreset) => {
    const range = financePeriodRange(preset, today);
    setFrom(range.from);
    setTo(range.to);
    setPage(0);
    setCorrection('');
  };

  const isPresetActive = (preset: FinancePreset) => {
    const range = financePeriodRange(preset, today);
    return range.from === from && range.to === to;
  };

  const run = async (action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    setMessage('');
    try {
      const role = await client.rpc('jc_my_role');
      if (role.error || role.data !== 'owner') {
        if (alive.current) onDenied();
        return;
      }
      await action();
      if (alive.current) {
        setPage(0);
        setRefresh((n) => n + 1);
      }
    } catch {
      if (alive.current) {
        setMessageTone('error');
        setMessage(
          'Écriture non confirmée. Actualisez et vérifiez la référence avant une nouvelle saisie.'
        );
      }
    } finally {
      lock.current = false;
      if (alive.current) setSaving(false);
    }
  };

  const exportCsv = async (kind: FinanceExportKind) => {
    if (
      lock.current ||
      busy ||
      saving ||
      !snapshot ||
      snapshot.from !== from ||
      snapshot.to !== to
    )
      return;
    lock.current = true;
    setSaving(true);
    setMessage('');
    try {
      const role = await client.rpc('jc_my_role');
      if (role.error || role.data !== 'owner') {
        if (alive.current) onDenied();
        return;
      }
      if (!alive.current) return;
      let file;
      if (kind === 'summary')
        file = buildFinanceExport('summary', snapshot, page * 30);
      else {
        const full = await collectFinanceJournal(
          async (offset) => {
            const r = await client.rpc('jc_finance_snapshot', {
              p_from: from,
              p_to: to,
              p_offset: offset,
            });
            if (r.error) throw Error('Lecture indisponible');
            return r.data;
          },
          from,
          to,
          () => alive.current
        );
        const check = await client.rpc('jc_my_role');
        if (check.error || check.data !== 'owner') {
          if (alive.current) onDenied();
          return;
        }
        if (!alive.current) return;
        file = buildCompleteFinanceExport(kind, full);
        setBreakdown(expenseBreakdown(full));
      }
      if (!alive.current) return;
      const url = URL.createObjectURL(
        new Blob([file.content], { type: 'text/csv;charset=utf-8' })
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = file.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessageTone('success');
      setMessage(
        'Export préparé sur cet appareil. Conservez les données financières dans un espace privé.'
      );
    } catch {
      if (alive.current) {
        setMessageTone('error');
        setMessage(
          'Export indisponible ou données modifiées. Réduisez la période ou actualisez et réessayez.'
        );
      }
    } finally {
      lock.current = false;
      if (alive.current) setSaving(false);
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !verified ||
      !validExpenseAmount(amount) ||
      !validPeriod(paidOn, paidOn, today) ||
      description.trim().length < 3 ||
      reference.trim().length < 3
    )
      return;
    const payload = {
      p_amount: Number(amount),
      p_category: category,
      p_paid_on: paidOn,
      p_description: description.trim(),
      p_reference: reference.trim(),
    };
    void run(async () => {
      const signature = JSON.stringify(payload);
      const id =
        pending.current?.signature === signature
          ? pending.current.id
          : crypto.randomUUID();
      pending.current = { signature, id };
      const r = await client.rpc('jc_record_expense', {
        p_request: id,
        ...payload,
      });
      if (r.error || r.data !== id) throw Error();
      pending.current = null;
      if (alive.current) {
        setAmount('');
        setDescription('');
        setReference('');
        setVerified(false);
        setShowExpenseForm(false);
        setMessageTone('success');
        setMessage('Dépense enregistrée. Aucun transfert déclenché.');
      }
    });
  };

  const voidExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!correction || reason.trim().length < 3) return;
    void run(async () => {
      const r = await client.rpc('jc_void_expense', {
        p_id: correction,
        p_reason: reason.trim(),
      });
      if (r.error || r.data !== correction) throw Error();
      if (alive.current) {
        setCorrection('');
        setReason('');
        setMessageTone('success');
        setMessage(
          'Écriture neutralisée, historique conservé. Aucun remboursement déclenché.'
        );
      }
    });
  };

  const breakdownTotal = breakdown
    ? breakdown.reduce((sum, item) => sum + item.amount, 0)
    : 0;
  const expenseValid =
    verified &&
    validExpenseAmount(amount) &&
    validPeriod(paidOn, paidOn, today) &&
    description.trim().length >= 3 &&
    reference.trim().length >= 3;

  return (
    <section className="manager-operations">
      <div className="manager-workspace">
        <nav className="manager-tabs" aria-label="Vues Finance">
          <button
            type="button"
            aria-pressed={financeView === 'cash'}
            disabled={saving}
            onClick={() => setFinanceView('cash')}
          >
            Trésorerie
          </button>
          <button
            type="button"
            aria-pressed={financeView === 'costs'}
            disabled={saving}
            onClick={() => setFinanceView('costs')}
          >
            Coûts et marges
          </button>
          <button
            type="button"
            aria-pressed={financeView === 'profit'}
            disabled={saving}
            onClick={() => setFinanceView('profit')}
          >
            Rentabilité
          </button>
        </nav>

        {financeView === 'profit' ? (
          <ManagerProfitability client={client} onDenied={onDenied} />
        ) : financeView === 'costs' ? (
          <ManagerSupplierCosts client={client} onDenied={onDenied} />
        ) : (
          <div className="jc-finance-cash">
            <div className="jc-sub-panel-head">
              <div>
                <h2>Finance · Trésorerie</h2>
                <p className="manager-footnote">
                  Encaissements vérifiés selon leur date de vérification UTC,
                  dépenses effectivement réglées selon leur date de paiement. Le
                  mouvement net n’est ni le solde bancaire ni le bénéfice
                  comptable.
                </p>
              </div>
              <button
                type="button"
                className={showExpenseForm ? undefined : 'jc-v2-primary'}
                disabled={saving}
                onClick={() => setShowExpenseForm((v) => !v)}
              >
                {showExpenseForm ? (
                  <>
                    <X size={15} aria-hidden="true" />
                    Fermer le formulaire
                  </>
                ) : (
                  <>
                    <Plus size={15} aria-hidden="true" />
                    Enregistrer une dépense
                  </>
                )}
              </button>
            </div>

            {showExpenseForm && (
              <form
                className="manager-form jc-form-structured jc-collapsible-form"
                onSubmit={save}
              >
                <h3>Enregistrer une dépense réglée</h3>
                <div className="jc-form-grid">
                  <label>
                    Montant (FCFA)
                    <input
                      required
                      inputMode="numeric"
                      value={amount}
                      maxLength={10}
                      placeholder="Ex. 25000"
                      disabled={saving}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        setVerified(false);
                      }}
                    />
                  </label>
                  <label>
                    <span id="manager-expense-category-label">Catégorie</span>
                    <select
                      aria-labelledby="manager-expense-category-label"
                      value={category}
                      disabled={saving}
                      onChange={(e) => {
                        setCategory(e.target.value as ExpenseCategory);
                        setVerified(false);
                      }}
                    >
                      {Object.entries(expenseCategories).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Date du règlement
                    <input
                      required
                      type="date"
                      value={paidOn}
                      max={today}
                      disabled={saving}
                      onChange={(e) => {
                        setPaidOn(e.target.value);
                        setVerified(false);
                      }}
                    />
                  </label>
                  <label>
                    Référence unique du justificatif
                    <input
                      required
                      minLength={3}
                      maxLength={120}
                      value={reference}
                      placeholder="Ex. WAVE-2026-0412"
                      disabled={saving}
                      onChange={(e) => {
                        setReference(e.target.value);
                        setVerified(false);
                      }}
                    />
                  </label>
                </div>

                <label>
                  Libellé
                  <input
                    required
                    minLength={3}
                    maxLength={200}
                    value={description}
                    placeholder="Ex. Renouvellement fournisseur Netflix"
                    disabled={saving}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      setVerified(false);
                    }}
                  />
                </label>

                {validExpenseAmount(amount) && (
                  <SummaryBox
                    title="Récapitulatif de la dépense"
                    items={[
                      {
                        label: 'Montant',
                        value: formatFCFA(Number(amount)),
                        strong: true,
                      },
                      { label: 'Catégorie', value: expenseCategories[category] },
                      { label: 'Date de règlement', value: paidOn },
                      { label: 'Référence', value: reference.trim() || '—' },
                    ]}
                  />
                )}

                <label className="manager-checkbox">
                  <input
                    type="checkbox"
                    checked={verified}
                    disabled={saving}
                    onChange={(e) => setVerified(e.target.checked)}
                  />
                  J’ai vérifié que cette dépense a réellement été réglée.
                </label>

                <div className="manager-line">
                  <button
                    type="submit"
                    className="jc-v2-primary"
                    disabled={saving || !expenseValid}
                  >
                    Enregistrer la dépense
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setShowExpenseForm(false)}
                  >
                    Annuler
                  </button>
                </div>
              </form>
            )}

            <div className="jc-period-presets" role="group" aria-label="Périodes rapides">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={isPresetActive(p.id)}
                  disabled={saving}
                  onClick={() => applyPreset(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="manager-filterbar">
              <label>
                Du
                <input
                  type="date"
                  value={from}
                  max={to}
                  disabled={saving}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    setPage(0);
                    setCorrection('');
                  }}
                />
              </label>
              <label>
                Au
                <input
                  type="date"
                  value={to}
                  min={from}
                  max={today}
                  disabled={saving}
                  onChange={(e) => {
                    setTo(e.target.value);
                    setPage(0);
                    setCorrection('');
                  }}
                />
              </label>
              <button
                type="button"
                disabled={busy || saving}
                onClick={() => setRefresh((n) => n + 1)}
              >
                <RefreshCw size={15} aria-hidden="true" />
                Actualiser
              </button>
            </div>

            {message && (
              <FeedbackBanner
                tone={messageTone}
                message={message}
                onDismiss={() => setMessage('')}
              />
            )}

            {!validPeriod(from, to, today) ? (
              <FeedbackBanner
                tone="error"
                message="Choisissez une période de 366 jours maximum, jusqu’à aujourd’hui."
              />
            ) : busy ? (
              <LoadingState label="Chargement des mouvements financiers…" rows={3} />
            ) : snapshot && snapshot.from === from && snapshot.to === to ? (
              <>
                <div className="manager-grid">
                  <article className="manager-card jc-kpi-accent-ok">
                    <p>Encaissements vérifiés</p>
                    <strong>{formatFCFA(snapshot.received)}</strong>
                  </article>
                  <article className="manager-card jc-kpi-accent-warn">
                    <p>Dépenses réglées</p>
                    <strong>{formatFCFA(snapshot.spent)}</strong>
                  </article>
                  <article className="manager-card">
                    <p>Mouvement net</p>
                    <strong>{formatFCFA(snapshot.net)}</strong>
                  </article>
                </div>

                <div className="manager-panel jc-finance-exports">
                  <h3>Exports financiers (CSV)</h3>
                  <p className="manager-footnote">
                    Synthèse de toute la période et journal complet jusqu’à{' '}
                    {MAX_FINANCE_EXPORT_ROWS.toLocaleString('fr-FR')} écritures.
                    Les écritures neutralisées restent dans l’historique. Le
                    journal est vérifié par deux lectures ; si les données
                    changent, l’export est refusé.
                  </p>
                  <div className="manager-line">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void exportCsv('summary')}
                    >
                      <Download size={14} aria-hidden="true" />
                      Exporter la synthèse CSV
                    </button>
                    <button
                      type="button"
                      disabled={saving || snapshot.count > MAX_FINANCE_EXPORT_ROWS}
                      onClick={() => void exportCsv('journal')}
                    >
                      <Download size={14} aria-hidden="true" />
                      Exporter le journal complet CSV
                    </button>
                    <button
                      type="button"
                      disabled={saving || snapshot.count > MAX_FINANCE_EXPORT_ROWS}
                      onClick={() => void exportCsv('categories')}
                    >
                      <Download size={14} aria-hidden="true" />
                      Exporter les dépenses par catégorie
                    </button>
                  </div>
                </div>

                {breakdown && (
                  <div className="manager-panel jc-finance-breakdown">
                    <h3>Dépenses par catégorie · période exportée</h3>
                    <div className="jc-breakdown-list">
                      {breakdown.map((c) => {
                        const share = summarizeExpenseShare(
                          c.amount,
                          breakdownTotal
                        );
                        return (
                          <article className="jc-breakdown-item" key={c.category}>
                            <div className="jc-breakdown-row">
                              <strong>{c.label}</strong>
                              <span className="jc-num">
                                <strong>{formatFCFA(c.amount)}</strong>
                                {share !== null && ` (${share} %)`}
                              </span>
                            </div>
                            <div className="jc-share-track" aria-hidden="true">
                              <div
                                className="jc-share-bar"
                                style={{ width: `${share ?? 0}%` }}
                              />
                            </div>
                            <small>{c.count} écriture(s)</small>
                          </article>
                        );
                      })}
                    </div>
                    <p className="manager-footnote">
                      Les dépenses fournisseurs réglées ne sont pas encore
                      affectées aux ventes. Aucun bénéfice ni marge comptable
                      n’est calculé.
                    </p>
                  </div>
                )}

                <div className="jc-finance-journal">
                  <h3>Journal des dépenses ({snapshot.count})</h3>

                  {!snapshot.rows.length ? (
                    <EmptyState
                      title="Aucune dépense sur cette période"
                      description="Cliquez sur « Enregistrer une dépense » pour consigner un règlement fournisseur ou de fonctionnement."
                    />
                  ) : (
                    <div className="jc-data-table jc-expenses-cols">
                      <div className="jc-table-head" aria-hidden="true">
                        <span>Date</span>
                        <span>Libellé &amp; référence</span>
                        <span>Catégorie</span>
                        <span className="jc-num">Montant</span>
                        <span>Statut &amp; action</span>
                      </div>
                      <div className="manager-list">
                        {snapshot.rows.map((r) => (
                          <article
                            key={r.id}
                            className={`jc-table-row${r.voided_at ? ' is-voided' : ''}`}
                          >
                            <div className="jc-cell">
                              <span className="jc-cell-label">Date</span>
                              <strong>{r.paid_on}</strong>
                            </div>
                            <div className="jc-cell">
                              <span className="jc-cell-label">Libellé</span>
                              <strong>{r.description}</strong>
                              <small>Réf. {r.reference}</small>
                            </div>
                            <div className="jc-cell">
                              <span className="jc-cell-label">Catégorie</span>
                              <StatusBadge tone="neutral">
                                {expenseCategories[r.category]}
                              </StatusBadge>
                            </div>
                            <div className="jc-cell jc-num">
                              <span className="jc-cell-label">Montant</span>
                              <strong>{formatFCFA(r.amount)}</strong>
                            </div>
                            <div className="jc-cell jc-cell-actions">
                              {r.voided_at ? (
                                <div className="jc-void-note">
                                  <span className="jc-void-reason">
                                    Neutralisée : {r.void_reason}
                                  </span>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => {
                                    setCorrection(r.id);
                                    setReason('');
                                  }}
                                >
                                  Corriger une saisie
                                </button>
                              )}
                            </div>
                          </article>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="manager-line jc-pagination">
                    <button
                      type="button"
                      disabled={saving || page === 0}
                      onClick={() => {
                        setPage((n) => n - 1);
                        setCorrection('');
                      }}
                    >
                      Précédente
                    </button>
                    <span>Page {page + 1}</span>
                    <button
                      type="button"
                      disabled={saving || (page + 1) * 30 >= snapshot.count}
                      onClick={() => {
                        setPage((n) => n + 1);
                        setCorrection('');
                      }}
                    >
                      Suivante
                    </button>
                  </div>

                  {correction &&
                    snapshot.rows.some(
                      (r) => r.id === correction && !r.voided_at
                    ) && (
                      <DangerZone
                        title="Neutraliser une erreur de saisie"
                        description="Ne pas utiliser pour un remboursement réel. La dépense reste visible dans l’historique et cesse de compter dans les totaux."
                      >
                        <form className="manager-form" onSubmit={voidExpense}>
                          <label>
                            Motif de correction
                            <input
                              value={reason}
                              required
                              minLength={3}
                              maxLength={200}
                              disabled={saving}
                              placeholder="Ex. Double saisie de la référence"
                              onChange={(e) => setReason(e.target.value)}
                            />
                          </label>
                          <div className="manager-line">
                            <button
                              type="submit"
                              className="jc-v2-danger-solid"
                              disabled={saving || reason.trim().length < 3}
                            >
                              Confirmer la neutralisation
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => setCorrection('')}
                            >
                              Annuler
                            </button>
                          </div>
                        </form>
                      </DangerZone>
                    )}
                </div>
              </>
            ) : (
              <FeedbackBanner tone="error" message="Bilan indisponible." />
            )}
          </div>
        )}
      </div>
    </section>
  );
}
