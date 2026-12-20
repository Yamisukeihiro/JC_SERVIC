import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Users,
  ShieldCheck,
  CalendarClock,
  Library,
  LogOut,
  ArrowUpRight,
  Settings,
  BellRing,
  Sun,
  Moon,
  RefreshCw,
  Menu,
  X,
  Download,
  Tag,
} from 'lucide-react';
import { ManagerOperations, type ManagerModule } from './ManagerOperations';
import type { StaffRole } from '../domain/dashboard';
import { ManagerV2Dashboard } from '../../subscriptions/ui/ManagerV2Dashboard';
import { ManagerMigrationV2 } from '../../subscriptions/ui/ManagerMigrationV2';
import { ManagerSubscriptionsV2 } from '../../subscriptions/ui/ManagerSubscriptionsV2';
import { ManagerSubscriptionRegister } from '../../subscriptions/ui/ManagerSubscriptionRegister';
import { readStorage, writeStorage } from '../../../domain/storage';

type SubscriptionView = 'canonical' | 'migration' | 'legacy' | 'store';
type View = 'overview' | ManagerModule | 'settings';

const desktopOnly: View[] = ['overview'];
const mobileQuery = '(max-width: 768px)';

type NavGroupId = 'pilotage' | 'clientele' | 'commercial' | 'admin';

interface ModuleDef {
  id: View;
  label: string;
  shortLabel: string;
  subtitle: string;
  group: NavGroupId;
  ownerOnly?: boolean;
  icon: React.ComponentType<{ size?: number; 'aria-hidden'?: React.AriaAttributes['aria-hidden'] }>;
}

const NAV_GROUPS: readonly { id: NavGroupId; label: string }[] = [
  { id: 'pilotage', label: 'Pilotage' },
  { id: 'clientele', label: 'Gestion clientèle' },
  { id: 'commercial', label: 'Gestion commerciale' },
  { id: 'admin', label: 'Administration' },
];

const MODULES: readonly ModuleDef[] = [
  {
    id: 'overview',
    label: 'Échéances',
    shortLabel: 'Échéances',
    subtitle: 'Suivez les accès à renouveler et les activations en attente.',
    group: 'pilotage',
    icon: BellRing,
  },
  {
    id: 'clients',
    label: 'Clients',
    shortLabel: 'Clients',
    subtitle: 'Gérez vos fiches contacts, coordonnées WhatsApp et historiques associés.',
    group: 'clientele',
    icon: Users,
  },
  {
    id: 'abonnements',
    label: 'Abonnements',
    shortLabel: 'Abonnements',
    subtitle: 'Suivez vos clients, leurs périodes actives, expirations et renouvellements.',
    group: 'clientele',
    icon: CalendarClock,
  },
  {
    id: 'catalogue',
    label: 'Catalogue',
    shortLabel: 'Catalogue',
    subtitle: 'Administrez les 26 offres historiques, les offres dynamiques et les tarifs.',
    group: 'commercial',
    icon: Library,
  },
  {
    id: 'promotions',
    label: 'Promotions',
    shortLabel: 'Promotions',
    subtitle: 'Créez vos campagnes, suivez leurs ventes et leurs périodes de validité.',
    group: 'commercial',
    ownerOnly: true,
    icon: Tag,
  },
  {
    id: 'settings',
    label: 'Paramètres',
    shortLabel: 'Réglages',
    subtitle: 'Préférences d’affichage, sécurité du compte et informations de session.',
    group: 'admin',
    icon: Settings,
  },
];

function applyManagerTheme(dark: boolean) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
}

function readInitialDark(): boolean {
  const saved = readStorage('jc_theme');
  if (saved === 'dark') return true;
  if (saved === 'light') return false;
  return (
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'dark'
  );
}

