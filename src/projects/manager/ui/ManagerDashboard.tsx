import React from 'react';
import {
  Wallet,
  ShoppingBag,
  Users,
  CalendarClock,
  ShieldCheck,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { formatFCFA } from '../../../data/services';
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
  busy = false,
  embedded = false,
}: {
  state: DashboardState;
  onRefresh?: () => void;
  onSignOut?: () => void;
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
    <main className="manager-shell">
      {header}
      <section className="manager-panel" role="status">
        <AlertCircle size={24} aria-hidden="true" />
        <h2>{title}</h2>
        <p>{detail}</p>
        {state.kind === 'unconfigured' && (
          <a className="manager-return-store" href="/">
            Retour à la boutique
          </a>
        )}
        {onRefresh && state.kind === 'error' && (
          <button type="button" disabled={busy} onClick={onRefresh}>
            Réessayer
          </button>
        )}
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
      name: 'Encaissements du mois',
      value: formatFCFA(metrics.receivedThisMonth),
      note: 'Règlements vérifiés ce mois-ci',
      icon: Wallet,
    },
    {
      name: 'Commandes à traiter',
      value: String(metrics.pendingCount),
      note: 'En attente ou confirmées',
      icon: ShoppingBag,
    },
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

      <section aria-label="Indicateurs commerciaux" className="manager-grid">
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
          <h2>Suivi des règlements</h2>
          <dl>
            <div>
              <dt>Encaissements cumulés</dt>
              <dd>{formatFCFA(metrics.receivedAllTime)}</dd>
            </div>
            <div>
              <dt>Solde restant des commandes confirmées</dt>
              <dd>{formatFCFA(metrics.outstandingConfirmed)}</dd>
            </div>
          </dl>
        </section>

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
