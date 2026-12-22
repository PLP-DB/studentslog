/**
 * sw.js — Service Worker สำหรับ PWA (v4.9.14)
 * ใช้กลยุทธ์ Network-First เพื่อรับอัปเดตทันที + แคชสำรองตอนสัญญาณหลุด
 */
const CACHE_NAME = 'plp-care-v4.9.14';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/app-icon.svg',
  './css/plp-design-system.css',
  './js/plp-ui-core.js',
  './js/firebase-core.js',
  './js/shared-utils.js',
  './js/sandbox-mode.js',
  './js/user-manuals.js',
  './js/role-dorm.js',
  './js/role-duty.js',
  './js/role-homeroom.js',
  './js/role-nurse.js',
  './js/role-gov.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // ไม่แคช API ภายนอก (Firebase / Google Apps Script)
  if (
    url.hostname.includes('firestore.googleapis.com') ||
    url.hostname.includes('identitytoolkit.googleapis.com') ||
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('script.googleusercontent.com')
  ) {
    return;
  }

  // Network-First สำหรับไฟล์แอปในโดเมนเดียวกัน เพื่อให้ได้โค้ดล่าสุดเสมอ
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true })
            .then((cached) => cached || caches.match('./index.html', { ignoreSearch: true }))
        )
    );
  }
});