import React,{useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {SERVICES_DATA,formatFCFA} from '../../../data/services';
import {durationOptions} from '../../../domain/catalogue';
import type {CatalogueProduct} from '../domain/catalogueReconciliation';
import {groupedDraftRows,groupedTarget} from '../domain/groupedPriceDraft';
import {parseProposedPrice} from '../domain/priceDraft';
export function ManagerGroupedPriceDrafts({client,products}:{client:SupabaseClient;products:CatalogueProduct[]}){
 const [product,setProduct]=useState(''),[rows,setRows]=useState<ReturnType<typeof groupedDraftRows>>([]),[base,setBase]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const epoch=useRef(0),locked=useRef(false),pending=useRef<{signature:string;id:string}|null>(null);
 useEffect(()=>()=>{epoch.current++},[]);
 const load=async(id:string)=>{if(locked.current)return;locked.current=true;setBusy(true);setRows([]);setMessage('');setReason('');pending.current=null;const token=++epoch.current;try{const service=SERVICES_DATA.find(s=>s.id===id);if(!service)throw Error();const entries=await Promise.all(durationOptions(service).map(async o=>{const r=await client.rpc('jc_price_draft_history',{p_product:id,p_duration:o.label});if(r.error)throw Error();return [o.label,r.data] as const}));const next=groupedDraftRows(id,Object.fromEntries(entries));if(token===epoch.current){setRows(next);setBase(String(next[0].previous??next[0].live_price))}}catch{if(token===epoch.current)setMessage('Impossible de charger toutes les formules. Actualisez et réessayez.')}finally{if(token===epoch.current){locked.current=false;setBusy(false)}}};
 const value=parseProposedPrice(base);
 const targets=rows.map(r=>value===null?null:groupedTarget(value,r.ratio));
 const save=async(e:React.FormEvent)=>{e.preventDefault();if(locked.current||value===null||!rows.length||targets.some(x=>x===null)||reason.trim().length<3||reason.trim().length>240)return;
 const expected=rows.map(({duration,revision,live_price})=>({duration,revision,live_price}));
 const signature=JSON.stringify([product,value,expected,reason.trim()]);const request=pending.current?.signature===signature?pending.current.id:crypto.randomUUID();pending.current={signature,id:request};
 locked.current=true;setBusy(true);setMessage('');const token=++epoch.current;
 try{const r=await client.rpc('jc_save_price_group',{p_request:request,p_product:product,p_base:value,p_expected:expected,p_reason:reason.trim()});if(r.error)throw Error(r.error.code==='40001'?'conflict':'unconfirmed');if(token!==epoch.current)return;const n=r.data?.changed;if(!Number.isInteger(n)||n<0||n>rows.length)throw Error('unconfirmed');pending.current=null;setRows([]);setReason('');setMessage(n+' brouillon(s) mis à jour. Aucun tarif actif modifié. Rechargez pour consulter les nouvelles révisions.')}
 catch(err){if(token===epoch.current){if(err instanceof Error&&err.message==='conflict'){setRows([]);pending.current=null;setMessage('Les révisions ont changé. Rechargez toutes les formules avant de réessayer.')}else setMessage('Résultat non confirmé. Vous pouvez réessayer la même opération ou recharger les historiques.')}}
 finally{if(token===epoch.current){locked.current=false;setBusy(false)}}};
 return <section className="manager-price-drafts" aria-labelledby="group-title"><h3 id="group-title">Préparer tous les tarifs d’une offre</h3><p className="manager-footnote">Un seul prix de base, calcul des remises et enregistrement des brouillons en une transaction. Revenir au prix actif abandonne le brouillon correspondant. La boutique et les commandes restent inchangées.</p>
 <div className="manager-form"><label>Offre<select disabled={busy} value={product} onChange={e=>{setProduct(e.target.value);setRows([]);setBase('');setReason('');setMessage('');pending.current=null}}><option value="">Choisir une offre</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button type="button" disabled={busy||!product} onClick={()=>void load(product)}>Charger toutes les formules</button></div>
 {rows.length>0&&<form className="manager-form" onSubmit={save}><label>Nouveau prix de base (FCFA)<input inputMode="numeric" value={base} maxLength={10} required disabled={busy} onChange={e=>setBase(e.target.value)}/></label><div className="manager-catalogue-table"><table><thead><tr><th>Formule</th><th>Actif</th><th>Brouillon actuel</th><th>Proposé</th></tr></thead><tbody>{rows.map((r,i)=><tr key={r.duration}><td>{r.duration}</td><td>{formatFCFA(r.live_price)}</td><td>{r.previous===null?'—':formatFCFA(r.previous)}</td><td>{targets[i]===null?'Invalide':formatFCFA(targets[i]!)}</td></tr>)}</tbody></table></div><label>Motif<input value={reason} required minLength={3} maxLength={240} disabled={busy} onChange={e=>setReason(e.target.value)}/></label><button type="submit" disabled={busy||targets.some(x=>x===null)||reason.trim().length<3}>Enregistrer tous les brouillons</button></form>}
 {message&&<p role="status" className="manager-message">{message}</p>}</section>
}
