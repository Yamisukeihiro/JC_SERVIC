// Integration test for the disposable local stack only.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';

const settings = JSON.parse(execFileSync('supabase', ['status', '--output', 'json'], {encoding: 'utf8'}));
assert.equal(settings.API_URL, 'http://127.0.0.1:54321');
const database = new URL(settings.DB_URL);
assert.equal(database.hostname, '127.0.0.1');
assert.equal(database.port, '54322');
const sql = (query) => execFileSync('psql', [settings.DB_URL, '-v', 'ON_ERROR_STOP=1', '-c', query], {stdio: 'pipe'});
sql("notify pgrst, 'reload schema'");
const client = key => createClient(settings.API_URL, key, {auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false}});
const admin = client(settings.SERVICE_ROLE_KEY);
const visitor = client(settings.ANON_KEY);
function success(result) {
  assert.equal(result.error?.message, undefined);
  return result.data;
}

assert.ok((await visitor.from('jc_products').select('id')).error);
assert.ok((await visitor.rpc('jc_my_role')).error);
const signup = await visitor.auth.signUp({email:randomUUID()+'@example.invalid',password:randomUUID()});
assert.ok(signup.error);
assert.equal(signup.data.user, null);
// Legacy role and invitation regression: opt into team mode only in this disposable stack.
sql("insert into jc_private.manager_access(singleton,mode,owner_id) values(true,'team',null)");
const actors = {};
for (const role of ['owner', 'operator', 'nonstaff']) {
  const email = role + '-' + randomUUID() + '@example.invalid';
  const password = randomUUID();
  const {user} = success(await admin.auth.admin.createUser({email, password, email_confirm: true}));
  assert.match(user.id, /^[0-9a-f-]{36}$/);
  if (role !== 'nonstaff') sql(`insert into jc_private.staff(user_id,role) values ('${user.id}','${role}')`);
  const session = client(settings.ANON_KEY);
  success(await session.auth.signInWithPassword({email, password}));
  const expectedRole=role==='nonstaff'?null:role;
  assert.equal(success(await session.rpc('jc_my_role')),expectedRole);
  assert.equal(success(await session.from('jc_products').select('id')).length,expectedRole?26:0);
  if(!expectedRole)assert.ok((await session.rpc('jc_create_customer',{p_name:'Client CI',p_phone:'+22670000000'})).error);
  actors[role] = {session, id:user.id, email, password};
}
const operator = actors.operator.session;
const owner = actors.owner.session;
const nonstaff = actors.nonstaff.session;
assert.deepEqual(success(await nonstaff.from('jc_customers').select('id')), []);
assert.ok((await nonstaff.rpc('jc_create_customer', {p_name:'Test', p_phone:'+22670000000'})).error);
assert.equal(success(await owner.from('jc_products').select('id')).length, 26);
assert.equal(success(await operator.from('jc_prices').select('product_id')).length, 66);
const draftArgs={p_request:randomUUID(),p_product:'netflix',p_duration:'1 mois',p_expected_revision:0,p_expected_price:3000,p_proposed_price:3500,p_reason:'Proposition CI'};
assert.ok((await visitor.rpc('jc_price_draft_history',{p_product:'netflix',p_duration:'1 mois'})).error);
assert.ok((await operator.rpc('jc_save_price_draft',draftArgs)).error);
assert.ok((await nonstaff.rpc('jc_save_price_draft',draftArgs)).error);
assert.equal(success(await owner.rpc('jc_save_price_draft',draftArgs)),1);
assert.equal(success(await owner.rpc('jc_save_price_draft',draftArgs)),1);
assert.ok((await owner.rpc('jc_save_price_draft',{...draftArgs,p_request:randomUUID(),p_proposed_price:3600})).error);
const history=success(await owner.rpc('jc_price_draft_history',{p_product:'netflix',p_duration:'1 mois'}));
assert.equal(history.activePrice,3000);
assert.equal(history.history.length,1);
assert.equal(history.history[0].proposedPrice,3500);
assert.equal(success(await owner.rpc('jc_save_price_draft',{...draftArgs,p_request:randomUUID(),p_expected_revision:1,p_proposed_price:null,p_reason:'Abandon CI'})),2);
assert.equal(success(await owner.from('jc_prices').select('unit_price').eq('product_id','netflix').eq('duration','1 mois').single()).unit_price,3000);
assert.ok((await operator.rpc('jc_catalogue_candidate_preview')).error);
assert.ok((await visitor.rpc('jc_catalogue_candidate_preview')).error);
const beforeCandidate=success(await owner.rpc('jc_catalogue_candidate_preview'));
assert.equal(beforeCandidate.products.length,26);
assert.equal(beforeCandidate.prices.length,66);
success(await owner.rpc('jc_save_price_draft',{...draftArgs,p_request:randomUUID(),p_expected_revision:2,p_proposed_price:3500}));
const inconsistent=success(await owner.rpc('jc_catalogue_candidate_preview'));
assert.ok((await owner.rpc('jc_create_catalogue_candidate',{p_request:randomUUID(),p_expected:inconsistent,p_reason:'Incohérence CI'})).error);
success(await owner.rpc('jc_save_price_draft',{...draftArgs,p_request:randomUUID(),p_duration:'3 mois (-5%)',p_expected_revision:0,p_expected_price:8550,p_proposed_price:9975}));
success(await owner.rpc('jc_save_price_draft',{...draftArgs,p_request:randomUUID(),p_duration:'6 mois (-10%)',p_expected_revision:0,p_expected_price:16200,p_proposed_price:18900}));
const snapshot=success(await owner.rpc('jc_catalogue_candidate_preview'));
const candidateId=randomUUID();
const candidateArgs={p_request:candidateId,p_expected:snapshot,p_reason:'Version CI'};
assert.ok((await owner.rpc('jc_create_catalogue_candidate',{...candidateArgs,p_expected:beforeCandidate})).error);
assert.equal(success(await owner.rpc('jc_create_catalogue_candidate',candidateArgs)),candidateId);
assert.equal(success(await owner.rpc('jc_create_catalogue_candidate',candidateArgs)),candidateId);
assert.deepEqual(success(await owner.rpc('jc_catalogue_candidate_read',{p_id:candidateId})),snapshot);
assert.equal(success(await owner.rpc('jc_catalogue_candidate_history')).length,1);
assert.equal(success(await owner.from('jc_prices').select('unit_price').eq('product_id','netflix').eq('duration','1 mois').single()).unit_price,3000);
const groupedExpected=await Promise.all(['1 mois','3 mois (-5%)','6 mois (-10%)'].map(async duration=>{const h=success(await owner.rpc('jc_price_draft_history',{p_product:'netflix',p_duration:duration}));return {duration,live_price:h.activePrice,revision:h.history[0]?.revision??0}}));
const groupArgs={p_request:randomUUID(),p_product:'netflix',p_base:3600,p_expected:groupedExpected,p_reason:'Groupe REST CI'};
assert.ok((await operator.rpc('jc_save_price_group',groupArgs)).error);
assert.equal(success(await owner.rpc('jc_save_price_group',groupArgs)).changed,3);
assert.equal(success(await owner.rpc('jc_save_price_group',groupArgs)).changed,3);
assert.ok((await owner.rpc('jc_save_price_group',{...groupArgs,p_request:randomUUID(),p_base:3700})).error);
assert.equal(success(await owner.rpc('jc_price_draft_history',{p_product:'netflix',p_duration:'3 mois (-5%)'})).history[0].proposedPrice,10260);
const customerRequest={p_request:randomUUID(),p_action:'customer',p_payload:{name:'Test CI',phone:'+22670000000'}};
const customer=success(await operator.rpc('jc_submit_operation',customerRequest));
assert.equal(success(await operator.rpc('jc_submit_operation',customerRequest)),customer);
assert.ok((await nonstaff.rpc('jc_submit_operation',customerRequest)).error);
const orderRequest={p_request:randomUUID(),p_action:'order',p_payload:{customer_id:customer,items:[{product_id:'netflix',duration:'3 mois (-5%)',quantity:1}]}};
const order=success(await operator.rpc('jc_submit_operation',orderRequest));
assert.equal(success(await operator.rpc('jc_submit_operation',orderRequest)),order);
assert.equal(success(await operator.from('jc_orders').select('total').eq('id',order).single()).total, 8550);
success(await operator.rpc('jc_set_order_status', {p_order:order, p_status:'confirmed'}));
const payment = {p_order:order, p_amount:8550, p_method:'cash', p_reference:randomUUID()};
assert.ok((await operator.rpc('jc_record_payment', payment)).error);
success(await owner.rpc('jc_record_payment', payment));
success(await operator.rpc('jc_set_order_status', {p_order:order, p_status:'fulfilled'}));
const item = success(await operator.from('jc_order_items').select('id').eq('order_id',order).single());
success(await operator.rpc('jc_activate_subscription', {p_item:item.id,p_unit:1,p_start:'2026-12-07'}));
assert.equal(success(await owner.from('jc_subscriptions').select('expires_on').eq('order_item_id',item.id).single()).expires_on, '2027-03-07');
assert.equal(success(await owner.rpc('jc_dashboard')).receivedAllTime, 8550);
assert.deepEqual(success(await operator.from('jc_audit').select('id')), []);
assert.ok(success(await owner.from('jc_audit').select('id')).length >= 6);
sql("update public.jc_products set availability='available' where id='netflix'");
let configured=false;
for(let attempt=0;attempt<10;attempt++){const q=await owner.rpc('jc_set_direct_account',{p_method:'orange',p_recipient:'+22670000014',p_holder:'Compte CI fictif',p_enabled:true});if(!q.error){configured=true;break}if(q.error.code!=='PGRST202')throw Error(q.error.message);await new Promise(resolve=>setTimeout(resolve,500))}
assert.ok(configured);
assert.deepEqual(success(await visitor.rpc('jc_direct_methods')),[]);
assert.ok((await visitor.rpc('jc_resume_direct_checkout',{p_confirmed:true})).error);
assert.ok((await operator.rpc('jc_resume_direct_checkout',{p_confirmed:true})).error);
assert.ok((await owner.rpc('jc_resume_direct_checkout',{p_confirmed:false})).error);
success(await owner.rpc('jc_resume_direct_checkout',{p_confirmed:true}));
assert.ok(success(await visitor.rpc('jc_direct_methods')).includes('orange'));
assert.ok((await visitor.rpc('jc_pause_direct_checkout')).error);
assert.ok((await operator.rpc('jc_pause_direct_checkout')).error);
assert.equal(success(await owner.rpc('jc_direct_safety_status')).publicEnabled,true);
success(await owner.rpc('jc_pause_direct_checkout'));
assert.equal(success(await owner.rpc('jc_direct_safety_status')).publicEnabled,false);
assert.deepEqual(success(await visitor.rpc('jc_direct_methods')),[]);
success(await owner.rpc('jc_resume_direct_checkout',{p_confirmed:true}));
const token=randomUUID().replaceAll('-','')+randomUUID().replaceAll('-','');
const directArgs={p_token:token,p_method:'orange',p_name:'Direct CI',p_phone:'+22670000015',p_items:[{product_id:'netflix',duration:'1 mois',quantity:1}],p_expected_amount:3000};
assert.ok((await visitor.rpc('jc_start_direct_payment',{...directArgs,p_expected_amount:1})).error);
const req=success(await visitor.rpc('jc_start_direct_payment',directArgs));
assert.equal(success(await visitor.rpc('jc_payment_link_status',{p_token:token})).id,req);
assert.equal(success(await visitor.rpc('jc_payment_link_status',{p_token:token})).recipient,'+22670000014');
const proofId=success(await visitor.rpc('jc_submit_payment_proof',{p_token:token,p_reference:'CI-DIRECT-'+randomUUID(),p_mime:'image/png',p_base64:'iVBORw0KGgo='}));
assert.ok((await operator.rpc('jc_download_payment_proof',{p_id:proofId})).error);
assert.ok((await visitor.rpc('jc_download_payment_proof',{p_id:proofId})).error);
const row=success(await owner.rpc('jc_list_direct_requests',{p_offset:0})).rows.find(x=>x.id===proofId);
assert.equal(row.orderId,null);
assert.ok((await operator.rpc('jc_accept_direct_payment',{p_id:proofId,p_verified_reference:row.reference})).error);
const directOrder=success(await owner.rpc('jc_accept_direct_payment',{p_id:proofId,p_verified_reference:row.reference}));
assert.equal(success(await owner.rpc('jc_accept_direct_payment',{p_id:proofId,p_verified_reference:row.reference})),directOrder);
assert.equal(success(await owner.from('jc_payments').select('id').eq('order_id',directOrder)).length,1);
sql("update public.jc_products set availability='unknown' where id='netflix'");
let priority;
for(let attempt=0;attempt<10;attempt++){
 const q=await operator.rpc('jc_automation_queue',{p_kind:'pending',p_offset:0});if(!q.error){priority=q.data;break}if(q.error.code!=='PGRST202')throw Error(q.error.message);await new Promise(resolve=>setTimeout(resolve,500));
}
assert.equal(priority?.kind,'pending');
assert.ok((await visitor.rpc('jc_automation_queue',{p_kind:'pending',p_offset:0})).error);
assert.ok((await nonstaff.rpc('jc_automation_queue',{p_kind:'pending',p_offset:0})).error);
// Confirm the proposal is accessible via real local PostgREST.
let costReport;
for(let attempt=0;attempt<10;attempt++){
 const q=await owner.rpc('jc_supplier_cost_report',{p_item:item.id});
 if(!q.error){costReport=q.data;break}
 if(q.error.code!=='PGRST202')throw Error(q.error.message);
 await new Promise(resolve=>setTimeout(resolve,500));
}
assert.equal(costReport?.complete,false);
assert.ok((await operator.rpc('jc_supplier_cost_report',{p_item:item.id})).error);
assert.ok((await visitor.rpc('jc_supplier_cost_report',{p_item:item.id})).error);
const financeDate=new Date().toISOString().slice(0,10);
const profitRange={p_from:financeDate,p_to:financeDate};
const initialProfit=success(await owner.rpc('jc_profitability_report',profitRange));
assert.equal(initialProfit.coveredLines,0);assert.equal(initialProfit.grossMargin,null);
assert.ok((await operator.rpc('jc_profitability_report',profitRange)).error);
assert.ok((await visitor.rpc('jc_profitability_report',profitRange)).error);

