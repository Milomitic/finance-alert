import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { PreferitiStrip } from "./PreferitiStrip";

/* FA-225: un prezzo di otto giorni fa si mostrava come quello di adesso. */

vi.mock("@/hooks/usePreferiti", () => ({
  usePreferiti: () => ({
    data: [{ ticker: "VIVA", currency: "USD" }, { ticker: "VECC", currency: "USD" }],
    isLoading: false, isError: false,
  }),
}));
vi.mock("@/hooks/useLiveQuote", () => ({
  useLiveQuotes: () => ({
    data: {
      quotes: [
        { ticker: "VIVA", price: 11, change_pct: 1.5, market_state: "OPEN" },
        { ticker: "VECC", price: 22, change_pct: 2.5, market_state: "STALE", as_of_date: "2020-01-06" },
      ],
    },
  }),
}));
vi.mock("@/api/client", async () => ({
  ...(await vi.importActual<typeof import("@/api/client")>("@/api/client")),
  api: () => new Promise(() => {}),
}));

describe("PreferitiStrip e un prezzo vecchio", () => {
  it("lo mostra con la data e senza percentuale", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter><PreferitiStrip /></MemoryRouter>
      </QueryClientProvider>,
    );
    const vecchio = screen.getByRole("link", { name: /VECC/ });
    expect(vecchio).toHaveTextContent("06/01");
    expect(vecchio).not.toHaveTextContent("%");
    expect(screen.getByRole("link", { name: /VIVA/ })).toHaveTextContent("+1,50%");
  });
});
