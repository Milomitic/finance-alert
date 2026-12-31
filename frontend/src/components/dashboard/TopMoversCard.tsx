import { Flame, TrendingDown, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";

import type { Mover, MoversBlock } from "@/api/types";
import { ScoreChip } from "@/components/dashboard/LiveVolumeMoversCard";
import { MarketStateBadge } from "@/components/dashboard/MarketStateBadge";
import { StockIdentity } from "@/components/dashboard/StockIdentity";
import { Card, CardContent } from "@/components/ui/card";
import { FlashValue } from "@/components/ui/FlashValue";
import { SectionTitle } from "@/components/ui/section-title";
import { Segmentato } from "@/components/ui/segmentato";
import { useLiveQuotes } from "@/hooks/useLiveQuote";
import { freschezza } from "@/lib/freschezza";
import { useLiveUniverseMovers } from "@/hooks/useLiveUniverseMovers";
import { useFlipList } from "@/hooks/useFlipList";
import { projectVolRatio } from "@/lib/intradayVolume";
import { completaMover, daLiveMover } from "@/lib/liveMovers";
import { cn } from "@/lib/utils";
import { useNowTick } from "@/hooks/useNowTick";
import { deriveMarketPhase, faseMostrata } from "@/lib/marketPhase";
import { fmtVolume } from "@/lib/volumeFormat";
import { formatMoney } from "@/lib/money";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";
import { percentuale, volte } from "@/lib/numeri";
import { ICONA_COLONNA, TESTATA_COLONNA, TESTATA_SCHEDA } from "@/lib/stileScheda";

interface Props {
  movers: MoversBlock;
  /** Market snapshot's `computed_at` — used as the time reference for
   *  projecting partial-day vol_ratio to end-of-day. Falls back to
   *  "now" inside the projector when null. */
  computedAt?: string | null;
  /**
   * "split"   — gainers | losers side by side. Fits a card ≥ ~710px.
   * "stacked" — gainers above losers, each row spanning the full card.
   *
   * The choice is about arithmetic, not taste. A row's fixed numeric columns
   * occupy 241px including gaps, so a sub-column narrower than ~351px leaves
   * the company name nothing and it renders blank. In a three-card row on a
   * 1280px viewport this card is ~366px wide — enough for one full row, not
   * for two. Stacked trades list length (10 rows instead of 18) for rows that
   * are actually complete.
   */
  layout?: "split" | "stacked";
}

type Window = "1d" | "1w" | "1m";
type Side = "gainers" | "losers";

interface WindowedMovers {
  gainers: Mover[];
  losers: Mover[];
  field: keyof Pick<Mover, "change_pct" | "change_pct_5d" | "change_pct_20d">;
}

// Live candidate pool size. The backend caps each HTTP request at 50
// tickers, but `useLiveQuotes` now chunks + parallelises, so the pool
// can be wider. 120 covers the union of every EOD mover list (gainers/
// losers across 1d/1w/1m windows + top-volume + volume-spikes + 52w
// extremes) — the set of names that have DEMONSTRATED they can move,
// which is where intraday movers realistically come from. A flat-for-
// months name suddenly topping the board is vanishingly rare, so this
// bounded superset captures ~all realistic intraday movers without
// live-quoting the whole ~1100-name catalog.
const MAX_LIVE_TICKERS = 120;
const ROWS_PER_COL = 9;
/** Stacked layout puts both lists in one column, so the card's height is the
 *  SUM of the two rather than the max. Halving the cap keeps it roughly as
 *  tall as the split version instead of doubling the row. */
const ROWS_PER_COL_STACKED = 5;

// Exchanges that follow the US intraday-volume curve used by `projectVolRatio`.
// Only these get the partial-day → end-of-day volume PROJECTION. A Hong Kong
// (or European) listing is already a complete trading day by the time the
// US-session snapshot runs, so projecting it would inflate the figure — those
// rows show their definitive volume instead.
const US_SESSION_EXCHANGES = new Set(["NASDAQ", "NYSE", "NYSE Arca"]);

function getWindowed(movers: MoversBlock, w: Window): WindowedMovers {
  if (w === "1w") {
    return {
      gainers: movers.gainers_5d ?? [],
      losers: movers.losers_5d ?? [],
      field: "change_pct_5d",
    };
  }
  if (w === "1m") {
    return {
      gainers: movers.gainers_20d ?? [],
      losers: movers.losers_20d ?? [],
      field: "change_pct_20d",
    };
  }
  return { gainers: movers.gainers, losers: movers.losers, field: "change_pct" };
}

function MoverRow({ m, field, window, live, computedAt, livePrice, livePulse, flipRef, wide }: {
  m: Mover;
  /** True when the row spans the whole card (stacked layout) rather than one
   *  of two side-by-side sub-columns. The six-column template needs ~351px to
   *  leave the company name a readable ~110px; a full-card row clears that at
   *  any viewport, so `wide` shows every column unconditionally instead of
   *  waiting for the `row-full` breakpoint. */
  wide?: boolean;
  field: WindowedMovers["field"];
  /** Active window — drives WHICH volume to show: today's (1d, projected
   *  to EOD for US names) vs the period total (1w → vol_5d, 1m → vol_20d). */
  window: Window;
  /** When true, colour by the value's own sign (a stock can flip
   *  gainer↔loser intraday so the column it lands in no longer
   *  dictates the colour). EOD windows keep the static sign. */
  live: boolean;
  /** Snapshot `computed_at` — threaded down so the row can project
   *  vol_ratio to end-of-day using the intraday curve. */
  computedAt?: string | null;
  /** Optional live price from the 15s batch poller, overlaid on top of
   *  the snapshot's `last_close`. Undefined → fall back to last_close. */
  livePrice?: number | null;
  /** True when this row is being polled live AND its market is open/pre —
   *  drives the green dot next to the ticker (same as the Volumi
   *  maggiori card). */
  livePulse?: boolean;
  /** FLIP register-ref from useFlipList — animates rank changes. */
  flipRef?: (el: HTMLElement | null) => void;
}) {
  const v = m[field] ?? null;
  const positive = v != null ? v >= 0 : true;
  const color = positive
    ? TESTO_SU
    : TESTO_GIU;
  const composite = m.composite ?? null;
  const displayPrice = livePrice ?? m.last_close ?? null;

  // ── Window-aware volume ────────────────────────────────────────────────
  // 1d  → today's share volume; PROJECTED to end-of-day (with "~") for
  //       US-session names that are still mid-session, definitive otherwise.
  // 1w  → vol_5d  (sum of the last 5 daily volumes) — a period total, final.
  // 1m  → vol_20d (sum of the last 20 daily volumes) — a period total, final.
  // The "× vs 20d avg" multiplier only makes sense for the single-day view,
  // so it's shown for 1d only.
  const isUS = m.exchange != null && US_SESSION_EXCHANGES.has(m.exchange);
  let volValue: number | null;
  let volEstimated = false;            // → render a "~" prefix on the volume
  let multiplier: number | null = null; // the "× vs media" badge (1d only)
  let multiplierEstimated = false;
  if (window === "1d") {
    const rawVol = m.vol_today ?? null;
    // Only US-session names follow the projection curve; HK/EU bars are
    // already a full day at snapshot time → show them as-is.
    const proj = isUS ? projectVolRatio(m.vol_ratio ?? null, m.vol_as_of ?? computedAt) : null;
    if (proj?.projected && proj.fraction > 0) {
      volValue = rawVol != null ? Math.round(rawVol / proj.fraction) : null;
      volEstimated = true;
      multiplier = proj.value;
      multiplierEstimated = true;
    } else {
      volValue = rawVol;
      multiplier = m.vol_ratio ?? null; // definitive (closed market / non-US)
    }
  } else if (window === "1w") {
    volValue = m.vol_5d ?? null;
  } else {
    volValue = m.vol_20d ?? null;
  }
  const volWindowLabel = window === "1d" ? "oggi" : window === "1w" ? "5 giorni" : "20 giorni";
  const volTitle =
    volValue != null
      ? `Volume ${volWindowLabel}: ${volValue.toLocaleString("it-IT")} share${
          volEstimated ? " (stima fine giornata, definitiva a chiusura)" : ""
        }${
          multiplier != null
            ? ` · ${multiplierEstimated ? "~" : ""}${multiplier.toFixed(2)}× la media a 20 giorni`
            : ""
        }`
      : "Volume non disponibile";
  return (
    <li ref={flipRef} className="border-b border-border/40 last:border-b-0">
      {/* One fixed-column grid per row — same column-per-info-type layout as
          the Volumi maggiori card, so price / %change / volume / multiplier /
          score line up vertically across every row. The identity cell flexes
          (minmax(0,1fr)) and truncates first when the column narrows. */}
      <Link
        to={`/stocks/${encodeURIComponent(m.ticker)}`}
        className={cn(
          "grid items-center gap-1 px-1.5 py-1.5 hover:bg-accent/30 transition-colors",
          /* ⚠️ Le colonne numeriche erano px FISSI, quindi TUTTO lo spazio in
             piu' andava all'identita': a 1280px la colonna del nome valeva
             229px e il prezzo ne aveva 46 per `$1234.56`, che a quel corpo ne
             chiede ~55. Il nome aveva acri, i numeri si toccavano.
             Ora ogni colonna ha un PAVIMENTO (la larghezza di prima, quindi
             niente puo' peggiorare rispetto a oggi) e una QUOTA del surplus:
             se lo spazio e' poco le numeriche si congelano al pavimento e
             l'identita' prende il resto, esattamente come prima; se ce n'e', il
             surplus si divide invece di finire tutto nel nome. Misurato sulla
             riga larga: a 482px l'identita' passa da 229 a ~188 e le numeriche
             da 176 a ~218 complessivi. */
          wide
            ? "grid-cols-[minmax(0,1.9fr)_minmax(46px,0.6fr)_minmax(52px,0.62fr)_minmax(48px,0.56fr)_minmax(30px,0.42fr)_auto]"
            : "grid-cols-[minmax(0,2fr)_minmax(46px,0.62fr)_minmax(52px,0.66fr)_auto] row-full:grid-cols-[minmax(0,1.9fr)_minmax(46px,0.6fr)_minmax(52px,0.62fr)_minmax(48px,0.56fr)_minmax(30px,0.42fr)_auto]",
        )}
      >
        {/* Col 1: identity + per-row live-poll dot. A still green
            dot sits right of the ticker for every row whose 15s polling is
            active AND whose market is open/pre — surfaces "this price is
            live" at a glance (same treatment as the Volumi maggiori card). */}
        <div className="flex items-center gap-1.5 min-w-0">
          <StockIdentity ticker={m.ticker} name={m.name} forma="riga" />
          {livePulse && (
            <span
              className="relative inline-flex h-2 w-2 shrink-0"
              title="Pollato live (refresh ogni 15s)"
              aria-label="live"
            >
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
          )}
        </div>
        {/* Col 2: live/last price. FlashValue → Wall-Street-tape tint on each
            15s refresh; `noTween` keeps a long list calm. */}
        <span
          className="text-[0.7647rem] font-semibold tabular-nums text-foreground/85 text-right"
          title={livePrice != null ? "Prezzo live (polling 15s)" : "Ultima chiusura disponibile"}
        >
          <FlashValue value={displayPrice} format={(p) => formatMoney(p, m.currency, { decimals: 2 })} noTween />
        </span>
        {/* Col 3: % change — headline metric, sign-coloured. */}
        <span
          className={cn("text-sm font-semibold tabular-nums text-right", color)}
          title={live ? "Variazione % giornaliera (live)" : "Variazione % nella finestra selezionata"}
        >
          <FlashValue value={v} format={(p) => percentuale(p, 2)} noTween />
        </span>
        {/* Col 4: volume (number only — multiplier moved to its own column so
            the columns stay aligned). Window-aware per volValue above. */}
        <span
          className={cn(
            "text-[0.7353rem] tabular-nums text-right font-semibold text-foreground/80",
            wide ? "block" : "hidden row-full:block",
          )}
          title={volTitle}
        >
          {volEstimated ? "~" : ""}
          {fmtVolume(volValue)}
        </span>
        {/* Col 5: × vs 20d-avg multiplier (1d only; empty cell otherwise so
            the score column never shifts between windows). */}
        <span
          className={cn(
            "text-[0.7059rem] font-mono tabular-nums text-center",
            wide ? "block" : "hidden row-full:block",
          )}
          title={volTitle}
        >
          {window === "1d" && multiplier != null ? (
            <span
              className={cn(
                multiplier >= 3
                  ? "text-orange-700 dark:text-orange-300 font-semibold"
                  : multiplier >= 2
                    ? "text-foreground/70"
                    : "text-muted-foreground",
              )}
            >
              {multiplierEstimated ? "~" : ""}
              {volte(multiplier, 1)}
            </span>
          ) : null}
        </span>
        {/* Col 6: composite score chip — shared component, same as Volumi. */}
        <ScoreChip score={composite} />
      </Link>
    </li>
  );
}

/** One column header — small uppercase pill matching the rest of the
 *  dashboard's section dividers. Replaces the old Gainers/Losers tab
 *  toggle: now both lists are on screen at once. */
function ColumnHeader({ side }: { side: Side }) {
  return (
    // 2026-12-01: la stessa intestazione di colonna di «Sui tuoi titoli». Il
    // verso lo dice l'icona colorata, non piu' una fascia di sfondo.
    <div className={cn(TESTATA_COLONNA, "px-3 pb-1 pt-2")}>
      {side === "gainers" ? (
        <TrendingUp className={cn(ICONA_COLONNA, TESTO_SU)} aria-hidden />
      ) : (
        <TrendingDown className={cn(ICONA_COLONNA, TESTO_GIU)} aria-hidden />
      )}
      {side === "gainers" ? "In rialzo" : "In ribasso"}
    </div>
  );
}

/**
 * Top-movers card. Was a single-list card with a Gainers/Losers tab;
 * the user wanted both visible at once, so we now render the two
 * lists side-by-side. The window picker (1G/1S/1M) stays in the
 * header — same data, different period.
 *
 * Near-real-time 1G ranking
 * ─────────────────────────
 * The server-side movers block is EOD-derived (`change_pct =
 * (last_close − prev_close)/prev_close` off daily bars) and only moves
 * when a scan re-ingests OHLCV. For the **1G** window we re-rank it
 * intraday: every 15s we batch-poll live quotes for a WIDE candidate
 * pool (the union of every EOD mover list — see candidateTickers),
 * substitute each row's `change_pct` with the live value, then re-sort
 * both columns from that pool — so a stock can flip gainer↔loser AND a
 * name that wasn't a top EOD mover can climb in as it moves intraday.
 *
 * Scope: the candidate pool is the union of all mover lists (1d/1w/1m
 * gainers+losers, top-volume, volume-spikes, 52w high/low), bounded at
 * MAX_LIVE_TICKERS=120 and polled via chunked parallel requests. This
 * covers the names that have demonstrated they can move — true whole-
 * universe intraday ranking (~1100 tickers every 15s) stays infeasible
 * vs yfinance limits, but a flat-for-months name suddenly topping the
 * board is vanishingly rare, so the bounded superset captures ~all
 * realistic intraday movers. 1S/1M stay pure EOD.
 */
/* Last LIVE-ranked board, persisted per browser session. On a hard reload
 * the movers payload renders instantly with the EOD/stale ranking while the
 * first 15s live batch is still in flight (~2s) — the user saw "yesterday's
 * board" flash before the live re-rank snapped in. Seeding the initial
 * render from this snapshot (max 10 min old) makes reloads visually
 * continuous; the first live batch then takes over with a FLIP slide. */
const SNAP_KEY = "topmovers-live-board-v1";

function readBoardSnapshot(): WindowedMovers | null {
  try {
    const raw = sessionStorage.getItem(SNAP_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as { ts: number; data: WindowedMovers };
    if (!s?.data?.gainers || Date.now() - s.ts > 10 * 60_000) return null;
    return s.data;
  } catch {
    return null;
  }
}

export function TopMoversCard({ movers, computedAt, layout = "split" }: Props) {
  const stacked = layout === "stacked";
  const [window, setWindow] = useState<Window>("1d");
  const [boardSeed] = useState(readBoardSnapshot);
  const registerFlip = useFlipList();
  const isLive = window === "1d";

  // Universe-wide live movers (backend rotating sweep). Merged into BOTH the
  // candidate pool (so they get live-polled) AND the ranking pool (so a genuine
  // intraday mover that was NOT an EOD mover is actually eligible to rank).
  const liveUniQ = useLiveUniverseMovers(isLive);
  const liveUniverseMovers = useMemo<Mover[]>(() => {
    if (!isLive || !liveUniQ.data) return [];
    // Con volume, moltiplicatore e punteggio: senza, queste righe erano le
    // uniche a mostrare «—» nelle ultime colonne. Vedi `lib/liveMovers.ts`.
    return [...liveUniQ.data.gainers, ...liveUniQ.data.losers].map(daLiveMover);
  }, [isLive, liveUniQ.data]);

  // Live candidate pool: the union of EVERY EOD mover list — not just
  // the displayed 1G gainers/losers. Polling only the already-shown
  // names froze the live ranking (a stock outside the top-8 could
  // never rise into it because we never polled it). Widening to all
  // mover lists (1d/1w/1m gainers+losers, top-volume, volume-spikes,
  // 52w high/low, PLUS the high-beta/leveraged-bull pool) means a name
  // ranked #40 by EOD — or a leveraged ETF like SOXL/TNA that was flat
  // yesterday — can climb to #1 on live prices and surface. Bounded at
  // MAX_LIVE_TICKERS; useLiveQuotes chunks the pool into parallel
  // <=50 requests.
  const candidateTickers = useMemo(() => {
    if (!isLive) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    const lists: (Mover[] | undefined)[] = [
      // FIRST so they survive the MAX_LIVE_TICKERS cap: the universe-wide
      // live movers are the whole point — a real intraday mover that wasn't
      // an EOD candidate.
      liveUniverseMovers,
      movers.gainers, movers.losers,
      movers.gainers_5d, movers.losers_5d,
      movers.gainers_20d, movers.losers_20d,
      movers.top_volume, movers.volume_spikes,
      movers.new_52w_high, movers.new_52w_low,
      // Leveraged-bull ETFs (SOXL/TNA…) + highest-volatility names —
      // always polled so they can climb into the live ranking even on a
      // day they didn't make the EOD top-N.
      movers.high_beta,
    ];
    for (const list of lists) {
      for (const m of list ?? []) {
        if (m && m.ticker && !seen.has(m.ticker)) {
          seen.add(m.ticker);
          out.push(m.ticker);
        }
      }
    }
    return out.slice(0, MAX_LIVE_TICKERS);
  }, [isLive, movers, liveUniverseMovers]);

  // 15s batch poll (server-cached 10s). Disabled on 1S/1M so we don't
  // burn quota for windows that can't use live prices anyway.
  const liveQ = useLiveQuotes(candidateTickers, isLive);

  // Live overlay carries both change_pct AND price now — price feeds
  // the new price column in the row layout. Previously the map stored
  // only change_pct (which dictated re-ranking) and the price column
  // didn't exist.
  const liveMap = useMemo(() => {
    const map = new Map<
      string,
      { change_pct: number; price: number | null; is_open: boolean; fresh: boolean }
    >();
    const todayISO = new Date().toISOString().slice(0, 10);
    for (const q of liveQ.data?.quotes ?? []) {
      // Una quotazione di una seduta passata non sostituisce la variazione
      // dell'istantanea, che e' piu' recente.
      if (q.change_pct != null && freschezza(q) !== "vecchia") {
        const isOpen = q.market_state === "OPEN" || q.market_state === "PRE";
        map.set(q.ticker, {
          change_pct: q.change_pct,
          price: q.price ?? null,
          // OPEN and PRE both carry a fresh live/pre-market price → pulse dot.
          is_open: isOpen,
          // TODAY's data (live session or post-close provisional). A failed
          // fetch degrades to the EOD fallback carrying YESTERDAY's change
          // (as_of < today, state CLOSED) — that must never be ranked as if
          // it were a live move (the frozen-at-the-open report, 2026-06-11).
          fresh: isOpen || q.as_of_date === todayISO,
        });
      }
    }
    return map;
  }, [liveQ.data]);

  const data = useMemo<WindowedMovers>(() => {
    if (!isLive) return getWindowed(movers, window);
    // Reload continuity: until the first live batch resolves, show the last
    // live board from this session instead of the stale EOD ranking.
    if (liveMap.size === 0 && boardSeed) return boardSeed;
    // Combined pool from EVERY mover list (same union as the live
    // candidate pool) so a name that wasn't an EOD top-gainer but
    // moves intraday can climb into the displayed list. Effective
    // change = live ?? EOD fallback. (Price overlay is applied in the
    // row render; sorting is by change_pct only.)
    const pool: Mover[] = [];
    const freshPool: Mover[] = [];
    const lists: (Mover[] | undefined)[] = [
      // Universe-wide live movers FIRST — so a genuine intraday mover that
      // was never an EOD candidate is eligible to rank (its live change% is
      // overlaid from liveMap below, same as any pool entry).
      liveUniverseMovers,
      movers.gainers, movers.losers,
      movers.gainers_5d, movers.losers_5d,
      movers.gainers_20d, movers.losers_20d,
      movers.top_volume, movers.volume_spikes,
      movers.new_52w_high, movers.new_52w_low,
      // Leveraged-bull ETFs (SOXL/TNA…) + highest-volatility names —
      // always polled so they can climb into the live ranking even on a
      // day they didn't make the EOD top-N.
      movers.high_beta,
    ];
    // Un titolo per riga, nell'ordine della prima lista in cui compare. ⚠️ Le
    // copie successive non si SCARTANO: completano la prima con cio' che le
    // manca. Il giro live viene letto per primo e porta la variazione di
    // oggi; le liste di fine giornata portano settore, indice, sparkline — e
    // prima venivano buttate, lasciando la riga senza.
    const unici = new Map<string, Mover>();
    for (const list of lists) {
      for (const m of list ?? []) {
        if (!m || !m.ticker) continue;
        const gia = unici.get(m.ticker);
        unici.set(m.ticker, gia ? completaMover(gia, m) : m);
      }
    }
    for (const m of unici.values()) {
      const overlay = liveMap.get(m.ticker);
      pool.push(overlay != null ? { ...m, change_pct: overlay.change_pct } : m);
      if (overlay?.fresh) {
        freshPool.push({ ...m, change_pct: overlay.change_pct });
      }
    }
    // While the session is OPEN, rank ONLY rows with TODAY's data: at the
    // bell most fetches are still EOD fallbacks carrying yesterday's ±6%
    // d/d change, which would dominate today's real ±1% early moves and
    // freeze the board on yesterday's set. The fresh subset grows poll by
    // poll (15s); until the FIRST fresh quote arrives we keep the full EOD
    // pool so the card never flashes empty.
    const anyOpen = (liveQ.data?.quotes ?? []).some((q) => q.market_state === "OPEN");
    const ranked = anyOpen && freshPool.length > 0 ? freshPool : pool;
    const withChange = ranked.filter((m) => m.change_pct != null);
    const gainers = [...withChange].sort(
      (a, b) => (b.change_pct as number) - (a.change_pct as number),
    );
    // Losers from the same pool, opposite end — exclude tickers already
    // shown as gainers so a small pool can't double-list the same row.
    const topGainers = new Set(
      gainers.slice(0, ROWS_PER_COL).map((m) => m.ticker),
    );
    const losers = [...withChange]
      .filter((m) => !topGainers.has(m.ticker))
      .sort((a, b) => (a.change_pct as number) - (b.change_pct as number));
    return { gainers, losers, field: "change_pct" };
  }, [isLive, movers, window, liveMap, liveQ.data, boardSeed, liveUniverseMovers]);

  // Persist the live-ranked board for reload continuity (trimmed to the
  // visible rows; sessionStorage = per-tab, dies with the browser session).
  useEffect(() => {
    if (!isLive || liveMap.size === 0) return;
    try {
      sessionStorage.setItem(SNAP_KEY, JSON.stringify({
        ts: Date.now(),
        data: {
          gainers: data.gainers.slice(0, ROWS_PER_COL),
          losers: data.losers.slice(0, ROWS_PER_COL),
          field: data.field,
        },
      }));
    } catch { /* storage full/blocked — cosmetic feature, ignore */ }
  }, [data, isLive, liveMap.size]);

  const liveActive = isLive && liveMap.size > 0;
  // Aggregate market phase across the polled quotes → LIVE / PRE / Closed
  // badge. During pre-market the quotes carry market_state="PRE", so the
  // badge reads PRE and the user knows the % is the pre-open move.
  const faseServer = useMemo(
    () => deriveMarketPhase((liveQ.data?.quotes ?? []).map((q) => q.market_state)),
    [liveQ.data],
  );
  const adesso = useNowTick(15_000);
  const phase = faseMostrata(faseServer, liveQ.dataUpdatedAt, adesso);

  return (
    <Card className="h-full overflow-hidden">
      <CardContent className="p-0 flex flex-col h-full min-h-0">
        <div className={TESTATA_SCHEDA}>
          <SectionTitle
            icon={Flame}
            label="I più mossi"
            right={
              <div className="flex items-center gap-2">
                {liveActive ? <MarketStateBadge phase={phase} pulsa={false} fermoDa={phase === "stale" && faseServer !== "stale" ? liveQ.dataUpdatedAt : null} /> : null}
                <Segmentato<Window>
                  etichetta="Periodo"
                  valore={window}
                  onCambia={setWindow}
                  voci={[
                    { id: "1d", label: "1G", titolo: "Variazione giornaliera — ranking live ogni 15s" },
                    { id: "1w", label: "1S", titolo: "Variazione settimanale (~5 giorni)" },
                    { id: "1m", label: "1M", titolo: "Variazione mensile (~20 giorni)" },
                  ]}
                />
              </div>
            }
          />
        </div>

        {/* Two columns side-by-side. `divide-x` paints a 1px vertical
            border between them. Natural height (no flex-1/overflow): the
            lists are capped at ROWS_PER_COL so they flow to content and the
            card grows to fit — the dashboard grid then equalizes all three
            spotlight cards to the tallest, with no internal scroll. */}
        {/* Stacked on a phone: side-by-side gave each list ~175px, which is
            LESS than this row's fixed columns alone (176px) — the identity
            cell's minmax(0,1fr) collapsed to zero, so the ticker painted on
            top of the price and the right-hand columns were clipped away. */}
        <div
          className={cn(
            "grid gap-x-4",
            stacked ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2",
          )}
        >
          {(["gainers", "losers"] as const).map((side) => {
            const list = side === "gainers" ? data.gainers : data.losers;
            return (
              <div key={side} className="flex flex-col min-w-0 overflow-x-hidden">
                <ColumnHeader side={side} />
                {list.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center p-4 text-xs text-muted-foreground">
                    Nessun dato
                  </div>
                ) : (
                  <ul>
                    {list.slice(0, stacked ? ROWS_PER_COL_STACKED : ROWS_PER_COL).map((m) => {
                      const lq = liveActive ? liveMap.get(m.ticker) : undefined;
                      return (
                        <MoverRow
                          key={m.ticker}
                          flipRef={registerFlip(side + ':' + m.ticker)}
                          m={m}
                          field={data.field}
                          window={window}
                          live={liveActive && liveMap.has(m.ticker)}
                          computedAt={computedAt}
                          livePrice={lq?.price ?? null}
                          livePulse={phase !== "stale" && !!lq?.is_open && lq?.price != null}
                          wide={stacked}
                        />
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
