import React,{useEffect,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';

type Invite = {access_token:string; refresh_token:string} | {invalid:true};

export function readInvitation():Invite|null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (params.get('type')!=='invite' && !params.has('error_code')) return null;
  const access_token=params.get('access_token');
  const refresh_token=params.get('refresh_token');
  return access_token && refresh_token && !params.has('error') ? {access_token,refresh_token} : {invalid:true};
}

export function ManagerInvitation({client,invite,onComplete}:{client:SupabaseClient;invite:Invite;onComplete:()=>void}) {
  const [email,setEmail]=useState('');
  const [invalid,setInvalid]=useState(false);
  const [failure,setFailure]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    async function verify() {
      if ('invalid' in invite) {setFailure('Lien incomplet');setInvalid(true);return;}
      try {
        const result=await client.auth.setSession(invite);
        if(result.error) throw Error('Session non reconnue');
        const {data,error}=await client.auth.getUser();
        if(error || !data.user) throw Error('Compte non vérifié');
        if(!data.user.email_confirmed_at || !data.user.email) throw Error('Adresse non confirmée');
        if(!data.user.invited_at) throw Error('Compte non identifié comme invité');
        if(active) setEmail(data.user.email);
      } catch(e) {if(active){setFailure(e instanceof Error&&['Session non reconnue','Compte non vérifié','Adresse non confirmée','Compte non identifié comme invité'].includes(e.message)?e.message:'Vérification indisponible');setInvalid(true);void client.auth.signOut({scope:'local'}).catch(()=>{})}}
    }
    void verify();
    return ()=>{active=false;};
  },[client,invite]);
  async function save(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    const password=String(fields.get('password'));
    if (password!==fields.get('confirm')) {setError('Les deux mots de passe doivent être identiques.');return;}
    setBusy(true);setError('');
    try {
      const {error}=await client.auth.updateUser({password});
      if (error) throw error;
      onComplete();
    } catch {setError('Le mot de passe n’a pas été enregistré. Vérifiez sa longueur et réessayez.');}
    finally {setBusy(false);}
  }
  return <main className="manager-shell manager-login"><section className="manager-panel">
    <h1>Activer mon accès Manager</h1>
    {invalid ? <p role="alert">{failure}. Demandez une nouvelle invitation au propriétaire du projet.</p>
      : !email ? <p role="status">Vérification de votre invitation…</p>
      : <><p>Compte invité : <strong>{email}</strong></p><form className="manager-form" onSubmit={save}>
        <label>Nouveau mot de passe<input type="password" name="password" autoComplete="new-password" minLength={8} required/></label>
        <label>Confirmer le mot de passe<input type="password" name="confirm" autoComplete="new-password" minLength={8} required/></label>
        <button type="submit" disabled={busy}>Enregistrer mon mot de passe</button>
      </form></>}
    {error && <p role="alert">{error}</p>}
    <a href={window.location.pathname}>Retour à la connexion</a>
  </section></main>;
}
