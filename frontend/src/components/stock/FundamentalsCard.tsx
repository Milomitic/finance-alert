import { ArrowDownRight, ArrowUpRight, BarChart3, CalendarClock } from "lucide-react";
import { Suspense, lazy, useMemo, useState, type ReactNode } from "react";

import { stocks } from "@/api/stocks";
import type { ChartPoint } from "./MiniTrendChart";

/* Pigro: e' l'unico uso di Recharts sulla pagina, 374 kB grezzi per una
   scheda sotto la piega. Vedi MiniTrendChart.tsx. */
const MiniTrendChart = lazy(() => import("./MiniTrendChart"));
import type {
  FundamentalsAnnual, FundamentalsEarnings, FundamentalsQuarterly,
} from "@/api/types";
import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/components/ui/section-title";
import { CardErrorOverlay } from "@/components/stock/CardErrorOverlay";
import { SourceDegradedNote } from "@/components/stock/SourceDegradedNote";
import { CardRefreshButton } from "@/components/stock/CardRefreshButton";
import { CardUpdatedAt } from "@/components/stock/CardUpdatedAt";
import { useScorreDiLato } from "@/hooks/useScorreDiLato";
import { useCardRefresh } from "@/hooks/useCardRefresh";
import { useNowTick } from "@/hooks/useNowTick";
import { useStockFundamentals } from "@/hooks/useStockFundamentals";
import { CONFIDENZA_BASSA_FONDAMENTALI, completezzaFondamentali } from "@/lib/confidenza";
import { formatBigMoney, formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { HintLabel } from "@/components/ui/info-hint";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";
import { QueryError } from "@/components/ui/query-error";
import { statoStabile } from "@/lib/query-client";

const EPS_GAAP_TRIMESTRALE =
  "EPS GAAP del trimestre (conto economico) — include poste straordinarie (es. costi di fusione, impairment).";

const EPS_GAAP_ANNUALE =
  "EPS GAAP (conto economico) — include poste straordinarie (es. costi di fusione, impairment). Può divergere fortemente dalla somma degli EPS adjusted trimestrali.";

/* ─── Le due tabelle su telefono (2026-09-22, richiesta dell'utente) ─────── *
 *
 * A 375px sette colonne compresse nella larghezza della scheda andavano a capo
 * nelle intestazioni e schiacciavano le cifre. Sotto `sm` nessuna cella va a
 * capo (`whitespace-nowrap`), quindi la tabella prende la sua larghezza
 * NATURALE — una tabella non scende mai sotto il proprio contenuto minimo,
 * anche con `w-full` — e scorre di lato dentro il contenitore che gia'
 * scorreva in verticale: `overflow-y: auto` porta con se' anche l'asse x, per
 * specifica.
 *
 * ⚠️ La prima colonna resta FERMA mentre il resto scorre: e' l'identita' della
 * riga (l'anno, la data della trimestrale), e una riga di cifre senza sapere
 * di quale trimestre sono e' rumore — la regola «quando manca lo spazio cede
 * la decorazione, non l'etichetta». Una cella ferma ha bisogno di un fondo
 * PIENO, altrimenti le cifre le scorrono sotto in trasparenza: le righe
 * colorate passano la loro tinta in `--tinta`, che la cella dipinge sopra il
 * fondo della scheda. Senza la variabile il gradiente non e' valido e resta
 * il solo fondo della scheda, cioe' il caso di una riga normale.
 *
 * Il bordo destro e' un'ombra interna e non un `border`: con
 * `border-collapse` il bordo di una cella ferma scorre via con la tabella.
 *
 * Letterali interi, per il purger di Tailwind. */
const TABELLA = "w-full text-[0.7647rem] tabular-nums max-sm:whitespace-nowrap";
const PRIMA_CELLA =
  "max-sm:sticky max-sm:left-0 max-sm:z-[1] max-sm:bg-card " +
  "max-sm:bg-[linear-gradient(var(--tinta),var(--tinta))] " +
  "max-sm:shadow-[inset_-1px_0_0_hsl(var(--border))]";
const PRIMA_INTESTAZIONE =
  "max-sm:sticky max-sm:left-0 max-sm:z-20 max-sm:bg-card " +
  "max-sm:shadow-[inset_-1px_0_0_hsl(var(--border))]";
/* EPS GAAP resta a schermo solo da `sm`: su telefono e' la colonna che si
   legge meno — non e' confrontabile col consensus — e la spiegazione del
   perche' sta comunque nel popup dell'intestazione, da desktop. */
const SOLO_DA_SM = "hidden sm:table-cell";

/* ⚠️ Due decimali AL MASSIMO in ogni colonna numerica, su richiesta
   dell'utente. `formatMoney` concede quattro decimali sotto l'unita', ed e'
   giusto per un prezzo da pochi centesimi; un utile per azione si legge al
   centesimo, e «$0.2345» accanto a «$1.20» faceva sembrare le cifre di due
   tabelle diverse. Decimali CHIESTI, quindi fissi: la colonna resta
   allineata. */
const EPS = { decimals: 2 } as const;

/* ─── Una valuta per famiglia di cifre (FA-217) ──────────────────────────── *
 *
 * Le manda il server (`valute_scheda`): i conti, il ricavo pubblicato di una
 * trimestrale (un'altra fonte), le stime di ricavo e l'EPS delle trimestrali.
 * Di solito coincidono; TSM ha i ricavi in dollari taiwanesi e gli EPS in
 * dollari, VALE tutto in dollari tranne il ricavo pubblicato, in reais. Nessuna
 * e' quella di quotazione.
 *
 * ⚠️ Due cifre in valute diverse NON si confrontano: niente crescita, niente
 * colore, niente asse in comune.
 *
 * null = ignota, e la cifra resta NUDA, mai in dollari. */
interface Valute {
  conti: string | null;
  ricaviPubblicati: string | null;
  stimeRicavi: string | null;
  eps: string | null;
}

interface Props {
  ticker: string;
}

/* ─── Formatting helpers ────────────────────────────────────────────────── */


/** Il riquadro delle tabelle dei conti. Scorre anche di lato: su telefono
 *  «Surp» stava fuori dalla scheda, che taglia (FA-222). Il `tabIndex` c'e' solo
 *  quando c'e' davvero qualcosa da scorrere. */
function RiquadroConti({ children }: { children: ReactNode }) {
  const [rif, scorre] = useScorreDiLato();
  return (
    <div
      ref={rif}
      className="mt-2 flex-1 min-h-0 overflow-x-auto overflow-y-auto pr-1 -mr-1"
      tabIndex={scorre ? 0 : undefined}
      role={scorre ? "region" : undefined}
      aria-label={scorre ? "Conti, la tabella scorre di lato" : undefined}
    >
      {children}
    </div>
  );
}

function fmtPctSurp(v: number | null | undefined): { text: string; color: string } {
  if (v == null) return { text: "—", color: "text-muted-foreground" };
  const sign = v >= 0 ? "+" : "";
  return {
    text: `${sign}${v.toFixed(2)}%`,
    color: v > 0 ? TESTO_SU : v < 0 ? TESTO_GIU : "text-muted-foreground",
  };
}

/** Compare a reported value vs its estimate and return a beat/miss tone class.
 *  Returns "" when either side is missing — neutral, no coloring claim. Used
 *  to color the EPS-reported and Revenue-reported cells alongside the
 *  surprise-percent cell, so the user sees the beat/miss signal at a glance
 *  without having to read across to the rightmost column. */
function beatTone(reported: number | null | undefined, estimate: number | null | undefined): string {
  if (reported == null || estimate == null) return "";
  if (reported > estimate) return TESTO_SU;
  if (reported < estimate) return TESTO_GIU;
  return "";
}

const shortYear = (iso: string) => `FY${iso.slice(2, 4)}`;
const shortQuarter = (iso: string) => {
  const [y, m] = iso.split("-");
  return `Q${Math.ceil(parseInt(m, 10) / 3)} ${y.slice(2)}`;
};
const shortDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y.slice(2)}`;
};

function yoy(curr: number | null, prev: number | null | undefined): string {
  if (curr == null || prev == null || prev === 0) return "—";
  const pct = ((curr - prev) / Math.abs(prev)) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

/* ─── Chart components ──────────────────────────────────────────────────── */



/* ─── Quarter mapping helpers ───────────────────────────────────────────── */

/** Map an earnings RELEASE date (YYYY-MM-DD) to the fiscal quarter it
 *  reports on. Earnings are typically released ~4-6 weeks after quarter end,
 *  so we subtract 45 days to land in the right quarter. Returns "YYYY-Q[1-4]". */
function earningsDateToFiscalQuarter(isoDate: string): string {
  const d = new Date(isoDate);
  d.setDate(d.getDate() - 45);
  const y = d.getFullYear();
  const q = Math.floor(d.getMonth() / 3) + 1;
  return `${y}-Q${q}`;
}

/** Map a quarterly fiscal_quarter_end (YYYY-MM-DD) to "YYYY-Q[1-4]". */
function fiscalEndToQuarter(isoDate: string): string {
  const d = new Date(isoDate);
  const y = d.getFullYear();
  const q = Math.floor(d.getMonth() / 3) + 1;
  return `${y}-Q${q}`;
}

/* ─── Tab content builders ──────────────────────────────────────────────── */

interface AnnualEarningsAggregate {
  fiscal_year: string;
  eps_est: number | null;
  eps_real: number | null;
  surprise_pct: number | null;
  revenue_est: number | null;
  revenue_real: number | null;
}

/** Aggregate quarterly earnings into annual buckets — yfinance doesn't
 *  expose annual estimates directly, so we sum the 4 quarters of each year. */
function aggregateAnnualEarnings(
  earnings: FundamentalsEarnings[],
): Map<string, AnnualEarningsAggregate> {
  const byYear = new Map<string, AnnualEarningsAggregate>();
  for (const e of earnings) {
    const year = e.date.slice(0, 4);
    const cur = byYear.get(year) ?? {
      fiscal_year: year,
      eps_est: 0, eps_real: 0,
      surprise_pct: null,
      revenue_est: 0, revenue_real: 0,
    };
    if (e.eps_estimate != null) cur.eps_est = (cur.eps_est ?? 0) + e.eps_estimate;
    if (e.eps_reported != null) cur.eps_real = (cur.eps_real ?? 0) + e.eps_reported;
    if (e.revenue_estimate != null) cur.revenue_est = (cur.revenue_est ?? 0) + e.revenue_estimate;
    if (e.revenue_reported != null) cur.revenue_real = (cur.revenue_real ?? 0) + e.revenue_reported;
    byYear.set(year, cur);
  }
  // Compute % surprise (sum-based) per year
  for (const v of byYear.values()) {
    if (v.eps_est && v.eps_real != null) {
      v.surprise_pct = ((v.eps_real - v.eps_est) / Math.abs(v.eps_est)) * 100;
    }
  }
  return byYear;
}

function AnnualTabBody({
  annual, earnings, currFyEpsEstimate, currFyRevenueEstimate, valute,
}: {
  annual: FundamentalsAnnual[];
  earnings: FundamentalsEarnings[];
  /** Consensus full-year EPS/revenue for the FY in progress (yfinance
   *  estimate tables, `0y` avg). Null on thin-coverage tickers. */
  currFyEpsEstimate: number | null;
  currFyRevenueEstimate: number | null;
  /** Vedi la nota sulle valute in cima al file. */
  valute: Valute;
}) {
  const ricaviConfrontabili = valute.stimeRicavi === valute.conti;
  const annualEarnings = useMemo(() => aggregateAnnualEarnings(earnings), [earnings]);
  const hasEstimate =
    Array.from(annualEarnings.values()).some((v) => v.eps_est && v.eps_est > 0) ||
    currFyEpsEstimate != null ||
    currFyRevenueEstimate != null;

  // Chart goes oldest → newest (left → right) for readability; the table
  // below goes newest → oldest (most recent at the top) per user request.
  const annualAsc = useMemo(
    () => [...annual].sort((a, b) => a.fiscal_year_end.localeCompare(b.fiscal_year_end)),
    [annual],
  );
  const annualDesc = useMemo(() => [...annualAsc].reverse(), [annualAsc]);

  // L'asse degli EPS porta UNA valuta, quella dei conti: le stime in un'altra
  // (TSM, PRU.L) restano nella tabella.
  const epsConfrontabili = valute.eps === valute.conti;

  // Chart points: actuals from `annual`, estimates from aggregated `earnings`
  const chartData: ChartPoint[] = annualAsc.map((a) => {
    const year = a.fiscal_year_end.slice(0, 4);
    const agg = annualEarnings.get(year);
    return {
      label: shortYear(a.fiscal_year_end),
      revenue: a.revenue,
      revenue_est: ricaviConfrontabili ? agg?.revenue_est ?? null : null,
      eps: a.eps,
      eps_est: epsConfrontabili ? agg?.eps_est ?? null : null,
    };
  });
  // Extend the chart to the CURRENT fiscal year with the consensus point, so
  // the dashed estimate series reaches the same FY the table's "stima" row
  // shows — table and chart must tell one story.
  const epsInCorso = epsConfrontabili ? currFyEpsEstimate : null;
  const ricaviInCorso = ricaviConfrontabili ? currFyRevenueEstimate : null;
  if (annualAsc.length > 0 && (epsInCorso != null || ricaviInCorso != null)) {
    const currFy =
      Number(annualAsc[annualAsc.length - 1].fiscal_year_end.slice(0, 4)) + 1;
    chartData.push({
      label: `FY${String(currFy).slice(2, 4)}`,
      revenue: null,
      revenue_est: ricaviInCorso,
      eps: null,
      eps_est: epsInCorso,
    });
  }

  // Two stacked sections — chart with EXPLICIT pixel height (no flex/grid
  // height-calc dance), table fills remaining space and scrolls. This
  // pattern is bulletproof inside a card with `overflow-hidden` on the
  // outer Card: even if the table content is huge, scroll stays inside.
  return (
    <>
      <div style={{ height: 200 }} className="shrink-0">
        <Suspense
          fallback={
            <div className="h-full w-full animate-pulse rounded bg-muted/40" />
          }
        >
          <MiniTrendChart
            data={chartData}
            hasEstimate={hasEstimate}
            currency={valute.conti}
            epsCurrency={valute.conti}
          />
        </Suspense>
      </div>
      <RiquadroConti>
        <table className={TABELLA}>
          <thead className="text-[0.7059rem] tracking-wide text-muted-foreground uppercase sticky top-0 bg-card z-10">
            <tr>
              <th className={cn("px-1.5 py-1 text-left", PRIMA_INTESTAZIONE)}>FY</th>
              <th className="px-1.5 py-1 text-right">Rev</th>
              <th className="px-1.5 py-1 text-right">YoY</th>
              <th className="px-1.5 py-1 text-right">Net Inc</th>
              <th
                className={cn("px-1.5 py-1 text-right", SOLO_DA_SM)}
              >
                <HintLabel text={EPS_GAAP_ANNUALE}><span>
                    EPS
                    <span className="ml-0.5 text-[0.6471rem] align-top text-muted-foreground">GAAP</span>
                  </span></HintLabel>
              </th>
              <th
                className="px-1.5 py-1 text-right"
              >
                <HintLabel text="EPS adjusted — somma degli EPS reported trimestrali (esclude le poste straordinarie). È la metrica confrontata col consensus analisti (Est EPS) e usata per la Surprise.">EPS adj.</HintLabel>
              </th>
              <th className="px-1.5 py-1 text-right">Est EPS</th>
              <th className="px-1.5 py-1 text-right">Surp</th>
            </tr>
          </thead>
          <tbody>
            {/* Estimate row — the CURRENT fiscal year (in progress), from the
                analyst consensus. Label = newest actual FY + 1; shown only
                when we have at least one estimate AND an actual year to
                anchor the label. Muted + "stima" chip: these are forecasts,
                not results — Net Inc / EPS GAAP / Surprise stay "—". */}
            {annualDesc.length > 0 &&
              (currFyEpsEstimate != null || currFyRevenueEstimate != null) && (() => {
                const lastActual = annualDesc[0];
                const currFy = Number(lastActual.fiscal_year_end.slice(0, 4)) + 1;
                const yoyEst =
                  currFyRevenueEstimate != null && ricaviConfrontabili
                    ? yoy(currFyRevenueEstimate, lastActual.revenue)
                    : "—";
                return (
                  <tr className="border-t border-border/40 bg-muted/20 text-muted-foreground italic [--tinta:hsl(var(--muted)/0.2)]">
                    <td className={cn("px-1.5 py-1 font-mono not-italic whitespace-nowrap", PRIMA_CELLA)}>
                      <span className="inline-flex items-center gap-1">
                        FY{String(currFy).slice(2, 4)}
                        <span className="not-italic px-1 py-px rounded border border-blue-400/40 text-blue-500 dark:text-blue-400 text-[0.6471rem] uppercase tracking-wider font-semibold">
                          stima
                        </span>
                      </span>
                    </td>
                    <td className="px-1.5 py-1 text-right">
                      {formatBigMoney(currFyRevenueEstimate, valute.stimeRicavi)}
                    </td>
                    <td className="px-1.5 py-1 text-right">{yoyEst}</td>
                    <td className="px-1.5 py-1 text-right">—</td>
                    <td className={cn("px-1.5 py-1 text-right", SOLO_DA_SM)}>—</td>
                    <td className="px-1.5 py-1 text-right">—</td>
                    <td className="px-1.5 py-1 text-right font-semibold not-italic">
                      {formatMoney(currFyEpsEstimate, valute.eps, EPS)}
                    </td>
                    <td className="px-1.5 py-1 text-right">—</td>
                  </tr>
                );
              })()}
            {annualDesc.map((a) => {
              const year = a.fiscal_year_end.slice(0, 4);
              const agg = annualEarnings.get(year);
              const surp = fmtPctSurp(agg?.surprise_pct);
              const beat = agg?.surprise_pct != null && agg.surprise_pct > 0;
              // YoY: compare against the year before (one position earlier
              // in the ASC array, since DESC walks newest → oldest).
              const ascIdx = annualAsc.findIndex((x) => x.fiscal_year_end === a.fiscal_year_end);
              const prevYear = ascIdx > 0 ? annualAsc[ascIdx - 1] : null;
              // Adjusted annual EPS = Σ quarterly reported EPS. This is
              // the consensus-comparable figure (Est EPS / Surp are
              // adjusted-based), so colour the BEAT/MISS on it — not on
              // GAAP, where comparing to an adjusted estimate is
              // apples-to-oranges (the OMC FY25 −0.27 vs 8.25 case).
              const epsAdj = agg?.eps_real ?? null;
              const epsAdjTone = beatTone(epsAdj, agg?.eps_est);
              return (
                <tr key={a.fiscal_year_end} className="border-t border-border/40 hover:bg-muted/30">
                  <td className={cn("px-1.5 py-1 font-mono whitespace-nowrap", PRIMA_CELLA)}>{shortYear(a.fiscal_year_end)}</td>
                  <td className="px-1.5 py-1 text-right">{formatBigMoney(a.revenue, valute.conti)}</td>
                  <td className="px-1.5 py-1 text-right text-muted-foreground">
                    {prevYear ? yoy(a.revenue, prevYear.revenue) : "—"}
                  </td>
                  <td className="px-1.5 py-1 text-right">{formatBigMoney(a.net_income, valute.conti)}</td>
                  {/* GAAP EPS — neutral/muted: it's the audited legal
                      figure but NOT comparable to the adjusted consensus,
                      so no beat/miss colour claim here. */}
                  <td className={cn("px-1.5 py-1 text-right text-muted-foreground", SOLO_DA_SM)}>
                    {formatMoney(a.eps, valute.conti, EPS)}
                  </td>
                  <td className={cn("px-1.5 py-1 text-right font-semibold", epsAdjTone)}>
                    {formatMoney(epsAdj, valute.eps, EPS)}
                  </td>
                  <td className="px-1.5 py-1 text-right text-muted-foreground">
                    {formatMoney(agg?.eps_est ?? null, valute.eps, EPS)}
                  </td>
                  <td className={cn("px-1.5 py-1 text-right font-semibold", surp.color)}>
                    <span className="inline-flex items-center gap-0.5 justify-end">
                      {agg?.surprise_pct != null && (beat ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />)}
                      {surp.text}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </RiquadroConti>
    </>
  );
}

function QuarterlyTabBody({
  quarterly, earnings, nextEarningsDate, nextEarningsWhen, nextEpsEstimate, nextRevenueEstimate,
  valute,
}: {
  quarterly: FundamentalsQuarterly[];
  earnings: FundamentalsEarnings[];
  nextEarningsDate: string | null;
  /** Pre/after-market hint for the upcoming earnings — drives sun/moon glyph. */
  nextEarningsWhen: "pre" | "after" | null;
  nextEpsEstimate: number | null;
  nextRevenueEstimate: number | null;
  /** Vedi la nota sulle valute in cima al file. */
  valute: Valute;
}) {
  // Nel grafico i ricavi sono i soli pubblicati, nella tabella anche dai conti.
  const stimeNelGrafico = valute.stimeRicavi === valute.ricaviPubblicati;
  // **Dedup earnings by fiscal quarter**, keeping the most recent release per
  // quarter. yfinance occasionally returns two earnings entries that both map
  // to the same fiscal quarter via the `release_date - 45d` heuristic — for
  // example a fiscal-Q1 release in early Feb and an estimates row carrying
  // the next quarter's estimates that lands in the same bucket. The user
  // sees both as "Q1 26" with different dates which is confusing. We pick
  // the row with the latest release date (which is also the row with
  // populated `eps_reported` 99% of the time) and drop the rest.
  const earningsDedup = useMemo(() => {
    const byFq = new Map<string, FundamentalsEarnings>();
    for (const e of earnings) {
      const fq = earningsDateToFiscalQuarter(e.date);
      const existing = byFq.get(fq);
      if (!existing || e.date.localeCompare(existing.date) > 0) {
        byFq.set(fq, e);
      }
    }
    return Array.from(byFq.values());
  }, [earnings]);

  // Chart goes oldest → newest (left → right) so the trend reads naturally.
  // The table below reverses to show newest → oldest at the top. Both views
  // operate on the deduped set.
  const earningsAsc = useMemo(
    () => [...earningsDedup].sort((a, b) => a.date.localeCompare(b.date)),
    [earningsDedup],
  );
  const earningsDesc = useMemo(() => [...earningsAsc].reverse(), [earningsAsc]);

  const chartData: ChartPoint[] = useMemo(() => {
    return earningsAsc.map((e) => ({
      label: shortDate(e.date),
      revenue: e.revenue_reported,
      revenue_est: stimeNelGrafico ? e.revenue_estimate : null,
      eps: e.eps_reported,
      eps_est: e.eps_estimate,
    }));
  }, [earningsAsc, stimeNelGrafico]);
  const hasEstimate = earningsDedup.some((e) => e.eps_estimate != null);

  // Pair up earnings with quarterly history by FISCAL QUARTER (YYYY-Q1..Q4),
  // NOT by year-month. Earnings release date ≠ quarter end date — subtracting
  // ~45 days from the release date lands in the reporting quarter.
  const revByQuarter = new Map<string, number | null>();
  // GAAP quarterly EPS (from the income statement) keyed by fiscal
  // quarter, so each earnings row can show GAAP alongside the adjusted
  // `eps_reported`. This is what makes the OMC story legible at the
  // quarter level: Q4'25 GAAP −4.02 next to adj. +2.59.
  const epsGaapByQuarter = new Map<string, number | null>();
  for (const q of quarterly) {
    revByQuarter.set(fiscalEndToQuarter(q.fiscal_quarter_end), q.revenue);
    epsGaapByQuarter.set(fiscalEndToQuarter(q.fiscal_quarter_end), q.eps);
  }
  // NOTE: the "storico" tail (quarters from `quarterly` not covered by
  // `earnings`) was removed per user request. Those rows were redundant —
  // they carried only revenue/EPS without estimates or surprise %, and
  // visually duplicated quarter labels already shown above. The deduped
  // earnings list is the canonical view.

  // Next-earnings row only renders when we have at least a date — without
  // a date the whole row is meaningless. EPS/Revenue estimates may be null
  // (yfinance hasn't published consensus yet) and we render "—" in that case.
  const hasNextRow = !!nextEarningsDate;

  return (
    <>
      <div style={{ height: 200 }} className="shrink-0">
        <Suspense
          fallback={
            <div className="h-full w-full animate-pulse rounded bg-muted/40" />
          }
        >
          <MiniTrendChart
            data={chartData}
            hasEstimate={hasEstimate}
            currency={valute.ricaviPubblicati}
            epsCurrency={valute.eps}
          />
        </Suspense>
      </div>
      <RiquadroConti>
        <table className={TABELLA}>
          <thead className="text-[0.7059rem] tracking-wide text-muted-foreground uppercase sticky top-0 bg-card z-10">
            <tr>
              <th className={cn("px-1.5 py-1 text-left", PRIMA_INTESTAZIONE)}>Data</th>
              <th className="px-1.5 py-1 text-right">Rev</th>
              <th className="px-1.5 py-1 text-right">Est Rev</th>
              <th
                className={cn("px-1.5 py-1 text-right", SOLO_DA_SM)}
              >
                <HintLabel text={EPS_GAAP_TRIMESTRALE}><span>
                    EPS
                    <span className="ml-0.5 text-[0.6471rem] align-top text-muted-foreground">GAAP</span>
                  </span></HintLabel>
              </th>
              <th
                className="px-1.5 py-1 text-right"
              >
                <HintLabel text="EPS adjusted reported — la cifra confrontata col consensus (Est EPS) e usata per la Surprise.">EPS adj.</HintLabel>
              </th>
              <th className="px-1.5 py-1 text-right">Est EPS</th>
              <th className="px-1.5 py-1 text-right">Surp</th>
            </tr>
          </thead>
          <tbody>
            {/* Forward-looking row: next earnings event. Date + estimates are
                the only populated cells (no actuals yet — that's the point).
                Subtle blue tint + italic to set it apart from confirmed rows. */}
            {hasNextRow && (
              <tr
                className="border-t border-border/40 bg-blue-50/60 dark:bg-blue-950/20 [--tinta:rgb(239_246_255/0.6)] dark:[--tinta:rgb(23_37_84/0.2)]"
                title="Prossima trimestrale: solo le stime, i risultati non ci sono ancora"
              >
                {/* `whitespace-nowrap` su OGNI prima cella delle due tabelle: la
                    colonna e' l'identita' della riga, e a capo si leggeva come
                    due righe diverse. */}
                <td className={cn("px-1.5 py-1 whitespace-nowrap", PRIMA_CELLA)}>
                  <span className="inline-flex items-center gap-1 font-mono text-blue-700 dark:text-blue-300">
                    {shortDate(nextEarningsDate!)}
                  </span>
                  {/* Pre/after-market icon — same glyphs as the calendar's
                      EventChip. Sun = pre-open release, moon = after-close. */}
                  {nextEarningsWhen === "pre" && (
                    <span
                      className="ml-1 text-[0.7059rem] leading-none shrink-0 text-amber-500"
                      title="Pre-market: earnings rilasciati prima dell'apertura della sessione"
                      aria-label="pre-market"
                    >
                      ☀
                    </span>
                  )}
                  {nextEarningsWhen === "after" && (
                    <span
                      className="ml-1 text-[0.7059rem] leading-none shrink-0 opacity-80"
                      title="After-market: earnings rilasciati dopo la chiusura della sessione"
                      aria-label="after-market"
                    >
                      ☾
                    </span>
                  )}
                  {/* Niente etichetta «prossima», su richiesta: mandava la
                      cella a capo. La riga resta riconoscibile dal fondo blu
                      e dalla data futura, e il nome sta nel `title` della riga. */}
                </td>
                <td className="px-1.5 py-1 text-right text-muted-foreground italic">—</td>
                <td className="px-1.5 py-1 text-right text-blue-700 dark:text-blue-300 font-semibold">
                  {formatBigMoney(nextRevenueEstimate, valute.stimeRicavi)}
                </td>
                {/* GAAP EPS + adj. EPS — both empty (no actuals yet). */}
                <td className={cn("px-1.5 py-1 text-right text-muted-foreground italic", SOLO_DA_SM)}>—</td>
                <td className="px-1.5 py-1 text-right text-muted-foreground italic">—</td>
                <td className="px-1.5 py-1 text-right text-blue-700 dark:text-blue-300 font-semibold">
                  {formatMoney(nextEpsEstimate, valute.eps, EPS)}
                </td>
                <td className="px-1.5 py-1 text-right text-muted-foreground italic">—</td>
              </tr>
            )}
            {earningsDesc.map((e) => {
              const surp = fmtPctSurp(e.surprise_pct);
              const beat = e.surprise_pct != null && e.surprise_pct > 0;
              const fq = earningsDateToFiscalQuarter(e.date);
              const revActual = e.revenue_reported ?? revByQuarter.get(fq) ?? null;
              // Due fonti, e due valute: vedi la nota in cima al file.
              const revValuta = e.revenue_reported != null ? valute.ricaviPubblicati : valute.conti;
              const revTone = revValuta === valute.stimeRicavi ? beatTone(revActual, e.revenue_estimate) : "";
              const epsTone = beatTone(e.eps_reported, e.eps_estimate);
              return (
                <tr key={e.date} className="border-t border-border/40 hover:bg-muted/30">
                  {/* Su telefono solo la DATA della trimestrale (richiesta
                      dell'utente): il trimestre fiscale e' una deduzione
                      (`data - 45 giorni`), la data e' il fatto. Da `sm` tornano
                      entrambi, il trimestre per primo e la data fra parentesi. */}
                  <td className={cn("px-1.5 py-1 whitespace-nowrap", PRIMA_CELLA)}>
                    <span className="hidden font-mono sm:inline">{shortQuarter(`${fq.slice(0, 4)}-${(parseInt(fq.slice(6), 10) * 3).toString().padStart(2, "0")}-01`)}</span>
                    <span className="font-mono sm:ml-1 sm:font-sans sm:text-muted-foreground">
                      <span className="hidden sm:inline">(</span>
                      {shortDate(e.date)}
                      <span className="hidden sm:inline">)</span>
                    </span>
                  </td>
                  <td className={cn("px-1.5 py-1 text-right font-semibold", revTone)}>
                    {formatBigMoney(revActual, revValuta)}
                  </td>
                  <td className="px-1.5 py-1 text-right text-muted-foreground">
                    {formatBigMoney(e.revenue_estimate, valute.stimeRicavi)}
                  </td>
                  {/* GAAP EPS for the quarter (from the income
                      statement) — muted, no beat/miss claim (not
                      consensus-comparable). "—" when yfinance has no
                      quarterly statement row for this fiscal quarter. */}
                  <td className={cn("px-1.5 py-1 text-right text-muted-foreground", SOLO_DA_SM)}>
                    {(() => {
                      const g = epsGaapByQuarter.get(fq);
                      return formatMoney(g, valute.conti, EPS);
                    })()}
                  </td>
                  <td className={cn("px-1.5 py-1 text-right font-semibold", epsTone)}>
                    {formatMoney(e.eps_reported, valute.eps, EPS)}
                  </td>
                  <td className="px-1.5 py-1 text-right text-muted-foreground">
                    {formatMoney(e.eps_estimate, valute.eps, EPS)}
                  </td>
                  <td className={cn("px-1.5 py-1 text-right font-semibold", surp.color)}>
                    <span className="inline-flex items-center gap-0.5 justify-end">
                      {e.surprise_pct != null && (beat ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />)}
                      {surp.text}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </RiquadroConti>
    </>
  );
}

/* ─── Outer card ────────────────────────────────────────────────────────── */

type TabKey = "annual" | "quarterly";

export function FundamentalsCard({ ticker }: Props) {
  const q = statoStabile(useStockFundamentals(ticker));
  const { refresh, isRefreshing, refreshError } = useCardRefresh({
    queryKey: ["stocks", ticker, "fundamentals"],
    mutationFn: () => stocks.fundamentals(ticker, { force: true }),
  });
  // Default tab is now "quarterly" — the user reads quarterly results more
  // frequently than annual (earnings season cadence is the dominant info
  // flow), and the upcoming-earnings forecast row only renders here.
  const [tab, setTab] = useState<TabKey>("quarterly");
  // La data di oggi decide quali trimestrali sono PASSATE per la confidenza;
  // un'ora di passo basta, e tiene fuori dal render la lettura dell'orologio.
  const oggi = new Date(useNowTick(3_600_000)).toISOString().slice(0, 10);

  if (q.isLoading) {
    return (
      <Card className="h-full overflow-hidden">
        <CardContent className="p-4 h-full flex flex-col">
          <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-2">
            Fundamentals
          </div>
          {/* Reserve enough height (chart 200 + table ~250) so the layout
              doesn't jump when data lands. */}
          <div className="h-[450px] animate-pulse bg-muted/40 rounded" />
        </CardContent>
      </Card>
    );
  }

  if (q.isError) {
    return (
      <Card className="h-full overflow-hidden">
        <CardContent className="p-4 h-full flex flex-col">
          <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-2">
            Fundamentals
          </div>
          <SourceDegradedNote op="fundamentals" className="mb-2 shrink-0" />
          <SourceDegradedNote op="income_stmt" className="mb-2 shrink-0" />
          <QueryError className="py-6 text-center" message="dei fondamentali" errore={q.error} onRetry={q.refetch} isRetrying={q.isFetching} />
        </CardContent>
      </Card>
    );
  }

  const f = q.data;
  if (!f || f.error || (f.annual.length === 0 && f.earnings.length === 0 && f.quarterly.length === 0)) {
    return (
      <Card className="h-full overflow-hidden">
        <CardContent className="p-4 h-full flex flex-col">
          <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-2">
            Fundamentals
          </div>
          {/* ⚠️ QUI la nota conta piu' che altrove: questo ramo dice «dati non
              disponibili» e basta, cioe' un'assenza INSPIEGATA. Se yfinance —
              unica fonte dei fondamentali, senza ripiego — e' degradata, la
              differenza fra «questo titolo non li ha» e «la fonte e' giu
              adesso» e tutta la risposta. */}
          <SourceDegradedNote op="fundamentals" className="mb-2 shrink-0" />
          <SourceDegradedNote op="income_stmt" className="mb-2 shrink-0" />
          <div className="py-12 flex items-center justify-center text-sm text-muted-foreground text-center px-3">
            {f?.error ? `Errore: ${f.error}` : "Dati non disponibili per questo ticker."}
          </div>
        </CardContent>
      </Card>
    );
  }

  // Confidenza: quanta parte del bilancio mostrato esiste davvero. Come nelle
  // schede Stock Score e Tecnica e' un AVVERTIMENTO e si mostra solo sotto la
  // soglia (qui il 90%, scelta dell'utente: vedi `lib/confidenza`).
  const completezza = completezzaFondamentali(f, oggi);
  const confidenzaBassa =
    completezza != null && completezza.valore < CONFIDENZA_BASSA_FONDAMENTALI ? completezza : null;

  const valute: Valute = {
    conti: f.statement_currency ?? null,
    ricaviPubblicati: f.financial_currency ?? null,
    stimeRicavi: f.revenue_estimate_currency ?? null,
    eps: f.eps_currency ?? null,
  };
  const hasAnnual = f.annual.length > 0;
  const hasQuarterly = f.quarterly.length > 0 || f.earnings.length > 0;
  // Effective tab — fall back if user-selected tab has no data
  const effective: TabKey =
    tab === "annual" && !hasAnnual ? "quarterly" :
    tab === "quarterly" && !hasQuarterly ? "annual" :
    tab;

  /*
   * Layout chain — designed to make overflow IMPOSSIBLE:
   *
   *   Card (h-full + overflow-hidden)        ← clips anything outside 400px
   *     CardContent (h-full flex flex-col)
   *       Header (shrink-0)                  ← natural height, won't grow
   *       Tab strip (shrink-0)               ← natural height
   *       Body container (flex-1 min-h-0)    ← takes the rest, can shrink
   *         Chart (style.height = 150px)     ← explicit pixel height
   *         Table div (flex-1 min-h-0 overflow-y-auto)  ← scrolls
   *
   * Key wins vs the previous attempt:
   *   1. `overflow-hidden` on Card — no escape regardless of inner bugs.
   *   2. Native useState instead of Radix Tabs — no display:none / data-state
   *      games that conflict with our flex chain.
   *   3. Chart uses inline `style={{ height: 150 }}` — Recharts always sees
   *      a concrete pixel value, no flex-track height calculation needed.
   *   4. `flex-1 min-h-0 overflow-y-auto` on the table div is the ONE place
   *      overflow can happen — and it's contained.
   */

  // h-full so the card fills the grid row (height set by `items-stretch` to
  // match the tallest sibling). Chart is a fixed 200px and the data table
  // renders ALL rows inline — per user constraint, Fundamentals never scrolls
  // its tables. That makes Fundamentals the *natural floor* for the row
  // height: News + Valuation cards scroll internally if they have more
  // content than this floor allows.
  // `overflow-hidden` stays as a safety net so any rogue extra-wide row
  // clips at the card edge instead of overflowing into siblings.
  return (
    <Card className="h-full overflow-hidden">
      <CardContent className="p-3 h-full flex flex-col">
        {/* ⚠️ Anche col dato presente: yfinance e' l'UNICA fonte dei
            fondamentali, quindi un suo degrado non produce una tabella vuota
            ma una tabella VECCHIA — servita dalla cache L2 — che non si
            distingue da una fresca. La nota e' l'unica cosa che le separa. */}
        <SourceDegradedNote op="fundamentals" className="mb-2 shrink-0" />
        <SourceDegradedNote op="income_stmt" className="mb-2 shrink-0" />
        {/* Header */}
        <SectionTitle
          icon={BarChart3}
          label="Fundamentals"
          className="mb-2 shrink-0"
          right={
            <div className="flex items-center gap-2">
              {confidenzaBassa && (
                <span
                  className="text-[0.6765rem] tabular-nums text-muted-foreground"
                  title={`Il bilancio mostrato è completo al ${confidenzaBassa.valore}%: ${confidenzaBassa.presenti} valori su ${confidenzaBassa.attesi} attesi (quattro anni di ricavi, utile netto e utile per azione; trimestrali e risultati solo dove la società li pubblica). Più basso = numeri da leggere con cautela.`}
                >
                  Confidenza {confidenzaBassa.valore}%
                </span>
              )}
              {f.next_earnings_date ? (
                <span
                  className="inline-flex items-center gap-1 text-sm px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-900/40 text-blue-700 dark:text-blue-300"
                  title={`Prossima earnings — EPS atteso: ${formatMoney(f.next_eps_estimate, valute.eps, EPS)}`}
                >
                  <CalendarClock className="h-3 w-3" />
                  {shortDate(f.next_earnings_date)}
                  {/* ⚠️ Era `est ${...}` in JSX, cioe' un DOLLARO letterale
                      davanti alla cifra: un titolo in euro leggeva «est $1.23».
                      Il simbolo viene da `formatMoney`, mai scritto a mano. */}
                  {f.next_eps_estimate != null && <> · est {formatMoney(f.next_eps_estimate, valute.eps, EPS)}</>}
                </span>
              ) : null}
              <CardUpdatedAt updatedAt={q.data?.fetched_at} />
              <CardRefreshButton
                onClick={refresh}
                busy={isRefreshing}
                title="Aggiorna fundamentals"
              />
            </div>
          }
        />

        {refreshError ? (
          <CardErrorOverlay
            error={refreshError}
            onRetry={refresh}
            retrying={isRefreshing}
          />
        ) : (
          <>
            {/* Tab strip — plain buttons, no Radix */}
            <div className="inline-flex items-center gap-1 mb-2 shrink-0 self-start rounded-md bg-muted/50 p-0.5">
              {([
                { key: "annual" as const, label: "Annuale", enabled: hasAnnual },
                { key: "quarterly" as const, label: "Trimestrale", enabled: hasQuarterly },
              ]).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  disabled={!t.enabled}
                  onClick={() => setTab(t.key)}
                  className={cn(
                    "h-6 px-3 text-sm rounded font-medium transition-colors",
                    effective === t.key
                      ? "bg-background shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                    !t.enabled && "opacity-40 cursor-not-allowed",
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Body — chart (fixed 200px shrink-0) + table fills remaining row
                space and scrolls internally. Required because the parent grid
                now caps the row at `lg:h-[640px]` (StockDetailPage); without
                this chain the table would overflow the card's bottom edge. */}
            <div className="flex-1 min-h-0 flex flex-col">
              {effective === "annual" && hasAnnual && (
                <AnnualTabBody
                  valute={valute}
                  annual={f.annual}
                  earnings={f.earnings}
                  currFyEpsEstimate={f.curr_fy_eps_estimate ?? null}
                  currFyRevenueEstimate={f.curr_fy_revenue_estimate ?? null}
                />
              )}
              {effective === "quarterly" && hasQuarterly && (
                <QuarterlyTabBody
                  valute={valute}
                  quarterly={f.quarterly}
                  earnings={f.earnings}
                  nextEarningsDate={f.next_earnings_date}
                  nextEarningsWhen={f.next_earnings_when ?? null}
                  nextEpsEstimate={f.next_eps_estimate}
                  nextRevenueEstimate={f.next_revenue_estimate}
                />
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
