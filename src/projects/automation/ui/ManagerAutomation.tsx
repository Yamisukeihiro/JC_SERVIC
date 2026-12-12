import React, { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RefreshCw, MessageCircle, ArrowUpRight } from 'lucide-react';
import { formatFCFA } from '../../../data/services';
import {
  queueKinds,
  queueLabels,
  parseQueue,
  queueFollowup,
  type QueueKind,
  type Queue,
} from '../domain/automation';
import type { StaffRole } from '../../../manager/dashboard';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
  SectionHeader,
  StatusBadge,
  type StatusTone,
} from '../../../shared/ui/ManagerPrimitives';

const kindTone: Record<QueueKind, StatusTone> = {
  pending: 'warn',
  balance: 'danger',
  delivery: 'info',
  renewal: 'info',
};

export function ManagerAutomation({
  client,
  role,
  onDenied,
  onOrders,
  onPayment,
  onSubscriptions,
}: {
  client: SupabaseClient;
  role: StaffRole;
  onDenied: () => void;
  onOrders: () => void;
  onPayment: (id: string) => void;
  onSubscriptions: () => void;
}) {
  const [kind, setKind] = useState<QueueKind>('pending');
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setQueue(null);
    setBusy(true);
    setError(false);
    void (async () => {
      try {
        const before = await client.rpc('jc_my_role');
        if (before.error || before.data !== role) {
          if (active) onDenied();
          return;
        }
        const result = await client.rpc('jc_automation_queue', {
          p_kind: kind,
          p_offset: page * 30,
        });
        if (result.error) throw Error();
        const next = parseQueue(result.data, kind, page * 30);
        const after = await client.rpc('jc_my_role');
        if (after.error || after.data !== role) {
          if (active) onDenied();
          return;
        }
        if (active) setQueue(next);
      } catch {
        if (active) setError(true);
      } finally {
        if (active) setBusy(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [client, role, kind, page, refresh]);

  const change = (k: QueueKind) => {
    setQueue(null);
    setKind(k);
    setPage(0);
  };

  return (
    <section className="manager-operations">
      <div className="manager-workspace">
        <SectionHeader
          eyebrow="Actions quotidiennes"
          title="Priorités opérationnelles"
          subtitle="File calculée à la demande à partir des commandes et règlements vérifiés. Aucun message ou paiement automatique."
          actions={
            <button type="button" disabled={busy} onClick={() => setRefresh((n) => n + 1)}>
              <RefreshCw size={15} aria-hidden="true" /> Actualiser les priorités
            </button>
          }
        />

        <nav className="manager-tabs" aria-label="Files de priorités">
          {queueKinds.map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => change(k)}>
              {queueLabels[k]}
            </button>
          ))}
        </nav>

        {queue && (
          <p className="jc-results-meta">
            <span>
              <strong>{queue.count}</strong> tâche(s) dans cette file · Référence {queue.today} UTC
            </span>
          </p>
        )}

        {busy ? (
          <LoadingState label="Calcul des priorités…" rows={4} />
        ) : error ? (
          <FeedbackBanner
            tone="error"
            message="File indisponible. Vérifiez la migration ou réessayez."
          />
        ) : queue && queue.kind === kind && queue.offset === page * 30 ? (
          <>
            {!queue.rows.length ? (
              <EmptyState title="Aucune priorité dans cette page." />
            ) : (
              <div className="jc-data-table">
                <div className="jc-table-head jc-automation-cols" aria-hidden="true">
                  <span>Client / Référence</span>
                  <span>Statut</span>
                  <span>Détails</span>
                  <span>Actions</span>
                </div>
                <div className="manager-list">
                  {queue.rows.map((row) => {
                    const draft = queueFollowup(kind, row, queue.today);
                    const isExpired = kind === 'renewal' && row.day <= queue.today;
                    return (
                      <article
                        key={row.id}
                        className={`jc-table-row jc-automation-cols${isExpired || kind === 'balance' ? ' is-attention' : ''}`}
                      >
                        <div className="jc-cell-main">
                          <strong>
                            {row.customerName} ·{' '}
                            {kind === 'renewal' ? row.productName : row.orderId.slice(0, 8)}
                          </strong>
                          <small>
                            {kind === 'renewal' ? `Durée : ${row.duration}` : `Date : ${row.day}`}
                          </small>
                        </div>
                        <div className="jc-cell-status">
                          <span className="jc-cell-label">Statut</span>
                          <StatusBadge tone={isExpired ? 'danger' : kindTone[kind]}>
                            {kind === 'renewal'
                              ? isExpired
                                ? 'Échue'
                                : 'À renouveler'
                              : kind === 'balance'
                                ? 'Solde dû'
                                : kind === 'delivery'
                                  ? 'À livrer'
                                  : 'En attente'}
                          </StatusBadge>
                        </div>
                        <div className="jc-cell-price">
                          <span className="jc-cell-label">Détails</span>
                          <span>
                            {kind === 'renewal'
                              ? 'Échéance ' + row.day + ' · ' + row.duration
                              : row.day + ' · ' + formatFCFA(row.total ?? 0)}
                          </span>
                          {kind === 'balance' && (
                            <strong>Solde : {formatFCFA(row.balance ?? 0)}</strong>
                          )}
                        </div>
                        <div className="jc-cell-actions">
                          {draft && (
                            <a
                              className="manager-action-link jc-row-link-btn"
                              href={draft.url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <MessageCircle size={14} aria-hidden="true" /> {draft.label}
                            </a>
                          )}
                          <button
                            type="button"
                            className="jc-v2-primary"
                            onClick={() =>
                              kind === 'renewal'
                                ? onSubscriptions()
                                : kind === 'balance' && role === 'owner'
                                  ? onPayment(row.orderId)
                                  : onOrders()
                            }
                          >
                            {kind === 'renewal'
                              ? 'Ouvrir les abonnements'
                              : kind === 'balance' && role === 'owner'
                                ? 'Ouvrir le règlement'
                                : 'Ouvrir les commandes'}{' '}
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="jc-pagination-bar">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => {
                  setQueue(null);
                  setPage((n) => n - 1);
                }}
              >
                Précédente
              </button>
              <span>Page {page + 1}</span>
              <button
                type="button"
                disabled={(page + 1) * 30 >= queue.count}
                onClick={() => {
                  setQueue(null);
                  setPage((n) => n + 1);
                }}
              >
                Suivante
              </button>
            </div>

            <p className="manager-footnote">
              Actualisez avant de contacter un client, vérifiez les informations et le consentement
              au contact. Le lien prépare un message ; vous décidez de son envoi dans WhatsApp.
            </p>
          </>
        ) : null}
      </div>
    </section>
  );
}
