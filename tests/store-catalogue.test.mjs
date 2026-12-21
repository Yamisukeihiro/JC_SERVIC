import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SERVICES_DATA} from '../src/data/services.ts';
import {browseStore,defaultFilters,collectionList,familyOf,variantsFor,readIdList,rememberId,relatedServices} from '../src/domain/storeCatalogue.ts';
import {makeCartItem,restoreCart} from '../src/domain/cart.ts';
const expected=[["chatgpt",4000,"1 mois"],["claude",4000,"1 mois"],["chatgpt-personal",15000,"1 mois"],["claude-personal",15000,"1 mois"],["canva",5000,"1 an"],["capcut",3500,"1 mois"],["netflix",3000,"1 mois"],["prime",2500,"1 mois"],["iptv",4000,"1 mois"],["spotify",2000,"1 mois"],["snapchat",1700,"1 mois"],["snapchat-annual",7000,"1 an"],["airpods-pro-2-standard",5000,"1 article"],["airpods-4-standard",7000,"1 article"],["airpods-pro-2-premium",8000,"1 article"],["airpods-4-premium",25000,"1 article"],["google-one-400",4000,"1 mois"],["nordvpn",2500,"1 mois"],["icloud-plus",2500,"1 mois"],["duolingo-premium",15000,"1 mois"],["notion-business",25000,"1 mois"],["microsoft-office-365",10000,"1 mois"],["cursor-pro",70000,"1 mois"],["pack-cinema",5000,"1 mois"],["pack-crea",7500,"Pack"],["pack-ia",8000,"1 mois"]];
const browse=patch=>browseStore(SERVICES_DATA,{...defaultFilters,...patch});
test('snapshot exact des 26 identifiants, tarifs et unités',()=>assert.deepEqual(SERVICES_DATA.map(s=>[s.id,s.basePrice,s.duration]),expected));
test('20 fiches, 26 offres uniques, aucun produit perdu',()=>{const g=browse({});assert.equal(g.length,20);assert.deepEqual(g.flatMap(x=>x.matches.map(m=>m.service.id)).sort(),SERVICES_DATA.map(s=>s.id).sort());assert.equal(g.find(x=>x.id==='airpods').variantCount,4);assert.equal(g.find(x=>x.id==='chatgpt').variantCount,2);assert.equal(g.find(x=>x.id==='snapchat').variantCount,2);});
test('sélection de variante et prix du panier identiques',()=>{for(const g of browse({duration:'3m'}))for(const m of g.matches){assert.equal(makeCartItem(m.service,m.option.label).unitPrice,m.price);assert.ok(m.option.label.startsWith('3 mois'));}assert.equal(browse({duration:'unit'}).flatMap(g=>g.matches).length,4)});
test('budget appliqué au prix réel de la durée',()=>{const g=browse({duration:'3m',budget:9000});assert.ok(g.length>0);assert.ok(g.every(x=>x.matches.every(m=>m.price<=9000)));assert.equal(g.find(x=>x.id==='netflix').first.price,8550);assert.ok(!g.some(x=>x.id==='airpods'));});
test('collections, catégories et favoris restent des intersections',()=>{for(const c of collectionList)assert.ok(browse({collection:c.id}).length>0);assert.equal(browse({collection:'students',category:'accessories'}).length,0);assert.deepEqual(browse({favoritesOnly:true,favorites:['chatgpt']}).map(g=>g.id),['chatgpt']);});
test('recherche exacte et ordre des prix des groupes',()=>{assert.equal(browse({query:'airpods pro'}).flatMap(g=>g.matches).length,2);const g=browse({sort:'price-asc'});assert.equal(g.at(-1).first.service.name,'Google One');assert.ok(g.slice(0,-1).every((x,i)=>!i||x.first.price>=g[i-1].first.price));});
test('historique robuste et suggestions sans doublon de famille',()=>{assert.deepEqual(readIdList('["a","a","b",1]', ['a']),['a']);assert.deepEqual(readIdList('{',['a']),[]);assert.deepEqual(rememberId(['b','a'],'a',2),['a','b']);const s=SERVICES_DATA.find(s=>s.id==='netflix');assert.ok(relatedServices(SERVICES_DATA,s).every(x=>familyOf(x).id!==familyOf(s).id));assert.equal(variantsFor(SERVICES_DATA,SERVICES_DATA.find(s=>s.id==='claude')).length,2)});

test('Google One reste visible sans prix et sort des paniers existants',()=>{
 const service=SERVICES_DATA.find(s=>s.name==='Google One');
 assert.equal(browse({query:'Google One'})[0].first.service.id,service.id);
 for(const filter of [{budget:50000},{duration:'1m'},{promotionsOnly:true}]){
  assert.ok(!browse(filter).some(g=>g.first.service.id===service.id));
 }
 assert.equal(browse({sort:'price-desc'}).at(-1).first.service.id,service.id);
 assert.equal(makeCartItem(service),undefined);
 const old=[service.id,'netflix'].map(serviceId=>({serviceId,selectedDuration:'1 mois',quantity:1}));
 assert.deepEqual(restoreCart(JSON.stringify(old),SERVICES_DATA).map(i=>i.service.id),['netflix']);
});

import {packSavings, comparablePrices, catalogueFamilyCount} from '../src/projects/store/domain/storeCatalogue.ts';
import {durationOptions} from '../src/domain/catalogue.ts';

test('Économies des packs uniquement à droits, montants et périodes vérifiés', () => {
  const service = id => SERVICES_DATA.find(s => s.id === id);
  const saving = (id, parts, items = SERVICES_DATA) => {
    const pack = service(id);
    return packSavings(items, pack, durationOptions(pack)[0], parts);
  };
  const pair = ['netflix','prime'];
  assert.equal(saving('pack-cinema'), null);
  assert.equal(saving('pack-cinema', pair), 500);
  assert.equal(saving('pack-ia', ['chatgpt','claude']), null);
  assert.equal(saving('pack-crea', ['canva','capcut']), null);
  assert.equal(saving('pack-cinema', ['canva','prime']), null);
  assert.equal(saving('pack-cinema', ['netflix','missing']), null);
  const promo = price => SERVICES_DATA.map(s => s.id !== 'prime' ? s :
    {...s, promotions:[{duration:'1 mois', regularPrice:2500, price}]});
  assert.equal(saving('pack-cinema', pair, promo(2300)), 300);
  assert.equal(saving('pack-cinema', pair, promo(1900)), null);
  for (const id of ['snapchat','chatgpt']) {
    assert.equal(comparablePrices(browseStore(SERVICES_DATA,defaultFilters).find(g=>g.id===id)), false);
  }
});


test('compteurs Store identiques sur mobile et bureau, réactifs aux nouvelles familles',()=>{
 const newOffer={...SERVICES_DATA[0],id:'manager-test',iconKey:'custom',category:'ai'};
 assert.equal(catalogueFamilyCount(SERVICES_DATA),20);
 const initialAI=catalogueFamilyCount(SERVICES_DATA,'ai');
 assert.equal(catalogueFamilyCount([...SERVICES_DATA,newOffer]),21);
 assert.equal(catalogueFamilyCount([...SERVICES_DATA,newOffer],'ai'),initialAI+1);
 assert.equal(catalogueFamilyCount([...SERVICES_DATA,newOffer],'streaming'),catalogueFamilyCount(SERVICES_DATA,'streaming'));
});
