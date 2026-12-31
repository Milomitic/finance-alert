import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { useMarketDetail } from "./useMarketDetail";

/* La prima richiesta risponde, le altre restano in sospeso: cosi' si vede che
 * cosa si tiene a schermo mentre si aspetta. */
const stato = vi.hoisted(() => ({ chiamate: 0 }));

vi.mock("@/api/client", async () => ({
  ...(await vi.importActual<typeof import("@/api/client")>("@/api/client")),
  api: (path: string) => {
    stato.chiamate += 1;
    if (stato.chiamate > 1) return new Promise(() => {});
    const indicatori = { ema20: [], ema50: [], ema200: [], bb_upper: [], bb_middle: [], bb_lower: [], rsi14: [], macd_line: [], macd_signal: [], macd_hist: [] };
    return Promise.resolve({ symbol: path, bars: [], indicators: indicatori });
  },
}));

describe("useMarketDetail", () => {
  it("tiene le barre di prima al cambio di durata, non al cambio di strumento", async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(
      ({ simbolo, durata }) => useMarketDetail(simbolo, durata),
      { wrapper, initialProps: { simbolo: "AAA", durata: "1d" } },
    );
    await waitFor(() => expect(result.current.data).toBeDefined());
    const prima = result.current.data;

    rerender({ simbolo: "AAA", durata: "1w" });
    expect(result.current.data).toBe(prima);
    expect(result.current.isPlaceholderData).toBe(true);

    rerender({ simbolo: "BBB", durata: "1w" });
    expect(result.current.data).toBeUndefined();
  });
});
