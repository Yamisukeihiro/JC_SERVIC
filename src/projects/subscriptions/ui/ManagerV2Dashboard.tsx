import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RefreshCw, ArrowUpRight, CalendarClock } from 'lucide-react';

import { DeviceReminders } from './DeviceReminders';
import { CustomerActivity } from '../../manager/ui/CustomerActivity';
import { expiryBuckets, type Upcoming } from '../../manager/domain/subscriptionDashboard';
import './subscription-dashboard.css';

type Counts = {
  total: number;
  customers: number;
  active: number;
  due_soon: number;
  expired: number;
  pending_activation: number;
  planned: number;
  other: number;
};

type Snapshot = {
  today: string;
  counts: Counts;
  upcoming: Upcoming;
};

const format = (n: number) => n.toLocaleString('fr-FR');

const formatFrenchDate = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('fr-BF', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(iso + 'T00:00:00Z'));
  } catch {
    return iso;
  }
};

const valid = (x: unknown): x is Snapshot => {
  if (!x || typeof x !== 'object') return false;
  const r = x as Snapshot;
  const check = (v: object | undefined, keys: string[]) =>
    !!v &&
    keys.every((k) => {
      const n = (v as Record<string, unknown>)[k];
      return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
    });
  return (
    typeof r.today === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(r.today) &&
    check(r.counts, [
      'total',
      'customers',
      'active',
      'due_soon',
      'expired',
      'pending_activation',
      'planned',
      'other',
    ]) &&
    check(r.upcoming, ['within_one_day', 'within_three_days', 'within_seven_days'])
  );
};

export function ManagerV2Dashboard({
  client,
  onFilter,
  onOpenStatistics,
  revision = 0,
}: {
  client: SupabaseClient;
  onFilter: (status: string) => void;
  onOpenStatistics: (month: string) => void;
  revision?: number;
}) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);
  const [rev, refresh] = useState(0);
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') refresh((v) => v + 1);
    };
    const interval = window.setInterval(tick, 60000);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', tick);
    };
  }, []);

  useEffect(() => {
    let live = true;
    // Keep the settings form mounted during periodic background refreshes.
    setError(false);
    void (async () => {
      try {
        const r = await client.rpc('jc_dashboard_v2');
        if (r.error || !valid(r.data)) throw Error();
        const check = await client.rpc('jc_my_role');
        if (check.error || check.data !== 'owner') throw Error();
        if (live) {
          const { today, counts, upcoming } = r.data;
          setData({ today, counts, upcoming });
        }
      } catch {
        if (live) { setData(null); setError(true); }
      }
    })();
    return () => {
      live = false;
    };
  }, [client, rev, revision]);

  const buckets = data ? expiryBuckets(data.upcoming, data.counts.due_soon) : null;

  return (
    <section
      className="manager-panel jc-v2-panel jc-v2-dashboard"
      aria-label="Tableau de bord des abonnements V2"
    >
      <div className="jc-v2-dash-header">
        <div>
          <h2>Suivi des accès</h2>
          <p className="jc-v2-dash-subtitle">
            {data
              ? `Situation au ${formatFrenchDate(data.today)}`
              : 'Seules les fiches du registre actuel sont incluses.'}
          </p>
        </div>
        <button type="button" onClick={() => refresh((v) => v + 1)}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Actualiser les indicateurs</span>
        </button>
      </div>

      {error && (
        <p role="alert" className="manager-message">
          Indicateurs indisponibles. Actualisez pour réessayer.
        </p>
      )}
      {!data && !error && (
        <p role="status" className="jc-v2-loading">
          Chargement des indicateurs…
        </p>
      )}

      {data && (
        <>
          <div className="jc-v2-kpi-grid">
            {[
              {
                label: 'Abonnements actifs',
                value: data.counts.active,
                status: 'active',
                tone: 'ok',
              },
              {
                label: 'Échéances sous 7 jours',
                value: data.counts.due_soon,
                status: 'due_soon',
                tone: data.counts.due_soon > 0 ? 'warn' : 'neutral',
              },
              {
                label: 'Expirés',
                value: data.counts.expired,
                status: 'expired',
                tone: data.counts.expired > 0 ? 'danger' : 'neutral',
              },
              {
                label: 'Activation en attente',
                value: data.counts.pending_activation,
                status: 'pending_activation',
                tone: data.counts.pending_activation > 0 ? 'info' : 'neutral',
              },
              {
                label: 'Débuts planifiés',
                value: data.counts.planned,
                status: 'planned',
                tone: 'neutral',
              },
            ].map((m) => (
              <article key={m.status} className={`manager-card jc-v2-kpi-card is-${m.tone}`}>
                <button
                  type="button"
                  className="jc-v2-kpi-action"
                  onClick={() => onFilter(m.status)}
                >
                  <span className="jc-v2-kpi-label">{m.label}</span>
                  <strong>{format(m.value)}</strong>
                  <ArrowUpRight size={16} aria-hidden="true" />
                </button>
              </article>
            ))}
          </div>

          <p className="jc-v2-summary-meta">
            Les abonnements qui expirent sous 7 jours sont inclus dans les actifs.
          </p>
          {data.counts.due_soon > 0 && (
            <details className="jc-v2-urgency-details">
              <summary>Répartition des échéances sur 7 jours</summary>
              {buckets ? (
                <div className="jc-v2-urgency-row">
                  {buckets.map((bucket) => (
                    <article key={bucket.label} className="jc-v2-urgency-card">
                      <span>{bucket.label}</span>
                      <strong>{format(bucket.value)}</strong>
                    </article>
                  ))}
                </div>
              ) : <p>Répartition indisponible. Actualisez les indicateurs.</p>}
            </details>
          )}

          <CustomerActivity
            key={data.today.slice(0, 7)}
            client={client}
            today={data.today}
            revision={rev + revision}
            onOpen={onOpenStatistics}
          />

          <div className="jc-v2-reminders-box">
            <div className="jc-v2-reminders-head">
              <div>
                <h3>
                  <CalendarClock size={17} aria-hidden="true" />
                  <span>Rappels à traiter</span>
                </h3>
                <p>Vérifiez les périodes déjà prévues avant de relancer un client.</p>
              </div>
              <div className="jc-v2-reminders-actions">
                <button
                  type="button"
                  className="jc-v2-primary"
                  onClick={() => onFilter('due_soon')}
                >
                  <span>Traiter les échéances</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </button>
              </div>
            </div>

            <DeviceReminders client={client} today={data.today}
              hasDue={data.counts.due_soon + data.counts.expired > 0} />
          </div>
        </>
      )}
    </section>
  );
}
