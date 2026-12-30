import React, { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Eye,
  GitMerge,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
  type ConfirmRequest,
} from '../../../shared/ui/ManagerPrimitives';
import {
  auditCustomers,
  type AuditCustomerInput,
  type AuditSubscriptionInput,
  type AuditedCustomerEntry,
  type DuplicateCustomerGroup,
} from '../domain/customerAudit';
import {
  buildCustomerMergePlan,
  customerMergeError,
  pickRecommendedPrimaryCustomer,
} from '../domain/customerMerge';

type AuditFilter = 'all' | 'duplicates' | 'missing_phone' | 'duplicate_offers';

export type AuditArchiveTarget = {
  id: string;
  name: string;
  phone: string;
  archived_at?: string | null;
};

export function CustomerAuditPanel({
  client,
  revision,
  onOpenClient,
  onArchiveClient,
  onMerged,
}: {
  client: SupabaseClient;
  revision: number;
  onOpenClient: (customerId: string) => void;
  onArchiveClient?: (customer: AuditArchiveTarget) => void;
  onMerged?: () => void;
}) {
  const [customers, setCustomers] = useState<AuditCustomerInput[]>([]);
  const [subscriptions, setSubscriptions] = useState<AuditSubscriptionInput[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [filter, setFilter] = useState<AuditFilter>('all');
  const [merging, setMerging] = useState(false);
  const [mergeNotice, setMergeNotice] = useState('');
  const [mergeError, setMergeError] = useState('');
  const [confirmMerge, setConfirmMerge] = useState<ConfirmRequest | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');

    void (async () => {
      try {
        const access = await client.rpc('jc_my_role');
        if (access.error || access.data !== 'owner') {
          throw new Error('Accès réservé au propriétaire.');
        }

        const collectedCustomers: AuditCustomerInput[] = [];
        const batchSize = 200;
        let customerOffset = 0;
        while (collectedCustomers.length < 5000) {
          const res = await client
            .from('jc_customers')
            .select('id,name,phone,archived_at,created_at')
            .is('archived_at', null)
            .order('created_at', { ascending: false })
            .order('id')
            .range(customerOffset, customerOffset + batchSize - 1);
          if (res.error || !res.data) throw new Error('Clients indisponibles');
          const batch = res.data as unknown as AuditCustomerInput[];
          collectedCustomers.push(...batch);
          if (batch.length < batchSize) break;
          customerOffset += batchSize;
        }

        const collectedSubs: AuditSubscriptionInput[] = [];
        for (let pageIndex = 0; pageIndex < 40; pageIndex += 1) {
          const res = await client.rpc('jc_list_subscriptions_v2', {
            p_query: '',
            p_status: 'all',
            p_offset: pageIndex * 30,
            p_customer: null,
          });
          if (res.error || !res.data || typeof res.data !== 'object') {
            throw new Error('Abonnements indisponibles');
          }
          const payload = res.data as { count?: number; rows?: AuditSubscriptionInput[] };
          const chunk = Array.isArray(payload.rows) ? payload.rows : [];
          collectedSubs.push(...chunk);
          const total = typeof payload.count === 'number' ? payload.count : collectedSubs.length;
          if (chunk.length < 30 || collectedSubs.length >= total) break;
        }

        if (!live) return;
        setCustomers(collectedCustomers);
        setSubscriptions(collectedSubs);
      } catch {
        if (live) {
          setError('Impossible de lancer le contrôle des fiches clients. Actualisez et réessayez.');
        }
      } finally {
        if (live) setLoading(false);
      }
    })();

    return () => {
      live = false;
    };
  }, [client, revision, reloadTick]);

  const report = useMemo(
    () => auditCustomers(customers, subscriptions),
    [customers, subscriptions]
  );

  const totalAlerts =
    report.duplicateGroups.length +
    report.missingPhoneCustomers.length +
    report.duplicateClientOffers.length;

  const showDuplicates = filter === 'all' || filter === 'duplicates';
  const showMissingPhone = filter === 'all' || filter === 'missing_phone';
  const showDuplicateOffers = filter === 'all' || filter === 'duplicate_offers';

  const requestMergeInto = (
    primary: AuditedCustomerEntry,
    group: DuplicateCustomerGroup
  ) => {
    const plan = buildCustomerMergePlan(primary, group.customers);
    setMergeNotice('');
    if (!plan) {
      setMergeError(customerMergeError('JC002'));
      return;
    }
    setMergeError('');
    setConfirmMerge({
      title: plan.title,
      message: plan.message,
      confirmLabel: plan.confirmLabel,
      confirmationWord: 'FUSIONNER',
      tone: 'danger',
      onConfirm: () => {
        setMerging(true);
        setMergeError('');
        void (async () => {
          try {
            const access = await client.rpc('jc_my_role');
            if (access.error || access.data !== 'owner') {
              throw { code: '42501', message: 'Owner role required' };
            }
            const res = await client.rpc('jc_merge_customers_v2', {
              p_primary_id: plan.primary.id,
              p_duplicate_ids: plan.duplicateIds,
              p_resolved_phone: plan.resolvedPhone || null,
            });
            if (res.error || res.data !== plan.primary.id) {
              throw res.error ?? new Error('Merge failed');
            }
            setMergeNotice(plan.successMessage);
            setReloadTick((v) => v + 1);
            onMerged?.();
          } catch (err) {
            const e = err as { code?: string; message?: string };
            setMergeError(customerMergeError(e?.code, e?.message));
          } finally {
            setMerging(false);
          }
        })();
      },
    });
  };

  if (loading && customers.length === 0) {
    return <LoadingState label="Analyse des fiches clients et abonnements courants…" rows={4} />;
  }

  return (
    <div className="jc-audit-panel">
      {error && <FeedbackBanner tone="error" message={error} onDismiss={() => setError('')} />}
      {mergeError && (
        <FeedbackBanner
          tone="error"
          message={mergeError}
          onDismiss={() => setMergeError('')}
        />
      )}
      {mergeNotice && (
        <FeedbackBanner
          tone="success"
          message={mergeNotice}
          onDismiss={() => setMergeNotice('')}
        />
      )}

      <div className="jc-calendar-kpi-strip" role="region" aria-label="Synthèse du contrôle clients">
        <div className="jc-calendar-kpi-cell">
          <span className="jc-calendar-kpi-label">Clients actifs analysés</span>
          <strong className="jc-calendar-kpi-value">{report.totalActiveCustomers}</strong>
          <small>Fiches non archivées</small>
        </div>
        <div className="jc-calendar-kpi-cell">
          <span className="jc-calendar-kpi-label">Doublons potentiels</span>
          <strong className="jc-calendar-kpi-value">{report.duplicateGroups.length}</strong>
          <small>Même téléphone ou même nom</small>
        </div>
        <div className="jc-calendar-kpi-cell">
          <span className="jc-calendar-kpi-label">Sans téléphone valide</span>
          <strong className="jc-calendar-kpi-value">{report.missingPhoneCustomers.length}</strong>
          <small>Relance WhatsApp directe impossible</small>
        </div>
        <div className="jc-calendar-kpi-cell">
          <span className="jc-calendar-kpi-label">Doublons d’offres</span>
          <strong className="jc-calendar-kpi-value">{report.duplicateClientOffers.length}</strong>
          <small>Même service actif en double</small>
        </div>
      </div>

      <div className="jc-audit-toolbar">
        <div className="jc-quick-filters" role="group" aria-label="Catégories d'anomalies">
          <button
            type="button"
            className="jc-quick-filter-btn"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            Tout voir ({totalAlerts})
          </button>
          <button
            type="button"
            className="jc-quick-filter-btn"
            aria-pressed={filter === 'duplicates'}
            onClick={() => setFilter('duplicates')}
          >
            Doublons clients ({report.duplicateGroups.length})
          </button>
          <button
            type="button"
            className="jc-quick-filter-btn"
            aria-pressed={filter === 'missing_phone'}
            onClick={() => setFilter('missing_phone')}
          >
            Sans téléphone ({report.missingPhoneCustomers.length})
          </button>
          <button
            type="button"
            className="jc-quick-filter-btn"
            aria-pressed={filter === 'duplicate_offers'}
            onClick={() => setFilter('duplicate_offers')}
          >
            Doublons d’offres ({report.duplicateClientOffers.length})
          </button>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => setReloadTick((v) => v + 1)}
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>Réanalyser</span>
        </button>
      </div>

      {totalAlerts === 0 ? (
        <EmptyState
          title="Base clients propre."
          description="Aucun doublon de client, aucun téléphone international manquant et aucun service actif en double n’ont été détectés."
        />
      ) : (
        <div className="jc-audit-sections">
          {showDuplicates && (
            <section className="jc-audit-section" aria-label="Doublons clients potentiels">
              <div className="jc-audit-section-head">
                <div className="jc-audit-section-title">
                  <Users size={15} aria-hidden="true" />
                  <h3>Doublons clients potentiels ({report.duplicateGroups.length})</h3>
                </div>
                <small>
                  Choisissez la fiche principale à conserver pour regrouper les abonnements en un clic.
                </small>
              </div>
              {report.duplicateGroups.length === 0 ? (
                <p className="jc-audit-ok-line">
                  <CheckCircle2 size={14} aria-hidden="true" />
                  <span>Aucun doublon de nom ou de numéro détecté.</span>
                </p>
              ) : (
                <div className="jc-audit-groups">
                  {report.duplicateGroups.map((group) => {
                    const recommended = pickRecommendedPrimaryCustomer(group.customers);
                    return (
                      <article key={group.key} className="jc-audit-group">
                        <div className="jc-audit-group-head">
                          <div className="jc-audit-group-title">
                            <strong>{group.matchValue}</strong>
                            <StatusBadge tone={group.reason === 'same_phone' ? 'danger' : 'warn'}>
                              {group.reasonLabel}
                            </StatusBadge>
                          </div>
                          <span className="jc-v2-muted">{group.customers.length} fiches</span>
                        </div>
                        <div className="jc-audit-member-list">
                          {group.customers.map((member) => {
                            const isRecommended = recommended?.id === member.id;
                            return (
                              <div
                                key={member.id}
                                className={`jc-audit-member-row${isRecommended ? ' is-recommended' : ''}`}
                              >
                                <div className="jc-audit-member-info">
                                  <div className="jc-audit-member-name">
                                    <strong>{member.name}</strong>
                                    {isRecommended && (
                                      <span className="jc-audit-rec-tag">Recommandée</span>
                                    )}
                                  </div>
                                  <span className="jc-audit-member-meta">
                                    {member.phone || 'Téléphone non renseigné'} ·{' '}
                                    {member.activeSubscriptions} actif
                                    {member.activeSubscriptions > 1 ? 's' : ''}
                                    {member.totalCurrentSubscriptions > member.activeSubscriptions
                                      ? ` (${member.totalCurrentSubscriptions} courant${
                                          member.totalCurrentSubscriptions > 1 ? 's' : ''
                                        })`
                                      : ''}
                                  </span>
                                </div>
                                <div className="manager-line">
                                  <button
                                    type="button"
                                    className={isRecommended ? 'jc-v2-primary' : undefined}
                                    disabled={merging}
                                    aria-label={`Conserver et fusionner vers ${member.name}`}
                                    onClick={() => requestMergeInto(member, group)}
                                  >
                                    <GitMerge size={14} aria-hidden="true" />
                                    <span>Conserver &amp; fusionner ici</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={merging}
                                    onClick={() => onOpenClient(member.id)}
                                  >
                                    <Eye size={14} aria-hidden="true" />
                                    <span>Consulter la fiche</span>
                                  </button>
                                  {onArchiveClient && member.totalCurrentSubscriptions === 0 && (
                                    <button
                                      type="button"
                                      className="jc-v2-danger"
                                      disabled={merging}
                                      onClick={() =>
                                        onArchiveClient({
                                          id: member.id,
                                          name: member.name,
                                          phone: member.phone,
                                          archived_at: null,
                                        })
                                      }
                                    >
                                      <Archive size={14} aria-hidden="true" />
                                      <span>Archiver ce doublon</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {showDuplicateOffers && (
            <section className="jc-audit-section" aria-label="Clients avec même offre en double">
              <div className="jc-audit-section-head">
                <div className="jc-audit-section-title">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <h3>Clients avec la même offre active en double ({report.duplicateClientOffers.length})</h3>
                </div>
                <small>
                  Contrôlez qu’une ancienne offre n’est pas restée ouverte après un changement d’abonnement.
                </small>
              </div>
              {report.duplicateClientOffers.length === 0 ? (
                <p className="jc-audit-ok-line">
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>Aucun client ne cumule deux fois le même service actif.</span>
                </p>
              ) : (
                <div className="jc-audit-member-list">
                  {report.duplicateClientOffers.map((item) => (
                    <div key={item.key} className="jc-audit-member-row">
                      <div className="jc-audit-member-info">
                        <strong>{item.customerName}</strong>
                        <span className="jc-audit-member-meta">
                          {item.serviceLabel} ·{' '}
                          <strong>{item.count} abonnements actifs identiques</strong>
                        </span>
                      </div>
                      <div className="manager-line">
                        <button
                          type="button"
                          onClick={() => onOpenClient(item.customerId)}
                        >
                          <Eye size={14} aria-hidden="true" />
                          <span>Consulter la fiche</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {showMissingPhone && (
            <section className="jc-audit-section" aria-label="Fiches sans téléphone valide">
              <div className="jc-audit-section-head">
                <div className="jc-audit-section-title">
                  <PhoneOff size={15} aria-hidden="true" />
                  <h3>Fiches sans téléphone international valide ({report.missingPhoneCustomers.length})</h3>
                </div>
                <small>
                  Ajoutez un indicatif international (+226…) pour activer la relance WhatsApp directe.
                </small>
              </div>
              {report.missingPhoneCustomers.length === 0 ? (
                <p className="jc-audit-ok-line">
                  <CheckCircle2 size={14} aria-hidden="true" />
                  <span>Toutes les fiches clients actives possèdent un numéro international valide.</span>
                </p>
              ) : (
                <div className="jc-audit-member-list">
                  {report.missingPhoneCustomers.map((member) => (
                    <div key={member.id} className="jc-audit-member-row">
                      <div className="jc-audit-member-info">
                        <strong>{member.name}</strong>
                        <span className="jc-audit-member-meta">
                          {member.phone ? `Format à vérifier : ${member.phone}` : 'Aucun numéro'} ·{' '}
                          {member.activeSubscriptions} actif
                          {member.activeSubscriptions > 1 ? 's' : ''}
                          {member.totalCurrentSubscriptions > member.activeSubscriptions
                            ? ` (${member.totalCurrentSubscriptions} courant${
                                member.totalCurrentSubscriptions > 1 ? 's' : ''
                              })`
                            : ''}
                        </span>
                      </div>
                      <div className="manager-line">
                        <button type="button" onClick={() => onOpenClient(member.id)}>
                          <Eye size={14} aria-hidden="true" />
                          <span>Consulter la fiche</span>
                        </button>
                        {onArchiveClient && member.totalCurrentSubscriptions === 0 && (
                          <button
                            type="button"
                            className="jc-v2-danger"
                            onClick={() =>
                              onArchiveClient({
                                id: member.id,
                                name: member.name,
                                phone: member.phone,
                                archived_at: null,
                              })
                            }
                          >
                            <Archive size={14} aria-hidden="true" />
                            <span>Archiver</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <ConfirmDialog
        request={confirmMerge}
        busy={merging}
        onClose={() => setConfirmMerge(null)}
      />
    </div>
  );
}
