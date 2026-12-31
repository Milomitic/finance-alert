/**
 * The intraday timeframes — the ones whose bars carry a meaningful
 * wall-clock time, so charts must show HH:MM on the axis and in the legend
 * instead of a date that repeats for every bar of the same session.
 *
 * SINGLE SOURCE OF TRUTH: this list used to be inlined (`tf === "5m" || tf
 * === "30m" || tf === "1h"`) in PriceChart, MarketChart and the OHLC legend.
 * MarketChart's copy was missing "5m", which is why the 5m market chart
 * rendered a row of identical day-number ticks. Add any new intraday
 * timeframe HERE, never in a call site.
 */
const INTRADAY_TIMEFRAMES = new Set(["5m", "30m", "1h"]);

export function isIntraday(timeframe: string | undefined): boolean {
  return timeframe !== undefined && INTRADAY_TIMEFRAMES.has(timeframe);
}

/**
 * Default visible-bar count per timeframe for chart initial zoom.
 *
 * Rationale: yfinance returns the maximum history per timeframe (60d
 * of 5m/30m bars, 730d of 1h, full history at 1d/1w/1m). If we just
 * call `fitContent()` the user sees everything — for `5m`/`30m` that
 * crams months of intraday into one screen, illegible.
 *
 * Each entry chooses how many *recent* bars to show by default.
 * Returning `null` means "no clamp — show all bars".
 *
 * The user can still pan/zoom freely afterwards; this only sets the
 * initial visible logical range right after `setData()`.
 */
export function defaultVisibleBars(timeframe: string | undefined, larghezza?: number): number | null {
  const barre = barrePerDurata(timeframe);
  /* Giornaliere e settimanali: non piu' di una candela ogni 3px, o su telefono
   * un anno sta in 248px e ogni candela e' larga meno di un pixel (FA-223).
   * Le altre durate hanno gia' finestre corte: a 3px il 5 minuti mostrerebbe
   * meno di una seduta. Larghezza ignota o zero: resta il numero pieno. */
  if (barre === null || !(timeframe === "1d" || timeframe === "1w") || !larghezza || larghezza <= 0) {
    return barre;
  }
  return Math.min(barre, Math.max(MINIMO_A_SCHERMO, Math.floor(larghezza / PIXEL_PER_CANDELA)));
}

const PIXEL_PER_CANDELA = 3;
const MINIMO_A_SCHERMO = 60;

function barrePerDurata(timeframe: string | undefined): number | null {
  switch (timeframe) {
    case "5m":
      return 200;  // ~2.5 trading days × ~78 5-min bars/day
    case "30m":
      return 100;  // ~7.5 trading days × 13 30-min bars/day (was 65)
    case "1h":
      return 210;  // ~30 days × 7 1h bars/day
    case "1d":
      return 252;  // ~1 trading year
    case "1w":
      return 260;  // ~5 years
    case "1m":
      return 240;  // ~20 years (caps below available for younger tickers)
    case "all":
      // Legacy alias (selector option removed): the API resolves it to
      // monthly, so zoom it like "1m" for a consistent long-term view.
      return 240;
    default:
      // Legacy keys (1y/3m/6m/5y) and unknown timeframes — fit all.
      return null;
  }
}

/** La larghezza dell'area di disegno, se il grafico la sa gia'. */
export function larghezzaGrafico(chart: { timeScale: () => { width?: () => unknown } } | null | undefined): number | undefined {
  const w = chart?.timeScale().width?.();
  return typeof w === "number" && w > 0 ? w : undefined;
}
