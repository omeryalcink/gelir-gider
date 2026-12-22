// Service worker: bildirimleri gösterir, uygulamayı çevrimdışı da açılabilir tutar.
const CACHE = 'gg-shell-v1'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k)
      await self.clients.claim()
    })(),
  )
})

// Adında sürüm kodu olan dosyalar (assets/) hiç değişmez: önce önbellek, hemen açılır.
// Sayfa ve diğerleri: önce ağ (güncel sürüm gelsin); ağ yoksa ya da 2,5 sn'de cevap vermezse önbellek.
self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  e.respondWith(
    (async () => {
      const cached = async () => (await caches.match(req)) || (req.mode === 'navigate' ? await caches.match(self.registration.scope) : undefined)
      if (url.pathname.includes('/assets/')) {
        const hit = await caches.match(req)
        if (hit) return hit
      }
      const net = fetch(req).then(async (res) => {
        if (res.ok) {
          const copy = res.clone()
          const c = await caches.open(CACHE)
          await c.put(req, copy)
        }
        return res
      })
      // Önbellekten cevap verilse bile yenisi arkada inip saklansın.
      e.waitUntil(net.catch(() => {}))
      const slow = new Promise((r) => setTimeout(r, 2500)).then(cached)
      try {
        return (await Promise.race([net, slow])) || (await net)
      } catch {
        const hit = await cached()
        if (hit) return hit
        throw new Error('offline')
      }
    })(),
  )
})

self.addEventListener('push', (e) => {
  let data = {}
  try {
    data = e.data ? e.data.json() : {}
  } catch {
    data = { title: 'Gelir Gider', body: e.data ? e.data.text() : '' }
  }
  const title = data.title || 'Gelir Gider'
  e.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      tag: data.tag || undefined,
      icon: self.registration.scope + 'icon-192.png',
      badge: self.registration.scope + 'icon-192.png',
      data: { url: data.url || self.registration.scope },
    }),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = (e.notification.data && e.notification.data.url) || self.registration.scope
  e.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const c of all) {
        if ('focus' in c) return c.focus()
      }
      return self.clients.openWindow(url)
    })(),
  )
})
