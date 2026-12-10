import {useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
type Counts={total:number;customers:number;active:number;due_soon:number;expired:number;pending_activation:number;planned:number;other:number};
type Upcoming={within_one_day:number;within_three_days:number;within_seven_days:number};
type Finance={store_verified:number;manual_verified:number;store_allocated:number;manual_allocated:number;unknown_price_periods:number;unallocated_periods:number;manual_refunded:number;store_refunded:number;reference_conflicts:number};
type Snapshot={today:string;counts:Counts;upcoming:Upcoming;finance:Finance};
const format=(n:number)=>n.toLocaleString('fr-FR');
const money=(n:number)=>format(n)+' FCFA';
const valid=(x:unknown):x is Snapshot=>{
 if(!x||typeof x!=='object')return false;
 const r=x as Snapshot;
 const check=(v:object|undefined,keys:string[])=>!!v&&keys.every(k=>{const n=(v as Record<string,unknown>)[k];return typeof n==='number'&&Number.isSafeInteger(n)&&n>=0});
 return typeof r.today==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.today)&&check(r.counts,['total','customers','active','due_soon','expired','pending_activation','planned','other'])&&check(r.upcoming,['within_one_day','within_three_days','within_seven_days'])&&check(r.finance,['store_verified','manual_verified','store_allocated','manual_allocated','unknown_price_periods','unallocated_periods','manual_refunded','store_refunded','reference_conflicts']);
};
export function ManagerV2Dashboard({client,onFilter,onFinance,financeOnly=false}:{client:SupabaseClient;onFilter:(status:string)=>void;onFinance:()=>void;financeOnly?:boolean}){
 const [data,setData]=useState<Snapshot|null>(null),[error,setError]=useState(false),[rev,refresh]=useState(0);
 const [notifications,setNotifications]=useState(()=>{try{return localStorage.getItem('jc-v2-device-reminders')==='enabled'}catch{return false}});
 const [notificationMessage,setNotificationMessage]=useState('');
 const notified=useRef('');
 const toggleNotifications=async()=>{if(notifications){setNotifications(false);try{localStorage.removeItem('jc-v2-device-reminders')}catch{}setNotificationMessage('Alertes de cet appareil désactivées.');return}
 if(!('Notification' in window)){setNotificationMessage('Notifications indisponibles sur ce navigateur. Utilisez les rappels calendrier.');return}
 try{const permission=await Notification.requestPermission();if(permission!=='granted'){setNotificationMessage('Autorisation non accordée. Les rappels calendrier restent disponibles.');return}
 try{localStorage.setItem('jc-v2-device-reminders','enabled')}catch{}setNotifications(true);setNotificationMessage('Alertes activées lorsque le tableau de bord est ouvert.')}catch{setNotificationMessage('Notifications indisponibles. Utilisez les rappels calendrier.')}};
 useEffect(()=>{if(financeOnly)return;const tick=()=>{if(document.visibilityState==='visible')refresh(v=>v+1)};const interval=window.setInterval(tick,60000);window.addEventListener('focus',tick);return()=>{window.clearInterval(interval);window.removeEventListener('focus',tick)}},[financeOnly]);
 useEffect(()=>{if(financeOnly||!notifications||!data||!('Notification' in window)||Notification.permission!=='granted'||!(data.counts.due_soon+data.counts.expired))return;
 const stamp=data.today;let last='';try{last=localStorage.getItem('jc-v2-reminder-last')||''}catch{}if(notified.current===stamp||last===stamp)return;
 notified.current=stamp;
 void(async()=>{try{const title='JC Manager — échéances à traiter',options={body:'Consultez votre tableau de bord sécurisé.',tag:'jc-v2-reminders'};
 const reg='serviceWorker' in navigator?await navigator.serviceWorker.getRegistration():undefined;
 if(reg?.active)await reg.showNotification(title,options);else new Notification(title,options);
 try{localStorage.setItem('jc-v2-reminder-last',stamp)}catch{}
 }catch{setNotificationMessage('Alerte système indisponible. Les échéances restent visibles dans Manager.')}})();
 },[financeOnly,notifications,data]);

 useEffect(()=>{let live=true;setData(null);setError(false);void(async()=>{try{const r=await client.rpc('jc_dashboard_v2');if(r.error||!valid(r.data))throw Error();const check=await client.rpc('jc_my_role');if(check.error||check.data!=='owner')throw Error();if(live)setData(r.data)}catch{if(live)setError(true)}})();return()=>{live=false}},[client,rev]);
 return <section className="manager-panel" aria-label={financeOnly?'Rapprochement financier V2':'Tableau de bord des abonnements V2'}>
 <div className="manager-line"><h2>{financeOnly?'Rapprochement financier des abonnements':'Pilotage des abonnements V2'}</h2><button type="button" onClick={()=>refresh(v=>v+1)}>Actualiser les indicateurs</button></div>
 <p>Indicateurs du registre canonique uniquement. Les anciennes fiches non reprises ne sont pas incluses dans les volumes d’abonnements.</p>
 {error&&<p role="alert">Indicateurs indisponibles. Actualisez pour réessayer.</p>}
 {!data&&!error&&<p role="status">Chargement des indicateurs V2…</p>}
 {data&&<><p>Situation au {data.today} (UTC)</p>
 {!financeOnly&&<><div className="manager-grid">{[{label:'Abonnements',value:data.counts.total,status:'all'},{label:'Actifs (dont à renouveler)',value:data.counts.active,status:'active'},{label:'À renouveler sous 7 jours',value:data.counts.due_soon,status:'due_soon'},{label:'Expirés',value:data.counts.expired,status:'expired'},{label:'Activation en attente',value:data.counts.pending_activation,status:'pending_activation'},{label:'Planifiés',value:data.counts.planned,status:'planned'}].map(m=><article className="manager-card" key={m.status}><p>{m.label}</p><strong>{format(m.value)}</strong><button type="button" onClick={()=>onFilter(m.status)}>Consulter {m.label.toLowerCase()}</button></article>)}</div><p>{format(data.counts.customers)} client(s) distinct(s) · {format(data.counts.other)} fiche(s) dans les autres états</p>
 <h3>Rappels à traiter</h3><button type="button" onClick={()=>void toggleNotifications()}>{notifications?'Désactiver les alertes de cet appareil':'Activer les alertes de cet appareil'}</button><p>Alertes système au plus une fois par jour pendant l’ouverture du tableau de bord. Pour les rappels lorsque Manager est fermé, importez le fichier calendrier depuis la fiche.</p>{notificationMessage&&<p role="status">{notificationMessage}</p>}<div className="manager-list">{[{label:'Sous 1 jour',value:data.upcoming.within_one_day},{label:'Sous 3 jours',value:data.upcoming.within_three_days},{label:'Sous 7 jours',value:data.upcoming.within_seven_days}].map(m=><article key={m.label}><strong>{m.label}</strong><span>{format(m.value)} abonnement(s)</span></article>)}</div><p>Les seuils sont cumulatifs. Aucun message n’est envoyé automatiquement.</p><button type="button" onClick={()=>onFilter('due_soon')}>Traiter les échéances</button></>}
 <h3>Suivi financier — sources distinctes</h3><div className="manager-grid">{[{label:'Règlements Store vérifiés',value:data.finance.store_verified},{label:'Règlements manuels V2 enregistrés',value:data.finance.manual_verified},{label:'Store affecté aux périodes V2',value:data.finance.store_allocated},{label:'Manuel affecté aux périodes V2',value:data.finance.manual_allocated},{label:'Remboursements Store constatés V2',value:data.finance.store_refunded},{label:'Remboursements manuels constatés V2',value:data.finance.manual_refunded}].map(m=><article className="manager-card" key={m.label}><p>{m.label}</p><strong>{money(m.value)}</strong></article>)}</div>{data.finance.reference_conflicts>0&&<p role="alert">{data.finance.reference_conflicts} référence(s) commune(s) Store/manuel à rapprocher. Aucun total combiné.</p>}<p>{format(data.finance.unknown_price_periods)} période(s) sans prix convenu · {format(data.finance.unallocated_periods)} période(s) sans affectation.</p><p>Les tarifs de référence ne sont pas des encaissements. Une absence d’affectation ne prouve pas un impayé. Les deux sources ne sont pas additionnées tant que leur rapprochement n’est pas validé. Les remboursements V2 sont présentés séparément et ne modifient pas la trésorerie historique Store.</p>{!financeOnly&&<button type="button" onClick={onFinance}>Ouvrir la finance</button>}</>}
 </section>
}
