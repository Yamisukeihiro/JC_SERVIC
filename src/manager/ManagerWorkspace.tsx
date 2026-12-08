import React,{useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {LayoutDashboard,Users,ShoppingBag,Wallet,CalendarClock,Library,LogOut,ShieldCheck,ArrowUpRight,History,Settings} from 'lucide-react';
import {ManagerDashboard,type DashboardState} from './ManagerDashboard';
import {ManagerOperations,type ManagerModule} from './ManagerOperations';
import type {StaffRole} from './dashboard';
import {ManagerAudit} from './ManagerAudit';
import {ManagerAutomation} from './ManagerAutomation';
import {ManagerPaymentLinks} from './ManagerPaymentLinks';
import {ManagerFinance} from './ManagerFinance';
import type {RenewalPrefill} from './renewal';
type View='overview'|ManagerModule|'activity'|'settings'|'finance'|'direct-payments'|'automation';
const modules=[{id:'overview',label:"Vue d'ensemble",icon:LayoutDashboard},{id:'clients',label:'Clients',icon:Users},{id:'commandes',label:'Commandes',icon:ShoppingBag},{id:'paiements',label:'Règlements',icon:Wallet},{id:'abonnements',label:'Abonnements',icon:CalendarClock},{id:'automation',label:'Priorités',icon:CalendarClock},{id:'catalogue',label:'Catalogue',icon:Library},{id:'direct-payments',label:'Justificatifs',icon:Wallet},{id:'finance',label:'Finance',icon:Wallet},{id:'activity',label:'Activité',icon:History},{id:'settings',label:'Paramètres',icon:Settings}] as const;
export function ManagerWorkspace({client,role,dashboard,busy,onRefresh,onSignOut,error}:{client:SupabaseClient;role:StaffRole;dashboard:DashboardState;busy:boolean;onRefresh:()=>void;onSignOut:()=>void;error:string}){
 const [view,setView]=useState<View>('overview');
 const [prefillOrder,setPrefillOrder]=useState<string|undefined>(undefined);
 const [prefillRenewal,setPrefillRenewal]=useState<RenewalPrefill|undefined>(undefined);
 const visible=modules.filter(m=>(m.id!=='activity'&&m.id!=='finance'&&m.id!=='direct-payments')||role==='owner');
 const current=visible.find(m=>m.id===view)??visible[0];
 const navigate=(v:View)=>{setPrefillOrder(undefined);setPrefillRenewal(undefined);setView(v);window.scrollTo({top:0,behavior:'instant'})};
 const metrics=dashboard.kind==='ready'?dashboard.aggregate:null;
 return <div className="manager-app">
 <aside className="manager-sidebar">
 <div className="manager-identity"><img src="/brands/jc-services.webp" alt="" width={44} height={44}/><div><strong>JC Manager</strong><small>ESPACE DE GESTION</small></div></div>
 <div className="manager-nav-label">ESPACE DE TRAVAIL</div>
 <nav aria-label="Modules administratifs" className="manager-navigation">{visible.map(({id,label,icon:Icon})=><button key={id} type="button" aria-pressed={view===id} onClick={()=>navigate(id)}><Icon size={19} aria-hidden="true"/><span>{label}</span></button>)}</nav>
 <div className="manager-sidebar-footer"><div className="manager-account"><ShieldCheck size={20}/><div><strong>{role==='owner'?'Propriétaire':'Opérateur'}</strong><small>Session authentifiée</small></div></div><a href="/">Boutique JC Services <ArrowUpRight size={15}/></a><button disabled={busy} type="button" onClick={onSignOut}><LogOut size={16}/> Se déconnecter</button></div>
 </aside>
 <main className="manager-content"><header className="manager-topbar"><div><span className="manager-eyebrow">JC SERVICES / ADMINISTRATION</span><h1>{current.label}</h1></div><span className="manager-env"><span/> Développement</span></header>
 <div className="manager-notice"><ShieldCheck size={18}/><span>Environnement de recette : utilisez uniquement des données de test.</span></div>
 {error&&<p role="alert" className="manager-message">{error}</p>}
 {view==='overview'&&<>{metrics&&<section className="manager-priorities"><h2>À traiter</h2><div>{[{label:'Commandes à traiter',value:metrics.pendingCount,view:'commandes'},{label:'Solde à recouvrer',value:metrics.outstandingConfirmed.toLocaleString('fr-FR')+' FCFA',view:'paiements'},{label:'Échéances sous 7 jours',value:metrics.dueWithin7Days,view:'abonnements'}].map(t=><button key={t.view} type="button" onClick={()=>navigate(t.view as View)}><span>{t.label}</span><strong>{t.value}</strong><ArrowUpRight size={17}/></button>)}</div></section>}<ManagerDashboard state={dashboard} onRefresh={onRefresh} busy={busy} embedded/><section className="manager-shortcuts" aria-label="Actions rapides"><h2>Actions rapides</h2><p className="manager-footnote">Consultez les justificatifs ou les demandes WhatsApp, vérifiez la réception réelle du règlement, puis livrez et suivez les échéances.</p><div>{visible.filter(m=>m.id!=='overview'&&m.id!=='settings'&&m.id!=='activity').map(({id,label,icon:Icon})=><button key={id} type="button" onClick={()=>navigate(id)}><Icon size={19}/><span>Ouvrir : {label}</span><ArrowUpRight size={15}/></button>)}</div></section></>}
 {view==='activity'&&role==='owner'&&<ManagerAudit client={client}/>}
 {view==='automation'&&<ManagerAutomation client={client} role={role} onDenied={onSignOut} onOrders={()=>navigate('commandes')} onPayment={id=>{setPrefillOrder(id);setPrefillRenewal(undefined);setView('paiements');window.scrollTo({top:0,behavior:'instant'})}} onSubscriptions={()=>navigate('abonnements')}/>}
 {view==='direct-payments'&&role==='owner'&&<ManagerPaymentLinks client={client} onChanged={onRefresh}/>}
 {view==='finance'&&role==='owner'&&<ManagerFinance client={client} onDenied={onSignOut}/>}
 {view==='settings'&&<section className="manager-panel manager-settings"><h2>Compte et sécurité</h2><dl><div><dt>Rôle</dt><dd>{role==='owner'?'Propriétaire':'Opérateur'}</dd></div><div><dt>Connexion</dt><dd>E-mail et mot de passe</dd></div><div><dt>Session</dt><dd>Mémorisée sur cet appareil</dd></div><div><dt>Environnement</dt><dd>Développement</dd></div></dl><p>Ne partagez jamais votre mot de passe ni vos liens d’activation ou de récupération. La gestion des accès est réservée à l’administrateur Supabase.</p><button type="button" disabled={busy} onClick={onSignOut}>Fermer ma session</button></section>}
 {view!=='overview'&&view!=='activity'&&view!=='settings'&&view!=='finance'&&view!=='direct-payments'&&view!=='automation'&&<div className="manager-module-body"><ManagerOperations key={view} client={client} role={role} tab={view} prefillOrder={prefillOrder} prefillRenewal={prefillRenewal} onRenewal={r=>{setPrefillRenewal(r);setPrefillOrder(undefined);setView('commandes');window.scrollTo({top:0,behavior:'instant'})}} onOpenPayment={id=>{setPrefillOrder(id);setView('paiements');window.scrollTo({top:0,behavior:'instant'})}} onChanged={onRefresh} onDenied={onSignOut}/></div>}
 </main></div>;
}