export function ManagerWorkspace({
  client,
  role,
  busy,
  onRefresh,
  onSignOut,
  error,
}: {
  client: SupabaseClient;
  role: StaffRole;
  busy: boolean;
  onRefresh: () => void;
  onSignOut: () => void;
  error: string;
}) {
  const visible = MODULES.filter((m) => !m.ownerOnly || role === 'owner');
  const readView = (): View => {
    const requested = visible.find((m) => m.id === window.location.hash.slice(1))?.id;
    const mobile = window.matchMedia(mobileQuery).matches;
    return mobile && (!requested || desktopOnly.includes(requested))
      ? 'abonnements'
      : (requested ?? 'overview');
  };

  const [view, setView] = useState<View>(readView);
  const [initialFilter, setInitialFilter] = useState('');
  const [dueSelected, setDueSelected] = useState(false);
  const [filterRevision, resetFilter] = useState(0);
  const [subscriptionView, setSubscriptionView] = useState<SubscriptionView>('canonical');
  const [revision, refreshOverview] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(readInitialDark);

  const v2Enabled = import.meta.env.VITE_MANAGER_V2 === 'true';
  const v2Dashboard = import.meta.env.VITE_MANAGER_V2_DASHBOARD === 'true';
  const unified = role === 'owner' && v2Enabled;
  const migrationEnabled = unified && import.meta.env.VITE_MANAGER_V2_MIGRATION === 'true';

  const heading = useRef<HTMLHeadingElement>(null);
  const firstView = useRef(true);

  const [registerAlerts, setRegisterAlerts] = useState<{ expired: number; due: number } | null>(
    null
  );
  const [installPrompt, setInstallPrompt] = useState<
    (Event & { prompt: () => Promise<void> }) | null
  >(null);

  useEffect(() => {
    applyManagerTheme(isDark);
    writeStorage('jc_theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  useEffect(() => {
    const restore = () => {
      setInitialFilter('');
      setSubscriptionView('canonical');
      setMobileMenuOpen(false);
      setView(readView());
    };
    window.addEventListener('hashchange', restore);
    return () => window.removeEventListener('hashchange', restore);
  }, [role]);

  useEffect(() => {
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    heading.current?.focus({ preventScroll: true });
  }, [view]);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as Event & { prompt: () => Promise<void> });
    };
    const installed = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    const desktop = window.matchMedia('(min-width: 769px)');
    const closeOnDesktop = () => {
      if (desktop.matches) setMobileMenuOpen(false);
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => {
      window.removeEventListener('keydown', onKey);
      desktop.removeEventListener('change', closeOnDesktop);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (view !== 'overview' || unified) {
      return;
    }
    let live = true;
    const update = async () => {
      try {
        const a = await client.rpc('jc_my_role');
        if (a.error || a.data !== role) throw Error();
        if (role === 'operator') {
          // Match the date filters of the read-only Store register. Fetch counts only.
          const now = new Date();
          const today = now.toISOString().slice(0, 10);
          now.setUTCDate(now.getUTCDate() + 7);
          const week = now.toISOString().slice(0, 10);
          const count = () =>
            client.from('jc_subscriptions').select('id', { count: 'exact', head: true });
          const [due, expired] = await Promise.all([
            count().lte('starts_on', today).gt('expires_on', today).lte('expires_on', week),
            count().lte('expires_on', today),
          ]);
          if (due.error || expired.error || due.count === null || expired.count === null) {
            throw Error();
          }
          const check = await client.rpc('jc_my_role');
          if (check.error || check.data !== role) throw Error();
          if (live) setRegisterAlerts({ expired: expired.count, due: due.count });
          return;
        }
        const q = await client.rpc('jc_subscription_register', {
          p_query: '',
          p_filter: 'all',
          p_offset: 10000,
        });
        if (
          q.error ||
          !Number.isSafeInteger(q.data?.expired) ||
          !Number.isSafeInteger(q.data?.due)
        ) {
          throw Error();
        }
        if (live) setRegisterAlerts({ expired: q.data.expired, due: q.data.due });
      } catch {
        if (live) setRegisterAlerts(null);
      }
    };
    void update();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void update();
    }, 60000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [role, view, client, unified, v2Dashboard, revision]);

  useEffect(() => {
    if (!desktopOnly.includes(view)) return;
    const mobile = window.matchMedia(mobileQuery);
    const switchToSubscriptions = () => {
      if (!mobile.matches) return;
      history.replaceState(history.state, '', '#abonnements');
      setInitialFilter('');
      setSubscriptionView('canonical');
      setMobileMenuOpen(false);
      setView('abonnements');
    };
    mobile.addEventListener('change', switchToSubscriptions);
    switchToSubscriptions();
    return () => mobile.removeEventListener('change', switchToSubscriptions);
  }, [view]);

  const current = visible.find((m) => m.id === view) ?? visible[0];
  const currentGroupLabel =
    NAV_GROUPS.find((g) => g.id === current.group)?.label ?? 'Espace de gestion';

  const mobileDueFilter = unified ? 'v2-due_soon' : role === 'owner' ? 'register-due' : 'due';
  const navigate = (v: View, filter = '') => {
    if (!visible.some((module) => module.id === v)) return;
    if (location.hash !== '#' + v) history.pushState(null, '', '#' + v);
    setInitialFilter(filter);
    if (v === 'abonnements') {
      // Reapply the shortcut even if a manual selection changed the original filter.
      if (filter === initialFilter && dueSelected !== (filter === mobileDueFilter)) {
        resetFilter((n) => n + 1);
      }
      setSubscriptionView(filter.startsWith('register-') ? 'legacy' : 'canonical');
    }
    setMobileMenuOpen(false);
    setView(v);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const dueOrExpiredCount = registerAlerts ? registerAlerts.due + registerAlerts.expired : 0;

  const badgeFor = (id: View): { count: number; tone: 'warn' | 'danger' } | null => {
    if (!registerAlerts) return null;
    if (id === 'abonnements' && !unified && dueOrExpiredCount > 0) {
      return {
        count: dueOrExpiredCount,
        tone: registerAlerts.expired > 0 ? 'danger' : 'warn',
      };
    }
    return null;
  };

  const mobilePrimaryIds: View[] = ['abonnements', 'clients'];
  const mobilePrimary = mobilePrimaryIds
    .map((id) => visible.find((m) => m.id === id))
    .filter((m): m is ModuleDef => Boolean(m));
  const isOverflowViewActive = !mobilePrimaryIds.includes(view);
  const mobileDueActive =
    view === 'abonnements' && dueSelected && (!unified || subscriptionView === 'canonical');

  const extraGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: visible.filter(
      (m) => m.group === group.id && !['overview', ...mobilePrimaryIds].includes(m.id)
    ),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="manager-app">
      <a
        className="manager-skip"
        href="#manager-main"
        onClick={(event) => {
          event.preventDefault();
          heading.current?.focus();
        }}
      >
        Aller au contenu
      </a>

      <aside className="manager-sidebar" aria-label="Navigation principale JC Manager">
        <div className="manager-identity">
          <img src="/brands/jc-services.svg" alt="" width={40} height={40} />
          <div className="min-w-0">
            <strong>JC Manager</strong>
          </div>
          <div className="manager-mobile-top-actions">
            <button
              type="button"
              className="manager-theme-icon-btn"
              aria-label={isDark ? 'Activer le mode clair' : 'Activer le mode sombre'}
              onClick={() => setIsDark((d) => !d)}
            >
              {isDark ? (
                <Sun size={17} aria-hidden="true" />
              ) : (
                <Moon size={17} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              className="manager-theme-icon-btn"
              aria-label="Ouvrir tous les modules"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <nav aria-label="Modules administratifs" className="manager-navigation">
          <div className="manager-nav-items">
            {[...mobilePrimary, MODULES.find((m) => m.id === 'overview')!].map(
              ({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={view === id}
                  onClick={() => navigate(id)}
                >
                  <Icon size={18} aria-hidden="true" />
                  <span className="manager-nav-text">{label}</span>
                  {id === 'abonnements' && badgeFor(id) && (
                    <span className="manager-nav-badge is-warn" aria-hidden="true">
                      {dueOrExpiredCount}
                    </span>
                  )}
                </button>
              )
            )}
          </div>
          <details className="manager-extra">
            <summary>Plus</summary>
            {extraGroups.map((group) => (
              <div
                key={group.id}
                className="manager-nav-group"
                role="group"
                aria-label={group.label}
              >
                <span className="manager-nav-label">{group.label}</span>
                <div className="manager-nav-items">
                  {group.items.map(({ id, label, icon: Icon }) => {
                    const badge = badgeFor(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={view === id}
                        onClick={() => navigate(id)}
                      >
                        <Icon size={18} aria-hidden="true" />
                        <span className="manager-nav-text">{label}</span>
                        {badge && (
                          <span className={`manager-nav-badge is-${badge.tone}`} aria-hidden="true">
                            {badge.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </details>
        </nav>

        <div className="manager-sidebar-footer">
          <div className="manager-account">
            <ShieldCheck size={19} aria-hidden="true" />
            <div className="min-w-0">
              <strong>{role === 'owner' ? 'Propriétaire' : 'Opérateur'}</strong>
              <small>Session authentifiée</small>
            </div>
          </div>

          <button
            type="button"
            className="manager-sidebar-theme"
            onClick={() => setIsDark((d) => !d)}
          >
            {isDark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
            <span>{isDark ? 'Mode clair' : 'Mode sombre'}</span>
          </button>

          <a href="/">
            <span>Boutique JC Store</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </a>

          <button disabled={busy} type="button" onClick={onSignOut}>
            <LogOut size={16} aria-hidden="true" />
            <span>Se déconnecter</span>
          </button>
        </div>
      </aside>

      <main className="manager-content" id="manager-main">
        <header className="manager-topbar">
          <div className="min-w-0">
            {view !== 'overview' && <span className="manager-eyebrow">{currentGroupLabel}</span>}
            <h1 tabIndex={-1} ref={heading}>
              {current.label}
            </h1>
            {view !== 'overview' && view !== 'abonnements' && (
              <p className="jc-office-subtitle">{current.subtitle}</p>
            )}
          </div>

          <div className="manager-topbar-actions">
            {!(
              unified &&
              ((view === 'overview' && v2Dashboard) ||
                (view === 'abonnements' && subscriptionView === 'canonical'))
            ) && (
              <button
                type="button"
                className="manager-topbar-btn"
                disabled={busy}
                onClick={() => {
                  if (view === 'overview') refreshOverview((n) => n + 1);
                  onRefresh();
                }}
                title="Actualiser les données"
              >
                <RefreshCw
                  size={15}
                  className={busy ? 'animate-spin' : undefined}
                  aria-hidden="true"
                />
                <span>Actualiser</span>
              </button>
            )}

            <button
              type="button"
              className="manager-topbar-btn manager-topbar-theme-desktop"
              aria-label={isDark ? 'Activer le mode clair' : 'Activer le mode sombre'}
              onClick={() => setIsDark((d) => !d)}
            >
              {isDark ? (
                <Sun size={15} aria-hidden="true" />
              ) : (
                <Moon size={15} aria-hidden="true" />
              )}
              <span>{isDark ? 'Clair' : 'Sombre'}</span>
            </button>

            {installPrompt && (
              <button
                type="button"
                className="manager-topbar-btn"
                onClick={() => {
                  void installPrompt.prompt();
                  setInstallPrompt(null);
                }}
              >
                <Download size={15} aria-hidden="true" />
                <span>Installer</span>
              </button>
            )}

            <span className="manager-env">
              <span /> Accès privé
            </span>
          </div>
        </header>

        {error && (
          <p role="alert" className="manager-message">
            {error}
          </p>
        )}

        {view === 'overview' && (
          <>
            {(!unified || !v2Dashboard) && (
              <section className="jc-register-alerts" aria-label="Rappels du registre">
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      'abonnements',
                      unified ? 'v2-expired' : role === 'owner' ? 'register-expired' : 'expired'
                    )
                  }
                >
                  <CalendarClock size={18} aria-hidden="true" />
                  <span>Échéances atteintes</span>
                  <strong>
                    {unified ? '' : (registerAlerts?.expired ?? '—')}
                  </strong>
                </button>
                <button type="button" onClick={() => navigate('abonnements', mobileDueFilter)}>
                  <BellRing size={18} aria-hidden="true" />
                  <span>Échéances sous 7 jours</span>
                  <strong>
                    {unified ? '' : (registerAlerts?.due ?? '—')}
                  </strong>
                </button>
              </section>
            )}

            {role === 'owner' && v2Enabled && v2Dashboard && (
              <ManagerV2Dashboard
                client={client}
                revision={revision}
                onFilter={(s) => navigate('abonnements', 'v2-' + s)}
              />
            )}
          </>
        )}

        {view === 'abonnements' && unified && subscriptionView === 'canonical' && (
          <ManagerSubscriptionsV2
            key={'canonical-v2:' + initialFilter + ':' + filterRevision}
            onDueChange={setDueSelected}
            client={client}
            initialStatus={initialFilter.startsWith('v2-') ? initialFilter.slice(3) : 'all'}
          />
        )}

        {view === 'abonnements' && unified && (
          <details
            className="jc-v2-section-navigation jc-register-sources"
            key={subscriptionView}
            open={subscriptionView !== 'canonical'}
          >
            <summary>Autres registres et reprise des données</summary>
            <nav aria-label="Sections des abonnements" className="jc-v2-section-tabs">
              {(
                [
                  { id: 'canonical', label: 'Registre actuel' },
                  { id: 'migration', label: 'Reprise des données' },
                  { id: 'legacy', label: 'Ancien registre' },
                  { id: 'store', label: 'Anciens abonnements Store' },
                ] as { id: SubscriptionView; label: string }[]
              )
                .filter((s) => s.id !== 'migration' || migrationEnabled)
                .map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={subscriptionView === s.id}
                    onClick={() => {
                      setInitialFilter('');
                      setSubscriptionView(s.id);
                    }}
                  >
                    {s.label}
                  </button>
                ))}
            </nav>
          </details>
        )}

        {view === 'abonnements' && migrationEnabled && subscriptionView === 'migration' && (
          <ManagerMigrationV2 client={client} />
        )}

        {view === 'abonnements' &&
          role === 'owner' &&
          (!unified || subscriptionView === 'legacy') && (
            <ManagerSubscriptionRegister
              key={'legacy-register:' + initialFilter + ':' + filterRevision}
              onDueChange={unified ? undefined : setDueSelected}
              client={client}
              initialFilter={
                initialFilter === 'register-expired'
                  ? 'expired'
                  : initialFilter === 'register-due'
                    ? 'due'
                    : 'all'
              }
            />
          )}

        {view === 'settings' && (
          <div className="manager-settings-grid">
            {role === 'owner' && (
              <section className="manager-panel manager-settings jc-audience">
                <h2>Audience de la boutique</h2>
                <p>
                  Umami mesure les visites et les clics vers WhatsApp. Seul votre échange avec le
                  client confirme sa demande.
                </p>
                <div className="manager-line">
                  <a
                    href="https://cloud.umami.is/analytics/eu/websites/938bdccd-26ca-4c57-95ea-f5e7d06b766b"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Visiteurs et visites
                  </a>
                  <a
                    href="https://cloud.umami.is/analytics/eu/websites/938bdccd-26ca-4c57-95ea-f5e7d06b766b/events"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Clics et paniers
                  </a>
                </div>
              </section>
            )}
            <section className="manager-panel manager-settings">
              <h2>Compte et sécurité</h2>
              <dl>
                <div>
                  <dt>Rôle</dt>
                  <dd>{role === 'owner' ? 'Propriétaire' : 'Opérateur'}</dd>
                </div>
                <div>
                  <dt>Connexion</dt>
                  <dd>E-mail et mot de passe</dd>
                </div>
                <div>
                  <dt>Session</dt>
                  <dd>Mémorisée sur cet appareil</dd>
                </div>
                <div>
                  <dt>Environnement</dt>
                  <dd>Accès privé</dd>
                </div>
              </dl>
              <p className="mt-3">
                Ne partagez jamais votre mot de passe ni vos liens d’activation ou de récupération.
                La gestion des accès est réservée à l’administrateur Supabase.
              </p>
              <button type="button" disabled={busy} onClick={onSignOut}>
                <LogOut size={15} aria-hidden="true" />
                <span>Fermer ma session</span>
              </button>
            </section>

            <section className="manager-panel manager-settings">
              <h2>Apparence et confort</h2>
              <p>
                Le thème sélectionné est mémorisé sur cet appareil et partagé entre JC Store et JC
                Manager.
              </p>
              <div className="manager-line">
                <button
                  type="button"
                  aria-pressed={!isDark}
                  className={!isDark ? 'jc-v2-primary' : undefined}
                  onClick={() => setIsDark(false)}
                >
                  <Sun size={15} aria-hidden="true" />
                  <span>Mode clair (Ivoire minéral)</span>
                </button>
                <button
                  type="button"
                  aria-pressed={isDark}
                  className={isDark ? 'jc-v2-primary' : undefined}
                  onClick={() => setIsDark(true)}
                >
                  <Moon size={15} aria-hidden="true" />
                  <span>Mode sombre (Forêt profonde)</span>
                </button>
              </div>
              <div className="manager-settings-links">
                <a className="manager-action-link" href="/">
                  <ArrowUpRight size={15} aria-hidden="true" />
                  <span>Ouvrir la boutique publique JC Store</span>
                </a>
              </div>
            </section>
          </div>
        )}

        {view !== 'overview' &&
          view !== 'settings' &&
          (view !== 'abonnements' || !unified || subscriptionView === 'store') && (
            <div className="manager-module-body">
              {view === 'abonnements' && role === 'owner' && (
                <h2 className="jc-register-linked">Anciens abonnements Store</h2>
              )}
              <ManagerOperations
                key={'operations:' + view + ':' + initialFilter + ':' + filterRevision}
                onDueChange={
                  view === 'abonnements' && role !== 'owner' ? setDueSelected : undefined
                }
                initialFilter={
                  initialFilter.startsWith('register-') || initialFilter.startsWith('v2-')
                    ? ''
                    : initialFilter
                }
                client={client}
                role={role}
                tab={view}
                onOpenPromotions={() => navigate('promotions')}
                onChanged={onRefresh}
                onDenied={onSignOut}
              />
            </div>
          )}
      </main>

      {/* Mobile Bottom Navigation Bar (5 daily-use taps max) */}
      <nav className="manager-mobile-bar" aria-label="Navigation rapide mobile">
        {mobilePrimary.map(({ id, shortLabel, icon: Icon }) => {
          const badge = badgeFor(id);
          return (
            <button
              key={id}
              type="button"
              aria-pressed={
                view === id && !mobileMenuOpen && !(id === 'abonnements' && mobileDueActive)
              }
              onClick={() => navigate(id)}
            >
              <span className="manager-mobile-bar-icon">
                <Icon size={20} aria-hidden="true" />
                {badge && (
                  <span className={`manager-mobile-dot is-${badge.tone}`} aria-hidden="true">
                    {badge.count > 99 ? '99+' : badge.count}
                  </span>
                )}
              </span>
              <span>{id === 'abonnements' ? 'Abonnements' : shortLabel}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={mobileDueActive && !mobileMenuOpen}
          onClick={() => navigate('abonnements', mobileDueFilter)}
        >
          <span className="manager-mobile-bar-icon">
            <BellRing size={20} aria-hidden="true" />
          </span>
          <span>Échéances</span>
        </button>
        <button
          type="button"
          aria-pressed={mobileMenuOpen || isOverflowViewActive}
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen((v) => !v)}
        >
          <span className="manager-mobile-bar-icon">
            {mobileMenuOpen ? (
              <X size={20} aria-hidden="true" />
            ) : (
              <Menu size={20} aria-hidden="true" />
            )}
          </span>
          <span>Plus</span>
        </button>
      </nav>

      {/* Mobile Full Modules Drawer */}
      {mobileMenuOpen && (
        <div
          className="manager-mobile-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Tous les modules JC Manager"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="manager-mobile-sheet">
            <div className="manager-mobile-sheet-head">
              <div>
                <strong>Tous les modules</strong>
                <small>{role === 'owner' ? 'Propriétaire' : 'Opérateur'} · Session active</small>
              </div>
              <button
                type="button"
                aria-label="Fermer le menu des modules"
                onClick={() => setMobileMenuOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="manager-mobile-sheet-body">
              {extraGroups.map((group) => (
                <div
                  key={group.id}
                  className="manager-mobile-sheet-group"
                  role="group"
                  aria-label={group.label}
                >
                  <span className="manager-mobile-sheet-label">{group.label}</span>
                  <div className="manager-mobile-sheet-grid">
                    {group.items.map(({ id, label, icon: Icon }) => {
                      const badge = badgeFor(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={view === id}
                          onClick={() => navigate(id)}
                        >
                          <Icon size={17} aria-hidden="true" />
                          <span>{label}</span>
                          {badge && (
                            <span
                              aria-hidden="true"
                              className={`manager-nav-badge is-${badge.tone}`}
                            >
                              {badge.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div className="manager-mobile-sheet-footer">
                <a href="/">
                  <ArrowUpRight size={15} aria-hidden="true" />
                  <span>Boutique JC Store</span>
                </a>
                <button type="button" onClick={() => setIsDark((d) => !d)}>
                  {isDark ? (
                    <Sun size={15} aria-hidden="true" />
                  ) : (
                    <Moon size={15} aria-hidden="true" />
                  )}
                  <span>{isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}</span>
                </button>
                <button
                  type="button"
                  className="jc-v2-danger"
                  disabled={busy}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onSignOut();
                  }}
                >
                  <LogOut size={15} aria-hidden="true" />
                  <span>Se déconnecter</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
