import React,{useState} from 'react';
import {
  Eye,
  X,
  RotateCcw,
  LogOut,
  Store,
  LayoutDashboard,
  CreditCard,

  Shield,
  Sparkles,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import {
  DEMO_PAYMENT_TOKENS,
  clearDemoState,
  getDemoRole,
  isDemoBarVisible,
  isDemoMode,
  setDemoAuthState,
  setDemoMode,
  setDemoRole,
  type DemoAccessScreen,
} from './demoMode';
import {resetDemoDb} from './demoClient';
import type {StaffRole} from '../projects/manager/domain/dashboard';

const MANAGER_VIEWS = [
  {id: 'overview', label: "Vue d'ensemble"},
  {id: 'clients', label: 'Clients'},
  {id: 'commandes', label: 'Commandes'},
  {id: 'paiements', label: 'Règlements'},
  {id: 'abonnements', label: 'Abonnements'},
  {id: 'automation', label: 'Priorités'},
  {id: 'catalogue', label: 'Catalogue'},
  {id: 'direct-payments', label: 'Justificatifs'},
  {id: 'finance', label: 'Finance'},
  {id: 'activity', label: 'Activité'},
  {id: 'settings', label: 'Paramètres'},
] as const;

const ACCESS_SCREENS: {id: DemoAccessScreen; label: string}[] = [
  {id: 'login', label: 'Connexion'},
  {id: 'recovery', label: 'Récupération'},
  {id: 'invite', label: 'Invitation'},
  {id: 'denied', label: 'Accès refusé'},
  {id: 'unconfigured', label: 'Non configuré'},
];

export const DemoPreviewBar: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [dismissedLauncher, setDismissedLauncher] = useState(false);

  // Completely disabled unless VITE_DEMO_MODE=true is explicitly set at build/runtime.
  if (!isDemoBarVisible()) return null;

  const active = isDemoMode();

  const activateDemo = () => {
    setDemoMode(true);
    setDemoAuthState('signed_in');
    resetDemoDb();
    const url = new URL(window.location.href);
    url.searchParams.delete('demo');
    url.searchParams.delete('demo_screen');
    window.location.assign(url.pathname + url.search + url.hash);
  };

  const exitDemo = () => {
    setDemoMode(false);
    clearDemoState();
    const url = new URL(window.location.href);
    url.searchParams.delete('demo');
    url.searchParams.delete('demo_role');
    url.searchParams.delete('demo_screen');
    window.location.assign(url.pathname + url.search);
  };

  const resetData = () => {
    clearDemoState();
    resetDemoDb();
    window.location.reload();
  };

  const switchRole = (nextRole: StaffRole) => {
    setDemoRole(nextRole);
    setDemoAuthState('signed_in');
    if (window.location.pathname.startsWith('/manager')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('demo_screen');
      window.location.assign(url.pathname + url.search + (url.hash || '#overview'));
    } else {
      window.location.assign('/manager/#overview');
    }
  };

  const goManagerView = (viewId: string) => {
    setDemoAuthState('signed_in');
    const target = `/manager/#${viewId}`;
    if (
      window.location.pathname === '/manager/' &&
      !new URLSearchParams(window.location.search).has('demo_screen')
    ) {
      window.location.hash = '#' + viewId;
      setOpen(false);
    } else {
      window.location.assign(target);
    }
  };

  const goAccessScreen = (screen: DemoAccessScreen) => {
    if (screen === 'login' || screen === 'recovery') setDemoAuthState('signed_out');
    else if (screen === 'denied') setDemoAuthState('denied');
    else setDemoAuthState('signed_in');
    window.location.assign(`/manager/?demo_screen=${screen}`);
  };

  const goPaymentState = (token: string) => {
    const target = `/?paiement=1#${token}`;
    if (
      window.location.pathname === '/' &&
      new URLSearchParams(window.location.search).get('paiement') === '1'
    ) {
      window.location.hash = '#' + token;
      window.location.reload();
    } else {
      window.location.assign(target);
    }
  };

  if (!active) {
    if (dismissedLauncher) return null;
    return (
      <aside
        aria-label="Lanceur du mode démonstration"
        className="fixed bottom-20 right-3 md:bottom-4 md:right-4 z-50 flex items-center gap-1 rounded-xl border border-[#c68b2c]/50 bg-[#13261e] text-[#f3f2ec] shadow-xl px-2 py-1.5 text-xs font-semibold"
      >
        <button
          type="button"
          onClick={activateDemo}
          className="inline-flex items-center gap-2 rounded-lg bg-[#dce7be] text-[#13261e] px-3 py-1.5 font-bold hover:bg-[#ebf2d6] cursor-pointer"
        >
          <Sparkles size={14} aria-hidden="true" />
          <span>Mode Démo · Prévisualiser</span>
        </button>
        <button
          type="button"
          aria-label="Masquer le lanceur démo"
          onClick={() => setDismissedLauncher(true)}
          className="p-1.5 rounded-lg text-[#b7c4bc] hover:bg-white/10 cursor-pointer"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </aside>
    );
  }

  const role = getDemoRole();

  return (
    <aside
      aria-label="Navigation du mode démonstration"
      className="fixed bottom-20 right-3 md:bottom-4 md:right-4 z-50 max-w-[calc(100vw-24px)] flex flex-col items-end font-sans text-xs"
    >
      {open && (
        <div className="mb-2 w-[min(92vw,440px)] max-h-[75vh] overflow-y-auto rounded-2xl border border-[#c68b2c]/45 bg-[#13261e] text-[#f3f2ec] shadow-2xl p-4 space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-white/12 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-400" />
                <strong className="text-sm font-extrabold tracking-tight text-[#e3b15c]">
                  Mode Démo indépendant
                </strong>
              </div>
              <p className="text-[11px] text-[#b7c4bc] mt-0.5">
                Données fictives en session · 0 requête vers Supabase
              </p>
            </div>
            <button
              type="button"
              aria-label="Fermer le panneau de prévisualisation"
              onClick={() => setOpen(false)}
              className="p-1.5 rounded-lg text-[#b7c4bc] hover:bg-white/10 cursor-pointer"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          <section className="space-y-1.5" aria-label="Prévisualiser JC Store">
            <h2 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
              <Store size={13} aria-hidden="true" /> JC Store (Boutique)
            </h2>
            <div className="flex flex-wrap gap-1.5">
              <a
                href="/"
                className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 px-2.5 py-1.5 font-semibold text-white"
              >
                Boutique complète
              </a>
              <a
                href="/?offre=netflix"
                className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 px-2.5 py-1.5 font-semibold text-white"
              >
                Fiche offre (Netflix)
              </a>
            </div>
          </section>

          <section className="space-y-1.5" aria-label="Prévisualiser le paiement direct">
            <h2 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
              <CreditCard size={13} aria-hidden="true" /> Règlement direct Mobile Money
            </h2>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => goPaymentState(DEMO_PAYMENT_TOKENS.pending)}
                className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 px-2.5 py-1.5 font-semibold text-white cursor-pointer"
              >
                Instructions à payer
              </button>
              <button
                type="button"
                onClick={() => goPaymentState(DEMO_PAYMENT_TOKENS.submitted)}
                className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 px-2.5 py-1.5 font-semibold text-white cursor-pointer"
              >
                Justificatif transmis
              </button>
              <button
                type="button"
                onClick={() => goPaymentState(DEMO_PAYMENT_TOKENS.verified)}
                className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 px-2.5 py-1.5 font-semibold text-white cursor-pointer"
              >
                Règlement vérifié
              </button>
            </div>
          </section>

          <section className="space-y-2" aria-label="Prévisualiser JC Manager">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                <LayoutDashboard size={13} aria-hidden="true" /> JC Manager
              </h2>
              <div className="inline-flex rounded-lg border border-white/15 bg-white/5 p-0.5">
                <button
                  type="button"
                  aria-pressed={role === 'owner'}
                  onClick={() => switchRole('owner')}
                  className={
                    'px-2 py-1 rounded-md font-bold cursor-pointer ' +
                    (role === 'owner' ? 'bg-[#dce7be] text-[#13261e]' : 'text-[#b7c4bc] hover:text-white')
                  }
                >
                  Propriétaire
                </button>
                <button
                  type="button"
                  aria-pressed={role === 'operator'}
                  onClick={() => switchRole('operator')}
                  className={
                    'px-2 py-1 rounded-md font-bold cursor-pointer ' +
                    (role === 'operator' ? 'bg-[#dce7be] text-[#13261e]' : 'text-[#b7c4bc] hover:text-white')
                  }
                >
                  Opérateur
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MANAGER_VIEWS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => goManagerView(item.id)}
                  className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 px-2.5 py-1.5 font-semibold text-white cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-1.5" aria-label="Prévisualiser les écrans d'accès Manager">
            <h2 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
              <Shield size={13} aria-hidden="true" /> Écrans d’accès Manager
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {ACCESS_SCREENS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => goAccessScreen(s.id)}
                  className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 px-2.5 py-1.5 font-semibold text-white cursor-pointer"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={resetData}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-2.5 py-1.5 font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              <RotateCcw size={13} aria-hidden="true" /> Réinitialiser démo
            </button>
            <button
              type="button"
              onClick={exitDemo}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 px-2.5 py-1.5 font-bold text-rose-200 hover:bg-rose-500/30 cursor-pointer"
            >
              <LogOut size={13} aria-hidden="true" /> Quitter le mode démo
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1.5 rounded-xl border border-[#c68b2c]/50 bg-[#13261e] text-[#f3f2ec] shadow-xl px-2.5 py-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-2 font-bold text-xs text-[#e3b15c] hover:text-[#f0c97d] cursor-pointer"
        >
          <Eye size={14} aria-hidden="true" />
          <span>MODE DÉMO</span>
          <span className="hidden sm:inline text-[11px] font-medium text-[#b7c4bc]">
            · {role === 'owner' ? 'Propriétaire' : 'Opérateur'} · Interfaces
          </span>
          {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
        </button>
      </div>
    </aside>
  );
};
