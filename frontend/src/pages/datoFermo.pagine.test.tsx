import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { riprovaDaSola } from "@/lib/query-client";


/* FA-226, fetta 2: su ogni pagina un aggiornamento fallito lascia il contenuto
 * con la riga «Dati delle», e senza dati il riquadro d'errore resta fermo anche
 * mentre riprova. */

type Modo = "buono" | "guasto" | "in volo";
const server = vi.hoisted(() => ({
  modo: "buono" as Modo,
  risposte: {} as Record<string, unknown>,
  /** Indirizzi che rispondono con questo codice, anche col server «buono». */
  rotti: {} as Record<string, number>,
}));

vi.mock("@/api/client", async () => ({
  ...(await vi.importActual<typeof import("@/api/client")>("@/api/client")),
  api: async (url: string) => {
    if (server.modo === "in volo") return new Promise(() => {});
    if (server.modo === "guasto") {
      const { ApiError: Errore } = await vi.importActual<typeof import("@/api/client")>("@/api/client");
      throw new Errore(503, "giu'");
    }
    const percorso = url.split("?")[0];
    const codice = url.includes("offset=50") ? server.rotti["pagina 2"] : server.rotti[percorso];
    if (codice) {
      const { ApiError: Errore } = await vi.importActual<typeof import("@/api/client")>("@/api/client");
      throw new Errore(codice, "giu'");
    }
    return percorso in server.risposte ? server.risposte[percorso] : new Promise(() => {});
  },
}));

const { default: Screener } = await import("./StocksBrowserPage");
const { default: Esplora } = await import("./SectorsOverviewPage");
const { default: Settore } = await import("./SectorDetailPage");
const { default: Mercati } = await import("./MarketsPage");
const { default: Indice } = await import("./MarketDetailPage");
const { default: Fondi } = await import("./InstitutionalsPage");
const { default: Fondo } = await import("./InstitutionalDetailPage");
const { default: Macro } = await import("./MacroDetailPage");
const { default: Posizioni } = await import("./PositionsPage");
const { default: Studio } = await import("./StudioPage");
const { SignalsView } = await import("@/components/alert/SignalsView");
const { OutcomesView } = await import("@/components/alert/OutcomesView");
const { SetupsView } = await import("@/components/setups/SetupsView");
const { TopPicksCard } = await import("@/components/dashboard/TopPicksCard");
const { SuiTuoiTitoliCard } = await import("@/components/dashboard/SuiTuoiTitoliCard");
const { AnalystActionsCard } = await import("@/components/dashboard/AnalystActionsCard");

interface Caso {
  nome: string;
  pagina: ReactElement;
  rotta: string;
  url: string;
  risposte: Record<string, unknown>;
  /** Un testo che c'e' solo col contenuto a schermo. */
  contenuto: RegExp;
}

