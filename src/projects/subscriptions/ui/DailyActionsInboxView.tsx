import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FastForward,
  MessageCircle,
  RefreshCw,
  Users,
} from 'lucide-react';
import { readTrackingRows } from '../domain/subscriptionTracking';
import {
  buildDailyActionsInbox,
  type DailyInboxRow,
} from '../domain/quickWorkflows';
import {
  clientWhatsAppLink,
  subscriptionWhatsAppLink,
} from '../../manager/domain/phase4Helpers';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
} from '../../../shared/ui/ManagerPrimitives';

type InboxFilter = 'all' | 'pending' | 'urgent' | 'supplier';

function formatShortDate(iso: string | null | undefined): string {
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

export function DailyActionsInboxView({
  client,
  revision,
  busy,
  onActivateRow,
  onExpressRenewRow,
  onOpenSubscription,
  onOpenAccounts,
}: {
  client: SupabaseClient;
  revision: number;
  busy: boolean;
  onActivateRow: (row: DailyInboxRow) => void;
  onExpressRenewRow: (row: DailyInboxRow) => void;
  onOpenSubscription: (subscriptionId: string) => void;
  onOpenAccounts: () => void;
}) {
  const [rows, setRows] = useState<DailyInboxRow[]>([]);
  const [today, setToday] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [filter, setFilter] = useState<InboxFilter>('all');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    void Promise.all([
      readTrackingRows<DailyInboxRow>(client, 'accounts', controller.signal),
      readTrackingRows<DailyInboxRow>(client, 'followups', controller.signal),
    ])
      .then(([accountsRes, followupsRes]) => {
        if (controller.signal.aborted) return;
        const merged = new Map<string, DailyInboxRow>();
        for (const r of followupsRes.rows) {
          merged.set(r.id, r);
        }
        for (const r of accountsRes.rows) {
          const prev = merged.get(r.id);
          merged.set(r.id, prev ? { ...prev, ...r } : r);
        }
        setToday(accountsRes.today || followupsRes.today);
        setRows(Array.from(merged.values()));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [client, revision, localRefresh]);

  const inbox = useMemo(() => buildDailyActionsInbox(rows, today), [rows, today]);

  if (loading && rows.length === 0) {
    return <LoadingState label="Chargement des actions du jour…" rows={4} />;
  }

  if (failed) {
    return (
      <div className="jc-today-inbox">
        <FeedbackBanner
          tone="error"
          message="Impossible de charger la file des actions du jour."
        />
        <button
          type="button"
          onClick={() => setLocalRefresh((v) => v + 1)}
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>Réessayer</span>
        </button>
      </div>
    );
  }

  const showPending = filter === 'all' || filter === 'pending';
  const showUrgent = filter === 'all' || filter === 'urgent';
  const showSupplier = filter === 'all' || filter === 'supplier';

  return (
    <div className="jc-today-inbox">
      <div className="jc-shared-kpi-strip" role="region" aria-label="Synthèse des actions du jour">
        <button
          type="button"
          className={`jc-shared-kpi-cell jc-kpi-btn${filter === 'all' ? ' is-selected' : ''}`}
          onClick={() => setFilter('all')}
        >
          <span className="jc-shared-kpi-label">Actions à traiter</span>
          <strong className={`jc-shared-kpi-value${inbox.counts.total > 0 ? ' is-warn' : ''}`}>
            {inbox.counts.total}
          </strong>
          <small className="jc-shared-kpi-sub">Priorités du jour</small>
        </button>
        <button
          type="button"
          className={`jc-shared-kpi-cell jc-kpi-btn${filter === 'pending' ? ' is-selected' : ''}`}
          onClick={() => setFilter((cur) => (cur === 'pending' ? 'all' : 'pending'))}
        >
          <span className="jc-shared-kpi-label">Accès à activer</span>
          <strong className={`jc-shared-kpi-value${inbox.counts.pending > 0 ? ' is-warn' : ''}`}>
            {inbox.counts.pending}
          </strong>
          <small className="jc-shared-kpi-sub">Remise client attendue</small>
        </button>
        <button
          type="button"
          className={`jc-shared-kpi-cell jc-kpi-btn${filter === 'urgent' ? ' is-selected' : ''}`}
          onClick={() => setFilter((cur) => (cur === 'urgent' ? 'all' : 'urgent'))}
        >
          <span className="jc-shared-kpi-label">Échéances urgentes</span>
          <strong className={`jc-shared-kpi-value${inbox.counts.urgent > 0 ? ' is-danger' : ''}`}>
            {inbox.counts.urgent}
          </strong>
          <small className="jc-shared-kpi-sub">Expirés ou sous 3 jours</small>
        </button>
        <button
          type="button"
          className={`jc-shared-kpi-cell jc-kpi-btn${filter === 'supplier' ? ' is-selected' : ''}`}
          onClick={() => setFilter((cur) => (cur === 'supplier' ? 'all' : 'supplier'))}
        >
          <span className="jc-shared-kpi-label">Comptes fournisseurs</span>
          <strong className={`jc-shared-kpi-value${inbox.counts.supplier > 0 ? ' is-danger' : ''}`}>
            {inbox.counts.supplier}
          </strong>
          <small className="jc-shared-kpi-sub">Validité ou surcharge</small>
        </button>
      </div>

      <div className="jc-today-toolbar">
        <div className="jc-quick-filters" role="group" aria-label="Filtrer les actions du jour">
          {(
            [
              { id: 'all', label: `Toutes (${inbox.counts.total})` },
              { id: 'pending', label: `À activer (${inbox.counts.pending})` },
              { id: 'urgent', label: `Échéances urgentes (${inbox.counts.urgent})` },
              { id: 'supplier', label: `Comptes fournisseurs (${inbox.counts.supplier})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              className="jc-quick-filter-btn"
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => setLocalRefresh((v) => v + 1)}
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>Actualiser</span>
        </button>
      </div>

      {inbox.counts.total === 0 ? (
        <EmptyState
          title="Tout est à jour pour aujourd’hui."
          description="Aucun accès en attente d’activation, aucune échéance urgente et aucun compte fournisseur en alerte."
        />
      ) : (
        <div className="jc-today-sections">
          {showPending && inbox.pendingActivations.length > 0 && (
            <section className="jc-today-section" aria-label="Accès à activer">
              <div className="jc-today-section-head">
                <div>
                  <h3>Accès à activer ({inbox.pendingActivations.length})</h3>
                  <p>Confirmez dès que les identifiants ou l’invitation ont été remis au client.</p>
                </div>
              </div>
              <div className="jc-today-list">
                {inbox.pendingActivations.map((row) => {
                  const waLink = clientWhatsAppLink(row.phone);
                  const pendingStart =
                    row.activation_state === 'pending'
                      ? row.starts_on
                      : row.latest_starts_on ?? row.starts_on;
                  const pendingEnd =
                    row.activation_state === 'pending'
                      ? row.ends_on
                      : row.latest_ends_on ?? row.ends_on;
                  return (
                    <article key={row.id} className="jc-today-row">
                      <div className="jc-today-row-main">
                        <strong>
                          {row.customer_name} · {row.historical_label}
                        </strong>
                        <span className="jc-cell-sub jc-mono-num">
                          {row.phone || 'Téléphone non renseigné'}
                          {row.assigned_email ? ` · ${row.assigned_email}` : ''}
                        </span>
                      </div>
                      <div className="jc-today-row-meta">
                        <StatusBadge tone="warn">À activer</StatusBadge>
                        <small className="jc-mono-num">
                          {formatShortDate(pendingStart)} → {formatShortDate(pendingEnd)}
                        </small>
                      </div>
                      <div className="manager-line jc-today-row-actions">
                        <button
                          type="button"
                          className="jc-v2-primary"
                          disabled={busy}
                          aria-label={`Activer ${row.customer_name} — ${row.historical_label}`}
                          onClick={() => onActivateRow(row)}
                        >
                          <CheckCircle2 size={14} aria-hidden="true" />
                          <span>Activer</span>
                        </button>
                        {waLink && (
                          <a
                            className="jc-row-link-btn"
                            href={waLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Contacter ${row.customer_name} sur WhatsApp`}
                          >
                            <MessageCircle size={14} aria-hidden="true" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                        <button
                          type="button"
                          aria-label={`Consulter la fiche de ${row.customer_name} — ${row.historical_label}`}
                          onClick={() => onOpenSubscription(row.id)}
                        >
                          <Eye size={14} aria-hidden="true" />
                          <span>Fiche</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {showUrgent && inbox.urgentDeadlines.length > 0 && (
            <section className="jc-today-section" aria-label="Échéances urgentes">
              <div className="jc-today-section-head">
                <div>
                  <h3>Échéances urgentes ({inbox.urgentDeadlines.length})</h3>
                  <p>Abonnements expirés ou arrivant à échéance dans les 3 prochains jours.</p>
                </div>
              </div>
              <div className="jc-today-list">
                {inbox.urgentDeadlines.map(({ row, urgencyTone, urgencyLabel }) => {
                  const waLink = subscriptionWhatsAppLink(
                    row.phone,
                    row.customer_name,
                    row.historical_label,
                    row.ends_on ?? null,
                    today
                  );
                  return (
                    <article key={row.id} className="jc-today-row is-urgent">
                      <div className="jc-today-row-main">
                        <strong>
                          {row.customer_name} · {row.historical_label}
                        </strong>
                        <span className="jc-cell-sub jc-mono-num">
                          {row.phone || 'Téléphone non renseigné'}
                          {row.formula_label ? ` · ${row.formula_label}` : ''}
                        </span>
                      </div>
                      <div className="jc-today-row-meta">
                        <StatusBadge tone={urgencyTone}>{urgencyLabel}</StatusBadge>
                        <small className="jc-mono-num">
                          Fin : {formatShortDate(row.ends_on)}
                        </small>
                      </div>
                      <div className="manager-line jc-today-row-actions">
                        <button
                          type="button"
                          className="jc-v2-primary"
                          disabled={busy}
                          aria-label={`Reconduire ${row.customer_name} — ${row.historical_label}`}
                          onClick={() => onExpressRenewRow(row)}
                        >
                          <FastForward size={14} aria-hidden="true" />
                          <span>Reconduire</span>
                        </button>
                        {waLink && (
                          <a
                            className="jc-row-link-btn"
                            href={waLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Relancer ${row.customer_name} sur WhatsApp`}
                          >
                            <MessageCircle size={14} aria-hidden="true" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                        <button
                          type="button"
                          aria-label={`Consulter la fiche de ${row.customer_name} — ${row.historical_label}`}
                          onClick={() => onOpenSubscription(row.id)}
                        >
                          <Eye size={14} aria-hidden="true" />
                          <span>Fiche</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {showSupplier && inbox.supplierAlerts.length > 0 && (
            <section className="jc-today-section" aria-label="Comptes fournisseurs à surveiller">
              <div className="jc-today-section-head">
                <div>
                  <h3>Comptes fournisseurs à surveiller ({inbox.supplierAlerts.length})</h3>
                  <p>Comptes partagés proches de l’expiration, surchargés ou ne couvrant plus tous les clients.</p>
                </div>
              </div>
              <div className="jc-today-list">
                {inbox.supplierAlerts.map(({ group, severity, alertReason }) => (
                  <article key={group.key} className="jc-today-row">
                    <div className="jc-today-row-main">
                      <strong>
                        {group.email} · {group.serviceFamily}
                      </strong>
                      <span className="jc-cell-sub">{alertReason}</span>
                    </div>
                    <div className="jc-today-row-meta">
                      <StatusBadge tone={severity}>
                        <AlertTriangle size={12} aria-hidden="true" />{' '}
                        {group.committedCount}/{group.capacity} places
                      </StatusBadge>
                      <small className="jc-mono-num">
                        Validité : {formatShortDate(group.supplierEnd)}
                      </small>
                    </div>
                    <div className="manager-line jc-today-row-actions">
                      <button
                        type="button"
                        aria-label={`Gérer le compte ${group.email}`}
                        onClick={onOpenAccounts}
                      >
                        <Users size={14} aria-hidden="true" />
                        <span>Gérer le compte</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
