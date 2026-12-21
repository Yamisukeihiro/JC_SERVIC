import {test} from 'node:test';import assert from 'node:assert/strict';import {emptyLocal,parseLocal,localTotals,dueStatus,nextMonth,currentSubscriptions,calendarFilename,subscriptionCalendar,reminderDay,reminderTitle,localRenewalMessage,clientDisplayName,localSubscriptionStatus,searchLocalSubscription,localTransferCandidates} from '../src/manager/localManager.ts';
const id='00000000-0000-4000-8000-000000000001';
test('local empty and validated totals',()=>{assert.deepEqual(parseLocal(emptyLocal()),emptyLocal());const d={version:1,clients:[{id,name:'CI',phone:'',note:''}],sales:[{id:'00000000-0000-4000-8000-000000000002',clientId:id,offer:'Test',amount:3000,paid:1000,due:'2026-12-08'}]};assert.deepEqual(localTotals(parseLocal(d),'2026-12-08'),{clients:1,sales:1,received:1000,remaining:2000,due:1});assert.throws(()=>parseLocal({...d,clients:[]}));assert.throws(()=>parseLocal({...d,sales:[{...d.sales[0],paid:4000}]}));assert.throws(()=>parseLocal({...d,sales:[{...d.sales[0],due:'2026-02-30'}]}));});

test('échéances et renouvellements sans double comptage',()=>{const old={id:'00000000-0000-4000-8000-000000000002',clientId:id,offer:'Test',amount:3000,paid:3000,due:'2026-01-31'};const renewed={...old,id:'00000000-0000-4000-8000-000000000003',renewalOf:old.id,paid:0,due:nextMonth(old.due,1)};assert.equal(renewed.due,'2026-02-28');const d=parseLocal({version:1,clients:[{id,name:'CI',phone:'',note:''}],sales:[old,renewed]});assert.deepEqual(currentSubscriptions(d),[renewed]);assert.equal(localTotals(d,'2026-02-01').due,0);assert.equal(localTotals(d,'2026-02-01').received,3000);assert.equal(dueStatus('2026-02-08','2026-02-01'),'due');assert.equal(dueStatus('2026-02-09','2026-02-01'),'active');assert.equal(dueStatus('2026-01-31','2026-02-01'),'expired');assert.throws(()=>parseLocal({...d,sales:[old,renewed,{...renewed,id:'00000000-0000-4000-8000-000000000004'}]}));});

test('calendrier : le titre et l’alerte identifient le client et sa formule',()=>{
  const period={id,clientName:'Awa Zongo',offer:'Netflix Premium',formula:'1 mois',due:'2026-12-31'};
  const ics=subscriptionCalendar({...period,phone:'+22670000000',note:'secret',assigned_email:'abc@example.invalid'},new Date('2026-12-08T10:00:00Z'));
  const text=ics.replace(/\r\n /g,'');
  assert.ok(text.includes('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101'));
  const uid='UID:jc-named-'+id+'@jc-manager.local';
  assert.ok(text.includes(uid));
  assert.ok(subscriptionCalendar(period).includes(uid));
  assert.ok(!text.includes('UID:jc-'+id+'@jc-manager.local'));
  assert.equal(calendarFilename(period.due,new Date('2026-12-08T10:00:00Z')),'jc-echeance-2026-12-31-100000.ics');
  assert.throws(()=>calendarFilename('../invalid'));
  assert.doesNotMatch(text,/JC Manager[ –—-]+Renouvellement|Consultez JC Manager sur votre appareil/i);
  assert.ok(text.includes('CLASS:PRIVATE'));
  assert.ok(text.includes('SUMMARY:Awa Zongo — Netflix Premium (1 mois)\r\n'));
  const alarm=text.split('BEGIN:VALARM')[1];
  assert.ok(alarm.includes('TRIGGER:-P3D'));
  assert.ok(alarm.includes('DESCRIPTION:Awa Zongo — Netflix Premium (1 mois) — Échéance dans trois jours'));
  assert.doesNotMatch(text,/22670000000|secret|abc@example/);
  for(const formula of [null,undefined,'',period.offer]){
    assert.ok(subscriptionCalendar({...period,formula}).includes('SUMMARY:Awa Zongo — Netflix Premium\r\n'));
  }
});

test('calendrier : libellés longs, accents et caractères réservés restent du texte',()=>{
  const name='Élodie, Kaboré; '+ 'É🌍'.repeat(20);
  const ics=subscriptionCalendar({id,clientName:name,offer:'Pack\\Pro\r\nBEGIN:VEVENT',formula:'A;B',due:'2028-02-29'});
  const lines=ics.split('\r\n');
  assert.ok(lines.every(line=>Buffer.byteLength(line)<=75 && !line.includes('\uFFFD')));
  const unfolded=ics.replace(/\r\n /g,'').split('\r\n');
  assert.equal(unfolded.filter(line=>line==='BEGIN:VEVENT').length,1);
  assert.ok(unfolded.includes('SUMMARY:Élodie\\, Kaboré\\; '+'É🌍'.repeat(20)+' — Pack\\\\Pro BEGIN:VEVENT (A\\;B)'));
  assert.ok(unfolded.includes('DTEND;VALUE=DATE:20280301'));
});

