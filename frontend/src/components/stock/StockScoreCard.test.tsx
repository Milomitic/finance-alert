import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { StockScore } from "@/api/types";

import { StockScoreCard } from "./StockScoreCard";

/* Il free cash flow e' una cifra dei conti (FA-218): qui diceva «$» per tutti,
 * accanto alla scheda dei dati chiave che mostra la stessa cifra in yen. */

let valutaConti: string | null = null;
let quotazione: string | null = "USD";
vi.mock("@/hooks/useStockFundamentals", () => ({
  useStockFundamentals: () => ({ data: { financial_currency: valutaConti, currency: quotazione } }),
}));
vi.mock("@/hooks/useStockScore", () => ({
  useStockScore: () => ({
    data: PUNTEGGIO, isLoading: false, isError: false, noScoreYet: false, recompute: () => {}, isRecomputing: false,
  }),
}));
let storico: unknown;
vi.mock("@/hooks/useScoreHistory", () => ({ useScoreHistory: () => ({ data: storico }) }));
vi.mock("@/components/stock/VariazionePunteggio", () => ({ VariazionePunteggio: () => null }));
// Il dettaglio dei pilastri sta in un tooltip che jsdom non apre: qui si rende aperto.
vi.mock("@/components/ui/tooltip", () => {
  const Passa = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
  return { Tooltip: Passa, TooltipTrigger: Passa, TooltipContent: Passa, TooltipProvider: Passa };
});

const PUNTEGGIO = {
  stock_id: 1, ticker: "HMC", composite: 60, risk_tier: "moderate", computed_at: "2026-12-29T00:00:00Z",
  sub_scores: { profitability: 70, sustainability: 60, growth: 50, value: 40, momentum: 50, sentiment: 50 },
  breakdown: {
    profitability: { fcf: { raw: 90e9, score: 100, weight: 0.15, present: true } },
    value: { ps: { raw: 0.37, score: 100, weight: 0.2, present: true } },
  },
} as unknown as StockScore;

const monta = (ticker: string) =>
  render(<QueryClientProvider client={new QueryClient()}><StockScoreCard ticker={ticker} /></QueryClientProvider>);

describe("StockScoreCard — storico malformato (FA-249)", () => {
  it("sparisce il grafico, non la scheda", () => {
    const spia = vi.spyOn(console, "error").mockImplementation(() => undefined);
    storico = {};
    try {
      monta("HMC");
      expect(screen.getByText("Free cash flow")).toBeInTheDocument();
    } finally {
      storico = undefined;
      spia.mockRestore();
    }
  });
});

describe("StockScoreCard — free cash flow", () => {
  it.each([["JPY", "¥90,0B"], ["USD", "$90,0B"], [null, "90,0B"]])("conti in %s: %s", (valuta, attesa) => {
    valutaConti = valuta;
    monta("HMC");
    expect(screen.getByText("Free cash flow").nextElementSibling?.textContent).toBe(attesa);
  });
});

describe("StockScoreCard — rapporti di Yahoo a due valute", () => {
  it.each([["JPY", "USD", 1], ["USD", "USD", 0], [null, "USD", 0], ["USD", null, 0]])(
    "conti in %s, quotazione in %s: %i note", (conti, quota, note) => {
      valutaConti = conti;
      quotazione = quota;
      monta("TSM");
      expect(screen.getByText("P/S")).toBeInTheDocument();
      expect(screen.queryAllByText(/mescolano due valute/)).toHaveLength(note);
    },
  );
});