const financeRange={p_from:financeDate,p_to:financeDate,p_offset:0};
const expense={p_request:randomUUID(),p_amount:2500,p_category:'supplier',p_paid_on:financeDate,p_description:'Fournisseur CI',p_reference:'CI-'+randomUUID()};
assert.ok((await operator.rpc('jc_finance_snapshot',financeRange)).error);
assert.ok((await operator.rpc('jc_record_expense',expense)).error);
assert.equal(success(await owner.rpc('jc_record_expense',expense)),expense.p_request);
assert.equal(success(await owner.rpc('jc_record_expense',expense)),expense.p_request);
const finance=success(await owner.rpc('jc_finance_snapshot',financeRange));
assert.equal(finance.spent,2500);assert.equal(finance.net,finance.received-2500);assert.equal(finance.count,1);
assert.equal(success(await owner.rpc('jc_void_expense',{p_id:expense.p_request,p_reason:'Correction CI'})),expense.p_request);
assert.equal(success(await owner.rpc('jc_finance_snapshot',financeRange)).spent,0);
sql(`update jc_private.staff set enabled = false where user_id = '${actors.operator.id}'`);
assert.equal(success(await operator.rpc('jc_my_role')), null);
assert.deepEqual(success(await operator.from('jc_orders').select('id')), []);
console.log('Auth par mot de passe, quatre profils, catalogue, cycle de commande et révocation validés sur Supabase local.');

