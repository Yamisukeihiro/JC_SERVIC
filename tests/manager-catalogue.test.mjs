import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SERVICES_DATA} from '../src/data/services.ts';
import {durationOptions,unitPriceFor} from '../src/domain/catalogue.ts';
const sql=readFileSync(new URL('../supabase/migrations/20261207000200_catalogue.sql',import.meta.url),'utf8');
const q=x=>"'"+x.replaceAll("'","''")+"'";
test('migration catalogue: 26 produits et tous les prix exacts du site',()=>{
 const products=SERVICES_DATA.map(s=>`(${q(s.id)},${q(s.name)},${q(s.category)},${q(s.duration)},${s.basePrice})`);
 const prices=SERVICES_DATA.flatMap(s=>durationOptions(s).map(o=>{const months={'1 mois':1,'3 mois (-5%)':3,'6 mois (-10%)':6,'1 an (365 jours)':12,'2 ans (Remise)':24}[o.label]??'null';return `(${q(s.id)},${q(o.label)},${unitPriceFor(s,o)},${months})`}));
 assert.equal(products.length,26);assert.equal(prices.length,66);
 assert.ok(sql.includes(products.join(',\n')+';'));
 assert.ok(sql.includes(prices.join(',\n')+';'));
});
