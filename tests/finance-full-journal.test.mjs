import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectFinanceJournal,expenseBreakdown,MAX_FINANCE_EXPORT_ROWS} from '../src/manager/financeFullJournal.ts';
import {buildCompleteFinanceExport} from '../src/manager/financeExport.ts';
const from='2026-12-01',to='2026-12-08';
const rows=Array.from({length:73},(_,i)=>({id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),amount:100,category:i%2?'communication':'supplier',paid_on:to,description:'Dépense '+i,reference:'R-'+i,voided_at:i===0?'2026-12-08T10:00:00Z':null,void_reason:i===0?'Correction':null}));
const snapshot={from,to,received:10000,spent:7200,net:2800,count:rows.length,rows};
const read=async offset=>({...snapshot,rows:rows.slice(offset,offset+30)});
test('73 écritures en deux lectures, montant fournisseur exact et export complet',async()=>{
 let calls=0;const full=await collectFinanceJournal(async o=>{calls++;return read(o)},from,to);
 assert.equal(calls,6);assert.equal(full.rows.length,73);
 const cat=expenseBreakdown(full);assert.equal(cat.find(x=>x.category==='supplier').amount,3600);
 assert.equal(cat.reduce((s,x)=>s+x.amount,0),7200);
 const file=buildCompleteFinanceExport('journal',full);assert.match(file.filename,/-journal-complet/);assert.equal(file.content.split('\r\n').length,75);assert.match(file.content,/R-72/);assert.match(file.content,/Neutralisée/);
 assert.match(buildCompleteFinanceExport('categories',full).content,/"Fournisseurs";"3600";"36"/);
});
test('refuse changement à total constant, doublons, incohérence, interruption et limite',async()=>{
 let calls=0;
 await assert.rejects(()=>collectFinanceJournal(async o=>{calls++;const s=await read(o);if(calls===4)s.rows[0]={...s.rows[0],reference:'modifiée'};return s},from,to));
 await assert.rejects(()=>collectFinanceJournal(async o=>({...await read(o),rows:rows.slice(0,Math.min(30,73-o))}),from,to));
 await assert.rejects(()=>collectFinanceJournal(async o=>({...await read(o),spent:7100,net:2900}),from,to));
 await assert.rejects(()=>collectFinanceJournal(read,from,to,()=>false));
 await assert.rejects(()=>collectFinanceJournal(async()=>({...await read(0),count:MAX_FINANCE_EXPORT_ROWS+1}),from,to));
});
test('période vide et export des catégories sans calcul de marge',async()=>{
 const s=await collectFinanceJournal(async()=>({from,to,received:0,spent:0,net:0,count:0,rows:[]}),from,to);
 assert.equal(s.count,0);assert.ok(expenseBreakdown(s).every(x=>x.amount===0));assert.ok(buildCompleteFinanceExport('journal',s).content.includes('Écritures totales'));
});
