/* Pop-up notifications only. This worker keeps no copies of pages or files, so the site is always up to date. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data.json();
  } catch {
    /* shown with the plain text below */
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // Looking at the site right now: the page shows its own card instead of a second pop-up.
      if (data.tag !== 'welcome' && windows.some((w) => w.focused)) {
        windows.forEach((w) => w.postMessage('new-alerts'));
        return;
      }
      await self.registration.showNotification(data.title || 'Opportunity Radar', {
        body: data.body || 'You have new alerts.',
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        tag: data.tag || 'alert',
        renotify: true,
        data: { url: data.url || '/app/notifications' },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/app/notifications', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of windows) {
        try {
          await w.navigate(url.href);
          return void (await w.focus());
        } catch {
          /* that tab cannot be moved: try the next one */
        }
      }
      await self.clients.openWindow(url.href);
    })(),
  );
});
