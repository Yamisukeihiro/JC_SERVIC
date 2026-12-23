import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Check,
  Copy,
  Eye,
  Mail,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import {
  buildSharedAccountsSummary,
  type AccountHealthState,
  type SharedAccountSeatRow,
} from '../domain/sharedAccounts';
import {
  EmptyState,
  FeedbackBanner,
  LoadingState,
  StatusBadge,
  type StatusTone,
} from '../../../shared/ui/ManagerPrimitives';

type AccountsFilter = 'all' | 'watch' | 'available' | 'unassigned';

const PAGE_SIZE = 30;
const MAX_PAGES = 60;
const DETAIL_BATCH_SIZE = 10;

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
};

const HEALTH_TONE: Record<AccountHealthState, StatusTone> = {
  available: 'ok',
  full: 'warn',
  overloaded: 'danger',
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

export function SharedAccountsView({
  client,
  revision,
  onOpenSubscription,
}: {
  client: SupabaseClient;
  revision: number;
  onOpenSubscription: (subscriptionId: string) => void;
}) {
  const [rows, setRows] = useState<SharedAccountSeatRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AccountsFilter>('all');
  const [capacityOverrides, setCapacityOverrides] = useState<Record<string, number>>({});
  const [copiedEmail, setCopiedEmail] = useState('');

  useEffect(() => {
    let live = true;
    setLoading(true);
    setFailed(false);

    void (async () => {
      try {
        const activeRows: Array<Omit<SharedAccountSeatRow, 'assigned_email' | 'note'>> = [];

        for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex += 1) {
          const res = await client.rpc('jc_list_subscriptions_v2', {
            p_query: '',
            p_status: 'all',
            p_offset: pageIndex * PAGE_SIZE,
            p_customer: null,
          });
          if (res.error || !res.data || typeof res.data !== 'object') {
            throw Error('List failed');
          }
          const payload = res.data as {
            count?: number;
            rows?: Array<Omit<SharedAccountSeatRow, 'assigned_email' | 'note'>>;
          };
          const chunk = Array.isArray(payload.rows) ? payload.rows : [];
          activeRows.push(...chunk);
          const total = typeof payload.count === 'number' ? payload.count : activeRows.length;
          if (chunk.length < PAGE_SIZE || activeRows.length >= total) break;
        }

        const trackedStatuses = new Set(['active', 'due_soon', 'pending_activation', 'planned']);
        const tracked = activeRows.filter((r) => trackedStatuses.has(r.status));
        const hydrated: SharedAccountSeatRow[] = [];

        for (let i = 0; i < tracked.length; i += DETAIL_BATCH_SIZE) {
          const batch = tracked.slice(i, i + DETAIL_BATCH_SIZE);
          const details = await Promise.all(
            batch.map(async (item) => {
              try {
                const detailRes = await client.rpc('jc_subscription_detail_v2', {
                  p_subscription: item.id,
                  p_offset: 0,
                });
                const d =
                  !detailRes.error && detailRes.data && typeof detailRes.data === 'object'
                    ? (detailRes.data as { assigned_email?: string; note?: string })
                    : null;
                return {
                  ...item,
                  assigned_email: typeof d?.assigned_email === 'string' ? d.assigned_email : '',
                  note: typeof d?.note === 'string' ? d.note : '',
                } as SharedAccountSeatRow;
              } catch {
                return { ...item, assigned_email: '', note: '' } as SharedAccountSeatRow;
              }
            })
          );
          hydrated.push(...details);
        }

        if (live) {
          setRows(hydrated);
          setLoading(false);
        }
      } catch {
        if (live) {
          setFailed(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      live = false;
    };
  }, [client, revision, localRefresh]);

  const summary = useMemo(
    () => buildSharedAccountsSummary(rows, capacityOverrides),
    [rows, capacityOverrides]
  );

  const normalizedQuery = normalizeSearchText(query);

  const visibleGroups = useMemo(() => {
    if (filter === 'unassigned') return [];
    return summary.groups.filter((group) => {
      if (filter === 'watch' && group.health === 'available') return false;
      if (filter === 'available' && group.health !== 'available') return false;
      if (!normalizedQuery) return true;
      if (normalizeSearchText(group.email).includes(normalizedQuery)) return true;
      if (normalizeSearchText(group.serviceFamily).includes(normalizedQuery)) return true;
      return group.members.some(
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
  }, [summary.groups, filter, normalizedQuery]);

  const visibleUnassigned = useMemo(() => {
    if (filter !== 'all' && filter !== 'unassigned') return [];
    return summary.unassignedActive.filter((item) => {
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
  }, [summary.unassignedActive, filter, normalizedQuery]);

  const adjustCapacity = (key: string, current: number, delta: number) => {
    const next = Math.max(1, Math.min(50, current + delta));
    setCapacityOverrides((prev) => ({ ...prev, [key]: next }));
  };

  const copyEmail = (email: string) => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(email).then(() => {
        setCopiedEmail(email);
        window.setTimeout(() => setCopiedEmail((c) => (c === email ? '' : c)), 1800);
      });
    }
  };

  return (
    <div className="jc-shared-accounts">
      <div className="jc-shared-kpi-strip" role="group" aria-label="Synthèse des comptes partagés">
        <div>
          <span>Comptes suivis</span>
          <strong>{loading ? '—' : summary.totalAccounts}</strong>
          <small>Adresses e-mail attribuées</small>
        </div>
        <div>
          <span>Places occupées</span>
          <strong>{loading ? '—' : summary.totalOccupiedSeats}</strong>
          <small>Accès actifs ou planifiés</small>
        </div>
        <div>
          <span>Complets / surchargés</span>
          <strong>
            {loading ? '—' : summary.fullAccounts + summary.overloadedAccounts}
          </strong>
          <small>
            {loading
              ? 'Analyse…'
              : summary.overloadedAccounts > 0
                ? `${summary.overloadedAccounts} en surcharge`
                : `${summary.availableAccounts} avec place(s) libre(s)`}
          </small>
        </div>
        <div>
          <span>Actifs sans e-mail</span>
          <strong>{loading ? '—' : summary.unassignedActiveCount}</strong>
          <small>À rattacher à un compte</small>
        </div>
      </div>

      <div className="jc-office-toolbar">
        <label>
          <span className="jc-inline-label">
            <Search size={14} aria-hidden="true" />
            Rechercher un compte ou client
          </span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="E-mail, service, nom du client…"
            maxLength={120}
          />
        </label>

        <div className="jc-shared-filter-seg" role="group" aria-label="Filtrer les comptes">
          <button
            type="button"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            Tous ({summary.totalAccounts})
          </button>
          <button
            type="button"
            aria-pressed={filter === 'watch'}
            onClick={() => setFilter('watch')}
          >
            Complets / surcharge ({summary.fullAccounts + summary.overloadedAccounts})
          </button>
          <button
            type="button"
            aria-pressed={filter === 'available'}
            onClick={() => setFilter('available')}
          >
            Disponibles ({summary.availableAccounts})
          </button>
          <button
            type="button"
            aria-pressed={filter === 'unassigned'}
            onClick={() => setFilter('unassigned')}
          >
            Sans e-mail ({summary.unassignedActiveCount})
          </button>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => setLocalRefresh((v) => v + 1)}
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : undefined} aria-hidden="true" />
          <span>Actualiser</span>
        </button>
      </div>

      {failed && (
        <FeedbackBanner
          tone="error"
          message="Impossible de charger la répartition des comptes partagés. Actualisez pour réessayer."
        />
      )}

      {loading ? (
        <LoadingState label="Analyse des places par compte partagé…" />
      ) : (
        <>
          {filter !== 'unassigned' && (
            visibleGroups.length > 0 ? (
              <div className="jc-shared-account-list">
                {visibleGroups.map((group) => {
                  const fillWidth = Math.min(100, Math.max(4, group.occupancyPercent));
                  const barClass =
                    group.health === 'overloaded'
                      ? 'jc-shared-bar-danger'
                      : group.health === 'full'
                        ? 'jc-shared-bar-warn'
                        : 'jc-shared-bar-ok';
                  return (
                    <article key={group.key} className="jc-shared-account-block">
                      <header className="jc-shared-account-head">
                        <div className="jc-shared-account-id">
                          <div className="jc-shared-email-row">
                            <Mail size={15} aria-hidden="true" />
                            <strong>{group.email}</strong>
                            <button
                              type="button"
                              className="jc-shared-copy-btn"
                              onClick={() => copyEmail(group.email)}
                              aria-label={`Copier l’adresse ${group.email}`}
                              title="Copier l’adresse e-mail"
                            >
                              {copiedEmail === group.email ? (
                                <Check size={13} aria-hidden="true" />
                              ) : (
                                <Copy size={13} aria-hidden="true" />
                              )}
                              <span>{copiedEmail === group.email ? 'Copié' : 'Copier'}</span>
                            </button>
                          </div>
                          <p className="jc-shared-account-meta">
                            <span>{group.serviceFamily}</span>
                            {group.nextExpiry && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Prochaine échéance : {formatDate(group.nextExpiry)}</span>
                              </>
                            )}
                            {group.dueSoonCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{group.dueSoonCount} à renouveler sous 7 j</span>
                              </>
                            )}
                          </p>
                        </div>

                        <div className="jc-shared-account-capacity">
                          <StatusBadge tone={HEALTH_TONE[group.health]}>
                            {HEALTH_LABEL[group.health]}
                          </StatusBadge>
                          <div className="jc-shared-ratio-block">
                            <strong className="jc-shared-ratio">
                              {group.occupiedCount} / {group.capacity} place{group.capacity > 1 ? 's' : ''}
                            </strong>
                            <span className="jc-shared-seats-left">
                              {group.health === 'overloaded'
                                ? `+${group.occupiedCount - group.capacity} en trop`
                                : group.availableSeats === 0
                                  ? 'Aucune place libre'
                                  : `${group.availableSeats} libre${group.availableSeats > 1 ? 's' : ''}`}
                            </span>
                          </div>
                          <div
                            className="jc-shared-cap-stepper"
                            role="group"
                            aria-label={`Capacité maximale de ${group.email}`}
                          >
                            <button
                              type="button"
                              aria-label="Réduire la capacité maximale"
                              disabled={group.capacity <= 1}
                              onClick={() => adjustCapacity(group.key, group.capacity, -1)}
                            >
                              <Minus size={13} aria-hidden="true" />
                            </button>
                            <span title="Capacité maximale (places)">Max {group.capacity}</span>
                            <button
                              type="button"
                              aria-label="Augmenter la capacité maximale"
                              disabled={group.capacity >= 50}
                              onClick={() => adjustCapacity(group.key, group.capacity, 1)}
                            >
                              <Plus size={13} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </header>

                      <svg
                        className="jc-shared-progress-svg"
                        viewBox="0 0 100 6"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <rect x="0" y="0" width="100" height="6" rx="2" className="jc-shared-bar-bg" />
                        <rect x="0" y="0" width={fillWidth} height="6" rx="2" className={barClass} />
                      </svg>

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
                            {group.members.map((member) => (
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
                                  <StatusBadge tone={STATUS_TONE[member.status] ?? 'neutral'}>
                                    {STATUS_LABELS[member.status] ?? member.status}
                                  </StatusBadge>
                                </td>
                                <td className="is-num">
                                  {formatDate(member.ends_on ?? member.latest_ends_on)}
                                </td>
                                <td className="is-num">
                                  <button
                                    type="button"
                                    className="jc-shared-open-btn"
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
                    </article>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                title={
                  query || filter !== 'all'
                    ? 'Aucun compte partagé ne correspond à ce filtre.'
                    : 'Aucun compte partagé suivi pour le moment.'
                }
                description={
                  query || filter !== 'all'
                    ? 'Modifiez votre recherche ou affichez tous les comptes.'
                    : 'Renseignez l’adresse e-mail attribuée sur vos abonnements pour suivre automatiquement le nombre de places occupées par compte.'
                }
              />
            )
          )}

          {visibleUnassigned.length > 0 && (
            <section className="jc-shared-unassigned" aria-label="Abonnements actifs sans adresse e-mail">
              <div className="jc-shared-unassigned-head">
                <div>
                  <h3>
                    <Users size={16} aria-hidden="true" />
                    <span>Abonnements actifs sans e-mail attribué ({visibleUnassigned.length})</span>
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
                          {item.displayed_formula_label ||
                            item.formula_label ||
                            item.historical_label}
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
    </div>
  );
}
