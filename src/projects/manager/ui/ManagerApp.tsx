import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Eye, EyeOff, ArrowLeft, ShieldCheck } from 'lucide-react';
import { createManagerClient, getAggregate } from '../domain/client';
import { ManagerDashboard, type DashboardState } from './ManagerDashboard';
import { ManagerWorkspace } from './ManagerWorkspace';
import { canAccessDashboard } from '../domain/dashboard';
import '../../../manager/manager.css';
import { ManagerInvitation } from './ManagerInvitation';
import type { Invite } from '../domain/invitation';
import { getDemoAccessScreen, isDemoMode } from '../../../demo/demoMode';
import { readStorage } from '../../../domain/storage';

type Screen = 'login' | 'ready' | 'denied' | 'loading' | 'recovery';

export default function ManagerApp({ initialInvite = null }: { initialInvite?: Invite | null }) {
  const demoActive = isDemoMode();
  const demoScreen = demoActive ? getDemoAccessScreen() : 'workspace';
  const effectiveInvite: Invite | null =
    initialInvite ??
    (demoActive && demoScreen === 'invite'
      ? { access_token: 'demo-invite-token', refresh_token: 'demo-invite-refresh' }
      : null);

  const [client] = useState(() =>
    demoActive && demoScreen === 'unconfigured' ? null : createManagerClient(!effectiveInvite)
  );
  const [invite, setInvite] = useState(effectiveInvite);
  const [screen, setScreen] = useState<Screen>(
    effectiveInvite
      ? 'login'
      : demoActive && demoScreen === 'recovery'
        ? 'recovery'
        : demoActive && demoScreen === 'login'
          ? 'login'
          : demoActive && demoScreen === 'denied'
            ? 'denied'
            : 'loading'
  );
  const [dashboard, setDashboard] = useState<DashboardState>({ kind: 'loading' });
  const [error, setError] = useState('');
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<'owner' | 'operator' | null>(null);

  const epoch = useRef(0);
  const busyRef = useRef(false);
  const logoutRef = useRef(false);

  // Sync saved theme immediately on Manager entry (light/dark parity with JC Store)
  useEffect(() => {
    const saved = readStorage('jc_theme');
    if (saved === 'dark' || saved === 'light') {
      document.documentElement.classList.toggle('dark', saved === 'dark');
      document.documentElement.setAttribute('data-theme', saved);
    }
  }, []);

  const clear = () => {
    epoch.current++;
    setRole(null);
    setDashboard({ kind: 'loading' });
    setPassword('');
    setShowPassword(false);
    setScreen('login');
    if (!logoutRef.current) {
      busyRef.current = false;
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!client) return;
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') clear();
    });
    return () => {
      subscription.unsubscribe();
      void client.auth.stopAutoRefresh();
    };
  }, [client]);

  const logout = async () => {
    if (logoutRef.current) return;
    logoutRef.current = true;
    busyRef.current = true;
    setBusy(true);
    clear();
    setError('');
    try {
      if (client) {
        const { error: e } = await client.auth.signOut({ scope: 'local' });
        if (e) {
          setError(
            'Session locale masquée. Fermez cet onglet et révoquez la session depuis Supabase.'
          );
          return;
        }
      }
    } catch {
      setError('Déconnexion distante non confirmée. Fermez cet onglet.');
      return;
    }
    logoutRef.current = false;
    busyRef.current = false;
    setBusy(false);
  };

  const authorize = async (c: SupabaseClient, token = epoch.current) => {
    const { data, error: e } = await c.rpc('jc_my_role');
    if (token !== epoch.current) return;
    if (e || !canAccessDashboard(data)) {
      setRole(null);
      setDashboard({ kind: 'denied' });
      setScreen('denied');
      return;
    }
    const metrics = await getAggregate(c);
    if (token !== epoch.current) return;
    if (metrics.role !== data) throw Error('Role changed');
    setRole(data);
    setDashboard({ kind: 'ready', aggregate: metrics });
    setScreen('ready');
  };

  const run = async (action: (token: number) => Promise<void>) => {
    if (busyRef.current || logoutRef.current) return;
    const token = epoch.current;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await action(token);
    } catch {
      if (token === epoch.current) {
        setError('Opération impossible. Vérifiez vos informations et réessayez.');
      }
    } finally {
      if (token === epoch.current && !logoutRef.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  // Resume only a real session; server authorization and aggregates are always rechecked.
  useEffect(() => {
    if (
      !client ||
      effectiveInvite ||
      (demoActive && (demoScreen === 'login' || demoScreen === 'recovery' || demoScreen === 'denied'))
    ) {
      return;
    }
    let active = true;
    const token = epoch.current;
    busyRef.current = true;
    setBusy(true);
    void (async () => {
      try {
        const session = await client.auth.getSession();
        if (!active || token !== epoch.current) return;
        if (session.error || !session.data.session) {
          setScreen('login');
          return;
        }
        const identity = await client.auth.getUser();
        if (!active || token !== epoch.current) return;
        if (identity.error || !identity.data.user) {
          setScreen('denied');
          return;
        }
        await authorize(client, token);
      } catch {
        if (active && token === epoch.current) {
          setRole(null);
          setDashboard({ kind: 'error' });
          setScreen('denied');
          setError('Session indisponible. Reconnectez-vous.');
        }
      } finally {
        if (active && token === epoch.current) {
          busyRef.current = false;
          setBusy(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [client, effectiveInvite, demoActive, demoScreen]);

  const login = (e: React.FormEvent) => {
    e.preventDefault();
    if (!client) return;
    void run(async (token) => {
      const r = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (token !== epoch.current) return;
      setPassword('');
      if (r.error) throw Error('Login failed');
      await authorize(client, token);
    });
  };

  const requestRecovery = (e: React.FormEvent) => {
    e.preventDefault();
    if (!client) return;
    void run(async (token) => {
      try {
        await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin + '/manager/',
        });
      } catch {}
      if (token === epoch.current) {
        setRecoveryMessage(
          'Si cette adresse peut recevoir un lien de récupération, consultez sa boîte de réception. Vérifiez aussi les courriers indésirables.'
        );
      }
    });
  };

  const refresh = () => {
    if (!client || screen !== 'ready') return;
    void run(async (token) => {
      try {
        await authorize(client, token);
      } catch {
        if (token === epoch.current) {
          setRole(null);
          setDashboard({ kind: 'error' });
          setScreen('denied');
        }
        throw Error('Refresh failed');
      }
    });
  };

  useEffect(() => {
    if (!client || screen !== 'ready') return;
    const check = () => {
      if (document.visibilityState === 'visible' && !busyRef.current) refresh();
    };
    const interval = window.setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', check);
    };
  }, [client, screen, role]);

  if (!client) return <ManagerDashboard state={{ kind: 'unconfigured' }} />;

  if (invite) {
    return (
      <ManagerInvitation
        client={client}
        invite={invite}
        onComplete={() => {
          setInvite(null);
          clear();
          setRecoveryMessage(
            'recovery' in invite && invite.recovery
              ? 'Mot de passe modifié. Reconnectez-vous avec votre nouveau mot de passe.'
              : 'Mot de passe enregistré. Connectez-vous avec votre adresse e-mail et votre mot de passe. Votre compte doit être habilité par l’administrateur.'
          );
        }}
      />
    );
  }

  if (screen === 'ready' && role) {
    return (
      <ManagerWorkspace
        key={role}
        client={client}
        role={role}
        dashboard={dashboard}
        busy={busy}
        onRefresh={refresh}
        onSignOut={() => void logout()}
        error={error}
      />
    );
  }

  return (
    <main className="manager-shell manager-login manager-access">
      <aside className="manager-access-intro">
        <img src="/brands/jc-services.webp" alt="JC Services" width={60} height={60} />
        <span className="manager-access-kicker">ESPACE DE GESTION</span>
        <h2>Pilotez votre activité.</h2>
        <p>
          Le même cockpit sur téléphone et ordinateur : abonnements, clients, commandes,
          justificatifs Mobile Money et finance. Installez-le depuis le menu du navigateur.
        </p>
        <div className="manager-access-security">
          <span>Accès personnel sécurisé</span>
          <span>Compte propriétaire habilité</span>
        </div>
        <a href="/">
          <ArrowLeft size={14} aria-hidden="true" /> Boutique JC Services
        </a>
      </aside>

      <section className="manager-panel">
        <span className="manager-brand">JC SERVICES / ESPACE PRIVÉ</span>
        <h1 className="manager-access-title">JC Manager</h1>
        <p className="manager-access-sub">
          {demoActive
            ? 'Mode démonstration · données fictives locales'
            : 'Environnement privé · accès réservé'}
        </p>

        {screen === 'loading' && (
          <p role="status" className="manager-access-status">
            Vérification de votre accès personnel…
          </p>
        )}

        {screen === 'login' && demoActive && (
          <p className="manager-message">
            Prévisualisation démo : saisissez n’importe quelle adresse e-mail et mot de passe pour
            ouvrir le tableau de bord (utilisez « operateur@demo.local » pour le rôle Opérateur ou
            « refus@demo.local » pour l’écran Accès refusé).
          </p>
        )}

        {screen === 'login' && (
          <form onSubmit={login} className="manager-form">
            <label>
              Adresse e-mail
              <input
                type="email"
                autoComplete="username"
                required
                placeholder="vous@jcservices.bf"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label htmlFor="manager-password">Mot de passe</label>
            <div className="manager-password-row">
              <input
                id="manager-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? 'Masquer la saisie' : 'Afficher la saisie'}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                <span>{showPassword ? 'Masquer' : 'Afficher'}</span>
              </button>
            </div>
            <button disabled={busy} type="submit">
              {busy ? 'Connexion en cours…' : 'Se connecter'}
            </button>
          </form>
        )}

        {screen === 'login' && (
          <div className="manager-access-links">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setScreen('recovery');
                setError('');
                setRecoveryMessage('');
                setPassword('');
                setShowPassword(false);
              }}
            >
              Mot de passe oublié ?
            </button>
          </div>
        )}

        {screen === 'recovery' && (
          <form className="manager-form" onSubmit={requestRecovery}>
            <h2>Récupérer mon accès</h2>
            <label>
              Adresse e-mail
              <input
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <button type="submit" disabled={busy}>
              Envoyer un lien de récupération
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setScreen('login');
                setRecoveryMessage('');
              }}
            >
              Retour à la connexion
            </button>
          </form>
        )}

        {recoveryMessage && (
          <p role="status" className="manager-message">
            {recoveryMessage}
          </p>
        )}

        {screen === 'login' && (
          <div className="manager-access-help">
            <strong>
              <ShieldCheck size={14} aria-hidden="true" /> Espace réservé au propriétaire
            </strong>
            <p>
              Identifiez-vous une première fois sur cet appareil personnel. La session est mémorisée
              pour ouvrir directement votre tableau de bord lors des prochaines visites. Sur un
              appareil partagé, déconnectez-vous après utilisation.
            </p>
          </div>
        )}

        {screen === 'denied' && (
          <p role="alert" className="manager-message">
            Accès refusé. Ce compte n’est pas autorisé à accéder à JC Manager.
          </p>
        )}

        {screen !== 'login' && screen !== 'recovery' && screen !== 'loading' && (
          <button type="button" disabled={busy} onClick={() => void logout()}>
            Se déconnecter
          </button>
        )}

        {error && (
          <p role="alert" className="manager-message">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
