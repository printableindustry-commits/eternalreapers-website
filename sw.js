'use strict';
// Service worker de l'appli installable (Eternal Reapers V2). Portée : le dossier eternalreapers-v2/ seulement (jamais la V1).
// Règles :
//  - pages, scripts et feuilles : toujours le réseau (jamais une vieille version après une mise à jour) ;
//    sans connexion, une page « Pas de connexion » remplace la page demandée ;
//  - api.php, upload.php, capture.php, mcp.php, cron.php et toute requête autre que GET : jamais interceptés ni mis en cache ;
//  - seuls les icônes et la page hors ligne (avec ses jetons de couleur) sont gardés en cache (cache versionné, anciens caches supprimés).
const VERSION = 'er2-pwa-4';
const OFFLINE = 'offline.html';
const OFFLINE_CSS = 'tokens.css?offline=1'; // jetons de couleur de la page hors ligne (seulement pour elle)
const PRECACHE = [OFFLINE, OFFLINE_CSS, 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon-180.png', 'icons/emblem-400.png'];
const NEVER = /\.php$/i; // api.php, upload.php, capture.php, mcp.php, cron.php : tout fichier PHP passe sans le service worker
const STATIC = /\/(icons\/[\w.-]+\.png|fonts\/[\w.-]+\.(ttf|woff2?))$/i;
const BASE = new URL('./', self.location).pathname;

self.addEventListener('install', e => {
  // La page hors ligne est indispensable ; une icône manquante ne doit jamais empêcher le service worker de s'installer
  e.waitUntil(caches.open(VERSION)
    .then(c => c.add(new Request(OFFLINE, { cache: 'reload' }))
      .then(() => Promise.allSettled(PRECACHE.filter(u => u !== OFFLINE).map(u => c.add(new Request(u, { cache: 'reload' }))))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('er2-pwa-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                       // POST & co : le navigateur s'en charge, rien n'est gardé
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;        // polices Google, etc.
  if (!url.pathname.startsWith(BASE)) return;             // hors du dossier V2 (la V1 n'est jamais touchée)
  if (NEVER.test(url.pathname)) return;                   // API et points d'entrée PHP : jamais de cache
  if (url.pathname === BASE + 'tokens.css' && url.search === '?offline=1') { // feuille de la page hors ligne
    e.respondWith(caches.match(OFFLINE_CSS).then(hit => hit || fetch(req)));
    return;
  }
  if (STATIC.test(url.pathname)) {                        // icônes et police : cache d'abord (la clé ignore ?v=)
    e.respondWith(caches.open(VERSION).then(c => c.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
      if (res.ok && res.type === 'basic') c.put(url.pathname, res.clone());
      return res;
    }))));
    return;
  }
  if (req.mode === 'navigate') {                          // pages : réseau, puis page hors ligne
    e.respondWith(fetch(req, { cache: 'no-cache' }).catch(() => caches.match(OFFLINE, { ignoreSearch: true }).then(r => r || new Response('Pas de connexion', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))));
  }
  // Scripts, feuilles de style et le reste : réseau seulement (pas d'interception)
});
