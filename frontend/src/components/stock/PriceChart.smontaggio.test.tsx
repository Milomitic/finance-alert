import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/* FA-223: React esegue le pulizie nell'ordine degli effetti, quindi il grafico
 * viene distrutto per primo; righe di prezzo e frecce si toglievano dopo, e la
 * libreria vera lanciava «Object is disposed» al fotogramma successivo. */

const stato = vi.hoisted(() => ({ tolto: false, create: 0, rimosse: 0, finestre: [] as unknown[], fuoriScala: 0, dopoLaRimozione: [] as string[] }));

vi.mock("lightweight-charts", () => {
  /* Ogni metodo risponde; quelli chiamati a grafico tolto si annotano. */
  const finto = (nome: string): unknown =>
    new Proxy(() => undefined, {
      get: (_t, p) => (p === "then" ? undefined : finto(String(p))),
      apply: (_t, _s, args) => {
        if (stato.tolto && (nome === "removePriceLine" || nome === "setMarkers")) {
          stato.dopoLaRimozione.push(nome);
        }
        if (nome === "createPriceLine") stato.create += 1;
        if (nome === "removePriceLine" && !stato.tolto) stato.rimosse += 1;
        if (nome === "addLineSeries" && (args[0] as { autoscaleInfoProvider?: unknown })?.autoscaleInfoProvider) {
          stato.fuoriScala += 1;
        }
        if (nome === "setVisibleLogicalRange") stato.finestre.push(args[0]);
        if (nome === "remove") stato.tolto = true;
        return finto("esito");
      },
    });
  return {
    createChart: () => finto("chart"),
    CrosshairMode: { Normal: 0 },
    LineStyle: { Solid: 0, Dashed: 2, Dotted: 1 },
    ColorType: { Solid: "solid" },
    PriceScaleMode: { Normal: 0 },
  };
});

const { PriceChart } = await import("./PriceChart");
const { defaultVisibleRange } = await import("@/lib/chartClamp");
const { defaultVisibleBars } = await import("@/lib/timeframeZoom");

const barre = [
  { date: "2026-01-14", open: 10, high: 11, low: 9, close: 10.5, volume: 100 },
  { date: "2026-01-15", open: 10.5, high: 12, low: 10, close: 11, volume: 120 },
];
const spento = { visible: false, color: "#000000", width: 1 };

const vuoti = { ema20: [], ema50: [], ema200: [], bb_upper: [], bb_middle: [], bb_lower: [], rsi14: [], macd_line: [], macd_signal: [], macd_hist: [] } as never;
const stili = { ema20: spento, ema50: spento, ema200: spento, bb: spento };
const righe = [{ id: "h1", price: 9.5 } as never];
const avviso = (prezzo: number) => [{ id: 1, enabled: true, triggered_at: null, target_price: prezzo, direction: "above" } as never];

function grafico(prezzo: number, ohlcv = barre, serie: string | null = "XXX|1d") {
  return (
    <PriceChart ohlcv={ohlcv} serie={serie} currency="USD" indicators={vuoti} styles={stili}
      priceAlerts={avviso(prezzo)} horizontalDrawings={righe} timeframe="1d" exchangeTz="UTC" />
  );
}

function azzera() {
  Object.assign(stato, { tolto: false, create: 0, rimosse: 0, finestre: [], fuoriScala: 0, dopoLaRimozione: [] });
}

describe("PriceChart, righe e finestra", () => {
  it("non tocca righe e frecce di un grafico gia' tolto", () => {
    azzera();
    const { unmount } = render(grafico(12));
    // Pavimento: senza righe create non ci sarebbe niente da rimuovere.
    expect(stato.create).toBe(2);
    unmount();
    expect(stato.tolto).toBe(true);
    expect(stato.dopoLaRimozione).toEqual([]);
  });

  it("a grafico vivo la riga vecchia si toglie prima di quella nuova", () => {
    azzera();
    const { rerender } = render(grafico(12));
    rerender(grafico(13));
    expect(stato.rimosse).toBe(1);
  });

  it("nato con le barre definitive si apre sulle ultime di quelle", () => {
    azzera();
    const tante = Array.from({ length: 400 }, (_, i) => ({
      ...barre[0], date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
    }));
    render(grafico(12, tante));
    const attesa = defaultVisibleRange(400, defaultVisibleBars("1d"));
    expect(attesa).not.toBeNull();
    expect(stato.finestre).toEqual([attesa]);
  });

  it("le due linee di confronto non allargano la scala dei prezzi", () => {
    azzera();
    render(grafico(12));
    expect(stato.fuoriScala).toBe(2);
  });

  it("in un riquadro stretto apre meno candele e lo dice alla pagina", () => {
    azzera();
    const largo = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(308);
    const tante = Array.from({ length: 400 }, (_, i) => ({
      ...barre[0], date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
    }));
    const aperture: (number | null)[] = [];
    render(
      <PriceChart ohlcv={tante} serie="XXX|1d" currency="USD" indicators={vuoti} styles={stili}
        priceAlerts={[]} horizontalDrawings={[]} timeframe="1d" exchangeTz="UTC"
        onApertura={(n) => aperture.push(n)} />,
    );
    largo.mockRestore();
    expect(aperture).toEqual([82]);
    expect(stato.finestre).toEqual([defaultVisibleRange(400, 82)]);
  });
});
