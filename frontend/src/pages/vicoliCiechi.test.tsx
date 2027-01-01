import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EtoroPortafoglioCard } from "@/components/positions/EtoroPortafoglioCard";
import { CalibrationPanel } from "@/components/settings/CalibrationPanel";
import { DetectorPerformancePanel } from "@/components/settings/DetectorPerformancePanel";
import { PlanPerformancePanel } from "@/components/settings/PlanPerformancePanel";

import CalendarPage from "./CalendarPage";
import InstitutionalDetailPage from "./InstitutionalDetailPage";
import MacroDetailPage from "./MacroDetailPage";
import MarketDetailPage from "./MarketDetailPage";
import StockDetailPage from "./StockDetailPage";

/* FA-249: «non trovato» solo con un 404; col server giu' lo si dice, con «Riprova». */

function monta(pagina: ReactNode, percorso = "/", rotta = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[percorso]}>
        <Routes><Route path={rotta} element={pagina} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function rispondi(stato: number, detail = "x") {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail }), { status: stato })));
}

/** Preme «Riprova» con la richiesta appesa: l'avviso deve restare. */
async function riprovaRestando() {
  const bottone = screen.getByRole("button", { name: "Riprova" });
  const appesa = vi.fn(() => new Promise<Response>(() => {}));
  vi.stubGlobal("fetch", appesa);
  fireEvent.click(bottone);
  await waitFor(() => expect(bottone).toBeDisabled());
  expect(appesa).toHaveBeenCalled();
  expect(screen.getByRole("alert")).toBeInTheDocument();
}

afterEach(() => vi.unstubAllGlobals());

const ATTESA = { timeout: 4000 };

describe("pagine di dettaglio: 404 e guasto sono due frasi", () => {
  const PAGINE = [
    { nome: "titolo", el: <StockDetailPage />, url: "/stocks/ZZZ", rotta: "/stocks/:ticker",
      assente: "ZZZ non è in catalogo", guasto: "di ZZZ", ritorno: "Screener" },
    { nome: "mercato", el: <MarketDetailPage />, url: "/markets/ZZZ", rotta: "/markets/:symbol",
      assente: "ZZZ non è fra gli strumenti di mercato seguiti", guasto: "di ZZZ", ritorno: "Mercati" },
  ];

  it.each(PAGINE)("$nome: col server giu' non accusa il catalogo, e c'e' il ritorno", async ({ el, url, rotta, assente, guasto, ritorno }) => {
    rispondi(500);
    const { container } = monta(el, url, rotta);
    const avviso = await screen.findByRole("alert", {}, ATTESA);
    expect(avviso).toHaveTextContent(guasto);
    expect(avviso).toHaveTextContent("Il server ha avuto un problema.");
    expect(container).not.toHaveTextContent(assente);
    expect(container).not.toHaveTextContent(/verifica che sia/);
    expect(screen.getByRole("link", { name: ritorno })).toBeInTheDocument();
    await riprovaRestando();
  });

  it.each(PAGINE)("$nome: il 404 dice che non c'e'", async ({ el, url, rotta, assente, ritorno }) => {
    rispondi(404, "Unknown market symbol");
    const { container } = monta(el, url, rotta);
    await waitFor(() => expect(container).toHaveTextContent(assente), ATTESA);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("link", { name: ritorno })).toBeInTheDocument();
  });

  it.each([
    { nome: "macro", el: <MacroDetailPage />, url: "/macro/1", rotta: "/macro/:seriesId", testo: "Indicatore non trovato." },
    { nome: "fondo", el: <InstitutionalDetailPage />, url: "/institutionals/ako", rotta: "/institutionals/:slug", testo: "Portfolio non trovato." },
  ])("$nome: «non trovato» solo col 404, e nel colore dei guasti", async ({ el, url, rotta, testo }) => {
    rispondi(404);
    monta(el, url, rotta);
    const frase = await screen.findByText(testo, {}, ATTESA);
    expect(frase.className).toContain("text-destructive");
    expect(frase.className).not.toContain("rose");
  });

  it("mercato seguito ma senza dati (404 di Yahoo): non accusa l'elenco, e c'e' «Riprova»", async () => {
    rispondi(404, "No market data available");
    const { container } = monta(<MarketDetailPage />, "/markets/ZZZ", "/markets/:symbol");
    const avviso = await screen.findByRole("alert", {}, ATTESA);
    expect(avviso).toHaveTextContent("La fonte dei dati non risponde");
    expect(container).not.toHaveTextContent("non è fra gli strumenti");
    expect(screen.getByRole("button", { name: "Riprova" })).toBeInTheDocument();
  });

  it("calendario: l'errore ha «Riprova», e resta mentre riprova", async () => {
    rispondi(500);
    monta(<CalendarPage />);
    await screen.findByRole("button", { name: "Riprova" }, ATTESA);
    await riprovaRestando();
  });
});

describe("schede in errore", () => {
  it("eToro non disponibile ha «Riprova»", () => {
    const riprova = vi.fn();
    monta(<EtoroPortafoglioCard d={undefined} errore onRetry={riprova} />);
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(riprova).toHaveBeenCalled();
  });

  it("calibrazione in errore: non dice che non ci sono esiti", async () => {
    rispondi(500);
    const { container } = monta(<CalibrationPanel />);
    const avviso = await screen.findByRole("alert", {}, ATTESA);
    expect(avviso).toHaveTextContent("della calibrazione");
    expect(container).not.toHaveTextContent(/Nessun esito/);
    await riprovaRestando();
  });

  it("calibrazione: «Batte il mercato» sugli esiti veri, «Verso giusto» sul backtest", async () => {
    const cella = { label: "a", count: 30, hit_rate: 0.5, mean_pct: 1 };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      window: 21, total: 30, by_confidence: [cella], by_horizon: [cella], by_nature: [cella],
      backtest_seed: { window: 21, by_confidence: {}, by_horizon: {}, by_nature: {} },
    }), { status: 200 })));
    monta(<CalibrationPanel />);
    expect(await screen.findAllByRole("columnheader", { name: "Batte il mercato" }, ATTESA)).toHaveLength(3);
    expect(screen.getAllByRole("columnheader", { name: "Verso giusto" })).toHaveLength(3);
    expect(screen.getAllByText("Per Forza")).toHaveLength(2);
    for (const t of screen.getAllByRole("table")) expect(t.className).not.toContain("min-w-[420px]");
  });

  it.each([
    { nome: "per piano", el: <PlanPerformancePanel />, testo: "dei piani" },
    { nome: "per tipo", el: <DetectorPerformancePanel />, testo: "degli esiti" },
  ])("esiti $nome: errore con «Riprova»", async ({ el, testo }) => {
    rispondi(500);
    monta(el);
    fireEvent.click(screen.getByRole("button", { name: /Mostra/ }));
    const avviso = await screen.findByRole("alert", {}, ATTESA);
    expect(avviso).toHaveTextContent(testo);
    await riprovaRestando();
  });
});
