// Copie hors ligne de l'application « pilote » (portée : /pilote/ seulement, le jeu n'est pas concerné).
// La page : réseau d'abord (3 s au plus), sinon la copie. Les fichiers /assets/ ont un nom unique : copie d'abord.
const CACHE = 'pilote-v1';
// L'en-tête Vary du serveur ne doit pas faire ignorer la copie.
const ANY = { ignoreVary: true };

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const store = async (key, response) => {
  if (response.ok) await (await caches.open(CACHE)).put(key, response);
};

// Liste des fichiers réellement utilisés par la page : on garde ceux-là, on oublie les anciens.
self.addEventListener('message', (e) => {
  const { page, files } = e.data ?? {};
  if (!page || !Array.isArray(files)) return;
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const wanted = new Set([page, ...files]);
      for (const url of wanted) {
        if (!(await cache.match(url, ANY))) await fetch(url).then((r) => store(url, r)).catch(() => {});
      }
      for (const key of await cache.keys()) if (!wanted.has(key.url)) await cache.delete(key);
    })(),
  );
});

async function page(request) {
  const key = new URL('./', self.registration.scope).href;
  const copy = await caches.match(key, ANY);
  try {
    const response = await fetch(request, copy ? { signal: AbortSignal.timeout(3000) } : {});
    if (!response.ok && copy) return copy;
    await store(key, response.clone());
    return response;
  } catch (error) {
    if (copy) return copy;
    throw error;
  }
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (e.request.mode === 'navigate') e.respondWith(page(e.request));
  else
    e.respondWith(
      caches.match(e.request, ANY).then(
        (copy) =>
          copy ??
          fetch(e.request).then((r) => {
            const keep = r.clone();
            e.waitUntil(store(e.request, keep));
            return r;
          }),
      ),
    );
});
