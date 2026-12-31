import { AlertCircle, Clock, RefreshCw } from "lucide-react";
import { Suspense, lazy, useEffect, useState, createContext, useContext } from "react";

import { AlertsCompactPanel } from "@/components/dashboard/AlertsCompactPanel";
import { BreadthMatrixTable } from "@/components/dashboard/BreadthMatrixTable";
import { LiveVolumeMoversCard } from "@/components/dashboard/LiveVolumeMoversCard";
import { DallUltimaVisitaStrip } from "@/components/dashboard/DallUltimaVisitaStrip";
import { PreferitiStrip } from "@/components/dashboard/PreferitiStrip";
import { SuiTuoiTitoliCard } from "@/components/dashboard/SuiTuoiTitoliCard";
import { MarketEventsRail } from "@/components/dashboard/MarketEventsRail";
import { MarketTickerTape } from "@/components/dashboard/MarketTickerTape";
import { MarketPulseJumbotron } from "@/components/dashboard/MarketPulseJumbotron";
import { AnalystActionsCard } from "@/components/dashboard/AnalystActionsCard";
import { ContoEtoroHero, ContoEtoroScheletro, ContoEtoroErrore } from "@/components/dashboard/ContoEtoroHero";
import { ScanHeaderButton } from "@/components/dashboard/ScanHeaderButton";
import { TopMoversCard } from "@/components/dashboard/TopMoversCard";
import { TopPicksCard } from "@/components/dashboard/TopPicksCard";
import { SectorsHeatmapCard } from "@/components/dashboard/SectorsHeatmapCard";
import { SuperinvestorPicksCard } from "@/components/dashboard/SuperinvestorPicksCard";
import { OperazioniFondiCard } from "@/components/dashboard/OperazioniFondiCard";
import { Card, CardContent } from "@/components/ui/card";
import { CardUpdatedAt } from "@/components/stock/CardUpdatedAt";
import { CardSkeleton } from "@/components/ui/card-skeleton";
import { DatoFermo } from "@/components/ui/dato-fermo";
import { fallitaSenzaDati } from "@/lib/query-client";

// Il grafico RSI resta caricato pigramente. Era l'unico consumatore di
// recharts del cruscotto (~331 kB); da FA-137 e' SVG scritto a mano e la
// libreria non c'e' piu', ma la scheda sta sotto la piega e il caricamento
// pigro non costa niente.
const RsiHistogramCard = lazy(() =>
  import("@/components/dashboard/RsiHistogramCard").then((m) => ({
    default: m.RsiHistogramCard,
  })),
);
import { FirstPaintGate } from "@/components/ui/first-paint-gate";
import { useDashboardSummary } from "@/hooks/useDashboardSummary";
import { useEtoroVivo } from "@/hooks/useEtoro";
import { useLiveAssets } from "@/hooks/useLiveAssets";
import { useMarketSummary } from "@/hooks/useMarketSummary";
import { contoAtteso, ricordaConto } from "@/lib/contoAtteso";
import { Button } from "@/components/ui/button";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useNowTick } from "@/hooks/useNowTick";
import { useMisuraFreschezza } from "@/hooks/useMisuraFreschezza";
import { queryScadute } from "@/lib/freschezzaHome";

/* ─── Per-row skeletons ─────────────────────────────────────────────────── */
/* Each market-driven row has its own skeleton that mirrors the loaded
 * layout EXACTLY — same outer grids, same row heights, same column
 * templates — so the transition loading→data just fills in content
 * rather than reflowing the page. They are composed both by the
 * full-page DashboardSkeleton (first paint, nothing resolved yet) and
 * individually by the main render when ONLY the market summary is
 * still in flight (B4-11 de-waterfall: the dashboard no longer blocks
 * every card behind the slowest of the two summary queries).
 */

function JumbotronRowSkeleton() {
  // La fascia del battito: sessione + tre indici + contesto + agenda +
  // movers/ampiezza. Lo scheletro ne tiene l'altezza, altrimenti la pagina
  // sobbalza nel momento in cui i dati arrivano — che e' esattamente cio' che
  // il cancello di primo disegno esiste per evitare.
  return <CardSkeleton className="h-[250px]" rows={4} />;
}

