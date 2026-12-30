import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {deviceRequest} from '../src/projects/subscriptions/domain/pushReminders.ts';
import {deliver, readTicket, validEndpoint} from '../supabase/functions/jc-manager-reminders/delivery.mjs';

const path = 'https://fcm.googleapis.com/fcm/send/' + 'test-only'.repeat(5);
test('Les envois se limitent aux services prévus, sans redirection', async () => {
  for (const endpoint of [path, 'https://web.push.apple.com/'+'A'.repeat(50),
    'https://updates.push.services.mozilla.com/wpush/v2/'+'X'.repeat(50)]) assert.ok(validEndpoint(endpoint));
  for (const endpoint of [path+'?x',path+'#a',path+'\n',path.replace('https:','http:'),
      path.replace('.com/', '.com.example.invalid/'),path.replace('.com/', '.com@localhost/'),
      path.replace('fcm.googleapis.com','127.0.0.1'),path+'/../admin','file:///dev/null',null]) {
    assert.equal(await deliver(endpoint,{},null,()=>assert.fail()),410);
  }
});
test('Envoi privé sans corps et sans renseignements client', async () => {
  let request;
  const mock = {generateRequestDetails({endpoint},payload,options){
    assert.equal(endpoint,path);assert.equal(payload,null);assert.equal(options.TTL,3600);
    return {headers:{Authorization:'synthetic','Content-Length':'0'}};
  }};
  assert.equal(await deliver(path,{},mock,async (endpoint,options)=>{
    request={endpoint,options};return new Response(null,{status:201});
  }),201);
  assert.equal(request.options.body,undefined);
  assert.equal(request.options.redirect,'error');
  assert.equal(request.options.headers.get('Authorization'),'synthetic');
  assert.equal(await deliver(path,{},mock,()=>Promise.reject(Error('offline'))),503);
});
test('Une requête HTTP sans ticket de planification est ignorée', () => {
  const id=randomUUID();
  const req=(method,token)=>new Request('https://example.invalid',{method,headers:{'x-jc-ticket':token}});
  assert.equal(readTicket(req('POST',id)),id);
  for(const request of [req('GET',id),req('POST',''),req('POST','abc')]) assert.equal(readTicket(request),null);
});
test('Le service worker affiche un message neutre puis ouvre les relances',async()=>{
  const handlers={}; const shown=[]; const urls=[]; let closed=false;
  const self={addEventListener:(key,fn)=>{handlers[key]=fn;},location:{origin:'https://example.invalid'},
    registration:{showNotification:(title,opts)=>{shown.push([title,opts]);return Promise.resolve();}},
    clients:{matchAll:async()=>[],openWindow:async url=>urls.push(url)}};
  vm.runInNewContext(readFileSync('Public/manager/reminders-sw.js','utf8'),{self,URL});
  const event=async(type,props)=>{let task;handlers[type]({...props,waitUntil:p=>{task=p;}});await task;};
  await event('push',{data:{text:()=>'Client privé'}});
  assert.equal(shown.length,1);assert.equal(shown[0][0],'JC Manager');
  assert.doesNotMatch(JSON.stringify(shown),/Client privé/);
  assert.equal(handlers.fetch,undefined);
  await event('notificationclick',{notification:{close(){closed=true;}}});
  assert.ok(closed);assert.deepEqual(urls,['https://example.invalid/manager/#relances']);
});

test('Supplier-only preferences work without implicitly enabling a customer reminder', async () => {
  let params;
  const device={endpoint:path};
  const data={active:true,hour:8,key:'B'+'A'.repeat(86),days:[],start_days:[],supplier_days:[7,1]};
  const client={async rpc(name,body){
    assert.equal(name,'jc_push_device_v3');
    params=body;
    return {data,error:null};
  }};
  const saved=await deviceRequest(client,'save',device,[],8,[],[7,1]);
  assert.deepEqual(params,{p_action:'save',p_endpoint:path,p_days:[],p_hour:8,p_start_days:[],p_supplier_days:[7,1]});
  assert.deepEqual(saved.supplier_days,[7,1]);
  for(const invalid of [null,[],[7,7],[2],[0,3,1,7,0],['1']]){
    await assert.rejects(deviceRequest({rpc:async()=>({data:{...data,supplier_days:invalid}})},'status',device),/invalid/);
  }
});
