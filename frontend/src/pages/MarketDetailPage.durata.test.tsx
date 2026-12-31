import { fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes, useNavigationType } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

/* FA-223: cambiando durata la pagina dell'indice tornava allo scheletro (e in
 * cima), e se la durata nuova falliva spariva tutta, selettore compreso. */

const stato = vi.hoisted(() => ({ fase: "buono", nascite: 0 }));

const punto = [{ date: "2026-01-14", value: 1 }];
const dati = {
  symbol: "^IXIC", name: "Nasdaq Composite", category: "index", flag: "us", range_key: "1d",
  last_close: 10, prev_close: 9, change_pct: 1, high_window: 1, low_window: 1, high_52w: 1, low_52w: 1,
  bars: [
    { date: "2026-01-14", open: 10, high: 11, low: 9, close: 10, volume: 0 },
    { date: "2026-01-15", open: 10, high: 11, low: 9, close: 10, volume: 0 },
  ],
  indicators: { ema20: [], ema50: [], ema200: [], bb_upper: [], bb_middle: [], bb_lower: [], rsi14: punto, macd_line: punto, macd_signal: punto, macd_hist: punto },
  quote: null,
};

vi.mock("@/hooks/useMarketDetail", () => ({
  useMarketDetail: () => ({
    data: stato.fase === "errore" ? undefined : dati,
    isLoading: false,
    isError: stato.fase === "errore",
    isPlaceholderData: stato.fase === "attesa",
    isFetching: stato.fase === "attesa",
    error: null,
    refetch: () => undefined,
  }),
}));
vi.mock("@/components/market/MarketChart", () => ({
  MarketChart: () => {
    useEffect(() => { stato.nascite += 1; }, []);
    return null;
  },
}));
vi.mock("@/components/stock/MacdPanel", () => ({ MacdPanel: () => null }));
vi.mock("@/components/stock/RsiPanel", () => ({ RsiPanel: () => null }));
vi.mock("@/components/stock/NewsCard", () => ({ NewsCard: () => null }));
vi.mock("@/components/stock/TechnicalKpiCard", () => ({ TechnicalKpiCard: () => null }));
vi.mock("@/hooks/useTitoloScheda", () => ({ useTitoloScheda: () => undefined }));
vi.mock("@/hooks/useMercati", () => ({
  useStatisticheMercato: () => ({ data: undefined, isLoading: false, isError: false }),
  useComposizione: () => ({ data: undefined, isLoading: false, isError: false }),
}));

const { default: Pagina } = await import("./MarketDetailPage");

const albero = () => (
  <MemoryRouter initialEntries={["/markets/%5EIXIC"]}>
    <Routes><Route path="/markets/:symbol" element={<Pagina />} /></Routes>
  </MemoryRouter>
);

describe("MarketDetailPage al cambio di durata", () => {
  it("in attesa resta a schermo, rinasce a dati pronti, in errore tiene il selettore", () => {
    const { rerender } = render(albero());
    expect(stato.nascite).toBe(1);

    stato.fase = "attesa";
    rerender(albero());
    expect(screen.getByText("Aggiornamento…")).toBeInTheDocument();
    expect(stato.nascite).toBe(2);

    stato.fase = "buono";
    rerender(albero());
    expect(stato.nascite).toBe(3);

    stato.fase = "errore";
    rerender(albero());
    expect(screen.getByRole("alert")).toHaveTextContent("del grafico a 1G");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Nasdaq Composite");
    expect(screen.getByTitle("candele settimanali")).toBeInTheDocument();
  });

  it("scegliere una durata non aggiunge una voce di cronologia (la pagina non torna in cima)", () => {
    stato.fase = "buono";
    let tipo = "";
    function Spia() {
      tipo = useNavigationType();
      return null;
    }
    render(
      <MemoryRouter initialEntries={["/markets/%5EIXIC"]}>
        <Spia />
        <Routes><Route path="/markets/:symbol" element={<Pagina />} /></Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTitle("candele settimanali"));
    expect(screen.getByTitle("candele settimanali")).toHaveAttribute("aria-pressed", "true");
    expect(tipo).toBe("REPLACE");
  });
});