function SpotlightRowSkeleton() {
  return (
    // Mirrors the real row: 2×2 below dense-4, four across above it. The
    // skeleton has to use the SAME breakpoints as the loaded layout, or the
    // page visibly reflows the moment data lands — which is exactly what the
    // first-paint gate exists to prevent.
    <div className="grid gap-3 dense-3:grid-cols-[19fr_19fr_12fr] [&>*]:min-w-0">
      <CardSkeleton label="TOP MOVERS" rows={10} strongHeader className="h-[400px]" />
      <CardSkeleton label="VOLUMI MAGGIORI" rows={10} strongHeader className="h-[400px]" />
      <CardSkeleton label="SINTESI EVENTI" rows={10} strongHeader className="h-[400px]" />
    </div>
  );
}

function BreadthRowSkeleton() {
  return (
    // Lower row: breadth (wide, bottom-left) + RSI + Sectors (lg:h-[520px]).
    <div className="grid grid-cols-1 md:grid-cols-2 dense-3:grid-cols-[2fr_1fr_1fr] gap-3 dense-3:h-[460px] [&>*]:min-w-0">
      <CardSkeleton label="BREADTH PER INDICE" rows={8} strongHeader />
      <CardSkeleton label="RSI DISTRIBUTION" rows={6} strongHeader />
      <CardSkeleton label="SETTORI" rows={6} strongHeader />
    </div>
  );
}

function AlertsPanelSkeleton() {
  // Alerts panel — single-row, fixed height.
  // Le stesse altezze del pannello vero (`md:h-[520px] row-full:h-[420px]`):
  // da quando i segnali stanno in alto, la differenza fra scheletro e
  // pannello spingeva giu' tutto cio' che sta sotto (CLS 0,38 su tablet).
  return <CardSkeleton label="SEGNALI" rows={8} strongHeader className="md:h-[520px] row-full:h-[420px]" />;
}

/**
 * First-paint loading skeleton for the dashboard, shown ONLY while BOTH
 * summary queries are still on their first fetch with nothing cached.
 * Composed from the per-row skeletons above so the full-page and the
 * per-section variants can never drift apart structurally.
 */
function DashboardSkeleton() {
  const [riservaConto] = useState(contoAtteso);
  return (
    <div className="space-y-4">
      {/* Lo stesso ordine della pagina vera (A-07, FA-226): nastro, conto, le
          due strisce, i tuoi titoli, battito, segnali, poi il resto. */}
      <NastroScheletro />
      {riservaConto && <ContoEtoroScheletro />}
      <div aria-hidden className="h-9 animate-pulse rounded-md bg-muted/30" />
      <div aria-hidden className="h-11 animate-pulse rounded-md bg-muted/30" />
      <CardSkeleton label="SUI TUOI TITOLI" rows={4} strongHeader className="h-[188px]" />
      <JumbotronRowSkeleton />
      <AlertsPanelSkeleton />
      <SpotlightRowSkeleton />
      <BreadthRowSkeleton />
      {/* Discovery row: [2fr_1fr_1fr] at lg+. */}
      <div className="grid grid-cols-1 dense-3:grid-cols-[2fr_1fr] gap-3 dense-3:h-[420px] [&>*]:min-w-0">
        <CardSkeleton label="CLASSIFICA QUALITÀ" rows={10} strongHeader />
        <CardSkeleton label="VALUTAZIONI ANALISTI" rows={8} strongHeader />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 [&>*]:min-w-0">
        <CardSkeleton label="SUPERINVESTOR" rows={8} strongHeader className="lg:h-[420px]" />
        <CardSkeleton label="OPERAZIONI DEI FONDI" rows={8} strongHeader className="lg:h-[420px]" />
      </div>
    </div>
  );
}

/** Alto quanto il nastro dei prezzi. */
function NastroScheletro() {
  return <div aria-label="Caricamento del nastro dei prezzi" className="h-9 animate-pulse rounded-md bg-muted/30" />;
}