const CASI: Caso[] = [
  {
    nome: "screener", pagina: <Screener />, rotta: "/stocks", url: "/stocks",
    risposte: { "/api/stocks/search": { items: [], total: 7, has_more: false } },
    contenuto: /7 stock/,
  },
  {
    nome: "esplora", pagina: <Esplora />, rotta: "/sectors", url: "/sectors",
    risposte: {
      "/api/sectors/overview": { sectors: [], total_stocks: 12345, total_sectors: 0, total_industries: 0, industries: [] },
      "/api/sectors/leaderboards": { analysts: [], combined: [], signals: [], signal_window_days: 30 },
    },
    contenuto: /12\.345/,
  },
  {
    nome: "settore", pagina: <Settore />, rotta: "/sectors/:name", url: "/sectors/Energia",
    risposte: {
      "/api/sectors/Energia/detail": {
        sector: "Energia", top_picks: [], bottom_picks: [], stocks: [],
        kpis: {
          stock_count: 4321, avg_composite: null, median_composite: null, avg_technical: null, technical_count: 0,
          median_pe: null, median_pb: null, median_roe: null, median_revenue_growth: null,
          median_profit_margin: null, median_dividend_yield: null, median_market_cap: null, score_distribution: [],
          pillar_averages: { profitability: null, sustainability: null, growth: null, value: null, momentum: null, sentiment: null },
          industry_breakdown: [], country_distribution: [], risk_distribution: [], market_cap_distribution: [],
        },
      },
    },
    contenuto: /4321|4\.321/,
  },
  {
    nome: "mercati", pagina: <Mercati />, rotta: "/markets", url: "/markets",
    risposte: { "/api/markets/panoramica": { strumenti: [], alla_chiusura_del: null } },
    contenuto: /Nessuno strumento/,
  },
  {
    nome: "dettaglio indice", pagina: <Indice />, rotta: "/markets/:symbol", url: "/markets/GC%3DF",
    risposte: {
      "/api/markets/GC%3DF/detail": {
        symbol: "GC=F", name: "Oro di prova", category: "commodity", flag: null, range_key: "1d",
        last_close: 100, prev_close: 99, change_pct: 1, high_window: 1, low_window: 1, high_52w: 1, low_52w: 1,
        bars: [], quote: null,
        indicators: { ema20: [], ema50: [], ema200: [], bb_upper: [], bb_middle: [], bb_lower: [], rsi14: [], macd_line: [], macd_signal: [], macd_hist: [] },
      },
    },
    contenuto: /Oro di prova/,
  },
  {
    nome: "fondi", pagina: <Fondi />, rotta: "/institutionals", url: "/institutionals",
    risposte: {
      "/api/institutionals": [],
      "/api/institutionals/aggregate": { most_picked: [], recent_buys: [], recent_sells: [], sector_tilt: {} },
    },
    contenuto: /Most-picked/,
  },
  {
    nome: "fondo", pagina: <Fondo />, rotta: "/institutionals/:slug", url: "/institutionals/fondo-di-prova",
    risposte: {
      "/api/institutionals/fondo-di-prova": {
        institutional: { id: 1, slug: "fondo-di-prova", name: "Fondo di prova SpA", manager_name: null, type: "superinvestor",
          source: "dataroma", source_url: null, description: null, aum_usd: null, latest_period_end: "2026-09-30",
          total_value_usd: 1000, total_positions: 0 },
        holdings: [], available_periods: ["2026-09-30"], filed_date: null, composition: [], holdings_total: 0,
      },
    },
    contenuto: /Fondo di prova SpA/,
  },
  {
    nome: "macro", pagina: <Macro />, rotta: "/macro/:seriesId", url: "/macro/1",
    risposte: {
      "/api/macro/1": {
        series_id: 1, fred_series_id: "X", label: "Serie di prova", region: "US", importance: "high",
        value_kind: "pct", source_scale: null, upcoming: [], unita_variazione: "pp", formato_consenso: null,
        latest: null, history: [], analisi: { ultima: null, n_variazioni: 0, serie: 0 },
      },
    },
    contenuto: /Serie di prova/,
  },
  {
    nome: "posizioni", pagina: <Posizioni />, rotta: "/positions", url: "/positions",
    risposte: {
      "/api/positions": [],
      "/api/etoro/portafoglio": { configurato: false, aperte: [], chiuse: [] },
    },
    contenuto: /Nessuna posizione aperta/,
  },
  {
    nome: "studio", pagina: <Studio />, rotta: "/studio", url: "/studio?simbolo=AAPL&modello=cono",
    risposte: {
      "/api/studio/cono": {
        simbolo: "AAPL", orizzonte: 2, finestre_disgiunte: 1200,
        punti: [{ seduta: 1, n: 2500, p5: -0.03, p25: -0.01, p50: 0.001, p75: 0.012, p95: 0.031 }],
        oggi: { data: "2026-12-02", chiusura: 200, livelli: { p5: 191.6, p50: 200.4, p95: 208.8 } },
      },
    },
    contenuto: /1200 finestre/,
  },
];

