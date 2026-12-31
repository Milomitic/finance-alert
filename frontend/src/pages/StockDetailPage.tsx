import type { IChartApi } from "lightweight-charts";
import { ArrowLeft, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import type { Alert, PriceAlert } from "@/api/types";
import { Card, CardContent } from "@/components/ui/card";
import { CardSkeleton } from "@/components/ui/card-skeleton";
import { useChartSync } from "@/hooks/useChartSync";
import { liveExtendIndicators } from "@/lib/liveIndicators";
import { mergeLiveQuoteIntoOhlcv } from "@/lib/liveOhlcvMerge";
import { alertBarIndex, buildEarningsMarkers, buildSignalOverlay } from "@/lib/signalMarkers";
import { avvisoConfronto, rebaseConfronto, voceConfronto } from "@/lib/benchmarkOverlay";
import { defaultVisibleRange } from "@/lib/chartClamp";
import { serieVisibile } from "@/lib/chartInitialView";
import { DEFAULT_RANGE, resolveRange, writeRange } from "@/lib/chartPrefs";
import { downloadChartPng } from "@/lib/chartExport";
import { defaultVisibleBars } from "@/lib/timeframeZoom";
import { schedeDelTitolo } from "@/lib/schedeStrumento";
import { useStockFundamentals } from "@/hooks/useStockFundamentals";
import { useMarketDetail } from "@/hooks/useMarketDetail";
import {
  useStockPriceAlerts,
} from "@/hooks/useStockPriceAlerts";
import { useLiveQuote } from "@/hooks/useLiveQuote";
import { useNowTick } from "@/hooks/useNowTick";
import { useInvioAvviso } from "@/hooks/useInvioAvviso";
import { useStockDetail } from "@/hooks/useStockDetail";
import { useStockDrawings } from "@/hooks/useStockDrawings";
import { useUltimoBuono } from "@/hooks/useUltimoBuono";
import { etichettaDurata } from "@/lib/durate";
import { AnalystTargetCard } from "@/components/stock/AnalystTargetCard";
import { CompanyOverviewCard } from "@/components/stock/CompanyOverviewCard";
import { DrawingToolbar, type DrawingMode } from "@/components/stock/DrawingToolbar";
import { ConfrontiTitoloCard } from "@/components/stock/ConfrontiTitoloCard";
import { FundamentalsCard } from "@/components/stock/FundamentalsCard";
import { InsidersAnalystCard } from "@/components/stock/InsidersAnalystCard";
import { InstitutionalHoldersCard } from "@/components/stock/InstitutionalHoldersCard";
import { MicroDataCard } from "@/components/stock/MicroDataCard";
import {
  IndicatorToggles,
  type IndicatorKey,
  type IndicatorState,
  type IndicatorStyle,
} from "@/components/stock/IndicatorToggles";
import { DEFAULT_INDICATOR_STATE } from "@/lib/indicatorState";
import { MacdPanel } from "@/components/stock/MacdPanel";
import { NewsCard } from "@/components/stock/NewsCard";
import { PriceAlertDialog } from "@/components/stock/PriceAlertDialog";
import { PriceAlertsStrip } from "@/components/stock/PriceAlertsStrip";
// PriceAlertsCard removed from the layout (per user feedback) — its
// slot in the right sidebar now hosts InsidersAnalystCard. Price-alert
// CRUD via dialog/chart-click still works (the import is no longer
// needed here because nothing on this page lists existing alerts).
import { PriceChart, type ChartType } from "@/components/stock/PriceChart";
import { cn } from "@/lib/utils";
import {
  ChartOptionsToolbar,
  TipoGrafico,
} from "@/components/stock/ChartOptionsToolbar";
import { BENCHMARKS } from "@/lib/benchmarks";
import { PulsanteStrumenti } from "@/components/stock/PulsanteStrumenti";
import { RangeSelector } from "@/components/stock/RangeSelector";
import { ResizableSection } from "@/components/stock/ResizableSection";
import { RsiPanel } from "@/components/stock/RsiPanel";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { StockAlertsHistoryCard } from "@/components/stock/StockAlertsHistoryCard";
import { StockHeader } from "@/components/stock/StockHeader";
import { aggiungiRecente } from "@/lib/titoliRecenti";
import { EtfHoldingsCard } from "@/components/stock/EtfHoldingsCard";
import { StockScoreCard } from "@/components/stock/StockScoreCard";
import { StockTechnicalCard } from "@/components/stock/StockTechnicalCard";
import { TechnicalKpiCard } from "@/components/stock/TechnicalKpiCard";
import { useTitoloScheda } from "@/hooks/useTitoloScheda";
import { QueryError } from "@/components/ui/query-error";
import { DatoFermo } from "@/components/ui/dato-fermo";
import { Button } from "@/components/ui/button";

/** Soglia «oltre il Full HD», in pixel.
 *
 * ⚠️ 1921 e non 1920: «maggiore di Full HD» significa OLTRE, e a 1920 netti la
 * colonna destra vale ~620px — ancora stretta per due schede di score
 * affiancate.
 *
 * ⚠️ Deve coincidere col breakpoint `over-fhd` di `tailwind.config.js`, che
 * governa la META' in CSS di questo stesso cambio (la griglia degli score).
 * Due soglie che divergono aprirebbero una finestra di larghezze in cui il
 * profilo e' gia' salito nell'intestazione e gli score sono ancora impilati.
 * `stockDetailLayout.test.ts` legge entrambi i file e li confronta. */
export const OVER_FHD_PX = 1921;

export default function StockDetailPage() {
  const now = useNowTick(60_000);
  const { ticker = "" } = useParams<{ ticker: string }>();
  useTitoloScheda(ticker ? ticker.toUpperCase() : null);
  const [searchParams, setSearchParams] = useSearchParams();
  // v2 timeframe vocabulary: default to 1d (was "1y" range). Backend
  // accepts 30m/1h/1d/1w/1m/all, with legacy keys (incl. 4h) still
  // mapped for bookmarked URLs. See `services/timeframe_service`.
  // L'URL vince sulla preferenza salvata: un link `?range=1h` deve aprirsi a
  // 1h per chi lo riceve, altrimenti due persone guardano grafici diversi
  // dallo stesso indirizzo e chi lo ha mandato non puo accorgersene.
  const range = resolveRange(searchParams.get("range"));

  const detail = useStockDetail(ticker, range);
  // Se la durata nuova fallisce la pagina resta su cio' che aveva; l'errore sta
  // nel riquadro del grafico (FA-223).
  const dati = useUltimoBuono(ticker, detail.data, detail.isPlaceholderData);
  // Anche durante un nuovo tentativo della durata fallita: senza, le barre di
  // prima ricomparirebbero a ogni giro.
  const graficoFallito = (detail.isError && detail.data === undefined)
    || (detail.isPlaceholderData && (detail.errorUpdateCount ?? 0) > 0);
  // Fra i recenti (FA-112) solo quando il titolo esiste davvero: un indirizzo
  // sbagliato non deve finire nella lista della home e della ricerca.
  const caricato = detail.data !== undefined;
  useEffect(() => {
    if (caricato) aggiungiRecente(ticker);
  }, [ticker, caricato]);
  const priceAlertsQuery = useStockPriceAlerts(ticker);
  const drawings = useStockDrawings(ticker);
  // Live quote drives the chart's rightmost candle merge (see
  // mergeLiveQuoteIntoOhlcv). The query is also used by StockHeader;
  // both calls share the same React-Query cache entry so this doesn't
  // duplicate the upstream yfinance request.
  const live = useLiveQuote(ticker);
  const mergedOhlcv = useMemo(
    // Fallita la durata nuova, le barre sono di quella vecchia: la quotazione
    // non si innesta.
    () => mergeLiveQuoteIntoOhlcv(dati?.ohlcv ?? [], graficoFallito ? undefined : live.data, range),
    [dati?.ohlcv, graficoFallito, live.data, range],
  );
  /* La SERIE a schermo, per i tre grafici. Decide quando rimettere la vista
   * d'apertura — cioe' quasi mai: `mergedOhlcv` cambia identita' a ogni
   * quotazione live (~15 s), e prima questo bastava a buttare lo zoom
   * dell'utente. `isPlaceholderData` la tiene nulla mentre a schermo ci sono
   * ancora le barre del timeframe precedente, altrimenti la finestra si
   * calcolerebbe sul numero di barre sbagliato. Vedi `lib/chartInitialView`. */
  const serieGrafico = serieVisibile(ticker, range, !detail.isPlaceholderData);
  /* La `key` dei tre grafici. La sola durata non bastava: il grafico nasceva con
   * le barre di PRIMA, all'arrivo delle nuove l'asse conteneva per un istante le
   * due serie insieme e la sincronia «correggeva» la vista a 8 candele. */
  const chiaveGrafico = `${range}|${detail.isPlaceholderData ? "attesa" : "pronto"}`;
  // Stale-intraday detection: last sub-daily bar older than 3 calendar days
  // while the (DB-served) daily feed is fine → upstream intraday gap. The
  // banner above the chart names the cutoff date instead of letting the
  // chart silently end days in the past.
  const staleIntradayDate = useMemo(() => {
    if (graficoFallito || !(range === "5m" || range === "30m" || range === "1h")) return null;
    const last = mergedOhlcv[mergedOhlcv.length - 1];
    if (!last?.date) return null;
    const lastMs = new Date(last.date).getTime();
    if (!Number.isFinite(lastMs)) return null;
    const ageDays = (now - lastMs) / 86_400_000;
    if (ageDays <= 3) return null;
    return new Date(lastMs).toLocaleDateString("it-IT", { day: "numeric", month: "short" });
  }, [graficoFallito, mergedOhlcv, range, now]);
  // Extend the backend (EOD) indicator series with a live tail so EMA / BB /
  // RSI / MACD reach the same in-session candle the chart shows. Patches only
  // the last point — history is left exactly as the backend computed it.
  const liveIndicators = useMemo(
    () =>
      dati ? liveExtendIndicators(dati.indicators, mergedOhlcv) : null,
    [dati, mergedOhlcv],
  );
  /* ⚠️ Oltre il Full HD la pagina si RIORGANIZZA, non si limita a stirarsi.
   *
   * La colonna destra e' l'`1fr` di `[2fr_1fr]`: a 1440px vale 375px, che
   * divisi in due lasciano ~133px per scheda — il commento qui sotto lo
   * documenta gia' come insufficiente. A 2560px la stessa colonna vale ~830px
   * e il vincolo sparisce, quindi le due schede di score tornano affiancate,
   * il profilo sale dentro l'intestazione e i segnali scendono sotto gli
   * score.
   *
   * ⚠️ In JS e non solo in CSS perche' cambia CHI sta DOVE, non come appare:
   * il profilo viene montato in un genitore diverso. Con le classi si
   * monterebbe due volte — due fetch, due alberi — e una delle due copie
   * sarebbe sempre nascosta ma misurata e letta dagli assistivi.
   *
   * ⚠️ Il valore deve coincidere col breakpoint `over-fhd` di Tailwind, usato
   * per la griglia degli score. Un test lo pinna, perche' due soglie che
   * divergono darebbero una finestra in cui il profilo e' nell'intestazione e
   * gli score sono ancora impilati. */
  const oltreFhd = useMediaQuery(`(min-width: ${OVER_FHD_PX}px)`);

  // Signal markers overlay: map the stock's alert history onto the chart bars
  // so the user sees WHERE each detector fired (arrow per bar, tone by
  // majority) with a hover panel of detector · Forza · realized outcome.
  const signalOverlay = useMemo(
    () => buildSignalOverlay(mergedOhlcv, dati?.alerts_history ?? []),
    [mergedOhlcv, dati?.alerts_history],
  );
  // Earnings "E" flags. Reuses the fundamentals query the FundamentalsCard
  // already loads (shared queryKey → no extra request); the earnings list is
  // the report dates + EPS surprise.
  const fundamentals = useStockFundamentals(ticker);
  const earningsMarkers = useMemo(
    () => buildEarningsMarkers(mergedOhlcv, fundamentals.data?.earnings ?? []),
    [mergedOhlcv, fundamentals.data?.earnings],
  );
  // Benchmark overlay: fetch the selected index (same timeframe) via the
  // curated markets endpoint, then rebase its closes onto the stock's start
  // price so the divergence reads as relative performance.
  const [benchmark, setBenchmark] = useState(""); // "" = no overlay
  const chartApiRef = useRef<IChartApi | null>(null);
  // Le dice il grafico quando apre la finestra: su telefono sono meno (FA-223).
  const [barreAperte, setBarreAperte] = useState<number | null>();
  const barreInVista = barreAperte === undefined ? defaultVisibleBars(range) : barreAperte;
  /* Riporta la vista dove il grafico si apre. Usa `defaultVisibleRange`, cioe
   * LA STESSA funzione dell'effetto di caricamento: un reset che atterra dove
   * il grafico non parte mai non e un reset.
   *
   * Basta agire sul grafico principale: RSI e MACD ricevono la finestra da
   * `useChartSync`, che la propaga gia clampata ai loro conteggi di barre. */
  const resetZoom = useCallback(() => {
    const ts = chartApiRef.current?.timeScale();
    if (!ts) return;
    const rest = defaultVisibleRange(mergedOhlcv.length, barreInVista);
    if (rest) ts.setVisibleLogicalRange(rest as never);
    else ts.fitContent();
  }, [mergedOhlcv.length, barreInVista]);
  /* FA-066 — «Mostra sul grafico» dal dialogo di un segnale. La barra viene da
   * `alertBarIndex`, cioe' la stessa regola che posa la freccia; la finestra e'
   * larga quanto quella d'apertura del timeframe, cosi' il segnale si legge
   * nel suo contesto e non in un primo piano che nessun altro zoom produce. */
  const grafico = useMemo(
    () => ({
      has: (a: Alert) => alertBarIndex(mergedOhlcv, a) !== null,
      show: (a: Alert) => {
        const chart = chartApiRef.current;
        const i = alertBarIndex(mergedOhlcv, a);
        if (!chart || i === null) return;
        const meta = Math.round((barreInVista ?? mergedOhlcv.length) / 2);
        chart.timeScale().setVisibleLogicalRange({ from: i - meta, to: i + meta } as never);
        // Il grafico e la scheda dei segnali non stanno nella stessa
        // schermata: misurato nel collaudo in browser (2026-09-16), a 375px il
        // grafico e' ~3.900px SOTTO la riga cliccata. Senza, il bottone
        // sposterebbe una vista che nessuno sta guardando. `nearest` funziona
        // in entrambi i versi.
        chart.chartElement().scrollIntoView({ block: "nearest", behavior: "smooth" });
      },
    }),
    [mergedOhlcv, barreInVista],
  );
  const benchmarkDetail = useMarketDetail(benchmark, range);
  // Le barre con cui il grafico si apre: la base dei confronti sta li' dentro.
  // Le due serie devono essere della STESSA durata: durante un cambio (o se e'
  // fallito) una delle due ha ancora le barre di prima, e le percentuali in
  // legenda sarebbero di due scale diverse.
  const titoloIndietro = detail.isPlaceholderData || graficoFallito;
  const barreIndice = benchmark && !titoloIndietro && !benchmarkDetail.isPlaceholderData
    ? benchmarkDetail.data?.bars : undefined;
  const confrontoIndice = useMemo(
    () => rebaseConfronto(mergedOhlcv, barreIndice ?? [], barreInVista),
    [mergedOhlcv, barreIndice, barreInVista],
  );
  const benchmarkLabel = BENCHMARKS.find((b) => b.symbol === benchmark)?.label;
  // Multi-ticker compare: overlay another stock, rebased the same way. Its
  // range-matched OHLCV comes from the same detail endpoint (enabled only when
  // a ticker is entered).
  const [compareTicker, setCompareTicker] = useState("");
  const compareDetail = useStockDetail(compareTicker, range, !!compareTicker);
  const barreConfronto = compareTicker && !titoloIndietro && !compareDetail.isPlaceholderData
    ? compareDetail.data?.ohlcv : undefined;
  const confrontoTitolo = useMemo(
    () => rebaseConfronto(mergedOhlcv, barreConfronto ?? [], barreInVista),
    [mergedOhlcv, barreConfronto, barreInVista],
  );
  const vociConfronto = [
    voceConfronto(benchmarkLabel ?? benchmark, ticker.toUpperCase(), confrontoIndice),
    voceConfronto(compareTicker, ticker.toUpperCase(), confrontoTitolo),
  ].filter((v): v is string => v !== null);
  const avvisiConfronto = [
    benchmark && !titoloIndietro ? avvisoConfronto(benchmarkLabel ?? benchmark, benchmarkDetail, confrontoIndice.punti.length) : null,
    compareTicker && !titoloIndietro ? avvisoConfronto(compareTicker, compareDetail, confrontoTitolo.punti.length) : null,
  ].filter((v) => v !== null);

  const [indicators, setIndicators] = useState<IndicatorState>(DEFAULT_INDICATOR_STATE);
  const [chartType, setChartType] = useState<ChartType>("candle");
  // Phone-only: the chart toolbar is five wrapped rows of chrome (timeframe,
  // render options, benchmark, 5 indicator chips, 4 drawing tools) which
  // pushed the CHART — the reason the page exists — off the first screen.
  // Collapsed by default on phones; `sm:contents` below makes this wrapper
  // vanish from layout at sm+, so the desktop toolbar is byte-for-byte what
  // it was.
  const [toolsOpen, setToolsOpen] = useState(false);
  const [mode, setMode] = useState<DrawingMode>("none");
  const [pendingPrice, setPendingPrice] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  /* Null = creazione (il click sul grafico porta il prezzo), altrimenti e' il
     price alert che si sta modificando. Lo stesso dialog serve entrambi i
     casi: era gia' costruito per farlo — accetta `editing`, cambia titolo e
     pulsante — e nessuno gliela passava. */
  const [editingAlert, setEditingAlert] = useState<PriceAlert | null>(null);
  const avviso = useInvioAvviso(ticker, editingAlert, () => setDialogOpen(false));
  // Line tool: the first clicked point, awaiting the second click that
  // completes the trend line. Cleared whenever we leave "trend" mode.
  const [pendingTrend, setPendingTrend] = useState<{ x: number; y: number } | null>(null);
  /* Uscire dalla modalita' «trend» abbandona il primo punto gia' cliccato.
   * In render perche' il punto in sospeso e' DISEGNATO sul grafico: da effect
   * resterebbe visibile un fotogramma dopo il cambio di strumento, cioe' un
   * segno che l'utente non puo' piu' completare ne' capire. */
  const [modePrec, setModePrec] = useState(mode);
  if (mode !== modePrec) {
    setModePrec(mode);
    if (mode !== "trend") setPendingTrend(null);
  }

  // Chart-sync orchestrator: PriceChart + RsiPanel + MacdPanel each
  // register with this on mount, the hook then forwards every pan/zoom
  // event from any one chart to the others so the time axis stays
  // anchored across the stack. Stable across renders — safe to pass as
  // a prop without re-mounting the children.
  const registerChart = useChartSync();

  const onIndicatorChange = (key: IndicatorKey, next: IndicatorStyle) =>
    setIndicators((prev) => ({ ...prev, [key]: next }));

  const handleChartClick = (price: number, time?: number) => {
    if (mode === "alert") {
      setPendingPrice(price);
      setEditingAlert(null);
      setDialogOpen(true);
      setMode("none");
    } else if (mode === "hline") {
      drawings.addHorizontal(Math.round(price * 100) / 100);
      setMode("none");
    } else if (mode === "trend") {
      // Two-click line: capture the first (time, price), then on the
      // second click commit the segment and exit the tool. `time` is the
      // bar's UTC-seconds timestamp; clicks off the data range are ignored.
      if (time == null) return;
      if (!pendingTrend) {
        setPendingTrend({ x: time, y: price });
      } else if (time !== pendingTrend.x) {
        // Need two DISTINCT bars — a same-bar (vertical) segment has
        // duplicate timestamps which a line series can't render.
        drawings.addTrend(pendingTrend.x, pendingTrend.y, time, price);
        setPendingTrend(null);
        setMode("none");
      }
    }
  };

  // First-paint skeleton — mirrors the stock-detail layout so the
  // transition loaded→data fills in content rather than reflowing. The
  // page is essentially `[1fr_320px]` (main chart column + right
  // sidebar of context cards) under a sticky header.
  // FA-226: nuovo tentativo senza dati = di nuovo «pending»; il riquadro
  // d'errore resta finche' non arriva qualcosa.
  const giaFallita = !dati && (detail.isError || (detail.errorUpdateCount ?? 0) > 0);
  if (detail.isLoading && !dati && !giaFallita) {
    return (
      // ⚠️ La `key` NON e' decorativa (FA-106). Scheletro e pagina hanno la
      // stessa radice e un `<div className="grid…">` nella stessa posizione:
      // senza chiavi diverse React RIUSA quel nodo e lo trasforma nella
      // griglia vera. Per il browser e' lo stesso elemento che salta di 75px,
      // e con uno scheletro alto 2.600px la scossa valeva CLS 0,83 su un
      // tablet — il RUM in produzione diceva 0,98. Con le chiavi lo scheletro
      // viene smontato: nodi nuovi, nessuna scossa.
      <div key="scheletro" className="space-y-3">
        {/* Le stesse griglie della pagina (FA-227, stati/ST13). */}
        <CardSkeleton label={ticker?.toUpperCase()} rows={3} className="h-[180px]" />
        <div className="grid dense-3:grid-cols-[1fr_480px] gap-3 [&>*]:min-w-0">
          <CardSkeleton label="GRAFICO PREZZO" rows={10} strongHeader className="h-[600px]" />
          <div className="grid content-start gap-3 lg:grid-cols-2 dense-3:grid-cols-1 [&>*]:min-w-0">
            <CardSkeleton label="STOCK SCORE" rows={6} strongHeader className="h-[252px]" />
            <CardSkeleton label="VALUTAZIONE TECNICA" rows={6} strongHeader className="h-[252px]" />
            <CardSkeleton label="KPI TECNICI" rows={5} strongHeader className="h-[260px]" />
            <CardSkeleton label="SUPERINVESTOR / FONDI" rows={6} strongHeader className="h-[260px]" />
          </div>
        </div>
        <div className="grid lg:grid-cols-3 gap-3 [&>*]:min-w-0">
          <CardSkeleton label="FONDAMENTALI" rows={6} strongHeader className="h-[260px]" />
          <CardSkeleton label="VALUTAZIONE" rows={6} strongHeader className="h-[260px]" />
          <CardSkeleton label="NEWS" rows={6} strongHeader className="h-[260px]" />
        </div>
      </div>
    );
  }

  if (!dati) {
    return (
      <Card>
        <CardContent className="p-6">
          <QueryError message={`di ${ticker.toUpperCase()}: verifica che sia in catalogo`}
            errore={detail.error} onRetry={() => detail.refetch()} isRetrying={detail.isFetching} />
        </CardContent>
      </Card>
    );
  }

  const d = dati;
  // Un ETF non ha bilanci, consenso o insider propri (lib/schedeStrumento).
  const schede = schedeDelTitolo(ticker, d.stock.instrument_type);
  // ⚠️ Classi letterali, una per forma: il purger non vede quelle composte.
  const rigaSchede =
    schede.fondamentali && schede.analisti
      ? "lg:grid-cols-[1.5fr_1fr_1fr_1fr]"
      : schede.news
        ? "lg:grid-cols-2"
        : "lg:grid-cols-1";
  // Live-extended indicator series (falls back to the raw backend series).
  const ind = liveIndicators ?? d.indicators;
  const priceAlerts: PriceAlert[] = priceAlertsQuery.data ?? [];
  const lastClose = d.kpis.last_close ?? 0;

  const hasMacd = (d.indicators.macd_line?.length ?? 0) > 0;

  return (
    <div key="pagina" className="space-y-3">
      {/* Il titolo della pagina per chi la legge con un lettore di schermo
          (E-01): a schermo il ticker e il nome stanno nell'intestazione. */}
      <h1 className="sr-only">{d.stock.ticker} · {d.stock.name}</h1>
      {/* L'errore di un cambio di durata sta nel riquadro del grafico. */}
      {!graficoFallito && <DatoFermo q={detail} />}
      {/* Il ritorno al contesto di provenienza.
          Modello copiato da `SectorDetailPage` e `InstitutionalDetailPage`,
          che lo avevano gia: un `<Link>` verso la pagina padre invece di un
          `navigate(-1)`, perche dice DOVE porta ed e l'unico dei due che
          funziona su un caricamento diretto, dove la storia del browser e
          vuota — cioe' esattamente quando si apre un link ricevuto. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/stocks"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Screener
        </Link>
        {/* U4 (2026-12-03): lo Studio sulla storia di questo titolo. */}
        <Link to={`/studio?simbolo=${encodeURIComponent(d.stock.ticker)}&modello=cali`}
          className="text-sm font-medium text-primary hover:underline">
          Studia la sua storia →
        </Link>
      </div>
      {/* Top hero row: identity/price header (left, 2fr) + the Stock score and
          Technical score cards sharing the right column (1fr, split 50/50).
          The [2fr_1fr] template MATCHES the Company-overview / Segnali row
          below, so the right rail (score+tech above, Segnali below) lines up
          by column — the two score cards together span exactly the Segnali
          card's width. */}
      {/* FA-227: fino al Full HD la testata sta da sola, alta quanto il suo
          contenuto, e i punteggi vanno nella colonna accanto al grafico. */}
      {!oltreFhd ? (
        <StockHeader stock={d.stock} kpis={d.kpis} suEtoro={d.su_etoro} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr] over-fhd:grid-cols-[1.8fr_1fr] gap-3 items-stretch [&>*]:min-w-0">
          <StockHeader
            stock={d.stock}
            kpis={d.kpis}
            suEtoro={d.su_etoro}
            sotto={
              oltreFhd ? (
                <CompanyOverviewCard ticker={ticker} stock={d.stock} variante="nudo" />
              ) : undefined
            }
          />
          {/* ⚠️ Il breakpoint e' `lg:grid-cols-1`, e non e' un dettaglio.
              Il commento precedente descriveva GIA' questo difetto — "side by
              side these two got ~170px each... the Qualità gauge collided with
              its risk badge, Top N% del settore was cut mid-sentence" — e lo
              risolveva solo sotto `sm`. Ma la colonna e' stretta proprio DA `lg`
              in su, dove diventa l'`1fr` di `[2fr_1fr]`: a 1440px il contenuto
              e' 1136px, la colonna 375px, meno il gap e il padding restano
              **~133px di contenuto utile per scheda**, cioe' meno dei ~170px che
              il commento gia' definiva insufficienti.

              Da qui i valori disegnati SOPRA le etichette: `Sostenib45lità`,
              `Valore71`. Non troncati accanto — sovrapposti.

              Sotto `lg` la colonna e' invece a tutta pagina, quindi li' due
              schede affiancate ci stanno e `sm:grid-cols-2` resta giusto. */}
          <div className="flex flex-col gap-3 min-w-0">
            {/* Le due colonne `over-fhd` chiudono la finestra descritta sopra: oltre
                i 1920px la colonna vale ~830px, cioe' ~410px per scheda, sopra
                i ~170px che il commento definiva insufficienti. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 over-fhd:grid-cols-[1.1fr_1fr] gap-3 items-stretch [&>*]:min-w-0">
              <StockScoreCard ticker={ticker} />
              <StockTechnicalCard ticker={ticker} />
            </div>
            {/* I segnali scendono SOTTO gli score affiancati, restando nella
                stessa colonna: e' la stessa lettura di prima (presente sopra,
                passato sotto) senza la riga separata, che oltre il Full HD
                resterebbe con la meta' sinistra vuota. */}
            {oltreFhd && (
              <div className="flex-1 min-h-[220px]">
                <StockAlertsHistoryCard alerts={d.alerts_history} ticker={ticker} chart={graficoFallito ? undefined : grafico} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Il grafico subito sotto l'intestazione (C-39, A-36). Stava all'ottavo
          posto, dopo profilo, fondamentali, valutazione, notizie, analisti e
          confronti: misurato in produzione partiva a 2.151px a 1440 e a 6.838px
          su telefono, sopra la piega solo a 4K. E' cio' per cui si apre la
          pagina, e lo scheletro di caricamento lo metteva gia' qui: la pagina
          vera saltava sotto lo scheletro. */}
      {/* min-w-0 on the Card: a grid ITEM defaults to `min-width: auto`, i.e.
          it refuses to shrink below its own min-content. The chart card's
          min-content is the toolbar row, which is wider than a phone — so the
          card dilated past the viewport and dragged the chart (and its right
          price scale) off-screen with it. This is invisible in the class list
          because it is a CSS default, not a utility. */}
      {/* Due colonne solo da 1400px (FA-227): fra 1024 e 1399, con la barra laterale e 480px
          a destra, il grafico si riduceva a 124px e i comandi finivano sotto. */}
      <div className="grid dense-3:grid-cols-[1fr_480px] gap-3 [&>*]:min-w-0">
        <Card className="min-w-0">
          <CardContent className="p-4">
            {/* Single-row toolbar with three balanced clusters: timeframe
                pinned LEFT, indicators CENTERED, drawing tools pinned
                RIGHT. The centering is done with `mx-auto` on the middle
                group — in a flex row its two auto margins split the free
                space equally, so the indicators sit centred between the
                left/right clusters (and wrap gracefully when space runs
                out). All controls share the 32px (h-8) height. */}
            <div className="flex items-center flex-wrap gap-x-3 gap-y-2 mb-2 min-w-0">
              {/* LEFT — timeframe + chart-render options */}
              <RangeSelector
                value={range}
                onChange={(r) => {
                  writeRange(r);
                  // ⚠️ `replace`, non una voce di cronologia nuova. Difetto
                  // riportato dall'utente il 2026-09-17: cambiando timeframe
                  // la pagina tornava in cima. `useScrollRestoration` porta a
                  // zero lo scorrimento a ogni PUSH — una pagina nuova comincia
                  // dall'alto — e questa e' la stessa pagina con un'altra
                  // vista, come i filtri altrove. In piu' evitiamo che
                  // «indietro» debba ripercorrere un timeframe alla volta.
                  setSearchParams({ range: r }, { replace: true });
                }}
              />
              {/* Phone-only disclosure. The timeframe stays out (it is the one
                  control that gets used on every visit); everything else hides
                  behind this until asked for. */}
              <TipoGrafico chartType={chartType} onChartType={setChartType} />
              <PulsanteStrumenti aperto={toolsOpen} onCambia={() => setToolsOpen((o) => !o)} nascosto="over-fhd:hidden" />
              {/* `sm:contents` is the crux: at sm+ this wrapper is removed from
                  layout entirely and its children become direct flex items of
                  the row above — i.e. the desktop toolbar is unchanged. On a
                  phone it is a full-width wrapping row, shown on demand. */}
              <div
                className={cn(
                  toolsOpen
                    ? "flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-2"
                    : "hidden",
                  "over-fhd:contents",
                )}
              >
              <ChartOptionsToolbar
                benchmark={benchmark}
                onBenchmark={setBenchmark}
                compareTicker={compareTicker}
                onCompareTicker={setCompareTicker}
                avvisi={avvisiConfronto}
                onExport={() =>
                  downloadChartPng(chartApiRef.current, `${ticker}-${range}.png`)
                }
                onResetZoom={resetZoom}
              />
              {/* CENTER — indicators */}
              <div className="mx-auto flex items-center gap-2 flex-wrap justify-center">
                <span className="text-[0.7059rem] uppercase tracking-wider font-semibold text-muted-foreground shrink-0 hidden md:block">
                  Indicatori
                </span>
                <IndicatorToggles
                  state={indicators}
                  onChange={onIndicatorChange}
                  periods={d.indicators.periods}
                />
              </div>
              {/* RIGHT — drawing tools (+ live hint for the Line tool).
                  `shrink-0` only from sm: the four tools are ~360px wide, more
                  than a phone's ~327px of usable row, so on a phone the group
                  must be allowed to wrap instead of overflowing the page. */}
              <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap sm:shrink-0 min-w-0">
                {mode === "trend" && (
                  <span className="text-[0.7059rem] font-medium text-blue-600 animate-pulse whitespace-nowrap">
                    {pendingTrend ? "Clicca il 2° punto" : "Clicca il 1° punto"}
                  </span>
                )}
                {mode === "erase" && (
                  <span className="text-[0.7059rem] font-medium text-rose-600 animate-pulse whitespace-nowrap">
                    Clicca una linea da cancellare
                  </span>
                )}
                <DrawingToolbar
                  mode={mode}
                  onSetMode={setMode}
                  onClearAll={drawings.clearAll}
                />
              </div>
              </div>
            </div>

            {/* Stale-intraday banner: yfinance's intraday endpoint can stop
                serving a symbol while the daily feed stays healthy (observed
                on VSCO, frozen at June 1 upstream). Without this notice the
                chart silently shows days-old candles. >3 calendar days
                tolerates a normal weekend gap (~2.7d Fri close → Mon open). */}
            {staleIntradayDate && (
              <div className="mb-2 flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-400">
                <span>
                  Dati intraday non disponibili dopo il {staleIntradayDate} (fonte dati).
                </span>
                <Button
                  variant="testo" size="testo"
                  onClick={() => {
                    writeRange(DEFAULT_RANGE);
                    // Stessa ragione del selettore qui sopra: cambia la vista,
                    // non la pagina.
                    setSearchParams({ range: DEFAULT_RANGE }, { replace: true });
                  }}
                >
                  Passa a 1G per dati aggiornati
                </Button>
              </div>
            )}
            {/* Price chart — resizable; 504px: 460 di disegno piu' la riga dei valori */}
            {graficoFallito ? (
              <div className="h-[504px] flex items-center justify-center rounded-md border border-border/50 text-center">
                <QueryError message={`del grafico a ${etichettaDurata(range)}`} errore={detail.error}
                  onRetry={() => detail.refetch()} isRetrying={detail.isFetching} />
              </div>
            ) : mergedOhlcv.length < 2 ? (
              <div className="h-[504px] flex items-center justify-center text-sm text-muted-foreground border border-border/50 rounded-md">
                Dati insufficienti per il chart
              </div>
            ) : (
              // 460 di disegno piu' la riga dei valori (FA-227).
              <ResizableSection defaultHeight={504} minHeight={280}>
                {/* Timeframe-switch feedback: `placeholderData` keeps the
                    previous range's bars on screen while the new ones load
                    (intraday hits yfinance live → can take seconds). Without
                    a cue the click looks ignored. Show a small badge while a
                    refetch runs over stale/placeholder data. */}
                {detail.isFetching && detail.isPlaceholderData && (
                  <div className="absolute top-2 right-2 z-20 flex items-center gap-1.5 rounded-md border bg-card/90 backdrop-blur-sm px-2 py-1 text-xs text-muted-foreground shadow-sm pointer-events-none">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    Aggiornamento…
                  </div>
                )}
                {/* `chiaveGrafico` rimonta i tre grafici a ogni cambio di durata:
                    senza, gli effetti sui dati girano in ordine arbitrario e si
                    propagano a vicenda finestre vecchie. Cambia anche quando le
                    barre passano da segnaposto a definitive (FA-223): grafico
                    nuovo, dati nuovi, una finestra sola. */}
                <PriceChart
                  key={chiaveGrafico}
                  ohlcv={mergedOhlcv}
                  serie={serieGrafico}
                  currency={d.stock.currency}
                  indicators={ind}
                  styles={{
                    ema20: indicators.ema20,
                    ema50: indicators.ema50,
                    ema200: indicators.ema200,
                    bb: indicators.bb,
                  }}
                  priceAlerts={priceAlerts}
                  horizontalDrawings={drawings.drawings.horizontal}
                  trendDrawings={drawings.drawings.trend}
                  onChartClick={handleChartClick}
                  onReady={registerChart}
                  timeframe={range}
                  signalMarkers={signalOverlay.markers}
                  signalsByTime={signalOverlay.byTime}
                  earningsMarkers={earningsMarkers}
                  chartType={chartType}
                  benchmarkLine={confrontoIndice.punti}
                  benchmarkLabel={benchmarkLabel}
                  compareLine={confrontoTitolo.punti}
                  confronti={vociConfronto}
                  onApertura={setBarreAperte}
                  compareLabel={compareTicker || undefined}
                  chartApiRef={chartApiRef}
                  eraseMode={mode === "erase"}
                  onDeleteHorizontal={drawings.removeHorizontal}
                  onDeleteTrend={drawings.removeTrend}
                  exchangeTz={d.exchange_tz ?? "UTC"}
                />
              </ResizableSection>
            )}

            {/* I price alert del titolo, gestibili dove sono disegnati. Non
                una card nella sidebar: quella e' stata rimossa su richiesta
                ("non vale una card intera"), e questa riga non esiste quando
                non ci sono alert. */}
            <PriceAlertsStrip
              alerts={priceAlerts}
              currency={d.stock.currency}
              onEdit={(a) => {
                setEditingAlert(a);
                setPendingPrice(null);
                setDialogOpen(true);
              }}
            />

            {/* RSI sub-panel — togglable + resizable.
                Default height bumped 140→200 so the 30/70 reference lines
                have room to breathe and the curve isn't squashed.
                Label uses the live period from the API response (e.g.
                "RSI(7)" on a 1m chart, "RSI(21)" on the all-time view). */}
            {!graficoFallito && indicators.rsi.visible && d.indicators.rsi14.length > 0 && (
              <div className="mt-3">
                <ResizableSection
                  defaultHeight={200}
                  minHeight={80}
                  label={`RSI(${d.indicators.periods?.rsi ?? 14})`}
                >
                  <RsiPanel
                    key={chiaveGrafico}
                    serie={serieGrafico}
                    timeframe={range}
                    exchangeTz={d.exchange_tz ?? "UTC"}
                    rsi14={ind.rsi14}
                    color={indicators.rsi.color}
                    width={indicators.rsi.width}
                    onReady={registerChart}
                  />
                </ResizableSection>
              </div>
            )}

            {/* MACD sub-panel — togglable + resizable.
                Default height bumped 160→220: MACD shows three series
                (line, signal, histogram) that benefit from the extra
                vertical room more than RSI.
                Label reflects live (fast,slow,signal) periods. */}
            {!graficoFallito && indicators.macd.visible && hasMacd && (
              <div className="mt-3">
                <ResizableSection
                  defaultHeight={220}
                  minHeight={80}
                  label={
                    d.indicators.periods
                      ? `MACD(${d.indicators.periods.macd_fast},${d.indicators.periods.macd_slow},${d.indicators.periods.macd_signal})`
                      : "MACD(12,26,9)"
                  }
                >
                  <MacdPanel
                    key={chiaveGrafico}
                    serie={serieGrafico}
                    timeframe={range}
                    exchangeTz={d.exchange_tz ?? "UTC"}
                    line={ind.macd_line ?? []}
                    signal={ind.macd_signal ?? []}
                    hist={ind.macd_hist ?? []}
                    color={indicators.macd.color}
                    width={indicators.macd.width}
                    onReady={registerChart}
                  />
                </ResizableSection>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="grid content-start gap-3 lg:grid-cols-2 dense-3:grid-cols-1 [&>*]:min-w-0">
          {!oltreFhd && <StockScoreCard ticker={ticker} />}
          {!oltreFhd && <StockTechnicalCard ticker={ticker} />}
          <TechnicalKpiCard ticker={ticker} />
          {/* Institutional / superinvestor holders sit ABOVE insiders
              (per user spec): the conviction signal from a 13F-tracked
              fund is more decisive than the insider buy/sell rhythm.
              Empty list still renders a 1-line "no fund holds this"
              note so the sidebar shape doesn't shift between stocks. */}
          {/* L'ancora dell'etichetta «N fondi» sotto il nome del titolo. */}
          <div id="fondi-detentori" className="scroll-mt-20">
            <InstitutionalHoldersCard ticker={ticker} />
          </div>
          {/* InsidersAnalystCard occupa lo slot che teneva la PriceAlertsCard.
              Per feedback dell'utente la lista dei price alert non vale una
              card intera nella sidebar, e quella decisione resta: gli alert si
              creano col click sul grafico e si gestiscono da `PriceAlertsStrip`,
              una riga di chip sotto al grafico che non esiste quando non ce ne
              sono. Fino al 2026-09-07 non si gestivano affatto — il percorso di
              modifica ed eliminazione non era mai stato costruito. */}
          {schede.analisti && <InsidersAnalystCard ticker={ticker} />}
        </div>
      </div>

      {/* ETF components — renders only for ETFs (null for equities), so
          for a fund it sits right under the hero as the lead content:
          per-component weight, trend sparkline, price + day variation. */}
      <EtfHoldingsCard ticker={ticker} />

      {/* Company overview (left, 67%) + Alert storici (right, 33%).
          Equal-height row (`items-stretch`, the grid default): the
          alerts card fills the height set by the company-profile prose
          and scrolls internally when there are more rows than fit.
          The profile is the page's lead content and dictates the row
          height; the alerts card adapts. Stacks vertically below `lg`. */}
      {/* min-h, not h: un box rigido da 300px dimensionato su una scheda sola
          faceva traboccare la seconda sopra la riga sotto. Il pavimento
          conserva le proporzioni dello stato vuoto e la riga cresce solo
          quando c'e' qualcosa per cui crescere.
          (La scheda «In formazione» che condivideva questa colonna e' stata
          rimossa su richiesta: i setup restano su /setups.) */}
      {/* ⚠️ Montata per intero solo FINO al Full HD. Oltre, i suoi due
          contenuti sono gia' altrove (il profilo dentro l'intestazione, i
          segnali sotto gli score) e questa riga resterebbe vuota. Il ramo e'
          in JS e non in CSS proprio per questo: `hidden` lascerebbe montati
          due profili e due storici, cioe' due query e due alberi, uno dei
          quali invisibile ma misurato e letto dagli assistivi. */}
      {!oltreFhd && (
      <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-3 lg:min-h-[300px] [&>*]:min-w-0">
        {/* Both cards fill the fixed row height (h-full inside each): the
            profile's prose scrolls internally if its condensed summary still
            overflows, the alerts card scrolls its rows. AlertsHistory needs a
            concrete mobile height too, else its `flex-1 min-h-0` pane collapses
            to 0 without the row's `lg:h-[300px]`. */}
        <div className="lg:h-full lg:min-h-0">
          <CompanyOverviewCard ticker={ticker} stock={d.stock} />
        </div>
        {/* Same axis, present then past: what is FORMING above what already
            fired. A flex column so the two share the height explicitly —
            setups take what they need, the history takes the rest and scrolls.
            The history keeps a floor so its internal `flex-1 min-h-0` pane
            can never collapse to zero. */}
        <div className="flex flex-col gap-3 lg:h-full lg:min-h-0">
          <div className="lg:h-auto lg:flex-1 lg:min-h-[220px]">
            <StockAlertsHistoryCard alerts={d.alerts_history} ticker={ticker} chart={graficoFallito ? undefined : grafico} />
          </div>
        </div>
      </div>
      )}

      {/* Four side-by-side cards: Fundamentals | Valuation+KPIs | News | Analyst.
          Weighted columns `[1.5fr_1fr_1fr_1fr]` give Fundamentals ~33% (it has
          a 7-column earnings table that needs the breathing room) and the
          other three each ~22%.
          Fixed `lg:h-[520px]` row height (was 640): tighter so the row
          doesn't dominate the viewport. All four cards have proper
          internal scroll — Fundamentals scrolls its earnings table,
          Valuation scrolls its now-much-longer metrics list (~50 rows
          across 2 columns after the yfinance expansion), News scrolls
          its items, Analyst scrolls its recent actions. */}
      <div className={cn("grid grid-cols-1 gap-3 lg:h-[520px] [&>*]:min-w-0", rigaSchede)}>
        {/* Fundamentals: no internal scroll — its earnings table sets
            the natural height (CLAUDE.md). Leave it auto on mobile.
            The other three scroll internally so they need an explicit
            mobile height to not collapse. NewsCard riempie il contenitore in
            assoluto solo da `lg`, dove la riga ha un'altezza; sotto cresce col
            contenuto (FA-222: a 375px era alta 2px). */}
        {schede.fondamentali && (
          <div className="lg:h-full lg:min-h-0">
            <FundamentalsCard ticker={ticker} />
          </div>
        )}
        <div className="lg:h-full lg:min-h-0">
          <MicroDataCard ticker={ticker} stock={d.stock} kpis={d.kpis}
            // Solo sul giornaliero le barre sono le sedute.
            seduta={range === "1d" ? d.ohlcv.at(-1)?.date.slice(0, 10) ?? null : null} />
        </div>
        {schede.news && (
          <div className="lg:h-full lg:min-h-0">
            <NewsCard key={ticker} ticker={ticker} />
          </div>
        )}
        {schede.analisti && (
          <div className="lg:h-full lg:min-h-0">
            <AnalystTargetCard ticker={ticker} currency={d.stock.currency} />
          </div>
        )}
      </div>

      {/* FA-156: titoli simili e reazioni alle trimestrali, fuori dalla riga
          dei fondamentali (quella scheda ne fissa l'altezza). Solo per i
          titoli che hanno fondamentali: un ETF non ha pari ne' trimestrali. */}
      {schede.fondamentali && <ConfrontiTitoloCard ticker={ticker} />}

      {/* The dedicated Alerts + Insiders row that used to live here was
          decomposed: alerts moved next to the company profile (above),
          insiders moved into the right-hand sidebar (below) so the
          chart can dominate the vertical real estate that the row
          used to consume. */}

      <PriceAlertDialog
        open={dialogOpen}
        currency={d.stock.currency}
        editing={editingAlert}
        initialPrice={pendingPrice ?? undefined}
        initialDirection={pendingPrice != null && pendingPrice > lastClose ? "above" : "below"}
        onClose={avviso.annulla}
        onSubmit={avviso.invia}
        onDelete={avviso.elimina}
        inviando={avviso.inviando}
        eliminando={avviso.eliminando}
        errore={avviso.errore}
      />
    </div>
  );
}
