import { type MutableRefObject, useEffect, useRef, useState } from "react";
import {
  ColorType, CrosshairMode, createChart,
  type IChartApi, type ISeriesApi, type SeriesMarker, type Time, type UTCTimestamp,
} from "lightweight-charts";

import { MedieLegenda, OhlcLegend, type LegendDatum, type ValoreMedia } from "@/components/chart/ohlcLegend";
import { valoreAlla } from "@/lib/valoreMedia";
import { formatMoney } from "@/lib/money";
import { barToLegend } from "@/lib/ohlcLegend";
import { SignalHoverPanel } from "@/components/chart/SignalHoverPanel";
import type { IndicatorPoint, IndicatorSeries, OhlcvBar, PriceAlert } from "@/api/types";
import type { IndicatorStyle } from "@/components/stock/IndicatorToggles";
import type { RegisterChart } from "@/hooks/useChartSync";
import type { LinePoint } from "@/lib/benchmarkOverlay";
import type { SignalHoverItem } from "@/lib/signalMarkers";
import { EDGE_MARGIN_BARS, defaultVisibleRange } from "@/lib/chartClamp";
import { deveAprireLaFinestra } from "@/lib/chartInitialView";
import { defaultVisibleBars, isIntraday, larghezzaGrafico } from "@/lib/timeframeZoom";
import { formatiOraDiBorsa, fusoDiverso } from "@/lib/asseTempo";
import { coloriAssi, conAlfa, GIU, SU, temaScuroOra } from "@/lib/coloriGrafico";
import { useAssiDelTema } from "@/hooks/useAssiDelTema";

interface Props {
  ohlcv: OhlcvBar[];
  indicators: IndicatorSeries;
  styles: {
    ema20: IndicatorStyle;
    ema50: IndicatorStyle;
    ema200: IndicatorStyle;
    bb: IndicatorStyle;
  };
  priceAlerts: PriceAlert[];
  horizontalDrawings?: { id: number; price: number }[];
  /** Trend lines drawn by the "Linea" tool — each connects two
   *  (time, price) points. Rendered as a 2-point line series. */
  trendDrawings?: { id: number; x1: number; y1: number; x2: number; y2: number }[];
  /** Chart click → (price, time). `time` is the UTC-seconds timestamp of
   *  the bar under the cursor (undefined off-axis); the Line tool needs
   *  it to anchor a trend line's X coordinate. */
  onChartClick?: (price: number, time?: number) => void;
  /** Optional chart-sync registration. When the parent provides this,
   *  the chart's pan/zoom propagates to the RSI / MACD sub-panels (and
   *  vice-versa) so the time axis stays anchored across the stack. */
  onReady?: RegisterChart;
  /** Active timeframe key (30m/1h/1d/...) — drives the initial visible
   *  range so e.g. 30m doesn't render 60 days of 30-min bars at once. */
  timeframe?: string;
  /** La SERIE a schermo (`titolo|timeframe`), o `null` finche' le barre sono
   *  ancora quelle della serie precedente. La finestra d'apertura si applica
   *  una volta per serie e non a ogni aggiornamento: senza, la quotazione
   *  live di ogni ~15 s buttava zoom e posizione dell'utente. Vedi
   *  `lib/chartInitialView`. */
  serie?: string | null;
  /** Listing currency, for the legend's unit. */
  currency?: string | null;
  /** Signal markers (arrows) drawn on the candles — one per bar, tone by
   *  bull/bear majority. Built by `buildSignalOverlay` in the parent. */
  signalMarkers?: SeriesMarker<Time>[];
  /** Bar-time (UTCTimestamp seconds) → signals fired on that bar, surfaced
   *  in a hover panel when the crosshair is over a marked candle. */
  signalsByTime?: Map<number, SignalHoverItem[]>;
  /** Earnings "E" flags below the candles, tone by EPS surprise. Built by
   *  `buildEarningsMarkers` in the parent. Merged with signalMarkers. */
  earningsMarkers?: SeriesMarker<Time>[];
  /** Price-series render style (candle / line / area). Default candle. */
  chartType?: ChartType;
  /** Benchmark overlay line, rebased to the stock's starting price (empty =
   *  none). See `rebaseConfronto`. */
  benchmarkLine?: LinePoint[];
  /** Benchmark line colour + label (badge). */
  benchmarkColor?: string;
  benchmarkLabel?: string;
  /** Second overlay: another STOCK rebased to this stock's start (multi-ticker
   *  compare). Same rebasing as the benchmark; distinct colour. */
  compareLine?: LinePoint[];
  compareColor?: string;
  compareLabel?: string;
  /** Una riga per confronto disegnato: quanto ha fatto, e da che data. */
  confronti?: string[];
  /** Quante barre mostra la finestra d'apertura appena messa. */
  onApertura?: (barre: number | null) => void;
  /** Exposes the chart instance to the parent for PNG export. */
  chartApiRef?: MutableRefObject<IChartApi | null>;
  /** IANA timezone of the stock's exchange. Intraday axis + legend render in
   *  this zone so a US 09:35 bar reads "09:35", not the UTC "13:35". Daily+
   *  stays date-only in UTC regardless. Defaults to UTC. */
  exchangeTz?: string;
  /** Erase mode: a click near a drawing deletes just that one (hit-tested in
   *  pixel space here, where the chart's priceToCoordinate is available). */
  eraseMode?: boolean;
  onDeleteHorizontal?: (id: number) => void;
  onDeleteTrend?: (id: number) => void;
}

