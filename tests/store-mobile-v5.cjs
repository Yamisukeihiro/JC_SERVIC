const assert = require('node:assert/strict');

module.exports = async function checkMobileHome(browser) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const home = page.locator('#accueil');
  const button = (name) => home.getByRole('button', { name, exact: true });
  try {
    await page.goto('http://127.0.0.1:4173/#catalogue');
    await page.waitForFunction(() => {
      const y = document.getElementById('catalogue')?.getBoundingClientRect().top;
      return y >= 55 && y <= 90;
    });
    await page.locator('.store-mobile-bar [href="#accueil"]').click();
    await button('Sélection').waitFor();
    assert.equal(await home.locator('.v5-offer').count(), 6);
    for (const width of [320, 390, 700]) {
      await page.setViewportSize({ width, height: 844 });
      for (const mode of ['Sélection', 'Budget', 'Besoin']) {
        await button(mode).click();
        assert.equal(await button(mode).getAttribute('aria-pressed'), 'true');
        assert.ok(await home.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
      }
    }
    for (const [i, id] of [
      'Netflix',
      'Spotify',
      'ChatGPT',
      'Canva Pro',
      'NordVPN',
      'AirPods / écouteurs',
    ].entries()) {
      await home.locator('.v5-needs button').nth(i).click();
      await button('Découvrir ' + id).waitFor();
      if (i === 1) assert.doesNotMatch(await home.innerText(), /Snapchat/);
      await button('Changer de besoin').click();
    }
    await button('Budget').click();
    for (const [i, limit] of [2000, 3000, 5000, 10000, 15000, 25000].entries()) {
      await home.locator('.v5-budgets button').nth(i).click();
      const prices = await home.locator('.v5-price strong').allTextContents();
      assert.ok(prices.length > 0 && prices.every((p) => Number(p.replace(/\D/g, '')) <= limit));
      await button('Changer de budget').click();
    }
    const input = home.getByRole('searchbox');
    await input.fill('zzzzzzz');
    await home.getByText(/Aucune offre/).waitFor();
    await input.fill('Spotify');
    await button('Découvrir Spotify').waitFor();
    await button('Ouvrir les filtres du catalogue').click();
    await page.locator('#store-categories.is-open').waitFor();
    assert.equal(await page.locator('#catalogue-search').inputValue(), 'Spotify');
    await page.getByRole('button', { name: 'Fermer les filtres' }).click();
    await home.getByRole('link', { name: 'Explorer le catalogue' }).click();
    assert.equal(await page.locator('#catalogue-search').inputValue(), '');
    const catalog = page.locator('#catalogue');
    const compact = catalog.locator('.v5-entry .v5-offer');
    const cards = catalog.locator('.jc-offer-card');
    const checkCards = async () => {
      const unsuitable = await cards.evaluateAll(nodes => nodes.flatMap(card =>
        [...card.querySelectorAll('button')].filter(b => b.offsetHeight < 44 || b.scrollWidth > b.clientWidth + 1)
          .map(b => b.getAttribute('aria-label') || b.innerText)));
      assert.deepEqual(unsuitable, []);
      const chat = cards.filter({hasText:'ChatGPT'}).first();
      assert.match(await chat.innerText(), /Compte partagé/);
      assert.equal(await chat.locator('.store-quick-add').count(), 0);
      const canva = cards.filter({hasText:'Canva Pro'}).first();
      assert.match(await canva.locator('.jc-offer-quote').innerText(), /5\s?000 FCFA\s*\/?\s*1 an/);
      assert.match(await canva.locator('.store-quick-add').innerText(), /Ajouter · 1 an/);
    };
    const checkList = async () => {
      await catalog.getByRole('heading', { name: 'Catalogue', exact: true }).waitFor();
      assert.equal(await compact.count(), 20);
      await checkCards();
      const google = cards.filter({hasText:'Google One'});
      assert.equal(await google.locator('.store-quick-add').count(), 0);
      assert.doesNotMatch(await google.innerText(), /FCFA|[0-9]+ (Go|To)/);
      assert.match(await google.innerText(), /WhatsApp/);
      assert.match(await catalog.getByRole('status').textContent(), /26 offres/);
      assert.equal(await catalog.locator('.store-product-art,.store-product-grid').count(), 0);
      assert.ok(await compact.first().evaluate((node) => node.clientHeight < 110));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    };
    await checkList();
    for (const width of [320, 390, 700]) {
      await page.setViewportSize({ width, height: 844 });
      await page.locator('.store-mobile-bar [href="#catalogue"]').click();
      await checkList();
    }
    await catalog.getByRole('button', { name: 'Streaming', exact: true }).click();
    assert.equal(await compact.count(), 3);
    await catalog.getByRole('button', { name: /Options pour Netflix/ }).click();
    await catalog.getByRole('button', { name: 'Favori', exact: true }).click();
    await catalog.getByRole('button', { name: 'Comparer', exact: true }).click();
    await catalog.getByRole('button', { name: 'Voir le comparatif' }).click();
    await page.getByRole('button', { name: 'Fermer le comparateur' }).click();
    await catalog.getByRole('button', { name: 'Réinitialiser' }).click();
    await catalog.getByRole('button', { name: /Favoris/ }).click();
    assert.equal(await compact.count(), 1);
    assert.match(await compact.innerText(), /Netflix/);
    await catalog.getByRole('button', { name: 'Réinitialiser' }).click();
    await catalog.getByRole('button', { name: 'Filtres', exact: true }).click();
    const filters = page.getByRole('dialog', { name: 'Filtrer les offres' });
    await filters.getByLabel('Budget maximum').selectOption('3000');
    await filters.getByLabel('Trier par').selectOption('price-asc');
    await filters.getByRole('button', { name: 'Voir 6 offres' }).click();
    const prices = (await catalog.locator('.v5-price strong').allTextContents()).map((x) =>
      Number(x.replace(/\D/g, '')),
    );
    assert.ok(
      prices.length > 0 && prices.every((p, i) => p > 0 && p <= 3000 && (!i || p >= prices[i - 1])),
    );
    await page.locator('.store-mobile-bar [href="#catalogue"]').click();
    await checkList();
    await page.setViewportSize({ width: 701, height: 844 });
    await page.locator('.edition-cover').waitFor();
    await catalog.locator('.store-product-grid').waitFor();
    assert.equal(await compact.count(), 0);
    await checkCards();
    assert.equal(await page.locator('.v5-home').count(), 0);
    await page.setViewportSize({ width: 320, height: 640 });
    await button('Sélection').waitFor();
    await page.getByRole('button', { name: 'Renouveler', exact: true }).click();
    const sheet = page.locator('.v5-renew');
    assert.equal(await sheet.getByRole('link').count(), 0);
    assert.doesNotMatch(await sheet.innerText(), /AirPods|Pack Vidéo/);
    await sheet.getByLabel('Service à renouveler').selectOption('netflix');
    await sheet.getByLabel('Durée souhaitée').selectOption({ index: 1 });
    await sheet.getByRole('link').waitFor();
    await sheet.getByLabel('Service à renouveler').selectOption('spotify');
    assert.equal(await sheet.getByRole('link').count(), 0);
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    console.log(
      'V5 mobile • sélection, 6 besoins, 6 budgets, catalogue compact, favoris, comparateur, filtres, rotation et renouvellement OK',
    );
  } finally {
    await page.close();
  }
};