function monta(c: Caso) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[c.url]}>
        <Routes><Route path={c.rotta} element={c.pagina} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

const ricarica = (qc: QueryClient) => act(async () => {
  void qc.refetchQueries({ type: "active" });
  await new Promise((r) => setTimeout(r, 30));
});

beforeEach(() => {
  server.modo = "buono";
  server.risposte = {};
  server.rotti = {};
});

describe.each(CASI)("$nome e aggiornamento fallito", (c) => {
  it("con i dati in memoria il contenuto resta, con la riga «Dati delle»", async () => {
    server.risposte = c.risposte;
    const qc = monta(c);
    await screen.findAllByText(c.contenuto);
    server.modo = "guasto";
    await ricarica(qc);
    expect(await screen.findAllByText(/Dati delle \d\d:\d\d/)).toHaveLength(1);
    expect(screen.getAllByText(c.contenuto).length).toBeGreaterThanOrEqual(1);
  });

  it("senza dati il riquadro d'errore resta anche mentre riprova", async () => {
    server.modo = "guasto";
    const qc = monta(c);
    const [riprova] = await screen.findAllByRole("button", { name: /Riprova/ });
    server.modo = "in volo";
    await ricarica(qc);
    expect(riprova).toBeInTheDocument();
    expect(riprova).toBeDisabled();
  });
});


const caso = (nome: string) => CASI.find((c) => c.nome === nome)!;

/* I casi trovati dalla revisione: un guasto parziale, un soggetto nuovo, un 404. */
describe("guasti parziali", () => {
  it("le classifiche fallite non tolgono Esplora mentre riprovano", async () => {
    server.risposte = caso("esplora").risposte;
    server.rotti = { "/api/sectors/leaderboards": 503 };
    const qc = monta(caso("esplora"));
    await screen.findAllByText(/12\.345/);
    server.modo = "in volo";
    server.rotti = {};
    await ricarica(qc);
    expect(screen.getAllByText(/12\.345/).length).toBeGreaterThanOrEqual(1);
  });

  it("un cambio di pagina fallito nello screener non rimette i numeri di prima mentre riprova", async () => {
    server.risposte = { "/api/stocks/search": { items: [], total: 700, has_more: true } };
    server.rotti = { "pagina 2": 503 };
    const qc = monta(caso("screener"));
    await screen.findAllByText(/700 stock/);
    await userEvent.click(screen.getAllByRole("button", { name: /Successiva/ })[0]);
    await screen.findByText(/dello screener/);
    server.modo = "in volo";
    server.rotti = {};
    await ricarica(qc);
    expect(screen.getByText(/dello screener/)).toBeInTheDocument();
    expect(screen.queryByText(/700 stock/)).toBeNull();
  });

  it.each([
    ["fondo", "/api/institutionals/fondo-di-prova", /Portfolio non trovato/],
    ["macro", "/api/macro/1", /Indicatore non trovato/],
    ["studio", "/api/studio/cono", /non è né nel catalogo/],
  ])("%s: un 404 resta un 404 anche mentre lo si richiede", async (nome, url, testo) => {
    server.rotti = { [url as string]: 404 };
    const qc = monta(caso(nome as string));
    await screen.findByText(testo as RegExp);
    server.modo = "in volo";
    server.rotti = {};
    await ricarica(qc);
    expect(screen.getByText(testo as RegExp)).toBeInTheDocument();
  });

  it("il risultato dello Studio riprova da solo", async () => {
    server.modo = "guasto";
    const qc = monta(caso("studio"));
    await screen.findByText(/dello studio/);
    const q = qc.getQueryCache().findAll({ queryKey: ["studio", "cono"] })[0];
    expect((q.observers[0].options as { refetchInterval?: unknown }).refetchInterval).toBe(riprovaDaSola);
  });

  it("le domande di oggi, ferme, dicono di quando sono", async () => {
    const studio = { ...caso("studio"), url: "/studio" };
    server.risposte = { "/api/studio/domande_di_oggi": { domande: [] } };
    const qc = monta(studio);
    await screen.findByText(/niente da proporre/);
    server.modo = "guasto";
    await ricarica(qc);
    expect(await screen.findByText(/Dati delle \d\d:\d\d/)).toBeInTheDocument();
  });
});

