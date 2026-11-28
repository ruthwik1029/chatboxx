/* LOOP CHAT Service Worker — Web Push & Notification Routing */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {
    title: 'LOOP CHAT',
    body: 'New message received',
    conversationId: null,
    tag: 'loopchat-general',
  };

  try {
    const parsed = event.data.json();
    payload = {
      title: typeof parsed.title === 'string' && parsed.title ? parsed.title : 'LOOP CHAT',
      body: typeof parsed.body === 'string' && parsed.body ? parsed.body : 'New message received',
      conversationId: typeof parsed.conversationId === 'string' ? parsed.conversationId : null,
      tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : 'loopchat-general',
    };
  } catch {
    // Fallback to safe minimal defaults
  }

  const targetUrl = payload.conversationId ? `/chat/${payload.conversationId}` : '/chat';

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      renotify: true,
      data: {
        conversationId: payload.conversationId,
        url: targetUrl,
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  const targetUrl = typeof data.url === 'string' ? data.url : '/chat';
  const conversationId = typeof data.conversationId === 'string' ? data.conversationId : null;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({
            type: 'NAVIGATE_CONVERSATION',
            conversationId,
            url: targetUrl,
          });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

