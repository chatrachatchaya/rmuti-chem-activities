/* Service worker: ให้เว็บเปิดได้แม้ออฟไลน์
   - ไฟล์ของเว็บ/ข้อมูล: ลองโหลดจากเน็ตก่อน (ได้ข้อมูลล่าสุดเสมอ) ถ้าไม่ได้ค่อยใช้ที่แคชไว้
   - ฟอนต์: ใช้แคชก่อน แล้วอัปเดตเบื้องหลัง
   ถ้าเพิ่ม/เปลี่ยนไฟล์ในอนาคต ให้เพิ่มเลข VERSION เพื่อล้างแคชเก่า */
const VERSION = 'v1';
const CACHE = `rmuti-chem-${VERSION}`;
const SHELL = [
  './', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest',
  'data/events.json', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('rmuti-chem-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(new Request(req, { cache: 'no-cache' }));
    if (res.ok) cache.put(req, res.clone());
    else {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
    }
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const shell = await cache.match('index.html');
      if (shell) return shell;
    }
    throw err;
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const fresh = fetch(req).then(res => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res; }).catch(() => hit);
  return hit || fresh;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) e.respondWith(networkFirst(req));
  else if (FONT_HOSTS.includes(url.hostname)) e.respondWith(staleWhileRevalidate(req));
});
