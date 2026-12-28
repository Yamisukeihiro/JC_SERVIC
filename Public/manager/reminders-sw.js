// Dedicated to /manager/. Never intercept or cache the private application's requests.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('JC Manager', {
    body: 'Consultez vos rappels d’abonnement dans votre espace privé.',
    icon: '/manager/icon-192.png',
    tag: 'jc-v2-reminders',
    renotify: false,
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = new URL('/manager/#relances', self.location.origin).href;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const current = windows.find(client => client.url === url);
    if (current) {
      current.postMessage('jc-open-reminders');
      return current.focus();
    }
    // Do not navigate away from an unsaved customer form in another window.
    return self.clients.openWindow(url);
  })());
});
