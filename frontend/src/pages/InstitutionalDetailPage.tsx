import { ArrowLeft, Building2, ExternalLink } from "lucide-react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import type { HoldingDetail } from "@/api/types";
import { StockLogo } from "@/components/dashboard/StockLogo";
import { Card, CardContent } from "@/components/ui/card";
import { CardSkeleton } from "@/components/ui/card-skeleton";
import { SectionTitle } from "@/components/ui/section-title";
import { AllocationBars } from "@/components/dashboard/AllocationBars";
import { useInstitutionalDetail } from "@/hooks/useInstitutionals";
import { nextOffset, PAGE_SIZE } from "@/hooks/useInstitutionalHoldings";
import { fmtBig } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useTitoloScheda } from "@/hooks/useTitoloScheda";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";
import { CLASSE_H1, CLASSE_ICONA } from "@/components/ui/titolo-pagina";
import { useErrore404 } from "@/hooks/useErrore404";
import { useUltimoBuono } from "@/hooks/useUltimoBuono";
import { DatoFermo } from "@/components/ui/dato-fermo";
import { QueryError } from "@/components/ui/query-error";
import { fallitaSenzaDati } from "@/lib/query-client";

/* InstitutionalDetailPage — single portfolio drilldown.
 *
 * Route: /institutionals/:slug
 * Optional ?period=YYYY-MM-DD lets the user inspect older filings via
 * the period selector at the top of the page.
 *
 * Layout:
 *   1. Back link + portfolio header (manager + AUM + total positions)
 *   2. Period selector (if multiple filings exist)
 *   3. Holdings table sorted by portfolio_pct DESC
 *
 * Holdings table cells:
 *   - Ticker → /stocks/:ticker if catalog hit, else plain text
 *     (Chinese / OTC tickers won't have a catalog entry — render as text)
 *   - Action chip with semantic color (new/add green, reduce/sold_out red)
 *   - Q/Q delta with sign coloring
 */


function fmtPct(v: number | null | undefined, digits = 2): string {
  if (v == null) return "—";
  return `${v.toFixed(digits)}%`;
}

function fmtShortDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const [y, m, d] = s.split("-");
  if (!y || !m || !d) return s;
  return `${d}/${m}/${y}`;
}

/** Azioni che rappresentano una VARIAZIONE del portafoglio rispetto al
 *  trimestre precedente — il filtro "Solo variazioni" mostra solo
 *  queste (hold e action=null/sconosciuta vengono nascoste). */
const CHANGE_ACTIONS = new Set(["new", "add", "reduce", "sold_out"]);

function fmtShares(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
  return v.toLocaleString();
}

function actionMeta(action: string | null): {
  label: string;
  tone: string;
  bg: string;
} {
  switch (action) {
    case "new":
      return {
        label: "Nuovo",
        tone: TESTO_SU,
        bg: "bg-emerald-50 dark:bg-emerald-950/40",
      };
    case "add":
      return {
        label: "Add",
        tone: TESTO_SU,
        bg: "bg-emerald-50 dark:bg-emerald-950/40",
      };
    case "reduce":
      return {
        label: "Reduce",
        tone: "text-amber-700 dark:text-amber-300",
        bg: "bg-amber-50 dark:bg-amber-950/40",
      };
    case "sold_out":
      return {
        label: "Sold out",
        tone: TESTO_GIU,
        bg: "bg-rose-50 dark:bg-rose-950/40",
      };
    case "hold":
      return {
        label: "Hold",
        tone: "text-muted-foreground",
        bg: "bg-muted/40",
      };
    default:
      return { label: action ?? "—", tone: "text-muted-foreground", bg: "bg-muted/40" };
  }
}

function qoqColor(v: number | null | undefined): string {
  if (v == null) return "text-muted-foreground";
  if (v > 0) return TESTO_SU;
  if (v < 0) return TESTO_GIU;
  return "text-muted-foreground";
}

