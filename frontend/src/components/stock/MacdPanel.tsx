import { useEffect, useRef } from "react";
import {
  ColorType, CrosshairMode, createChart,
  type IChartApi, type ISeriesApi, type UTCTimestamp,
} from "lightweight-charts";

import type { IndicatorPoint } from "@/api/types";
import type { RegisterChart } from "@/hooks/useChartSync";
import { deveAprireLaFinestra } from "@/lib/chartInitialView";
import { coloriAssi, conAlfa, GIU, SU, temaScuroOra } from "@/lib/coloriGrafico";
import { useAssiDelTema } from "@/hooks/useAssiDelTema";
import { formatiOraDiBorsa } from "@/lib/asseTempo";
import { isIntraday } from "@/lib/timeframeZoom";

interface Props {
  line: IndicatorPoint[];
  signal: IndicatorPoint[];
  hist: IndicatorPoint[];
  color?: string;       // Color for the MACD line; signal stays sky-blue
  width?: number;
  /** Register with the parent chart-sync orchestrator so panning/zooming
   *  this panel propagates to PriceChart + RsiPanel. */
  onReady?: RegisterChart;
  /** La serie a schermo (`titolo|timeframe`), `null` finche' i dati sono
   *  ancora quelli precedenti: decide QUANDO rimettere la vista d'apertura.
   *  Vedi `lib/chartInitialView`. */
  serie?: string | null;
  /** La durata: sulle durate a minuti l'asse scrive l'ora. */
  timeframe?: string;
  /** Il fuso della borsa, per quell'ora. Senza, UTC. */
  exchangeTz?: string;
}

function dateToTime(d: string): UTCTimestamp {
  return (Date.parse(d) / 1000) as UTCTimestamp;
}

/**
 * MACD panel: line + signal as lines and the histogram as a colored
 * volume-style series (green when ≥0, red when <0). Mirrors the look of
 * the RSI panel so the chart stack feels uniform.
 */
/* ⚠️ Il colore e lo spessore di DEFAULT vivono qui, non solo nella firma.
 *
 * L'effetto che CREA il grafico li usa come valori iniziali, e l'effetto dello
 * stile — che gira nello stesso commit, prima che il browser dipinga —
 * applica subito quelli veri. Cosi' la creazione non LEGGE le prop, quindi non
 * ne e' dipendente: `exhaustive-deps` e' soddisfatta dicendo la verita'
 * invece di zittendola con una direttiva.
 *
 * ⚠️ L'alternativa ovvia — aggiungere `color` e `width` alle dipendenze della
 * creazione — sarebbe molto peggio: DISTRUGGEREBBE e ricostruirebbe l'intero
 * grafico a ogni cambio di colore, perdendo zoom e posizione. Il fatto che una
 * regola si possa soddisfare in due modi non vuol dire che siano equivalenti. */
const COLORE_MACD = "#ef4444";
const SPESSORE_MACD = 2;

