import {useEffect,useRef,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {LOCAL_KEY,localMigrationPreview} from '../domain/localManager';

type Source='manual_register'|'store_subscription';
type PreviewRow={id:string;source_hash:string;service:string;starts_on:string|null;expires_on:string|null;customer_id:string|null;last_name:string|null;first_name:string|null;phone:string|null;archived:boolean;status:string;imported_subscription_id:string|null};
type Preview={count:number;rows:PreviewRow[]};
type Customer={id:string;name:string;phone:string};
type LocalRow=ReturnType<typeof localMigrationPreview>[number];
const canImportLocal=(r:LocalRow)=>!!r.startsOn&&!!r.endsOn&&!r.problems.some(p=>p!=='phone_review');
const labels:Record<string,string>={ready:'Prêt à reprendre',match_customer:'Client à rapprocher',imported:'Déjà repris',source_changed:'Source modifiée — à vérifier',missing_dates:'Dates manquantes'};
const warnings:Record<string,string>={invalid_id:'Identifiant non valide',missing_dates:'Dates manquantes',overlap:'Chevauchement de périodes',service_changed:'Service modifié',phone_review:'Téléphone à vérifier'};
export function ManagerMigrationV2({client}:{client:SupabaseClient}){
 const [sources,setSources]=useState<Source[]|null>(null);
 const [source,setSource]=useState<Source>('manual_register'),[offset,setOffset]=useState(0),[revision,refresh]=useState(0);
 const [preview,setPreview]=useState<Preview|null>(null),[loadError,setLoadError]=useState(false);
 const [selection,setSelection]=useState<PreviewRow|null>(null),[query,setQuery]=useState(''),[contacts,setContacts]=useState<Customer[]>([]),[customer,setCustomer]=useState(''),[searchBusy,setSearchBusy]=useState(false),[searchError,setSearchError]=useState(false);
 const [confirm,setConfirm]=useState(false),[activation,setActivation]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [local,setLocal]=useState<ReturnType<typeof localMigrationPreview>|null>(null),[localPage,setLocalPage]=useState(0),[localError,setLocalError]=useState('');
 const [localSelection,setLocalSelection]=useState<LocalRow|null>(null),[imported,setImported]=useState<Record<string,string>>({});
 const lock=useRef(false),fileVersion=useRef(0);
 const close=()=>{setLocalSelection(null);setSelection(null);setConfirm(false);setActivation(false);setCustomer('');setQuery('');setContacts([])};
 // Only look for older server records when the owner opens the import tool.
 useEffect(()=>{
  let live=true;
  const keys:Source[]=['manual_register','store_subscription'];
  void (async()=>{
   try {
    const available=await Promise.all(keys.map(async key=>{
     const result=await client.rpc('jc_preview_import_v2',{p_source:key,p_offset:100000});
     if(result.error || !Number.isSafeInteger(result.data?.count))throw Error();
     return result.data.count>0;
    }));
    if(!live)return;
    const visible=keys.filter((_,i)=>available[i]);
    if(visible.length)setSource(visible[0]);
    setSources(visible);
   } catch {if(live)setLoadError(true)}
  })();
  return()=>{live=false};
 },[client]);
 useEffect(()=>{if(!sources?.includes(source))return;let live=true;setPreview(null);setLoadError(false);void(async()=>{try{const r=await client.rpc('jc_preview_import_v2',{p_source:source,p_offset:offset});if(r.error||!Array.isArray(r.data?.rows)||!Number.isSafeInteger(r.data?.count))throw Error();if(live)setPreview(r.data)}catch{if(live)setLoadError(true)}})();return()=>{live=false}},[client,source,offset,revision,sources]);
 useEffect(()=>{let live=true;setContacts([]);setSearchError(false);setSearchBusy(false);if((!localSelection&&(!selection||source!=='manual_register'))||!query.trim())return;setSearchBusy(true);const timer=window.setTimeout(()=>{void(async()=>{try{const r=await client.rpc('jc_find_customers_v2',{p_query:query.trim()});if(r.error||!Array.isArray(r.data))throw Error();if(live)setContacts(r.data)}catch{if(live)setSearchError(true)}finally{if(live)setSearchBusy(false)}})()},250);return()=>{live=false;clearTimeout(timer)}},[client,selection,localSelection,source,query]);
 const choose=(r:PreviewRow)=>{close();setNotice('');setSelection(r);setQuery([r.last_name,r.first_name].filter(Boolean).join(' ').slice(0,100))};
 const submit=async()=>{if(lock.current||!selection||!confirm||(source==='manual_register'&&!customer)||!['ready','match_customer'].includes(selection.status))return;lock.current=true;setBusy(true);setNotice('');try{
 const r=await client.rpc('jc_import_subscription_v2',{p_source:source,p_legacy:selection.id,p_hash:selection.source_hash,p_customer:source==='manual_register'?customer:null,p_confirm_activation:source==='manual_register'&&activation});
 if(r.error||typeof r.data!=='string')throw Error();close();setNotice('Fiche reprise. Le registre source reste conservé.');refresh(v=>v+1)
 }catch{setNotice('Import non confirmé. Actualisez le rapprochement avant de réessayer.');close();refresh(v=>v+1)}finally{lock.current=false;setBusy(false)}};
 const chooseLocal=(r:LocalRow)=>{close();setNotice('');setLocalSelection(r);setQuery(r.clientName.slice(0,100))};
 const submitLocal=async()=>{if(lock.current||!localSelection||!confirm||!customer||!canImportLocal(localSelection))return;const row=localSelection;lock.current=true;setBusy(true);setNotice('');try{const r=await client.rpc('jc_import_local_period_v2',{p_legacy:row.legacyId,p_legacy_customer:row.legacyClientId,p_previous:row.previousLegacyId,p_customer:customer,p_label:row.service,p_start:row.startsOn,p_end:row.endsOn,p_confirm_activation:activation});if(r.error||typeof r.data!=='string')throw Error(r.error?.message??'Invalid response');setImported(v=>({...v,[row.legacyId]:r.data}));close();setNotice('Période locale reprise. La sauvegarde d’origine reste inchangée.')}catch(e){const message=e instanceof Error?e.message:'';setNotice(message.includes('Import previous period first')?'Reprenez d’abord la période précédente.':message.includes('Local customer already mapped')?'Ce client local a déjà été associé à un autre contact. Vérifiez le rapprochement.':'Reprise non confirmée. Vérifiez les dates, l’identité et les doublons avant de réessayer.')}finally{lock.current=false;setBusy(false)}};
 const inspect=(raw:string)=>{close();setImported({});setLocal(localMigrationPreview(JSON.parse(raw)));setLocalPage(0);setLocalError('')};
 const loadFile=async(file:File|undefined)=>{const version=++fileVersion.current;close();setImported({});setLocal(null);setLocalError('');if(!file)return;try{if(file.size>5*1024*1024)throw Error();const raw=await file.text();if(version===fileVersion.current)inspect(raw)}catch{if(version===fileVersion.current)setLocalError('Sauvegarde invalide ou supérieure à 5 Mo.')}};
 const fromDevice=()=>{++fileVersion.current;close();setImported({});setLocal(null);try{const raw=localStorage.getItem(LOCAL_KEY);if(!raw){setLocalError('Aucune sauvegarde locale sur cet appareil.');return}inspect(raw)}catch{setLocalError('Impossible de lire cette sauvegarde locale.')}};
 return <section className="manager-panel jc-v2-panel jc-v2-migration" aria-label="Rapprochement des anciens abonnements">
 <h2>Reprise des anciens abonnements</h2><p>Prévisualisez les sources, vérifiez les identités et confirmez une seule fiche à la fois. Les sources sont conservées.</p>
 {sources && sources.length>0 && <>
 <label>Source synchronisée<select aria-label="Source synchronisée" value={source} disabled={busy} onChange={e=>{close();setNotice('');setOffset(0);setSource(e.target.value as Source)}}>{sources.includes('manual_register')&&<option value="manual_register">Ancien registre Manager</option>}{sources.includes('store_subscription')&&<option value="store_subscription">Abonnements Store</option>}</select></label>
 <button type="button" disabled={busy} onClick={()=>{close();refresh(v=>v+1)}}>Actualiser le rapprochement</button></>}
 {notice&&<p role="status">{notice}</p>}{loadError&&<p role="alert">Source indisponible. Aucune importation automatique.</p>}{!!sources?.length&&!preview&&!loadError&&<p role="status">Lecture de la source…</p>}
 {preview&&<><p>{preview.count} fiche(s) dans la source</p><div className="manager-list jc-subscription-grid">{preview.rows.map(r=><article className="jc-subscription-card" key={r.id}><strong>{r.service}</strong><span>{[r.last_name,r.first_name].filter(Boolean).join(' ')||'Client lié à la commande'}</span><span>{r.phone||'Téléphone non renseigné'}</span><span>{r.starts_on||'Début inconnu'} — {r.expires_on||'Fin inconnue'}</span><span>{r.archived?'Archivée · ':''}{labels[r.status]??r.status}</span><button type="button" disabled={busy||!['ready','match_customer'].includes(r.status)} onClick={()=>choose(r)}>Vérifier cette fiche</button></article>)}</div>
 {!preview.rows.length&&<p>Aucune fiche dans cette source.</p>}<div className="manager-line"><button type="button" disabled={busy||offset===0} onClick={()=>{close();setOffset(v=>v-30)}}>Précédente</button><span>Page {offset/30+1}</span><button type="button" disabled={busy||offset+30>=preview.count} onClick={()=>{close();setOffset(v=>v+30)}}>Suivante</button></div></>}
 {selection&&<section aria-label="Confirmation de reprise" className="manager-form"><h3>Confirmer : {selection.service}</h3><p>{selection.starts_on} — {selection.expires_on}</p>
 {source==='manual_register'?<><label>Rechercher le client existant<input value={query} maxLength={100} disabled={busy} onChange={e=>{setQuery(e.target.value);setCustomer('');setConfirm(false)}}/></label>{searchBusy&&<p role="status">Recherche…</p>}{searchError&&<p role="alert">Recherche indisponible.</p>}<label>Client à associer<select aria-label="Client à associer" value={customer} disabled={busy||searchBusy||searchError} onChange={e=>{setCustomer(e.target.value);setConfirm(false)}}><option value="">Choisir explicitement</option>{contacts.map(c=><option key={c.id} value={c.id}>{c.name} — {c.phone||'Sans téléphone'} ({c.id.slice(0,8)})</option>)}</select></label>{!searchBusy&&!searchError&&query.trim()&&!contacts.length&&<p>Aucun contact trouvé. Créez le client dans le registre V2 puis actualisez.</p>}<label><input type="checkbox" checked={activation} disabled={busy||selection.archived} onChange={e=>{setActivation(e.target.checked);setConfirm(false)}}/> Je confirme que la période a réellement été activée.</label></>:<p>Le client et la ligne de commande sont repris depuis le Store.</p>}
 <label><input type="checkbox" checked={confirm} disabled={busy||(source==='manual_register'&&!customer)} onChange={e=>setConfirm(e.target.checked)}/> J’ai vérifié la fiche, le client et les dates.</label>
 <div className="manager-line"><button type="button" disabled={busy||!confirm||(source==='manual_register'&&!customer)} onClick={()=>void submit()}>Confirmer la reprise</button><button type="button" disabled={busy} onClick={close}>Annuler</button></div></section>}
 <h3>Sauvegardes de l’ancien Manager local</h3><p>Analyse sur cet appareil, sans envoi au serveur. Les dates absentes restent inconnues. Seule une période confirmée et le contact choisi sont transmis pour l’import.</p>
 <label>Choisir une sauvegarde locale JSON<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>void loadFile(e.target.files?.[0])}/></label><button type="button" disabled={busy} onClick={fromDevice}>Analyser les données de cet appareil</button><button type="button" disabled={busy} onClick={()=>{++fileVersion.current;close();setLocal(null);setImported({});setLocalError('')}}>Effacer l’aperçu</button>
 {localError&&<p role="alert">{localError}</p>}{local&&<><p>{local.length} période(s) · {local.filter(r=>r.problems.length>0).length} à vérifier</p><div className="manager-list">{local.slice(localPage*30,localPage*30+30).map(r=><article key={r.legacyId}><strong>{r.clientName} — {r.service}</strong><span>{r.startsOn??'Début inconnu'} — {r.endsOn??'Fin inconnue'}</span><span>{r.previousLegacyId?'Renouvellement de '+r.previousLegacyId.slice(0,8):'Première période connue'} · {r.legacyId.slice(0,8)}</span><span>{r.problems.length?r.problems.map(p=>warnings[p]??p).join(' · '):'Dates présentes — à rapprocher'}</span>{imported[r.legacyId]?<span>Reprise confirmée</span>:<button type="button" disabled={busy||!canImportLocal(r)} onClick={()=>chooseLocal(r)}>Vérifier cette période locale</button>}</article>)}</div><div className="manager-line"><button type="button" disabled={localPage===0} onClick={()=>setLocalPage(v=>v-1)}>Précédente (local)</button><span>Page {localPage+1}</span><button type="button" disabled={(localPage+1)*30>=local.length} onClick={()=>setLocalPage(v=>v+1)}>Suivante (local)</button></div></>}
 {localSelection&&<section className="manager-form" aria-label="Confirmation de reprise locale"><h3>Reprendre : {localSelection.service}</h3><p>{localSelection.clientName} · {localSelection.startsOn} — {localSelection.endsOn}</p>{localSelection.previousLegacyId&&<p>La période précédente doit être reprise avant celle-ci.</p>}
 <label>Rechercher le contact local à associer<input value={query} maxLength={100} disabled={busy} onChange={e=>{setQuery(e.target.value);setCustomer('');setConfirm(false)}}/></label>
 {searchBusy&&<p role="status">Recherche…</p>}{searchError&&<p role="alert">Recherche indisponible.</p>}<label>Contact de reprise locale<select aria-label="Contact de reprise locale" value={customer} disabled={busy||searchBusy||searchError} onChange={e=>{setCustomer(e.target.value);setConfirm(false)}}><option value="">Choisir explicitement</option>{contacts.map(c=><option key={c.id} value={c.id}>{c.name} — {c.phone||'Sans téléphone'} ({c.id.slice(0,8)})</option>)}</select></label>
 {!searchBusy&&!searchError&&query.trim()&&!contacts.length&&<p>Aucun contact trouvé. Créez-le dans le registre V2 puis réessayez.</p>}
 <label><input type="checkbox" checked={activation} disabled={busy} onChange={e=>{setActivation(e.target.checked);setConfirm(false)}}/> Je confirme que cette période a réellement été activée.</label>
 <label><input type="checkbox" checked={confirm} disabled={busy||!customer} onChange={e=>setConfirm(e.target.checked)}/> J’ai vérifié le contact et les dates.</label>
 <div className="manager-line"><button type="button" disabled={busy||!confirm||!customer} onClick={()=>void submitLocal()}>Confirmer la période locale</button><button type="button" disabled={busy} onClick={close}>Annuler</button></div></section>}

 </section>
}
