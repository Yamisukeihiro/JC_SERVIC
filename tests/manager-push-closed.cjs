// Real service worker and Notification API in an isolated Chrome profile.
// The push event is injected by Chromium on localhost. No provider or device is contacted.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');

const origin = 'http://127.0.0.1:4173';
(async () => {
  // Use a disposable regular profile. Chromium's off-the-record notification
  // storage is not the persistent backend used by the installed application.
  const context = await chromium.launchPersistentContext('', {
    channel: 'chrome', headless: true, args: ['--disable-features=NativeNotifications'],
  });
  try {
    await context.grantPermissions(['notifications'], {origin});
    await context.route('**/*', route =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const observer = context.pages()[0] ?? await context.newPage();
    // The observer must be a live document on the same origin, outside /manager/.
    await observer.route(origin + '/notification-check', route =>
      route.fulfill({contentType: 'text/html', body: '<!doctype html><title>Observer</title>'}));
    await observer.goto(origin + '/notification-check');
    const cdp = await context.newCDPSession(observer);
    const ids = new Map();
    const errors = [];
    cdp.on('ServiceWorker.workerErrorReported', ({errorMessage}) => errors.push(errorMessage.errorMessage));
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({registrations}) => {
      for (const registration of registrations) ids.set(registration.scopeURL, registration.registrationId);
    });
    await cdp.send('ServiceWorker.enable');

    const manager = await context.newPage();
    await manager.goto(origin + '/manager/');
    const scope = await manager.evaluate(async () => {
      if (Notification.permission !== 'granted') throw Error('Notification permission missing in test profile');
      const registration = await navigator.serviceWorker.register('/manager/reminders-sw.js', {scope: '/manager/'});
      await navigator.serviceWorker.ready;
      return registration.scope;
    });
    assert.equal(scope, origin + '/manager/');
    // 'ready' may resolve while clients.claim() is still activating. Wait for
    // this page to be controlled before closing the only scoped window.
    await manager.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated',
      null, {timeout: 15000});
    await manager.close();
    assert.ok(context.pages().every(page => !page.url().startsWith(scope)));
    await observer.bringToFront();
    const before = await observer.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration('/manager/');
      return [reg?.active?.state, Notification.permission, (await reg.getNotifications()).length];
    });
    assert.deepEqual(before, ['activated', 'granted', 0]);
    const registrationId = ids.get(scope);
    assert.ok(registrationId);
    await cdp.send('ServiceWorker.deliverPushMessage', {origin, registrationId, data: 'private-test-only'});
    // Poll resolved results. Playwright 1.58 treats an async predicate's
    // pending Promise as truthy even if that first check later resolves false.
    const notices = await observer.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration('/manager/');
      const deadline = performance.now() + 10000;
      do {
        const rows = await reg.getNotifications();
        if (rows.length) return rows.map(row => [row.title, row.body, row.tag]);
        await new Promise(resolve => setTimeout(resolve, 25));
      } while (performance.now() < deadline);
      return [];
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(notices, [['JC Manager', 'Consultez vos rappels d’abonnement dans votre espace privé.', 'jc-v2-reminders']]);
    assert.ok(context.pages().every(page => !page.url().startsWith(scope)));
    console.log('JC Manager fermé : notification privée vérifiée dans Chrome sur événement simulé.');
  } finally {
    await context.close();
  }
})().catch(error => {console.error(error);process.exitCode = 1;});
