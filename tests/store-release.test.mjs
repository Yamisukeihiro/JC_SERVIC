import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SERVICES_DATA} from '../src/data/services.ts';
import {publicOffer,offerPath,offerEntry,offerIdFromLocation} from '../src/domain/publicOffer.ts';
import {PUBLIC_FAQ} from '../src/domain/publicFaq.ts';
test('toutes les références possèdent une présentation et un lien sans promesse inventée',()=>{for(const s of SERVICES_DATA){const slug=s.id==='google-one-400'?'google-one':s.id;const p=publicOffer(s);assert.ok(p.description.length>20);assert.equal(p.guarantee,'Conditions à confirmer par écrit');assert.equal(offerPath(s.id),'/offres/'+slug+'/');assert.equal(new URL(offerEntry(s.id),'https://example.test').searchParams.get('offre'),slug)}assert.match(publicOffer(SERVICES_DATA.find(s=>s.id==='google-one-400')).description,/WhatsApp/)});
test('les paramètres de durée sont encodés sans ambiguïté',()=>{const url=new URL(offerEntry('netflix','3 mois (-5%)'),'https://example.test');assert.equal(url.searchParams.get('duree'),'3 mois (-5%)');assert.equal(url.hash,'#catalogue')});

test('offerIdFromLocation résout les liens partageables et les paramètres de requête', async () => {
  assert.equal(offerIdFromLocation('/', '?offre=netflix'), 'netflix');
  assert.equal(offerIdFromLocation('/', '?offre=google-one'), 'google-one-400');
  assert.equal(offerIdFromLocation('/offres/netflix/', ''), 'netflix');
  assert.equal(offerIdFromLocation('/offres/netflix', ''), 'netflix');
  assert.equal(offerIdFromLocation('/offres/google-one/', ''), 'google-one-400');
  assert.equal(offerIdFromLocation('/offres/', ''), null);
  assert.equal(offerIdFromLocation('/', ''), null);
  const { whatsappShareUrl } = await import('../src/shared/domain/share.ts');
  const shared = whatsappShareUrl('Netflix Premium — https://example.test/offres/netflix/');
  assert.ok(shared.startsWith('https://wa.me/?text='));
  assert.equal(new URL(shared).searchParams.get('text'), 'Netflix Premium — https://example.test/offres/netflix/');
});

test('chaque variante publie son propre texte et ses points à vérifier', () => {
 const descriptions = SERVICES_DATA.map(service => {
  const offer = publicOffer(service);
  assert.equal(offer.description, service.description, service.id);
  assert.deepEqual(offer.details, service.features, service.id);
  assert.ok(offer.details.length > 0, service.id);
  return offer.description;
 });
 assert.equal(new Set(descriptions).size, SERVICES_DATA.length);
});

test('la FAQ couvre les cinq décisions du client', () => {
  assert.equal(PUBLIC_FAQ.length, 5);
  assert.equal(new Set(PUBLIC_FAQ.map(f => f.id)).size, 5);
  for (const topic of [/commander sur WhatsApp/, /délai/, /renouveler/, /accès/, /remboursement/]) {
    assert.ok(PUBLIC_FAQ.some(f => topic.test(f.question)));
  }
  assert.match(PUBLIC_FAQ[1].answer, /discussion WhatsApp/);
});

test('les anciens liens Google One renvoient à la fiche sans capacité',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {redirects}=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
 for(const suffix of ['', '/', '/index.html']){
  const rule=redirects.find(r=>r.source==='/offres/google-one-400'+suffix);
  assert.equal(rule?.destination,'/offres/google-one/');
 }
});

test('Le panier WhatsApp prépare une demande sans coordonnées, justificatif ni moyen de paiement', async()=>{
  const {whatsappOrderMessage}=await import('../src/projects/store/domain/storeCatalogue.ts');
  assert.equal(whatsappOrderMessage([]),null);
  const message=whatsappOrderMessage([{service:{name:'Service test'},selectedDuration:'3 mois',quantity:2,unitPrice:7000}]);
  assert.match(message,/Service test \(3 mois\)/);
  assert.match(message,/TOTAL INDICATIF : 14\s?000 FCFA/);
  assert.match(message,/confirmer la disponibilité/);
  assert.doesNotMatch(message,/paiement|transfert|règlement|téléphone|justificatif/i);
});
