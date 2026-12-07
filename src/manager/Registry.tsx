import React, {useEffect, useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';

export type StaffRole = 'owner' | 'operator';
const pageSize = 20;
const xof = new Intl.NumberFormat('fr-BF',{style:'currency',currency:'XOF',maximumFractionDigits:0});
const dates = new Intl.DateTimeFormat('fr-BF',{dateStyle:'medium',timeZone:'Africa/Ouagadougou'});
const labels:Record<string,string> = {
  pending:'En attente', confirmed:'Confirmée', fulfilled:'Livrée', cancelled:'Annulée',
  unknown:'À confirmer', available:'Disponible', unavailable:'Indisponible',
  cash:'Espèces', card:'Carte', wave:'Wave', orange:'Orange Money', moov:'Moov Money', mtn:'MTN MoMo',
  'customer.created':'Création de client','order.created':'Création de commande','order.confirmed':'Confirmation de commande',
  'order.cancelled':'Annulation de commande','order.fulfilled':'Livraison','payment.manually_verified':'Règlement vérifié',
  'subscription.activated':'Activation d’abonnement',
};
type RecordData = Record<string,unknown>;
type Column = [label:string,field:string,format?:'money'|'date'];
type Register = {title:string; table:string; select:string; order:string[]; asc?:boolean; columns:Column[]};
const registers:Register[] = [
  {title:'Commandes', table:'jc_orders', select:'id,created_at,status,total,jc_customers(name)', order:['created_at','id'],
    columns:[['Client','jc_customers.name'],['Date','created_at','date'],['Statut','status'],['Total','total','money']]},
  {title:'Clients',table:'jc_customers',select:'id,name,phone,created_at',order:['created_at','id'],
    columns:[['Nom','name'],['Téléphone','phone'],['Création','created_at','date']]},
  {title:'Catalogue',table:'jc_products',select:'id,name,base_duration,base_price,availability,active',order:['name','id'],asc:true,
    columns:[['Offre','name'],['Unité','base_duration'],['Tarif de base','base_price','money'],['Disponibilité','availability'],['Active','active']]},
  {title:'Formules',table:'jc_prices',select:'product_id,duration,unit_price,active,jc_products(name)',order:['product_id','duration'],asc:true,
    columns:[['Offre','jc_products.name'],['Durée','duration'],['Prix unitaire','unit_price','money'],['Active','active']]},
  {title:'Règlements',table:'jc_payments',select:'id,verified_at,method,amount,reference,jc_orders(jc_customers(name))',order:['verified_at','id'],
    columns:[['Client','jc_orders.jc_customers.name'],['Date','verified_at','date'],['Montant','amount','money'],['Moyen','method'],['Référence','reference']]},
  {title:'Abonnements',table:'jc_subscriptions',select:'id,unit_number,starts_on,expires_on,jc_order_items(product_name,jc_orders(jc_customers(name)))',order:['expires_on','id'],asc:true,
    columns:[['Client','jc_order_items.jc_orders.jc_customers.name'],['Offre','jc_order_items.product_name'],['Unité','unit_number'],['Début','starts_on','date'],['Échéance','expires_on','date']]},
  {title:'Journal',table:'jc_audit',select:'id,created_at,action,entity_id,actor',order:['created_at','id'],
    columns:[['Date','created_at','date'],['Opération','action'],['Référence','entity_id'],['Auteur','actor']]},
];

function display(row:RecordData,[,field,format]:Column) {
  const value = field.split('.').reduce<unknown>((v,k)=>v && typeof v==='object' ? (v as RecordData)[k] : undefined,row);
  if (value == null) return '—';
  if (format === 'money') return xof.format(Number(value));
  if (format === 'date') return dates.format(new Date(String(value)));
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  return ['action','status','method','availability'].includes(field) ? labels[String(value)] ?? String(value) : String(value);
}

export function Registry({client,role,onAccessChange}:{client:SupabaseClient;role:StaffRole;onAccessChange:()=>void}) {
  const [index,setIndex] = useState(0);
  const [page,setPage] = useState(0);
  const [refresh,setRefresh] = useState(0);
  const [result,setResult] = useState<{key:string;rows:RecordData[];more:boolean;failed?:boolean}|null>(null);
  const list = registers[index];
  const key = [role,index,page,refresh].join('/');
  const available = registers.filter(r=>role === 'owner' || r.table !== 'jc_audit');
  useEffect(() => {
    const check = () => {if (!document.hidden) setRefresh(v=>v+1);};
    document.addEventListener('visibilitychange',check);
    const timer = window.setInterval(check,60000);
    return () => {document.removeEventListener('visibilitychange',check);clearInterval(timer);};
  },[]);
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    async function load() {
      try {
        const check = await client.rpc('jc_my_role').abortSignal(controller.signal);
        if (!alive) return;
        if (check.error) throw check.error;
        if (check.data !== role) {onAccessChange();return;}
        let query = client.from(list.table).select(list.select);
        for (const field of list.order) query = query.order(field,{ascending:!!list.asc});
        const {error,data} = await query.range(page*pageSize,(page+1)*pageSize).abortSignal(controller.signal);
        if (error) throw error;
        if (alive) setResult({key,rows:data.slice(0,pageSize) as unknown as RecordData[],more:data.length>pageSize});
      } catch {
        if (alive) setResult({key,rows:[],more:false,failed:true});
      }
    }
    void load();
    return () => {alive=false;controller.abort();};
  }, [client,key,list,page,role,onAccessChange]);
  const data = result?.key === key ? result : null;
  return <div className="desk">
    <nav aria-label="Rubriques de gestion">
      <p>{role === 'owner' ? 'Propriétaire' : 'Opérateur'}</p>
      {available.map(r=><button key={r.table} aria-current={r===list?'page':undefined} onClick={()=>{setIndex(registers.indexOf(r));setPage(0);}}>{r.title}</button>)}
    </nav>
    <section className="panel records"><header><h1>{list.title}</h1><button className="quiet" onClick={()=>setRefresh(v=>v+1)}>Actualiser</button></header>
      {list.table === 'jc_customers' && <NewCustomer client={client} onSaved={()=>{setPage(0);setRefresh(v=>v+1);}}/>}
      {!data ? <p role="status">Chargement…</p> : data.failed ? <p role="alert">Lecture impossible. Vérifiez votre connexion puis actualisez.</p>
        : !data.rows.length ? <p role="status">Aucun enregistrement sur cette page.</p>
        : <div className="tablewrap" tabIndex={0} aria-label={list.title}><table>
          <thead><tr>{list.columns.map(([name,field])=><th scope="col" key={field}>{name}</th>)}</tr></thead>
          <tbody>{data.rows.map(row=><tr key={String(row.id ?? JSON.stringify([row.product_id,row.duration]))}>
            {list.columns.map(c=><td key={c[1]}>{display(row,c)}</td>)}
          </tr>)}</tbody>
        </table></div>}
      {(page>0 || data?.more) && <div className="pages"><button className="quiet" disabled={page===0} onClick={()=>setPage(v=>v-1)}>Précédente</button>
        <span>Page {page+1}</span><button className="quiet" disabled={!data?.more} onClick={()=>setPage(v=>v+1)}>Suivante</button></div>}
    </section>
  </div>;
}

function NewCustomer({client,onSaved}:{client:SupabaseClient;onSaved:()=>void}) {
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [open,setOpen] = useState(false);
  async function submit(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    setBusy(true);setMessage('');
    try {
      const {error} = await client.rpc('jc_create_customer',{p_name:String(values.get('name')).trim(),p_phone:String(values.get('phone')).trim()});
      if (error) throw error;
      setOpen(false);setMessage('Client enregistré.');onSaved();
    } catch {setMessage('Enregistrement non confirmé. Actualisez la liste avant de réessayer.');}
    finally {setBusy(false);}
  }
  return <div className="newcustomer"><button className="quiet" aria-expanded={open} disabled={busy} onClick={()=>{setMessage('');setOpen(!open);}}>{open?'Fermer le formulaire':'Ajouter un client'}</button>
    {open && <form onSubmit={submit}><label>Nom du client<input name="name" required maxLength={100} pattern=".*\S.*"/></label>
      <label>Téléphone international<input name="phone" autoComplete="off" type="tel" required pattern={'\\+[1-9][0-9]{7,14}'} placeholder="+226…"/></label>
      <button disabled={busy}>Enregistrer le client</button></form>}
    {message && <p role="status">{message}</p>}
  </div>;
}
