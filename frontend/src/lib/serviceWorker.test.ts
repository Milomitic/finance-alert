import { describe, expect, it, vi } from "vitest";

import sorgente from "../../public/sw.js?raw";

/** Il service worker vero, eseguito con una rete e una cache finte. */
function avvia(rete: () => Promise<Response>, inCache: Record<string, string> = {}) {
  const ascoltatori: Record<string, (e: unknown) => void> = {};
  const messi: string[] = [];
  const chiave = (r: string | { url: string }) =>
    typeof r === "string" ? r : new URL(r.url).pathname;
  const caches = {
    match: async (r: string | { url: string }) =>
      chiave(r) in inCache ? new Response(inCache[chiave(r)]) : undefined,
    open: async () => ({
      put: async (r: string | { url: string }, risposta: Response) => {
        messi.push(chiave(r));
        inCache[chiave(r)] = await risposta.text();
      },
    }),
    keys: async () => [],
  };
  const self = {
    addEventListener: (tipo: string, f: (e: unknown) => void) => { ascoltatori[tipo] = f; },
    skipWaiting: vi.fn(),
    location: { origin: "https://app.test" },
  };
  new Function("self", "caches", "fetch", sorgente)(self, caches, rete);
  const chiedi = async (percorso: string, mode = "navigate"): Promise<Response | "non gestita"> => {
    let risposta: Promise<Response> | null = null;
    const attese: Promise<unknown>[] = [];
    ascoltatori.fetch({
      request: { method: "GET", mode, url: `https://app.test${percorso}` },
      respondWith: (p: Promise<Response>) => { risposta = p; },
      waitUntil: (p: Promise<unknown>) => void attese.push(p),
    });
    if (!risposta) return "non gestita";
    const r = await (risposta as Promise<Response>);
    await Promise.all(attese);
    return r;
  };
  return { chiedi, messi };
}

const testo = async (r: Response | "non gestita") => (r === "non gestita" ? r : r.text());
const da = (status: number, corpo = "dal server") => async () => new Response(corpo, { status });
const guscio = (versione: string) => `<div id="root"></div>${versione}`;

describe("service worker durante un rilascio (503 dall'ingress)", () => {
  it("una pagina vista settimane fa si apre con l'ULTIMO guscio, non col suo", async () => {
    // Il guscio porta il nome del bundle: quello vecchio riaprirebbe un'app di
    // settimane fa contro le API di oggi.
    let risposta = da(200, guscio("V1"));
    const { chiedi } = avvia(() => risposta());
    await chiedi("/stocks/AAPL");
    risposta = da(200, guscio("V9"));
    await chiedi("/");
    risposta = da(503);
    expect(await testo(await chiedi("/stocks/AAPL"))).toBe(guscio("V9"));
    // E una pagina interna aggiorna il guscio di tutte.
    risposta = da(200, guscio("V10"));
    await chiedi("/alerts");
    risposta = da(503);
    expect(await testo(await chiedi("/"))).toBe(guscio("V10"));
  });

  it("una pagina che non e' l'app non ne prende il posto", async () => {
    let risposta = da(200, guscio("V1"));
    const { chiedi, messi } = avvia(() => risposta());
    await chiedi("/");
    risposta = da(200, "<title>Finance Alert - Swagger UI</title>");
    expect(await testo(await chiedi("/docs"))).toContain("Swagger");
    risposta = da(503);
    expect(await testo(await chiedi("/alerts"))).toBe(guscio("V1"));
    expect(messi).toEqual(["/"]);
  });

  it("una pagina mai vista ripiega sul guscio dell'app", async () => {
    const { chiedi } = avvia(da(502), { "/": "guscio" });
    expect(await testo(await chiedi("/stocks/AAPL"))).toBe("guscio");
  });

  it("senza niente in cache mostra una pagina che riprova da sola", async () => {
    const { chiedi } = avvia(da(503));
    const r = await chiedi("/");
    expect(r === "non gestita" ? 0 : r.status).toBe(503);
    const html = await testo(r);
    expect(html).toContain("Il server non risponde");
    expect(html).toContain('http-equiv="refresh"');
  });

  it("un file dell'app gia' scaricato viene dalla cache", async () => {
    const { chiedi } = avvia(da(503), { "/assets/a-1.js": "codice" });
    expect(await testo(await chiedi("/assets/a-1.js", "cors"))).toBe("codice");
  });
});

describe("service worker, il resto non cambia", () => {
  it("con la rete a posto serve SEMPRE il server, e aggiorna la cache", async () => {
    const { chiedi, messi } = avvia(da(200, guscio("nuovo")), { "/": "vecchio" });
    expect(await testo(await chiedi("/"))).toBe(guscio("nuovo"));
    expect(messi).toEqual(["/"]);
  });

  it("i file dell'app si salvano ognuno col suo nome", async () => {
    const { chiedi, messi } = avvia(da(200, "codice"));
    await chiedi("/assets/a-1.js", "cors");
    await Promise.resolve();
    expect(messi).toEqual(["/assets/a-1.js"]);
  });

  it("un 404 su un file arriva alla pagina: e' il segno di un rilascio nuovo", async () => {
    const { chiedi } = avvia(da(404), { "/assets/a-1.js": "codice" });
    const r = await chiedi("/assets/a-1.js", "cors");
    expect(r === "non gestita" ? 0 : r.status).toBe(404);
  });

  it("senza rete serve la cache", async () => {
    const { chiedi } = avvia(async () => { throw new TypeError("offline"); }, { "/": "guscio" });
    expect(await testo(await chiedi("/alerts"))).toBe("guscio");
  });

  it("le API non passano mai da qui", async () => {
    const { chiedi } = avvia(da(503));
    expect(await chiedi("/api/auth/me", "cors")).toBe("non gestita");
  });
});
