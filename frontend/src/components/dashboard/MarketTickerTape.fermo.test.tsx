import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { oraBreve } from "@/lib/marketPhase";

import { MarketTickerTape } from "./MarketTickerTape";

/* FA-225: il nastro conservava i pallini verdi col server guasto. */

const stato = vi.hoisted(() => ({ aggiornatoA: 0 }));

vi.mock("@/hooks/useLiveAssets", () => ({
  useLiveAssets: () => ({
    data: {
      assets: [{ symbol: "^XXX", name: "Indice", category: "index", using_futures: false,
        quote: { price: 10, change_pct: 1, market_state: "OPEN", error: null } }],
    },
    isLoading: false,
    dataUpdatedAt: stato.aggiornatoA,
  }),
}));

describe("MarketTickerTape col server che tace", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("al posto del pallino scrive l'ora dell'ultima risposta", () => {
    stato.aggiornatoA = Date.now();
    render(<MemoryRouter><MarketTickerTape /></MemoryRouter>);
    const ora = oraBreve(stato.aggiornatoA);
    expect(screen.queryByText(ora)).toBeNull();
    act(() => vi.advanceTimersByTime(110_000));
    expect(screen.getAllByText(ora).length).toBeGreaterThanOrEqual(1);
  });
});