function MarketUnavailable() {
  return (
    <Card>
      <CardContent className="p-6 text-center">
        <AlertCircle className="h-5 w-5 text-muted-foreground mx-auto mb-2" />
        <div className="text-sm font-semibold">Nessuno scan ancora eseguito</div>
        <div className="text-xs text-muted-foreground mt-1">
          Vai su <a href="/alerts" className="text-blue-600 hover:underline">/alerts</a> e clicca <strong>Esegui scan ora</strong> per generare il primo snapshot di mercato.
        </div>
      </CardContent>
    </Card>
  );
}

function MarketError({
  onRetry,
  isRetrying = false,
  label = "del riepilogo di mercato",
}: {
  onRetry: () => void;
  isRetrying?: boolean;
  label?: string;
}) {
  return (
    <Card>
      <CardContent className="p-4 flex items-center gap-3 text-sm">
        <AlertCircle className="h-5 w-5 text-destructive" />
        <span>Errore nel caricamento {label}.</span>
        <Button onClick={onRetry} disabled={isRetrying} variant="link" size="testo" className="ml-auto gap-1">
          <RefreshCw className="h-3 w-3" /> Riprova
        </Button>
      </CardContent>
    </Card>
  );
}

/** Le chiavi oltre l'eta' massima (FA-179), in una stringa unica. */
const Scadute = createContext("");

