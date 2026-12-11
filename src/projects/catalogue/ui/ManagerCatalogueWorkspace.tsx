import React,{useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {StaffRole} from '../../../manager/dashboard';
import type {CatalogueProduct,CataloguePrice,CatalogueCounts} from '../domain/catalogueReconciliation';
import {ManagerCatalogue} from './ManagerCatalogue';
import {ManagerPriceDrafts} from './ManagerPriceDrafts';
import {ManagerGroupedPriceDrafts} from './ManagerGroupedPriceDrafts';
import {ManagerHistoricalOfferEditor} from './ManagerHistoricalOfferEditor';
import {ManagerCatalogueAdditions} from './ManagerCatalogueAdditions';
import {ManagerPromotions} from './ManagerPromotions';
import {ManagerCatalogueCandidates} from './ManagerCatalogueCandidates';
export function ManagerCatalogueWorkspace({client,role,products,prices,counts,onCreated}:{client:SupabaseClient;role:StaffRole;products:CatalogueProduct[];prices:CataloguePrice[];counts:CatalogueCounts;onCreated:()=>Promise<void>}){
 const [view,setView]=useState<'active'|'add'|'historical'|'promotions'|'drafts'|'versions'>('active');
 const owner=role==='owner';
 const storeProducts=products.filter(p=>!p.id.startsWith('manager-')),storePrices=prices.filter(p=>!p.product_id.startsWith('manager-'));
 const storeCounts={products:counts.products===null?null:counts.products-(products.length-storeProducts.length),prices:counts.prices===null?null:counts.prices-(prices.length-storePrices.length)};
 return <section><nav className="manager-tabs" aria-label="Vues du catalogue">{([{id:'active',label:'Catalogue actif'},{id:'add',label:'Ajouter une offre'},{id:'historical',label:'Modifier offres historiques'},{id:'promotions',label:'Promotions'},{id:'drafts',label:'Ancien workflow tarifaire'},{id:'versions',label:'Anciennes versions privées'}] as const).filter(t=>owner||t.id==='active').map(t=><button type="button" key={t.id} aria-pressed={view===t.id} onClick={()=>setView(t.id)}>{t.label}</button>)}</nav>
 {view==='active'&&<ManagerCatalogue products={storeProducts} prices={storePrices} counts={storeCounts}/>}
 {owner&&view==='add'&&<ManagerCatalogueAdditions client={client} products={products} prices={prices} onCreated={onCreated}/>}
 {owner&&view==='historical'&&<ManagerHistoricalOfferEditor client={client} onChanged={onCreated}/>}
 {owner&&view==='promotions'&&<ManagerPromotions client={client} products={products} prices={prices}/>}
 {owner&&view==='drafts'&&<><ManagerGroupedPriceDrafts client={client} products={storeProducts}/><details className="manager-panel"><summary>Historique et édition individuelle (avancé)</summary><ManagerPriceDrafts client={client} products={storeProducts} prices={storePrices}/></details></>}
 {owner&&view==='versions'&&<ManagerCatalogueCandidates client={client}/>}</section>;
}
