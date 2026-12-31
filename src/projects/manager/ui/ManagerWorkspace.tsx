import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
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
  BarChart3,
  Search,
  Mail,
  Plus,
} from 'lucide-react';
import type { ManagerModule } from './ManagerOperations';
import type { StaffRole } from '../domain/dashboard';
import { ManagerV2Dashboard } from '../../subscriptions/ui/ManagerV2Dashboard';
import { GlobalSearchPalette, type GlobalSearchAction } from './GlobalSearchPalette';
import type { SearchNavShortcut } from '../domain/globalSearch';
import { readStorage, writeStorage } from '../../../domain/storage';
import { LoadingState } from '../../../shared/ui/ManagerPrimitives';

const ManagerOperations = lazy(() =>
  import('./ManagerOperations').then((m) => ({ default: m.ManagerOperations }))
);
const ManagerMigrationV2 = lazy(() =>
  import('../../subscriptions/ui/ManagerMigrationV2').then((m) => ({
    default: m.ManagerMigrationV2,
  }))
);
const ManagerSubscriptionsV2 = lazy(() =>
  import('../../subscriptions/ui/ManagerSubscriptionsV2').then((m) => ({
    default: m.ManagerSubscriptionsV2,
  }))
);
const ManagerSubscriptionRegister = lazy(() =>
  import('../../subscriptions/ui/ManagerSubscriptionRegister').then((m) => ({
    default: m.ManagerSubscriptionRegister,
  }))
);
const SharedAccountsView = lazy(() =>
  import('../../subscriptions/ui/SharedAccountsView').then((m) => ({
    default: m.SharedAccountsView,
  }))
);
const CustomerStatistics = lazy(() =>
  import('./CustomerStatistics').then((m) => ({ default: m.CustomerStatistics }))
);

