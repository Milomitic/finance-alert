import { describe, expect, it } from "vitest";

import type { OhlcvBar } from "@/api/types";
import { ApiError } from "@/api/client";
import { avvisoConfronto, rebaseConfronto, voceConfronto } from "@/lib/benchmarkOverlay";

function bar(date: string, close: number): OhlcvBar {
  return { date, open: close, high: close, low: close, close, volume: 0 };
}

describe("rebaseConfronto, scala", () => {
  it("returns empty when either series is empty", () => {
    expect(rebaseConfronto([], [{ date: "2026-01-01", close: 100 }]).punti).toEqual([]);
    expect(rebaseConfronto([bar("2026-01-01", 50)], []).punti).toEqual([]);
  });

  it("starts at the stock's first close and tracks benchmark growth", () => {
    const stock = [bar("2026-01-01", 200), bar("2026-01-02", 210), bar("2026-01-03", 190)];
    const bench = [
      { date: "2026-01-01", close: 100 },
      { date: "2026-01-02", close: 110 }, // +10%
      { date: "2026-01-03", close: 90 }, // -10% from base
    ];
    const out = rebaseConfronto(stock, bench).punti;
    expect(out).toHaveLength(3);
    // Starts at the stock's first close.
    expect(out[0].value).toBeCloseTo(200, 6);
    // +10% benchmark → 200 * 1.10.
    expect(out[1].value).toBeCloseTo(220, 6);
    // -10% benchmark → 200 * 0.90.
    expect(out[2].value).toBeCloseTo(180, 6);
  });

  it("carries the prior benchmark close forward on a benchmark holiday", () => {
    const stock = [bar("2026-01-01", 100), bar("2026-01-02", 100), bar("2026-01-03", 100)];
    const bench = [
      { date: "2026-01-01", close: 50 },
      // no 2026-01-02 (benchmark closed)
      { date: "2026-01-03", close: 55 },
    ];
    const out = rebaseConfronto(stock, bench).punti;
    expect(out).toHaveLength(3);
    expect(out[1].value).toBeCloseTo(100, 6); // holiday → prior close (flat)
    expect(out[2].value).toBeCloseTo(110, 6); // +10%
  });

  it("emits strictly ascending unique times", () => {
    const stock = [bar("2026-01-01", 100), bar("2026-01-02", 100)];
    const bench = [
      { date: "2026-01-01", close: 10 },
      { date: "2026-01-02", close: 12 },
    ];
    const out = rebaseConfronto(stock, bench).punti;
    const times = out.map((p) => p.time as number);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Set(times).size).toBe(times.length);
  });
});

describe("rebaseConfronto", () => {
  const titolo = [bar("2026-01-01", 100), bar("2026-01-02", 200), bar("2026-01-03", 100), bar("2026-01-04", 110)];
  const indice = titolo.map((b, i) => ({ date: b.date, close: [10, 20, 40, 44][i] }));

  it("disegna anche un confronto piu' giovane del titolo, dalla prima barra comune", () => {
    const c = rebaseConfronto(titolo, indice.slice(1));
    expect(c.punti).toHaveLength(3);
    expect(c.punti[0].value).toBeCloseTo(200, 6);
    expect(c.base?.data).toBe("2026-01-02");
  });

  it("fa partire le due curve insieme dalla prima barra a schermo", () => {
    const c = rebaseConfronto(titolo, indice, 2);
    expect(c.base?.data).toBe("2026-01-03");
    // Alla base la linea tocca il titolo; prima resta disegnata sulla stessa scala.
    expect(c.punti.map((p) => Math.round(p.value * 100) / 100)).toEqual([25, 50, 100, 110]);
    expect(c.base?.confrontoPct).toBeCloseTo(10, 6);
    expect(c.base?.titoloPct).toBeCloseTo(10, 6);
  });

  it("senza barre in comune non disegna niente e non ha una base", () => {
    expect(rebaseConfronto(titolo, [{ date: "2027-01-01", close: 5 }])).toEqual({ punti: [], base: null });
  });

  it("scrive la voce di legenda con la data di base vera", () => {
    const c = rebaseConfronto(titolo, indice, 2);
    expect(voceConfronto("S&P 500", "XXX", c)).toBe("S&P 500 +10,0% · XXX +10,0% dal 03/01/26");
  });
});

describe("avvisoConfronto", () => {
  const q = { isLoading: false, error: null as unknown, data: undefined as unknown };

  it("dice che cosa manca, e accusa il ticker solo su 404", () => {
    expect(avvisoConfronto("XXX", { ...q, isLoading: true }, 0)?.testo).toBe("Carico XXX…");
    expect(avvisoConfronto("XXX", { ...q, error: new ApiError(404, "no") }, 0))
      .toEqual({ testo: "Titolo XXX non trovato", errore: true });
    expect(avvisoConfronto("XXX", { ...q, error: new ApiError(503, "giu'") }, 0)?.testo)
      .toBe("Confronto non disponibile ora");
    expect(avvisoConfronto("XXX", { ...q, data: {} }, 0)?.testo).toBe("Nessun dato di XXX per questa durata");
    expect(avvisoConfronto("XXX", { ...q, data: {} }, 3)).toBeNull();
  });
});
