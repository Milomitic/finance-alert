import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Component, lazy, Suspense } from "react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ProtectedRoute from "@/components/ProtectedRoute";
import { CHIAVE, ricaricaSeServe } from "@/lib/ricaricaDopoRilascio";
import LoginPage from "@/pages/LoginPage";

/** Il ciclo di vita della sessione, coi componenti veri: fino al 2026-12-23 un
 *  solo errore di `/auth/me` a scheda aperta rimbalzava senza fine fra login e
 *  pagina, perche' React Query conserva `data` accanto a `isError`. */

const TETTO_CHIAMATE = 5;
/** Oltre, il test si rompe da solo: il ciclo e' sincrono, senza nemmeno passare
 *  dalla rete, e senza freno la suite si appenderebbe invece di fallire. */
const FRENO = 60;
let stato = 200;
/** Quando il login risponde 200 e il resto no: un rilascio partito nel mezzo. */
let statoLogin: number | null = null;
let chiamate = 0;
/** Conta i RENDER col router: in un ciclo crescono senza fine. */
const passaggio = vi.fn((n: number) => {
  if (n > FRENO) throw new Error(`ciclo di navigazione: ${n} render`);
});

function Contapagine() {
  const { pathname } = useLocation();
  passaggio(passaggio.mock.calls.length + 1);
  return <span data-testid="dove">{pathname}</span>;
}

function monta(qc: QueryClient, pagina: ReactNode = <p>contenuto privato</p>) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/alerts"]}>
        <Contapagine />
        {/* Il Suspense sta SOPRA la guardia, come in App.tsx. */}
        <Suspense fallback={<p>attesa</p>}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="*" element={<ProtectedRoute>{pagina}</ProtectedRoute>} />
          </Routes>
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Come l'ErrorBoundary di Layout: l'errore resta a schermo. */
class Confine extends Component<{ children: ReactNode }, { rotto: boolean }> {
  state = { rotto: false };
  static getDerivedStateFromError() {
    return { rotto: true };
  }
  render() {
    return this.state.rotto ? <p>errore di rendering</p> : this.props.children;
  }
}

const pausa = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

beforeEach(() => {
  sessionStorage.clear();
  stato = 200;
  statoLogin = null;
  chiamate = 0;
  passaggio.mockClear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    chiamate += 1;
    await new Promise((r) => setTimeout(r, 1));
    if (init?.signal?.aborted) throw new DOMException("annullata", "AbortError");
    const esito = statoLogin !== null && url.includes("/auth/login") ? statoLogin : stato;
    const corpo = esito === 200 ? { username: "admin" } : { detail: "no" };
    return new Response(JSON.stringify(corpo), { status: esito });
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function conSessioneAperta() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const vista = monta(qc);
  await screen.findByText("contenuto privato");
  chiamate = 0;
  passaggio.mockClear();
  return { qc, vista };
}

describe("sessione a scheda aperta", () => {
  it("scaduta (401): va al login UNA volta e il modulo resta utilizzabile", async () => {
    const { qc, vista } = await conSessioneAperta();
    localStorage.setItem("home:etoro/vivo", "{}");
    stato = 401;
    await act(async () => { await qc.invalidateQueries({ queryKey: ["me"] }).catch(() => undefined); });
    await waitFor(() => expect(screen.getByTestId("dove").textContent).toBe("/login"));
    await pausa(150);
    expect(screen.getByTestId("dove").textContent).toBe("/login");
    expect(screen.getByLabelText("Username")).toBeTruthy();
    // I dati salvati sul dispositivo se ne vanno con la sessione.
    expect(localStorage.getItem("home:etoro/vivo")).toBeNull();
    expect(chiamate).toBeLessThanOrEqual(TETTO_CHIAMATE);
    expect(passaggio.mock.calls.length).toBeLessThanOrEqual(TETTO_CHIAMATE);
    vista.unmount();
    qc.clear();
  });

  it("un 503 passeggero non butta fuori: la pagina resta dov'e'", async () => {
    const { qc, vista } = await conSessioneAperta();
    stato = 503;
    await act(async () => { await qc.invalidateQueries({ queryKey: ["me"] }).catch(() => undefined); });
    await waitFor(() => expect(qc.getQueryState(["me"])?.status).toBe("error"));
    await pausa(150);
    expect(screen.getByTestId("dove").textContent).toBe("/alerts");
    expect(screen.getByText("contenuto privato")).toBeTruthy();
    expect(chiamate).toBeLessThanOrEqual(TETTO_CHIAMATE);
    vista.unmount();
    qc.clear();
  });
});

describe("prima apertura", () => {
  it("server giu': lo dice, non finge una disconnessione, e si riprende da sola", async () => {
    stato = 503;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const vista = monta(qc);
    expect(await screen.findByText(/server non risponde/i)).toBeTruthy();
    expect(screen.getByTestId("dove").textContent).toBe("/alerts");
    stato = 200;
    expect(await screen.findByText("contenuto privato", {}, { timeout: 8000 })).toBeTruthy();
    vista.unmount();
    qc.clear();
  }, 12_000);

  it.each([
    ["dal pulsante", () => fireEvent.click(screen.getByRole("button", { name: /Riprova/ }))],
    ["tornando sulla scheda", () => window.dispatchEvent(new Event("visibilitychange"))],
  ])("server tornato con una versione nuova (%s): la pagina vecchia si ricarica", async (_come, torna) => {
    // Il chunk della versione vecchia non c'e' piu', e la ricarica era gia'
    // stata spesa mentre il server era giu'.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    sessionStorage.setItem(CHIAVE, String(Date.now()));
    const ricarica = vi.fn();
    const Vecchia = lazy(async (): Promise<{ default: () => ReactNode }> => {
      ricaricaSeServe({ storage: sessionStorage, ricarica, ora: Date.now });
      throw new Error("Failed to fetch dynamically imported module");
    });
    stato = 503;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const vista = monta(qc, <Confine><Vecchia /></Confine>);
    await screen.findByText(/server non risponde/i);
    expect(ricarica).not.toHaveBeenCalled();
    stato = 200;
    act(() => void torna());
    expect(await screen.findByText("errore di rendering")).toBeTruthy();
    expect(ricarica).toHaveBeenCalledTimes(1);
    vista.unmount();
    qc.clear();
    vi.mocked(console.error).mockRestore();
  });

  it("a server su la guardia della ricarica non si tocca", async () => {
    sessionStorage.setItem(CHIAVE, "1");
    const { qc, vista } = await conSessioneAperta();
    expect(sessionStorage.getItem(CHIAVE)).toBe("1");
    vista.unmount();
    qc.clear();
  });

  it("accesso riuscito e verifica in 503: lo dice e riprova, non torna al modulo vuoto", async () => {
    stato = 401;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const vista = monta(qc);
    await waitFor(() => expect(screen.getByTestId("dove").textContent).toBe("/login"));
    stato = 503;
    statoLogin = 200;
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "admin" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: /Accedi/ }));
    expect(await screen.findByText(/server non risponde/i)).toBeTruthy();
    expect(screen.getByTestId("dove").textContent).toBe("/alerts");
    stato = 200;
    expect(await screen.findByText("contenuto privato", {}, { timeout: 8000 })).toBeTruthy();
    vista.unmount();
    qc.clear();
  }, 12_000);

  it("senza sessione (401) porta al login", async () => {
    stato = 401;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const vista = monta(qc);
    await waitFor(() => expect(screen.getByTestId("dove").textContent).toBe("/login"));
    vista.unmount();
    qc.clear();
  });
});
