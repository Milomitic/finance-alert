import { renderHook } from "@testing-library/react";
import type { IChartApi } from "lightweight-charts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useChartSync } from "./useChartSync";

/* FA-223: un pannello riacceso emetteva la sua finestra d'apertura, e la
 * sincronia la imponeva al grafico dei prezzi: lo zoom andava perso. */

type Finestra = { from: number; to: number };

function finto(iniziale: Finestra | null) {
  let finestra = iniziale;
  const ascolti: ((r: Finestra) => void)[] = [];
  const emetti = (r: Finestra) => {
    finestra = r;
    ascolti.forEach((a) => a(r));
  };
  const chart = {
    timeScale: () => ({
      getVisibleLogicalRange: () => finestra,
      setVisibleLogicalRange: emetti,
      subscribeVisibleLogicalRangeChange: (a: (r: Finestra) => void) => ascolti.push(a),
      unsubscribeVisibleLogicalRangeChange: () => {},
    }),
    subscribeCrosshairMove: () => {},
    unsubscribeCrosshairMove: () => {},
  } as unknown as IChartApi;
  return { chart, emetti, finestra: () => finestra };
}

describe("useChartSync, un pannello che arriva", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("prende la finestra di chi c'era, e solo dopo comanda", () => {
    const { result } = renderHook(() => useChartSync());
    const prezzi = finto({ from: 40, to: 80 });
    const rsi = finto(null);
    result.current(prezzi.chart, { getBarCount: () => 300 });
    result.current(rsi.chart, { getBarCount: () => 280 });

    rsi.emetti({ from: 0, to: 280 }); // il suo fitContent
    expect(prezzi.finestra()).toEqual({ from: 40, to: 80 });
    expect(rsi.finestra()).toEqual({ from: 40, to: 80 });

    vi.advanceTimersByTime(400);
    rsi.emetti({ from: 100, to: 140 }); // l'utente trascina il pannello
    expect(prezzi.finestra()).toEqual({ from: 100, to: 140 });
  });

  it("da solo comanda subito", () => {
    const { result } = renderHook(() => useChartSync());
    const prezzi = finto({ from: 40, to: 80 });
    const altro = finto(null);
    result.current(prezzi.chart, { getBarCount: () => 300 });
    vi.advanceTimersByTime(400);
    result.current(altro.chart, { getBarCount: () => 300 });
    prezzi.emetti({ from: 10, to: 50 });
    expect(altro.finestra()).toEqual({ from: 10, to: 50 });
  });
});
