import { Coins, Info } from "lucide-react";

import type { MicroData, Stock, StockKpis } from "@/api/types";
import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/components/ui/section-title";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useStockFundamentals } from "@/hooks/useStockFundamentals";
import { formatCompactMoney, formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";
import { FondamentaliNonCaricati } from "@/components/stock/FondamentaliNonCaricati";
import { statoStabile } from "@/lib/query-client";

interface Props {
  ticker: string;
  /** Anagrafica + market_cap. Optional for backward-compat with callers that
   *  don't want the trading-snapshot KPIs (52w / mkt cap / volume / vol×avg20)
   *  prepended to the valuation list. When provided alongside `kpis` these
   *  4 metrics render as the first 4 rows of the left column. */
  stock?: Stock;
  /** Daily-scan KPIs. See `stock` above. */
  kpis?: StockKpis;
  /** La data (AAAA-MM-GG) dell'ultima barra GIORNALIERA, se la si conosce. */
  seduta?: string | null;
}

/** When a numeric value crosses a benchmark threshold the row colors itself.
 *  `cls` is the Tailwind class to apply to the value cell; `reason` is a
 *  one-line explanation of WHY (the threshold and what it means in context).
 *  Both are surfaced together in the row's tooltip so the user understands
 *  the convention without having to memorize it. */
interface ToneSignal {
  cls: string;
  reason: string;
}

interface Row {
  label: string;
  /** Pre-formatted display value. Bypasses the numeric raw → format pipeline
   *  used by valuation rows so we can show e.g. "$2.41T" or "$155 – $237"
   *  without inventing a "string raw" type. When set, `raw`/`format` are
   *  ignored. */
  preformatted?: string;
  raw?: number | null;
  format?: (v: number) => string;
  /** Tooltip on hover — the metric DEFINITION. The tooltip also gets the
   *  threshold REASON appended when toneFor matches. */
  tip: string;
  /** Optional benchmark rule: takes the raw value, returns either a tone
   *  signal (cls + reason) when a threshold matches, or null when the value
   *  is in the "neutral" range. */
  toneFor?: (v: number) => ToneSignal | null;
  /** Static tone class for preformatted rows (where the rule operates on the
   *  pre-format value, like vol_ratio). No reason — used only by snapshot
   *  rows where the tip already explains the threshold. */
  toneClass?: string;
  /** Visual emphasis: snapshot rows render with a subtle bg + bold value
   *  to set them apart from the valuation rows below. */
  emphasis?: boolean;
}

/* ─── Tone helpers ──────────────────────────────────────────────────────── */
/* Static tones with embedded reasons. Defined once so the row definitions
 * stay readable — `t.green20Plus("ROE")` instead of inlining 3 lines per row.
 * Italian phrasing matches the rest of the UI. */

/* I tre toni della card, misurati contro entrambi gli sfondi (--card e' bianco
 * al chiaro, hsl(0 0% 10%) al buio). Soglia WCAG AA per il testo normale: 4.5.
 *
 *                      card chiara   card scura
 *   text-emerald-800       7.68        2.27
 *   text-rose-600          4.70        3.71
 *   text-amber-700         5.02        6.24
 *   ...-400 al buio        9.05 / 6.47 / 10.43
 *
 * Mancavano le varianti dark del tutto: due toni su tre erano illeggibili al
 * buio su 27 punti d'uso (green-800 a 2.44, red-600 a 3.60), e l'ambra cadeva
 * invece alla LUCE (amber-600 a 3.19). Le tinte sono poi passate a
 * emerald/rose con l'unificazione della tavolozza direzionale, che conserva
 * AA su entrambi i fondi — il margine piu' stretto e' rose-600 alla luce,
 * 4.70 contro il 4.83 di red-600.
 *
 * I nomi dicono BUONO/CATTIVO, non un colore: si chiamavano GOOD/BAD e
 * contenevano emerald/rose, cioe' l'esatto tipo di piccola bugia che poi
 * corrobora un commento sbagliato.
 *
 * Restano stringhe letterali: il purger di Tailwind vede solo quelle, e una
 * classe composta sparirebbe in silenzio dal build di produzione. */
const GOOD = TESTO_SU;
const BAD = TESTO_GIU;
const WARN = "text-amber-700 dark:text-amber-400";

function pctTone(opts: {
  /** Threshold for the green branch (fraction, e.g. 0.20 = 20%). */
  greenAbove: number;
  /** Threshold for the red branch (default 0 — negative is bad). */
  redBelow?: number;
  /** Optional amber branch for "below this is concerning" (e.g. gross margin <10%). */
  amberBelow?: number;
  /** Human label for the metric used in the reason text. */
  label: string;
  /** Optional benchmark blurb appended to the green branch (e.g. "media mercato 12-15%"). */
  greenContext?: string;
}): (v: number) => ToneSignal | null {
  const redBelow = opts.redBelow ?? 0;
  return (v) => {
    if (v < redBelow) {
      return {
        cls: BAD,
        reason: `${opts.label} ${(v * 100).toFixed(1)}% — sotto ${(redBelow * 100).toFixed(0)}%: valore negativo, segnala perdita o distruzione di valore.`,
      };
    }
    if (opts.amberBelow != null && v < opts.amberBelow && v >= redBelow) {
      return {
        cls: WARN,
        reason: `${opts.label} ${(v * 100).toFixed(1)}% — sotto ${(opts.amberBelow * 100).toFixed(0)}%: valore basso rispetto alla soglia sana di riferimento.`,
      };
    }
    if (v > opts.greenAbove) {
      const ctx = opts.greenContext ? ` (${opts.greenContext})` : "";
      return {
        cls: GOOD,
        reason: `${opts.label} ${(v * 100).toFixed(1)}% — sopra ${(opts.greenAbove * 100).toFixed(0)}%: valore eccellente${ctx}.`,
      };
    }
    return null;
  };
}

/** Tone that's purely sign-based (positive=green, negative=red). Used for
 *  growth/change metrics where there's no "good number" — only direction. */
function signTone(label: string, fmt: (v: number) => string): (v: number) => ToneSignal | null {
  return (v) => {
    if (v > 0) {
      return {
        cls: GOOD,
        reason: `${label} ${fmt(v)} positivo: andamento favorevole.`,
      };
    }
    if (v < 0) {
      return {
        cls: BAD,
        reason: `${label} ${fmt(v)} negativo: andamento sfavorevole.`,
      };
    }
    return null;
  };
}

/* ─── Formatters ────────────────────────────────────────────────────────── */

function pct(v: number): string {
  // yfinance returns most "*Margins"/"*Growth"/"return*" as fractions (0.27 = 27%)
  return `${(v * 100).toFixed(1)}%`;
}
function pctRaw(v: number): string {
  // dividendYield comes back as already-percent (0.39 means 0.39%)
  return `${v.toFixed(2)}%`;
}
function num(v: number, digits = 2): string {
  return v.toFixed(digits);
}


/* ─── Snapshot row formatters (52w / mkt cap / volume / vol×avg20) ──────── */

function fmtCompactNum(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return v.toLocaleString();
}

function fmtPrice(v: number | null | undefined, currency: string | null): string {
  return formatMoney(v, currency);
}

/** Build the 4 trading-snapshot rows that get prepended to the valuation list.
 *  Order is intentional: market cap first (most-asked-for at-a-glance metric),
 *  then 52w range, then today's volume + ratio. Nothing is computed lazily here
 *  — these are pure formatting calls so the row can be cheaply re-derived
 *  on every render. */
function buildSnapshotRows(stock: Stock, kpis: StockKpis, valuta: string | null, seduta: string | null): Row[] {
  // Di quale seduta e' il volume (FA-225): a mercato aperto quello scritto come
  // «oggi» era di ieri. Senza una data giornaliera non se ne afferma nessuna.
  const oggi = new Date().toLocaleDateString("sv-SE");
  const quando = seduta === null ? "ultima seduta"
    : seduta === oggi ? "oggi" : `${seduta.slice(8, 10)}/${seduta.slice(5, 7)}`;
  const range52 =
    kpis.low_52w != null && kpis.high_52w != null
      ? `${fmtPrice(kpis.low_52w, valuta)} – ${fmtPrice(kpis.high_52w, valuta)}`
      : "—";

  // Volume ratio coloring: green if >1.5× (unusual buying/selling activity),
  // red if <0.5× (very thin session). Kept here as a static class rather than
  // toneFor() because we're already pre-formatting the value as "1.23×".
  //
  // It said green/red and wrote emerald/rose — the card's other 27 tones use
  // GOOD/BAD, so one row of the same table was drawn from a different
  // palette. Now it uses the constants the comment already named.
  let volRatioClass = "";
  const vr = kpis.vol_ratio;
  if (vr != null && Number.isFinite(vr)) {
    if (vr >= 1.5) volRatioClass = GOOD;
    else if (vr < 0.5) volRatioClass = BAD;
  }

  return [
    {
      label: "Market cap",
      // La capitalizzazione qui portava `$` cablato come nello screener: e la
      // stessa cifra e lo stesso difetto, e per 312 titoli su 1010 non e in
      // dollari. Un proprietario solo, `lib/money.ts`.
      preformatted: formatCompactMoney(stock.market_cap, valuta),
      tip: "Capitalizzazione di mercato (prezzo × azioni in circolazione). T=trillion, B=billion, M=million.",
      emphasis: true,
    },
    {
      label: "52w range",
      preformatted: range52,
      tip: "Prezzo minimo e massimo nelle ultime 52 settimane (basato sulle chiusure giornaliere).",
      emphasis: true,
    },
    {
      label: `Volume ${quando}`,
      preformatted: fmtCompactNum(kpis.vol_today),
      tip: "Volume dell'ultima seduta completa (n. azioni).",
      emphasis: true,
    },
    {
      label: "Vol × avg20",
      preformatted:
        vr != null && Number.isFinite(vr) ? `${vr.toFixed(2)}×` : "—",
      tip: "Volume dell'ultima seduta completa diviso per la media dei 20 giorni precedenti. >1.5× = volume anomalo, <0.5× = sessione molto sottile.",
      toneClass: volRatioClass,
      emphasis: true,
    },
  ];
}

/* ─── Valuation rows (yfinance fundamentals → display) ──────────────────── */

/** Compact-magnitude formatter for share counts, EBITDA, total cash/debt
 *  — same brackets as `formatCompactMoney`, with no currency (shares aren't money). */
function bigCount(v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(0)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(0)}k`;
  return `${sign}${abs.toLocaleString()}`;
}

/** Decimal count (e.g. analyst opinions). */
function intCount(v: number): string {
  return Math.round(v).toString();
}

/** Recommendation-mean tone: 1.0 strong-buy → 5.0 sell. */
function recommendationTone(v: number): ToneSignal | null {
  if (v <= 2.0) {
    return { cls: GOOD, reason: `Recommendation mean ${v.toFixed(2)} ≤ 2: consenso analisti orientato a Buy / Strong Buy.` };
  }
  if (v >= 3.5) {
    return { cls: BAD, reason: `Recommendation mean ${v.toFixed(2)} ≥ 3.5: consenso analisti orientato a Sell / Underperform.` };
  }
  return null;
}

/** Yahoo's risk scores are 1 (low) to 10 (high). 1-3 green, 7-10 red. */
function riskScoreTone(label: string): (v: number) => ToneSignal | null {
  return (v) => {
    if (v <= 3) {
      return { cls: GOOD, reason: `${label} ${v.toFixed(0)} (scala 1-10, basso = buono).` };
    }
    if (v >= 7) {
      return { cls: BAD, reason: `${label} ${v.toFixed(0)} (scala 1-10, alto = preoccupante).` };
    }
    return null;
  };
}

/** La valuta di ogni famiglia di cifre, misurata su 111 titoli che ne hanno due
 *  (FA-218). Non si indovina dal nome: «EPS (TTM)» e' nella valuta di quotazione,
 *  «EPS (curr. yr)» in quella delle stime, «Revenue/share» in quella dei conti.
 *  Null = ignota, e la cifra si scrive nuda. */
interface Valute {
  /** EV, valore contabile, dividendo, EPS TTM e atteso. */
  quotazione: string | null;
  /** I totali a dodici mesi e le loro divisioni per azione. */
  conti: string | null;
  /** La stima EPS dell'anno in corso. */
  eps: string | null;
}

function buildColumns(m: MicroData, valute: Valute): { left: Row[]; right: Row[] } {
  const quotazione = (v: number) => formatMoney(v, valute.quotazione);
  const conti = (v: number) => formatCompactMoney(v, valute.conti);
  const contiPerAzione = (v: number) => formatMoney(v, valute.conti);
  // Two-column layout. The card scrolls internally, so column lengths
  // can differ — picking a clean grouping wins over strict row parity.
  //
  //   LEFT  : valuation multiples + magnitudes (revenue, EBITDA, cash,
  //           debt, FCF) + Beta — "what's the price level + scale"
  //   RIGHT : quality (margins, ROE/A) + growth + dividend + shares /
  //           short interest + analyst aggregate + risk scores —
  //           "is the business healthy, who follows it, what's the risk"
  //
  // The 4 trading-snapshot rows (cap / 52w / vol / vol×) prepend to LEFT
  // in the parent caller so the user sees market-state-first.
  const left: Row[] = [
    // ── Valuation multiples ────────────────────────────────────────
    {
      label: "P/E (TTM)",
      raw: m.trailing_pe,
      format: num,
      tip: "Price/Earnings (trailing 12 mesi). Quanto stai pagando per ogni dollaro di utile dell'ultimo anno. Mediana storica del mercato US: 15-20.",
      toneFor: (v) =>
        v < 0
          ? { cls: BAD, reason: `P/E ${v.toFixed(1)} negativo: utili negativi (azienda in perdita TTM).` }
          : v > 40
            ? { cls: WARN, reason: `P/E ${v.toFixed(1)} sopra 40: valutazione molto alta vs media storica del mercato (~15-20). Implica grosse aspettative di crescita o sopravvalutazione.` }
            : null,
    },
    {
      label: "Forward P/E",
      raw: m.forward_pe,
      format: num,
      tip: "P/E basato sull'EPS atteso nei prossimi 12 mesi.",
    },
    {
      label: "P/EPS curr. yr",
      raw: m.price_eps_current_year ?? null,
      format: num,
      tip: "Prezzo / EPS atteso per l'anno fiscale corrente. Variante del Forward P/E che usa l'EPS dell'anno in corso invece dei prossimi 12 mesi.",
    },
    {
      label: "PEG",
      raw: m.peg_ratio,
      format: num,
      tip: "P/E ÷ tasso di crescita atteso. Convenzione: <1 = sottovalutato rispetto alla crescita, >2 = caro vs crescita.",
      toneFor: (v) =>
        v < 1 && v > 0
          ? { cls: GOOD, reason: `PEG ${v.toFixed(2)} sotto 1: P/E inferiore al tasso di crescita atteso → potenzialmente sottovalutato.` }
          : v > 2
            ? { cls: WARN, reason: `PEG ${v.toFixed(2)} sopra 2: prezzo elevato rispetto alla crescita prevista.` }
            : null,
    },
    {
      label: "PEG (trailing)",
      raw: m.trailing_peg_ratio ?? null,
      format: num,
      tip: "PEG ratio basato sulla crescita TTM (più stabile vs il PEG forward, che dipende dalle stime analisti).",
    },
    {
      label: "P/B",
      raw: m.price_to_book,
      format: num,
      tip: "Price/Book — quanto vale l'equity sul mercato vs book value.",
    },
    {
      label: "P/S",
      raw: m.price_to_sales,
      format: num,
      tip: "Price/Sales (TTM).",
    },
    {
      label: "EV/EBITDA",
      raw: m.enterprise_to_ebitda,
      format: num,
      tip: "Enterprise Value / EBITDA. Multiplo holistic che ignora la struttura del capitale.",
    },
    {
      label: "EV/Revenue",
      raw: m.enterprise_to_revenue ?? null,
      format: num,
      tip: "Enterprise Value / Revenue. Variante capital-structure-agnostic del P/S — utile per aziende con leva finanziaria significativa.",
    },
    {
      label: "Enterprise Value",
      raw: m.enterprise_value,
      // Senza la valuta dei conti non si sa se Yahoo ne ha mescolate due.
      format: (v) => formatCompactMoney(v, valute.conti ? valute.quotazione : null),
      tip: "Market cap + debiti − cassa. Il prezzo per acquisire l'intera azienda.",
    },
    {
      label: "Book Value/share",
      raw: m.book_value,
      format: quotazione,
      tip: "Book value per azione (equity netto / azioni in circolazione).",
    },
    // ── EPS magnitudes (separate from growth which sits in RIGHT) ──
    {
      label: "EPS (TTM)",
      raw: m.eps_trailing ?? null,
      format: quotazione,
      tip: "EPS trailing 12 mesi: utile per azione realizzato negli ultimi 4 trimestri.",
    },
    {
      label: "EPS (Forward)",
      raw: m.eps_forward ?? null,
      format: quotazione,
      tip: "EPS atteso nei prossimi 12 mesi (consenso analisti).",
    },
    {
      label: "EPS (curr. yr)",
      raw: m.eps_current_year ?? null,
      format: (v) => formatMoney(v, valute.eps),
      tip: "EPS atteso per l'anno fiscale corrente.",
    },
    // ── Income / revenue magnitudes ─────────────────────────────────
    {
      label: "Total Revenue",
      raw: m.total_revenue ?? null,
      format: conti,
      tip: "Ricavi TTM (trailing 12 mesi).",
    },
    {
      label: "Revenue/share",
      raw: m.revenue_per_share ?? null,
      format: contiPerAzione,
      tip: "Total revenue / azioni in circolazione. Utile per confrontare aziende con buyback aggressivi vs no.",
    },
    {
      label: "Gross profits",
      raw: m.gross_profits ?? null,
      format: conti,
      tip: "Profitti lordi TTM (Revenue − COGS).",
    },
    {
      label: "Net income",
      raw: m.net_income_to_common ?? null,
      format: conti,
      tip: "Utile netto attribuibile agli azionisti comuni (TTM).",
    },
    {
      label: "EBITDA",
      raw: m.ebitda ?? null,
      format: conti,
      tip: "Earnings Before Interest, Taxes, Depreciation, Amortization (TTM). Misura di profittabilità operativa pre-spese non-cash.",
    },
    // ── Cash & debt magnitudes ─────────────────────────────────────
    {
      label: "Total cash",
      raw: m.total_cash ?? null,
      format: conti,
      tip: "Cassa + equivalenti (ultimo bilancio).",
    },
    {
      label: "Cash/share",
      raw: m.total_cash_per_share ?? null,
      format: contiPerAzione,
      tip: "Cassa per azione. Spesso usato come confronto col prezzo (azioni a sconto vs cash).",
    },
    {
      label: "Total debt",
      raw: m.total_debt ?? null,
      format: conti,
      tip: "Debito totale (short-term + long-term, ultimo bilancio).",
    },
    {
      label: "Free Cash Flow",
      raw: m.free_cashflow,
      format: conti,
      tip: "Flusso di cassa libero (TTM): cassa generata dopo capex. Positivo = l'azienda genera cassa autonomamente; negativo = brucia cassa, dipende da finanziamenti.",
      toneFor: (v) =>
        v > 0
          ? { cls: GOOD, reason: `FCF positivo (${conti(v)}): l'azienda genera cassa libera, può rimborsare debito o tornare valore agli azionisti.` }
          : { cls: BAD, reason: `FCF negativo (${conti(v)}): l'azienda brucia cassa, dipende da debito/equity per finanziarsi.` },
    },
    {
      label: "Operating CF",
      raw: m.operating_cashflow ?? null,
      format: conti,
      tip: "Cassa generata dalle attività operative (TTM). Free Cash Flow = Operating CF − Capex.",
      toneFor: signTone("Operating CF", conti),
    },
    {
      label: "Beta (5y)",
      raw: m.beta,
      format: num,
      tip: "Sensibilità del prezzo al mercato. >1 = più volatile del mercato, <1 = meno.",
    },
  ];

  const right: Row[] = [
    // ── Profitability / margins ─────────────────────────────────────
    {
      label: "ROE",
      raw: m.return_on_equity,
      format: pct,
      tip: "Return on Equity = Net Income / Equity. Misura quanto rende il capitale degli azionisti. Convenzione: >20% = eccellente; media mercato S&P500 ≈ 12-15%.",
      toneFor: pctTone({
        greenAbove: 0.20,
        label: "ROE",
        greenContext: "media S&P500 ~12-15%",
      }),
    },
    {
      label: "ROA",
      raw: m.return_on_assets,
      format: pct,
      tip: "Return on Assets = Net Income / Total Assets. Quanto è efficiente l'azienda nell'usare gli asset per generare utili. Convenzione: >10% = eccellente.",
      toneFor: pctTone({ greenAbove: 0.10, label: "ROA" }),
    },
    {
      label: "Profit margin",
      raw: m.profit_margins,
      format: pct,
      tip: "Net Income / Revenue. Margine netto: % di ogni $ di ricavi che resta come utile. Convenzione: >20% = molto profittevole; <0 = perdita.",
      toneFor: pctTone({ greenAbove: 0.20, label: "Profit margin" }),
    },
    {
      label: "Operating margin",
      raw: m.operating_margins,
      format: pct,
      tip: "Operating Income / Revenue. Margine operativo (escluso finanziario/tasse). >20% = ottima efficienza operativa.",
      toneFor: pctTone({ greenAbove: 0.20, label: "Operating margin" }),
    },
    {
      label: "Gross margin",
      raw: m.gross_margins,
      format: pct,
      tip: "Gross Profit / Revenue. Margine lordo: indica il pricing power vs i costi diretti. >40% = forte; <10% = business commodity-like.",
      toneFor: (v) => {
        if (v < 0) {
          return { cls: BAD, reason: `Gross margin ${(v * 100).toFixed(1)}% negativo: i costi diretti superano i ricavi.` };
        }
        if (v < 0.10) {
          return { cls: WARN, reason: `Gross margin ${(v * 100).toFixed(1)}% sotto 10%: pricing power debole o costi diretti alti — tipico di business commodity.` };
        }
        if (v > 0.40) {
          return { cls: GOOD, reason: `Gross margin ${(v * 100).toFixed(1)}% sopra 40%: pricing power forte / costi diretti contenuti.` };
        }
        return null;
      },
    },
    {
      label: "EBITDA margin",
      raw: m.ebitda_margins ?? null,
      format: pct,
      tip: "EBITDA / Revenue. Margine pre-D&A e costi finanziari. Confrontabile fra aziende con strutture capital diverse.",
      toneFor: pctTone({ greenAbove: 0.20, label: "EBITDA margin" }),
    },
    // ── Leverage / liquidity ratios ────────────────────────────────
    {
      label: "Debt/Equity",
      raw: m.debt_to_equity,
      format: num,
      tip: "Total Debt / Total Equity. Leva finanziaria: quanto debito ha l'azienda relativamente al capitale proprio. Yahoo lo restituisce come %, quindi >200 = debito > 2× equity. Convenzione: <100 = leva moderata; >200 = leva elevata.",
      toneFor: (v) =>
        v > 200
          ? { cls: WARN, reason: `Debt/Equity ${v.toFixed(0)}% sopra 200%: il debito supera 2× l'equity → rischio finanziario elevato, sensibile a tassi e cicli.` }
          : null,
    },
    {
      label: "Current ratio",
      raw: m.current_ratio,
      format: num,
      tip: "Current Assets / Current Liabilities. Indica se l'azienda può coprire le passività di breve termine. Convenzione: <1 = potenziali problemi di liquidità; >2 = ottima liquidità.",
      toneFor: (v) => {
        if (v < 1) {
          return { cls: WARN, reason: `Current ratio ${v.toFixed(2)} sotto 1: gli asset correnti non coprono completamente le passività di breve.` };
        }
        if (v > 2) {
          return { cls: GOOD, reason: `Current ratio ${v.toFixed(2)} sopra 2: ottima liquidità di breve termine.` };
        }
        return null;
      },
    },
    {
      label: "Quick ratio",
      raw: m.quick_ratio,
      format: num,
      tip: "Liquidità più stringente del current ratio: esclude inventario. (Cash + Receivables) / Current Liabilities.",
      toneFor: (v) =>
        v < 1
          ? { cls: WARN, reason: `Quick ratio ${v.toFixed(2)} sotto 1: liquidità senza inventario insufficiente a coprire passività di breve.` }
          : null,
    },
    // ── Growth ─────────────────────────────────────────────────────
    // Order (user spec): Rev QoQ → Rev YoY → Rev 5Y, then EPS QoQ →
    // EPS YoY → EPS 5Y. Revenue block first, each metric short→long
    // horizon, so the eye reads "top-line momentum, then bottom-line".
    {
      label: "Rev growth (QoQ)",
      raw: m.revenue_quarterly_growth ?? null,
      format: pct,
      tip: "Crescita revenue QoQ (ultimo trimestre vs trimestre immediatamente precedente). Calcolata da noi dalla serie revenue trimestrale.",
      toneFor: signTone("Revenue quarterly growth", pct),
    },
    {
      label: "Rev growth (YoY)",
      raw: m.revenue_growth,
      format: pct,
      tip: "Crescita revenue YoY (ultimo trimestre vs stesso trimestre dell'anno precedente). Positivo = crescita; negativo = contrazione.",
      toneFor: signTone("Revenue growth", pct),
    },
    {
      label: "Rev growth (5Y CAGR)",
      raw: m.revenue_growth_5y ?? null,
      format: pct,
      tip: "Tasso di crescita annualizzato (CAGR) della revenue su ~5 anni, calcolato da noi (preferendo il bilancio annuale, altrimenti la serie trimestrale).",
      toneFor: signTone("Revenue 5Y CAGR", pct),
    },
    {
      label: "EPS growth (QoQ)",
      raw: m.earnings_quarterly_growth ?? null,
      format: pct,
      tip: "Crescita EPS QoQ (ultimo trimestre vs trimestre immediatamente precedente). Più rumoroso del YoY ma cattura cambi di trend più velocemente.",
      toneFor: signTone("EPS quarterly growth", pct),
    },
    {
      label: "EPS growth (YoY)",
      raw: m.earnings_growth,
      format: pct,
      tip: "Crescita EPS YoY (ultimo trimestre vs stesso trimestre anno precedente).",
      toneFor: signTone("EPS growth", pct),
    },
    {
      label: "EPS growth (5Y CAGR)",
      raw: m.earnings_growth_5y ?? null,
      format: pct,
      tip: "Tasso di crescita annualizzato (CAGR) dell'EPS su ~5 anni, calcolato da noi dalla serie EPS reportata. Null se <2.5 anni di storico o EPS non positivo agli estremi (il CAGR non è definito attraverso una perdita).",
      toneFor: signTone("EPS 5Y CAGR", pct),
    },
    // ── Dividend ───────────────────────────────────────────────────
    {
      label: "Dividend rate",
      raw: m.dividend_rate ?? null,
      format: quotazione,
      tip: "Dividendo annuo per azione, nella valuta di quotazione. 0 = l'azienda non distribuisce dividendi.",
    },
    {
      label: "Dividend yield",
      raw: m.dividend_yield,
      format: pctRaw,
      tip: "Dividend yield annualizzato (ultimo dividendo × frequenza ÷ prezzo).",
    },
    {
      label: "5y avg div yield",
      raw: m.five_year_avg_dividend_yield ?? null,
      format: pctRaw,
      tip: "Yield medio dei dividendi negli ultimi 5 anni. Confrontalo con il yield corrente per vedere se il dividendo è anomalo.",
    },
    {
      label: "Payout ratio",
      raw: m.payout_ratio,
      format: pct,
      tip: "% di utili distribuiti come dividendi. >100% = l'azienda paga più di quanto guadagna (insostenibile a lungo).",
    },
    // ── Shares / float / short interest ────────────────────────────
    {
      label: "Shares out.",
      raw: m.shares_outstanding ?? null,
      format: bigCount,
      tip: "Numero totale di azioni in circolazione.",
    },
    {
      label: "Float shares",
      raw: m.float_shares ?? null,
      format: bigCount,
      tip: "Azioni effettivamente liberamente scambiabili (escluse quelle detenute da insider/restricted).",
    },
    {
      label: "Short ratio",
      raw: m.short_ratio ?? null,
      format: num,
      tip: "Days-to-cover: giorni necessari per coprire tutte le posizioni short al volume medio. Alto = pressione short significativa.",
      toneFor: (v) =>
        v >= 5
          ? { cls: WARN, reason: `Short ratio ${v.toFixed(2)}: posizioni short consistenti rispetto al volume medio — possibile sentiment ribassista o squeeze potential.` }
          : null,
    },
    {
      label: "Short % of float",
      raw: m.short_percent_of_float ?? null,
      format: pct,
      tip: "% del float venduto allo scoperto. >10% indica forte interesse short; >20% può preludere a uno short squeeze su catalyst positivi.",
      toneFor: (v) =>
        v >= 0.10
          ? { cls: WARN, reason: `Short ${(v * 100).toFixed(1)}% del float: interesse short significativo, attenzione a movimenti su catalyst.` }
          : null,
    },
    // ── Holdings ───────────────────────────────────────────────────
    {
      label: "% insiders",
      raw: m.held_percent_insiders ?? null,
      format: pct,
      tip: "% di azioni detenute da insider (management, board). Ownership alto = allineamento di incentivi.",
    },
    {
      label: "% institutions",
      raw: m.held_percent_institutions ?? null,
      format: pct,
      tip: "% di azioni detenute da istituzionali (fondi, ETF, ecc.).",
    },
    // ── Analyst aggregate ──────────────────────────────────────────
    {
      label: "Recommendation",
      raw: m.recommendation_mean ?? null,
      format: num,
      tip: "Media delle raccomandazioni analisti su scala 1-5: 1=Strong Buy, 2=Buy, 3=Hold, 4=Underperform, 5=Sell.",
      toneFor: recommendationTone,
    },
    {
      label: "# analisti",
      raw: m.number_of_analyst_opinions ?? null,
      format: intCount,
      tip: "Numero di analisti che coprono il titolo. Più alto = consenso più affidabile.",
    },
    // ── Performance vs market ──────────────────────────────────────
    {
      label: "52w change",
      raw: m.fifty_two_week_change,
      format: pct,
      tip: "Performance prezzo nelle ultime 52 settimane. Verde sopra 0 = il titolo è salito; rosso sotto 0 = sceso.",
      toneFor: signTone("52w change", pct),
    },
    {
      label: "S&P 52w change",
      raw: m.sp500_fifty_two_week_change,
      format: pct,
      tip: "Performance dell'S&P500 nello stesso periodo, per confronto. Battere l'S&P è il benchmark passivo.",
      toneFor: signTone("S&P 52w", pct),
    },
    // ── Governance / risk score (1-10, lower = better per Yahoo) ──
    {
      label: "Risk overall",
      raw: m.overall_risk ?? null,
      format: intCount,
      tip: "Yahoo overall risk score (1-10): aggregato di audit, board, compensation, shareholder rights. Basso = governance solida.",
      toneFor: riskScoreTone("Risk overall"),
    },
  ];
  return { left, right };
}

