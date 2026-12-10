import React,{useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {formatFCFA} from '../../../data/services';
import {validPeriod} from '../domain/finance';
import {parseProfitReport,buildProfitCsv,type ProfitReport} from '../domain/profitability';
const money=(v:number|null)=>v===null?'Non confirmée':formatFCFA(v);
export function ManagerProfitability({client,onDenied}:{client:SupabaseClient;onDenied:()=>void}){
 const today=new Date().toISOString().slice(0,10);
 const [from,setFrom]=useState(today.slice(0,7)+'-01'),[to,setTo]=useState(today),[report,setReport]=useState<ProfitReport|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const alive=useRef(true),lock=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 const read=async(download=false)=>{
  if(lock.current||!validPeriod(from,to,today))return;lock.current=true;setBusy(true);setMessage('');setReport(null);
  try{
   const before=await client.rpc('jc_my_role');if(before.error||before.data!=='owner'){if(alive.current)onDenied();return}
   const q=await client.rpc('jc_profitability_report',{p_from:from,p_to:to});if(q.error)throw Error();
   const next=parseProfitReport(q.data,from,to);const after=await client.rpc('jc_my_role');if(after.error||after.data!=='owner'){if(alive.current)onDenied();return}
   if(!alive.current)return;setReport(next);
   if(download){const file=buildProfitCsv(next),url=URL.createObjectURL(new Blob([file.content],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=file.filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('CSV privé préparé sur cet appareil.')}
  }catch{if(alive.current)setMessage('Rapport indisponible. Vérifiez la migration, réduisez la période ou actualisez.')}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 };
 return <section className="manager-panel" aria-label="Rapport de rentabilité"><h2>Rentabilité par produit</h2><p className="manager-footnote">Commandes créées pendant la période UTC et livrées au moment du rapport. Les coûts sont évalués à la date de lecture, pas à la clôture historique. Maximum 3 000 lignes de vente, 366 jours. Les marges excluent les charges indirectes et les impôts.</p>
 <div className="manager-filterbar"><label>Du (rentabilité)<input type="date" value={from} max={to} disabled={busy} onChange={e=>{setFrom(e.target.value);setReport(null);setMessage('')}}/></label><label>Au (rentabilité)<input type="date" value={to} min={from} max={today} disabled={busy} onChange={e=>{setTo(e.target.value);setReport(null);setMessage('')}}/></label><button type="button" disabled={busy||!validPeriod(from,to,today)} onClick={()=>void read()}>Calculer la rentabilité</button><button type="button" disabled={busy||!report} onClick={()=>void read(true)}>Exporter la rentabilité CSV</button></div>
 {busy&&<p role="status">Calcul du rapport…</p>}{message&&<p role="status">{message}</p>}
 {report&&<><div className="manager-grid"><article className="manager-card"><p>Ventes livrées</p><strong>{formatFCFA(report.revenue)}</strong></article><article className="manager-card"><p>Couverture des coûts</p><strong>{report.coveredLines} / {report.lines}</strong></article><article className="manager-card"><p>Marge sur ventes couvertes</p><strong>{money(report.coveredMargin)}</strong></article><article className="manager-card"><p>Marge totale confirmée</p><strong>{money(report.grossMargin)}</strong></article></div>
 {report.lines>report.coveredLines&&<p role="status">Marge totale non certifiable : {report.lines-report.coveredLines} ligne(s) sans coûts complets confirmés.</p>}
 {!report.lines?<p>Aucune ligne livrée dans cette cohorte.</p>:<div className="manager-catalogue-table"><table><thead><tr><th>Produit</th><th>Couverture</th><th>Ventes</th><th>Ventes couvertes</th><th>Coûts confirmés</th><th>Marge couverte</th><th>Marge totale</th></tr></thead><tbody>{report.products.map(p=><tr key={p.productId}><td>{p.productName}</td><td>{p.coveredLines}/{p.lines}</td><td>{formatFCFA(p.revenue)}</td><td>{formatFCFA(p.coveredRevenue)}</td><td>{formatFCFA(p.coveredCost)}</td><td>{money(p.coveredMargin)}</td><td>{money(p.grossMargin)}</td></tr>)}</tbody></table></div>}
 <p className="manager-footnote">La marge sur ventes couvertes ne porte que sur les lignes attestées. Le CSV effectue un nouveau calcul au moment de l’export. Aucun bénéfice comptable ni solde bancaire n’est déduit.</p></>}
 </section>;
}
