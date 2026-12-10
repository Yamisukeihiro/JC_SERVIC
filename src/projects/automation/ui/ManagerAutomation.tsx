import React,{useEffect,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {formatFCFA} from '../../../data/services';
import {queueKinds,queueLabels,parseQueue,queueFollowup,type QueueKind,type Queue} from '../domain/automation';
import type {StaffRole} from '../../../manager/dashboard';
export function ManagerAutomation({client,role,onDenied,onOrders,onPayment,onSubscriptions}:{client:SupabaseClient;role:StaffRole;onDenied:()=>void;onOrders:()=>void;onPayment:(id:string)=>void;onSubscriptions:()=>void}){
 const [kind,setKind]=useState<QueueKind>('pending'),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0),[queue,setQueue]=useState<Queue|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(false);
 useEffect(()=>{let active=true;setQueue(null);setBusy(true);setError(false);void(async()=>{try{
 const before=await client.rpc('jc_my_role');if(before.error||before.data!==role){if(active)onDenied();return}
 const result=await client.rpc('jc_automation_queue',{p_kind:kind,p_offset:page*30});if(result.error)throw Error();
 const next=parseQueue(result.data,kind,page*30);
 const after=await client.rpc('jc_my_role');if(after.error||after.data!==role){if(active)onDenied();return}
 if(active)setQueue(next);
 }catch{if(active)setError(true)}finally{if(active)setBusy(false)}})();return()=>{active=false}},[client,role,kind,page,refresh]);
 const change=(k:QueueKind)=>{setQueue(null);setKind(k);setPage(0)};
 return <section className="manager-operations"><div className="manager-workspace"><h2>Priorités opérationnelles</h2><p className="manager-footnote">File calculée à la demande, à partir des commandes et règlements vérifiés. Renouvellements : de 30 jours après échéance à 7 jours avant, hors renouvellements liés non annulés. Aucun message ou paiement automatique.</p>
 <nav className="manager-tabs" aria-label="Files de priorités">{queueKinds.map(k=><button key={k} type="button" aria-pressed={kind===k} onClick={()=>change(k)}>{queueLabels[k]}</button>)}</nav>
 <div className="manager-line"><button type="button" disabled={busy} onClick={()=>setRefresh(n=>n+1)}>Actualiser les priorités</button>{queue&&<span>{queue.count} tâche(s) · {queue.today} UTC</span>}</div>
 {busy?<p role="status">Calcul des priorités…</p>:error?<p role="alert">File indisponible. Vérifiez la migration ou réessayez.</p>:queue&&queue.kind===kind&&queue.offset===page*30?<><div className="manager-list">{queue.rows.map(row=>{const draft=queueFollowup(kind,row,queue.today);return <article key={row.id}><strong>{row.customerName} · {kind==='renewal'?row.productName:row.orderId.slice(0,8)}</strong><span>{kind==='renewal'?'Échéance '+row.day+' · '+row.duration:row.day+' · '+formatFCFA(row.total??0)}</span>{kind==='balance'&&<strong>Solde : {formatFCFA(row.balance??0)}</strong>}{kind==='renewal'&&<span>{row.day<=queue.today?'Échue':'À renouveler'}</span>}<div className="manager-line">{draft&&<a className="manager-action-link" href={draft.url} target="_blank" rel="noopener noreferrer">{draft.label}</a>}<button type="button" onClick={()=>kind==='renewal'?onSubscriptions():kind==='balance'&&role==='owner'?onPayment(row.orderId):onOrders()}>{kind==='renewal'?'Ouvrir les abonnements':kind==='balance'&&role==='owner'?'Ouvrir le règlement':'Ouvrir les commandes'}</button></div></article>})}</div>
 {!queue.rows.length&&<p>Aucune priorité dans cette page.</p>}<div className="manager-line"><button type="button" disabled={page===0} onClick={()=>{setQueue(null);setPage(n=>n-1)}}>Précédente</button><span>Page {page+1}</span><button type="button" disabled={(page+1)*30>=queue.count} onClick={()=>{setQueue(null);setPage(n=>n+1)}}>Suivante</button></div><p className="manager-footnote">Actualisez avant de contacter un client, vérifiez les informations et le consentement au contact. Le lien prépare un message ; vous décidez de son envoi dans WhatsApp. Les renouvellements non liés peuvent nécessiter un contrôle manuel.</p></>:null}
 </div></section>;
}
