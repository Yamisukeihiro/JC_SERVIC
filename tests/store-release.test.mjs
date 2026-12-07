import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SERVICES_DATA} from '../src/data/services.ts';
import {publicOffer,offerPath,offerEntry} from '../src/domain/publicOffer.ts';
import {PUBLIC_FAQ} from '../src/domain/publicFaq.ts';
test('toutes les références possèdent une présentation et un lien sans promesse inventée',()=>{for(const s of SERVICES_DATA){const p=publicOffer(s);assert.ok(p.description.length>20);assert.equal(p.guarantee,'Conditions à confirmer par écrit');assert.equal(offerPath(s.id),'/offres/'+s.id+'/');assert.equal(new URL(offerEntry(s.id),'https://example.test').searchParams.get('offre'),s.id)}assert.match(publicOffer(SERVICES_DATA.find(s=>s.id==='google-one-400')).description,/100 Go/);assert.equal(PUBLIC_FAQ.length,7)});
test('les paramètres de durée sont encodés sans ambiguïté',()=>{const url=new URL(offerEntry('netflix','3 mois (-5%)'),'https://example.test');assert.equal(url.searchParams.get('duree'),'3 mois (-5%)');assert.equal(url.hash,'#catalogue')});
