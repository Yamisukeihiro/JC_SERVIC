import React,{useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {StaffRole} from '../../../manager/dashboard';
import type {CatalogueProduct,CataloguePrice,CatalogueCounts} from '../domain/catalogueReconciliation';
import {ManagerCatalogue} from './ManagerCatalogue';
import {ManagerPriceDrafts} from './ManagerPriceDrafts';
import {ManagerGroupedPriceDrafts} from './ManagerGroupedPriceDrafts';
import {ManagerCatalogueCandidates} from './ManagerCatalogueCandidates';
export function ManagerCatalogueWorkspace({client,role,products,prices,counts}:{client:SupabaseClient;role:StaffRole;products:CatalogueProduct[];prices:CataloguePrice[];counts:CatalogueCounts}){
 const [view,setView]=useState<'active'|'drafts'|'versions'>('active');
 const owner=role==='owner';
 return <section><nav className="manager-tabs" aria-label="Vues du catalogue">{([{id:'active',label:'Catalogue actif'},{id:'drafts',label:'Préparer les tarifs'},{id:'versions',label:'Versions privées'}] as const).filter(t=>owner||t.id==='active').map(t=><button type="button" key={t.id} aria-pressed={view===t.id} onClick={()=>setView(t.id)}>{t.label}</button>)}</nav>
 {view==='active'&&<ManagerCatalogue products={products} prices={prices} counts={counts}/>}
 {owner&&view==='drafts'&&<><ManagerGroupedPriceDrafts client={client} products={products}/><details className="manager-panel"><summary>Historique et édition individuelle (avancé)</summary><ManagerPriceDrafts client={client} products={products} prices={prices}/></details></>}
 {owner&&view==='versions'&&<ManagerCatalogueCandidates client={client}/>}</section>;
}
