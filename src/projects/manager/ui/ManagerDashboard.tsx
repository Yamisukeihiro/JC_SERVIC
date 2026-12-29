import React from 'react';
import {
  Users,
  CalendarClock,
  ShieldCheck,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { canAccessDashboard } from '../domain/dashboard';
import { parseAggregate, type ManagerAggregate } from '../domain/aggregate';
import '../../../manager/manager.css';

export type DashboardState =
  | { kind: 'unconfigured' }
  | { kind: 'loading' }
  | { kind: 'denied' }
  | { kind: 'error' }
  | { kind: 'ready'; aggregate: ManagerAggregate };

export function ManagerDashboard({
  state,
  onRefresh,
  onSignOut,
  onStartPreview,
  busy = false,
  embedded = false,
}: {
  state: DashboardState;
  onRefresh?: () => void;
  onSignOut?: () => void;
  onStartPreview?: () => void;
  busy?: boolean;
  embedded?: boolean;
}) {
  const header = (
    <header className="manager-header">
      <div>
        <span className="manager-brand">JC SERVICES / ESPACE PRIVÉ</span>
        <h1>Vue d&apos;ensemble</h1>
      </div>
      {onSignOut && (
        <button type="button" disabled={busy} onClick={onSignOut}>
          Se déconnecter
        </button>
      )}
    </header>
  );

  const shell = (title: string, detail: string) => (
    <main className="manager-shell manager-login manager-access">
      <aside className="manager-access-intro">
        <img src="/brands/jc-services.svg" alt="JC Services" width={60} height={60} />
        <span className="manager-access-kicker">ESPACE DE GESTION</span>
        <h2>Pilotez vos abonnements.</h2>
        <p>
          Suivez vos fiches clients, les activations, les renouvellements à venir et vos rappels WhatsApp depuis un cockpit unifié.
        </p>
        <div className="manager-access-security">
          <span>Accès privé réservé à l’équipe</span>
          <span>Registre clients, tarifs et promotions</span>
        </div>
        <a href="/">← Retour à la boutique JC Services</a>
      </aside>
      <section className="manager-panel manager-status-card" role="status">
        <span className="manager-brand">JC SERVICES / ESPACE PRIVÉ</span>
        <div className="manager-status-icon">
          <AlertCircle size={22} aria-hidden="true" />
        </div>
        <h1 className="manager-access-title">{title}</h1>
        <p className="manager-access-sub">{detail}</p>
        <div className="manager-line">
          {state.kind === 'unconfigured' && onStartPreview && (
            <button type="button" className="jc-v2-primary" onClick={onStartPreview}>
              Ouvrir l’aperçu interactif
            </button>
          )}
          {state.kind === 'unconfigured' && (
            <a className="manager-return-store" href="/">
              Retour à la boutique
            </a>
          )}
          {onRefresh && state.kind === 'error' && (
            <button type="button" className="jc-v2-primary" disabled={busy} onClick={onRefresh}>
              Réessayer
            </button>
          )}
          {onSignOut && (
            <button type="button" disabled={busy} onClick={onSignOut}>
              Se déconnecter
            </button>
          )}
        </div>
      </section>
    </main>
  );

  if (state.kind === 'unconfigured') {
    return shell(
      'Espace non configuré',
      'La connexion sécurisée à la base de développement doit être configurée avant toute utilisation.'
    );
  }
  if (state.kind === 'loading') {
    return shell('Chargement', 'Récupération des données autorisées.');
  }
  if (state.kind === 'denied') {
    return shell('Accès refusé', 'Un compte de membre habilité est nécessaire.');
  }
  if (state.kind === 'error') {
    return shell(
      'Données indisponibles',
      'Les indicateurs ne peuvent pas être affichés. Réessayez après vérification de la connexion.'
    );
  }
  if (!canAccessDashboard(state.aggregate.role)) {
    return shell('Accès refusé', 'Un compte habilité est nécessaire.');
  }

  let metrics;
  try {
    metrics = parseAggregate(state.aggregate);
  } catch {
    return shell(
      'Données incohérentes',
      'Les indicateurs sont masqués jusqu’à vérification des données.'
    );
  }

  const cards = [
    {
      name: 'Clients',
      value: String(metrics.customerCount),
      note: 'Fiches enregistrées',
      icon: Users,
    },
    {
      name: 'Accès Store en cours',
      value: String(metrics.activeSubscriptions),
      note: 'Selon les dates de service',
      icon: CalendarClock,
    },
  ];

  const formattedToday = new Intl.DateTimeFormat('fr-BF', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(state.aggregate.today + 'T00:00:00Z'));

  return (
    <div className={embedded ? 'manager-dashboard' : 'manager-shell'}>
      {!embedded && header}
      <div className="manager-meta">
        <span>
          <ShieldCheck size={16} aria-hidden="true" />
          {state.aggregate.role === 'owner' ? 'Propriétaire' : 'Opérateur'} · Bilan historique du{' '}
          {formattedToday}
        </span>
        {onRefresh && (
          <button type="button" disabled={busy} onClick={onRefresh}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Actualiser</span>
          </button>
        )}
      </div>

      <section aria-label="Clients et abonnements" className="manager-grid">
        {cards.map(({ name, value, note, icon: Icon }) => (
          <article key={name} className="manager-card">
            <Icon size={20} aria-hidden="true" />
            <p>{name}</p>
            <strong>{value}</strong>
            <small>{note}</small>
          </article>
        ))}
      </section>

      <div className="manager-bilan">
        <section className="manager-panel">
          <h2>Échéances des abonnements</h2>
          <dl>
            <div>
              <dt>Expirations dans les 7 prochains jours</dt>
              <dd>{metrics.dueWithin7Days}</dd>
            </div>
            <div>
              <dt>Abonnements arrivés à échéance</dt>
              <dd>{metrics.expiredCount}</dd>
            </div>
          </dl>
        </section>
      </div>

      <p className="manager-footnote">Dates et échéances en heure de Ouagadougou (UTC).</p>
    </div>
  );
}
