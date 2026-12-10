import React,{useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {CatalogueProduct,CataloguePrice} from '../domain/catalogueReconciliation';
import {formatFCFA} from '../../../data/services';
import {ManagerOfferPublication} from './ManagerOfferPublication';
const durations=[1,3,6,12,24] as const;
const categories=[['ai','Intelligence artificielle'],['design','Design et création'],['streaming','Streaming'],['music','Musique'],['office','Productivité'],['storage','Stockage'],['training','Formation'],['other','Autre']] as const;
export function ManagerCatalogueAdditions({client,products,prices,onCreated}:{client:SupabaseClient;products:CatalogueProduct[];prices:CataloguePrice[];onCreated:()=>Promise<void>}){
 const [name,setName]=useState(''),[category,setCategory]=useState('other'),[amounts,setAmounts]=useState<Record<number,string>>({}),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [editing,setEditing]=useState<string|null>(null);
 const lock=useRef(false),pending=useRef<{signature:string;id:string}|null>(null);
 const formulas=durations.filter(m=>(amounts[m]??'').trim()!=='').map(months=>({months,price:Number(amounts[months])}));
 const valid=name.trim().length>=2&&name.trim().length<=80&&formulas.length>0&&formulas.every(f=>/^[1-9][0-9]{0,8}$/.test(amounts[f.months])&&Number.isSafeInteger(f.price));
 const save=async(e:React.FormEvent)=>{e.preventDefault();if(!valid||lock.current)return;
 const signature=JSON.stringify([name.trim(),category,formulas]);const id=pending.current?.signature===signature?pending.current.id:crypto.randomUUID();pending.current={signature,id};
 lock.current=true;setBusy(true);setMessage('');try{const r=await client.rpc('jc_create_manager_offer_v2',{p_request:id,p_name:name.trim(),p_category:category,p_formulas:formulas});if(r.error){setMessage(r.error.message==='Offer name already exists'?'Une référence porte déjà ce nom.':'Enregistrement non confirmé. Réessayez la même demande ou actualisez.');return}if(r.data!=='manager-'+id)throw Error();
 pending.current=null;setEditing(r.data);setName('');setAmounts({});setMessage('Offre ajoutée au catalogue de gestion. Non publiée sur JC Store.');try{await onCreated()}catch{setMessage('Offre enregistrée. Actualisez la liste pour la consulter.')}
 }catch{setMessage('Enregistrement non confirmé. Actualisez avant de réessayer.')}finally{lock.current=false;setBusy(false)}};
 const rows=products.filter(p=>p.id.startsWith('manager-'));
 return <section className="manager-panel" aria-label="Ajout au catalogue de gestion"><h3>Ajouter une offre</h3><p>Les nouvelles références sont utilisables pour les abonnements dans JC Manager. Préparez ensuite la description et le logo, puis publiez explicitement sur JC Store.</p>
 <form className="manager-form" onSubmit={save}><label>Nom de l’offre<input required minLength={2} maxLength={80} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label><label>Catégorie<select value={category} disabled={busy} onChange={e=>setCategory(e.target.value)}>{categories.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
 <fieldset disabled={busy}><legend>Formules et tarifs (FCFA)</legend><p>Renseigner au moins un prix. Les champs vides sont ignorés. Durées en mois calendaires.</p>{durations.map(m=><label key={m}>Tarif {m} mois<input type="number" min={1} max={999999999} step={1} inputMode="numeric" value={amounts[m]??''} onChange={e=>setAmounts(a=>({...a,[m]:e.target.value}))}/></label>)}</fieldset>
 <button type="submit" disabled={busy||!valid}>Enregistrer l’offre</button></form>{message&&<p role="status">{message}</p>}
 <h3>Offres ajoutées dans Manager ({rows.length})</h3><div className="manager-list">{rows.map(p=><article key={p.id}><strong>{p.name}</strong><span>{p.availability==='available'?'Publiée sur JC Store':'Catalogue interne · non publiée'}</span>{prices.filter(q=>q.product_id===p.id).map(q=><span key={q.duration}>{q.duration} — {formatFCFA(q.unit_price)}</span>)}<button type="button" onClick={()=>setEditing(editing===p.id?null:p.id)}>{editing===p.id?'Fermer la fiche':'Description, logo et publication'}</button>{editing===p.id&&<ManagerOfferPublication key={p.id} client={client} product={p} onChanged={onCreated}/>}</article>)}</div></section>
}
