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
    open: async () => ({ put: async (r: { url: string }) => void messi.push(chiave(r)) }),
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
    ascoltatori.fetch({
      request: { method: "GET", mode, url: `https://app.test${percorso}` },
      respondWith: (p: Promise<Response>) => { risposta = p; },
    });
    return risposta ?? "non gestita";
  };
  return { chiedi, messi };
}

const testo = async (r: Response | "non gestita") => (r === "non gestita" ? r : r.text());
const da = (status: number, corpo = "dal server") => async () => new Response(corpo, { status });

describe("service worker durante un rilascio (503 dall'ingress)", () => {
  it("una pagina gia' vista si apre dalla cache", async () => {
    const { chiedi } = avvia(da(503), { "/alerts": "guscio" });
    expect(await testo(await chiedi("/alerts"))).toBe("guscio");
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
    const { chiedi, messi } = avvia(da(200), { "/": "vecchio" });
    expect(await testo(await chiedi("/"))).toBe("dal server");
    await Promise.resolve();
    expect(messi).toEqual(["/"]);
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
