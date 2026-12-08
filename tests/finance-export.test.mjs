import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildFinanceExport} from '../src/manager/financeExport.ts';
const expense={id:'00000000-0000-4000-8000-000000000001',amount:1750,category:'supplier',paid_on:'2026-12-08',description:' =SUM(1;2)',reference:'F-"001"',voided_at:null,void_reason:null};
const snap={from:'2026-12-01',to:'2026-12-08',received:1000,spent:1750,net:-750,count:1,rows:[expense]};
test('synthèse de période : montants entiers et aucune référence de justificatif',()=>{
 const file=buildFinanceExport('summary',snap,0);
 assert.match(file.filename,/-synthese\.csv$/);assert.ok(file.content.startsWith('\uFEFF'));assert.ok(file.content.includes('"1000";"1750";"-750";"1"'));
 assert.ok(!file.content.includes('F-'));
});
test('journal CSV : guillemets, formule neutralisée et historique conservé',()=>{
 const file=buildFinanceExport('journal',snap,0);
 assert.match(file.filename,/-journal-complet\.csv$/);assert.ok(file.content.includes("' =SUM(1;2)"));assert.ok(file.content.includes('"F-""001"""'));
 const neutral={...expense,voided_at:'2026-12-08T12:00:00Z',void_reason:'@correction'};
 const r=buildFinanceExport('journal',{...snap,spent:0,net:1000,rows:[neutral]},0);
 assert.ok(r.content.includes('Neutralisée'));assert.ok(r.content.includes("'@correction"));
});
test('journal paginé explicitement partiel, refus des agrégats incohérents',()=>{
 const p=buildFinanceExport('journal',{...snap,count:31},30);
 assert.match(p.filename,/-journal-page-2\.csv$/);assert.ok(p.content.includes('Page uniquement'));
 assert.throws(()=>buildFinanceExport('summary',{...snap,net:0},0));
 assert.throws(()=>buildFinanceExport('journal',snap,1));
});
