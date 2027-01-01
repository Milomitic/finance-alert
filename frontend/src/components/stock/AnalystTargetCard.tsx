import { ArrowDown, ArrowRight, ArrowUp, Sparkles, Target, TrendingUp } from "lucide-react";

import { stocks } from "@/api/stocks";
import type { AnalystAction, AnalystPriceTarget, AnalystRating } from "@/api/types";
import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/components/ui/section-title";
import { CardErrorOverlay } from "@/components/stock/CardErrorOverlay";
import { CardRefreshButton } from "@/components/stock/CardRefreshButton";
import { CardUpdatedAt } from "@/components/stock/CardUpdatedAt";
import { useCardRefresh } from "@/hooks/useCardRefresh";
import { useStockFundamentals } from "@/hooks/useStockFundamentals";
import { targetPositivo, VALUTA_TARGET } from "@/lib/analisti";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";
import { FondamentaliNonCaricati } from "@/components/stock/FondamentaliNonCaricati";
import { statoStabile } from "@/lib/query-client";

interface Props {
  ticker: string;
  /** Valuta di quotazione. I target di yfinance arrivano NELLA STESSA unita
   *  della quotazione — il backend li scala insieme al prezzo (vedi
   *  `pence_scale` in stock_fundamentals_service) — quindi qui vanno resi
   *  nella valuta del titolo, non in dollari. */
  currency?: string | null;
}

/* ─── Price-target range bar ────────────────────────────────────────────── */
/* Visualizes the analyst price-target distribution as a horizontal scale:
 *
 *   $low ───●─────|───────────△──── $high
 *           ↑     ↑           ↑
 *        current mean        high
 *
 * A bar conveys the *spread* (how much analysts disagree) and where the
 * current price sits in that spread, which is more informative than the
 * three numbers alone — a current price near low + a wide range = upside,
 * current near high + tight range = limited upside.
 */
/** Il target medio e quanto dista dal prezzo, IN CIMA alla scheda (spostato
 *  qui dalla scheda Stock Score il 2026-10-06, su richiesta). Si rende appena
 *  c'e' un target medio: la barra qui sotto vuole anche minimo e massimo, e
 *  legarlo a lei faceva sparire il target proprio dove mancava solo l'intervallo. */
function TargetInTesta({ pt, currency }: { pt: AnalystPriceTarget; currency: string | null }) {
  const { mean, current, current_as_of } = pt;
  if (mean == null) return null;
  // «14/09» dalla data ISO della chiusura; null quando la base e' ancora il
  // prezzo di yfinance (titolo senza barre), che non ha una data nostra.
  const baseDay = current_as_of ? `${current_as_of.slice(8, 10)}/${current_as_of.slice(5, 7)}` : null;
  const upside =
    current != null && current > 0 ? ((mean - current) / current) * 100 : null;
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 tabular-nums">
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="text-2xl font-bold">{formatMoney(mean, currency)}</span>
        <span className="text-[0.7647rem] text-muted-foreground">target medio</span>
      </div>
      {upside != null && (
        <span
          className={cn(
            "whitespace-nowrap text-sm font-bold",
            upside > 0
              ? TESTO_SU
              : TESTO_GIU,
          )}
          title={
            baseDay
              ? `Variazione al target: ${upside.toFixed(1)}% sulla chiusura ${formatMoney(current, currency)} ` +
                `del ${baseDay}. NON e il prezzo live dell'intestazione, che si aggiorna ogni 15 secondi.`
              : `Variazione al target: ${upside.toFixed(1)}% sul prezzo ${formatMoney(current, currency)} ` +
                "riportato dalla fonte dei target: il titolo non ha ancora chiusure memorizzate."
          }
        >
          {upside >= 0 ? "+" : ""}
          {upside.toFixed(1)}% al target
          <span className="ml-1 text-[0.6765rem] font-normal text-muted-foreground">
            su {formatMoney(current, currency)}
          </span>
        </span>
      )}
    </div>
  );
}

