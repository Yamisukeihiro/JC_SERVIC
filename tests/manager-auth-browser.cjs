const {chromium}=require('playwright');const assert=require('node:assert/strict');
const base='http://127.0.0.1:4174';
const origin='https://iuhepuyfkplgznrqmxyn.supabase.co';
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const viewport of [320,390,768,1440].map(width=>({width,height:900}))){
  const page=await browser.newPage({viewport});const unexpected=[];const errors=[];let logins=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(origin+'/**',async route=>{
   const req=route.request();const url=new URL(req.url());
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'}});
   if(url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password'){
    logins++;return route.fulfill({status:400,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify({code:'invalid_credentials',msg:'Invalid login credentials'})});
   }
   unexpected.push(url.pathname);return route.fulfill({status:500,headers:{'access-control-allow-origin':'*'},body:'Unexpected request'});
  });
  await page.goto(base+'/manager');
  await page.getByRole('heading',{name:'JC Manager',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Gestion opérationnelle'}).count(),0);
  await page.getByLabel('Adresse e-mail').fill('ci-only@example.invalid');
  await page.getByLabel('Mot de passe').fill('ci-only-invalid');
  await page.getByRole('button',{name:'Se connecter'}).click();
  await page.getByRole('alert').waitFor();
  assert.equal(await page.getByLabel('Mot de passe').inputValue(),'');
  assert.equal(logins,1);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('sb-'))),false);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.close();
 }
 console.log('Manager configured: mocked rejected login, no data access, mobile and desktop OK');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