export function MacdPanel({
  line, signal, hist, color = COLORE_MACD, width = SPESSORE_MACD, onReady,
  serie = null,
  timeframe, exchangeTz = "UTC",
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  useAssiDelTema(chartRef);
  // La serie per cui la vista d'apertura e' gia' stata messa.
  const finestraPer = useRef<string | null>(null);
  const lineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const signalRef = useRef<ISeriesApi<"Line"> | null>(null);
  const histRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  // Live bar count (MACD drops the warm-up bars) read by the pan/zoom clamp.
  const nBarsRef = useRef(0);

  useEffect(() => {
    if (!containerRef.current) return;
    const assi = coloriAssi(temaScuroOra());
    const chart = createChart(containerRef.current, {
      // Same as PriceChart: vertical finger drags must scroll the PAGE,
      // not this panel. See the note there.
      handleScroll: { vertTouchDrag: false },
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: assi.testo },
      grid: { vertLines: { color: assi.griglia }, horzLines: { color: assi.griglia } },
      rightPriceScale: { borderColor: assi.bordo },
      timeScale: { borderColor: assi.bordo, timeVisible: false },
      // Free crosshair — Y-axis badge follows the cursor, no snap.
      crosshair: { mode: CrosshairMode.Normal },
      autoSize: true,
    });
    chartRef.current = chart;
    histRef.current = chart.addHistogramSeries({
      priceLineVisible: false,
      color: "rgba(100,116,139,0.5)",
    });
    // Inline series titles dropped — the on-chart "MACD" / "Signal" badges
    // overlapped the candles. The colored last-value badge on the price
    // scale is enough to identify the line at a glance.
    lineRef.current = chart.addLineSeries({
      color: COLORE_MACD, lineWidth: SPESSORE_MACD, priceLineVisible: false, lastValueVisible: true,
    });
    signalRef.current = chart.addLineSeries({
      color: "#0ea5e9", lineWidth: SPESSORE_MACD, priceLineVisible: false, lastValueVisible: true,
    });
    // Zero reference line: the alert rules (macd_histogram_positive /
    // _negative + macd_line_above_signal crossovers) all hinge on the
    // sign of the histogram relative to zero. Without an explicit line
    // the user has to infer the threshold from the histogram colors
    // alone; the dashed line makes the bullish-vs-bearish split obvious.
    lineRef.current.createPriceLine({
      price: 0,
      color: "rgba(100,116,139,0.55)",
      lineWidth: 1,
      lineStyle: 2,
      axisLabelVisible: false,
    });
    // `getBarCount` lets the sync clamp pan/zoom to THIS panel's own
    // (warm-up-trimmed) extent — clamping is centralized in useChartSync to
    // avoid the inter-pane feedback judder.
    const unregister = onReady?.(chart, {
      series: lineRef.current ?? undefined,
      getBarCount: () => nBarsRef.current,
    });
    return () => {
      unregister?.();
      chart.remove();
      chartRef.current = null;
      lineRef.current = null;
      signalRef.current = null;
      histRef.current = null;
    };
  }, [onReady]);

  useEffect(() => {
    const ore = isIntraday(timeframe);
    const { tacca, mirino } = formatiOraDiBorsa(() => exchangeTz);
    chartRef.current?.applyOptions({
      timeScale: { timeVisible: ore, secondsVisible: false, tickMarkFormatter: ore ? tacca : undefined },
      localization: ore ? { timeFormatter: mirino } : {},
    });
  }, [timeframe, exchangeTz]);

  // Apply style updates without recreating the chart
  useEffect(() => {
    if (!lineRef.current) return;
    lineRef.current.applyOptions({ color, lineWidth: width as 1 | 2 | 3 | 4 });
    /* ⚠️ Anche la linea del SEGNALE. Prima lo spessore veniva applicato solo
     * alla linea MACD, quindi cambiarlo ne muoveva una delle due e le due
     * linee dello stesso pannello divergevano di spessore — un difetto vero,
     * che nessuno aveva notato e che si vede solo mettendole accanto. */
    signalRef.current?.applyOptions({ lineWidth: width as 1 | 2 | 3 | 4 });
  }, [color, width]);

  useEffect(() => {
    if (!lineRef.current || !signalRef.current || !histRef.current) return;
    const linePoints = line.filter((p) => p.value !== null);
    nBarsRef.current = linePoints.length;
    lineRef.current.setData(
      linePoints.map((p) => ({ time: dateToTime(p.date), value: p.value as number })),
    );
    signalRef.current.setData(
      signal.filter((p) => p.value !== null).map((p) => ({ time: dateToTime(p.date), value: p.value as number })),
    );
    histRef.current.setData(
      hist
        .filter((p) => p.value !== null)
        .map((p) => {
          const v = p.value as number;
          return {
            time: dateToTime(p.date),
            value: v,
            color: conAlfa(v >= 0 ? SU : GIU, 0.55),
          };
        }),
    );
    // ⚠️ Una volta per SERIE. Questo pannello e' sincronizzato con gli altri
    // due: un `fitContent` qui diventa un cambio di finestra che
    // `useChartSync` propaga al grafico dei prezzi, quindi rimetterlo a ogni
    // aggiornamento dei dati resettava lo zoom dell'utente anche di la'.
    // Vedi `lib/chartInitialView`.
    // `linePoints`, non `line`: le barre di riscaldamento del MACD sono nulle
    // e una serie di soli valori nulli non ha niente da inquadrare.
    if (deveAprireLaFinestra(finestraPer.current, serie, linePoints.length)) {
      finestraPer.current = serie;
      chartRef.current?.timeScale().fitContent();
    }
  }, [line, signal, hist, serie]);

  return <div ref={containerRef} className="w-full h-full" />;
}
