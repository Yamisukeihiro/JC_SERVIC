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
    await page.goto('http://127.0.0.1:4173/');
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
    await home.getByRole('link', { name: 'Explorer le catalogue' }).click();
    assert.equal(await page.locator('#catalogue-search').inputValue(), '');
    await page.setViewportSize({ width: 701, height: 844 });
    await page.locator('.edition-cover').waitFor();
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
      'V5 mobile • sélection, 6 besoins, 6 budgets, filtres, rotation et renouvellement OK',
    );
  } finally {
    await page.close();
  }
};
