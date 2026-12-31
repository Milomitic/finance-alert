import { describe, expect, it } from "vitest";

import { defaultVisibleBars, larghezzaGrafico } from "./timeframeZoom";

describe("finestra d'apertura e larghezza", () => {
  it("su uno schermo stretto apre meno candele, su uno largo tutte", () => {
    expect(defaultVisibleBars("1d", 248)).toBe(82);
    expect(defaultVisibleBars("1d", 540)).toBe(180);
    expect(defaultVisibleBars("1d", 1600)).toBe(252);
    expect(defaultVisibleBars("1w", 248)).toBe(82);
    expect(defaultVisibleBars("1d", 90)).toBe(60);
  });

  it("le altre durate e una larghezza ignota restano com'erano", () => {
    expect(defaultVisibleBars("5m", 248)).toBe(200);
    expect(defaultVisibleBars("1m", 248)).toBe(240);
    expect(defaultVisibleBars("1d", 0)).toBe(252);
    expect(defaultVisibleBars("1d")).toBe(252);
  });

  it("la larghezza del grafico si usa solo quando e' un numero positivo", () => {
    const grafico = (w: unknown) => ({ timeScale: () => ({ width: () => w }) });
    expect(larghezzaGrafico(grafico(540))).toBe(540);
    expect(larghezzaGrafico(grafico(0))).toBeUndefined();
    expect(larghezzaGrafico(null)).toBeUndefined();
  });
});
