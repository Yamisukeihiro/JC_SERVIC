import {expenseCategories,parseFinance,type FinanceSnapshot} from './finance.ts';
import {expenseBreakdown,MAX_FINANCE_EXPORT_ROWS} from './financeFullJournal.ts';
export type FinanceExportKind='summary'|'journal'|'categories';
// Quote every field. User text is neutralized before CSV encoding to prevent
// formula interpretation in spreadsheet applications, including leading whitespace.
const cell=(v:string|number)=>{
 if(typeof v==='number'){if(!Number.isSafeInteger(v))throw Error('Montant invalide');return '"'+v+'"'}
 const clean=v.replace(/[\x00-\x1f\x7f]/g,' ');
 const safe=/^[\s\uFEFF]*[=+\-@]/u.test(clean)?"'"+clean:clean;
 return '"'+safe.replace(/"/g,'""')+'"';
};
const csv=(rows:(string|number)[][])=>'\uFEFF'+rows.map(row=>row.map(cell).join(';')).join('\r\n')+'\r\n';
export function buildFinanceExport(kind:Exclude<FinanceExportKind,'categories'>,snapshot:FinanceSnapshot,offset:number){
 if(!Number.isSafeInteger(offset)||offset<0||offset%30!==0||!['summary','journal'].includes(kind))throw Error('Export invalide');
 const s=parseFinance(snapshot,snapshot.from,snapshot.to,offset);
 const prefix='jc-finance-'+s.from+'_'+s.to;
 if(kind==='summary')return {filename:prefix+'-synthese.csv',content:csv([
  ['Période du','Période au','Devise','Encaissements vérifiés','Dépenses réglées','Mouvement net','Écritures du journal (neutralisées incluses)'],
  [s.from,s.to,'XOF',s.received,s.spent,s.net,s.count]
 ])};
 const page=offset/30+1,complete=offset===0&&s.rows.length===s.count;
 const header=['Période du','Période au','Page','Écritures totales','Couverture','Date du règlement','Catégorie','Montant FCFA','Libellé','Référence','État','Neutralisée le','Motif de neutralisation'];
 const coverage=complete?'Journal complet':'Page uniquement';
 const rows=s.rows.map(r=>[s.from,s.to,page,s.count,coverage,r.paid_on,expenseCategories[r.category],r.amount,r.description,r.reference,r.voided_at?'Neutralisée':'Réglée',r.voided_at??'',r.void_reason??'']);
 return {filename:prefix+(complete?'-journal-complet':'-journal-page-'+page)+'.csv',content:csv([header,...rows])};
}

export function buildCompleteFinanceExport(kind:'journal'|'categories',snapshot:FinanceSnapshot){
 const s=parseFinance(snapshot,snapshot.from,snapshot.to,0,MAX_FINANCE_EXPORT_ROWS);
 const categories=expenseBreakdown(s);
 const prefix='jc-finance-'+s.from+'_'+s.to;
 if(kind==='categories')return {filename:prefix+'-categories.csv',content:csv([
  ['Du','Au','Devise','Catégorie','Dépenses réglées','Nombre d’écritures actives'],
  ...categories.map(c=>[s.from,s.to,'XOF',c.label,c.amount,c.count])
 ])};
 if(kind!=='journal')throw Error('Export invalide');
 const header=['Période du','Période au','Devise','Écritures totales','Date du règlement','Catégorie','Montant FCFA','Libellé','Référence','État','Neutralisée le','Motif de neutralisation'];
 return {filename:prefix+'-journal-complet.csv',content:csv([header,...s.rows.map(r=>[s.from,s.to,'XOF',s.count,r.paid_on,expenseCategories[r.category],r.amount,r.description,r.reference,r.voided_at?'Neutralisée':'Réglée',r.voided_at??'',r.void_reason??''])])};
}
