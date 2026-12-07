import React,{useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {createManagerClient,getAggregate} from './client';
import {ManagerDashboard,type DashboardState} from './ManagerDashboard';
import {ManagerOperations} from './ManagerOperations';
import {canAccessDashboard} from './dashboard';
import './manager.css';

type Screen='login'|'mfa'|'enroll'|'ready'|'denied'|'loading';
export default function ManagerApp(){
 const [client]=useState(()=>createManagerClient());
 const [screen,setScreen]=useState<Screen>('login');
 const [dashboard,setDashboard]=useState<DashboardState>({kind:'loading'});
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [email,setEmail]=useState('');
 const [password,setPassword]=useState('');
 const [code,setCode]=useState('');
 const [factorId,setFactorId]=useState('');
 const [qr,setQr]=useState('');
 const [role,setRole]=useState<'owner'|'operator'|null>(null);
 const epoch=useRef(0);
 const clear=()=>{epoch.current++;setRole(null);setDashboard({kind:'loading'});setPassword('');setCode('');setQr('');setFactorId('');setScreen('login');setBusy(false)};
 useEffect(()=>{
  if(!client)return;
  const {data:{subscription}}=client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')clear()});
  return()=>{subscription.unsubscribe();void client.auth.stopAutoRefresh()};
 },[client]);
 const logout=async()=>{clear();setError('');if(client){const {error:e}=await client.auth.signOut({scope:'local'});if(e)setError('Déconnexion locale effectuée ; révoquez la session depuis Supabase si nécessaire.')}};
 const authorize=async(c:SupabaseClient)=>{
  const token=epoch.current;
  const {data,error:e}=await c.rpc('jc_my_role');
  if(token!==epoch.current)return;
  if(e||!canAccessDashboard(data)){setRole(null);setDashboard({kind:'denied'});setScreen('denied');return}
  const metrics=await getAggregate(c);
  if(token!==epoch.current)return;
  if(metrics.role!==data)throw Error('Role changed');
  setRole(data);setDashboard({kind:'ready',aggregate:metrics});setScreen('ready');
 };
 const routeAfterLogin=async(c:SupabaseClient)=>{
  const {data,error:e}=await c.auth.mfa.getAuthenticatorAssuranceLevel();
  if(e||!data)throw Error('MFA unavailable');
  if(data.currentLevel==='aal2'){await authorize(c);return}
  const factors=await c.auth.mfa.listFactors();
  if(factors.error)throw Error('MFA unavailable');
  const factor=factors.data.totp.find(f=>f.status==='verified');
  if(factor){setFactorId(factor.id);setScreen('mfa')}else setScreen('enroll');
 };
 const run=async(action:()=>Promise<void>)=>{if(busy)return;setBusy(true);setError('');try{await action()}catch{setError('Opération impossible. Vérifiez vos informations et réessayez.')}finally{setBusy(false)}};
 const login=(e:React.FormEvent)=>{e.preventDefault();if(!client)return;void run(async()=>{const r=await client.auth.signInWithPassword({email:email.trim(),password});setPassword('');if(r.error)throw Error('Login failed');await routeAfterLogin(client)})};
 const enroll=()=>{if(!client)return;void run(async()=>{const r=await client.auth.mfa.enroll({factorType:'totp',friendlyName:'JC Manager'});if(r.error||!r.data)throw Error('Enroll failed');setFactorId(r.data.id);setQr(r.data.totp.qr_code);setScreen('mfa')})};
 const verify=(e:React.FormEvent)=>{e.preventDefault();if(!client)return;void run(async()=>{const r=await client.auth.mfa.challengeAndVerify({factorId,code:code.trim()});setCode('');if(r.error)throw Error('MFA failed');setQr('');await authorize(client)})};
 const refresh=()=>{if(!client||screen!=='ready')return;void run(async()=>{setDashboard({kind:'loading'});try{await authorize(client)}catch{setDashboard({kind:'error'});throw Error('Refresh failed')}})};
 if(!client)return <ManagerDashboard state={{kind:'unconfigured'}}/>;
 if(screen==='ready'&&role)return <><ManagerDashboard state={dashboard} onRefresh={refresh} onSignOut={()=>void logout()}/><ManagerOperations client={client} role={role} onChanged={refresh} onDenied={()=>void logout()}/>{error&&<p role="alert" className="manager-message">{error}</p>}</>;
 return <main className="manager-shell manager-login"><a href="/">← Boutique JC Services</a><section className="manager-panel"><span className="manager-brand">JC SERVICES / ESPACE PRIVÉ</span><h1>JC Manager</h1><p>Environnement de développement · accès réservé</p>
 {screen==='login'&&<form onSubmit={login} className="manager-form"><label>Adresse e-mail<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Mot de passe<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label><button disabled={busy} type="submit">Se connecter</button></form>}
 {screen==='enroll'&&<div className="manager-form"><h2>Activer la double authentification</h2><p>Utilisez une application d’authentification TOTP. Aucun accès aux données commerciales sans second facteur.</p><button disabled={busy} type="button" onClick={enroll}>Configurer un authentificateur</button></div>}
 {screen==='mfa'&&<form className="manager-form" onSubmit={verify}><h2>Vérification en deux étapes</h2>{qr&&<div><p>Scannez ce QR code dans votre application d’authentification. Ne le partagez pas.</p><img src={qr} alt="QR de configuration TOTP" width={200} height={200}/></div>}<label>Code à 6 chiffres<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value)}/></label><button disabled={busy} type="submit">Vérifier</button></form>}
 {screen==='denied'&&<p role="alert">Accès refusé. Un compte habilité et une double authentification sont requis.</p>}
 {screen!=='login'&&<button type="button" onClick={()=>void logout()}>Se déconnecter</button>}
 {error&&<p role="alert" className="manager-message">{error}</p>}
 </section></main>;
}
