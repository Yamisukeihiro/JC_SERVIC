import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RefreshCw, Bell, BellOff, ArrowUpRight, CalendarClock } from 'lucide-react';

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

type Upcoming = {
  within_one_day: number;
  within_three_days: number;
  within_seven_days: number;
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
  revision = 0,
}: {
  client: SupabaseClient;
  onFilter: (status: string) => void;
  revision?: number;
}) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);
  const [rev, refresh] = useState(0);
  const [notifications, setNotifications] = useState(() => {
    try {
      return localStorage.getItem('jc-v2-device-reminders') === 'enabled';
    } catch {
      return false;
    }
  });
  const [notificationMessage, setNotificationMessage] = useState('');
  const notified = useRef('');

  const toggleNotifications = async () => {
    if (notifications) {
      setNotifications(false);
      try {
        localStorage.removeItem('jc-v2-device-reminders');
      } catch {}
      setNotificationMessage('Alertes de cet appareil désactivées.');
      return;
    }
    if (!('Notification' in window)) {
      setNotificationMessage(
        'Notifications indisponibles sur ce navigateur. Utilisez les rappels calendrier.'
      );
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setNotificationMessage(
          'Autorisation non accordée. Les rappels calendrier restent disponibles.'
        );
        return;
      }
      try {
        localStorage.setItem('jc-v2-device-reminders', 'enabled');
      } catch {}
      setNotifications(true);
      setNotificationMessage('Alertes activées lorsque le tableau de bord est ouvert.');
    } catch {
      setNotificationMessage('Notifications indisponibles. Utilisez les rappels calendrier.');
    }
  };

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
    if (
      !notifications ||
      !data ||
      !('Notification' in window) ||
      Notification.permission !== 'granted' ||
      !(data.counts.due_soon + data.counts.expired)
    ) {
      return;
    }
    const stamp = data.today;
    let last = '';
    try {
      last = localStorage.getItem('jc-v2-reminder-last') || '';
    } catch {}
    if (notified.current === stamp || last === stamp) return;
    notified.current = stamp;
    void (async () => {
      try {
        const title = 'JC Manager — échéances à traiter';
        const options = {
          body: 'Consultez votre tableau de bord sécurisé.',
          tag: 'jc-v2-reminders',
        };
        const reg =
          'serviceWorker' in navigator
            ? await navigator.serviceWorker.getRegistration()
            : undefined;
        if (reg?.active) await reg.showNotification(title, options);
        else new Notification(title, options);
        try {
          localStorage.setItem('jc-v2-reminder-last', stamp);
        } catch {}
      } catch {
        setNotificationMessage(
          'Alerte système indisponible. Les échéances restent visibles dans Manager.'
        );
      }
    })();
  }, [notifications, data]);

  useEffect(() => {
    let live = true;
    setData(null);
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
        if (live) setError(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [client, rev, revision]);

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
              ? `Situation au ${formatFrenchDate(data.today)} · Registre des abonnements.`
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
                <button type="button" onClick={() => void toggleNotifications()}>
                  {notifications ? (
                    <BellOff size={15} aria-hidden="true" />
                  ) : (
                    <Bell size={15} aria-hidden="true" />
                  )}
                  <span>
                    {notifications
                      ? 'Désactiver les alertes de cet appareil'
                      : 'Activer les alertes de cet appareil'}
                  </span>
                </button>
              </div>
            </div>

            {notificationMessage && (
              <p role="status" className="manager-message">
                {notificationMessage}
              </p>
            )}

            <details className="jc-v2-urgency-details">
              <summary>Détail des échéances (1, 3 et 7 jours)</summary>
              <p>Les seuils sont cumulatifs : ne pas additionner les trois compteurs.</p>
              <div className="jc-v2-urgency-row">
                {[
                  {
                    label: 'Sous 1 jour',
                    value: data.upcoming.within_one_day,
                    tone: data.upcoming.within_one_day > 0 ? 'danger' : 'neutral',
                  },
                  {
                    label: 'Sous 3 jours',
                    value: data.upcoming.within_three_days,
                    tone: data.upcoming.within_three_days > 0 ? 'warn' : 'neutral',
                  },
                  {
                    label: 'Sous 7 jours',
                    value: data.upcoming.within_seven_days,
                    tone: data.upcoming.within_seven_days > 0 ? 'info' : 'neutral',
                  },
                ].map((u) => (
                  <article key={u.label} className={`jc-v2-urgency-card is-${u.tone}`}>
                    <span>{u.label}</span>
                    <strong>{format(u.value)}</strong>
                    <small>abonnement(s)</small>
                  </article>
                ))}
              </div>
            </details>
          </div>
        </>
      )}
    </section>
  );
}
