import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ProtectedRoute from "@/components/ProtectedRoute";
import LoginPage from "@/pages/LoginPage";

/** Il ciclo di vita della sessione, coi componenti veri: fino al 2026-12-23 un
 *  solo errore di `/auth/me` a scheda aperta rimbalzava senza fine fra login e
 *  pagina, perche' React Query conserva `data` accanto a `isError`. */

const TETTO_CHIAMATE = 5;
/** Oltre, il test si rompe da solo: il ciclo e' sincrono, senza nemmeno passare
 *  dalla rete, e senza freno la suite si appenderebbe invece di fallire. */
const FRENO = 60;
let stato = 200;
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

function monta(qc: QueryClient) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/alerts"]}>
        <Contapagine />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<ProtectedRoute><p>contenuto privato</p></ProtectedRoute>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const pausa = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

beforeEach(() => {
  stato = 200;
  chiamate = 0;
  passaggio.mockClear();
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    chiamate += 1;
    await new Promise((r) => setTimeout(r, 1));
    if (init?.signal?.aborted) throw new DOMException("annullata", "AbortError");
    const corpo = stato === 200 ? { username: "admin" } : { detail: "no" };
    return new Response(JSON.stringify(corpo), { status: stato });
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
    stato = 401;
    await act(async () => { await qc.invalidateQueries({ queryKey: ["me"] }).catch(() => undefined); });
    await waitFor(() => expect(screen.getByTestId("dove").textContent).toBe("/login"));
    await pausa(150);
    expect(screen.getByTestId("dove").textContent).toBe("/login");
    expect(screen.getByLabelText("Username")).toBeTruthy();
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

  it("senza sessione (401) porta al login", async () => {
    stato = 401;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const vista = monta(qc);
    await waitFor(() => expect(screen.getByTestId("dove").textContent).toBe("/login"));
    vista.unmount();
    qc.clear();
  });
});