/* Fetta 3: le viste dei segnali tengono le righe, le schede della home il
 * contenuto (la riga «Dati delle» e' una sola per pagina, e in home c'e' gia'). */
const VISTE: (Caso & { riga: boolean })[] = [
  {
    nome: "segnali", pagina: <SignalsView />, rotta: "/alerts", url: "/alerts", riga: true,
    risposte: { "/api/alerts": { items: [], total: 4321, limit: 50, offset: 0 }, "/api/alerts/confluence": [], "/api/alerts/giornate-di-mercato": [] },
    contenuto: /4321 segnali totali/,
  },
  {
    nome: "esiti", pagina: <OutcomesView />, rotta: "/alerts", url: "/alerts", riga: true,
    risposte: { "/api/alerts/plan-outcomes": {
      items: [], total: 4321, has_more: false, counts_by_detector: {}, summary: null, open_excluded: 0, direction: [],
    } },
    contenuto: /Piani risolti — 4321|Piani risolti — 4\.321/,
  },
  {
    nome: "setup", pagina: <SetupsView vista="formazione" />, rotta: "/alerts", url: "/alerts", riga: true,
    risposte: {
      "/api/setups": {
        setups: [], total: 4321, counts_by_detector: {}, counts_by_condition: {},
        stats: { total: 0, converted: 0, expired: 0, active: 0, active_bull: 0, active_bear: 0, closed: 0, by_detector: [],
          converted_positive: 0, converted_negative: 0, converted_pending: 0, conversion_rate: null, avg_lead_days: null,
          median_lead_days: null, lead_days_min: null, lead_days_max: null, median_excess_pct: null, median_return_pct: null },
      },
    },
    contenuto: /4\.?321 in 0 condizioni/,
  },
  {
    nome: "classifica", pagina: <TopPicksCard />, rotta: "/", url: "/", riga: false,
    risposte: { "/api/scores/top": { items: [] } },
    contenuto: /Nessun dato/,
  },
  {
    nome: "sui tuoi titoli", pagina: <SuiTuoiTitoliCard />, rotta: "/", url: "/", riga: false,
    risposte: { "/api/dashboard/sui-tuoi-titoli": { titoli: 0, trimestrali: [], analisti: [], notizie: [] } },
    contenuto: /Comprimi/,
  },
  {
    nome: "analisti", pagina: <AnalystActionsCard />, rotta: "/", url: "/", riga: false,
    risposte: { "/api/dashboard/analyst-actions": [] },
    contenuto: /Nessun cambio di rating/,
  },
];

describe.each(VISTE)("$nome e aggiornamento fallito", (c) => {
  it("con i dati in memoria il contenuto resta, senza riquadro d'errore", async () => {
    server.risposte = c.risposte;
    const qc = monta(c);
    await screen.findAllByText(c.contenuto);
    server.modo = "guasto";
    await ricarica(qc);
    if (c.riga) expect(await screen.findAllByText(/Dati delle \d\d:\d\d/)).toHaveLength(1);
    expect(screen.getAllByText(c.contenuto).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Errore nel caricamento (dei segnali|degli esiti|dei setup|delle classifiche|dei tuoi titoli|delle azioni)/)).toBeNull();
  });

  it("senza dati il riquadro d'errore resta anche mentre riprova", async () => {
    server.modo = "guasto";
    const qc = monta(c);
    const [riprova] = await screen.findAllByRole("button", { name: /Riprova/ });
    server.modo = "in volo";
    await ricarica(qc);
    expect(riprova).toBeInTheDocument();
    expect(riprova).toBeDisabled();
  });
});
