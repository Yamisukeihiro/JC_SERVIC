// Runs with the configured CI build. No request may leave the local preview.
const assert = require('node:assert/strict');
const {payload} = require('../dist/catalogue-version.json');

module.exports = async function checkStoreCommerce(browser, base, project) {
  const page = await browser.newPage({
    viewport: {width: 320, height: 640}, isMobile: true, hasTouch: true,
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  const errors = [], attempts = [];
  page.on('pageerror', e => errors.push(e.message));
  const rows = payload.products.map(p => ({
    ...p, availability: 'available', active: true, description: null, logo: null, mime: null,
    formulas: p.prices.map(t => ({label: t.duration, months: null, price: t.unitPrice, active: true})),
  }));
  const product = rows.find(p => p.id === 'chatgpt');
  const promo = {
    productId: product.id, duration: '1 mois', regularPrice: 4000, price: 3000,
    promotionId: '00000000-0000-4000-8000-000000000044',
    promotionName: 'Promotion de test', endsAt: new Date(Date.now() + 600000).toISOString(),
  };
  let offline = false, discounted = true;
  const secondPromo = {...promo, productId:'spotify', regularPrice:2000, price:1500};
  let multiple = false;
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === base) return route.continue();
    if (url.origin !== project) return route.abort();
    const headers = {
      'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const rpc = url.pathname.split('/').pop();
    if (/direct|payment|proof/.test(rpc)) attempts.push(rpc);
    const responses = {
      jc_historical_catalogue_v3: offline ? [] : rows,
      jc_public_manager_offers_v2: [],
      jc_public_promotions_v33: discounted ? (multiple ? [promo, secondPromo] : [promo]) : [],
    };
    if (!(rpc in responses)) return route.abort();
    return route.fulfill({headers, json: responses[rpc]});
  });
  const basket = page.locator('dialog[aria-labelledby="cart-title"]');
  const wa = basket.getByRole('link', {name: 'Continuer sur WhatsApp'});
  const pay = basket.getByRole('button', {name: 'Payer directement', exact: true});
  const open = page.locator('.store-mobile-bar button[aria-label^="Ouvrir le panier"]');
  const close = basket.getByRole('button', {name: 'Fermer le panier'});
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const noOrder = async () => {
    assert.equal(await basket.locator('a[href*="wa.me"]').count(), 0);
    assert.equal(await pay.count(), 0);
    assert.equal(await basket.getByRole('button', {name: 'Vérifier ma demande'}).count(), 0);
  };
  const amount = async () => {
    const link = new URL(await wa.getAttribute('href'));
    assert.equal(link.origin + link.pathname, 'https://wa.me/22660084067');
    return link.searchParams.get('text').match(/TOTAL INDICATIF : ([\s\d]+)FCFA/)[1].replace(/\s/g, '');
  };
  try {
    await page.goto(base + '/');
    await page.setViewportSize({width:1280,height:840});
    const promoLink = page.locator('#accueil a[href="#promotions"]');
    await promoLink.waitFor();
    assert.deepEqual(await page.locator('#contenu > section').evaluateAll(nodes=>nodes.map(n=>n.id)),['accueil','promotions','catalogue','tarifs','commande','faq','contact']);
    assert.equal((await page.locator('#featured-price-chatgpt').innerText()).replace(/\s/g,''),'3000FCFA/mois');
    await promoLink.click();
    await page.waitForURL(url=>url.hash==='#promotions');
    await page.setViewportSize({width:320,height:640});
    // Start the checkout scenario at the storefront, without the desktop anchor.
    await page.goto(base + '/');
    const home = page.locator('#catalogue');
    const promos = home.getByRole('button', {name:'Promos', exact:true});
    await promos.click();
    assert.equal(await home.locator('.v5-offer').count(),1);
    assert.match(await home.locator('.jc-offer-card').innerText(),/−25\s*%/);
    assert.match(await home.locator('.jc-offer-card').innerText(),/Économisez 1\s?000 FCFA/);
    assert.equal(await page.locator('#promotions article').count(),0);
    assert.ok(await home.evaluate(el=>el.scrollWidth <= el.clientWidth + 1));
    multiple = true;
    await refresh();
    await home.locator('.v5-offer').nth(1).waitFor();
    assert.equal(await home.locator('article .jc-offer-promo').count(),2);
    multiple = false;
    await refresh();
    await home.locator('.v5-offer').nth(1).waitFor({state:'detached'});
    const chat = home.locator('[data-brand="chatgpt"]');
    await chat.locator('.jc-offer-action').click();
    assert.equal(await chat.locator('.store-quick-add').count(),1);
    await chat.locator('.store-quick-add').click();
    assert.equal(await amount(), '3000');
    assert.equal(await pay.count(), 0);
    assert.equal(await basket.getByRole('radio').count(),0);
    assert.equal(await basket.locator('input[type=tel],input[type=file]').count(),0);
    assert.doesNotMatch(await basket.innerText(), /Mobile Money|payer directement|justificatif/i);
    const message = new URL(await wa.getAttribute('href')).searchParams.get('text');
    assert.doesNotMatch(message, /paiement|règlement|transfert|téléphone/i);
    await close.click();
    await chat.locator('.jc-offer-action').click();
    await chat.locator('.store-quick-add').filter({hasText:/Voir au panier/}).click();
    assert.equal(await amount(),'3000');
    await basket.getByRole('button', {name:'Vérifier ma demande'}).click();
    await basket.locator('textarea').waitFor();
    assert.equal(await basket.locator('textarea').inputValue(),message);
    promo.endsAt = new Date(Date.now() - 1000).toISOString();
    await refresh();
    const confirm = basket.getByRole('button', {name:'Confirmer les nouveaux tarifs'});
    await confirm.waitFor();
    discounted = false;
    promo.endsAt = new Date(Date.now() + 600000).toISOString();
    assert.equal(await promos.count(), 0);
    assert.equal(await home.locator('.v5-modes button').first().getAttribute('aria-pressed'), 'true');
    await noOrder();
    await close.click();
    await open.click();
    await confirm.waitFor();
    assert.equal(await confirm.count(), 1, 'Fermer puis rouvrir ne vaut pas acceptation du nouveau tarif');
    await confirm.click();
    assert.equal(await amount(), '4000');

    product.availability = 'unavailable';
    await refresh();
    await basket.getByText(/Retirez les articles indisponibles/).waitFor();
    await noOrder();
    product.availability = 'available';
    await refresh();
    await wa.waitFor();
    offline = true;
    await refresh();
    await basket.getByText(/Catalogue actualisé non confirmé/).waitFor();
    await noOrder();
    offline = false;
    await refresh();
    await wa.waitFor();
    assert.equal(await amount(), '4000');
    await page.reload();
    await open.click();
    await wa.waitFor();
    assert.equal(await amount(), '4000');
    assert.equal(await basket.locator('input[type=tel]').count(),0);
    await close.click();
    const renew = page.locator('.v5-renew');
    await page.getByRole('button',{name:'Renouveler',exact:true}).click();
    await renew.getByLabel('Service à renouveler').selectOption(product.id);
    await renew.getByLabel('Durée souhaitée').selectOption({index:1});
    await renew.getByRole('link').waitFor();
    discounted = true;
    await refresh();
    await renew.getByRole('alert').waitFor();
    assert.equal(await renew.getByRole('link').count(),0);
    await renew.getByLabel('Durée souhaitée').selectOption({index:1});
    assert.match(await renew.innerText(),/3.000 FCFA/);
    product.availability = 'unavailable';
    await refresh();
    await renew.getByLabel('Durée souhaitée').waitFor({state:'detached'});
    assert.equal(await renew.getByRole('link').count(),0);
    assert.deepEqual(attempts, []);
    assert.deepEqual(errors, []);
    console.log('Store configuré • WhatsApp, devis, promo, stock, panne, reprise et confidentialité OK');
  } finally {
    await page.close();
  }
};
