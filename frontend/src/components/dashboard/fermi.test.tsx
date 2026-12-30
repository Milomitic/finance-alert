import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarketStateBadge } from "./MarketStateBadge";
import { MarketTickerTape } from "./MarketTickerTape";

/* FA-222: a pagina ferma la home teneva acceso il processore per 45 pallini
 * pulsanti e per il nastro che scorreva anche fuori dalla vista. */

let assets: unknown[] = [];
vi.mock("@/hooks/useLiveAssets", () => ({
  useLiveAssets: () => ({ isLoading: assets.length === 0, data: { assets } }),
}));

const attivo = {
  symbol: "AAA", label: "Titolo inventato", price: 10, change_pct: 1, is_live: true, using_futures: false,
};

const SORGENTI = import.meta.glob("/src/components/dashboard/*.tsx", {
  query: "?raw", import: "default", eager: true,
}) as Record<string, string>;

let vista: (...visibile: boolean[]) => void = () => {};
let misurato: () => void = () => {};

function osservatori() {
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: (e: { isIntersecting: boolean }[]) => void) {
      vista = (...v) => cb(v.map((isIntersecting) => ({ isIntersecting })));
    }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal("ResizeObserver", class {
    constructor(cb: () => void) {
      misurato = cb;
    }
    observe() {}
    disconnect() {}
  });
}

const monta = () => render(<MemoryRouter><MarketTickerTape /></MemoryRouter>);

describe("a pagina ferma niente si muove", () => {
  afterEach(() => {
    assets = [];
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const sorgente = (nome: string) =>
    Object.entries(SORGENTI).find(([f]) => f.endsWith(`/${nome}.tsx`))?.[1] ?? "";

  it("il riquadro del conto non ha un pallino pulsante", () => {
    const src = sorgente("ContoEtoroHero");
    expect(src).toContain("bg-emerald-500");
    // Gli scheletri di caricamento pulsano a ragione: si guarda solo il pallino.
    expect(src).not.toContain("animate-pulse bg-emerald");
  });

  it("le schede dei movimenti fermano anche il distintivo", () => {
    for (const nome of ["TopMoversCard", "LiveVolumeMoversCard"]) {
      const usi = sorgente(nome).match(/<MarketStateBadge [^>]*>/g) ?? [];
      expect(usi.length, nome).toBeGreaterThanOrEqual(1);
      for (const uso of usi) expect(uso, nome).toContain("pulsa={false}");
    }
  });

  it("le schede coi prezzi non hanno pallini pulsanti", () => {
    const file = ["MarketTickerTape", "TopMoversCard", "LiveVolumeMoversCard", "MarketPulseJumbotron"];
    for (const nome of file) {
      const src = Object.entries(SORGENTI).find(([f]) => f.endsWith(`/${nome}.tsx`))?.[1] ?? "";
      expect(src.length, nome).toBeGreaterThan(1000);
      expect(src, nome).not.toContain("animate-ping");
    }
  });

  it("il distintivo pulsa solo dove glielo si lascia fare", () => {
    const { container, rerender } = render(<MarketStateBadge phase="open" />);
    expect(container.querySelector(".animate-ping")).not.toBeNull();
    rerender(<MarketStateBadge phase="open" pulsa={false} />);
    expect(container.querySelector(".animate-ping")).toBeNull();
    rerender(<MarketStateBadge phase="pre" pulsa={false} />);
    expect(container.querySelector(".animate-ping")).toBeNull();
  });

  it("il nastro si ferma fuori dalla vista e riparte quando rientra", () => {
    osservatori();
    const avvia = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(7);
    const ferma = vi.spyOn(window, "cancelAnimationFrame");
    assets = [attivo];
    monta();
    expect(avvia).not.toHaveBeenCalled();
    vista(true);
    expect(avvia).toHaveBeenCalledTimes(1);
    ferma.mockClear();
    vista(false);
    expect(ferma).toHaveBeenCalledWith(7);
    expect(avvia).toHaveBeenCalledTimes(1);
    vista(true);
    expect(avvia).toHaveBeenCalledTimes(2);
    // Piu' voci insieme: conta l'ultima.
    vista(false, true);
    expect(avvia).toHaveBeenCalledTimes(3);
    vista(true, false);
    expect(avvia).toHaveBeenCalledTimes(3);
  });

  it("avanza con la larghezza misurata dall'osservatore", () => {
    osservatori();
    let fotogramma: FrameRequestCallback = () => {};
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((f) => {
      fotogramma = f;
      return 7;
    });
    let ora = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => ora);
    assets = [attivo];
    const { container } = monta();
    const scorre = container.querySelector(".ticker-track")!.parentElement!;
    let posizione = 0;
    Object.defineProperty(scorre, "scrollWidth", { value: 1200, configurable: true });
    Object.defineProperty(scorre, "scrollLeft", {
      get: () => posizione,
      set: (v: number) => { posizione = v; },
      configurable: true,
    });
    misurato();
    vista(true);
    ora = 1500;
    fotogramma(ora);
    expect(posizione).toBeGreaterThan(0);
  });

  it("parte anche quando i dati arrivano dopo il primo disegno", () => {
    const avvia = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(7);
    const { rerender } = monta();
    expect(avvia).not.toHaveBeenCalled();
    assets = [attivo];
    rerender(<MemoryRouter><MarketTickerTape /></MemoryRouter>);
    expect(avvia).toHaveBeenCalled();
  });
});
