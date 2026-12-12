import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  RefreshCw,
  Bell,
  BellOff,
  ArrowUpRight,
  AlertTriangle,
  CalendarClock,
  Wallet,
} from 'lucide-react';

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

type Finance = {
  store_verified: number;
  manual_verified: number;
  store_allocated: number;
  manual_allocated: number;
  unknown_price_periods: number;
  unallocated_periods: number;
  manual_refunded: number;
  store_refunded: number;
  reference_conflicts: number;
};

type Snapshot = {
  today: string;
  counts: Counts;
  upcoming: Upcoming;
  finance: Finance;
};

const format = (n: number) => n.toLocaleString('fr-FR');
const money = (n: number) => format(n) + ' FCFA';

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
    check(r.upcoming, ['within_one_day', 'within_three_days', 'within_seven_days']) &&
    check(r.finance, [
      'store_verified',
      'manual_verified',
      'store_allocated',
      'manual_allocated',
      'unknown_price_periods',
      'unallocated_periods',
      'manual_refunded',
      'store_refunded',
      'reference_conflicts',
    ])
  );
};

export function ManagerV2Dashboard({
  client,
  onFilter,
  onFinance,
  financeOnly = false,
}: {
  client: SupabaseClient;
  onFilter: (status: string) => void;
  onFinance: () => void;
  financeOnly?: boolean;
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
      setNotificationMessage(
        'Notifications indisponibles. Utilisez les rappels calendrier.'
      );
    }
  };

  useEffect(() => {
    if (financeOnly) return;
    const tick = () => {
      if (document.visibilityState === 'visible') refresh((v) => v + 1);
    };
    const interval = window.setInterval(tick, 60000);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', tick);
    };
  }, [financeOnly]);

  useEffect(() => {
    if (
      financeOnly ||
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
  }, [financeOnly, notifications, data]);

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
        if (live) setData(r.data);
      } catch {
        if (live) setError(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [client, rev]);

  return (
    <section
      className="manager-panel jc-v2-panel jc-v2-dashboard"
      aria-label={
        financeOnly ? 'Rapprochement financier V2' : 'Tableau de bord des abonnements V2'
      }
    >
      <div className="jc-v2-dash-header">
        <div>
          <span className="manager-eyebrow">
            {financeOnly ? 'FINANCE V2' : 'REGISTRE CANONIQUE V2'}
          </span>
          <h2>
            {financeOnly
              ? 'Rapprochement financier des abonnements'
              : 'Pilotage des abonnements V2'}
          </h2>
          <p className="jc-v2-dash-subtitle">
            {data
              ? `Situation au ${formatFrenchDate(data.today)} (UTC) · Registre canonique uniquement.`
              : 'Indicateurs du registre canonique uniquement. Les anciennes fiches non reprises ne sont pas incluses dans les volumes d’abonnements.'}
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
          Chargement des indicateurs V2…
        </p>
      )}

      {data && (
        <>
          {!financeOnly && (
            <>
              <div className="jc-v2-kpi-grid">
                {[
                  {
                    label: 'Abonnements',
                    value: data.counts.total,
                    status: 'all',
                    tone: 'neutral',
                  },
                  {
                    label: 'Actifs',
                    value: data.counts.active,
                    status: 'active',
                    tone: 'ok',
                  },
                  {
                    label: 'À renouveler sous 7 jours',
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
                    label: 'Planifiés',
                    value: data.counts.planned,
                    status: 'planned',
                    tone: 'neutral',
                  },
                ].map((m) => (
                  <article
                    key={m.status}
                    className={`manager-card jc-v2-kpi-card is-${m.tone}`}
                  >
                    <p className="jc-v2-kpi-label">{m.label}</p>
                    <strong>{format(m.value)}</strong>
                    <button
                      type="button"
                      className="jc-v2-kpi-action"
                      onClick={() => onFilter(m.status)}
                    >
                      <span>Consulter</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  </article>
                ))}
              </div>

              <p className="jc-v2-summary-meta">
                {format(data.counts.customers)} client(s) distinct(s) · {format(data.counts.other)}{' '}
                fiche(s) dans les autres états. Les anciennes fiches non reprises ne sont pas
                incluses.
              </p>

              <div className="jc-v2-reminders-box">
                <div className="jc-v2-reminders-head">
                  <div>
                    <h3>
                      <CalendarClock size={17} aria-hidden="true" />
                      <span>Échéances &amp; rappels à traiter</span>
                    </h3>
                    <p>
                      Seuils cumulatifs. Aucun message n’est envoyé automatiquement : vous gardez le
                      contrôle sur chaque relance.
                    </p>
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
              </div>
            </>
          )}

          <div className="jc-v2-finance-block">
            <div className="jc-v2-reminders-head">
              <div>
                <h3>
                  <Wallet size={17} aria-hidden="true" />
                  <span>Suivi financier — sources distinctes</span>
                </h3>
                <p>
                  {format(data.finance.unknown_price_periods)} période(s) sans prix convenu ·{' '}
                  {format(data.finance.unallocated_periods)} période(s) sans affectation.
                </p>
              </div>
              {!financeOnly && (
                <button type="button" onClick={onFinance}>
                  <span>Ouvrir la finance</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </button>
              )}
            </div>

            {data.finance.reference_conflicts > 0 && (
              <p role="alert" className="manager-message">
                <AlertTriangle size={16} aria-hidden="true" />{' '}
                {data.finance.reference_conflicts} référence(s) commune(s) Store/manuel à
                rapprocher. Aucun total combiné.
              </p>
            )}

            <div className="jc-v2-finance-columns">
              <div className="jc-v2-finance-col">
                <h4>Source Boutique (Store)</h4>
                <dl>
                  <div>
                    <dt>Règlements Store vérifiés</dt>
                    <dd>{money(data.finance.store_verified)}</dd>
                  </div>
                  <div>
                    <dt>Store affecté aux périodes V2</dt>
                    <dd>{money(data.finance.store_allocated)}</dd>
                  </div>
                  <div>
                    <dt>Remboursements Store constatés V2</dt>
                    <dd>{money(data.finance.store_refunded)}</dd>
                  </div>
                </dl>
              </div>

              <div className="jc-v2-finance-col">
                <h4>Source Manuelle (V2)</h4>
                <dl>
                  <div>
                    <dt>Règlements manuels V2 enregistrés</dt>
                    <dd>{money(data.finance.manual_verified)}</dd>
                  </div>
                  <div>
                    <dt>Manuel affecté aux périodes V2</dt>
                    <dd>{money(data.finance.manual_allocated)}</dd>
                  </div>
                  <div>
                    <dt>Remboursements manuels constatés V2</dt>
                    <dd>{money(data.finance.manual_refunded)}</dd>
                  </div>
                </dl>
              </div>
            </div>

            <p className="jc-v2-summary-meta">
              Les tarifs de référence ne sont pas des encaissements. Une absence d’affectation ne
              prouve pas un impayé. Les deux sources ne sont pas additionnées tant que leur
              rapprochement n’est pas validé. Les remboursements V2 sont présentés séparément et ne
              modifient pas la trésorerie historique Store.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
