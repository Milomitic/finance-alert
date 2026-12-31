import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { eFermo, faseMostrata } from "@/lib/marketPhase";

import { StockHeader } from "./StockHeader";

/* FA-225: «LIVE» restava acceso all'infinito col server guasto, senza rete o con
 * la sessione finita. */

const stato = vi.hoisted(() => ({ aggiornatoA: 0 }));

vi.mock("@/hooks/useLiveQuote", () => ({
  useLiveQuote: () => ({
    data: { ticker: "XXX", price: 11, change_pct: 1, change_abs: 0.1, market_state: "OPEN", fetched_at: 0, error: null },
    isLoading: false,
    dataUpdatedAt: stato.aggiornatoA,
  }),
}));
vi.mock("@/api/client", async () => ({
  ...(await vi.importActual<typeof import("@/api/client")>("@/api/client")),
  api: () => new Promise(() => {}),
}));

function monta() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <StockHeader
          stock={{ id: 1, ticker: "XXX", name: "Prova", currency: "USD", exchange: "NASDAQ" } as never}
          kpis={{ last_close: 10, change_pct: 0 } as never}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("StockHeader col server che tace", () => {
  it("con una risposta recente dice LIVE", () => {
    stato.aggiornatoA = Date.now() - 20_000;
    monta();
    expect(screen.getByText("LIVE")).toBeInTheDocument();
    expect(screen.queryByText(/FERMO/)).toBeNull();
  });

  it("dopo due minuti senza risposte buone dice FERMO con l'ora, non LIVE", () => {
    stato.aggiornatoA = Date.now() - 120_000;
    monta();
    expect(screen.queryByText("LIVE")).toBeNull();
    expect(screen.getByText(/^FERMO · \d\d:\d\d$/)).toBeInTheDocument();
  });

  it("la regola vale solo mentre il prezzo doveva muoversi", () => {
    const ora = 1_000_000;
    expect(faseMostrata("open", ora - 91_000, ora)).toBe("stale");
    expect(faseMostrata("pre", ora - 91_000, ora)).toBe("stale");
    expect(faseMostrata("open", ora - 89_000, ora)).toBe("open");
    expect(faseMostrata("closed", ora - 900_000, ora)).toBe("closed");
    expect(eFermo(0, ora)).toBe(false);
  });
});