function HoldingRow({ row }: { row: HoldingDetail }) {
  const a = actionMeta(row.action);
  // Logo + (ticker on top, name muted underneath). Replaces the
  // separate "Nome" column — visually matches the dashboard's
  // TopPicksCard / TopMoversCard pattern. The ticker stays at
  // text-sm (the "ticker font" the user asked to keep unchanged
  // when bumping the rest of the page); name is text-[0.7059rem] muted.
  const tickerInner = (
    <span className="inline-flex items-center gap-2 min-w-0">
      <StockLogo ticker={row.ticker} size="xs" />
      <span className="min-w-0">
        <span className="block text-sm font-bold tabular-nums leading-tight">
          {row.ticker}
        </span>
        {row.company_name && (
          <span
            className="block text-[0.7059rem] text-muted-foreground truncate leading-tight max-w-[260px]"
            title={row.company_name}
          >
            {row.company_name}
          </span>
        )}
      </span>
    </span>
  );
  // Click-through rule: every real ticker links to /stocks/:ticker
  // (even off-catalog ones — the StockDetailPage gracefully handles
  // not-found). Only CUSIP:* placeholders stay non-clickable since
  // they don't represent a real ticker symbol.
  const isPlaceholder = row.ticker.startsWith("CUSIP:");
  const tickerCell = isPlaceholder ? (
    <span title="Ticker non risolto (CUSIP da SEC 13F)">{tickerInner}</span>
  ) : (
    <Link
      to={`/stocks/${encodeURIComponent(row.ticker)}`}
      className="hover:underline"
    >
      {tickerInner}
    </Link>
  );

  return (
    <tr className="hover:bg-muted/30 border-t border-border/40">
      <td className="px-2 py-2">{tickerCell}</td>
      <td className="px-2 py-2 text-right tabular-nums font-semibold">
        {fmtPct(row.portfolio_pct)}
      </td>
      <td className="px-2 py-2 text-right tabular-nums">
        {fmtBig(row.value_usd)}
      </td>
      <td className="px-2 py-2 text-right tabular-nums text-sm">
        {fmtShares(row.shares)}
      </td>
      <td className="px-2 py-2">
        <span
          className={cn(
            "inline-block rounded px-2 py-0.5 text-[0.7059rem] font-medium",
            a.tone,
            a.bg,
          )}
        >
          {a.label}
        </span>
      </td>
      <td className={cn("px-2 py-2 text-right tabular-nums text-sm", qoqColor(row.qoq_change_pct))}>
        {row.qoq_change_pct != null
          ? `${row.qoq_change_pct > 0 ? "+" : ""}${row.qoq_change_pct.toFixed(1)}%`
          : "—"}
      </td>
      <td className="px-2 py-2 text-sm text-muted-foreground">
        {row.stock_sector ?? "—"}
      </td>
    </tr>
  );
}

