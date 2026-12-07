import React,{useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {LayoutDashboard,Users,ShoppingBag,Wallet,CalendarClock,Library,LogOut,ShieldCheck,ArrowUpRight} from 'lucide-react';
import {ManagerDashboard,type DashboardState} from './ManagerDashboard';
import {ManagerOperations,type ManagerModule} from './ManagerOperations';
import type {StaffRole} from './dashboard';
type View='overview'|ManagerModule;
const modules=[{id:'overview',label:"Vue d'ensemble",icon:LayoutDashboard},{id:'clients',label:'Clients',icon:Users},{id:'commandes',label:'Commandes',icon:ShoppingBag},{id:'paiements',label:'Règlements',icon:Wallet},{id:'abonnements',label:'Abonnements',icon:CalendarClock},{id:'catalogue',label:'Catalogue',icon:Library}] as const;
export function ManagerWorkspace({client,role,dashboard,busy,onRefresh,onSignOut,error}:{client:SupabaseClient;role:StaffRole;dashboard:DashboardState;busy:boolean;onRefresh:()=>void;onSignOut:()=>void;error:string}){
 const [view,setView]=useState<View>('overview');
 const current=modules.find(m=>m.id===view)!;
 return <div className="manager-app">
 <aside className="manager-sidebar">
 <div className="manager-identity"><img src="/brands/jc-services.webp" alt="" width={44} height={44}/><div><strong>JC Manager</strong><small>ESPACE DE GESTION</small></div></div>
 <div className="manager-nav-label">ESPACE DE TRAVAIL</div>
 <nav aria-label="Modules administratifs" className="manager-navigation">{modules.map(({id,label,icon:Icon})=><button key={id} type="button" aria-pressed={view===id} onClick={()=>setView(id)}><Icon size={19} aria-hidden="true"/><span>{label}</span></button>)}</nav>
 <div className="manager-sidebar-footer"><div className="manager-account"><ShieldCheck size={20}/><div><strong>{role==='owner'?'Propriétaire':'Opérateur'}</strong><small>Double authentification active</small></div></div><a href="/">Boutique JC Services <ArrowUpRight size={15}/></a><button disabled={busy} type="button" onClick={onSignOut}><LogOut size={16}/> Se déconnecter</button></div>
 </aside>
 <main className="manager-content"><header className="manager-topbar"><div><span className="manager-eyebrow">JC SERVICES / ADMINISTRATION</span><h1>{current.label}</h1></div><span className="manager-env"><span/> Développement</span></header>
 <div className="manager-notice"><ShieldCheck size={18}/><span>Environnement de recette : utilisez uniquement des données de test.</span></div>
 {error&&<p role="alert" className="manager-message">{error}</p>}
 {view==='overview'&&<><ManagerDashboard state={dashboard} onRefresh={onRefresh} busy={busy} embedded/><section className="manager-shortcuts" aria-label="Actions rapides"><h2>Actions rapides</h2><div>{modules.filter(m=>m.id!=='overview').map(({id,label,icon:Icon})=><button key={id} type="button" onClick={()=>setView(id)}><Icon size={19}/><span>Ouvrir : {label}</span><ArrowUpRight size={15}/></button>)}</div></section></>}
 <div hidden={view==='overview'} className="manager-module-body"><ManagerOperations client={client} role={role} tab={view==='overview'?'clients':view} onChanged={onRefresh} onDenied={onSignOut}/></div>
 </main></div>;
}