function PriceTargetBar({ pt, currency }: { pt: AnalystPriceTarget; currency: string | null }) {
  const { low, high, mean, median, current, current_as_of } = pt;
  // «14/09»: la data della chiusura su cui sta il marcatore del prezzo.
  const baseDay = current_as_of ? `${current_as_of.slice(8, 10)}/${current_as_of.slice(5, 7)}` : null;
  if (low == null || high == null || mean == null || high <= low) return null;

  const span = high - low;
  // Position helper: clamps to [0,100] so out-of-range markers (e.g. current
  // price below "analyst low") still render at the edge instead of escaping.
  const pos = (v: number | null) =>
    v == null ? null : Math.max(0, Math.min(100, ((v - low) / span) * 100));

  const meanPos = pos(mean);
  const medianPos = pos(median);
  const currentPos = pos(current);

  return (
    <div className="rounded-md bg-muted/40 p-3">
      {/* The bar itself: low → high gradient with markers stacked above. */}
      <div className="relative">
        {/* Marker labels above the bar */}
        <div className="relative h-5 mb-1 text-[0.7059rem]">
          {currentPos != null && (
            <div
              className="absolute -translate-x-1/2 flex flex-col items-center"
              style={{ left: `${currentPos}%` }}
            >
              <span className="font-semibold text-foreground/80">
                {formatMoney(current!, currency)}
              </span>
              {/* Non «ora»: e' l'ultima chiusura, non il prezzo live. */}
              <span className="text-muted-foreground">{baseDay ?? "prezzo"}</span>
            </div>
          )}
        </div>

        {/* The gradient bar */}
        <div className="relative h-2 rounded-full bg-gradient-to-r from-rose-300 via-amber-300 to-emerald-300 dark:from-rose-700 dark:via-amber-700 dark:to-emerald-700">
          {/* Mean tick (always shown) */}
          {meanPos != null && (
            <div
              className="absolute -top-1 -translate-x-1/2 h-4 w-0.5 bg-foreground"
              style={{ left: `${meanPos}%` }}
              title={`Media: ${formatMoney(mean, currency)}`}
            />
          )}
          {/* Median tick (lighter, only if it differs noticeably from mean) */}
          {medianPos != null &&
            median != null &&
            Math.abs(medianPos - (meanPos ?? medianPos)) > 1 && (
              <div
                className="absolute -top-0.5 -translate-x-1/2 h-3 w-0.5 bg-foreground/40"
                style={{ left: `${medianPos}%` }}
                title={`Mediana: ${formatMoney(median, currency)}`}
              />
            )}
          {/* Current-price marker — diamond, sits on top of bar */}
          {currentPos != null && (
            <div
              className="absolute -top-1 -translate-x-1/2 h-4 w-4 rotate-45 bg-foreground border-2 border-background"
              style={{ left: `${currentPos}%` }}
              title={baseDay ? `Chiusura del ${baseDay}: ${formatMoney(current!, currency)}` : `Prezzo: ${formatMoney(current!, currency)}`}
            />
          )}
        </div>

        {/* Low / high labels under the bar */}
        <div className="flex items-center justify-between mt-1.5 text-[0.7647rem] tabular-nums text-muted-foreground">
          <span title="Target più basso fra gli analisti">
            low <span className="font-semibold text-foreground/70">{formatMoney(low, currency)}</span>
          </span>
          <span title="Target più alto fra gli analisti">
            high <span className="font-semibold text-foreground/70">{formatMoney(high, currency)}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

/* ─── Recommendation buy/hold/sell bar (latest snapshot only) ───────────── */

function RatingBar({ r }: { r: AnalystRating }) {
  const buy = r.strong_buy + r.buy;
  const sell = r.strong_sell + r.sell;
  const hold = r.hold;
  const total = buy + hold + sell;
  if (total === 0) return null;
  const pct = (n: number) => `${(n / total) * 100}%`;
  const quota = (n: number) => ({ flex: `${n} 1 0%` });
  return (
    <div>
      <SectionTitle
        icon={TrendingUp}
        label="Recommendation"

        className="mb-1"
        right={
          <span className="tabular-nums text-[0.7059rem] text-muted-foreground">
            {total} analisti
          </span>
        }
      />
      <div className="flex h-2.5 rounded-full overflow-hidden bg-muted">
        {buy > 0 && (
          <div
            className="bg-emerald-500"
            style={{ width: pct(buy) }}
            title={`Buy: ${buy} (di cui ${r.strong_buy} Strong Buy)`}
          />
        )}
        {hold > 0 && (
          <div
            className="bg-amber-400"
            style={{ width: pct(hold) }}
            title={`Hold: ${hold}`}
          />
        )}
        {sell > 0 && (
          <div
            className="bg-rose-500"
            style={{ width: pct(sell) }}
            title={`Sell: ${sell} (di cui ${r.strong_sell} Strong Sell)`}
          />
        )}
      </div>
      {/* Labels: each one centers itself under its bar segment. Zero-count
          categories are skipped entirely (no "0 sell" placeholder).

          ⚠️ The share is a flex-GROW, not a width. With `width: 4.8%` — one
          hold out of 21 — the label got ~30px, "1 hold" does not fit in 30px,
          and it broke onto two lines, doubling the card's height for the
          smallest number on it. `flex: n 1 0%` + `min-w-max` keeps the labels
          proportional while there is room and lets a small one take its own
          width when there is not, borrowing it from the big neighbour. A label
          on one line slightly off-centre beats a label on two. */}
      <div className="mt-1 flex gap-x-2 text-[0.7647rem] tabular-nums">
        {buy > 0 && (
          <span
            className="min-w-max whitespace-nowrap text-center text-emerald-800 dark:text-emerald-300 font-semibold"
            style={quota(buy)}
          >
            {buy} buy
          </span>
        )}
        {hold > 0 && (
          <span
            className="min-w-max whitespace-nowrap text-center text-amber-700 dark:text-amber-300 font-semibold"
            style={quota(hold)}
          >
            {hold} hold
          </span>
        )}
        {sell > 0 && (
          <span
            className="min-w-max whitespace-nowrap text-center text-rose-700 dark:text-rose-300 font-semibold"
            style={quota(sell)}
          >
            {sell} sell
          </span>
        )}
      </div>
    </div>
  );
}

/* ─── Per-analyst actions list (upgrades/downgrades/coverage init) ──────── */
/* Recent yfinance versions DO expose per-analyst price targets via
 * upgrades_downgrades — the AnalystAction type carries optional
 * current_price_target / prior_price_target / price_target_action fields.
 * When present, we render the dollar number and the prior→current arrow
 * inline alongside the rating grade so the user sees both signals at once.
 * When absent (older yfinance, missing data) the row just shows the rating.
 */

/** Map a Yahoo "ToGrade" string to a tone: buy/hold/sell. Yahoo returns
 *  a wide variety of free-form labels ("Buy", "Outperform", "Overweight",
 *  "Strong Buy", etc.) so we use substring matching on a normalized string. */
function gradeTone(grade: string): "buy" | "hold" | "sell" | "neutral" {
  const g = grade.toLowerCase();
  if (
    g.includes("buy") ||
    g.includes("outperform") ||
    g.includes("overweight") ||
    g.includes("positive") ||
    g.includes("accumulate")
  ) {
    return "buy";
  }
  if (
    g.includes("sell") ||
    g.includes("underperform") ||
    g.includes("underweight") ||
    g.includes("negative") ||
    g.includes("reduce")
  ) {
    return "sell";
  }
  if (g.includes("hold") || g.includes("neutral") || g.includes("equal") || g.includes("market perform")) {
    return "hold";
  }
  return "neutral";
}

const TONE_CLASSES: Record<ReturnType<typeof gradeTone>, string> = {
  buy: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200",
  hold: "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200",
  sell: "bg-rose-100 dark:bg-rose-900/40 text-rose-800 dark:text-rose-200",
  neutral: "bg-muted text-muted-foreground",
};

/** Action arrows: Yahoo's "action" field is a short code:
 *   "up" = upgrade, "down" = downgrade, "init" = coverage initiated,
 *   "main"/"reit" = maintained/reiterated. */
function actionIcon(action: string) {
  const a = action.toLowerCase();
  if (a === "up" || a === "upgrade") {
    return <ArrowUp className="h-3 w-3 text-emerald-800 dark:text-emerald-400 shrink-0" />;
  }
  if (a === "down" || a === "downgrade") {
    return <ArrowDown className="h-3 w-3 text-rose-600 dark:text-rose-400 shrink-0" />;
  }
  if (a === "init") {
    return <Sparkles className="h-3 w-3 text-blue-600 dark:text-blue-400 shrink-0" />;
  }
  // main / reit / unknown
  return <ArrowRight className="h-3 w-3 text-muted-foreground shrink-0" />;
}

/** Format YYYY-MM-DD as e.g. "4 mag" (locale-aware short). */
function fmtShortDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("it-IT", { day: "numeric", month: "short" });
}

/** Format a price-target action ("Raises" / "Lowers" / "Maintains" /
 *  "Initiates") into a tone-classed mini-arrow + label pair. We use the
 *  yfinance label rather than infer direction from current vs prior numbers
 *  because the label disambiguates the "Initiates" case (no prior value)
 *  and matches the source-of-truth labeling. */
function priceTargetTone(action: string | null | undefined): {
  cls: string;
  arrow: string;
} {
  switch (action) {
    case "Raises":
      return { cls: TESTO_SU, arrow: "↑" };
    case "Lowers":
      return { cls: TESTO_GIU, arrow: "↓" };
    case "Initiates":
      return { cls: "text-blue-700 dark:text-blue-300", arrow: "✦" };
    case "Maintains":
    default:
      return { cls: "text-muted-foreground", arrow: "→" };
  }
}

/** Compact price-target chip: shows the new dollar number + a tone-colored
 *  arrow indicating the direction of the change.
 *
 *  Uniform-slot behavior (added 2026-05 per user feedback): the target
 *  slot is ALWAYS rendered, even when the action has no extracted
 *  target. A row without a number shows "—" + an "n/d" tone so the
 *  card alignment is consistent across yfinance-structured rows
 *  (which usually carry the target) and news-extracted rows (which
 *  sometimes only have firm + action). Previously the chip simply
 *  vanished, leaving misaligned rows and the impression that some
 *  analyst actions had "lost" their target field. */
function PriceTargetChip({ a }: { a: AnalystAction }) {
  const target = targetPositivo(a.current_price_target);
  const ptTone = priceTargetTone(a.price_target_action);

  if (target == null) {
    // Placeholder slot — keeps row alignment consistent and signals to
    // the user that we tried but couldn't pin down the dollar amount
    // for this particular row. Hover-title explains the n/d.
    return (
      <span
        className="inline-flex items-center gap-0.5 tabular-nums shrink-0 text-muted-foreground italic"
        title={
          a.from_news
            ? "Target non riportato nel titolo/summary della news"
            : "Target non fornito da questa fonte"
        }
      >
        <span className="text-[0.7647rem]">·</span>
        <span>—</span>
      </span>
    );
  }

  // Drop cents when the target is a round number to save 3 chars of width
  // — yfinance's analyst targets are almost always whole-dollar values
  // (e.g. $296, $350) so this almost always trims.
  const fmt = formatMoney(target, VALUTA_TARGET, Number.isInteger(target) ? { decimals: 0 } : {});
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 tabular-nums font-bold shrink-0",
        ptTone.cls,
      )}
    >
      <span className="text-[0.7647rem]">{ptTone.arrow}</span>
      <span>{fmt}</span>
    </span>
  );
}

