import { readPlannedStarts, readSupplierReminders, type PlannedStart, type SupplierReminder } from '../domain/pushReminders';
import { readTrackingRows } from '../domain/subscriptionTracking';
import React, { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { EmptyState, FeedbackBanner, LoadingState, StatusBadge, type StatusTone } from '../../../shared/ui/ManagerPrimitives';
import {
  DEFAULT_FOLLOWUP_TEMPLATES,
  FOLLOWUP_TEMPLATE_LABELS,
  buildDailyFollowUpQueue,
  diffCalendarDays,
  formatShortFrenchDate,
  buildFollowUpWhatsAppLink,
  renderFollowUpMessage,
  resolveTemplateKeyForItem,
  type FollowUpCategory,
  type FollowUpFilter,
  type FollowUpSubscriptionInput,
  type FollowUpTemplateId,
} from '../domain/dailyFollowUps';

interface DailyFollowUpsViewProps {
  client: SupabaseClient;
  revision: number;
  onOpenSubscription: (id: string) => void;
  onOpenSupplier: (accountKey: string) => void;
}

const TEMPLATE_TOKENS = ['{prenom}', '{nom}', '{service}', '{echeance}', '{date}'] as const;

const FILTER_OPTIONS: { id: FollowUpFilter; label: string }[] = [
  { id: 'priority', label: 'Prioritaires' },
  { id: 'due_soon', label: 'Échéance ≤ 7 j' },
  { id: 'expired', label: 'Expirés' },
  { id: 'pending_activation', label: 'À activer' },
  { id: 'active', label: 'Actifs (promo)' },
];

function toneForCategory(category: FollowUpCategory, daysUntilEnd: number | null): StatusTone {
  if (category === 'expired') return 'danger';
  if (category === 'due_soon') return daysUntilEnd !== null && daysUntilEnd <= 1 ? 'danger' : 'warn';
  if (category === 'pending_activation') return 'info';
  return 'ok';
}

export function DailyFollowUpsView({
  client,
  revision,
  onOpenSubscription,
  onOpenSupplier,
}: DailyFollowUpsViewProps) {
  const [rows, setRows] = useState<FollowUpSubscriptionInput[]>([]);
  const [starts, setStarts] = useState<PlannedStart[]>([]);
  const [startsUnavailable, setStartsUnavailable] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierReminder[]>([]);
  const [suppliersUnavailable, setSuppliersUnavailable] = useState(false);
  const [today, setToday] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const [filter, setFilter] = useState<FollowUpFilter>('priority');
  const [search, setSearch] = useState('');
  const [hideDone, setHideDone] = useState(false);

  const [templateMode, setTemplateMode] = useState<FollowUpTemplateId>('auto');
  const [templates, setTemplates] = useState<Record<Exclude<FollowUpTemplateId, 'auto'>, string>>({
    ...DEFAULT_FOLLOWUP_TEMPLATES,
  });
  const [editorOpen, setEditorOpen] = useState(false);

  const doneIds = useMemo(() => new Set(rows.filter(r => r.handled_today).map(r => r.id)), [rows]);
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyWarning, setCopyWarning] = useState('');

  useEffect(() => {
    if (!navigator.serviceWorker?.addEventListener) return;
    const refresh = (event: MessageEvent) => {
      if (event.data === 'jc-open-reminders') setRefreshTick(t => t + 1);
    };
    navigator.serviceWorker.addEventListener('message', refresh);
    return () => navigator.serviceWorker.removeEventListener('message', refresh);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setRows([]);
    setStarts([]);
    setStartsUnavailable(false);
    setSuppliers([]);
    setSuppliersUnavailable(false);
    void readSupplierReminders(client, controller.signal).then(items => {
      if (!controller.signal.aborted) setSuppliers(items);
    }).catch(() => {
      if (!controller.signal.aborted) setSuppliersUnavailable(true);
    });
    void readPlannedStarts(client, controller.signal).then(items => {
      if (!controller.signal.aborted) setStarts(items);
    }).catch(() => {
      if (!controller.signal.aborted) setStartsUnavailable(true);
    });
    void readTrackingRows<FollowUpSubscriptionInput>(client, 'followups', controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setToday(data.today);
        setRows(data.rows);
      }).catch(() => {
        if (!controller.signal.aborted) setError('Relances indisponibles. Actualisez pour réessayer.');
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, revision, refreshTick]);

  const plannedStarts = useMemo(() => {
    const subscriptions = new Map(rows.map(row => [row.id, row]));
    return starts.flatMap(start => {
      const row = subscriptions.get(start.subscription_id);
      if (!row || (row.state && row.state !== 'open')) return [];
      const days = diffCalendarDays(today, start.starts_on);
      const when = days === 0 ? 'Aujourd’hui' : days === 1 ? 'Demain' : formatShortFrenchDate(start.starts_on);
      return [{...start, row, when}];
    });
  }, [rows, starts, today]);

  const queue = useMemo(() => buildDailyFollowUpQueue(rows, today), [rows, today]);

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queue.items.filter((item) => {
      if (filter === 'priority' && item.category !== 'due_soon' && item.category !== 'expired') {
        return false;
      }
      if (filter === 'due_soon' && item.category !== 'due_soon') return false;
      if (filter === 'expired' && item.category !== 'expired') return false;
      if (filter === 'pending_activation' && item.category !== 'pending_activation') return false;
      if (filter === 'active' && item.category !== 'active') return false;
      if (hideDone && doneIds.has(item.id)) return false;

      if (!q) return true;
      return (
        item.customerName.toLowerCase().includes(q) ||
        item.serviceLabel.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q)
      );
    });
  }, [queue.items, filter, search, hideDone, doneIds]);

  const handledPriorityCount = useMemo(
    () =>
      queue.items.filter(
        (item) =>
          (item.category === 'due_soon' || item.category === 'expired') && doneIds.has(item.id)
      ).length,
    [queue.items, doneIds]
  );

  const activeEditorKey: Exclude<FollowUpTemplateId, 'auto'> =
    templateMode === 'auto'
      ? filter === 'expired'
        ? 'expired'
        : filter === 'pending_activation'
          ? 'pending_activation'
          : filter === 'active'
            ? 'promo'
            : 'due_soon'
      : templateMode;

  async function toggleHandled(id: string, periodId: string | null) {
    if (!periodId || saving) return;
    const done = !doneIds.has(id);
    setSaving(true);
    setError('');
    try {
      const res = await client.rpc('jc_set_contact_day_v2', {
        p_id: id, p_period: periodId, p_day: today, p_done: done,
      });
      if (res.error || res.data !== done) throw Error();
      setRows(list => list.map(row => row.id === id && row.period_id === periodId
        ? { ...row, handled_today: done } : row));
    } catch {
      setError('Confirmation impossible. Actualisez les relances avant de réessayer.');
    } finally {
      setSaving(false);
    }
  }

  async function copyMessage(id: string, text: string) {
    setCopyWarning('');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 2000);
    } catch {
      setCopyWarning('Copie automatique bloquée par le navigateur. Sélectionnez le message manuellement.');
    }
  }

  function insertToken(token: string) {
    setTemplates((prev) => ({
      ...prev,
      [activeEditorKey]: prev[activeEditorKey].endsWith(' ')
        ? prev[activeEditorKey] + token
        : `${prev[activeEditorKey]} ${token}`,
    }));
  }

  return (
    <div className="jc-followups" aria-label="File de relances WhatsApp du jour">
      {error && <FeedbackBanner tone="error" message={error} />}
      {copyWarning && (
        <FeedbackBanner tone="warning" message={copyWarning} onDismiss={() => setCopyWarning('')} />
      )}

      {startsUnavailable && <FeedbackBanner tone="warning" message="Débuts planifiés indisponibles. Actualisez pour réessayer." />}
      {plannedStarts.length > 0 && (
        <section className="jc-planned-starts" aria-label="Débuts planifiés">
          <h3>Débuts planifiés</h3>
          <div className="jc-followup-queue">
            {plannedStarts.map(({period_id, row, when, activation_state}) => (
              <article key={period_id} className="jc-followup-row">
                <div className="jc-followup-main">
                  <strong>{row.customer_name} · {row.historical_label}</strong>
                  <span>{when} · {activation_state === 'pending' ? 'À activer' : 'Accès confirmé'}</span>
                </div>
                <button type="button" className="jc-followup-open-btn" onClick={() => onOpenSubscription(row.id)}>
                  <Eye size={14} aria-hidden="true" /> Fiche
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {suppliersUnavailable && (
        <FeedbackBanner tone="warning" message="Rappels fournisseurs indisponibles. Actualisez pour réessayer." />
      )}
      {suppliers.length > 0 && (
        <section className="jc-planned-starts" aria-label="Échéances fournisseurs">
          <h3>Échéances fournisseurs ({suppliers.length})</h3>
          <div className="jc-followup-queue">
            {suppliers.map(item => (
              <article key={item.account_key} className="jc-followup-row">
                <div className="jc-followup-main">
                  <strong>{item.service_family} · {item.email}</strong>
                  <span>
                    {item.days_left === 0 ? 'Expiré aujourd’hui' : item.days_left === 1 ? 'Expire demain' : `Expire dans ${item.days_left} jours`}
                    {' · '}{formatShortFrenchDate(item.expires_on)}
                  </span>
                  <small>
                    {item.committed_count === 0 ? 'Aucun abonnement associé' :
                      item.committed_count === 1 ? '1 abonnement associé' : `${item.committed_count} abonnements associés`}
                  </small>
                </div>
                <button type="button" className="jc-followup-open-btn"
                  aria-label={`Gérer ${item.service_family} sur ${item.email}`}
                  onClick={() => onOpenSupplier(item.account_key)}>
                  <Eye size={14} aria-hidden="true" /> Gérer le compte
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* 4-column hairline KPI summary strip */}
      <div className="jc-shared-kpi-strip" role="region" aria-label="Synthèse des relances du jour">
        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">À relancer aujourd’hui</span>
          <strong className="jc-shared-kpi-value">{queue.priorityCount - handledPriorityCount}</strong>
          <small className="jc-shared-kpi-sub">
            {handledPriorityCount > 0
              ? `${handledPriorityCount} / ${queue.priorityCount} traité${handledPriorityCount > 1 ? 's' : ''} aujourd’hui`
              : 'Échéances proches + expirés'}
          </small>
        </div>
        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">Échéance ≤ 7 jours</span>
          <strong className="jc-shared-kpi-value">{queue.dueSoonCount}</strong>
          <small className="jc-shared-kpi-sub">Renouvellements à anticiper</small>
        </div>
        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">Expirés</span>
          <strong className="jc-shared-kpi-value">{queue.expiredCount}</strong>
          <small className="jc-shared-kpi-sub">Réactivations possibles</small>
        </div>
        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">Prioritaires sans numéro</span>
          <strong
            className={
              queue.missingPhonePriorityCount > 0
                ? 'jc-shared-kpi-value is-warn'
                : 'jc-shared-kpi-value'
            }
          >
            {queue.missingPhonePriorityCount}
          </strong>
          <small className="jc-shared-kpi-sub">
            {queue.missingPhonePriorityCount > 0
              ? 'Choix du contact sur WhatsApp ou copie'
              : 'Tous les prioritaires ont un numéro'}
          </small>
        </div>
      </div>

      <p className="jc-v2-muted">
        Cochez le client après l’envoi sur WhatsApp. La confirmation est enregistrée pour la journée.
      </p>
      <div className="jc-followup-template-box">
        <div className="jc-followup-template-bar">
          <div className="jc-followup-template-modes" role="group" aria-label="Modèle de message">
            {(Object.keys(FOLLOWUP_TEMPLATE_LABELS) as FollowUpTemplateId[]).map((modeId) => (
              <button
                key={modeId}
                type="button"
                aria-pressed={templateMode === modeId}
                onClick={() => setTemplateMode(modeId)}
              >
                {FOLLOWUP_TEMPLATE_LABELS[modeId]}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="jc-followup-edit-btn"
            aria-expanded={editorOpen}
            onClick={() => setEditorOpen((v) => !v)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>{editorOpen ? 'Masquer le modèle' : 'Personnaliser le texte'}</span>
          </button>
        </div>

        {editorOpen && (
          <div className="jc-followup-template-editor">
            <div className="jc-followup-editor-head">
              <label htmlFor="jc-followup-textarea">
                Texte du modèle :{' '}
                <strong>{FOLLOWUP_TEMPLATE_LABELS[activeEditorKey]}</strong>
                {templateMode === 'auto' && ' (sélection automatique selon le statut)'}
              </label>
              <button
                type="button"
                className="jc-followup-reset-btn"
                onClick={() =>
                  setTemplates((prev) => ({
                    ...prev,
                    [activeEditorKey]: DEFAULT_FOLLOWUP_TEMPLATES[activeEditorKey],
                  }))
                }
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>Réinitialiser</span>
              </button>
            </div>
            <textarea
              id="jc-followup-textarea"
              rows={3}
              maxLength={500}
              value={templates[activeEditorKey]}
              onChange={(e) =>
                setTemplates((prev) => ({
                  ...prev,
                  [activeEditorKey]: e.target.value,
                }))
              }
            />
            <div className="jc-followup-tokens">
              <span>Insérer :</span>
              {TEMPLATE_TOKENS.map((tok) => (
                <button key={tok} type="button" onClick={() => insertToken(tok)}>
                  {tok}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Filter & search bar */}
      <div className="jc-shared-toolbar">
        <div className="jc-shared-filter-seg" role="group" aria-label="Filtrer la file de relances">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={filter === opt.id}
              onClick={() => setFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="jc-followup-toolbar-right">
          <label className="jc-shared-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              aria-label="Rechercher dans les relances"
              placeholder="Client, service, téléphone…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <label className="jc-followup-hide-done">
            <input
              type="checkbox"
              checked={hideDone}
              onChange={(e) => setHideDone(e.target.checked)}
            />
            <span>Masquer les clients relancés</span>
          </label>
          <button
            type="button"
            className="jc-shared-refresh"
            disabled={loading || saving}
            onClick={() => setRefreshTick((t) => t + 1)}
            title="Actualiser la file de relances"
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {error && !rows.length ? null : loading ? (
        <LoadingState label="Préparation de la file de relances…" />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title="Aucune relance dans cette vue"
          description={
            hideDone && doneIds.size > 0
              ? 'Tous les clients affichés ont déjà été marqués comme relancés aujourd’hui.'
              : filter === 'priority'
                ? 'Aucun abonnement n’arrive à échéance dans les 7 jours ou n’est expiré.'
                : 'Aucun abonnement ne correspond à ce filtre ou à votre recherche.'
          }
        />
      ) : (
        <div className="jc-followup-queue">
          {visibleItems.map((item) => {
            const templateKey = resolveTemplateKeyForItem(templateMode, item.category);
            const message = renderFollowUpMessage(templates[templateKey], item);
            const waTarget = buildFollowUpWhatsAppLink(item.phone, message);
            const isDone = doneIds.has(item.id);
            const isCopied = copiedId === item.id;

            return (
              <article
                key={item.id}
                className={isDone ? 'jc-followup-row is-done' : 'jc-followup-row'}
              >
                <div className="jc-followup-main">
                  <div className="jc-followup-row-top">
                    <div className="jc-followup-identity">
                      <button
                        type="button"
                        className={isDone ? 'jc-followup-check is-done' : 'jc-followup-check'}
                        aria-pressed={isDone}
                        aria-label={
                          isDone
                            ? `Marquer ${item.customerName} comme à relancer`
                            : `Marquer ${item.customerName} comme relancé`
                        }
                        title={isDone ? 'Marqué comme relancé' : 'Marquer comme relancé'}
                        disabled={saving || !item.periodId}
                        onClick={() => void toggleHandled(item.id, item.periodId)}
                      >
                        {isDone && <Check size={18} aria-hidden="true" />}
                      </button>
                      <strong>{item.customerName}</strong>
                      <StatusBadge tone={toneForCategory(item.category, item.daysUntilEnd)}>
                        {item.urgencyLabel}
                      </StatusBadge>
                      {isDone && (
                        <span className="jc-followup-done-tag">
                          <CheckCircle2 size={12} aria-hidden="true" />
                          Relancé
                        </span>
                      )}
                    </div>

                    <div className="jc-followup-meta">
                      <span className="jc-followup-service">{item.serviceLabel}</span>
                      <span className="jc-followup-sep" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={
                          item.hasDirectPhone ? 'jc-followup-phone' : 'jc-followup-phone is-missing'
                        }
                      >
                        {item.hasDirectPhone
                          ? item.cleanPhone
                          : item.phone
                            ? `Numéro à vérifier (${item.phone})`
                            : 'Sans numéro'}
                      </span>
                    </div>
                  </div>

                  <p className="jc-followup-preview">{message}</p>
                </div>

                <div className="jc-followup-actions">
                  <a
                    href={waTarget.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={
                      waTarget.mode === 'direct'
                        ? 'jc-followup-wa-btn is-direct'
                        : 'jc-followup-wa-btn is-picker'
                    }
                    title={
                      waTarget.mode === 'direct'
                        ? 'Ouvrir directement la discussion WhatsApp de ce client'
                        : 'Ouvrir WhatsApp avec le message prêt et choisir le contact'
                    }
                  >
                    <MessageCircle size={14} aria-hidden="true" />
                    <span>
                      {waTarget.mode === 'direct' ? 'WhatsApp direct' : 'Choisir sur WhatsApp'}
                    </span>
                  </a>

                  <button
                    type="button"
                    className="jc-followup-copy-btn"
                    onClick={() => void copyMessage(item.id, message)}
                  >
                    {isCopied ? (
                      <>
                        <Check size={14} aria-hidden="true" />
                        <span>Copié</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} aria-hidden="true" />
                        <span>Copier</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    className="jc-followup-open-btn"
                    onClick={() => onOpenSubscription(item.id)}
                  >
                    <Eye size={14} aria-hidden="true" />
                    <span>Fiche</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