if (process.env.JC_MANAGER_TEST_BROWSER === '1') {
  const {default:checkBrowser} = await import('./manager-session-browser.cjs');
  const email = 'browser-'+randomUUID()+'@example.invalid';
  const password = randomUUID();
  const {user} = success(await admin.auth.admin.createUser({email,password,email_confirm:true}));
  assert.match(user.id, /^[0-9a-f-]{36}$/);
  sql(`insert into jc_private.staff(user_id,role) values ('${user.id}','operator')`);
  const inviteEmail='invite-'+randomUUID()+'@example.invalid';
  const invitation=success(await admin.auth.admin.generateLink({
    type:'invite',email:inviteEmail,options:{redirectTo:'http://127.0.0.1:4173/manager/'},
  }));
  const link=new URL(invitation.properties.action_link);
  assert.equal(link.origin, settings.API_URL);
  const confirmation=await fetch(link, {redirect:'manual'});
  assert.ok([302,303].includes(confirmation.status));
  const landing=new URL(confirmation.headers.get('location'));
  assert.ok(landing.origin==='http://127.0.0.1:4173' && landing.pathname==='/manager/');
  const invitationParams=new URLSearchParams(landing.hash.slice(1));
  assert.equal(invitationParams.get('type'),'invite','Le lien local doit être une invitation');
  assert.ok(invitationParams.has('access_token')&&invitationParams.has('refresh_token'),'Jetons d’invitation absents');
  const invitePassword=randomUUID();
  const recoveryEmail='recovery-'+randomUUID()+'@example.invalid';
  success(await admin.auth.admin.createUser({email:recoveryEmail,password:randomUUID(),email_confirm:true}));
  const recovery=success(await admin.auth.admin.generateLink({type:'recovery',email:recoveryEmail,options:{redirectTo:'http://127.0.0.1:4173/manager/'}}));
  const recoveryUrl=new URL(recovery.properties.action_link);assert.equal(recoveryUrl.origin,settings.API_URL);
  const recoveryResponse=await fetch(recoveryUrl,{redirect:'manual'});assert.ok([302,303].includes(recoveryResponse.status));
  const recoveryLanding=new URL(recoveryResponse.headers.get('location'));assert.equal(recoveryLanding.origin,'http://127.0.0.1:4173');assert.equal(recoveryLanding.pathname,'/manager/');assert.equal(new URLSearchParams(recoveryLanding.hash.slice(1)).get('type'),'recovery');
  const recoveryPassword=randomUUID();
  await checkBrowser({email,password,localOrigin:settings.API_URL,inviteEmail,invitePassword,inviteLanding:landing.href,recoveryEmail,recoveryPassword,recoveryLanding:recoveryLanding.href});
  const {default:checkFinanceBrowser}=await import('./manager-finance-browser.cjs');
  await checkFinanceBrowser({email:actors.owner.email,password:actors.owner.password,localOrigin:settings.API_URL,reference:'CI-BROWSER-'+randomUUID(),itemId:item.id,orderId:order});
  const {default:checkDirectBrowser}=await import('./direct-payment-browser.cjs');
  sql("update public.jc_products set availability='available' where id='netflix'");
  await checkDirectBrowser({email:actors.owner.email,password:actors.owner.password,localOrigin:settings.API_URL,reference:'CI-DIRECT-BROWSER-'+randomUUID()});
  sql("update public.jc_products set availability='unknown' where id='netflix'");
  const recovered=client(settings.ANON_KEY);success(await recovered.auth.signInWithPassword({email:recoveryEmail,password:recoveryPassword}));assert.equal(success(await recovered.rpc('jc_my_role')),null);
  const invited=client(settings.ANON_KEY);
  success(await invited.auth.signInWithPassword({email:inviteEmail,password:invitePassword}));
  assert.equal(success(await invited.rpc('jc_my_role')),null);
  console.log('Manager sur smartphone : connexion sans second facteur, invitation, récupération, client, catalogue et déconnexion vérifiés.');
}