function ActionsList({ actions }: { actions: AnalystAction[] }) {
  if (actions.length === 0) {
    return (
      <div className="text-[0.7647rem] text-muted-foreground italic px-1 py-2">
        Nessuna azione recente di analisti disponibile.
      </div>
    );
  }
  return (
    <ul className="space-y-1">
      {actions.map((a, i) => {
        const tone = gradeTone(a.to_grade);
        const hasTarget = targetPositivo(a.current_price_target) != null;
        const hasPrior = targetPositivo(a.prior_price_target) != null;
        // Rich tooltip text — single-line layout can't show prior→current
        // detail inline, so the full transition lives on hover.
        const tooltipParts = [
          `${a.firm}: ${a.from_grade || "—"} → ${a.to_grade} (${a.action})`,
        ];
        if (hasTarget) {
          if (hasPrior) {
            tooltipParts.push(
              `Target ${a.price_target_action ?? "—"}: ${formatMoney(a.prior_price_target, VALUTA_TARGET)} → ${formatMoney(a.current_price_target, VALUTA_TARGET)}`,
            );
          } else {
            tooltipParts.push(
              `Target ${a.price_target_action ?? "—"}: ${formatMoney(a.current_price_target, VALUTA_TARGET)}`,
            );
          }
        }

        // News-extracted rows get a small "news" badge after the firm
        // name + clickable wrapping when a source link is available.
        // The original headline lives on hover-title for transparency.
        const isFromNews = a.from_news === true;
        const newsTitle = a.source_title
          ? `${tooltipParts.join("\n")}\n\nDa news: "${a.source_title}"`
          : tooltipParts.join("\n");
        return (
          <li
            key={`${a.date}-${a.firm}-${i}`}
            className="flex items-center gap-1.5 text-[0.7647rem] py-0.5 border-b border-border/40 last:border-b-0"
            title={newsTitle}
          >
            {actionIcon(a.action)}
            {/* Firm: shrinks first when the row gets tight. min-w-0 is
                required for `truncate` to work inside a flex item. */}
            <span className="font-semibold truncate flex-1 min-w-0" title={a.firm}>
              {a.firm}
            </span>
            {isFromNews && (
              a.source_link ? (
                <a
                  href={a.source_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 px-1 py-0.5 rounded text-[0.7059rem] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200 hover:bg-amber-200 dark:hover:bg-amber-800/70"
                  title="Apri articolo originale"
                >
                  news
                </a>
              ) : (
                <span
                  className="shrink-0 px-1 py-0.5 rounded text-[0.7059rem] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200"
                  title="Estratto da news"
                >
                  news
                </span>
              )
            )}
            {/* Grade chip — in a FIXED-WIDTH, left-aligned slot so the
                buy/hold/sell labels line up into a column across every row
                (the firm is flex-1, so without a fixed slot the grade's x
                drifts with the price width). Long grades truncate; full text
                stays on hover. */}
            <span className="shrink-0 w-[4.75rem] flex justify-start">
              <span
                className={cn(
                  "px-1.5 py-px rounded font-semibold truncate max-w-full",
                  TONE_CLASSES[tone],
                )}
                title={a.to_grade || undefined}
              >
                {a.to_grade || "—"}
              </span>
            </span>
            {/* Price target — FIXED-WIDTH, right-aligned slot so the $targets
                form a clean column (a 1- vs 2-digit price no longer shifts the
                whole group). Reads as a "rating + target" unit with the grade. */}
            <span className="shrink-0 w-14 flex justify-end">
              <PriceTargetChip a={a} />
            </span>
            {/* `whitespace-nowrap` is the critical bit: without it, dates
                like "11 mag" can break between the day and the month when
                the row is squeezed (sidebar narrows on lg→md, or a long
                grade like "Overweight" eats the row width). w-10→w-12 also
                gives a few extra px so a two-digit-day Italian month
                ("11 nov", "27 dic") fits cleanly. */}
            <span className="text-muted-foreground tabular-nums shrink-0 w-12 text-right whitespace-nowrap">
              {fmtShortDate(a.date)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/* ─── Card root ─────────────────────────────────────────────────────────── */

/**
 * Analyst price-target + recommendation + per-analyst actions.
 * Sits next to StockHeader at the top of the page so the consensus is
 * visible as soon as the page loads.
 *
 * Layout (top to bottom):
 *   1. Price-target range bar (low / mean / median / high + current marker)
 *   2. Buy/hold/sell distribution bar (latest snapshot)
 *   3. Scrollable list of upgrades/downgrades/initiations
 */
export function AnalystTargetCard({ ticker, currency = null }: Props) {
  const q = statoStabile(useStockFundamentals(ticker));
  const { refresh, isRefreshing, refreshError } = useCardRefresh({
    queryKey: ["stocks", ticker, "fundamentals"],
    mutationFn: () => stocks.fundamentals(ticker, { force: true }),
  });

  if (q.isLoading) {
    return (
      <Card className="h-full">
        <CardContent className="p-4 h-full flex flex-col">
          <SectionTitle icon={Target} label="Analyst" className="mb-2" />
          <div className="flex-1 animate-pulse bg-muted/40 rounded" />
        </CardContent>
      </Card>
    );
  }

  const refreshBtn = (
    <div className="flex items-center gap-1.5">
      <CardUpdatedAt updatedAt={q.data?.fetched_at} />
      <CardRefreshButton
        onClick={refresh}
        busy={isRefreshing}
        title="Aggiorna dati analisti"
      />
    </div>
  );

  if (refreshError) {
    return (
      <Card className="h-full">
        <CardContent className="p-4 h-full flex flex-col">
          <SectionTitle icon={Target} label="Analyst" className="mb-2" right={refreshBtn} />
          <CardErrorOverlay
            error={refreshError}
            onRetry={refresh}
            retrying={isRefreshing}
          />
        </CardContent>
      </Card>
    );
  }

  if (q.isError) {
    return (
      <Card className="h-full">
        <CardContent className="p-4 h-full flex flex-col">
          <SectionTitle icon={Target} label="Analyst" className="mb-2" right={refreshBtn} />
          <FondamentaliNonCaricati errore={q.error} />
        </CardContent>
      </Card>
    );
  }

  const f = q.data;
  const pt = f?.price_target ?? null;
  // Il catalogo la eredita dall'indice e puo' sbagliare: vale quella di Yahoo.
  const quotazione = f?.currency ?? currency;
  const ratings = f?.analyst_ratings ?? [];
  const actions = f?.analyst_actions ?? [];
  const hasPT = pt && pt.mean != null && pt.low != null && pt.high != null;
  const hasTarget = pt != null && pt.mean != null;
  const hasRatings = ratings.length > 0;
  const hasActions = actions.length > 0;

  if (!hasTarget && !hasRatings && !hasActions) {
    return (
      <Card key="vuoto" className="h-full">
        <CardContent className="p-4 h-full flex flex-col">
          <SectionTitle icon={Target} label="Analyst" className="mb-2" right={refreshBtn} />
          <div className="flex-1 flex items-center justify-center text-[0.7647rem] text-muted-foreground text-center px-2">
            Nessuna stima analista disponibile.
          </div>
        </CardContent>
      </Card>
    );
  }

  // Latest rating row (period === "0m" is the current snapshot)
  const latest = ratings.find((r) => r.period === "0m") ?? ratings[0];

  return (
    <Card className="h-full overflow-hidden">
      {/* gap-2 + min-h-0 + the inner overflow-y-auto on the actions list make
          this card resilient: the price-target bar and ratings bar are fixed
          (shrink-0), only the actions list scrolls when there are many rows. */}
      <CardContent className="p-4 h-full flex flex-col gap-2 min-h-0">
        <SectionTitle icon={Target} label="Analyst" className="shrink-0" right={refreshBtn} />

        {hasTarget && pt && (
          <div className="shrink-0">
            <TargetInTesta pt={pt} currency={quotazione} />
          </div>
        )}

        {hasPT && pt && (
          <div className="shrink-0">
            <PriceTargetBar pt={pt} currency={quotazione} />
          </div>
        )}

        {hasRatings && latest && (
          <div className="shrink-0">
            <RatingBar r={latest} />
          </div>
        )}

        {/* Actions list — capped at ~5 visible rows then scrolls internally.
            max-h: 180px ≈ 5-6 single-line rows (each ~28px = py-1 + content
            + border). Halved from the previous 320px since rows compacted
            from 2 lines to 1 with the price target moved inline. Fixed
            cap (vs flex-1) keeps the card compact regardless of action
            count and gives the user a consistent visible window. */}
        {/* ⚠️ Righe piu' basse NON bastano a mostrarne di piu': la lista aveva
            un tetto fisso di 180px, e lo spazio guadagnato sopra sarebbe
            rimasto vuoto sotto. Da `lg` la riga della pagina ha altezza fissa,
            quindi li' la lista prende tutto cio' che resta nella card; sotto
            `lg` la card cresce col contenuto e il tetto resta, altrimenti su un
            telefono la lista si allungherebbe senza fine. */}
        <div className="flex flex-col min-h-0 lg:flex-1">
          <SectionTitle
            icon={ArrowRight}
            label="Azioni recenti"
    
            className="mb-1 shrink-0"
            right={
              actions.length > 0 ? (
                <span className="tabular-nums text-[0.7059rem] text-muted-foreground">
                  {actions.length} totali
                </span>
              ) : undefined
            }
          />
          <div className="overflow-y-auto pr-1 max-h-[180px] lg:max-h-none lg:flex-1 lg:min-h-0">
            <ActionsList actions={actions} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
