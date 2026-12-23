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
}: DailyFollowUpsViewProps) {
  const [rows, setRows] = useState<FollowUpSubscriptionInput[]>([]);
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

  const [doneIds, setDoneIds] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyWarning, setCopyWarning] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const collected: FollowUpSubscriptionInput[] = [];
        let offset = 0;
        let serverToday = new Date().toISOString().slice(0, 10);
        const maxRows = 2400;

        while (collected.length < maxRows) {
          const res = await client.rpc('jc_list_subscriptions_v2', {
            p_query: '',
            p_status: 'all',
            p_offset: offset,
            p_customer: null,
          });
          if (res.error) throw new Error(res.error.message || 'Load failed');
          const payload = res.data as {
            today?: string;
            count?: number;
            rows?: FollowUpSubscriptionInput[];
          } | null;
          if (payload?.today && /^\d{4}-\d{2}-\d{2}$/.test(payload.today)) {
            serverToday = payload.today;
          }
          const chunk = Array.isArray(payload?.rows) ? payload.rows : [];
          collected.push(...chunk);
          const total = typeof payload?.count === 'number' ? payload.count : collected.length;
          if (chunk.length < 30 || collected.length >= total) break;
          offset += 30;
        }

        if (!cancelled) {
          setToday(serverToday);
          setRows(collected);
        }
      } catch {
        if (!cancelled) {
          setError('Impossible de charger la file de relances. Réessayez.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [client, revision, refreshTick]);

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

  function markHandled(id: string) {
    setDoneIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }

  function toggleHandled(id: string) {
    setDoneIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function copyMessage(id: string, text: string) {
    setCopyWarning('');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      markHandled(id);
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

      {/* 4-column hairline KPI summary strip */}
      <div className="jc-shared-kpi-strip" role="region" aria-label="Synthèse des relances du jour">
        <div className="jc-shared-kpi-cell">
          <span className="jc-shared-kpi-label">À relancer aujourd’hui</span>
          <strong className="jc-shared-kpi-value">{queue.priorityCount}</strong>
          <small className="jc-shared-kpi-sub">
            {handledPriorityCount > 0
              ? `${handledPriorityCount} / ${queue.priorityCount} traité${handledPriorityCount > 1 ? 's' : ''} (session)`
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

      {/* Compact message template bar + optional inline editor */}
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
            <span>Masquer relancés</span>
          </label>
          <button
            type="button"
            className="jc-shared-refresh"
            disabled={loading}
            onClick={() => setRefreshTick((t) => t + 1)}
            title="Actualiser la file de relances"
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingState label="Préparation de la file de relances…" />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title="Aucune relance dans cette vue"
          description={
            hideDone && doneIds.size > 0
              ? 'Tous les clients affichés ont déjà été marqués comme relancés pour cette session.'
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
                        onClick={() => toggleHandled(item.id)}
                      >
                        <Check size={13} aria-hidden="true" />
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
                    onClick={() => markHandled(item.id)}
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
