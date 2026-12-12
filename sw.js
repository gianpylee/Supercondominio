// Service worker: permette di aprire l'app anche senza connessione.
// Quando pubblichi una nuova versione, cambia il numero qui sotto.
const VERSIONE = 'sc-v0.6.0';
const FILE = [
  './', './index.html', './manifest.webmanifest', './app.css',
  './app.js', './db.js', './util.js', './forms.js', './seed.js', './ui.js',
  './contabilita.js', './viste-contabili.js', './scanner.js', './jsqr.js', './viste-quote.js', './viste-bilancio.js', './viste-assemblee.js', './viste-documenti.js', './viste-archivio.js', './sicurezza.js', './esporta.js', './xlsx.mini.min.js',
  './icon-192.png', './icon-512.png', './maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSIONE).then((c) => c.addAll(FILE)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((k) => Promise.all(k.filter((n) => n !== VERSIONE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => { if (e.data === 'attiva') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)),
  );
});
