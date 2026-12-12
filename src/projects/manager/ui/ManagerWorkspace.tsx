import React,{useState,useEffect,useRef} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {LayoutDashboard,Users,ShoppingBag,Wallet,CalendarClock,Library,LogOut,ShieldCheck,ArrowUpRight,History,Settings,Tags,Menu,ChevronDown,FileCheck} from 'lucide-react';
import {ManagerDashboard,type DashboardState} from './ManagerDashboard';
import {ManagerOperations,type ManagerModule} from './ManagerOperations';
import type {StaffRole} from '../domain/dashboard';
import {ManagerV2Dashboard} from '../../subscriptions/ui/ManagerV2Dashboard';
import {ManagerMigrationV2} from '../../subscriptions/ui/ManagerMigrationV2';
import {ManagerSubscriptionsV2} from '../../subscriptions/ui/ManagerSubscriptionsV2';
import {ManagerSubscriptionRegister} from '../../subscriptions/ui/ManagerSubscriptionRegister';
import {ManagerAudit} from './ManagerAudit';
import {ManagerAutomation} from '../../automation/ui/ManagerAutomation';
import {ManagerPaymentLinks} from '../../payments/ui/ManagerPaymentLinks';
import {ManagerFinance} from '../../finance/ui/ManagerFinance';
import type {RenewalPrefill} from '../../subscriptions/domain/renewal';
type SubscriptionView='canonical'|'migration'|'legacy'|'store';
type View='overview'|ManagerModule|'activity'|'settings'|'finance'|'direct-payments'|'automation'|'promotions';
const groups=[
 {label:'Pilotage',items:[{id:'overview',label:"Vue d'ensemble",icon:LayoutDashboard},{id:'automation',label:'Priorités',icon:CalendarClock}]},
 {label:'Gestion clientèle',items:[{id:'clients',label:'Clients',icon:Users},{id:'abonnements',label:'Abonnements',icon:CalendarClock},{id:'commandes',label:'Commandes',icon:ShoppingBag}]},
 {label:'Gestion commerciale',items:[{id:'catalogue',label:'Catalogue',icon:Library},{id:'promotions',label:'Promotions',icon:Tags}]},
 {label:'Finances',items:[{id:'paiements',label:'Règlements',icon:Wallet},{id:'direct-payments',label:'Justificatifs',icon:FileCheck},{id:'finance',label:'Finance',icon:Wallet}]},
 {label:'Administration',items:[{id:'activity',label:'Activité',icon:History},{id:'settings',label:'Paramètres',icon:Settings}]},
] as const satisfies readonly {label:string;items:readonly {id:View;label:string;icon:typeof LayoutDashboard}[]}[];
const ownerModules:readonly View[]=['activity','finance','direct-payments','promotions'];
export function ManagerWorkspace({client,role,dashboard,busy,onRefresh,onSignOut,error}:{client:SupabaseClient;role:StaffRole;dashboard:DashboardState;busy:boolean;onRefresh:()=>void;onSignOut:()=>void;error:string}){
 const visibleGroups=groups.map(g=>({...g,items:[...g.items].filter(m=>role==='owner'||!ownerModules.includes(m.id))})).filter(g=>g.items.length>0);
 const visible=visibleGroups.flatMap(g=>g.items);
 const [menuOpen,setMenuOpen]=useState(false);
 const readView=():View=>visible.find(m=>m.id===window.location.hash.slice(1))?.id??'overview';
 const [view,setView]=useState<View>(readView);
 const [initialFilter,setInitialFilter]=useState('');
 const [subscriptionView,setSubscriptionView]=useState<SubscriptionView>('canonical');
 const unified=role==='owner'&&import.meta.env.VITE_MANAGER_V2==='true';
 const migrationEnabled=unified&&import.meta.env.VITE_MANAGER_V2_MIGRATION==='true';
 const [showLegacyOverview,setShowLegacyOverview]=useState(false);
 const heading=useRef<HTMLHeadingElement>(null);
 const firstView=useRef(true);
 useEffect(()=>{
  const restore=()=>{setPrefillOrder(undefined);setPrefillRenewal(undefined);setInitialFilter('');setSubscriptionView('canonical');setMenuOpen(false);setView(readView())};
  window.addEventListener('hashchange',restore);
  return ()=>window.removeEventListener('hashchange',restore);
 },[role]);
 useEffect(()=>{
  if(firstView.current){firstView.current=false;return}
  heading.current?.focus({preventScroll:true});
 },[view]);
 const [prefillOrder,setPrefillOrder]=useState<string|undefined>(undefined);
 const [prefillRenewal,setPrefillRenewal]=useState<RenewalPrefill|undefined>(undefined);
 const current=visible.find(m=>m.id===view)??visible[0];
 const navigate=(v:View,filter='')=>{if(!visible.some(m=>m.id===v))return;setMenuOpen(false);if(location.hash!=='#'+v)history.pushState(null,'','#'+v);setInitialFilter(filter);if(v==='abonnements')setSubscriptionView(filter.startsWith('register-')?'legacy':filter&&!filter.startsWith('v2-')?'store':'canonical');setPrefillOrder(undefined);setPrefillRenewal(undefined);setView(v);window.scrollTo({top:0,behavior:'instant'})};
 const [registerAlerts,setRegisterAlerts]=useState<{expired:number;due:number}|null>(null);
 const [installPrompt,setInstallPrompt]=useState<(Event&{prompt:()=>Promise<void>})|null>(null);
 useEffect(()=>{const handler=(e:Event)=>{e.preventDefault();setInstallPrompt(e as Event&{prompt:()=>Promise<void>})};const installed=()=>setInstallPrompt(null);window.addEventListener('beforeinstallprompt',handler);window.addEventListener('appinstalled',installed);return()=>{window.removeEventListener('beforeinstallprompt',handler);window.removeEventListener('appinstalled',installed)}},[]);
 useEffect(()=>{if(role!=='owner'||view!=='overview'||(unified&&import.meta.env.VITE_MANAGER_V2_DASHBOARD==='true'&&!showLegacyOverview))return;let live=true;const update=async()=>{try{const a=await client.rpc('jc_my_role');if(a.error||a.data!=='owner')throw Error();const q=await client.rpc('jc_subscription_register',{p_query:'',p_filter:'all',p_offset:10000});if(q.error||!Number.isSafeInteger(q.data?.expired)||!Number.isSafeInteger(q.data?.due))throw Error();if(live)setRegisterAlerts({expired:q.data.expired,due:q.data.due})}catch{if(live)setRegisterAlerts(null)}};void update();const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void update()},60000);return()=>{live=false;window.clearInterval(timer)}},[role,view,client,unified,showLegacyOverview]);
 const metrics=dashboard.kind==='ready'?dashboard.aggregate:null;
 return <div className="manager-app">
 <a className="manager-skip" href="#manager-main" onClick={event=>{event.preventDefault();heading.current?.focus()}}>Aller au contenu</a>
 <aside className="manager-sidebar">
 <div className="manager-identity"><img src="/brands/jc-services.webp" alt="" width={44} height={44}/><div><strong>JC Manager</strong><small>JC Services</small></div></div>

 <button type="button" className="manager-menu-toggle" aria-label="Menu de navigation" aria-expanded={menuOpen} aria-controls="manager-modules" onClick={()=>setMenuOpen(v=>!v)}><Menu size={20} aria-hidden="true"/><span><small>Navigation</small><strong>{current.label}</strong></span><ChevronDown size={17} className={menuOpen?'is-open':''} aria-hidden="true"/></button>
 <nav id="manager-modules" aria-label="Modules administratifs" className={'manager-navigation manager-grouped-navigation'+(menuOpen?' is-open':'')}>{visibleGroups.map(g=><div className="manager-nav-group" role="group" aria-label={g.label} key={g.label}><p className="manager-group-label">{g.label}</p>{g.items.map(({id,label,icon:Icon})=><button key={id} type="button" aria-pressed={view===id} onClick={()=>navigate(id)}><Icon size={18} aria-hidden="true"/><span>{label}</span></button>)}</div>)}</nav>
 <div className="manager-sidebar-footer"><div className="manager-account"><ShieldCheck size={20}/><div><strong>{role==='owner'?'Propriétaire':'Opérateur'}</strong><small>Session authentifiée</small></div></div><a href="/">Boutique JC Services <ArrowUpRight size={15}/></a><button disabled={busy} type="button" onClick={onSignOut}><LogOut size={16}/> Se déconnecter</button></div>
 </aside>
 <main className="manager-content" id="manager-main"><header className="manager-topbar"><div><span className="manager-eyebrow">JC SERVICES · ESPACE DE GESTION</span><h1 tabIndex={-1} ref={heading}>{current.label}</h1><p className="jc-office-subtitle">{view==='abonnements'?'Suivez vos clients, leurs périodes et renouvellements.':view==='clients'?'Gérez vos contacts et consultez leur historique.':view==='promotions'?'Créez vos campagnes, suivez leurs ventes et gérez leurs périodes de validité.':"Pilotez votre activité depuis un espace centralisé."}</p></div><div className="jc-install-control">{installPrompt&&<button type="button" onClick={()=>{void installPrompt.prompt();setInstallPrompt(null)}}>Installer JC Manager</button>}<span className="manager-env"><span/> Développement</span></div></header>
 <div className="manager-notice"><ShieldCheck size={18}/><span>Utilisez des données de test dans cet espace de développement.</span></div>
 {error&&<p role="alert" className="manager-message">{error}</p>}
 {view==='overview'&&<>{role==='owner'&&import.meta.env.VITE_MANAGER_V2==='true'&&import.meta.env.VITE_MANAGER_V2_DASHBOARD==='true'&&<ManagerV2Dashboard client={client} onFilter={s=>navigate('abonnements','v2-'+s)} onFinance={()=>navigate('finance')}/>} {unified&&import.meta.env.VITE_MANAGER_V2_DASHBOARD==='true'&&<button className="jc-v2-secondary-toggle" type="button" aria-expanded={showLegacyOverview} aria-controls="jc-legacy-overview" onClick={()=>setShowLegacyOverview(v=>!v)}>{showLegacyOverview?'Masquer les indicateurs historiques':'Afficher les indicateurs historiques Store et Manager'}</button>}<div id="jc-legacy-overview" hidden={unified&&import.meta.env.VITE_MANAGER_V2_DASHBOARD==='true'&&!showLegacyOverview}>{registerAlerts&&<section className="jc-register-alerts" aria-label="Rappels du registre"><button type="button" onClick={()=>navigate('abonnements','register-expired')}><CalendarClock size={18}/> Échéances atteintes (registre) <strong>{registerAlerts.expired}</strong></button><button type="button" onClick={()=>navigate('abonnements','register-due')}>Sous 7 jours (registre) <strong>{registerAlerts.due}</strong></button></section>}{metrics&&<section className="manager-priorities"><h2>À traiter</h2><div>{[{label:'Commandes à traiter',value:metrics.pendingCount,view:'commandes',filter:'open'},{label:'Solde à recouvrer',value:metrics.outstandingConfirmed.toLocaleString('fr-FR')+' FCFA',view:'commandes',filter:'confirmed'},{label:'Échéances sous 7 jours',value:metrics.dueWithin7Days,view:'abonnements',filter:'due'}].map(t=><button key={t.label} type="button" onClick={()=>navigate(t.view as View,t.filter)}><span>{t.label}</span><strong>{t.value}</strong><ArrowUpRight size={17}/></button>)}</div></section>}<ManagerDashboard state={dashboard} onRefresh={onRefresh} busy={busy} embedded/></div><section className="manager-shortcuts"><h2>Actions rapides</h2><div>{[{id:'clients',label:'Nouveau client',Icon:Users},{id:'commandes',label:'Nouvelle commande',Icon:ShoppingBag},{id:'abonnements',label:'Gérer les abonnements',Icon:CalendarClock}].map(({id,label,Icon})=><button key={id} type="button" onClick={()=>navigate(id as View)}><Icon size={18}/>{label}<ArrowUpRight size={15}/></button>)}</div></section></>}
 {view==='abonnements'&&unified&&<section className="jc-v2-section-navigation" aria-label="Espaces abonnements"><div><h2>Espace abonnements</h2><p>Le registre V2 est votre espace de gestion quotidien. Les sources historiques restent accessibles séparément.</p></div><nav aria-label="Sections des abonnements" className="jc-v2-section-tabs">{([{id:'canonical',label:'Registre V2'},{id:'migration',label:'Reprise des données'},{id:'legacy',label:'Ancien registre'},{id:'store',label:'Commandes Store'}] as {id:SubscriptionView;label:string}[]).filter(s=>s.id!=='migration'||migrationEnabled).map(s=><button key={s.id} type="button" aria-pressed={subscriptionView===s.id} onClick={()=>{setInitialFilter('');setSubscriptionView(s.id)}}>{s.label}</button>)}</nav><p className="jc-v2-muted">Changez d’espace après avoir enregistré vos modifications.</p></section>}
 {view==='abonnements'&&unified&&subscriptionView==='canonical'&&<ManagerSubscriptionsV2 key={'canonical-v2:'+initialFilter} client={client} initialStatus={initialFilter.startsWith('v2-')?initialFilter.slice(3):'all'}/>}
 {view==='abonnements'&&migrationEnabled&&subscriptionView==='migration'&&<ManagerMigrationV2 client={client}/>}
 {view==='abonnements'&&role==='owner'&&(!unified||subscriptionView==='legacy')&&<ManagerSubscriptionRegister key={'legacy-register:'+initialFilter} client={client} initialFilter={initialFilter==='register-expired'?'expired':initialFilter==='register-due'?'due':'all'}/>}
 {view==='activity'&&role==='owner'&&<ManagerAudit client={client}/>}
 {view==='automation'&&<ManagerAutomation client={client} role={role} onDenied={onSignOut} onOrders={()=>navigate('commandes')} onPayment={id=>{navigate('paiements');setPrefillOrder(id)}} onSubscriptions={()=>navigate('abonnements')}/>}
 {view==='direct-payments'&&role==='owner'&&<ManagerPaymentLinks client={client} onChanged={onRefresh}/>}
 {view==='finance'&&role==='owner'&&<>{import.meta.env.VITE_MANAGER_V2==='true'&&import.meta.env.VITE_MANAGER_V2_DASHBOARD==='true'&&<ManagerV2Dashboard client={client} financeOnly onFilter={()=>navigate('abonnements')} onFinance={()=>navigate('finance')}/>}<ManagerFinance client={client} onDenied={onSignOut}/></>}
 {view==='settings'&&<section className="manager-panel manager-settings"><h2>Compte et sécurité</h2><dl><div><dt>Rôle</dt><dd>{role==='owner'?'Propriétaire':'Opérateur'}</dd></div><div><dt>Connexion</dt><dd>E-mail et mot de passe</dd></div><div><dt>Session</dt><dd>Mémorisée sur cet appareil</dd></div><div><dt>Environnement</dt><dd>Développement</dd></div></dl><p>Ne partagez jamais votre mot de passe ni vos liens d’activation ou de récupération. La gestion des accès est réservée à l’administrateur Supabase.</p><button type="button" disabled={busy} onClick={onSignOut}>Fermer ma session</button></section>}
 {view!=='overview'&&view!=='activity'&&view!=='settings'&&view!=='finance'&&view!=='automation'&&view!=='direct-payments'&&(view!=='abonnements'||!unified||subscriptionView==='store')&&<div className="manager-module-body">{view==='abonnements'&&<h2 className="jc-register-linked">Abonnements liés aux commandes du Store</h2>}<ManagerOperations key={'operations:'+view+':'+initialFilter} initialFilter={initialFilter.startsWith('register-')||initialFilter.startsWith('v2-')?'':initialFilter} client={client} role={role} tab={view==='promotions'?'catalogue':view} promotionsOnly={view==='promotions'} onOpenPromotions={()=>navigate('promotions')} prefillOrder={prefillOrder} prefillRenewal={prefillRenewal} onRenewal={r=>{navigate('commandes');setPrefillRenewal(r)}} onOpenPayment={id=>{navigate('paiements');setPrefillOrder(id)}} onChanged={onRefresh} onDenied={onSignOut}/></div>}
 </main></div>;
}