// Verify the deployed owner-only policy against actual authenticated sessions.
sql(`update jc_private.manager_access set mode='owner_only',owner_id='${actors.owner.id}'; update jc_private.staff set enabled=true where user_id='${actors.operator.id}'; insert into jc_private.staff(user_id,role) values('${actors.nonstaff.id}','owner')`);
assert.equal(success(await owner.rpc('jc_my_role')),'owner');
assert.equal(success(await operator.rpc('jc_my_role')),null);
assert.equal(success(await nonstaff.rpc('jc_my_role')),null);
assert.deepEqual(success(await operator.from('jc_products').select('id')),[]);
assert.deepEqual(success(await nonstaff.from('jc_orders').select('id')),[]);
assert.ok((await nonstaff.rpc('jc_direct_accounts')).error);
assert.ok((await nonstaff.rpc('jc_profitability_report',profitRange)).error);
assert.ok((await operator.rpc('jc_automation_queue',{p_kind:'pending',p_offset:0})).error);
assert.ok((await owner.from('manager_access').select('*')).error);
assert.ok((await operator.rpc('jc_create_customer',{p_name:'Denied',p_phone:'+22670000000'})).error);
console.log('Propriétaire unique : sessions opérateur et second propriétaire refusées par le serveur.');


// P0-B acceptance: actual Auth + PostgREST, not only PostgreSQL role simulation.
// Runs after owner-only mode is enabled and before the disposable stack is destroyed.
const v2Customer={p_id:randomUUID(),p_name:'Contact V2 sans téléphone',p_phone:null};
for(const denied of [visitor,operator,nonstaff]){
 assert.ok((await denied.rpc('jc_create_customer_v2',v2Customer)).error,'V2 contact: access denied');
}
const v2Before=success(await owner.rpc('jc_dashboard')).receivedAllTime;
assert.equal(success(await owner.rpc('jc_create_customer_v2',v2Customer)),v2Customer.p_id);
assert.equal(success(await owner.rpc('jc_create_customer_v2',v2Customer)),v2Customer.p_id);
assert.equal(success(await owner.from('jc_customers').select('phone').eq('id',v2Customer.p_id).single()).phone,'');
const dateAfter=days=>{const d=new Date();d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)};
const v2Create={p_id:randomUUID(),p_period:randomUUID(),p_customer:v2Customer.p_id,p_label:'Service V2 CI',p_start:dateAfter(0),p_end:dateAfter(30)};
for(const denied of [visitor,operator,nonstaff]){
 assert.ok((await denied.rpc('jc_create_manual_v2',v2Create)).error,'V2 creation: access denied');
 assert.ok((await denied.rpc('jc_activate_period_v2',{p_period:v2Create.p_period})).error,'V2 activation: access denied');
}
assert.equal(success(await owner.rpc('jc_create_manual_v2',v2Create)),v2Create.p_id);
assert.equal(success(await owner.rpc('jc_create_manual_v2',v2Create)),v2Create.p_id);
assert.equal(success(await owner.rpc('jc_activate_period_v2',{p_period:v2Create.p_period})),v2Create.p_period);
assert.equal(success(await owner.rpc('jc_activate_period_v2',{p_period:v2Create.p_period})),v2Create.p_period);
const v2Renew={p_subscription:v2Create.p_id,p_previous:v2Create.p_period,p_period:randomUUID(),p_start:v2Create.p_end,p_end:dateAfter(60)};
for(const denied of [visitor,operator,nonstaff])assert.ok((await denied.rpc('jc_renew_manual_v2',v2Renew)).error,'V2 renewal: access denied');
assert.equal(success(await owner.rpc('jc_renew_manual_v2',v2Renew)),v2Renew.p_period);
assert.equal(success(await owner.rpc('jc_renew_manual_v2',v2Renew)),v2Renew.p_period);
assert.ok((await owner.schema('jc_private').from('subscriptions_v2').select('id')).error,'Private V2 schema must not be exposed');
assert.equal(success(await owner.rpc('jc_dashboard')).receivedAllTime,v2Before,'V2 cannot create fictitious revenue');
sql(`do $$begin
 if (select count(*) from jc_private.subscription_periods_v2 where subscription_id='${v2Create.p_id}')<>2 then raise exception 'V2 period count';end if;
 if (select count(*) from jc_private.subscription_events_v2 where subscription_id='${v2Create.p_id}')<>3 then raise exception 'V2 event count';end if;
 end$$;`);
console.log('P0-B V2 : Auth réel, PostgREST, propriétaire unique, répétitions idempotentes, historique et isolation financière validés.');
