import React, {useEffect, useState} from 'react';
import {createClient, type Session, type SupabaseClient} from '@supabase/supabase-js';
import {Registry, type StaffRole} from './Registry';

type Gate = {kind: 'verify'; factors: {id:string; name:string}[]} | {kind:'staff'; role:StaffRole} | {kind:'denied'|'error'};
type Config = {url:string; key:string};

export default function Portal({config}:{config:Config}) {
  const [client] = useState(() => createClient(config.url, config.key, {
    auth: {persistSession:false, detectSessionInUrl:false, autoRefreshToken:true},
  }));
  const [session,setSession] = useState<Session|null>(null);
  const [gate,setGate] = useState<{token:string; access:Gate}|null>(null);
  const [retry,setRetry] = useState(0);
  const [locked,setLocked] = useState(false);
  useEffect(() => {
    const {data} = client.auth.onAuthStateChange((_event,current) => setSession(current));
    return () => data.subscription.unsubscribe();
  }, [client]);
  const token = session?.access_token;
  useEffect(() => {
    if (!token) {setGate(null); return;}
    let alive = true;
    async function verify() {
      let access:Gate;
      try {
        const {data:role,error} = await client.rpc('jc_my_role');
        if (error) throw error;
        if (role === 'owner' || role === 'operator') access = {kind:'staff',role};
        else {
          const level = await client.auth.mfa.getAuthenticatorAssuranceLevel();
          if (level.error) throw level.error;
          if (level.data.currentLevel === 'aal2') access = {kind:'denied'};
          else {
            const factors = await client.auth.mfa.listFactors();
            if (factors.error) throw factors.error;
            access = {kind:'verify', factors:factors.data.totp.map((f,i) => ({id:f.id, name:f.friendly_name || 'Application ' + (i+1)}))};
          }
        }
      } catch { access = {kind:'error'}; }
      if (alive) setGate({token:token!,access});
    }
    void verify();
    return () => {alive=false;};
  }, [client,token,retry]);

  if (!session) return <SignIn client={client}/>;
  async function signOut() {
    setLocked(true);
    // Discard all in-memory data even if remote logout is unavailable.
    try {await client.auth.signOut({scope:'local'});} finally {window.location.replace(window.location.pathname);}
  }
  const access = gate && gate.token === token ? gate.access : null;
  return <>
    <div className="session"><button className="quiet" onClick={signOut} disabled={locked}>Se déconnecter</button></div>
    {locked || !access ? <p role="status">Vérification de la session…</p>
      : access.kind === 'verify' ? <SecondFactor client={client} factors={access.factors}/>
      : access.kind === 'staff' ? <Registry client={client} role={access.role} onAccessChange={() => {setGate(null);setRetry(v=>v+1);}}/>
      : <section className="panel sign"><h1>{access.kind === 'denied' ? 'Accès réservé à l’équipe' : 'Connexion interrompue'}</h1>
        <p>{access.kind === 'denied' ? 'Ce compte ne dispose pas d’un rôle actif dans JC Services Manager.' : 'Vérifiez votre connexion, puis réessayez.'}</p>
        <button onClick={() => setRetry(v=>v+1)}>Vérifier à nouveau</button></section>}
  </>;
}

function SignIn({client}:{client:SupabaseClient}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function submit(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try {
      const result = await client.auth.signInWithPassword({email:String(form.get('email')).trim(),password:String(form.get('password'))});
      if (result.error) throw result.error;
    } catch {setError('Connexion impossible. Vérifiez vos identifiants et votre connexion.');}
    finally {setBusy(false);}
  }
  return <section className="panel sign"><h1>Connexion à Manager</h1>
    <form onSubmit={submit}>
      <label>Adresse e-mail<input name="email" type="email" required autoComplete="username"/></label>
      <label>Mot de passe<input name="password" type="password" required autoComplete="current-password"/></label>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>Se connecter</button>
    </form></section>;
}

function SecondFactor({client,factors}:{client:SupabaseClient; factors:{id:string;name:string}[]}) {
  const [id,setId] = useState(factors[0]?.id || '');
  const [newFactor,setNewFactor] = useState<{id:string; qr:string; secret:string}|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function enroll() {
    setBusy(true); setError('');
    try {
      const result = await client.auth.mfa.enroll({factorType:'totp',issuer:'JC Services'});
      if (result.error) throw result.error;
      setNewFactor({id:result.data.id,qr:result.data.totp.qr_code,secret:result.data.totp.secret});
    } catch {setError('Impossible de préparer le second facteur. Réessayez ou contactez le propriétaire.');}
    finally {setBusy(false);}
  }
  async function verify(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code'));
    setBusy(true); setError('');
    try {
      const result = await client.auth.mfa.challengeAndVerify({factorId:newFactor?.id || id,code});
      if (result.error) throw result.error;
    } catch {setError('Code refusé ou expiré. Saisissez le code actuel de votre application.');}
    finally {setBusy(false);}
  }
  return <section className="panel sign"><h1>Vérification en deux étapes</h1>
    {!factors.length && !newFactor ? <><p>Associez votre application d’authentification à votre compte Manager.</p><button onClick={enroll} disabled={busy}>Configurer mon application</button></>
      : <form onSubmit={verify}>
        {newFactor && <div><p>Scannez ce code avec votre application d’authentification.</p>
          <img src={newFactor.qr} width="180" height="180" alt="Code QR de configuration du second facteur"/>
          <details><summary>Saisir la clé manuellement</summary><code>{newFactor.secret}</code></details></div>}
        {factors.length > 1 && <label>Application<select value={id} onChange={e=>setId(e.target.value)}>{factors.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
        <label>Code à 6 chiffres<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/></label>
        <button disabled={busy}>Vérifier le code</button>
      </form>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
