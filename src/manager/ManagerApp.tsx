import React,{useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {createManagerClient,getAggregate} from './client';
import {ManagerDashboard,type DashboardState} from './ManagerDashboard';
import {ManagerWorkspace} from './ManagerWorkspace';
import {canAccessDashboard} from './dashboard';
import './manager.css';
import {ManagerInvitation} from './ManagerInvitation';
import type {Invite} from './invitation';

type Screen='login'|'mfa'|'enroll'|'ready'|'denied'|'loading'|'recovery';
export default function ManagerApp({initialInvite=null}:{initialInvite?:Invite|null}){
 const [client]=useState(()=>createManagerClient());
 const [invite,setInvite]=useState(initialInvite);
 const [screen,setScreen]=useState<Screen>('login');
 const [dashboard,setDashboard]=useState<DashboardState>({kind:'loading'});
 const [error,setError]=useState('');
 const [recoveryMessage,setRecoveryMessage]=useState('');
 const [busy,setBusy]=useState(false);
 const [email,setEmail]=useState('');
 const [password,setPassword]=useState('');
 const [showPassword,setShowPassword]=useState(false);
 const [code,setCode]=useState('');
 const [factorId,setFactorId]=useState('');
 const [qr,setQr]=useState('');
 const [role,setRole]=useState<'owner'|'operator'|null>(null);
 const epoch=useRef(0);
 const busyRef=useRef(false);
 const logoutRef=useRef(false);
 const clear=()=>{epoch.current++;setRole(null);setDashboard({kind:'loading'});setPassword('');setShowPassword(false);setCode('');setQr('');setFactorId('');setScreen('login');if(!logoutRef.current){busyRef.current=false;setBusy(false)}};
 useEffect(()=>{
  if(!client)return;
  const {data:{subscription}}=client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')clear()});
  return()=>{subscription.unsubscribe();void client.auth.stopAutoRefresh()};
 },[client]);
 const logout=async()=>{if(logoutRef.current)return;logoutRef.current=true;busyRef.current=true;setBusy(true);clear();setError('');try{if(client){const {error:e}=await client.auth.signOut({scope:'local'});if(e){setError('Session locale masquée. Fermez cet onglet et révoquez la session depuis Supabase.');return}}}catch{setError('Déconnexion distante non confirmée. Fermez cet onglet.');return}logoutRef.current=false;busyRef.current=false;setBusy(false)};
 const authorize=async(c:SupabaseClient,token=epoch.current)=>{
  const {data,error:e}=await c.rpc('jc_my_role');
  if(token!==epoch.current)return;
  if(e||!canAccessDashboard(data)){setRole(null);setDashboard({kind:'denied'});setScreen('denied');return}
  const metrics=await getAggregate(c);
  if(token!==epoch.current)return;
  if(metrics.role!==data)throw Error('Role changed');
  setRole(data);setDashboard({kind:'ready',aggregate:metrics});setScreen('ready');
 };
 const routeAfterLogin=async(c:SupabaseClient,token:number)=>{
  const {data,error:e}=await c.auth.mfa.getAuthenticatorAssuranceLevel();
  if(token!==epoch.current)return;
  if(e||!data)throw Error('MFA unavailable');
  if(data.currentLevel==='aal2'){await authorize(c,token);return}
  const factors=await c.auth.mfa.listFactors();
  if(token!==epoch.current)return;
  if(factors.error)throw Error('MFA unavailable');
  const factor=factors.data.totp.find(f=>f.status==='verified');
  if(factor){setFactorId(factor.id);setScreen('mfa')}else setScreen('enroll');
 };
 const run=async(action:(token:number)=>Promise<void>)=>{if(busyRef.current||logoutRef.current)return;const token=epoch.current;busyRef.current=true;setBusy(true);setError('');try{await action(token)}catch{if(token===epoch.current)setError('Opération impossible. Vérifiez vos informations et réessayez.')}finally{if(token===epoch.current&&!logoutRef.current){busyRef.current=false;setBusy(false)}}};
 const login=(e:React.FormEvent)=>{e.preventDefault();if(!client)return;void run(async token=>{const r=await client.auth.signInWithPassword({email:email.trim(),password});if(token!==epoch.current)return;setPassword('');if(r.error)throw Error('Login failed');await routeAfterLogin(client,token)})};
 const requestRecovery=(e:React.FormEvent)=>{e.preventDefault();if(!client)return;void run(async token=>{try{await client.auth.resetPasswordForEmail(email.trim(),{redirectTo:window.location.origin+'/manager/'})}catch{}if(token===epoch.current)setRecoveryMessage('Si cette adresse peut recevoir un lien de récupération, consultez sa boîte de réception. Vérifiez aussi les courriers indésirables.');})};
 const enroll=()=>{if(!client)return;void run(async token=>{const r=await client.auth.mfa.enroll({factorType:'totp',friendlyName:'JC Manager'});if(token!==epoch.current)return;if(r.error||!r.data)throw Error('Enroll failed');setFactorId(r.data.id);setQr(r.data.totp.qr_code);setScreen('mfa')})};
 const verify=(e:React.FormEvent)=>{e.preventDefault();if(!client)return;void run(async token=>{const r=await client.auth.mfa.challengeAndVerify({factorId,code:code.trim()});if(token!==epoch.current)return;setCode('');if(r.error)throw Error('MFA failed');setQr('');await authorize(client,token)})};
 const refresh=()=>{if(!client||screen!=='ready')return;void run(async token=>{try{await authorize(client,token)}catch{if(token===epoch.current){setRole(null);setDashboard({kind:'error'});setScreen('denied')}throw Error('Refresh failed')}})};
 useEffect(()=>{if(!client||screen!=='ready')return;const check=()=>{if(document.visibilityState==='visible'&&!busyRef.current)refresh()};const interval=window.setInterval(check,60000);document.addEventListener('visibilitychange',check);return()=>{window.clearInterval(interval);document.removeEventListener('visibilitychange',check)}},[client,screen,role]);
 if(!client)return <ManagerDashboard state={{kind:'unconfigured'}}/>;
 if(invite)return <ManagerInvitation client={client} invite={invite} onComplete={()=>{
  setInvite(null);if('recovery' in invite&&invite.recovery){clear();setRecoveryMessage('Mot de passe modifié. Reconnectez-vous avec votre nouveau mot de passe.');return}setScreen('loading');
  void run(async token=>{try{await routeAfterLogin(client,token)}catch{clear();throw Error('MFA unavailable')}});
 }}/>;
 if(screen==='ready'&&role)return <ManagerWorkspace client={client} role={role} dashboard={dashboard} busy={busy} onRefresh={refresh} onSignOut={()=>void logout()} error={error}/>;
 return <main className="manager-shell manager-login manager-access"><aside className="manager-access-intro"><img src="/brands/jc-services.webp" alt="JC Services" width={64} height={64}/><span className="manager-access-kicker">ESPACE DE GESTION</span><h2>Pilotez votre activité.</h2><p>Clients, commandes, règlements, abonnements et catalogue réunis dans un espace privé.</p><div className="manager-access-security"><span>Accès sur invitation</span><span>Double authentification requise</span></div><a href="/">← Boutique JC Services</a></aside><section className="manager-panel"><span className="manager-brand">JC SERVICES / ESPACE PRIVÉ</span><h1>JC Manager</h1><p>Environnement de développement · accès réservé</p>
 {screen==='login'&&<form onSubmit={login} className="manager-form"><label>Adresse e-mail<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label htmlFor="manager-password">Mot de passe</label><div className="manager-password-row"><input id="manager-password" type={showPassword?"text":"password"} autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/><button type="button" aria-pressed={showPassword} onClick={()=>setShowPassword(v=>!v)}>{showPassword?"Masquer":"Afficher"}</button></div><button disabled={busy} type="submit">{busy?'Connexion en cours…':'Se connecter'}</button></form>}
 {screen==='login'&&<button type="button" disabled={busy} onClick={()=>{setScreen('recovery');setError('');setRecoveryMessage('');setPassword('');setShowPassword(false)}}>Mot de passe oublié ?</button>}
 {screen==='recovery'&&<form className="manager-form" onSubmit={requestRecovery}><h2>Récupérer mon accès</h2><label>Adresse e-mail<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label><button type="submit" disabled={busy}>Envoyer un lien de récupération</button><button type="button" disabled={busy} onClick={()=>{setScreen('login');setRecoveryMessage('')}}>Retour à la connexion</button></form>}
 {recoveryMessage&&<p role="status" className="manager-message">{recoveryMessage}</p>}
 {screen==='login'&&<div className="manager-access-help"><strong>Première connexion ?</strong><p>Utilisez le lien d’invitation reçu de l’administrateur pour choisir votre mot de passe, puis configurez votre authentificateur. Aucun compte n’est créé automatiquement.</p></div>}
 {screen==='enroll'&&<div className="manager-form"><h2>Activer la double authentification</h2><p>Utilisez une application d’authentification TOTP. Aucun accès aux données commerciales sans second facteur.</p><button disabled={busy} type="button" onClick={enroll}>Configurer un authentificateur</button></div>}
 {screen==='mfa'&&<form className="manager-form" onSubmit={verify}><h2>Vérification en deux étapes</h2>{qr&&<div><p>Scannez ce QR code dans votre application d’authentification. Ne le partagez pas.</p><img src={qr} alt="QR de configuration TOTP" width={200} height={200}/></div>}<label>Code à 6 chiffres<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value)}/></label><button disabled={busy} type="submit">Vérifier</button></form>}
 {screen==='denied'&&<p role="alert">Accès refusé. Un compte habilité et une double authentification sont requis.</p>}
 {screen!=='login'&&screen!=='recovery'&&<button type="button" disabled={busy} onClick={()=>void logout()}>Se déconnecter</button>}
 {error&&<p role="alert" className="manager-message">{error}</p>}
 </section></main>;
}
