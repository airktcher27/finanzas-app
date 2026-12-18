// Service worker: la app abre sin internet.
// Con conexión siempre pide la versión más reciente; sin conexión usa la copia guardada.
const CACHE = 'finanzas-v0.19.1';
const ASSETS = [
  './', './index.html', './css/temas.css', './css/fuentes-sobrio.css', './css/movimiento.css', './js/apariencia.js', './js/movimiento.js',
  './fuentes/plus-jakarta-sans-latin-wght-normal.woff2', './fuentes/plus-jakarta-sans-latin-wght-italic.woff2',
  './fuentes/plus-jakarta-sans-latin-ext-wght-normal.woff2', './fuentes/plus-jakarta-sans-latin-ext-wght-italic.woff2',
  './style.css', './gatitos.css', './app.js', './comun/store.js', './comun/crypto.js', './comun/merge.js',
  './comun/github.js', './comun/sync.js', './comun/errors.js', './money.js', './ledger.js', './defaults.js', './charts.js', './invest.js', './prices.js', './trash.js', './importer.js', './portfolio.js', './simulador.js', './plan.js', './profesion.js', './vista-profesion.js', './bandeja.js', './vista-bandeja.js', './vendor/xlsx.full.min.js',
  './manifest.webmanifest', './icon-192.png', './icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

// Todas tus apps comparten el mismo origen (airktcher27.github.io): solo se borran las cachés viejas de ESTA app.
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k.startsWith('finanzas-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Solo archivos de la propia app; las llamadas a api.github.com van directo a la red.
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Al abrir la app con datos en la dirección (compartir a Finanzas, atajos), la copia se guarda sin ellos.
  const nav = e.request.mode === 'navigate' && url.search;
  const key = nav ? new Request(url.origin + url.pathname) : e.request;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(key, copy));
        }
        return res;
      })
      .catch(() => caches.match(key, { ignoreSearch: !!nav }))
  );
});
