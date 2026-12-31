import { describe, expect, it } from "vitest";

import { coloriAssi, RSI_SCURO, SERIE, VELI_RSI } from "./coloriGrafico";

/* Il testo degli assi dei grafici canvas sopra 4,5:1 in entrambi i temi
 * (FA-175, A-51): in scuro era #374151 su #1a1a1a, 1,7:1. Il canvas non e'
 * visibile ad axe, quindi la misura si fa qui, sui colori. Fondi dai token:
 * `--card` chiaro e' bianco, scuro `0 0% 10%` = #1a1a1a. */

function luminanza(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrasto(a: string, b: string): number {
  const [x, y] = [luminanza(a), luminanza(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe("contrasto degli assi dei grafici", () => {
  it("chiaro: testo dell'asse sopra 4,5:1 sulla scheda", () => {
    expect(contrasto(coloriAssi(false).testo, "#ffffff")).toBeGreaterThan(4.5);
  });
  it("scuro: testo dell'asse sopra 4,5:1 sulla scheda", () => {
    expect(contrasto(coloriAssi(true).testo, "#1a1a1a")).toBeGreaterThan(4.5);
  });
  it("controllo negativo: il vecchio colore in scuro non passava", () => {
    expect(contrasto("#374151", "#1a1a1a")).toBeLessThan(2);
  });
});

/* FA-223: la linea dell'RSI in scuro, sul fondo e sopra le sue fasce. */
function velo(colore: string, fondo: string, alfa: number): string {
  const a = Number.parseInt(colore.slice(1), 16);
  const b = Number.parseInt(fondo.slice(1), 16);
  const canale = (s: number) => Math.round(((a >> s) & 255) * alfa + ((b >> s) & 255) * (1 - alfa));
  return `#${[16, 8, 0].map((s) => canale(s).toString(16).padStart(2, "0")).join("")}`;
}

describe("contrasto della linea dell'RSI in scuro", () => {
  it("sopra 4,5:1 al centro e nelle fasce estreme", () => {
    for (const alfa of [VELI_RSI.scuro.centro, VELI_RSI.scuro.lati]) {
      expect(contrasto(RSI_SCURO, velo(RSI_SCURO, "#1a1a1a", alfa))).toBeGreaterThan(4.5);
    }
  });
  it("controllo negativo: il viola del chiaro non passava", () => {
    expect(contrasto(SERIE.rsi, velo(SERIE.rsi, "#1a1a1a", VELI_RSI.chiaro.lati))).toBeLessThan(3);
  });
});
