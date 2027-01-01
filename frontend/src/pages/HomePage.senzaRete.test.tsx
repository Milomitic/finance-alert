import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "@/api/client";
import { CancelloFreschezza } from "@/components/dashboard/CancelloFreschezza";
import { messaggioErrore } from "@/lib/errori";
import { dividiScadute, queryScadute } from "@/lib/freschezzaHome";
import { useScadute } from "@/lib/scadute";

/* FA-249 fetta 3: senza rete o col server muto la home non resta uno scheletro,
 * e una richiesta senza risposta finisce. */

const ORA = new Date("2026-03-10T12:00:00Z").getTime();

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(ORA); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); onlineManager.setOnline(true); });

describe("una richiesta senza risposta finisce", () => {
  /** Un `fetch` che non risponde mai, ma ascolta il segnale come quello vero. */
  const muto = () => vi.fn((_u: string, init?: RequestInit) => new Promise<Response>((_, no) => {
    init?.signal?.addEventListener("abort", () => no(init.signal!.reason));
  }));

  it("una GET scade a 20 secondi, e il messaggio lo dice", async () => {
    vi.stubGlobal("fetch", muto());
    let errore: unknown;
    void api("/api/x").catch((e) => { errore = e; });
    await vi.advanceTimersByTimeAsync(19_999);
    expect(errore).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(messaggioErrore(errore)).toBe("Il server non risponde.");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("l'annullamento di chi chiama arriva lo stesso, e non lascia timer", async () => {
    vi.stubGlobal("fetch", muto());
    const c = new AbortController();
    let errore: unknown;
    void api("/api/x", { signal: c.signal }).catch((e) => { errore = e; });
    c.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect((errore as Error).name).toBe("AbortError");
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["/api/etoro/vivo", "/api/stocks/X/fundamentals?force=true"])(
    "%s passa da un terzo: ha un minuto, non 20 secondi",
    async (url) => {
      vi.stubGlobal("fetch", muto());
      let errore: unknown;
      void api(url).catch((e) => { errore = e; });
      await vi.advanceTimersByTimeAsync(59_999);
      expect(errore).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect((errore as Error).name).toBe("TimeoutError");
    },
  );

  it("una POST non ha scadenza", async () => {
    vi.stubGlobal("fetch", muto());
    let finita = false;
    void api("/api/x", { method: "POST" }).catch(() => { finita = true; });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(finita).toBe(false);
  });
});

const CRITICA = [{ chiave: ["live-assets"], etaMassimaMs: 120_000 }];
const vecchia = { dataUpdatedAt: ORA - 600_000, data: {} };

describe("chi trattiene la pagina", () => {
  it("una richiesta in pausa non trattiene", () => {
    expect(queryScadute(() => ({ ...vecchia, fetchStatus: "paused" }), ORA, CRITICA)).toEqual([]);
    expect(queryScadute(() => ({ ...vecchia, fetchStatus: "fetching" }), ORA, CRITICA)).toHaveLength(1);
  });

  it("scaduta e gia' fallita: non trattiene, ma resta fra le ferme", () => {
    const d = dividiScadute(() => ({ ...vecchia, errorUpdatedAt: ORA - 1000 }), ORA, true, {}, CRITICA);
    expect([d.trattenute.length, d.ferme.length]).toEqual([0, 1]);
  });

  it("senza rete o appesa passa fra le ferme; un dato nuovo torna a trattenere", () => {
    const stato = () => vecchia;
    const viste = (inRete: boolean, appese: Record<string, number>) => {
      const d = dividiScadute(stato, ORA, inRete, appese, CRITICA);
      return [d.trattenute.length, d.ferme.length];
    };
    expect(viste(true, {})).toEqual([1, 0]);
    expect(viste(false, {})).toEqual([0, 1]);
    expect(viste(true, { '["live-assets"]': vecchia.dataUpdatedAt })).toEqual([0, 1]);
    expect(viste(true, { '["live-assets"]': vecchia.dataUpdatedAt - 1 })).toEqual([1, 0]);
  });
});

function Figlio() {
  return <p>{useScadute() ? "scheletro" : "numeri"}</p>;
}

function monta() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // La richiesta di rinfresco resta appesa.
  qc.setQueryDefaults(["live-assets"], { queryFn: () => new Promise(() => {}) });
  qc.setQueryData(["live-assets"], { x: 1 }, { updatedAt: ORA - 600_000 });
  return render(
    <QueryClientProvider client={qc}><CancelloFreschezza><Figlio /></CancelloFreschezza></QueryClientProvider>,
  );
}

describe("il cancello della home", () => {
  it("senza rete mostra i dati con la loro ora", () => {
    onlineManager.setOnline(false);
    monta();
    expect(screen.getByText("numeri")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Connessione assente · dati delle \d{2}:\d{2}/);
  });

  it("dopo 8 secondi di silenzio lascia passare i dati e lo dice", async () => {
    monta();
    expect(screen.getByText("scheletro")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(8_000));
    expect(screen.getByText("numeri")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Aggiornamento in ritardo · dati delle \d{2}:\d{2}/);
  });

  it("le richieste che cambiano non fanno ripartire il conto degli 8 secondi", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let rispondi: (v: unknown) => void = () => {};
    qc.setQueryDefaults(["live-assets"], { queryFn: () => new Promise(() => {}) });
    qc.setQueryDefaults(["etoro", "vivo"], { queryFn: () => new Promise((si) => { rispondi = si; }) });
    qc.setQueryData(["live-assets"], { x: 1 }, { updatedAt: ORA - 600_000 });
    qc.setQueryData(["etoro", "vivo"], { x: 1 }, { updatedAt: ORA - 600_000 });
    render(<QueryClientProvider client={qc}><CancelloFreschezza><Figlio /></CancelloFreschezza></QueryClientProvider>);
    await act(() => vi.advanceTimersByTimeAsync(7_000));
    await act(async () => { rispondi({ x: 2 }); await vi.advanceTimersByTimeAsync(0); });
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(screen.getByText("numeri")).toBeInTheDocument();
  });

  it("torna la rete: l'avviso «Connessione assente» sparisce", () => {
    onlineManager.setOnline(false);
    monta();
    act(() => onlineManager.setOnline(true));
    expect(screen.queryByText(/Connessione assente/)).toBeNull();
  });
});