/* ─── Rich tooltip body ────────────────────────────────────────────────── */
/* Renders the row's label + value + definition + (optional) threshold reason
 * in a typographically-structured layout. The reason lives in a tinted card
 * matching the value's tone class so the user can visually link the colored
 * cell to the colored explanation block. */
function RowTooltipBody({
  row,
  display,
  toneSignal,
}: {
  row: Row;
  display: string;
  toneSignal: ToneSignal | null;
}) {
  // Map tone CSS class → background + border accent for the reason block.
  // Done as a static lookup (not template strings) so Tailwind's purger
  // sees every class — same constraint as the other tone maps in the app.
  let reasonAccent = "";
  if (toneSignal?.cls.includes("green")) {
    reasonAccent =
      "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/50 text-emerald-900 dark:text-emerald-200";
  } else if (toneSignal?.cls.includes("red")) {
    reasonAccent =
      "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/50 text-rose-900 dark:text-rose-200";
  } else if (toneSignal?.cls.includes("amber")) {
    reasonAccent =
      "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/50 text-amber-900 dark:text-amber-200";
  }

  return (
    <div className="space-y-2">
      {/* Header row: metric label + actual value side-by-side */}
      <div className="flex items-baseline justify-between gap-3 pb-1.5 border-b border-border/50">
        <span className="text-xs font-bold uppercase tracking-wider text-foreground/90">
          {row.label}
        </span>
        <span
          className={cn(
            "text-sm font-bold tabular-nums shrink-0",
            toneSignal?.cls,
          )}
        >
          {display}
        </span>
      </div>

      {/* Definition: what does this metric actually measure */}
      <div className="text-xs leading-relaxed text-foreground/85">
        {row.tip}
      </div>

      {/* Threshold reason: only when toneFor matched. Visually tinted to the
          value's color so the eye links cell color → explanation block. */}
      {toneSignal?.reason && (
        <div
          className={cn(
            "text-xs leading-relaxed rounded-md border px-2 py-1.5",
            reasonAccent || "bg-muted/40 border-border/50",
          )}
        >
          <div className="flex items-start gap-1.5">
            <Info className="h-3 w-3 shrink-0 mt-0.5" />
            <span>{toneSignal.reason}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function RowItem({ row }: { row: Row }) {
  // Two render paths: preformatted (snapshot rows — string already shaped)
  // vs numeric (valuation rows — pipe through .format()).
  const isPreformatted = row.preformatted != null;
  const isNum = !isPreformatted && row.raw != null && Number.isFinite(row.raw);
  const display = isPreformatted
    ? (row.preformatted as string)
    : isNum
      ? row.format!(row.raw as number)
      : "—";

  // Tone resolution: toneFor returns a {cls, reason} signal when a threshold
  // matches; null otherwise. Static toneClass (used by snapshot rows) has no
  // reason — its tip already explains the threshold inline.
  const toneSignal: ToneSignal | null =
    isNum && row.toneFor ? row.toneFor(row.raw as number) : null;
  const toneCls = toneSignal?.cls ?? row.toneClass ?? "";

  // Wrap the row in a Radix Tooltip — the rich tooltip body replaces what
  // was previously a `\n\n`-joined native title attribute.
  // - asChild lets the tooltip trigger on the row div directly (no extra DOM).
  // - sideOffset=8 leaves a small gap so the arrow doesn't overlap the cell.
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          className={cn(
            "flex items-center justify-between gap-2 py-1 border-b border-border/40 last:border-b-0",
            // Snapshot rows get a subtle muted background so the eye groups them
            // separately from the valuation rows below — without losing the
            // unified row-list treatment the user asked for.
            row.emphasis && "bg-muted/40 dark:bg-muted/15 px-2 -mx-2 rounded",
            // Cursor-help signals the value is hover-explainable. Applied to
            // ALL rows now (not just toned ones) since every row has a
            // definition tooltip even when no threshold matches.
            "cursor-help",
          )}
        >
          <span
            className={cn(
              "text-sm text-muted-foreground truncate",
              row.emphasis && "font-semibold text-foreground/80",
            )}
          >
            {row.label}
          </span>
          <span
            className={cn(
              "text-sm font-semibold tabular-nums shrink-0",
              row.emphasis && "font-bold",
              toneCls,
            )}
          >
            {display}
          </span>
        </div>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className="w-72 p-3"
      >
        <RowTooltipBody row={row} display={display} toneSignal={toneSignal} />
      </TooltipContent>
    </Tooltip>
  );
}

export function MicroDataCard({ ticker, stock, kpis, seduta = null }: Props) {
  const q = statoStabile(useStockFundamentals(ticker));

  const snapshotRows: Row[] =
    stock && kpis ? buildSnapshotRows(stock, kpis, q.data?.currency ?? stock.currency, seduta) : [];

  if (q.isLoading) {
    return (
      <Card className="h-full overflow-hidden flex flex-col">
        <CardContent className="p-4 h-full flex flex-col min-h-0">
          <SectionTitle
            icon={Coins}
            label="Valuation & Quality"
            className="mb-2"
          />
          {/* Snapshot rows render even during fundamentals loading — their data
              comes from the parent (already resolved via /detail), no fetch
              needed. Gives the user something useful while micro data warms. */}
          {snapshotRows.length > 0 && (
            <div className="flex flex-col">
              {snapshotRows.map((r) => <RowItem key={r.label} row={r} />)}
            </div>
          )}
          <div className="flex-1 mt-2 animate-pulse bg-muted/40 rounded" />
        </CardContent>
      </Card>
    );
  }

  if (q.isError) {
    return (
      <Card className="h-full overflow-hidden flex flex-col">
        <CardContent className="p-4 h-full flex flex-col min-h-0 overflow-y-auto">
          <SectionTitle icon={Coins} label="Valuation & Quality" className="mb-2" />
          {/* Le righe che vengono dal titolo, non dai fondamentali, restano. */}
          {snapshotRows.length > 0 && (
            <div className="flex flex-col">
              {snapshotRows.map((r) => <RowItem key={r.label} row={r} />)}
            </div>
          )}
          <FondamentaliNonCaricati errore={q.error} />
        </CardContent>
      </Card>
    );
  }

  const cols = buildColumns(q.data?.micro ?? ({} as MicroData), {
    quotazione: q.data?.currency ?? null,
    conti: q.data?.financial_currency ?? null,
    eps: q.data?.eps_currency ?? null,
  });
  // Prepend snapshot rows to the LEFT column so "Market cap" is the very first
  // row of the card — the user's stated priority. The right column starts with
  // ROE so the two columns stay roughly the same length.
  const left = [...snapshotRows, ...cols.left];
  const right = cols.right;
  const allRows = [...left, ...right];
  const anyValue = allRows.some(
    (r) => r.preformatted != null || (r.raw != null && Number.isFinite(r.raw)),
  );

  // h-full so the card fills the grid row (height = tallest sibling, set by
  // FundamentalsCard which can't scroll). Internal flex-1 + overflow-y-auto
  // means the row list scrolls if the card ends up taller than its content
  // (rare — usually content fits) or shorter (more common when a sibling
  // pushes the row taller).
  return (
    <Card className="h-full overflow-hidden flex flex-col">
      <CardContent className="p-4 h-full flex flex-col min-h-0">
        <SectionTitle
          icon={Coins}
          label="Valuation & Quality"
          className="mb-2 shrink-0"
          right={
            <span className="text-xs text-muted-foreground" title="Aggiornato ogni 24h">
              cache 24h
            </span>
          }
        />
        <div className="flex-1 min-h-0 overflow-y-auto pr-1 -mr-1">
          {!anyValue ? (
            <div className="text-sm text-muted-foreground">
              Dati non disponibili (Yahoo Finance non li espone per questo ticker o è temporaneamente rate-limited).
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
              {/* L'intervallo a 52 settimane e' lungo il doppio degli altri: su
                  mezza riga passava sopra la colonna accanto (FA-227). */}
              <div className="sm:col-span-2">
                {left.filter((r) => r.label === "52w range").map((r) => <RowItem key={r.label} row={r} />)}
              </div>
              <div className="flex flex-col">
                {left.filter((r) => r.label !== "52w range").map((r) => <RowItem key={r.label} row={r} />)}
              </div>
              <div className="flex flex-col">
                {right.map((r) => <RowItem key={r.label} row={r} />)}
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
