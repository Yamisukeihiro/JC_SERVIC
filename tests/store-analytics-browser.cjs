// Serve the compiled public app from disk. No request goes to Umami, WhatsApp or Supabase.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve('dist');
const policy = require('../vercel.json').headers.find(rule => rule.source === '/(.*)')
  .headers.find(h => h.key.toLowerCase() === 'content-security-policy').value;
const collector = 'https://gateway.umami.is/api/send';

(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
    const errors = [];
    const received = [];
    let loads = 0;
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      // Exercise the browser's real connect-src policy, keeping the collector offline.
      if (url.href === collector) {
        const request = route.request();
        if (request.method() === 'POST') received.push(request.postDataJSON());
        return route.fulfill({json:{},headers:{
          'access-control-allow-origin':'https://jcservic.vercel.app',
          'access-control-allow-headers':'content-type,x-umami-website-id',
        }});
      }
      if (url.href === 'https://cloud.umami.is/script.js') {
        loads++;
        return route.fulfill({contentType:'application/javascript', body:`
          const script = document.currentScript;
          const filter = window[script.dataset.beforeSend];
          window.events = [];
          window.deliveries = [];
          window.umami = {track(name,data) {
            const clean = filter('event',{url:location.href, referrer:document.referrer, name, data});
            if (!clean) return;
            window.events.push(clean);
            window.deliveries.push(fetch('${collector}', {
              method:'POST',
              headers:{'content-type':'application/json','x-umami-website-id':script.dataset.websiteId},
              body:JSON.stringify({type:'event',payload:clean}),
            }));
          }};
          window.umami.track();
        `});
      }
      if (!['jcservic.vercel.app','preview.example.invalid'].includes(url.hostname)) return route.abort();
      const file = path.resolve(root, '.'+url.pathname+(url.pathname.endsWith('/')?'index.html':''));
      if (!file.startsWith(root+path.sep) || !fs.existsSync(file)) return route.abort();
      return route.fulfill({path:file,headers:{'content-security-policy':policy}});
    });
    await page.addInitScript(() => {
      document.addEventListener('click', e => {
        if (e.target.closest?.('a[href*="wa.me"]')) e.preventDefault();
      }, true);
    });
    const base = 'https://jcservic.vercel.app';
    await page.goto(base+'/?source=private#accueil');
    await page.waitForFunction(() => window.events?.length);
    const click = selector => page.locator(selector).first().evaluate(a => a.click());
    for (const label of ['Univers','Budget','Budget','Besoin','Budget','Univers']) {
      await page.locator('#catalogue').getByRole('button',{name:label, exact:true}).click();
    }
    await click('#faq button');
    await click('#faq button');
    await page.getByRole('button',{name:'Renouveler',exact:true}).click();
    const renew = page.getByRole('dialog',{name:'Renouveler un abonnement'});
    await renew.getByLabel('Service à renouveler').selectOption('netflix');
    await renew.getByLabel('Durée souhaitée').selectOption({index:2});
    const url = new URL(await renew.getByRole('link').getAttribute('href'));
    assert.equal(url.hostname,'wa.me');
    assert.match(url.searchParams.get('text'),/renouveler.*Netflix.*3 mois.*8.550 FCFA/);
    await click('dialog a[href*="wa.me"]');
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Menu principal'}).click();
    await click('#store-mobile-menu a[href*="wa.me"]');
    await click('header a[href*="wa.me"]');
    await click('footer a[href*="wa.me"]');
    await click('#commande a[href*="wa.me"]');
    await click('#contact a[href*="wa.me"]');
    await page.getByRole('link', {name: 'Explorer le catalogue', exact: true}).click();
    await page.waitForURL(url => url.hash === '#catalogue');
    await click('footer a[href="#catalogue"]');
    await click('.store-mobile-bar a[href="#catalogue"]');
    await page.getByRole('navigation',{name:'Navigation rapide'}).getByRole('button',{name:/Ouvrir le panier/}).click();
    await page.getByRole('link',{name:'Découvrir le catalogue',exact:true}).click();
    await page.setViewportSize({width:1280,height:860});
    const budgets = page.locator('#accueil').getByRole('group', {name:'Budgets'});
    await budgets.waitFor({state:'visible'});
    await budgets.getByRole('button').first().click();
    await click('.edition-featured button');
    const events = await page.evaluate(async () => {
      await Promise.all(window.deliveries);
      return window.events;
    });
    assert.equal(received.length, events.length);
    const dataFor = name => events.filter(e=>e.name===name).map(e=>e.data);
    assert.deepEqual(dataFor('select_mobile_mode'), ['budget','need','budget','selection'].map(mode=>({mode})));
    assert.deepEqual(dataFor('expand_faq'), [{faq_id:'faq-1'}]);
    assert.deepEqual(dataFor('open_renewal_modal'), [{source:'mobile_bar'}]);
    assert.deepEqual(dataFor('click_hero_featured'), [{offer_id:'netflix'}]);
    assert.equal(received.filter(e => e.payload.name === 'view_catalogue' && e.payload.data.source === 'hero').length, 1);
    assert.deepEqual(events.filter(e=>e.name==='view_catalogue').map(e=>e.data), [
      {source:'hero'}, {source:'footer'}, {source:'navigation'}, {source:'empty_cart'}, {source:'budget'},
    ]);
    assert.equal(events[0].url, '/');
    const contacts = events.filter(e => e.name==='open_whatsapp_contact');
    assert.deepEqual(contacts.map(e => e.data.source), ['mobile_bar','mobile_menu','header','footer','order_guide','contact_direct']);
    for (const e of contacts) assert.deepEqual(Object.keys(e.data),['source']);
    assert.doesNotMatch(JSON.stringify(events), /private|wa\.me|\+226|Bonjour/);
    for (const url of [base+'/manager/',base+'/?paiement=1',base+'/#identite','https://preview.example.invalid/']) {
      await page.goto(url);
      await page.locator('#root > *').first().waitFor({state:'attached'});
      await page.waitForLoadState('networkidle');
      assert.equal(await page.locator('[data-jc-analytics]').count(),0);
    }
    assert.equal(loads,1);
    assert.deepEqual(errors,[]);
    console.log('Store • cinq accès catalogue, six contacts, URL épurée, pages privées et aperçu exclus');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