/** Price-series render style. "candle" is the OHLC default; "line" / "area"
 *  plot the close, for a cleaner read over long ranges. */
export type ChartType = "candle" | "line" | "area";

/** La scala dei prezzi a destra, per stimare l'area di disegno. */
const SCALA_PREZZI_PX = 60;

function dateToTime(d: string): UTCTimestamp {
  return (Date.parse(d) / 1000) as UTCTimestamp;
}

function pointsToChartData(points: IndicatorPoint[] | undefined) {
  if (!points) return [];
  return points
    .filter((p) => p.value !== null)
    .map((p) => ({ time: dateToTime(p.date), value: p.value as number }));
}

export function PriceChart({
  ohlcv, indicators, styles,
  priceAlerts, horizontalDrawings = [], trendDrawings = [],
  onChartClick, onReady, timeframe, serie = null, currency = null,
  signalMarkers = [], signalsByTime, earningsMarkers = [],
  chartType = "candle",
  benchmarkLine = [], benchmarkColor = "#7c3aed", benchmarkLabel, chartApiRef,
  compareLine = [], compareColor = "#ea580c", compareLabel, confronti, onApertura,
  exchangeTz = "UTC",
  eraseMode = false, onDeleteHorizontal, onDeleteTrend,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  useAssiDelTema(chartRef);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  // OHLCV cache for the tooltip — `subscribeCrosshairMove` gives us a
  // time, but to look up O/H/L/C/V we need a Map<time, bar>. Built
  // once per data update; cheap O(1) hit per crosshair event.
  const barsByTimeRef = useRef<Map<number, OhlcvBar & { idx: number }>>(new Map());
  // The full ohlcv array, refreshed on every data update. Used by the
  // crosshair handler to look up the bar BEFORE the hovered one (for
  // computing close-over-prev-close variation). A ref is needed
  // because the handler is registered once at chart mount and
  // would otherwise close over the initial `ohlcv` snapshot.
  const ohlcvRef = useRef<OhlcvBar[]>([]);
  // La serie per cui la finestra d'apertura e' gia' stata applicata: finche'
  // resta la stessa, un dato nuovo NON rimette la vista (vedi l'effetto OHLCV).
  const finestraPer = useRef<string | null>(null);
  const timeframeRef = useRef<string | undefined>(timeframe);
  const exchangeTzRef = useRef<string>(exchangeTz);
  // The fixed top-left legend. `null` only before the first data load;
  // afterwards it shows the latest bar (idle) or the hovered bar.
  const [legend, setLegend] = useState<LegendDatum | null>(null);
  // La barra sotto il mirino, o null per l'ultima: le medie della legenda la
  // seguono come O/H/L/C.
  const [tempoMirino, setTempoMirino] = useState<number | null>(null);
  // Signals fired on the hovered candle (null when the cursor is off a
  // marked bar). Drives the hover detail panel under the legend. Held in a
  // ref too so the mount-once crosshair handler reads the fresh map.
  const [hoverSignals, setHoverSignals] = useState<SignalHoverItem[] | null>(null);
  const signalsByTimeRef = useRef<Map<number, SignalHoverItem[]> | undefined>(signalsByTime);
  // Latest bar's legend, kept in a ref so the crosshair handler can
  // restore it when the cursor leaves the plot (handler is registered
  // once at mount and must not close over a stale snapshot).
  const latestLegendRef = useRef<LegendDatum | null>(null);
  // (The custom floating price badge was removed: the price is now the
  // candle series' native lastValue badge, integrated with the EMA/BB
  // badges and anti-overlap-stacked by lightweight-charts.)

  // Keep the latest props available to the crosshair handler closure
  // (which is registered once at chart mount and survives across
  // data/timeframe changes). Without these refs the formatter and
  // prev-bar lookup would freeze on the values at mount time.
  useEffect(() => {
    timeframeRef.current = timeframe;
    ohlcvRef.current = ohlcv;
    signalsByTimeRef.current = signalsByTime;
    exchangeTzRef.current = exchangeTz;
  }, [timeframe, ohlcv, signalsByTime, exchangeTz]);
  const ema20Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const ema50Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const ema200Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const bbUpperRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbMiddleRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbLowerRef = useRef<ISeriesApi<"Line"> | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  // Close-price series for the line / area render styles. Created hidden and
  // toggled against the candle series by the chart-type effect.
  const lineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const areaRef = useRef<ISeriesApi<"Area"> | null>(null);
  // Benchmark overlay (rebased index line) — independent of the price-style
  // series, always visible when it has data.
  const benchmarkRef = useRef<ISeriesApi<"Line"> | null>(null);
  const compareRef = useRef<ISeriesApi<"Line"> | null>(null);
  const chartTypeRef = useRef<ChartType>(chartType);
  const onChartClickRef = useRef(onChartClick);
  const onAperturaRef = useRef(onApertura);
  useEffect(() => {
    onAperturaRef.current = onApertura;
  }, [onApertura]);
  // Erase-mode state kept in refs so the mount-once click handler hit-tests
  // against the LIVE drawings + callbacks.
  const eraseRef = useRef(eraseMode);
  const horizontalRef = useRef(horizontalDrawings);
  const trendRef = useRef(trendDrawings);
  const onDeleteHorizontalRef = useRef(onDeleteHorizontal);
  const onDeleteTrendRef = useRef(onDeleteTrend);

  useEffect(() => {
    onChartClickRef.current = onChartClick;
  }, [onChartClick]);
  useEffect(() => {
    chartTypeRef.current = chartType;
  }, [chartType]);
  useEffect(() => {
    eraseRef.current = eraseMode;
    horizontalRef.current = horizontalDrawings;
    trendRef.current = trendDrawings;
    onDeleteHorizontalRef.current = onDeleteHorizontal;
    onDeleteTrendRef.current = onDeleteTrend;
  }, [eraseMode, horizontalDrawings, trendDrawings, onDeleteHorizontal, onDeleteTrend]);

  // The currently visible price series — host for markers, price lines, and
  // the click→price lookup, so they follow whichever style is active. Common
  // methods (setMarkers / createPriceLine / coordinateToPrice) exist on every
  // series type, so the union needs no cast.
  const activePriceSeries = (type: ChartType = chartTypeRef.current) =>
    type === "line" ? lineRef.current : type === "area" ? areaRef.current : candleRef.current;

  // Create chart once
  useEffect(() => {
    if (!containerRef.current) return;
    const intraday = isIntraday(timeframe);
    // Intraday axis + crosshair render times in the EXCHANGE's local zone
    // (read live from the ref so a cross-ticker nav without remount stays
    // correct). lightweight-charts renders UTCTimestamps as UTC by default, so
    // without this a US 09:35 bar showed the UTC "13:35". Daily+ keeps the
    // library's default date formatter.
    const { tacca: intradayTick, mirino: intradayCrosshair } = formatiOraDiBorsa(() => exchangeTzRef.current);
    const assi = coloriAssi(temaScuroOra());
    const chart = createChart(containerRef.current, {
      // Touch handling. `vertTouchDrag` defaults to TRUE in
      // lightweight-charts, which means a vertical finger drag STARTED on the
      // chart pans the price scale instead of scrolling the page — on a phone
      // the chart is a wall you cannot scroll past, since it occupies most of
      // the viewport. Turning it off lets vertical drags fall through to the
      // page while horizontal drags still pan the time axis, which is the
      // gesture split every mobile charting app uses. Pinch-zoom
      // (`handleScale`) is untouched, and nothing changes on desktop where
      // scrolling is the wheel and panning is a pressed mouse move.
      handleScroll: { vertTouchDrag: false },
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: assi.testo,
        // Slightly larger axis font: the price label is now a native
        // price-scale badge (integrated + anti-overlap-stacked with the
        // EMA/BB badges). lightweight-charts has no per-series label
        // font, so bumping the shared axis font a notch gives the price
        // (and the others) a touch more presence while staying readable.
        fontSize: 13,
      },
      grid: {
        vertLines: { color: assi.griglia },
        horzLines: { color: assi.griglia },
      },
      rightPriceScale: { borderColor: assi.bordo },
      timeScale: {
        borderColor: assi.bordo,
        // Resting margin to the right of the last bar so the latest candle is
        // never glued to the border. The pan/zoom clamp (below) keeps the
        // symmetric bound on both edges.
        rightOffset: EDGE_MARGIN_BARS,
        // Intraday (5m / 30m / 1h) — show wall-clock time on the axis so the
        // user reads "09:35" instead of just the date. Daily+ timeframes keep
        // the date-only axis. The custom tickMarkFormatter renders that time
        // in the exchange's local zone (see intradayTick). Toggled via the
        // `timeframe` prop, re-applied at chart creation (the chart key forces a
        // fresh mount when this flips).
        timeVisible: intraday,
        secondsVisible: false,
        tickMarkFormatter: intraday ?intradayTick : undefined,
      },
      // Crosshair time label (bottom axis) also in exchange-local time.
      localization: intraday ?{ timeFormatter: intradayCrosshair } : undefined,
      // Free crosshair (was Magnet=1) so the Y-value badge tracks the
      // cursor's actual position rather than snapping to the candle close.
      // Per user request: "lascialo libero a prescindere dalla curva".
      crosshair: { mode: CrosshairMode.Normal },
      autoSize: true,
    });
    chartRef.current = chart;

    candleRef.current = chart.addCandlestickSeries({
      upColor: SU, downColor: GIU,
      borderUpColor: SU, borderDownColor: GIU,
      wickUpColor: SU, wickDownColor: GIU,
      // Native lastValue badge: the price is now ONE of the price-scale
      // badges, integrated with and anti-overlap-stacked against the
      // EMA/BB badges (no more separate floating DOM overlay that could
      // collide). It still reads as primary via the candle up/down
      // colour; the shared axis font bump gives it a touch more size.
      lastValueVisible: true,
      visible: chartType === "candle",
    });
    // Line / area close-price series for the alternate render styles. Created
    // right after the candle (same z-level, under the EMA/BB overlays) and
    // hidden unless their style is active. The area adds a soft gradient fill.
    lineRef.current = chart.addLineSeries({
      color: "#2563eb", lineWidth: 2,
      priceLineVisible: false, lastValueVisible: true,
      visible: chartType === "line",
    });
    areaRef.current = chart.addAreaSeries({
      lineColor: "#2563eb", lineWidth: 2,
      topColor: "rgba(37,99,235,0.28)", bottomColor: "rgba(37,99,235,0.02)",
      priceLineVisible: false, lastValueVisible: true,
      visible: chartType === "area",
    });
    // Benchmark overlay: a thin dashed line rebased to the stock's start;
    // data set later by its effect (empty when no benchmark is selected).
    benchmarkRef.current = chart.addLineSeries({
      color: benchmarkColor, lineWidth: 1, lineStyle: 2,
      priceLineVisible: false, lastValueVisible: true,
      crosshairMarkerVisible: false,
      title: benchmarkLabel ?? "",
      // Fuori dalla scala automatica: un confronto molto piu' mosso del titolo
      // schiacciava le candele (FA-223). La variazione si legge in legenda.
      autoscaleInfoProvider: () => null,
    });
    compareRef.current = chart.addLineSeries({
      color: compareColor, lineWidth: 1, lineStyle: 2,
      priceLineVisible: false, lastValueVisible: true,
      crosshairMarkerVisible: false,
      title: compareLabel ?? "",
      // Fuori dalla scala automatica: un confronto molto piu' mosso del titolo
      // schiacciava le candele (FA-223). La variazione si legge in legenda.
      autoscaleInfoProvider: () => null,
    });
    if (chartApiRef) chartApiRef.current = chart;
    // Indicator series: `lastValueVisible: true` shows a colored badge
    // on the right price-scale with the latest value — replaces the
    // previous on-chart `title` legend that overlapped the candles.
    // No `title` is set so the only label is the price-scale badge.
    // ⚠️ Niente cartellino sulla scala per medie e bande (FA-175, A-53): sulla
    // scala resta solo il prezzo, i valori stanno nella legenda.
    ema20Ref.current = chart.addLineSeries({
      priceLineVisible: false, lastValueVisible: false,
    });
    ema50Ref.current = chart.addLineSeries({
      priceLineVisible: false, lastValueVisible: false,
    });
    ema200Ref.current = chart.addLineSeries({
      priceLineVisible: false, lastValueVisible: false,
    });
    bbUpperRef.current = chart.addLineSeries({
      lineStyle: 2, priceLineVisible: false, lastValueVisible: false,
    });
    bbLowerRef.current = chart.addLineSeries({
      lineStyle: 2, priceLineVisible: false, lastValueVisible: false,
    });
    bbMiddleRef.current = chart.addLineSeries({
      priceLineVisible: false, lastValueVisible: false,
    });
    volumeRef.current = chart.addHistogramSeries({
      priceFormat: { type: "volume" },
      priceScaleId: "vol",
      color: "rgba(100,100,100,0.4)",
    });
    chart.priceScale("vol").applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });

    const clickHandler = (param: { point?: { x: number; y: number }; time?: Time }) => {
      const series = activePriceSeries();
      if (!param.point || !series) return;

      // Erase mode: delete the drawing closest to the click (within a pixel
      // tolerance). Horizontal lines hit-test on |priceToCoordinate - y|;
      // trend lines interpolate their price at the clicked time first.
      if (eraseRef.current) {
        const y = param.point.y;
        const TOL = 8; // px
        let best: { kind: "h" | "t"; id: number; d: number } | null = null;
        for (const h of horizontalRef.current ?? []) {
          const hy = series.priceToCoordinate(h.price);
          if (hy == null) continue;
          const d = Math.abs(hy - y);
          if (d <= TOL && (!best || d < best.d)) best = { kind: "h", id: h.id, d };
        }
        const t = param.time as number | undefined;
        if (t != null) {
          for (const tr of trendRef.current ?? []) {
            const lo = Math.min(tr.x1, tr.x2);
            const hi = Math.max(tr.x1, tr.x2);
            if (t < lo || t > hi || tr.x1 === tr.x2) continue;
            const price = tr.y1 + ((tr.y2 - tr.y1) * (t - tr.x1)) / (tr.x2 - tr.x1);
            const py = series.priceToCoordinate(price);
            if (py == null) continue;
            const d = Math.abs(py - y);
            if (d <= TOL && (!best || d < best.d)) best = { kind: "t", id: tr.id, d };
          }
        }
        if (best) {
          if (best.kind === "h") onDeleteHorizontalRef.current?.(best.id);
          else onDeleteTrendRef.current?.(best.id);
        }
        return;
      }

      const handler = onChartClickRef.current;
      if (!handler) return;
      const price = series.coordinateToPrice(param.point.y);
      if (price !== null && typeof price === "number") {
        // Emit the bar time too — the Line tool anchors a trend line's
        // X coordinate to it. `param.time` is undefined when the click
        // lands off the data range.
        handler(price, param.time as number | undefined);
      }
    };
    chart.subscribeClick(clickHandler);

    // Crosshair-move handler: emit OHLC tooltip data when the user
    // hovers a candle. Hides the tooltip when the cursor leaves the
    // plot area (param.time becomes undefined). Position is in chart-
    // container-local coordinates; the JSX below positions the
    // floating tooltip with absolute offsets relative to the same
    // container. Edge-flipping is done at render time, not here.
    const crosshairHandler = (param: { time?: Time }) => {
      // Off the plot (or on a gap) → revert the legend to the latest bar
      // instead of hiding it, so the corner always shows something. Signal
      // detail is hover-only, so it clears here.
      setTempoMirino(param.time ? (param.time as number) : null);
      if (!param.time) {
        setLegend(latestLegendRef.current);
        setHoverSignals(null);
        return;
      }
      // We use UTCTimestamp (number) throughout via dateToTime, so the
      // emitted Time is always a number even though the type union
      // includes BusinessDay/string. Cast for the Map lookup.
      const bar = barsByTimeRef.current.get(param.time as number);
      if (!bar) {
        setLegend(latestLegendRef.current);
        setHoverSignals(null);
        return;
      }
      // Δ% bar-over-bar (this close vs PREVIOUS close) — the canonical
      // D/D return on daily bars, period-over-period on intraday.
      const prevBar = bar.idx > 0 ? ohlcvRef.current[bar.idx - 1] : null;
      setLegend(barToLegend(bar, prevBar, timeframeRef.current, exchangeTzRef.current));
      setHoverSignals(signalsByTimeRef.current?.get(param.time as number) ?? null);
    };
    chart.subscribeCrosshairMove(crosshairHandler);

    // Register with the chart-sync orchestrator so pan/zoom AND the
    // crosshair propagate to the RSI / MACD sub-panels. Passing the candle
    // series lets the sync read the hovered price; passing `getBarCount` lets
    // the sync CLAMP pan/zoom to this pane's data extent (the clamp lives in
    // the sync, not per-chart, to avoid the inter-pane feedback judder — see
    // useChartSync). The returned cleanup detaches the listeners on unmount.
    const unregister = onReady?.(chart, {
      series: candleRef.current ?? undefined,
      getBarCount: () => ohlcvRef.current.length,
    });

    return () => {
      unregister?.();
      chart.unsubscribeClick(clickHandler);
      chart.unsubscribeCrosshairMove(crosshairHandler);
      chart.remove();
      if (chartApiRef) chartApiRef.current = null;
      chartRef.current = null;
      candleRef.current = null;
      lineRef.current = null;
      areaRef.current = null;
      benchmarkRef.current = null;
      compareRef.current = null;
      ema20Ref.current = null;
      ema50Ref.current = null;
      ema200Ref.current = null;
      bbUpperRef.current = null;
      bbMiddleRef.current = null;
      bbLowerRef.current = null;
      volumeRef.current = null;
    };
    // ohlcv + timeframe are read inside crosshairHandler via closure;
    // since this useEffect runs only on mount/unmount we read them
    // through a ref-stable lookup (barsByTimeRef + the timeframe prop
    // captured fresh at handler invocation time via the refs we set
    // below). The handler body only uses `barsByTimeRef.current` and
    // `ohlcv`/`timeframe` from the closure — both update on the
    // subsequent useEffect that mutates `barsByTimeRef`, so the
    // tooltip stays in sync without re-creating the chart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onReady]);

  // OHLCV data
  useEffect(() => {
    if (!candleRef.current || !volumeRef.current) return;
    // Rebuild the time → bar map for tooltip lookups. Indexed-by-time
    // matches what subscribeCrosshairMove emits, so the lookup is O(1).
    const map = new Map<number, OhlcvBar & { idx: number }>();
    ohlcv.forEach((b, idx) => {
      map.set(dateToTime(b.date) as unknown as number, { ...b, idx });
    });
    barsByTimeRef.current = map;
    // Seed/refresh the top-left legend with the latest bar (idle state).
    const lastBar = ohlcv[ohlcv.length - 1];
    const prevOfLast = ohlcv.length > 1 ? ohlcv[ohlcv.length - 2] : null;
    const latest = lastBar ? barToLegend(lastBar, prevOfLast, timeframe, exchangeTzRef.current) : null;
    latestLegendRef.current = latest;
    setLegend(latest);
    candleRef.current.setData(
      ohlcv.map((b) => ({
        time: dateToTime(b.date),
        open: b.open, high: b.high, low: b.low, close: b.close,
      })),
    );
    // Line / area render the close; kept fed even while hidden so a style
    // switch is instant (no re-fetch, no empty flash).
    const closeData = ohlcv.map((b) => ({ time: dateToTime(b.date), value: b.close }));
    lineRef.current?.setData(closeData);
    areaRef.current?.setData(closeData);
    volumeRef.current.setData(
      ohlcv.map((b) => ({
        time: dateToTime(b.date),
        value: b.volume,
        color: conAlfa(b.close >= b.open ? SU : GIU, 0.4),
      })),
    );
    // Initial visible window: clamp to the most recent N bars based on
    // timeframe so the user sees a sensible "default zoom" instead of
    // the full upstream history. `null` (e.g. timeframe=all) → fitContent.
    //
    // ⚠️ UNA VOLTA PER SERIE, non a ogni aggiornamento dei dati. Questo
    // effetto dipende da `ohlcv`, che cambia identita' da solo: la quotazione
    // in tempo reale ricostruisce l'array ogni ~15 s e la query si riaggiorna
    // dopo 30 s. Rimettere qui la finestra buttava zoom e posizione mentre
    // l'utente stava guardando — il difetto riportato il 2026-09-17. La
    // regola e il perche' stanno in `lib/chartInitialView`.
    const ts = chartRef.current?.timeScale();
    if (!ts) return;
    if (!deveAprireLaFinestra(finestraPer.current, serie, ohlcv.length)) return;
    finestraPer.current = serie;
    // Al primo caricamento, con autoSize, il grafico puo' non sapere ancora
    // quanto e' largo: si misura il riquadro, meno la scala dei prezzi.
    const larghezza = larghezzaGrafico(chartRef.current)
      ?? Math.max(0, (containerRef.current?.clientWidth ?? 0) - SCALA_PREZZI_PX);
    const barre = defaultVisibleBars(timeframe, larghezza);
    onAperturaRef.current?.(barre);
    const rest = defaultVisibleRange(ohlcv.length, barre);
    if (rest) ts.setVisibleLogicalRange(rest as never);
    else ts.fitContent();
  }, [ohlcv, timeframe, serie]);

  // Chart-type switch: show exactly one price series (candle / line / area).
  useEffect(() => {
    candleRef.current?.applyOptions({ visible: chartType === "candle" });
    lineRef.current?.applyOptions({ visible: chartType === "line" });
    areaRef.current?.applyOptions({ visible: chartType === "area" });
  }, [chartType]);

  // Benchmark overlay data.
  useEffect(() => {
    benchmarkRef.current?.setData(benchmarkLine);
  }, [benchmarkLine]);

  // Benchmark line colour + badge label.
  useEffect(() => {
    benchmarkRef.current?.applyOptions({ color: benchmarkColor, title: benchmarkLabel ?? "" });
  }, [benchmarkColor, benchmarkLabel]);

  // Compare-stock overlay data + style.
  useEffect(() => {
    compareRef.current?.setData(compareLine);
  }, [compareLine]);
  useEffect(() => {
    compareRef.current?.applyOptions({ color: compareColor, title: compareLabel ?? "" });
  }, [compareColor, compareLabel]);


  // EMA20
  useEffect(() => {
    if (!ema20Ref.current) return;
    ema20Ref.current.applyOptions({
      visible: styles.ema20.visible,
      color: styles.ema20.color,
      lineWidth: styles.ema20.width as 1 | 2 | 3 | 4,
    });
    ema20Ref.current.setData(pointsToChartData(indicators.ema20));
  }, [indicators.ema20, styles.ema20]);

  // EMA50
  useEffect(() => {
    if (!ema50Ref.current) return;
    ema50Ref.current.applyOptions({
      visible: styles.ema50.visible,
      color: styles.ema50.color,
      lineWidth: styles.ema50.width as 1 | 2 | 3 | 4,
    });
    ema50Ref.current.setData(pointsToChartData(indicators.ema50));
  }, [indicators.ema50, styles.ema50]);

  // EMA200
  useEffect(() => {
    if (!ema200Ref.current) return;
    ema200Ref.current.applyOptions({
      visible: styles.ema200.visible,
      color: styles.ema200.color,
      lineWidth: styles.ema200.width as 1 | 2 | 3 | 4,
    });
    ema200Ref.current.setData(pointsToChartData(indicators.ema200));
  }, [indicators.ema200, styles.ema200]);

  // Bollinger Bands (3 series share style)
  useEffect(() => {
    if (!bbUpperRef.current || !bbMiddleRef.current || !bbLowerRef.current) return;
    const w = styles.bb.width as 1 | 2 | 3 | 4;
    bbUpperRef.current.applyOptions({ visible: styles.bb.visible, color: styles.bb.color, lineWidth: w });
    bbMiddleRef.current.applyOptions({ visible: styles.bb.visible, color: styles.bb.color, lineWidth: w });
    bbLowerRef.current.applyOptions({ visible: styles.bb.visible, color: styles.bb.color, lineWidth: w });
    bbUpperRef.current.setData(pointsToChartData(indicators.bb_upper));
    bbMiddleRef.current.setData(pointsToChartData(indicators.bb_middle));
    bbLowerRef.current.setData(pointsToChartData(indicators.bb_lower));
  }, [indicators.bb_upper, indicators.bb_middle, indicators.bb_lower, styles.bb]);

  // Price alert lines (dashed). Hosted on the ACTIVE price series so they
  // stay visible in line / area mode too (a price line hides with its series).
  useEffect(() => {
    const series = activePriceSeries(chartType);
    if (!series) return;
    const created = priceAlerts
      .filter((pa) => pa.enabled && pa.triggered_at === null)
      .map((pa) =>
        series.createPriceLine({
          price: pa.target_price,
          color: pa.direction === "above" ? SU : GIU,
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: `${pa.direction === "above" ? "↑" : "↓"} ${formatMoney(pa.target_price, currency)}`,
        }),
      );
    return () => {
      // Allo smontaggio il grafico e' gia' stato tolto dal primo effetto (FA-223).
      if (!chartRef.current) return;
      created.forEach((line) => series.removePriceLine(line));
    };
  }, [priceAlerts, chartType, currency]);

  // Horizontal drawings — also hosted on the active series (see above).
  useEffect(() => {
    const series = activePriceSeries(chartType);
    if (!series) return;
    const created = horizontalDrawings.map((h) =>
      series.createPriceLine({
        price: h.price,
        color: "#6b7280",
        lineWidth: 1,
        lineStyle: 0,
        axisLabelVisible: true,
        title: `H ${formatMoney(h.price, currency)}`,
      }),
    );
    return () => {
      // Allo smontaggio il grafico e' gia' stato tolto dal primo effetto (FA-223).
      if (!chartRef.current) return;
      created.forEach((line) => series.removePriceLine(line));
    };
  }, [horizontalDrawings, chartType, currency]);

  // Trend lines (drawn with the "Linea" tool) — each is a 2-point line
  // series connecting the two clicked (time, price) points. Excluded
  // from autoscale so a steep line can't blow out the price range.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const created = trendDrawings
      // Skip degenerate (same-time) segments — a line series can't have
      // two points at the same timestamp.
      .filter((t) => t.x1 !== t.x2)
      .map((t) => {
        const s = chart.addLineSeries({
          color: "#2563eb",
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          autoscaleInfoProvider: () => null,
        });
        const pts = [
          { time: t.x1 as UTCTimestamp, value: t.y1 },
          { time: t.x2 as UTCTimestamp, value: t.y2 },
        ].sort((a, b) => (a.time as number) - (b.time as number));
        try {
          s.setData(pts);
        } catch {
          // Defensive: malformed persisted drawing — don't kill the chart.
        }
        return s;
      });
    return () => {
      created.forEach((s) => {
        try {
          chart.removeSeries(s);
        } catch {
          // chart torn down between render and cleanup — ignore.
        }
      });
    };
  }, [trendDrawings]);

  // Signal + earnings markers on the candles. Re-applied on data change too:
  // `setData` doesn't clear markers, but depending on `ohlcv` guarantees the
  // markers land after the series has the bars they anchor to. lightweight-
  // charts requires ONE array sorted ascending by time, so the two marker
  // sets are merged and re-sorted here.
  useEffect(() => {
    const series = activePriceSeries(chartType);
    if (!series) return;
    const merged = [...signalMarkers, ...earningsMarkers].sort(
      (a, b) => (a.time as number) - (b.time as number),
    );
    series.setMarkers(merged);
    return () => {
      // Clear on unmount / before re-apply so a timeframe switch (which
      // remounts) or a style switch never leaves orphaned markers behind.
      if (!chartRef.current) return;
      series.setMarkers([]);
    };
  }, [signalMarkers, earningsMarkers, ohlcv, chartType]);


  // I valori delle medie accese, alla barra della legenda (A-53).
  const medie: ValoreMedia[] = [];
  const voce = (nome: string, stile: { visible: boolean; color: string }, punti: IndicatorPoint[] | undefined) => {
    if (!stile.visible) return;
    const v = valoreAlla(punti, tempoMirino, dateToTime);
    if (v != null) medie.push({ nome, colore: stile.color, valore: v });
  };
  voce("EMA20", styles.ema20, indicators.ema20);
  voce("EMA50", styles.ema50, indicators.ema50);
  voce("EMA200", styles.ema200, indicators.ema200);
  voce("BB+", styles.bb, indicators.bb_upper);
  voce("BB−", styles.bb, indicators.bb_lower);

  return (
    <div className="flex h-full w-full flex-col">
      {/* FA-227: i valori stanno sopra il disegno, non sopra le candele. Due
          righe riservate, o l'arrivo dei dati farebbe saltare il grafico. */}
      <div className="min-h-11 shrink-0 px-2 py-1 sm:min-h-10">
        <OhlcLegend legend={legend} riga currency={currency} medie={medie} />
        {((isIntraday(timeframe) && fusoDiverso(exchangeTz)) || (confronti?.length ?? 0) > 0) && (
          <div className="flex flex-wrap gap-x-3.5 text-xs text-muted-foreground tabular-nums">
            {isIntraday(timeframe) && fusoDiverso(exchangeTz) && <span>{fusoDiverso(exchangeTz)}</span>}
            {confronti?.map((v) => <span key={v}>{v}</span>)}
          </div>
        )}
      </div>
      <div ref={containerRef} data-testid="area-prezzo" className="relative min-h-0 w-full flex-1">
        {/* Sopra il disegno resta solo cio' che segue il mirino. */}
        <div className="absolute top-2 left-2 z-10 flex flex-col items-start gap-1 pointer-events-none">
          {tempoMirino != null && (
            <MedieLegenda medie={medie} className="flex-col items-start rounded-md border bg-card/85 px-2 py-1 font-mono text-xs tabular-nums sm:hidden" />
          )}
          <SignalHoverPanel signals={hoverSignals} />
        </div>
      </div>
    </div>
  );
}
