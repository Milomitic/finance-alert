import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RSI_SCURO, SERIE } from "@/lib/coloriGrafico";

/* FA-223: che i pannelli VERI applichino l'ora sull'asse e il viola chiaro in
 * scuro. La libreria e' finta e annota le opzioni che riceve. */

const opzioni = vi.hoisted(() => [] as Record<string, unknown>[]);

vi.mock("lightweight-charts", () => {
  const finto = (nome: string): unknown =>
    new Proxy(() => undefined, {
      get: (_t, p) => (p === "then" ? undefined : finto(String(p))),
      apply: (_t, _s, args) => {
        if (nome === "applyOptions") opzioni.push(args[0] as Record<string, unknown>);
        return finto("esito");
      },
    });
  return {
    createChart: () => finto("chart"),
    CrosshairMode: { Normal: 0 },
    ColorType: { Solid: "solid" },
  };
});

const { RsiPanel } = await import("./RsiPanel");
const { MacdPanel } = await import("./MacdPanel");

const oraSullAsse = () => opzioni
  .map((o) => (o.timeScale as { timeVisible?: boolean } | undefined)?.timeVisible)
  .filter((v) => v !== undefined);
const coloriLinea = () => opzioni.map((o) => o.color).filter(Boolean);

describe("pannelli RSI e MACD", () => {
  afterEach(() => {
    opzioni.length = 0;
    document.documentElement.classList.remove("dark");
  });

  it("scrivono l'ora solo sulle durate a minuti", () => {
    render(<><RsiPanel rsi14={[]} timeframe="5m" /><MacdPanel line={[]} signal={[]} hist={[]} timeframe="5m" /></>);
    expect(oraSullAsse()).toEqual([true, true]);
    opzioni.length = 0;
    render(<RsiPanel rsi14={[]} timeframe="1d" />);
    expect(oraSullAsse()).toEqual([false]);
  });

  it("in scuro schiarisce il viola predefinito e rispetta un colore scelto", () => {
    document.documentElement.classList.add("dark");
    render(<RsiPanel rsi14={[]} color={SERIE.rsi} />);
    expect(coloriLinea()).toContain(RSI_SCURO);
    opzioni.length = 0;
    render(<RsiPanel rsi14={[]} color="#ff8800" />);
    expect(coloriLinea()).toContain("#ff8800");
    expect(coloriLinea()).not.toContain(RSI_SCURO);
  });
});
