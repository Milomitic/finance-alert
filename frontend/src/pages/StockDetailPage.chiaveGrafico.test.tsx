import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

/* FA-223: cambiando durata il grafico nasceva subito con le barre di PRIMA; al
 * loro arrivo l'asse conteneva per un istante le due serie insieme e la sincronia
 * «correggeva» la finestra alle ultime 8 candele. I tre grafici si rimontano
 * anche quando i dati da segnaposto diventano definitivi. */

const stato = vi.hoisted(() => ({
  attesa: false,
  inCorso: false,
  giro: 0,
  fallito: false,
  aggiornamentoFallito: false,
  senzaDati: false,
  nuovoTentativo: false,
  indiceVecchio: false,
  confronti: [] as string[],
  quotazioni: 0,
  nascite: { prezzo: [] as (string | null)[], rsi: [] as (string | null)[], macd: [] as (string | null)[] },
}));

const vuoto = () => null;

/** Finto grafico: annota la serie con cui NASCE. */
function finto(quale: "prezzo" | "rsi" | "macd") {
  return function Finto({ serie, confronti }: { serie: string | null; confronti?: string[] }) {
    if (confronti) stato.confronti = confronti;
    useEffect(() => {
      stato.nascite[quale].push(serie);
      // Solo al montaggio: e' cio' che si sta contando.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  };
}

vi.mock("@/components/stock/PriceChart", () => ({ PriceChart: finto("prezzo") }));
vi.mock("@/components/stock/RsiPanel", () => ({ RsiPanel: finto("rsi") }));
vi.mock("@/components/stock/MacdPanel", () => ({ MacdPanel: finto("macd") }));

const punto = [{ date: "2026-01-14", value: 50 }];
const indice = { bars: [{ date: "2026-01-14", close: 100 }, { date: "2026-01-15", close: 102 }] };
vi.mock("@/hooks/useMarketDetail", () => ({
  useMarketDetail: (simbolo: string) => ({
    data: simbolo ? indice : undefined, isLoading: false, error: null,
    isPlaceholderData: stato.indiceVecchio,
  }),
}));
const innesti = vi.hoisted(() => [] as unknown[]);
vi.mock("@/hooks/useLiveQuote", () => ({ useLiveQuote: () => ({ data: { price: 99 } }) }));
vi.mock("@/lib/liveOhlcvMerge", () => ({
  mergeLiveQuoteIntoOhlcv: (barre: unknown, quotazione: unknown) => {
    innesti.push(quotazione);
    return barre;
  },
}));
const dettaglio = {
  stock: { id: 1, ticker: "XXX", name: "Prova", currency: "USD", instrument_type: "equity" },
  kpis: { last_close: 11 },
  ohlcv: [
    { date: "2026-01-14", open: 10, high: 11, low: 9, close: 10.5, volume: 100 },
    { date: "2026-01-15", open: 10.5, high: 12, low: 10, close: 11, volume: 120 },
  ],
  indicators: { ema20: [], ema50: [], ema200: [], bb_upper: [], bb_middle: [], bb_lower: [], rsi14: punto, macd_line: punto, macd_signal: punto, macd_hist: punto },
  alerts_history: [],
  exchange_tz: "UTC",
};

const giri = new Map<number, typeof dettaglio>();
function perGiro(n: number) {
  if (!giri.has(n)) giri.set(n, { ...dettaglio, ohlcv: dettaglio.ohlcv.map((b) => ({ ...b })) });
  return giri.get(n)!;
}

vi.mock("@/hooks/useStockDetail", () => ({
  useStockDetail: () => stato.nuovoTentativo ? {
    // La durata fallita sta riprovando: tornano le barre di prima.
    data: dettaglio, isLoading: false, isError: false, errorUpdateCount: 1, isPlaceholderData: true,
    isFetching: true, error: null, refetch: () => undefined,
  } : stato.senzaDati ? {
    // Nuovo tentativo dopo un errore: React Query torna «pending».
    data: undefined, isLoading: true, isError: false, errorUpdateCount: 1, isFetching: true,
    error: null, refetch: () => undefined,
  } : stato.aggiornamentoFallito ? {
    data: dettaglio, isLoading: false, isError: true, isRefetchError: true, isFetching: false,
    dataUpdatedAt: Date.parse("2026-01-14T14:46:00"), error: new Error("giu'"), refetch: () => undefined,
  } : stato.fallito ? {
    data: undefined, isLoading: false, isError: true, isPlaceholderData: false, isFetching: false,
    error: new Error("giu'"), refetch: () => undefined,
  } : ({
    // A ogni `giro` un oggetto nuovo con barre nuove, come un riaggiornamento.
    data: perGiro(stato.giro), isLoading: false, isError: false,
    isPlaceholderData: stato.attesa, isFetching: stato.attesa || stato.inCorso,
  }),
}));
vi.mock("@/api/client", async () => ({
  ...(await vi.importActual<typeof import("@/api/client")>("@/api/client")),
  api: () => new Promise(() => {}),
}));

vi.mock("@/components/stock/AnalystTargetCard", () => ({ AnalystTargetCard: vuoto }));
vi.mock("@/components/stock/CompanyOverviewCard", () => ({ CompanyOverviewCard: vuoto }));
vi.mock("@/components/stock/ConfrontiTitoloCard", () => ({ ConfrontiTitoloCard: vuoto }));
vi.mock("@/components/stock/FundamentalsCard", () => ({ FundamentalsCard: vuoto }));
vi.mock("@/components/stock/InsidersAnalystCard", () => ({ InsidersAnalystCard: vuoto }));
vi.mock("@/components/stock/InstitutionalHoldersCard", () => ({ InstitutionalHoldersCard: vuoto }));
vi.mock("@/components/stock/MicroDataCard", () => ({ MicroDataCard: vuoto }));
vi.mock("@/components/stock/NewsCard", () => ({ NewsCard: vuoto }));
vi.mock("@/components/stock/StockAlertsHistoryCard", () => ({ StockAlertsHistoryCard: vuoto }));
vi.mock("@/components/stock/StockHeader", () => ({ StockHeader: vuoto }));
vi.mock("@/components/stock/StockScoreCard", () => ({ StockScoreCard: vuoto }));
vi.mock("@/components/stock/StockTechnicalCard", () => ({ StockTechnicalCard: vuoto }));
vi.mock("@/components/stock/TechnicalKpiCard", () => ({ TechnicalKpiCard: vuoto }));

const { default: Pagina } = await import("./StockDetailPage");

describe("StockDetailPage — i grafici al cambio di durata", () => {
  it("rinascono quando arrivano i dati definitivi, e non a ogni aggiornamento", () => {
    const client = new QueryClient();
    const albero = () => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/stocks/XXX?range=1w"]}>
          <Routes><Route path="/stocks/:ticker" element={<Pagina />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    stato.attesa = true;
    const { rerender } = render(albero());
    // Mentre si aspetta le barre sono quelle di prima: nessuna serie.
    expect(stato.nascite).toEqual({ prezzo: [null], rsi: [null], macd: [null] });

    stato.attesa = false;
    rerender(albero());
    const pronte = [null, "XXX|1w"];
    expect(stato.nascite).toEqual({ prezzo: pronte, rsi: pronte, macd: pronte });

    // Un riaggiornamento dei dati definitivi non rimonta: perderebbe lo zoom.
    stato.inCorso = true;
    rerender(albero());
    stato.inCorso = false;
    stato.giro += 1;
    rerender(albero());
    expect(stato.nascite).toEqual({ prezzo: pronte, rsi: pronte, macd: pronte });

    // Andata e ritorno fra due durate: un grafico nuovo ogni volta.
    fireEvent.click(screen.getByTitle("candele giornaliere"));
    fireEvent.click(screen.getByTitle("candele settimanali"));
    const giro = [...pronte, "XXX|1d", "XXX|1w"];
    expect(stato.nascite).toEqual({ prezzo: giro, rsi: giro, macd: giro });
  });

  it("un cambio di durata che fallisce lascia pagina e selettore", () => {
    stato.attesa = false;
    const client = new QueryClient();
    const albero = () => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/stocks/XXX?range=1w"]}>
          <Routes><Route path="/stocks/:ticker" element={<Pagina />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { rerender } = render(albero());
    stato.nascite.prezzo = [];
    stato.fallito = true;
    rerender(albero());

    expect(screen.getByRole("alert")).toHaveTextContent("del grafico a 1S");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("XXX · Prova");
    expect(screen.getByTitle("candele giornaliere")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Riprova" })).toBeEnabled();

    // Tornando buona la risposta, il grafico torna.
    stato.fallito = false;
    rerender(albero());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(stato.nascite.prezzo).toHaveLength(1);
  });

  function monta() {
    const client = new QueryClient();
    const albero = () => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/stocks/XXX?range=1w"]}>
          <Routes><Route path="/stocks/:ticker" element={<Pagina />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { rerender } = render(albero());
    return () => rerender(albero());
  }

  it("scrive il confronto in legenda, ma non con barre di un'altra durata", () => {
    Object.assign(stato, { attesa: false, fallito: false, indiceVecchio: false });
    const ridisegna = monta();
    fireEvent.change(screen.getByLabelText("Benchmark"), { target: { value: "^GSPC" } });
    expect(stato.confronti).toEqual(["S&P 500 +2,0% · XXX +4,8% dal 14/01/26"]);

    stato.indiceVecchio = true;
    ridisegna();
    expect(stato.confronti).toEqual([]);
    expect(screen.getByRole("status")).toHaveTextContent("Carico S&P 500…");
  });

  it("con la durata in errore non innesta la quotazione nelle barre di prima", () => {
    Object.assign(stato, { attesa: false, fallito: false });
    const ridisegna = monta();
    expect(innesti.at(-1)).toEqual({ price: 99 });
    stato.fallito = true;
    ridisegna();
    expect(innesti.at(-1)).toBeUndefined();
  });

  it("un aggiornamento fallito lascia la pagina e dice di quando sono i dati", () => {
    Object.assign(stato, { attesa: false, fallito: false, aggiornamentoFallito: true });
    monta();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("XXX · Prova");
    expect(screen.getByText(/Dati delle 14:46/)).toBeInTheDocument();
    stato.aggiornamentoFallito = false;
  });

  it("senza dati, il nuovo tentativo non nasconde l'errore", () => {
    stato.senzaDati = true;
    monta();
    expect(screen.getByRole("alert")).toHaveTextContent("XXX");
    expect(screen.getByRole("button", { name: "Riprova" })).toBeDisabled();
    stato.senzaDati = false;
  });

  it("mentre la durata fallita riprova, le barre di prima non ricompaiono", () => {
    Object.assign(stato, { attesa: false, fallito: false, nuovoTentativo: true });
    stato.nascite.prezzo = [];
    monta();
    expect(screen.getByRole("alert")).toHaveTextContent("del grafico a 1S");
    expect(stato.nascite.prezzo).toHaveLength(0);
    stato.nuovoTentativo = false;
  });
});
