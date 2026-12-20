const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { navigateModule } = require('./manager-navigation.cjs');
const base = 'http://127.0.0.1:4174';
const project = 'https://iuhepuyfkplgznrqmxyn.supabase.co';
const today = '2026-12-13';
const responses = {
  token: { access_token: 'test-only', refresh_token: 'test', expires_in: 3600, token_type: 'bearer',
    user: { id: 'test', email: 'test@example.invalid' } },
  jc_my_role: 'owner',
  // Any call to the old sales dashboard must fail this browser test.
  jc_dashboard_v2: { today, counts: { total: 2, customers: 2, active: 2, due_soon: 1, expired: 0,
    pending_activation: 0, planned: 0, other: 0 }, upcoming: { within_one_day: 0, within_three_days: 0, within_seven_days: 1 },
    finance: { store_verified: 0, manual_verified: 0, store_allocated: 0, manual_allocated: 0,
      unknown_price_periods: 0, unallocated_periods: 0, manual_refunded: 0, store_refunded: 0, reference_conflicts: 0 } },
  jc_subscription_register: { due: 0, expired: 0, rows: [], count:0, today },
  jc_list_subscriptions_v2: { today, rows:[], count:0 },
  jc_prices: [], jc_products: [], jc_customers: [], jc_subscriptions: [],
};
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin === base) return route.continue();
      if (url.origin !== project) return route.abort();
      const headers = { 'access-control-allow-origin':'*', 'access-control-allow-headers':'*',
        'access-control-allow-methods':'GET,POST,OPTIONS', 'access-control-expose-headers':'content-range' };
      if (req.method() === 'OPTIONS') return route.fulfill({status:204, headers});
      const key = url.pathname.split('/').pop();
      if (!Object.hasOwn(responses, key)) { errors.push(key); return route.abort(); }
      const data = responses[key];
      if (Array.isArray(data)) headers['content-range'] = '*/' + data.length;
      return route.fulfill({headers, json:data});
    });
    await page.goto(base + '/manager/');
    await page.getByLabel('Adresse e-mail').fill('test@example.invalid');
    await page.getByLabel('Mot de passe').fill('test-only-invalid');
    await page.getByRole('button',{name:'Se connecter'}).click();
    const nav = page.getByRole('navigation',{name:'Modules administratifs'});
    await page.getByRole('heading',{level:1,name:'Échéances'}).waitFor();
    assert.equal(await nav.locator('.manager-extra').evaluate(el=>el.open),true);
    assert.deepEqual(await nav.getByRole('button').allTextContents(),['Abonnements','Clients','Échéances','Catalogue','Promotions','Paramètres']);
    assert.deepEqual(await nav.locator('.manager-extra').getByRole('button').allTextContents(),['Catalogue','Promotions','Paramètres']);
    await nav.locator('summary').click();
    assert.deepEqual(await nav.getByRole('button').allTextContents(),['Abonnements','Clients','Échéances']);
    const noPayments = async () => {
      assert.doesNotMatch(await page.locator('main').innerText(), /paiement|vente|facture|justificatif|règlement|encaissement|solde|finance/i);
      assert.equal(await page.locator('.jc-v2-finance-block,.jc-conversions,.jc-commercial').count(),0);
    };
    await noPayments();
    const dashboard = page.locator('.jc-v2-dashboard');
    if(await dashboard.count()){
      const details = dashboard.locator('.jc-v2-urgency-details');
      await details.locator('summary').waitFor();
      assert.equal(await details.evaluate(el => el.open),false);
      await details.locator('summary').click();
      assert.equal(await details.locator('.jc-v2-urgency-row').isVisible(),true);
      await details.locator('summary').click();
    }
    for(const route of ['direct-payments','commandes','paiements','finance','automation']){
      await page.goto(base+'/manager/#'+route);
      await page.getByRole('heading',{level:1,name:'Échéances'}).waitFor();
      await noPayments();
    }
    for (const width of [320,375,390,430,768,1024,1440]){
      await page.setViewportSize({width,height:900});
      await page.getByRole('heading',{name:'Abonnements',level:1}).waitFor();
      assert.equal(new URL(page.url()).hash,'#abonnements');
      await noPayments();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+width);
    }
    const register = page.locator('.jc-v2-register');
    if (await register.count()) {
      assert.equal(await page.locator('.jc-register-sources').count(),0);
      await register.getByText('Aucun abonnement dans cette sélection.').waitFor();
      assert.equal(await register.getByRole('button',{name:'Nouvel abonnement',exact:true}).count(),1);
      assert.equal(await register.locator('.jc-pagination-bar').count(),0);
    }
    await navigateModule(page,'Clients');
    await page.getByRole('heading',{name:'Clients',level:1}).waitFor();
    await page.getByText('Aucun client enregistré.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Nouveau client',exact:true}).count(),1);
    assert.equal(await page.getByRole('button',{name:'Page suivante',exact:true}).count(),0);
    await noPayments();
    await page.setViewportSize({width:390,height:844});
    await navigateModule(page,'Paramètres');
    assert.equal(await page.getByRole('heading',{name:'Outils avancés'}).isVisible(),false);
    assert.equal(await page.getByRole('button',{name:'Historique des opérations',exact:true}).count(),0);
    assert.equal(await page.locator('.jc-audience a[target="_blank"][rel~="noopener"][rel~="noreferrer"]').count(),2);
    assert.equal(await page.locator('script[src*="umami"]').count(),0);
    await noPayments();
    await page.getByRole('navigation',{name:'Navigation rapide mobile'}).getByRole('button',{name:'Plus',exact:true}).click();
    const menu = page.getByRole('dialog',{name:'Tous les modules JC Manager'});
    await menu.waitFor();
    assert.equal(await menu.getByRole('button',{name:/Activité|Finance|Paiement|Règlement|Justificatif|Commandes/}).count(),0);
    for(const label of ['Promotions','Catalogue','Paramètres']) assert.equal(await menu.getByRole('button',{name:label,exact:true}).count(),1);
    await page.evaluate(() => { location.hash = 'activity'; });
    await page.getByRole('heading',{name:'Abonnements',exact:true,level:1}).waitFor();
    assert.equal(await page.getByText('Journal des opérations',{exact:true}).count(),0);
    assert.deepEqual(errors,[]);
    console.log('Manager • suivi des abonnements et navigation sans paiements • 7 largeurs OK');
    await require('./store-commerce-browser.cjs')(browser, base, project);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
