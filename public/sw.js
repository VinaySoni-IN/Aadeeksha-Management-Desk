/* Aadeeksha service worker — offline-first app shell, works under any GitHub Pages sub-path */
const VERSION = 'aadeeksha-v45' // Student Hub is a separate read-only page; cross-origin Supabase responses are never cached
const SHELL = ['./', './index.html', './onboarding-banner-v1.png', './manifest.webmanifest', './icon-192-v21.png', './icon-512-v21.png', './icon-maskable-512-v21.png', './apple-touch-icon-v21.png', './student-icon-192-v21.png', './student-icon-512-v21.png', './student-apple-touch-icon-v21.png', './student-notify-badge-96-v2.png', './favicon-cap-32-v1.png', './favicon-cap-128-v1.png', './favicon-cap-v1.ico', './favicon-cap-v1.svg']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// The share sheet posts here (see share_target in the manifest). The payload is parked in the cache and the
// teacher app picks it up once, so a shared contact opens "Add student" already filled in.
const SHARE_PATH = '/share-target'
const SHARED_REQUEST = './__shared'

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith(SHARE_PATH)) {
    e.respondWith(
      (async () => {
        try {
          const form = await req.formData()
          const payload = {
            title: String(form.get('title') || ''),
            text: String(form.get('text') || ''),
            url: String(form.get('url') || ''),
          }
          const cache = await caches.open(VERSION)
          await cache.put(SHARED_REQUEST, new Response(JSON.stringify(payload), { headers: { 'content-type': 'application/json' } }))
        } catch {
          /* A share we cannot read must still open the app rather than fail on a blank page. */
        }
        return Response.redirect(new URL('./?go=shared', self.location.href).href, 303)
      })(),
    )
    return
  }
  if (req.method !== 'GET') return
  // Only same-origin app-shell assets may be cached. Supabase Auth / backup responses carry a
  // teacher-specific Authorization header; caching them could expose one account's data to another.
  if (url.origin !== self.location.origin) return
  // The Student Portal must always read its own live page and config; never serve the Teacher App shell here.
  if (url.pathname.includes('/student-hub/') || url.pathname.endsWith('/student-hub') ||
      url.pathname.includes('/students-hub/') || url.pathname.endsWith('/students-hub')) return

  // Page navigations: network first, fall back to cached shell when offline
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(VERSION).then((c) => c.put('./index.html', copy))
          return res
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./'))),
    )
    return
  }

  // Everything else: stale-while-revalidate
  e.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && (res.status === 200 || res.type === 'opaque')) {
            const copy = res.clone()
            caches.open(VERSION).then((c) => c.put(req, copy))
          }
          return res
        })
        .catch(() => cached)
      return cached || network
    }),
  )
})
