import React,{useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {candidateReport,parseCandidate,parseCandidateHistory,type Candidate,type CandidateHistoryRow} from '../domain/catalogueCandidate';
import {formatFCFA} from '../../../data/services';
import {buildCatalogueTransfer} from '../domain/catalogueTransfer';
export function ManagerCatalogueCandidates({client}:{client:SupabaseClient}){
 const [snapshot,setSnapshot]=useState<Candidate|null>(null),[history,setHistory]=useState<CandidateHistoryRow[]>([]),[reason,setReason]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[archived,setArchived]=useState(false),[archiveId,setArchiveId]=useState<string|null>(null);
 const epoch=useRef(0),locked=useRef(false);
 useEffect(()=>()=>{epoch.current++},[]);
 const report=snapshot?candidateReport(snapshot):null;
 const load=async(id?:string)=>{
  if(locked.current)return;locked.current=true;setBusy(true);setSnapshot(null);setHistory([]);setMessage('');setReason('');
  const token=++epoch.current;
  try{
   const [a,b]=await Promise.all([id?client.rpc('jc_catalogue_candidate_read',{p_id:id}):client.rpc('jc_catalogue_candidate_preview'),client.rpc('jc_catalogue_candidate_history')]);
   if(a.error||b.error)throw Error();const s=parseCandidate(a.data),h=parseCandidateHistory(b.data);
   if(token===epoch.current){setSnapshot(s);setHistory(h);setArchived(!!id);setArchiveId(id??null)}
  }catch{if(token===epoch.current)setMessage('Versions indisponibles. Vérifiez la migration et votre accès.')}
  finally{if(token===epoch.current){locked.current=false;setBusy(false)}}
 };
 const exportVersion=()=>{
  if(!archiveId||!archived||!snapshot||busy)return;
  try{const {manifest}=buildCatalogueTransfer(archiveId,snapshot);const url=URL.createObjectURL(new Blob([JSON.stringify(manifest,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='jc-catalogue-'+archiveId+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('Transfert préparé. Aucune publication effectuée. Conservez le fichier hors des espaces publics.')}catch{setMessage('Version non concordante avec le Store. Export refusé.')}
 };
 const freeze=async(e:React.FormEvent)=>{
  e.preventDefault();if(locked.current||archived||!snapshot||!report?.canFreeze||reason.trim().length<3||reason.trim().length>240)return;
  if(!window.confirm('Figer cette version candidate privée ? Aucun tarif actif ne sera modifié.'))return;
  locked.current=true;setBusy(true);setMessage('');const token=++epoch.current;
  try{
   const r=await client.rpc('jc_create_catalogue_candidate',{p_request:crypto.randomUUID(),p_expected:snapshot,p_reason:reason.trim()});
   if(token!==epoch.current)return;
   if(r.error)throw Error(r.error.code==='40001'?'conflict':'unknown');
   setMessage('Version candidate enregistrée. Aucun prix actif modifié.');setSnapshot(null);setReason('');
  }catch(e){if(token===epoch.current){setSnapshot(null);setMessage(e instanceof Error&&e.message==='conflict'?'Le catalogue a changé. Rechargez la prévisualisation.':'Résultat non confirmé. Consultez l’historique avant de recommencer.')}}
  finally{if(token===epoch.current){locked.current=false;setBusy(false)}}
 };
 return <section className="manager-price-drafts" aria-labelledby="candidate-title"><h3 id="candidate-title">Versions candidates du catalogue</h3><p className="manager-footnote">Instantanés privés et immuables. Les versions archivées concordantes peuvent être exportées pour revue technique. Aucun mécanisme d’activation publique n’est disponible.</p><button type="button" disabled={busy} onClick={()=>void load()}>Préparer une version candidate</button>{message&&<p role="status" className="manager-message">{message}</p>}
 {snapshot&&report&&<div><p>{archived?'Version archivée':'Prévisualisation actuelle'} · {snapshot.products.length} références · {snapshot.prices.length} tarifs · {report.changes.length} changement(s)</p>
 {report.changes.length>0&&<div className="manager-catalogue-table"><table><thead><tr><th>Offre / formule</th><th>Actif</th><th>Proposé</th></tr></thead><tbody>{report.changes.map(p=><tr key={JSON.stringify([p.product_id,p.duration])}><td>{snapshot.products.find(s=>s.id===p.product_id)?.name??p.product_id} · {p.duration}</td><td>{formatFCFA(p.live_price)}</td><td>{formatFCFA(p.candidate_price)}</td></tr>)}</tbody></table></div>}
 {report.problems.length>0&&<ul className="manager-catalogue-differences">{report.problems.map((p,i)=><li key={i}>{p}</li>)}</ul>}
 <h4>Conditions de lancement restantes</h4><ul className="manager-catalogue-differences">{report.launchBlockers.map(p=><li key={p}>{p}</li>)}</ul>
 {archived&&archiveId&&<button type="button" disabled={busy||!report.canFreeze} onClick={exportVersion}>Exporter pour revue Store (JSON)</button>}
 {!archived&&<form className="manager-form" onSubmit={freeze}><label>Motif de la version<input value={reason} onChange={e=>setReason(e.target.value)} required minLength={3} maxLength={240}/></label><button type="submit" disabled={busy||!report.canFreeze||reason.trim().length<3}>Figer la version privée</button></form>}</div>}
 <h4>Dernières versions (30 maximum)</h4><div className="manager-list">{history.map(v=><article key={v.id}><strong>{v.id.slice(0,8)} · {v.changes} changement(s)</strong><span>{new Date(v.createdAt).toLocaleString('fr-FR')} · {v.reason}</span><button type="button" disabled={busy} onClick={()=>void load(v.id)}>Consulter la version</button></article>)}</div>
 </section>;
}
