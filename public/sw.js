// 석재 단가표 service worker — 앱 셸 오프라인 캐시
// 화면(HTML)은 network-first: 온라인이면 항상 최신 버전, 오프라인이면 캐시로 실행.
// 데이터는 IndexedDB에 있으므로 여기서 다루지 않는다.
const CACHE = 'stone-price-table-v7';
const SHELL = ['./', './index.html', './calc.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // 송금환율 파일은 항상 새로 받음 (캐시 안 함)
  if (new URL(req.url).pathname.endsWith('/fx.json')) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          // 페이지별로 따로 캐시 (calc.html 내용이 index.html 자리에 저장되지 않도록). 해시는 URL에서 빠짐
          const copy = res.clone();
          const isCalc = new URL(req.url).pathname.endsWith('/calc.html');
          if (res.ok) caches.open(CACHE).then((c) => c.put(isCalc ? './calc.html' : './index.html', copy));
          return res;
        })
        .catch(() => {
          const isCalc = new URL(req.url).pathname.endsWith('/calc.html');
          return caches.match(isCalc ? './calc.html' : './index.html').then((r) => r || caches.match('./'));
        })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    }))
  );
});