type View = 'overview' | ManagerModule | 'settings' | 'statistics' | 'mails';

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
    id: 'mails',
    label: 'Comptes & mails',
    shortLabel: 'Mails',
    subtitle: 'Gérez votre parc d’adresses e-mail fournisseurs, comptes en réserve et migrations clients.',
    group: 'clientele',
    ownerOnly: true,
    icon: Mail,
  },
  {
    id: 'statistics',
    label: 'Statistiques',
    shortLabel: 'Statistiques',
    subtitle: 'Suivez l’évolution mensuelle des clients du registre.',
    group: 'pilotage',
    ownerOnly: true,
    icon: BarChart3,
  },
  {
    id: 'catalogue',
    label: 'Catalogue',
    shortLabel: 'Catalogue',
    subtitle: 'Gérez les offres et leurs tarifs.',
    group: 'commercial',
    icon: Library,
  },
  {
    id: 'promotions',
    label: 'Promotions',
    shortLabel: 'Promotions',
    subtitle: 'Créez vos campagnes et choisissez leurs dates de validité.',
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
  previewMode = false,
}: {
  client: SupabaseClient;
  role: StaffRole;
  busy: boolean;
  onRefresh: () => void;
  onSignOut: () => void;
  error: string;
  previewMode?: boolean;
}) {
  const v2Enabled = Boolean(previewMode) || import.meta.env.VITE_MANAGER_V2 === 'true';
  const v2Dashboard = Boolean(previewMode) || import.meta.env.VITE_MANAGER_V2_DASHBOARD === 'true';
  const visible = MODULES.filter((m) => (!m.ownerOnly || role === 'owner') &&
    (m.id !== 'statistics' || v2Enabled) &&
    (m.id !== 'mails' || v2Enabled));
  const canOpenOverview = role === 'owner' && v2Enabled && v2Dashboard;
  const readView = (): View => {
    if (window.location.hash === '#relances' && role === 'owner') return 'abonnements';
    const requested = visible.find((m) => m.id === window.location.hash.slice(1))?.id;
    const mobile = window.matchMedia(mobileQuery).matches;
    return mobile && (!requested || (requested === 'overview' && !canOpenOverview))
      ? 'abonnements'
      : (requested ?? 'overview');
  };

  const [view, setView] = useState<View>(readView);
  const [initialFilter, setInitialFilter] = useState(() => window.location.hash === '#relances' ? 'followups' : '');
  const [initialQuery, setInitialQuery] = useState('');
  const [statisticsMonth, setStatisticsMonth] = useState<string>();
  const [initialClientId, setInitialClientId] = useState<string | null>(null);
  const [initialSubDetailId, setInitialSubDetailId] = useState<string | null>(null);
  const [initialNewForCustomer, setInitialNewForCustomer] = useState<{
    id: string;
    name: string;
    phone: string;
  } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [dueSelected, setDueSelected] = useState(false);
  const [v2Status, setV2Status] = useState('all');
  const [filterRevision, resetFilter] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [revision, refreshOverview] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickCreateSubSeq, setQuickCreateSubSeq] = useState(0);
  const [quickCreateClientSeq, setQuickCreateClientSeq] = useState(0);
  const [quickCreateMailSeq, setQuickCreateMailSeq] = useState(0);
  const [isDark, setIsDark] = useState<boolean>(readInitialDark);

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
      setInitialFilter(window.location.hash === '#relances' ? 'followups' : '');
      setInitialClientId(null);
      setInitialSubDetailId(null);
      setInitialNewForCustomer(null);
      setInitialQuery('');
      setStatisticsMonth(undefined);
      setImportOpen(false);
      setMobileMenuOpen(false);
      setQuickAddOpen(false);
      setQuickCreateSubSeq(0);
      setQuickCreateClientSeq(0);
      setQuickCreateMailSeq(0);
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
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setMobileMenuOpen(false);
        setQuickAddOpen(false);
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen && !quickAddOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setQuickAddOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    const desktop = window.matchMedia('(min-width: 769px)');
    const closeOnDesktop = () => {
      if (desktop.matches) {
        setMobileMenuOpen(false);
        setQuickAddOpen(false);
      }
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => {
      window.removeEventListener('keydown', onKey);
      desktop.removeEventListener('change', closeOnDesktop);
    };
  }, [mobileMenuOpen, quickAddOpen]);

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
    if (view !== 'overview') return;
    const mobile = window.matchMedia(mobileQuery);
    const switchToSubscriptions = () => {
      if (!mobile.matches) return;
      history.replaceState(history.state, '', '#abonnements');
      setInitialFilter('');
      setImportOpen(false);
      setMobileMenuOpen(false);
      setView('abonnements');
    };
    mobile.addEventListener('change', switchToSubscriptions);
    if (!canOpenOverview) switchToSubscriptions();
    return () => mobile.removeEventListener('change', switchToSubscriptions);
  }, [view, canOpenOverview]);

  const current = visible.find((m) => m.id === view) ?? visible[0];
  const currentGroupLabel =
    NAV_GROUPS.find((g) => g.id === current.group)?.label ?? 'Espace de gestion';

  const mobileDueFilter = unified ? 'v2-due_soon' : role === 'owner' ? 'register-due' : 'due';
  const navigate = (
    v: View,
    filter = '',
    options?: {
      query?: string;
      month?: string;
      clientId?: string | null;
      subDetailId?: string | null;
      newForCustomer?: { id: string; name: string; phone: string } | null;
      quickCreate?: 'subscription' | 'client' | 'mail';
    }
  ) => {
    if (!visible.some((module) => module.id === v)) return;
    if (location.hash !== '#' + v) history.pushState(null, '', '#' + v);
    setInitialFilter(filter);
    setInitialQuery(options?.query ?? '');
    setStatisticsMonth(options?.month);
    setInitialClientId(options?.clientId ?? null);
    setInitialSubDetailId(options?.subDetailId ?? null);
    setInitialNewForCustomer(options?.newForCustomer ?? null);
    if (options?.quickCreate === 'subscription') {
      setQuickCreateSubSeq((n) => n + 1);
      setQuickCreateClientSeq(0);
      setQuickCreateMailSeq(0);
    } else if (options?.quickCreate === 'client') {
      setQuickCreateClientSeq((n) => n + 1);
      setQuickCreateSubSeq(0);
      setQuickCreateMailSeq(0);
    } else if (options?.quickCreate === 'mail') {
      setQuickCreateMailSeq((n) => n + 1);
      setQuickCreateSubSeq(0);
      setQuickCreateClientSeq(0);
    } else {
      setQuickCreateSubSeq(0);
      setQuickCreateClientSeq(0);
      setQuickCreateMailSeq(0);
    }
    if (options?.query || options?.clientId || options?.subDetailId || options?.newForCustomer) {
      resetFilter((n) => n + 1);
    } else if (v === 'abonnements') {
      // Reapply the shortcut even if a manual selection changed the original filter.
      const needsReset = unified
        ? v2Status !== (filter.startsWith('v2-') ? filter.slice(3) : 'all')
        : dueSelected !== (filter === mobileDueFilter);
      if (filter === initialFilter && needsReset) {
        resetFilter((n) => n + 1);
      }
    }
    if (v !== 'settings') setImportOpen(false);
    setMobileMenuOpen(false);
    setQuickAddOpen(false);
    setView(v);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const searchShortcuts: SearchNavShortcut[] = [
    ...visible.map((m) => ({
      id: `mod-${m.id}`,
      label: m.label,
      subtitle: m.subtitle,
      keywords: [m.id, m.shortLabel, m.group],
      view: m.id,
    })),
    {
      id: 'quick-due',
      label: 'Échéances sous 7 jours',
      subtitle: 'Filtrer les abonnements à renouveler prochainement',
      keywords: ['relance', 'bientot', '7 jours', 'renouvellement', 'echeance'],
      view: 'abonnements',
      filter: mobileDueFilter,
    },
    {
      id: 'quick-expired',
      label: 'Abonnements expirés',
      subtitle: 'Voir les accès arrivés à échéance',
      keywords: ['expire', 'retard', 'relancer', 'coupe'],
      view: 'abonnements',
      filter: unified ? 'v2-expired' : role === 'owner' ? 'register-expired' : 'expired',
    },
  ];

  const handleGlobalSearchSelect = (action: GlobalSearchAction) => {
    if (action.kind === 'navigate') {
      navigate(action.view, action.filter ?? '');
      return;
    }
    if (action.kind === 'client') {
      navigate('clients', '', { query: action.name, clientId: action.id });
      return;
    }
    if (action.kind === 'subscription') {
      navigate('abonnements', '', { query: action.customerName, subDetailId: action.id });
      return;
    }
    if (action.kind === 'catalog') {
      navigate('catalogue');
    }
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
  const mailsModule = visible.find((m) => m.id === 'mails') ?? null;
  const statsModule = visible.find((m) => m.id === 'statistics') ?? null;
  const hasV2MobileBar = Boolean(mailsModule && statsModule);
  const hasMailsShortcut = Boolean(mailsModule);
  const mobileBarViewIds: View[] = hasV2MobileBar
    ? ['abonnements', 'mails', 'clients', 'statistics']
    : hasMailsShortcut
      ? ['abonnements', 'clients', 'mails']
      : mobilePrimaryIds;
  const isOverflowViewActive = !mobileBarViewIds.includes(view);
  const mobileDueActive =
    view === 'abonnements' && (unified ? ['due_soon', 'expired'].includes(v2Status) : dueSelected);

  const extraGroups = (mobile: boolean) => {
    const excluded = mobile ? mobileBarViewIds : mobilePrimaryIds;
    return NAV_GROUPS.map((group) => ({
      ...group,
      items: visible.filter(
        (m) =>
          m.group === group.id &&
          !excluded.includes(m.id) &&
          (m.id !== 'overview' || (mobile && canOpenOverview))
      ),
    })).filter((group) => group.items.length > 0);
  };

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
            {hasV2MobileBar && (
              <button
                type="button"
                className="manager-theme-icon-btn jc-deadline-shortcut"
                aria-label="Échéances"
                title="Échéances et alertes de cet appareil"
                aria-pressed={mobileDueActive}
                onClick={() => {
                  if (mobileDueActive) resetFilter((n) => n + 1);
                  navigate('abonnements', mobileDueFilter);
                }}
              >
                <BellRing size={18} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="manager-theme-icon-btn"
              aria-label="Recherche globale (Ctrl+K)"
              onClick={() => setSearchOpen(true)}
            >
              <Search size={17} aria-hidden="true" />
            </button>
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
          <details className="manager-extra" open>
            <summary>Plus</summary>
            {extraGroups(false).map((group) => (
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
            <button
              type="button"
              className="jc-topbar-search-btn"
              onClick={() => setSearchOpen(true)}
              aria-label="Recherche globale dans JC Manager (Ctrl+K)"
              title="Recherche globale (Ctrl+K)"
            >
              <Search size={15} aria-hidden="true" />
              <span>Rechercher…</span>
              <kbd className="jc-topbar-search-kbd">Ctrl K</kbd>
            </button>

            {!(
              unified &&
              ((view === 'overview' && v2Dashboard) ||
                view === 'abonnements' ||
                view === 'statistics' ||
                view === 'mails')
            ) && (
              <button
                type="button"
                className="manager-topbar-btn"
                disabled={busy}
                onClick={() => {
                  if (view === 'overview' || view === 'catalogue' || view === 'mails') {
                    refreshOverview((n) => n + 1);
                  }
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

        <Suspense fallback={<LoadingState label="Chargement du module…" />}>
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
                onOpenStatistics={(month) => navigate('statistics', '', { month })}
              />
            )}
            {unified && !v2Dashboard && <CustomerStatistics client={client} compact onOpen={() => navigate('statistics')} />}
          </>
        )}

        {view === 'statistics' && unified && <CustomerStatistics client={client} initialMonth={statisticsMonth} />}

        {view === 'mails' && unified && (
          <section
            className="manager-panel jc-register jc-v2-panel"
            aria-label="Répertoire des comptes et adresses e-mail"
          >
            <SharedAccountsView
              client={client}
              revision={revision}
              openCreateSeq={quickCreateMailSeq}
              onOpenSubscription={(id) => navigate('abonnements', '', { subDetailId: id })}
              onDataChanged={() => refreshOverview((v) => v + 1)}
            />
          </section>
        )}

        {view === 'abonnements' && unified && (
          <ManagerSubscriptionsV2
            key={
              'canonical-v2:' +
              initialFilter +
              ':' +
              filterRevision +
              ':' +
              (initialNewForCustomer?.id ?? '')
            }
            onStatusChange={setV2Status}
            client={client}
            openFollowups={initialFilter === 'followups'}
            initialStatus={initialFilter.startsWith('v2-') ? initialFilter.slice(3) : 'all'}
            initialQuery={initialQuery}
            initialDetailId={initialSubDetailId}
            initialNewForCustomer={initialNewForCustomer}
            openCreateSeq={quickCreateSubSeq}
            dashboardEnabled={v2Dashboard}
            onOpenClient={(customerId, customerName) =>
              navigate('clients', '', { query: customerName ?? '', clientId: customerId })
            }
          />
        )}

        {view === 'abonnements' && role === 'owner' && !unified && (
            <ManagerSubscriptionRegister
              key={'legacy-register:' + initialFilter + ':' + filterRevision}
              onDueChange={setDueSelected}
              client={client}
              initialQuery={initialQuery}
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
            {migrationEnabled && (
              <details className="manager-panel jc-import-backup"
                onToggle={(event) => setImportOpen(event.currentTarget.open)}>
                <summary>Importer une sauvegarde d’abonnements</summary>
                {importOpen && <ManagerMigrationV2 client={client} />}
              </details>
            )}
          </div>
        )}

        {view !== 'overview' &&
          view !== 'settings' &&
          view !== 'statistics' &&
          view !== 'mails' &&
          (view !== 'abonnements' || !unified) && (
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
                initialQuery={initialQuery}
                initialClientId={view === 'clients' ? initialClientId : null}
                openCreateSeq={view === 'clients' ? quickCreateClientSeq : 0}
                client={client}
                role={role}
                tab={view}
                catalogueRevision={revision}
                v2Enabled={v2Enabled}
                onCreateSubscriptionForClient={
                  unified
                    ? (customer) =>
                        navigate('abonnements', '', { newForCustomer: customer })
                    : undefined
                }
                onOpenSubscription={
                  unified
                    ? (subscriptionId, customerName) =>
                        navigate('abonnements', '', {
                          query: customerName ?? '',
                          subDetailId: subscriptionId,
                        })
                    : undefined
                }
                onOpenPromotions={() => navigate('promotions')}
                onChanged={onRefresh}
                onDenied={onSignOut}
              />
            </div>
          )}
        </Suspense>
      </main>

      {/* Mobile Bottom Navigation Bar (5 daily-use taps max) */}
      <nav
        className="manager-mobile-bar"
        data-count={hasV2MobileBar || hasMailsShortcut ? 5 : 4}
        aria-label="Navigation rapide mobile"
      >
        {hasV2MobileBar ? (
          <>
            {(() => {
              const subsMod = visible.find((m) => m.id === 'abonnements');
              const subsBadge = subsMod ? badgeFor('abonnements') : null;
              const SubsIcon = subsMod?.icon ?? CalendarClock;
              return (
                <button
                  type="button"
                  aria-pressed={view === 'abonnements' && !mobileMenuOpen}
                  onClick={() => navigate('abonnements')}
                >
                  <span className="manager-mobile-bar-icon">
                    <SubsIcon size={20} aria-hidden="true" />
                    {subsBadge && (
                      <span
                        className={`manager-mobile-dot is-${subsBadge.tone}`}
                        aria-hidden="true"
                      >
                        {subsBadge.count > 99 ? '99+' : subsBadge.count}
                      </span>
                    )}
                  </span>
                  <span>Abonnements</span>
                </button>
              );
            })()}
            <button
              type="button"
              aria-pressed={view === 'mails' && !mobileMenuOpen}
              onClick={() => navigate('mails')}
            >
              <span className="manager-mobile-bar-icon">
                <Mail size={20} aria-hidden="true" />
              </span>
              <span>Mails</span>
            </button>
            <button
              type="button"
              aria-pressed={view === 'clients' && !mobileMenuOpen}
              onClick={() => navigate('clients')}
            >
              <span className="manager-mobile-bar-icon">
                <Users size={20} aria-hidden="true" />
              </span>
              <span>Clients</span>
            </button>
            <button
              type="button"
              aria-pressed={view === 'statistics' && !mobileMenuOpen}
              onClick={() => navigate('statistics')}
            >
              <span className="manager-mobile-bar-icon">
                <BarChart3 size={20} aria-hidden="true" />
              </span>
              <span>Stats</span>
            </button>
          </>
        ) : (
          <>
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
          </>
        )}
        <button
          type="button"
          aria-pressed={mobileMenuOpen || isOverflowViewActive}
          aria-expanded={mobileMenuOpen}
          onClick={() => {
            setQuickAddOpen(false);
            setMobileMenuOpen((v) => !v);
          }}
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

      {/* Mobile Floating Quick-Create FAB (thumb-reachable above bottom bar) */}
      {!mobileMenuOpen && !searchOpen && (
        <button
          type="button"
          className="manager-mobile-fab"
          aria-label="Création rapide"
          aria-expanded={quickAddOpen}
          aria-haspopup="dialog"
          onClick={() => setQuickAddOpen((v) => !v)}
        >
          {quickAddOpen ? (
            <X size={22} aria-hidden="true" />
          ) : (
            <Plus size={24} aria-hidden="true" />
          )}
        </button>
      )}

      {/* Mobile Quick-Create Bottom Sheet */}
      {quickAddOpen && (
        <div
          className="manager-mobile-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Création rapide"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuickAddOpen(false);
          }}
        >
          <div className="manager-mobile-sheet manager-quick-create-sheet">
            <div className="manager-mobile-sheet-head">
              <div>
                <strong>Création rapide</strong>
                <small>Accès direct au formulaire en 1 geste</small>
              </div>
              <button
                type="button"
                aria-label="Fermer la création rapide"
                onClick={() => setQuickAddOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="manager-quick-create-list">
              {unified && (
                <button
                  type="button"
                  className="manager-quick-create-item"
                  onClick={() =>
                    navigate('abonnements', '', { quickCreate: 'subscription' })
                  }
                >
                  <span className="manager-quick-create-icon is-forest" aria-hidden="true">
                    <CalendarClock size={20} />
                  </span>
                  <span className="manager-quick-create-copy">
                    <strong>Nouvel abonnement</strong>
                    <small>Attribuer un service et calculer la date de fin</small>
                  </span>
                </button>
              )}

              {visible.some((m) => m.id === 'clients') && (
                <button
                  type="button"
                  className="manager-quick-create-item"
                  onClick={() => navigate('clients', '', { quickCreate: 'client' })}
                >
                  <span className="manager-quick-create-icon is-amber" aria-hidden="true">
                    <Users size={20} />
                  </span>
                  <span className="manager-quick-create-copy">
                    <strong>Nouveau client</strong>
                    <small>Créer une fiche contact avec numéro WhatsApp</small>
                  </span>
                </button>
              )}

              {hasMailsShortcut && (
                <button
                  type="button"
                  className="manager-quick-create-item"
                  onClick={() => navigate('mails', '', { quickCreate: 'mail' })}
                >
                  <span className="manager-quick-create-icon is-neutral" aria-hidden="true">
                    <Mail size={20} />
                  </span>
                  <span className="manager-quick-create-copy">
                    <strong>Nouvelle adresse e-mail</strong>
                    <small>Ajouter un compte fournisseur au répertoire</small>
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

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
                <strong>Plus</strong>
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
              {extraGroups(true).map((group) => (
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
                          <span>{id === 'overview' ? 'Bilan des abonnements' : label}</span>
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
      <GlobalSearchPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        client={client}
        role={role}
        unified={unified}
        shortcuts={searchShortcuts}
        onSelect={handleGlobalSearchSelect}
      />
    </div>
  );
}
