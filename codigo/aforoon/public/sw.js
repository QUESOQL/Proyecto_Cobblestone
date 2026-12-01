/*
 * AforoON · service worker de la app instalable y del terminal de recepción (fase 6).
 * Guarda lo necesario para que /recepcion y las páginas del socio abran con mala señal: la
 * última copia de cada página y los archivos estáticos de Next (que traen su huella en el
 * nombre y no cambian). Las páginas no traen datos personales: los carga el navegador.
 * Lo demás, incluido Supabase, pasa directo a la red. Lo registra AppInstalable
 * (src/components/instalar-app.tsx) en toda la app.
 */

const CACHE = "aforoon-recepcion-v1";
const ESPERA_PAGINA_MS = 4000;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add("/recepcion")).catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((claves) => Promise.all(claves.filter((k) => k.startsWith("aforoon-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Páginas que se guardan (sin la consulta: ?demo=1 y la normal comparten copia). */
const PAGINAS = ["/recepcion", "/inicio", "/credencial", "/reservar", "/maquinas", "/capacitaciones"];

/** La página: primero la red (con un tope de espera) y, si no hay, la copia guardada. */
async function pagina(req, ruta) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((_, rechazar) => setTimeout(() => rechazar(new Error("sin red")), ESPERA_PAGINA_MS)),
    ]);
    if (res.ok && !res.redirected) await cache.put(ruta, res.clone());
    return res;
  } catch {
    const guardada = await cache.match(ruta);
    if (guardada) return guardada;
    throw new Error("sin red y sin copia de la página");
  }
}

/** Archivos estáticos con huella: si ya están guardados, no se piden de nuevo. */
async function estatico(req) {
  const cache = await caches.open(CACHE);
  const guardado = await cache.match(req);
  if (guardado) return guardado;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

/** Íconos y otros archivos públicos: lo guardado de inmediato y se actualiza por detrás. */
async function publico(req) {
  const cache = await caches.open(CACHE);
  const guardado = await cache.match(req);
  const red = fetch(req)
    .then((res) => {
      if (res.ok) void cache.put(req, res.clone());
      return res;
    })
    .catch(() => guardado);
  return guardado ?? red;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate" && PAGINAS.includes(url.pathname)) return e.respondWith(pagina(req, url.pathname));
  if (url.pathname.startsWith("/_next/static/")) return e.respondWith(estatico(req));
  if (url.pathname.startsWith("/icons/") || url.pathname === "/favicon.ico" || url.pathname.endsWith(".webmanifest")) {
    return e.respondWith(publico(req));
  }
});
