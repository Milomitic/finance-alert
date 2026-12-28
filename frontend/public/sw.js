/* Finance-Alert service worker — NETWORK-FIRST.
 *
 * Deliberately network-first: it always tries the network and only falls back
 * to cache when OFFLINE — or when the server answers 5xx, which is what the
 * ingress does for about a minute during every release: a 503 is a RESPONSE, so
 * `catch` never saw it and the browser showed the proxy's bare error page. This
 * makes the app installable + usable offline WITHOUT the classic
 * stale-hashed-bundle trap — when online, a fresh deploy is always served
 * immediately. It never touches /api (dynamic + authed).
 */
const CACHE = "fa-runtime-v2";

/** The one key the app shell is stored under, whatever page it came from. Stored
 *  per page, a tab visited weeks ago would come back during a release with the
 *  bundle of weeks ago. */
const SHELL = "/";

/** Nothing cached yet (first visit during a release): a page that retries by
 *  itself, with no script and no asset to load. */
const RETRY_PAGE =
  '<!doctype html><html lang="it"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<meta http-equiv="refresh" content="5"><title>Finance Alert</title></head>' +
  '<body style="font-family:system-ui,sans-serif;margin:20vh auto;max-width:28rem;padding:0 1rem">' +
  "<h1>Il server non risponde</h1>" +
  "<p>Può essere un aggiornamento in corso. La pagina riprova da sola fra pochi secondi.</p>" +
  "</body></html>";

async function fallback(req, failed) {
  const cached = await caches.match(req.mode === "navigate" ? SHELL : req);
  if (cached) return cached;
  if (req.mode === "navigate") {
    return new Response(RETRY_PAGE, {
      status: 503,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return failed || Response.error();
}

/** Keep the latest shell. Only the app's own page: any other HTML served by this
 *  origin would otherwise take the app's place. */
async function saveShell(res) {
  const html = await res.clone().text();
  if (!html.includes('id="root"')) return;
  await (await caches.open(CACHE)).put(SHELL, res);
}

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Only same-origin, non-API GETs. Everything else uses the default handling.
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  const cacheable = req.mode === "navigate" || url.pathname.startsWith("/assets/");
  event.respondWith(
    fetch(req).then(
      (res) => {
        // Cache the app shell + hashed static assets for offline use.
        if (res.ok && cacheable) {
          const copy = res.clone();
          if (req.mode === "navigate") event.waitUntil(saveShell(copy));
          else caches.open(CACHE).then((c) => c.put(req, copy));
        }
        // Only 5xx: a 404 on a chunk is a NEW release and must reach the page.
        if (res.status >= 500 && cacheable) return fallback(req, res);
        return res;
      },
      () => fallback(req, null),
    ),
  );
});