export default function InstitutionalDetailPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  useTitoloScheda(slug ? decodeURIComponent(slug).replace(/-/g, " ") : null);
  const [searchParams, setSearchParams] = useSearchParams();
  const periodParam = searchParams.get("period") ?? undefined;
  // "Solo variazioni": filtra la tabella holdings alle sole righe con
  // azione new/add/reduce/sold_out (le hold e le action sconosciute
  // dei primi filing spariscono). Stato locale, si resetta al cambio
  // pagina — comportamento voluto.
  const [onlyChanges, setOnlyChanges] = useState(false);
  /* Quante pagine EXTRA sono state chieste. ⚠️ Accumula invece di sostituire:
     la pagina calcola aggregati di livello-portafoglio, e una finestra che
     scorre li farebbe leggere su un sottoinsieme diverso a ogni click — numeri
     che cambiano perche hai scorso. Si azzera al cambio di periodo, perche
     quella e un'altra dichiarazione. */
  const [pagineExtra, setPagineExtra] = useState(0);
  /* In render: il conteggio delle pagine extra ENTRA nella chiave della query
   * subito sotto. Da effect si farebbe una richiesta con la paginazione del
   * soggetto precedente prima di correggersi — una chiamata di rete sprecata
   * e, per un istante, aggregati calcolati sul portafoglio sbagliato. */
  const chiaveSoggetto = `${slug}|${periodParam}`;
  const [chiaveSoggettoPrec, setChiaveSoggettoPrec] = useState(chiaveSoggetto);
  if (chiaveSoggetto !== chiaveSoggettoPrec) {
    setChiaveSoggettoPrec(chiaveSoggetto);
    setPagineExtra(0);
  }

  const q = useInstitutionalDetail(
    slug,
    periodParam,
    PAGE_SIZE * (pagineExtra + 1),
  );

  // «Mostra altre» e' un'altra interrogazione: se fallisce, le righe gia' lette
  // restano. Il periodo sta nel soggetto: un altro periodo non si mostra mai.
  const dati = useUltimoBuono(chiaveSoggetto, q.data);
  const nonTrovato = useErrore404(chiaveSoggetto, q.error);

  if (q.isLoading && !dati && !fallitaSenzaDati(q)) {
    // Mirror the loaded layout: header strip + 2-col body (allocation
    // bars + holdings table) so the page doesn't reflow when data
    // arrives. Was bare "Caricamento…" text — replaced for visual
    // continuity with the rest of the app.
    return (
      <div className="space-y-3">
        <CardSkeleton rows={3} className="h-[120px]" />
        <div className="grid lg:grid-cols-[1fr_1fr] gap-3 [&>*]:min-w-0">
          <CardSkeleton label="COMPOSIZIONE PORTAFOGLIO" rows={10} strongHeader className="h-[480px]" />
          <CardSkeleton label="HOLDINGS" rows={10} strongHeader className="h-[480px]" />
        </div>
      </div>
    );
  }
  if (!dati) {
    return (
      <div className="p-4">
        <Link
          to="/institutionals"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Torna alla lista
        </Link>
        <div className="mt-4">
          {nonTrovato ? (
            <div className="text-sm text-destructive">Portfolio non trovato.</div>
          ) : (
            <QueryError message="del portafoglio" errore={q.error} onRetry={() => q.refetch()} isRetrying={q.isFetching} />
          )}
        </div>
      </div>
    );
  }

  const { institutional, holdings, available_periods, filed_date } = dati;
  const totalValue = institutional.total_value_usd ?? 0;
  /* ⚠️ Dalla COMPOSIZIONE, non dalla pagina. Il backend la manda a parte
     proprio perche un aggregato calcolato sul prefisso caricato cambierebbe a
     ogni «mostra altre». Ricade sulla pagina solo se il campo non arriva, per
     una risposta vecchia in cache. */
  const composizione = dati.composition ?? holdings;
  const top10Pct = composizione
    .filter((h) => h.action !== "sold_out")
    .slice(0, 10)
    .reduce((sum, h) => sum + (h.portfolio_pct ?? 0), 0);
  const righeTotali = dati.holdings_total ?? holdings.length;
  const prossimo = nextOffset(dati.holdings_total, holdings.length);
  // Il filtro tocca SOLO la tabella holdings; l'infografica di
  // composizione resta sul portafoglio intero (i pesi hanno senso
  // solo sul totale).
  const visibleHoldings = onlyChanges
    ? holdings.filter((h) => h.action != null && CHANGE_ACTIONS.has(h.action))
    : holdings;
  const filedLabel = fmtShortDate(filed_date);

  return (
    <div className="flex flex-col gap-4">
      <DatoFermo q={q} />
      {fallitaSenzaDati(q) && (
        <QueryError message="delle altre righe" errore={q.error} onRetry={() => q.refetch()} isRetrying={q.isFetching} />
      )}
      <header className="flex items-start justify-between gap-3">
        <div>
          <Link
            to="/institutionals"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Tutti i portafogli
          </Link>
          <div className="mt-2 flex items-center gap-3">
            <Building2 className={CLASSE_ICONA} aria-hidden />
            <div>
              <h1 className={CLASSE_H1}>
                {institutional.name}
              </h1>
              {institutional.manager_name && (
                <p className="text-sm text-muted-foreground">
                  {institutional.manager_name} · {institutional.type} ·{" "}
                  fonte: {institutional.source}
                </p>
              )}
            </div>
          </div>
          {institutional.description && (
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              {institutional.description}
            </p>
          )}
        </div>
        {institutional.source_url && (
          <a
            href={institutional.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
          >
            <ExternalLink className="h-4 w-4" />
            Apri fonte
          </a>
        )}
      </header>

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 [&>*]:min-w-0">
        <Card>
          <CardContent className="p-3">
            <div className="text-[0.7647rem] uppercase tracking-wide text-muted-foreground">
              Posizioni dichiarate
            </div>
            <div className="text-lg font-semibold tabular-nums">
              {institutional.total_positions ?? "—"}
            </div>
            {/* ⚠️ I due numeri contano cose diverse e su 145 dichiarazioni su
                356 differiscono — in ENTRAMBE le direzioni. Sui fondi SEC le
                righe eccedono, perche `compute_qoq_deltas` inserisce righe
                sintetiche per le uscite e non aggiorna `total_positions`; sui
                fondi Dataroma MANCANO, con zero uscite, perche lo scrape ne ha
                prese meno di quante il fondo ne dichiari.
                Percio' la nota dice cosa conta ciascuno e NON spiega la
                differenza: spiegarla con le uscite sarebbe vero in 107 casi su
                145 e falso negli altri 38. Prima non c'era etichetta affatto e
                i due numeri sembravano lo stesso, uno dei due sbagliato. */}
            {institutional.total_positions != null
              && righeTotali !== institutional.total_positions && (
              <div
                className="text-[0.7059rem] text-muted-foreground mt-0.5 leading-snug"
                title="«Dichiarate» viene dalla dichiarazione del fondo; «in tabella» sono le righe che ne abbiamo. Possono differire in entrambi i sensi: le uscite aggiungono righe che il fondo non conta piu, e uno scrape incompleto ne toglie."
              >
                {righeTotali.toLocaleString("it-IT")} in tabella
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[0.7647rem] uppercase tracking-wide text-muted-foreground">
              Valore totale
            </div>
            <div className="text-lg font-semibold tabular-nums">
              {fmtBig(totalValue)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[0.7647rem] uppercase tracking-wide text-muted-foreground">
              Top-10 weight
            </div>
            <div className="text-lg font-semibold tabular-nums">
              {fmtPct(top10Pct, 1)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-[0.7647rem] uppercase tracking-wide text-muted-foreground">
              Periodo (Q-end)
            </div>
            <div className="flex items-center gap-2">
              <select
                className="min-w-0 max-w-full rounded border bg-background px-2 py-1 text-base"
                value={periodParam ?? institutional.latest_period_end ?? ""}
                onChange={(e) => {
                  const v = e.target.value;
                  const next = new URLSearchParams(searchParams);
                  // Latest = no param
                  if (v && v !== institutional.latest_period_end) {
                    next.set("period", v);
                  } else {
                    next.delete("period");
                  }
                  setSearchParams(next);
                }}
              >
                {available_periods.map((p) => (
                  <option key={p} value={p}>
                    {p}
                    {p === institutional.latest_period_end ? " (latest)" : ""}
                  </option>
                ))}
              </select>
            </div>
            {/* Data di deposito effettiva del 13F (può arrivare ~45gg
                dopo il fine trimestre). Campo nullable — i filing
                storici / Dataroma possono non averla: in quel caso
                niente riga, nessun "depositato il null". */}
            {filedLabel && (
              <div className="mt-1 text-xs text-muted-foreground">
                depositato il {filedLabel}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Portfolio-composition infographic: who/what this fund holds
          and in what measure. Bar length = position WEIGHT (% of the
          book), which is the natural way to compare positions within a
          single portfolio. */}
      <Card>
        <CardContent className="p-3">
          <AllocationBars
            title="Composizione portafoglio — top posizioni"
            max={12}
            metric="weight"
            emptyHint="Nessuna posizione tracciata per questo periodo."
            items={composizione.map((h) => ({
              key: h.ticker,
              label: h.company_name || h.ticker,
              href:
                h.stock_id != null && !h.ticker.startsWith("CUSIP:")
                  ? `/stocks/${encodeURIComponent(h.ticker)}`
                  : undefined,
              valueUsd: h.value_usd,
              pct: h.portfolio_pct,
              action: h.action,
            }))}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-3">
          <SectionTitle
            icon={Building2}
            label="Holdings"
            className="mb-2"
            right={
              <span className="flex items-center gap-2">
                {/* Toggle "Solo variazioni": nasconde hold + azioni
                    sconosciute, lasciando solo new/add/reduce/sold_out. */}
                <button
                  type="button"
                  onClick={() => setOnlyChanges((v) => !v)}
                  className={cn(
                    "rounded border px-2 py-0.5 text-xs",
                    onlyChanges
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background hover:bg-muted",
                  )}
                >
                  Solo variazioni
                </button>
                <span
                  className="text-sm text-muted-foreground tabular-nums"
                  title={`${visibleHoldings.length} righe mostrate su ${righeTotali} nella dichiarazione`}
                >
                  {visibleHoldings.length} / {righeTotali}
                </span>
              </span>
            }
          />
          <div className="overflow-x-auto">
            {/* Body bumped from text-sm → text-base; the ticker cell
                explicitly resets to text-sm inside HoldingRow so the
                ticker font keeps its current size. "Nome" header is
                gone — name now lives stacked under the ticker. */}
            <table className="w-full text-sm">
              <thead className="text-[0.7647rem] uppercase tracking-wide text-muted-foreground border-b">
                <tr>
                  <th className="px-2 py-1.5 text-left">Ticker</th>
                  <th className="px-2 py-1.5 text-right">% port.</th>
                  <th className="px-2 py-1.5 text-right">Valore</th>
                  <th className="px-2 py-1.5 text-right">Shares</th>
                  <th className="px-2 py-1.5 text-left">Azione</th>
                  <th className="px-2 py-1.5 text-right">Q/Q</th>
                  <th className="px-2 py-1.5 text-left">Settore</th>
                </tr>
              </thead>
              <tbody>
                {visibleHoldings.map((row) => (
                  <HoldingRow key={`${row.ticker}-${row.shares}`} row={row} />
                ))}
                {visibleHoldings.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-2 py-4 text-center text-muted-foreground text-sm"
                    >
                      {onlyChanges && holdings.length > 0
                        ? "Nessuna variazione registrata per questo periodo."
                        : "Nessuna posizione registrata per questo periodo."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {/* ⚠️ «Mostra altre» invece di una paginazione che sostituisce.
                Sostituire farebbe leggere gli aggregati su una finestra
                scorrevole; accumulando, il prefisso caricato parte sempre
                dalla posizione piu pesante. Il pulsante sparisce quando non
                c'e piu niente da chiedere — e sparisce anche quando il totale
                non e noto, perche un pulsante che chiede una pagina forse
                inesistente e peggio della sua assenza. */}
            {prossimo != null && (
              <div className="flex justify-center py-2">
                <button
                  type="button"
                  onClick={() => setPagineExtra((n) => n + 1)}
                  disabled={q.isFetching}
                  className="rounded border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-60"
                >
                  {q.isFetching
                    ? "Caricamento…"
                    : `Mostra altre ${Math.min(PAGE_SIZE, righeTotali - holdings.length)} righe`}
                </button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
