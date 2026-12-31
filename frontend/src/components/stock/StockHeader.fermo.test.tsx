import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PastigliaSessione } from "@/components/dashboard/PastigliaSessione";
import { GRAZIA_MS } from "@/hooks/useFermo";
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

const client = new QueryClient();

function albero() {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <StockHeader
          stock={{ id: 1, ticker: "XXX", name: "Prova", currency: "USD", exchange: "NASDAQ" } as never}
          kpis={{ last_close: 10, change_pct: 0 } as never}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const monta = () => render(albero());

describe("col server che tace", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const passano = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  it("LIVE si spegne dopo due minuti e si riaccende quando il server torna", () => {
    stato.aggiornatoA = Date.now();
    const { rerender } = monta();
    expect(screen.getByText("LIVE")).toBeInTheDocument();

    passano(120_000);
    rerender(albero());
    expect(screen.queryByText("LIVE")).toBeNull();
    expect(screen.getByText(/^FERMO · \d\d:\d\d$/)).toBeInTheDocument();

    stato.aggiornatoA = Date.now();
    rerender(albero());
    expect(screen.getByText("LIVE")).toBeInTheDocument();
  });

  it("riaprendo una pagina vista prima non accusa il server al primo istante", () => {
    stato.aggiornatoA = Date.now() - 300_000;
    monta();
    expect(screen.queryByText(/FERMO/)).toBeNull();
    passano(GRAZIA_MS + 5_000);
    expect(screen.getByText(/FERMO/)).toBeInTheDocument();
  });

  it("la pastiglia del battito tace senza quotazioni e dice FERMO se sono vecchie", () => {
    const { container } = render(<PastigliaSessione fase="open" haQuotazioni={false} aggiornatoA={Date.now()} />);
    expect(container).toBeEmptyDOMElement();
    render(<PastigliaSessione fase="open" haQuotazioni aggiornatoA={Date.now()} />);
    expect(screen.getByText("LIVE")).toBeInTheDocument();
    passano(110_000);
    expect(screen.getByText(/FERMO/)).toBeInTheDocument();
    expect(screen.queryByText("LIVE")).toBeNull();
  });

  it("la regola vale solo mentre il prezzo doveva muoversi", () => {
    const ora = 1_000_000;
    expect(faseMostrata("open", true)).toBe("stale");
    expect(faseMostrata("pre", true)).toBe("stale");
    expect(faseMostrata("open", false)).toBe("open");
    expect(faseMostrata("closed", true)).toBe("closed");
    expect(eFermo(ora - 91_000, ora)).toBe(true);
    expect(eFermo(ora - 89_000, ora)).toBe(false);
    expect(eFermo(0, ora)).toBe(false);
  });
});
