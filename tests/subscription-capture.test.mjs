import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCapture, matchCapture, sameCustomer, durationEnd } from '../src/projects/subscriptions/domain/subscriptionCapture.ts';
import { checkCapture } from '../src/projects/subscriptions/domain/captureChecks.ts';

const products = [
  {id:'netflix',name:'Netflix Premium UHD 4K'},
  {id:'combo',name:'Pack Cinéma (Netflix + Prime)'},
  {id:'ai1',name:'ChatGPT Plus & Pro (compte partagé)'},
  {id:'ai2',name:'ChatGPT Plus & Pro (compte personnel)'},
];
const prices = products.map(p => ({product_id:p.id,months:1,duration:'1 mois',unit_price:3000}));

test('Confirmation en français, fin de mois, tarif du catalogue et données exclues', () => {
  const c = parseCapture('Client : Awa Test\nTél : +226 70 00 00 00\nNetflix Premium\nDébut : 31/01/2028\nDurée : 1 mois\n3 500 FCFA\nCompte : test@example.invalid\nMot de passe : TEST-123\nCode : 567891');
  assert.equal(c.name,'Awa Test');
  assert.equal(c.phone,'+22670000000');
  assert.equal(c.label,'Netflix Premium');
  assert.equal(c.amount,3500);
  assert.equal(c.expectedEnd,'2028-02-29');
  assert.doesNotMatch(JSON.stringify(c),/example|TEST-123|567891/);
  const choice=matchCapture(c,products,prices);
  assert.equal(choice.product.id,'netflix');
  assert.equal(choice.price.unit_price,3000);
});

test('Période en lettres, jour de fin non inclus, indicatif à vérifier et variantes de libellé',()=>{
  const c=parseCapture('Nom du client : Maï Test\nWhatsApp : 70 00 00 00\nSpotify Premium\nDu 1er août 2027 au 1er novembre 2027\nMontant : 6.000 XOF');
  assert.equal(c.name,'Maï Test');
  assert.equal(c.phone,'+22670000000');
  assert.ok(c.warnings.some(s=>s.includes('+226')));
  assert.equal(c.months,3);
  assert.equal(c.amount,6000);
  assert.equal(c.end,'2027-11-01');
  assert.equal(c.start,'2027-08-01');
  assert.equal(durationEnd('2027-01-31',null,30),'2027-03-02');
  assert.ok(sameCustomer('Maï Test','','Mai test',null));
  assert.ok(sameCustomer('','70 00 00 00','Autre','+22670000000'));
});

test('Noms, services, montants, dates et durées ambigus laissés à compléter',()=>{
  const c=parseCapture('Client : Awa Test\nClient : Paul Test\nNetflix\nSpotify\n3 000 FCFA\n4 000 FCFA\nDébut : 15/05/2027\nDébut : 16/05/2027\n1 mois\n3 mois');
  assert.ok(!c.service && !c.name && !c.amount && !c.start && !c.months);
  assert.ok(c.warnings.length>=5);
  assert.equal(matchCapture(c,products,prices),undefined);
  assert.equal(parseCapture('09/10/2027\nNetflix\nDate de facture : 2027-08-09').start,'');
});

test('Dates impossibles, fin contradictoire, calendrier et durée maximale',()=>{
  const c=parseCapture('Netflix\n1 mois\nDébut : 31/01/2027\nFin : 12/02/2027');
  assert.equal(c.end,'2027-02-12');
  assert.equal(c.expectedEnd,'2027-02-28');
  assert.ok(c.warnings.some(s=>s.includes('concordent')));
  assert.equal(matchCapture(c,products,prices),undefined);
  assert.ok(parseCapture('Début : 29/02/2027').warnings.length);
  assert.ok(parseCapture('Début : 2027-02-10\nFin : 2027-02-10').invalidRange);
  assert.ok(parseCapture('Début : 2027-02-10\nFin : 2029-02-11').invalidRange);
  assert.equal(parseCapture('Durée 25 mois').months,null);
  assert.equal(parseCapture('Durée 2 ans').months,24);
});

test('Catalogue ambigu même avec un montant exact et saisie personnalisée',()=>{
  const c=parseCapture('Chat GPT Plus\nStart: 2027-01-02\n1 month\n3000 XOF');
  assert.equal(c.service,'ChatGPT');
  assert.equal(matchCapture(c,products,prices),undefined);
  assert.equal(parseCapture('Abonnement : Service Exemple\nFormule : Or\n30 jours').label,'Service Exemple Or');
  assert.equal(parseCapture('Date de facture : 17/11/2027\nPIN : 12345\nMot de passe : Netflix\nEmail : spotify@test.invalid').service,'');
  assert.equal(parseCapture('Service : Netflix\nFormule : Standard\n1 mois').plan,'Standard');
  assert.equal(matchCapture(parseCapture('Netflix Standard\n1 mois'),products,prices),undefined);
});

const draft={customer:'',name:'Awa Test',phone:'+22670000000',product:'netflix',label:'Netflix Premium',start:'2027-04-01',end:'2027-05-01'};
const customer={id:'customer-test',name:draft.name,phone:draft.phone};
const sub={id:'subscription-test',status:'active',historical_label:'Netflix 4K',product_id:null};
const period={id:'period-test',activation_state:'activated',starts_on:'2027-04-10',ends_on:'2027-05-10'};
function mock(call) {
  return {rpc(rpc,params){return {async abortSignal(signal){
    signal.throwIfAborted();
    assert.ok(['jc_find_customers_v2','jc_list_subscriptions_v2','jc_subscription_detail_v2'].includes(rpc));
    return {data:call(rpc,params),error:null};
  }}}};
}
test('Clients et doublons sur les pages suivantes, y compris les anciennes périodes',async()=>{
  const db=mock((rpc,args)=>{
    if(rpc==='jc_find_customers_v2') return [customer];
    if(rpc==='jc_list_subscriptions_v2') {
      assert.equal(args.p_customer,customer.id);
      return {count:2,rows:[args.p_offset ? sub : {...sub,id:'other',historical_label:'Spotify'}]};
    }
    return {count:2,periods:[args.p_offset ? period : {...period,id:'new',starts_on:'2027-06-10',ends_on:'2027-07-10'}]};
  });
  const r=await checkCapture(db,draft,new AbortController().signal);
  assert.deepEqual(r,{customers:[customer],overlap:true,incomplete:false});
});

test('Aucune alerte pour deux dates contiguës ou une période annulée',async()=>{
  const db=mock(rpc=>rpc==='jc_list_subscriptions_v2'?{count:1,rows:[sub]}:{count:3,periods:[
    {...period,id:'old',starts_on:'2027-03-01',ends_on:draft.start},
    {...period,id:'next',starts_on:draft.end},
    {...period,activation_state:'cancelled'},
  ]});
  assert.equal((await checkCapture(db,{...draft,customer:customer.id},new AbortController().signal)).overlap,false);
});

test('Interruption et liste incohérente ne donnent jamais de faux feu vert',async()=>{
  const db=mock(()=>({count:1,rows:[]}));
  await assert.rejects(checkCapture(db,{...draft,customer:customer.id},new AbortController().signal));
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(checkCapture(db,draft,controller.signal));
});
