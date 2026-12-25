/**
 * sw.js — Service Worker สำหรับ PWA (v4.9.26)
 * ใช้กลยุทธ์ Network-First (cache: 'no-cache') รับอัปเดตทันที + แคชสำรองตอนเข้าจุดอับสัญญาณ
 * แก้ไข: ไม่ส่ง index.html แทนไฟล์ .js และไม่ดักคำขอ Auth / API ภายนอก
 */
const CACHE_NAME = 'plp-care-v4.9.26';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/app-icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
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
  './js/role-gov.js',
  './js/role-admin.js',
  './js/admin-sheet-sync.js',
  './js/admin-excel-import.js',
  './js/admin-maintenance.js'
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

  // ไม่แคช API ภายนอก และไม่ดักหน้า Login / Auth ของ Firebase & Google
  if (
    url.pathname.startsWith('/__/auth/') ||
    url.hostname.includes('firestore.googleapis.com') ||
    url.hostname.includes('identitytoolkit.googleapis.com') ||
    url.hostname.includes('securetoken.googleapis.com') ||
    url.hostname.includes('accounts.google.com') ||
    url.hostname.includes('apis.google.com') ||
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('script.googleusercontent.com')
  ) {
    return;
  }

  // Network-First พร้อมบังคับตรวจไฟล์ใหม่ (cache: 'no-cache') เพื่อไม่ให้โค้ดค้างข้ามเวอร์ชัน
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            // ส่งหน้า index.html สำรองเฉพาะตอนเปิดหน้าเว็บ (navigate) เท่านั้น ห้ามส่งแทนไฟล์ .js/.css
            if (req.mode === 'navigate') {
              return caches.match('./index.html', { ignoreSearch: true });
            }
            return new Response('Offline', { status: 503, statusText: 'Offline' });
          })
        )
    );
  }
});
