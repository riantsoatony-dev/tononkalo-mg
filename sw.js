// Changez ce numéro pour forcer une remise en cache complète.
const CACHE = 'tononkalo-v1';
const BASE = new URL('./', self.location).href;
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

// Une réponse redirigée ne peut pas servir une navigation : on la recopie.
const clean = async (res) => res.redirected
  ? new Response(await res.blob(), { status: res.status, headers: res.headers })
  : res;

// Part de la page d'accueil et suit tous les liens pour tout mettre en cache.
async function precache() {
  const cache = await caches.open(CACHE);
  const queue = [BASE, BASE + 'index.html', BASE + 'manifest.webmanifest'];
  const seen = new Set(queue);

  while (queue.length) {
    const url = queue.shift();
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) { console.warn('Introuvable :', url); continue; }
      await cache.put(url, await clean(res.clone()));

      const type = res.headers.get('content-type') || '';
      if (!/html|css/.test(type)) continue;

      const text = (await res.text()).replace(/<!--[\s\S]*?-->/g, '');
      const links = /(?:href|src)\s*=\s*["']([^"']+)["']|url\(\s*["']?([^"')]+)["']?\s*\)/gi;
      for (const m of text.matchAll(links)) {
        const next = new URL((m[1] || m[2]).replace(/&amp;/g, '&'), res.url);
        next.hash = '';
        const wanted = next.href.startsWith(BASE) || FONTS.includes(next.origin);
        // Ignore les « preconnect » qui pointent vers la racine des polices.
        if (!wanted || (FONTS.includes(next.origin) && next.pathname === '/')) continue;
        if (!seen.has(next.href)) { seen.add(next.href); queue.push(next.href); }
      }
    } catch (e) {
      console.warn('Non mis en cache :', url, e);
    }
  }
  if (!(await cache.match(BASE + 'index.html'))) throw new Error('Accueil non mis en cache');
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tononkalo-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isFont = FONTS.includes(url.origin);
  if (!isFont && !req.url.startsWith(BASE)) return;
  e.respondWith(isFont ? cacheFirst(req) : networkFirst(req));
});

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

// En ligne : version à jour. Hors ligne ou réseau trop lent : version en cache.
async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  const lookup = () => cache.match(req, { ignoreSearch: true, ignoreVary: true });
  const network = fetch(req).then(async (res) => {
    if (res.ok && res.status === 200) await cache.put(req, await clean(res.clone()));
    return res;
  });
  network.catch(() => {});
  try {
    const slow = new Promise((resolve) => setTimeout(resolve, 3000));
    return (await Promise.race([network, slow])) || (await lookup()) || (await network);
  } catch (e) {
    const hit = await lookup();
    if (hit) return hit;
    if (req.mode === 'navigate') return Response.redirect(BASE + 'index.html');
    return Response.error();
  }
}
