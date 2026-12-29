import { SupplierExpiryEditor } from './SupplierExpiry';
import { hasLaterPeriod } from '../domain/subscriptionLifecycle';
import { reminderLabel } from '../domain/localManager';
import { readTrackingRows } from '../domain/subscriptionTracking';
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
  exceedsSupplierValidity,
  seatEnd,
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

type AccountsFilter = 'all' | 'alerts' | 'watch' | 'available' | 'unassigned';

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
  expired: 'Expiré',
};

const HEALTH_TONE: Record<AccountHealthState, StatusTone> = {
  available: 'ok',
  full: 'warn',
  overloaded: 'danger',
  expired: 'danger',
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
  const [today, setToday] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AccountsFilter>('all');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [supplierNotice, setSupplierNotice] = useState('');
  const [copiedEmail, setCopiedEmail] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setRows([]);
    setFailed(false);
    setSaveError('');
    void readTrackingRows<SharedAccountSeatRow>(client, 'accounts', controller.signal)
      .then(data => {
        if (!controller.signal.aborted) {
          setToday(data.today);
          setRows(data.rows);
        }
      }).catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, revision, localRefresh]);

  const summary = useMemo(() => buildSharedAccountsSummary(rows, {}, today), [rows, today]);

  const normalizedQuery = normalizeSearchText(query);

  const visibleGroups = useMemo(() => {
    if (filter === 'unassigned') return [];
    return summary.groups.filter((group) => {
      if (filter === 'watch' && group.health !== 'full' && group.health !== 'overloaded') return false;
      if (filter === 'alerts' && !group.needsAttention) return false;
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
    return summary.unassigned.filter((item) => {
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
  }, [summary.unassigned, filter, normalizedQuery]);

  async function adjustCapacity(member: SharedAccountSeatRow, capacity: number) {
    if (saving || !member.account_key) return;
    setSaving(true);
    setSaveError('');
    try {
      const res = await client.rpc('jc_set_account_capacity_v2', {
        p_id: member.id, p_key: member.account_key, p_old: member.capacity ?? null, p_capacity: capacity,
      });
      if (res.error || res.data !== capacity) throw Error();
      setRows(list => list.map(row => row.account_key === member.account_key ? { ...row, capacity } : row));
    } catch {
      setSaveError('Capacité non confirmée. Actualisez les comptes avant de réessayer.');
    } finally {
      setSaving(false);
    }
  }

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
          <small>{summary.attentionCount} à vérifier</small>
        </div>
        <div>
          <span>Places occupées</span>
          <strong>{loading ? '—' : summary.totalOccupiedSeats}</strong>
          <small>Accès actifs</small>
        </div>
        <div>
          <span>Places réservées</span>
          <strong>{loading ? '—' : summary.totalReservedSeats}</strong>
          <small>Planifiées ou à activer</small>
        </div>
        <div>
          <span>Places libres</span>
          <strong>{loading ? '—' : summary.totalAvailableSeats}</strong>
          <small>Hors comptes expirés</small>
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
          <button type="button" aria-pressed={filter === 'alerts'} onClick={() => setFilter('alerts')}>
            À vérifier ({summary.attentionCount})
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
            Sans e-mail ({summary.unassigned.length})
          </button>
        </div>

        <button
          type="button"
          disabled={loading || saving}
          onClick={() => setLocalRefresh((v) => v + 1)}
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : undefined} aria-hidden="true" />
          <span>Actualiser</span>
        </button>
      </div>

      {supplierNotice && (
        <FeedbackBanner tone="success" message={supplierNotice} onDismiss={() => setSupplierNotice('')} />
      )}
      {saveError && <FeedbackBanner tone="error" message={saveError} />}
      {failed && (
        <FeedbackBanner
          tone="error"
          message="Impossible de charger la répartition des comptes partagés. Actualisez pour réessayer."
        />
      )}

      {loading ? (
        <LoadingState label="Analyse des places par compte partagé…" />
      ) : failed ? null : (
        <>
          {filter !== 'unassigned' && (
            visibleGroups.length > 0 ? (
              <div className="jc-shared-account-list">
                {visibleGroups.map((group) => {
                  const occupiedWidth = Math.min(100, group.occupiedCount / group.capacity * 100);
                  const reservedWidth = Math.min(100 - occupiedWidth, group.reservedCount / group.capacity * 100);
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
                                <span>Prochaine échéance client le {formatDate(group.nextExpiry)}</span>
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
                            {group.interrupted ? 'Interrompu' : HEALTH_LABEL[group.health]}
                          </StatusBadge>
                          <div className="jc-shared-ratio-block">
                            <strong className="jc-shared-ratio">
                              {group.committedCount} / {group.capacity} place{group.capacity > 1 ? 's' : ''}
                            </strong>
                            {group.health === 'overloaded' &&
                              <span className="jc-shared-seats-left">{group.committedCount - group.capacity} en trop</span>}
                          </div>
                          <div
                            className="jc-shared-cap-stepper"
                            role="group"
                            aria-label={`Capacité maximale pour ${group.serviceFamily} de ${group.email}`}
                          >
                            <button
                              type="button"
                              aria-label="Réduire la capacité maximale"
                              disabled={saving || !group.members[0].account_key || group.capacity <= 1}
                              onClick={() => void adjustCapacity(group.members[0], group.capacity - 1)}
                            >
                              <Minus size={13} aria-hidden="true" />
                            </button>
                            <span title="Capacité maximale (places)">Max {group.capacity}</span>
                            <button
                              type="button"
                              aria-label="Augmenter la capacité maximale"
                              disabled={saving || !group.members[0].account_key || group.capacity >= 50}
                              onClick={() => void adjustCapacity(group.members[0], group.capacity + 1)}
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
                        <rect x="0" y="0" width={occupiedWidth} height="6" className="jc-shared-bar-ok" />
                        <rect x={occupiedWidth} y="0" width={reservedWidth} height="6" className="jc-shared-bar-warn" />
                      </svg>
                      <div className="jc-places-summary">
                        <span>{group.occupiedCount} occupée{group.occupiedCount === 1 ? '' : 's'}</span>
                        <span>{group.reservedCount} réservée{group.reservedCount === 1 ? '' : 's'}</span>
                        <span>{group.availableSeats} libre{group.availableSeats === 1 ? '' : 's'}</span>
                      </div>
                      <SupplierExpiryEditor client={client} group={group} today={today} onSaved={(expires, renewed) => {
                        setSupplierNotice('');
                        if (expires && (renewed || group.gaps.length || group.supplierStart)) {
                          setSupplierNotice(renewed ? 'Renouvellement fournisseur enregistré.' : 'Date fournisseur enregistrée.');
                          setLocalRefresh(v => v + 1);
                          return;
                        }
                        setRows(list => list.map(row => row.account_key === group.key
                          ? { ...row, supplier_expires_on: expires, supplier_renewed_from: null,
                              supplier_gaps: [], supplier_gap: false } : row));
                      }} />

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
                                  {member.status === 'due_soon' && hasLaterPeriod(member)
                                    ? <StatusBadge tone="ok">Actif</StatusBadge>
                                    : <StatusBadge tone={STATUS_TONE[member.status] ?? 'neutral'}>
                                        {STATUS_LABELS[member.status] ?? member.status}
                                      </StatusBadge>}
                                </td>
                                <td className="is-num">
                                  {formatDate(seatEnd(member))}
                                  {hasLaterPeriod(member) && <small>Renouvellement inclus</small>}
                                  {exceedsSupplierValidity(seatEnd(member), group.supplierEnd) &&
                                    <small className="jc-provider-overrun">Dépasse la validité</small>}
                                  {member.supplier_gap &&
                                    <small className="jc-provider-overrun">Interruption fournisseur</small>}
                                </td>
                                <td className="is-num">
                                  <button
                                    type="button"
                                    className="jc-shared-open-btn"
                                    aria-label={'Fiche de ' + member.customer_name}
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
                    ? filter === 'alerts' && !query ? 'Aucune alerte sur les comptes suivis.' : 'Aucun compte partagé ne correspond à ce filtre.'
                    : 'Aucun compte partagé suivi pour le moment.'
                }
                description={
                  query || filter !== 'all'
                    ? filter === 'alerts' && !query
                      ? 'Seuls les comptes avec une date renseignée permettent de vérifier la couverture fournisseur.'
                      : 'Modifiez votre recherche ou affichez tous les comptes.'
                    : 'Renseignez l’adresse e-mail attribuée sur vos abonnements pour suivre automatiquement le nombre de places occupées par compte.'
                }
              />
            )
          )}

          {visibleUnassigned.length > 0 && (
            <section className="jc-shared-unassigned" aria-label="Abonnements sans adresse e-mail">
              <div className="jc-shared-unassigned-head">
                <div>
                  <h3>
                    <Users size={16} aria-hidden="true" />
                    <span>Abonnements sans e-mail attribué ({visibleUnassigned.length})</span>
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
                          {reminderLabel(item.historical_label, item.displayed_formula_label || item.formula_label)}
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
