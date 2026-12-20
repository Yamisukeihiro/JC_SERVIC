const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { navigateModule } = require('./manager-navigation.cjs');
const base = 'http://127.0.0.1:4174';
const project = 'https://iuhepuyfkplgznrqmxyn.supabase.co';
const today = '2026-12-13';
const orders = ['pending', 'confirmed', 'confirmed', 'confirmed'].map((status, i) => ({
  id: 'order-' + i, status, total: 3000, created_at: today, customer_id: 'example',
  jc_customers: { name: 'Client test ' + i, phone: '' },
}));
const settlements = Object.fromEntries(orders.map((o, i) => [o.id, {
  ...o, received: [0, 1000, 3000, 3000][i], refunded: i === 3 ? 500 : 0, paid: i === 2,
}]));
const responses = {
  token: { access_token: 'test-only', refresh_token: 'test', expires_in: 3600, token_type: 'bearer',
    user: { id: 'test', email: 'test@example.invalid' } },
  jc_my_role: 'owner',
  jc_dashboard: { role: 'owner', today, receivedThisMonth: 0, receivedAllTime: 0, pendingCount: 4,
    outstandingConfirmed: 2000, customerCount: 4, activeSubscriptions: 0, dueWithin7Days: 0, expiredCount: 0 },
  jc_commercial_summary: { today, requests: 1, awaiting_payment: 1, paid_orders: 1, to_deliver: 1,
    active_store: 0, active_manual: 1, unverified: 1 },
  jc_dashboard_v2: { today, counts: { total: 2, customers: 2, active: 2, due_soon: 1, expired: 0,
    pending_activation: 0, planned: 0, other: 0 }, upcoming: { within_one_day: 0, within_three_days: 0, within_seven_days: 1 },
    finance: { store_verified: 0, manual_verified: 0, store_allocated: 0, manual_allocated: 0,
      unknown_price_periods: 0, unallocated_periods: 0, manual_refunded: 0, store_refunded: 0, reference_conflicts: 0 } },
  jc_store_conversions: { from_day: '2026-12-07', to_day: today, requests: 6, proofs: 3, paid: 2, subscriptions: 4, activated: 3 },
  jc_subscription_register: { due: 0, expired: 0 }, jc_orders: orders, jc_order_settlements: settlements,
  jc_list_subscriptions_v2: { today, rows:[], count:0 },
  jc_order_items: [], jc_direct_safety_status: { publicEnabled:false }, jc_list_direct_requests: { rows:[], count:0 },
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
      const data = key === 'jc_store_conversions' && req.postDataJSON().p_days === 1
        ? { from_day: today, to_day: today, requests: 0, proofs: 0, paid: 0, subscriptions: 0, activated: 0 }
        : responses[key];
      if (Array.isArray(data)) headers['content-range'] = '*/' + data.length;
      return route.fulfill({headers, json:data});
    });
    await page.goto(base + '/manager/');
    await page.getByLabel('Adresse e-mail').fill('test@example.invalid');
    await page.getByLabel('Mot de passe').fill('test-only-invalid');
    await page.getByRole('button',{name:'Se connecter'}).click();
    const sales = page.locator('.manager-sales-details');
    await sales.waitFor();
    assert.equal(await sales.evaluate(el=>el.open),false);
    assert.equal(await page.locator('.manager-extra').evaluate(el=>el.open),false);
    await sales.locator(':scope > summary').click();
    const summary = page.getByRole('region',{name:'Bilan commercial'});
    await summary.getByText('Abonnements actifs', {exact:true}).waitFor();
    const checkWidths = async name => {
      for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
        await page.setViewportSize({width, height:900});
        if (name === 'overview' && width <= 768) {
          await page.getByRole('heading',{name:'Abonnements',exact:true,level:1}).waitFor();
          assert.equal(new URL(page.url()).hash,'#abonnements');
          assert.equal(await summary.isVisible(),false);
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + width);
      }
    };
    assert.deepEqual(await summary.locator('strong').allTextContents(), ['2','1','1','1']);
    assert.equal(await page.locator('.jc-v2-finance-block').count(), 0);
    const deadlines = page.getByRole('region',{name:'Tableau de bord des abonnements V2'});
    if (await deadlines.count()) {
      const details = deadlines.locator('.jc-v2-urgency-details');
      await details.locator('summary').waitFor();
      assert.equal(await details.evaluate(el => el.open),false);
      assert.equal(await details.locator('.jc-v2-urgency-row').isVisible(),false);
      await details.locator('summary').click();
      assert.equal(await details.locator('.jc-v2-urgency-row').isVisible(),true);
      await details.locator('summary').click();
      assert.ok(await page.evaluate(() => !!(document.querySelector('.jc-v2-dashboard').compareDocumentPosition(document.querySelector('.manager-shortcuts')) & Node.DOCUMENT_POSITION_FOLLOWING)));
    }
    const panel = page.locator('.jc-conversions');
    await panel.locator('summary').click();
    await panel.getByText('33,3 %', {exact: true}).waitFor();
    await panel.getByText('75 %', {exact: true}).waitFor();
    assert.equal(await panel.locator('.jc-audience a[target="_blank"][rel~="noreferrer"]').count(), 2);
    assert.equal(await page.locator('script[src*="umami"]').count(), 0);
    await panel.getByText(/Sans justificatif/).waitFor();
    await panel.getByRole('button', {name:'Aujourd’hui'}).click();
    await panel.getByText(/Aucune demande de paiement direct/).waitFor();
    assert.equal(await panel.locator('meter').count(), 0);
    await checkWidths('overview');
    await navigateModule(page,'Commandes');
    const rows = page.locator('article.jc-orders-cols');
    await rows.first().waitFor();
    assert.equal(await rows.count(), 4);
    assert.equal(await rows.nth(0).getByRole('button',{name:'Confirmer'}).count(),1);
    assert.equal(await rows.nth(1).getByText('Acompte reçu').count(),1);
    assert.equal(await rows.nth(1).getByRole('button',{name:'Annuler'}).count(),0);
    assert.equal(await rows.getByRole('button',{name:'Marquer livrée'}).count(),1);
    assert.equal(await rows.nth(2).getByRole('button',{name:'Marquer livrée'}).count(),1);
    assert.equal(await rows.nth(3).getByRole('button').count(),1);
    await checkWidths('orders');
    await page.setViewportSize({width:390,height:844});
    await navigateModule(page,'Paiements publics archivés');
    await page.getByText('Paiement public suspendu',{exact:true}).waitFor();
    assert.equal(await page.getByText(/Configuration des paiements|Réactiver le paiement public/).count(),0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await navigateModule(page,'Paramètres');
    assert.equal(await page.getByRole('heading',{name:'Outils avancés'}).isVisible(),false);
    assert.equal(await page.getByRole('button',{name:'Historique des opérations',exact:true}).count(),0);
    await page.getByRole('navigation',{name:'Navigation rapide mobile'}).getByRole('button',{name:'Plus',exact:true}).click();
    const menu = page.getByRole('dialog',{name:'Tous les modules JC Manager'});
    await menu.waitFor();
    assert.equal(await menu.getByRole('button',{name:'Activité',exact:true}).count(),0);
    await page.evaluate(() => { location.hash = 'activity'; });
    await page.getByRole('heading',{name:'Abonnements',exact:true,level:1}).waitFor();
    assert.equal(await page.getByText('Journal des opérations',{exact:true}).count(),0);
    assert.deepEqual(errors,[]);
    console.log('Manager commercial • commandes, compteurs et navigation • 7 largeurs OK');
    await require('./store-commerce-browser.cjs')(browser, base, project);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