function HomePageContent() {
  const scadute = useContext(Scadute).split("|");
  const vecchia = (...chiave: string[]) => scadute.includes(JSON.stringify(chiave));
  const mercatoVecchio = vecchia("dashboard", "market-summary");
  const segnaliVecchi = vecchia("dashboard", "summary");
  const prezziVecchi = vecchia("live-assets");
  const contoVecchio = vecchia("etoro", "vivo");
  const market = useMarketSummary();
  const summary = useDashboardSummary();
  // Coperti nastro e battito, qualcuno deve restare ad ascoltare i prezzi:
  // `refetchQueries` scarta una query che ha solo osservatori spenti (la
  // ricerca in alto), e lo scheletro restava per sempre (FA-226).
  useLiveAssets();
  // Il conto eToro in cima (FA-127). La pagina lo ASPETTA: se si sapesse solo
  // dopo se il conto c'e', la sezione comparirebbe spingendo giu' tutto il
  // cruscotto (gate CLS, FA-106). Senza chiavi la risposta e' immediata.
  // Il conto eToro NON blocca piu' la pagina (A-05). La aspettava per
  // intero: ~15 s di schede grigie mentre mercato e segnali erano pronti in
  // pochi millisecondi. Ora il conto tiene il suo posto solo se l'ultima
  // risposta diceva che c'e' (`contoAtteso`), quindi un conto non configurato
  // non lascia un buco che poi si chiude (gate CLS, FA-106).
  const etoro = useEtoroVivo();
  const conto = etoro.data?.configurato && etoro.data.valore != null ? etoro.data : null;
  const [riservaConto] = useState(contoAtteso);
  const contoNoto = etoro.data != null;
  const contoPresente = conto != null;
  useEffect(() => {
    if (contoNoto) ricordaConto(contoPresente);
  }, [contoNoto, contoPresente]);
  // The pre-market query no longer lives here: MarketEventsRail owns it,
  // along with the strict `available` gate (US market closed AND cache fresh
  // AND non-empty) that decides whether the section renders at all.

  // Full-page skeleton ONLY while BOTH summaries are still on their first
  // load with nothing cached. As soon as EITHER resolves the real layout
  // renders and the still-loading half shows its own targeted skeletons.
  // FA-226: senza dati e gia' fallita, il nuovo tentativo non torna allo
  // scheletro e l'errore resta.
  const mercatoFallito = !market.data && (market.isError || (market.errorUpdateCount ?? 0) > 0);
  if (market.isLoading && summary.isLoading && !mercatoFallito) {
    return <DashboardSkeleton />;
  }

  const summaryData = segnaliVecchi ? undefined : summary.data;

  // ⚠️ Un guasto del riepilogo di mercato toglie SOLO le schede che lo
  // leggono (C-09). Prima la pagina rendeva il messaggio d'errore e i
  // segnali, e basta: spariva anche il conto, la prima cosa per cui si apre.
  const m = market.data;
  // Un aggiornamento fallito NON toglie i dati che ci sono.
  const mercatoGuasto =
    mercatoFallito ||
    (m != null && m.available !== false && (!m.global || !m.by_index || !m.movers || !m.rsi_distribution || !m.sectors));
  const mercatoAssente = !market.isLoading && !market.isError && !mercatoGuasto && (!m || m.available === false);
  const mercato = mercatoGuasto || mercatoAssente || mercatoVecchio ? undefined : m;
  const avvisoMercato = mercatoGuasto ? (
    <MarketError onRetry={() => market.refetch()} isRetrying={market.isFetching} />
  ) : mercatoAssente ? (
    <MarketUnavailable />
  ) : null;
  const nextScanAt = summaryData?.kpis.next_scan_at ?? null;

  return (
    <div className="space-y-4">
      {/* Ticker tape: top-of-page horizontal scroll with live indices,
          commodities, crypto. Runs always (not just during loading).
          Sets the "trading floor" tone for the page — the rest of the
          UI feels static without it. */}
      {/* Il titolo della pagina (E-01): a schermo la dashboard non ne ha
          uno in testa, e l'unico h1 era il marchio della barra laterale. */}
      <h1 className="sr-only">Dashboard</h1>
      {prezziVecchi ? <NastroScheletro /> : <MarketTickerTape />}
      <DatoFermo q={summary.isRefetchError && !market.isRefetchError ? summary : market} />
      {/* Il tuo conto, prima di tutto il resto: quanto vale adesso, come si
          e' mosso, chi lo muove oggi. Altezza fissa per ogni larghezza. */}
      {/* FA-226: se l'aggiornamento fallisce i valori restano, detti «fermi»; senza
          dati il posto resta, con «Riprova», e non torna allo scheletro. */}
      {contoVecchio && (riservaConto || conto) ? (
        <ContoEtoroScheletro />
      ) : conto ? (
        <ContoEtoroHero v={etoro.isRefetchError ? { ...conto, in_ritardo: true } : conto} />
      ) : riservaConto && fallitaSenzaDati(etoro) ? (
        <ContoEtoroErrore errore={etoro.error} inCorso={etoro.isFetching} onRiprova={() => etoro.refetch()} />
      ) : etoro.isLoading && riservaConto ? (
        <ContoEtoroScheletro />
      ) : null}
      {/* Che cosa e' cambiato dall'ultima visita: il cruscotto si apre ~17
          volte al giorno, e lo stato e' quasi tutto gia' visto. Altezza fissa. */}
      <DallUltimaVisitaStrip />
      {/* Preferiti e recenti (FA-112): il gesto piu' frequente dell'app e'
          aprire un titolo, e da qui e' un clic. Una riga di altezza fissa. */}
      <PreferitiStrip />
      {/* FA-149: cosa succede ai tuoi titoli. Altezza fissa, e PRIMA dei
          segnali: su telefono il pannello dei segnali non ha un'altezza fissa,
          e quando stava sopra spingeva giu' questa scheda mentre caricava (CLS
          0,36 nel gate mobile). Cosi' le sezioni personali stanno insieme
          (C-04) e la crescita dei segnali sposta solo cio' che e' sotto la piega. */}
      <SuiTuoiTitoliCard />
      {/* Market-driven rows: each renders its own skeleton while the
          market summary is still in flight (the inline field guards
          double as the TS narrowing — past the validation above a
          settled payload always has all of them). */}
      {/* 2026-12-01: il battito dei mercati PRIMA dei segnali, su richiesta:
          la mattina la prima domanda e' cosa si muove (indici, pre-market),
          poi che cosa e' scattato. */}
      {avvisoMercato}
      {/* PROTOTIPO — il battito dei mercati, dedicato al pre-market e alle ore
          di Wall Street. Sta SOPRA l'intestazione perche' e' la risposta alla
          domanda per cui questa pagina viene aperta la mattina: cosa sta
          succedendo adesso. Non fa nessuna richiesta nuova — riusa per chiave
          le stesse interrogazioni del nastro qui sopra e delle schede sotto. */}
      {mercatoVecchio || prezziVecchi ? (
        <JumbotronRowSkeleton />
      ) : (
        <MarketPulseJumbotron
          global={mercato?.global}
          byIndex={mercato?.by_index}
          computedAt={mercato?.computed_at}
          movers={mercato?.movers}
        />
      )}
      {/* Segnali, above the fold — di nuovo (C-01).
       *
       * Il commento qui sotto lo diceva da mesi, ma conto, battito,
       * strisce e «Sui tuoi titoli» erano entrati sopra uno alla volta e il
       * pannello era sceso a ~1.970px a 1440 (misurato in produzione il
       * 2026-11-17). Ora sta subito sotto il conto e le due strisce.
       *
       *
       * The app is called finance-ALERT and this is the panel that says what
       * fired: new signals, the confluence clusters, the names carrying them.
       * It used to sit at the very bottom, five screens down, under four rows
       * of market description — so the thing the product exists to surface was
       * the last thing the page showed. Ordering is an editorial claim about
       * what matters, and the old order made the wrong one.
       *
       * Market context did not disappear, it moved behind: the strip above
       * carries the verdict, and breadth / RSI / sectors are one scroll down
       * for when the answer to "what fired" prompts "in what weather". */}
      {/* Height follows the panel's own column count, which is 2 up to
          row-full and 3 above it — a 2-column panel puts the Feed on a row of
          its own and needs roughly twice the height, so a single cap
          wrong-foots one of the two. Leaving it uncapped was worse
          still: measured, the page grew from 5.4 to 6.0 screens at 1280px, and
          the whole point of moving Segnali up was to make the page shorter. */}
      {summaryData ? (
        <div className="md:h-[520px] row-full:h-[420px]">
          <AlertsCompactPanel
            topStocks={summaryData.top_stocks_30d}
            recentAlerts={summaryData.recent_alerts}
            alertsLast24h={summaryData.kpis.alerts_last_24h}
            alertsPrev24h={summaryData.kpis.alerts_prev_24h}
          />
        </div>
      ) : segnaliVecchi || (summary.isLoading && !summary.errorUpdateCount) ? (
        <AlertsPanelSkeleton />
      ) : summary.isError || summary.errorUpdateCount ? (
        /* Spariva. In un'app che si chiama finance-ALERT il pannello dei
           segnali cadeva su `null` quando la fetch falliva: nessun messaggio,
           nessun retry, nessuno spazio vuoto — si leggeva come "oggi non c'e'
           nessun segnale". Il ramo di errore del mercato esisteva gia' sopra;
           questo mancava. */
        <MarketError label="dei segnali" onRetry={() => summary.refetch()} isRetrying={summary.isFetching} />
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
          {/* Nascosto sul telefono: la barra di navigazione dice gia' dove
              siamo, e su uno schermo stretto questa riga costava ~60px di
              intestazione prima di qualunque contenuto. */}
          <h2 className="hidden sm:block text-base font-semibold tracking-tight">
            Dashboard
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <Clock className="h-3 w-3" />
            {mercato?.computed_at && (
              <CardUpdatedAt
                updatedAt={mercato.computed_at}
                className={mercato.is_stale ? "text-xs text-amber-700 dark:text-amber-400" : "text-xs"}
              />
            )}
            {nextScanAt && (
              <>
                <span className="opacity-50">·</span>
                <span className="text-blue-600 dark:text-blue-400">
                  Prossimo scan: {new Date(nextScanAt).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}
                </span>
              </>
            )}
          </div>
        </div>
        {/* Scan + digest controls — moved here from the hero strip so the
            hero is all market context. The ScanProgressToast (mounted in
            Layout) carries the in-flight progress UI. */}
        {/* Anche i comandi di scan manuale sono da desktop: sono azioni
            amministrative rare, e sul telefono occupavano una riga intera
            sopra la prima informazione utile. Gli orari restano. */}
        <div className="hidden sm:block">
          <ScanHeaderButton nextScanAt={nextScanAt} />
        </div>
      </div>
      {/* Row 2: same [3fr_2fr] split as HeroStrip — breadth matrix on
          the left (the wider, table-shaped artifact) + live-volume
          movers on the right (vertical list, narrower, polls live
          prices for the most actively traded stocks of the day). The
          symmetric split keeps the page rhythm consistent: row 1 and
          row 2 read as "left = aggregate state, right = live signal". */}
      {/* Row 2: breadth (left) + live-volume + (when available) the
          US pre-market card to the RIGHT of live-volume. Pre-market
          shown → 3 columns with breadth narrowed (2fr vs 3fr); not
          shown → original 2-column split, no empty track. */}
      {/* Pre-market-aware row. Two layouts, both pixel-locked to the
          HeroStrip `[3fr_2fr]` boundary above so each card's right
          edge aligns with the matching card in the row above:
            - Pre-market NOT available (RTH open OR cache cold OR no
              data): card hidden. Row is a flat `[3fr_2fr]` → Breadth
              (left, ~60% — aligns with MoodCard edges) + TopMovers
              (right, ~40% — aligns with the "MERCATI LIVE" card
              edges). Gate predicate updated 2026-05: was `market_open`
              (RTH only), now `available` (strict "we have data to
              show right now") per user request to never display the
              card with a placeholder body.
            - Pre-market AVAILABLE: outer `[3fr_2fr]` brings the
              pre-market card in on the right (same 2fr as MERCATI
              LIVE upstairs); inner `[1fr_1fr]` splits Breadth +
              TopMovers evenly within the left 3fr. */}
      {/* Row 2 (prominent): Volumi maggiori + 52w-events promoted to the
          top-left pair, with TopMovers (+ pre-market when available) on the
          right. The breadth matrix moved DOWN to the row below. */}
      {/* Spotlight row. No fixed height: each card flows to its (capped)
          content and the grid's default `items-stretch` equalizes all
          cards to the tallest one — so there are no internal scrollbars
          and no card is taller than its content needs (snug uniform
          height). See the cards' internals: their lists are natural-height
          (no flex-1/overflow) precisely so this auto-equalization works. */}
      {/* Activity row — two protagonists and a rail.
       *
       * This used to be four equal cards (52w events, Volumi, Top movers,
       * Pre-market), which is four lists answering one question: what moved
       * today. It read as density, but it was partly duplication — the lists
       * rank by dollar volume or market cap, so the same mega-caps surfaced in
       * several of them at once (META appeared in four cards simultaneously,
       * AAPL/AMZN/MSFT/NVDA/GOOGL in three each; 23 tickers of 129 were
       * repeated).
       *
       * The split above cost more than it bought. With four cards on one row a
       * 1280px viewport gave each ~230px, and a movers row spends 241px on
       * fixed numeric columns before the name gets a pixel — so the name
       * resolved to 0px. The page was, in effect, choosing what to drop, and
       * choosing badly and invisibly.
       *
       * So the hierarchy is stated instead of inferred. Top movers and Volumi
       * are the two lists actually read every day: they get real width and
       * complete rows at every viewport (TopMovers switches to `stacked`, so
       * each row spans the whole card and keeps all six columns even at
       * 1280px). 52w events, volume spikes and pre-market fold into
       * MarketEventsRail — always visible, never behind a tab, reduced on
       * purpose to ticker + one number.
       *
       * Three geometries, one per amount of room. At dense-3 the rail is a
       * narrow third column. Between md and dense-3 only two cards fit, so the
       * rail drops below them at full width and lays its sections out
       * horizontally — shorter than three stacked cards, which is what a naive
       * `grid-cols-1` fallback produced (measured: the page got TALLER at
       * 1280px than before the change). Below md everything stacks. */}
      {mercato?.movers ? (
        <div className="grid gap-3 md:grid-cols-2 dense-3:grid-cols-[19fr_19fr_12fr] items-stretch [&>*]:min-w-0">
          {/* Ancora del rimando «Tutti i movers» del battito (C-02). */}
          <div id="movers" className="min-w-0 scroll-mt-20">
            <TopMoversCard movers={mercato.movers} computedAt={mercato.computed_at} layout="stacked" />
          </div>
          <div className="min-w-0">
            <LiveVolumeMoversCard movers={mercato.movers} computedAt={mercato.computed_at} />
          </div>
          <div className="min-w-0 md:col-span-2 dense-3:col-span-1">
            <MarketEventsRail movers={mercato.movers} />
          </div>
        </div>
      ) : mercatoVecchio || (market.isLoading && !mercatoFallito) ? (
        <SpotlightRowSkeleton />
      ) : null}
      {/* Lower row: breadth matrix (bottom-left, wide 2fr) + RSI + Sectors.
          Three across only at dense-3 (1400px). At lg the two 1fr cards were
          235px, narrower than "Information Technology" needs to render (156px
          of text plus its value), so sector labels and the RSI legend clipped.
          The fixed row height moves with the column count for the same reason:
          at 2 columns the row is twice as tall, and a height pinned at lg
          would crop it.

          520 -> 460 e Breadth vincolata come le altre due: era l'unica con una
          `<Card>` nuda, senza `h-full`, quindi si dimensionava sul proprio
          contenuto e finiva ~75px piu' bassa delle vicine. Le due a destra
          scendono verso di lei invece del contrario — il suo scroller interno
          gia' esisteva (`max-h-[400px]`), quindi il vincolo non taglia niente
          che non fosse gia' scorribile. */}
      {mercato?.by_index && mercato.rsi_distribution && mercato.sectors ? (
        <div
          id="breadth"
          className="grid grid-cols-1 md:grid-cols-2 dense-3:grid-cols-[2fr_1fr_1fr] gap-3 dense-3:h-[460px] [&>*]:min-w-0 scroll-mt-4"
        >
          <div className="lg:h-[440px] dense-3:h-full min-h-0"><BreadthMatrixTable data={mercato.by_index} /></div>
          <div className="lg:h-[440px] dense-3:h-full min-h-0">
            <Suspense fallback={<CardSkeleton label="RSI DISTRIBUTION" rows={6} className="h-full" />}>
              <RsiHistogramCard rsi={mercato.rsi_distribution} indices={mercato.by_index} />
            </Suspense>
          </div>
          <div className="lg:h-[440px] dense-3:h-full min-h-0"><SectorsHeatmapCard sectors={mercato.sectors} /></div>
        </div>
      ) : mercatoVecchio || (market.isLoading && !mercatoFallito) ? (
        <BreadthRowSkeleton />
      ) : null}
      {/* Alerts (left) + Top Picks (right) on the same row. The two are
          complementary: alerts is "what just happened that needs your
          attention", top picks is "what looks great right now". Putting them
          side-by-side gives the user a single decision surface — react vs
          discover — instead of scrolling between them.
          Equal-height row (`lg:h-[500px]`) so the two cards align — was
          `items-start` which let the Alerts card balloon past Top Picks
          when its Feed had a lot of recent items. Bumped a tier
          (440->500) so the bigger row fonts have breathing room. Each
          card's columns scroll internally for overflow. Stacks
          vertically on narrow viewports via the `lg:` breakpoint. */}
      {/* Two decision rows:
          1. Alerts (full width, TopStocks+Feed+PerIndice side-by-side
             internally — earlier "react" pane).
          2. Discovery row: TopPicks (score-based) + SuperinvestorPicks
             (consensus-based). 2 columns at lg+, stacked below.
          AlertsCompactPanel has 3 internal sub-columns that overflow
          when squeezed to 1/3 of the viewport, so giving it the full
          row keeps it readable. */}
      {/* Discovery row (moved ABOVE Alerts per user request): three
          complementary "what looks good" surfaces side-by-side —
          score-based picks, superinvestor consensus, and the latest
          analyst rating actions on the pool. 3 columns at lg+, stacked
          below. Placed before Alerts so the page reads "discover →
          react" top-to-bottom. */}
      {/* Asymmetric split: TopPicks renders 3 internal sub-columns
          (Conservative/Moderate/Aggressive) so it needs ~2x the width
          of the single-column Superinvestor + Analyst lists to stay
          readable. `[2fr_1fr_1fr]` keeps the sub-columns legible while
          still fitting the new third card on the same row. */}
      {/* dense-3, not lg — and this row had the worst of it. TopPicks takes
          2fr and then splits INTERNALLY into three tiers
          (Conservative/Moderate/Aggressive), so at lg its 469px became three
          sub-columns of ~155px and the ticker column resolved to 0px: the
          tier lists rendered their rows with no ticker at all. Two columns
          between md and dense-3 gives TopPicks a full row of its own. */}
      <div className="grid grid-cols-1 dense-3:grid-cols-[2fr_1fr] gap-3 dense-3:h-[420px] [&>*]:min-w-0">
        {/* No fixed mobile height: TopPicksCard flows its 3 tiers
            (24 rows) at natural height and the page scrolls. A capped
            height here would crush the rows (text overlap). dense-3+: fills
            the row height as before. */}
        <div className="dense-3:h-full dense-3:min-h-0">
          <TopPicksCard />
        </div>
        <div className="lg:h-[420px] dense-3:h-full dense-3:min-h-0">
          <AnalystActionsCard />
        </div>
      </div>
      {/* I fondi in una riga loro (2026-11-22): cosa detengono in tanti e cosa
          hanno mosso nell'ultimo trimestre, una accanto all'altra. Con una
          quarta colonna nella riga sopra Top picks tornerebbe a dividersi in
          sotto-colonne da ~150px, dove il ticker sparisce. */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 [&>*]:min-w-0">
        <div className="lg:h-[420px]">
          <SuperinvestorPicksCard />
        </div>
        <div className="lg:h-[420px]">
          <OperazioniFondiCard />
        </div>
      </div>
    </div>
  );
}

/* The gate wraps the whole page rather than each panel: the point is to stop
 * the panels appearing one at a time, which per-panel skeletons cannot do —
 * they ARE the stagger, just prettier.
 *
 * This was removed twice on the belief that it was blanking the dashboard. It
 * was not: the blank screen came from a hook called after an early return in
 * RunProgressToast, which unmounted the whole tree (fixed in 76bd68a, and the
 * console named it precisely both times nobody read it). The gate is restored
 * unchanged. It is also no longer the last line of defence — Layout wraps the
 * route outlet in an ErrorBoundary, so a crash under here costs this subtree
 * rather than the page.
 */
/** FA-179, fase A: la home non mostra dati oltre la loro eta' massima. Se
 *  una query critica e' scaduta (la scheda e' rimasta aperta giorni, il
 *  computer ha dormito) si vede lo scheletro e la si richiede subito, invece
 *  di mostrare i numeri di allora finche' non riparte il suo timer.
 *
 *  ⚠️ `refetchQueries`, non `invalidateQueries`: di chi e' coperto dallo
 *  scheletro puo' non restare nessun osservatore attivo. */
function CancelloFreschezza({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  // FA-179, fase D: quanto ci mette la home ad avere i dati freschi.
  useMisuraFreschezza();
  // Si rivaluta col tempo e a ogni richiesta che parte o arriva.
  const ora = useNowTick(15_000);
  useIsFetching();
  const scadute = queryScadute((k) => qc.getQueryState(k), ora);
  const chiaviScadute = scadute.map((q) => JSON.stringify(q.chiave)).join("|");
  useEffect(() => {
    if (!chiaviScadute) return;
    for (const k of chiaviScadute.split("|")) {
      const chiave = JSON.parse(k) as unknown[];
      if (qc.getQueryState(chiave)?.fetchStatus !== "fetching") void qc.refetchQueries({ queryKey: chiave });
    }
  }, [chiaviScadute, qc]);
  // FA-226: scadono le singole parti, non la pagina. Prima spariva tutto,
  // comprese le schede coi dati ancora buoni.
  return <Scadute.Provider value={chiaviScadute}>{children}</Scadute.Provider>;
}

export default function HomePage() {
  return (
    <FirstPaintGate>
      <CancelloFreschezza>
        <HomePageContent />
      </CancelloFreschezza>
    </FirstPaintGate>
  );
}