test('rappel WhatsApp explicite',()=>{
  const sale={id:'00000000-0000-4000-8000-000000000002',clientId:id,offer:'Test',amount:3000,paid:0,due:'2026-12-31'};
  const c={id,name:'Client privé',phone:'+22670000000',note:'secret'};
  const url=new URL(localRenewalMessage(sale,c));
  assert.equal(url.origin,'https://wa.me');
  assert.equal(url.pathname,'/22670000000');
  assert.match(url.searchParams.get('text'),/2026-12-31/);
  assert.equal(localRenewalMessage(sale,{...c,phone:'70000000'}),null);
});

test('fiches enrichies compatibles avec les anciennes sauvegardes',()=>{const c={id,name:'Zéba',firstName:'Claude',email:'ci@example.invalid',phone:'+22670000000',note:''};const sale={id:'00000000-0000-4000-8000-000000000002',clientId:id,offer:'Netflix',amount:3000,paid:1000,startsOn:'2026-12-01',due:'2027-01-01',months:1};const d={version:1,clients:[c],sales:[sale]};assert.deepEqual(parseLocal(d),d);assert.equal(clientDisplayName(c),'Zéba Claude');assert.ok(searchLocalSubscription(sale,c,'zeba'));assert.ok(searchLocalSubscription(sale,c,'70000000'));assert.equal(localSubscriptionStatus(sale,'2026-11-30'),'planned');assert.throws(()=>parseLocal({...d,sales:[{...sale,startsOn:'2027-01-02'}]}));assert.throws(()=>parseLocal({...d,sales:[{...sale,months:25}]}));});

test('transfert volontaire : pas de dates ou courriel attribué inventés',()=>{const c={id,name:'CI',firstName:'Prénom',email:'contact@example.invalid',phone:'70000000',note:'secret'};const sale={id:'00000000-0000-4000-8000-000000000002',clientId:id,offer:'Netflix',amount:3000,paid:1000,due:'2027-01-31'};const [row]=localTransferCandidates(parseLocal({version:1,clients:[c],sales:[sale]}));assert.equal(row.id,sale.id);assert.equal(row.starts_on,'');assert.equal(row.months,0);assert.equal(row.originalExpiry,sale.due);assert.equal(row.assigned_email,'');assert.equal(row.phone,'');assert.equal(row.note,'');assert.equal(localTransferCandidates(parseLocal({version:1,clients:[c],sales:[{...sale,due:''}]})).length,0)});

 test('fin exclusive : échéance hier, aujourd’hui et demain',()=>{const today='2026-12-10';assert.equal(dueStatus('2026-12-09',today),'expired');assert.equal(dueStatus(today,today),'expired');assert.equal(dueStatus('2026-12-11',today),'due');assert.equal(localSubscriptionStatus({due:today,startsOn:'2026-11-10'},today),'expired');assert.equal(localSubscriptionStatus({due:'2027-01-11',startsOn:'2026-12-11'},today),'planned');});

test('V2 local reconciliation preserves historical renewal links and missing facts',async()=>{
 const {localMigrationPreview}=await import('../src/manager/localManager.ts');
 const old={id:'00000000-0000-4000-8000-000000000002',clientId:id,offer:'Netflix',amount:3000,paid:3000,due:'2026-12-10'};
 const renewed={...old,id:'00000000-0000-4000-8000-000000000003',startsOn:'2026-12-09',due:'2027-01-09',renewalOf:old.id};
 const d={version:1,clients:[{id,name:'CI',phone:'',note:''}],sales:[old,renewed]};
 const before=JSON.stringify(d),rows=localMigrationPreview(d);
 assert.equal(rows.length,2);assert.equal(rows[0].startsOn,null);assert.ok(rows[0].problems.includes('missing_dates'));assert.ok(rows[0].problems.includes('phone_review'));assert.equal(rows[1].previousLegacyId,old.id);assert.ok(rows[1].problems.includes('overlap'));assert.ok(rows.every(r=>r.paymentStatus==='unknown'));assert.equal(JSON.stringify(d),before);
});

test('rappels : une seule durée, titre commun et changement de formule',()=>{
  const offer='Vidéo HD — 1 mois';
  const title=reminderTitle('Client CI',offer,'1 mois');
  assert.equal(title,'Client CI — Vidéo HD (1 mois)');
  assert.equal(reminderTitle('Client CI',offer,'3 mois'),'Client CI — Vidéo HD (3 mois)');
  const ics=subscriptionCalendar({id,clientName:'Client CI',offer,formula:'1 mois',due:'2027-01-19'}).replace(/\r\n /g,'');
  assert.ok(ics.includes('SUMMARY:'+title+'\r\n'));
  assert.equal(ics.split('DESCRIPTION:'+title).length,3);
  assert.match(reminderDay('2027-01-19','2026-12-21'),/16 janvier 2027/);
  assert.match(reminderDay('2027-01-19','2027-01-18'),/délai de 3 jours est atteint/);
});
