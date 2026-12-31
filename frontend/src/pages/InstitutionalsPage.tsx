import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  Landmark,
  LayoutGrid,
  Star,
  TrendingUp,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import type { InstitutionalSummary, TickerAggregate } from "@/api/types";
import { StockLogo } from "@/components/dashboard/StockLogo";
import { Card, CardContent } from "@/components/ui/card";
import { CardSkeleton } from "@/components/ui/card-skeleton";
import { SectionTitle } from "@/components/ui/section-title";
import { PannelloOperazioniFondi } from "@/components/dashboard/OperazioniFondiCard";
import { SmartMoneyHighlights } from "@/components/institutionals/SmartMoneyHighlights";

/* ─── TickerNameCell — local copy of dashboard's StockIdentity ────────── *
 *
 * "Logo + ticker on top, full company name muted underneath" stack —
 * the same pattern dashboard's TopPicksCard / TopMoversCard / 52w panel
 * use via `StockIdentity`. Inlined here (not imported) because table
 * cells need an `inline-flex` wrapper rather than the bare flex children
 * that StockIdentity emits — `<td>` content has different overflow
 * semantics than the row-level flex layout in dashboard cards.
 *
 * Sizes are explicit and intentional: `text-sm font-bold` on the ticker
 * (the user asked to keep ticker font size unchanged when bumping the
 * rest of the page), `text-[0.7059rem]` on the name (small enough not to
 * compete with the ticker, big enough to read at scan-distance).
 *
 * Wrapped in a Link only when the ticker matches a catalog row
 * (`stockId != null`); off-catalog tickers (CN ADRs, OTC, CUSIP-
 * placeholder rows from SEC 13F) render as plain text.
 */
function TickerNameCell({
  ticker,
  name,
}: {
  ticker: string;
  name: string | null | undefined;
}) {
  // CUSIP placeholders ("CUSIP:78462F103") aren't real tickers — they
  // come from SEC 13F rows where the issuer-name match against our
  // catalog didn't resolve. Linking these to /stocks/CUSIP:... would
  // 404 every time, so they stay non-clickable.
  // Real tickers are linked even when `stock_id` is null in our
  // catalog (e.g. ETFs we don't track, foreign listings) — the user
  // explicitly asked for click-through; if the StockDetailPage 404s
  // for that ticker the user gets a graceful error there, which is
  // better than dead text in the table.
  const isPlaceholder = ticker.startsWith("CUSIP:");
  const inner = (
    <span className="inline-flex items-center gap-2 min-w-0 max-sm:flex">
      <StockLogo ticker={ticker} size="xs" />
      <span className="min-w-0">
        <span className="block text-sm font-bold tabular-nums leading-tight max-sm:truncate">
          {ticker}
        </span>
        {name && (
          <span
            className="block text-[0.7059rem] text-muted-foreground truncate leading-tight max-w-[180px] max-sm:max-w-none"
            title={name}
          >
            {name}
          </span>
        )}
      </span>
    </span>
  );
  if (isPlaceholder) return inner;
  return (
    <Link
      to={`/stocks/${encodeURIComponent(ticker)}`}
      className="hover:underline"
    >
      {inner}
    </Link>
  );
}
import {
  useInstitutionalsAggregate,
  useInstitutionalsList,
} from "@/hooks/useInstitutionals";
import { QueryError } from "@/components/ui/query-error";
import { DatoFermo } from "@/components/ui/dato-fermo";
import { fallitaSenzaDati } from "@/lib/query-client";
import { fmtBig } from "@/lib/format";
import { cn } from "@/lib/utils";
import { InfoHint } from "@/components/ui/info-hint";
import { SchedePagina } from "@/components/ui/schede-pagina";
import { TableSearchInput } from "@/components/ui/table-search-input";
import { CLASSE_H1, CLASSE_ICONA } from "@/components/ui/titolo-pagina";

/* Le schede per tipo di fondo. `tutti` e' l'assenza di filtro: il valore
   `undefined` dello stato, che un id di scheda non puo' essere. */
const TIPI_FONDO = [
  { id: "tutti", label: "Tutti", icon: LayoutGrid },
  { id: "superinvestor", label: "Superinvestor", icon: Star },
  { id: "institutional", label: "Istituzionali", icon: Landmark },
  { id: "hedge_fund", label: "Hedge fund", icon: TrendingUp },
] as const;

/* InstitutionalsPage — overview of all tracked institutional/superinvestor
 * portfolios.
 *
 * Layout top-to-bottom:
 *   1. Header (icon + title + count chip)
 *   2. Aggregate strip (3 cards): most-picked, recent buys, recent sells
 *   3. Sector tilt mini-bar
 *   4. Full institutionals table (links to /institutionals/:slug)
 *
 * The aggregate cards are computed only on each fund's LATEST filing
 * (no cross-quarter mixing) — see backend `get_aggregate_stats`.
 */


function shortDate(s: string | null): string {
  if (!s) return "—";
  const [y, m, d] = s.split("-");
  if (!y || !m || !d) return s;
  return `${d}/${m}/${y.slice(2)}`;
}

/** Un fondo è "stale" quando il suo ultimo period_end è più vecchio di
 *  2 trimestri (~183 giorni): con la finestra di deposito 13F di 45gg
 *  un fondo attivo dovrebbe sempre avere un filing entro quel raggio.
 *  Oltre → probabilmente non pubblica più / lo scraper l'ha perso. */
function isStaleFund(periodEnd: string | null): boolean {
  if (!periodEnd) return false;
  const ts = Date.parse(periodEnd);
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts > 183 * 86_400_000;
}

function MostPickedRow({ row }: { row: TickerAggregate }) {
  // Ticker cell now stacks logo+ticker+name (no separate Nome column).
  // Density tradeoff: each row is ~10px taller but the user gets the
  // company name without horizontal scroll, matching the dashboard's
  // TopPicksCard pattern.
  return (
    <tr className="hover:bg-muted/30">
      {/* Su telefono la colonna prende lo spazio che resta e il nome si tronca
          li': con un tetto fisso la larghezza dipendeva dai caratteri (FA-222). */}
      <td className="px-1.5 py-2 max-sm:w-full max-sm:max-w-0 sm:px-2">
        <TickerNameCell ticker={row.ticker} name={row.company_name} />
      </td>
      <td className="px-1.5 py-2 text-right tabular-nums font-semibold sm:px-2">
        {row.holder_count}
      </td>
      <td className="px-1.5 py-2 text-right tabular-nums text-muted-foreground sm:px-2">
        {fmtBig(row.total_value_usd)}
      </td>
      <td
        className="hidden px-2 py-2 text-sm text-muted-foreground truncate max-w-[260px] sm:table-cell"
        title={row.holders.join(", ")}
      >
        {row.holders.slice(0, 3).join(", ")}
        {row.holders.length > 3 ? "…" : ""}
      </td>
    </tr>
  );
}

function SectorTiltBar({ tilt }: { tilt: Record<string, number> }) {
  const entries = Object.entries(tilt);
  if (entries.length === 0) return null;
  const total = entries.reduce((sum, [, v]) => sum + v, 0);
  if (total === 0) return null;

  // Stable color rotation by sector name index.
  const palette = [
    "bg-emerald-500/70",
    "bg-sky-500/70",
    "bg-amber-500/70",
    "bg-violet-500/70",
    "bg-rose-500/70",
    "bg-teal-500/70",
    "bg-orange-500/70",
    "bg-indigo-500/70",
    "bg-pink-500/70",
    "bg-cyan-500/70",
    "bg-yellow-500/70",
    "bg-lime-500/70",
  ];

  return (
    <Card>
      <CardContent className="p-3">
        <SectionTitle icon={Users} label="Tilt settoriale" className="mb-2" />
        <div className="flex h-3 w-full overflow-hidden rounded">
          {entries.map(([sector, value], idx) => {
            const pct = (value / total) * 100;
            return (
              <div
                key={sector}
                className={palette[idx % palette.length]}
                style={{ width: `${pct}%` }}
                title={`${sector}: ${fmtBig(value)} (${pct.toFixed(1)}%)`}
              />
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {entries.slice(0, 12).map(([sector, value], idx) => (
            <span key={sector} className="flex items-center gap-1.5">
              <span
                className={cn("inline-block h-2.5 w-2.5 rounded-sm", palette[idx % palette.length])}
              />
              <span>{sector}</span>
              <span className="tabular-nums">
                {((value / total) * 100).toFixed(0)}%
              </span>
            </span>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function InstitutionalRow({ row }: { row: InstitutionalSummary }) {
  return (
    <tr className="hover:bg-muted/30">
      <td className="px-2 py-2">
        <Link
          to={`/institutionals/${row.slug}`}
          className="font-semibold hover:underline"
        >
          {row.name}
        </Link>
      </td>
      <td className="px-2 py-2 text-sm text-muted-foreground truncate max-w-[220px]">
        {row.manager_name ?? "—"}
      </td>
      <td className="px-2 py-2 text-sm text-muted-foreground">{row.type}</td>
      <td className="px-2 py-2 text-right tabular-nums">
        {row.total_positions ?? "—"}
      </td>
      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
        {fmtBig(row.total_value_usd)}
      </td>
      <td className="px-2 py-2 text-sm text-muted-foreground tabular-nums">
        <span className="inline-flex items-center gap-1.5">
          {shortDate(row.latest_period_end)}
          {isStaleFund(row.latest_period_end) && (
            <span
              className="inline-flex items-center rounded px-1.5 py-0.5 text-[0.6765rem] font-semibold uppercase tracking-wider bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
              title="Ultimo 13F più vecchio di 2 trimestri: il fondo potrebbe non pubblicare più o lo snapshot è incompleto."
            >
              stale
            </span>
          )}
        </span>
      </td>
    </tr>
  );
}

/** Colonne ordinabili client-side della tabella fondi. La lista è
 *  piccola (≤200 righe già in memoria) — nessun round-trip server. */
type FundSortKey = "name" | "manager_name" | "type" | "total_positions" | "total_value_usd" | "latest_period_end";

function FundSortHeader({
  label,
  col,
  sort,
  onClick,
  align = "right",
}: {
  label: string;
  col: FundSortKey;
  sort: { key: FundSortKey; dir: "asc" | "desc" } | null;
  onClick: (col: FundSortKey) => void;
  align?: "left" | "right";
}) {
  const active = sort?.key === col;
  return (
    <button
      type="button"
      onClick={() => onClick(col)}
      className={cn(
        "inline-flex items-center gap-1 uppercase tracking-wide hover:text-foreground transition-colors",
        active && "text-foreground",
        align === "right" && "ml-auto",
      )}
    >
      <span>{label}</span>
      {active && sort?.dir === "desc" && <ArrowDown className="h-3 w-3" />}
      {active && sort?.dir === "asc" && <ArrowUp className="h-3 w-3" />}
      {!active && <ArrowUpDown className="h-3 w-3 opacity-30" />}
    </button>
  );
}

export default function InstitutionalsPage() {
  const [typeFilter, setTypeFilter] = useState<string | undefined>(undefined);
  // null = ordine API (alfabetico per nome). Il primo click su una
  // colonna parte DESC (i valori grandi/recenti sono i più interessanti),
  // il secondo inverte.
  const [fundSort, setFundSort] = useState<{
    key: FundSortKey;
    dir: "asc" | "desc";
  } | null>(null);
  // Il tetto e' ben sopra i fondi tracciati (112 a novembre 2026): il
  // conteggio a schermo era la lunghezza di una risposta tagliata a 200 senza
  // dirlo (D-72). Se un giorno lo raggiunge, la pagina lo scrive.
  const TETTO_FONDI = 1000;
  const list = useInstitutionalsList({ type: typeFilter, limit: TETTO_FONDI });
  const [cerca, setCerca] = useState("");
  const [trimestri, setTrimestri] = useState(0);
  const agg = useInstitutionalsAggregate({
    type: typeFilter,
    most_picked_limit: 25,
    recent_actions_limit: 15,
    action_quarters: trimestri || undefined,
  });

  function toggleFundSort(key: FundSortKey) {
    setFundSort((prev) =>
      prev?.key === key
        ? { key, dir: prev.dir === "desc" ? "asc" : "desc" }
        : { key, dir: "desc" },
    );
  }

  const sortedFunds = useMemo(() => {
    const rows = list.data ?? [];
    if (!fundSort) return rows;
    const mult = fundSort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const av = a[fundSort.key];
      const bv = b[fundSort.key];
      // Nulls sempre in fondo, in entrambe le direzioni.
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "string" && typeof bv === "string") {
        // latest_period_end è ISO (YYYY-MM-DD) → confronto lessicografico ok
        return av.localeCompare(bv) * mult;
      }
      return ((av as number) - (bv as number)) * mult;
    });
  }, [list.data, fundSort]);

  const counts = list.data?.length ?? 0;
  // La ricerca guarda nome e manager, senza maiuscole ne' accenti.
  const norm = (t: string | null) => (t ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const chiave = norm(cerca.trim());
  const fondiVisibili = chiave
    ? sortedFunds.filter((f) => norm(f.name).includes(chiave) || norm(f.manager_name).includes(chiave))
    : sortedFunds;
  const conteggio = chiave
    ? `${fondiVisibili.length} di ${counts}`
    : counts >= TETTO_FONDI ? `primi ${counts}` : String(counts);

  const tabellaFondi = (
    <Card>
      <CardContent className="p-3">
        <SectionTitle
          icon={Building2}
          label="Tutti i portafogli tracciati"
          className="mb-2"
          right={
            <span className="text-sm text-muted-foreground tabular-nums">
              {conteggio}
            </span>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-[0.7647rem] uppercase tracking-wide text-muted-foreground border-b">
              <tr>
                <th className="px-2 py-1.5 text-left">
                  <FundSortHeader label="Portfolio" col="name" sort={fundSort} onClick={toggleFundSort} align="left" />
                </th>
                <th className="px-2 py-1.5 text-left">
                  <FundSortHeader label="Manager" col="manager_name" sort={fundSort} onClick={toggleFundSort} align="left" />
                </th>
                <th className="px-2 py-1.5 text-left">
                  <FundSortHeader label="Tipo" col="type" sort={fundSort} onClick={toggleFundSort} align="left" />
                </th>
                <th className="px-2 py-1.5 text-right">
                  <FundSortHeader
                    label="N° pos."
                    col="total_positions"
                    sort={fundSort}
                    onClick={toggleFundSort}
                  />
                </th>
                <th className="px-2 py-1.5 text-right">
                  <FundSortHeader
                    label="Tot $"
                    col="total_value_usd"
                    sort={fundSort}
                    onClick={toggleFundSort}
                  />
                </th>
                <th className="px-2 py-1.5 text-left">
                  <FundSortHeader
                    label="Q-end"
                    col="latest_period_end"
                    sort={fundSort}
                    onClick={toggleFundSort}
                    align="left"
                  />
                </th>
              </tr>
            </thead>
            <tbody>
              {fondiVisibili.map((row) => (
                <InstitutionalRow key={row.id} row={row} />
              ))}
              {chiave && fondiVisibili.length === 0 && counts > 0 && (
                <tr>
                  <td colSpan={6} className="px-2 py-4 text-center text-sm text-muted-foreground">
                    Nessun fondo o manager contiene «{cerca.trim()}».
                  </td>
                </tr>
              )}
              {!list.isLoading && list.data && list.data.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-2 py-4 text-center text-muted-foreground text-sm"
                  >
                    Nessun portafoglio. Avvia il seed dal terminale:&nbsp;
                    <code>python -m app.scripts.seed_institutionals</code>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Building2 className={CLASSE_ICONA} aria-hidden />
          <div>
            <h1 className={CLASSE_H1}>Superinvestor &amp; istituzionali</h1>
            {/* Su telefono la descrizione lascia spazio ai dati (richiesta del 2026-11-22). */}
            <p className="hidden sm:flex items-center gap-1 text-sm text-muted-foreground">
              <span className="min-w-0">
                Portafogli 13F-equivalenti tracciati. {counts} fondi disponibili.
              </span>
              {/* Caption di onestà: il 13F non è un feed real-time — chi legge
                  deve sapere che le posizioni possono avere fino a ~135 giorni
                  (trimestre + finestra di deposito).
                  ⚠️ Era una seconda riga di testo sotto questa: su 375px
                  occupava 51px di altezza sopra la lista, per una precisazione
                  che si legge una volta. Il contenuto non cambia. */}
              <InfoHint
                label="13F"
                text="Dati trimestrali, depositati fino a 45 giorni dopo la fine del trimestre: una posizione può avere fino a ~135 giorni."
              />
            </p>
          </div>
        </div>
        {/* ⚠️ min-w-0 e max-w-full a ogni livello: a 375px le schede per tipo
            non entrano accanto alla ricerca e il contenitore sbordava di 192px
            (gate mobile). Su telefono la ricerca prende la sua riga. */}
        <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 sm:w-auto [&>*]:max-w-full">
        {/* La porta d'ingresso a un fondo in cima (D-72): chi cerca
            «Berkshire» non deve scorrere quattro schermate fino alla tabella.
            Scrivendo, la tabella sale qui sotto. */}
        <TableSearchInput
          value={cerca}
          onChange={setCerca}
          placeholder="Cerca un fondo o un manager…"
          ariaLabel="Cerca un fondo o un manager"
          className="w-full sm:w-56"
        />
        <SchedePagina
          voci={TIPI_FONDO}
          attiva={(typeFilter ?? "tutti") as (typeof TIPI_FONDO)[number]["id"]}
          onCambia={(id) => setTypeFilter(id === "tutti" ? undefined : id)}
          etichetta="Tipo di fondo"
        />
        </div>
      </header>

      {chiave && tabellaFondi}

      {/* One banner for the whole page's 13F data — both the aggregate strip and
          the funds table read from these two queries; on failure they'd
          otherwise render silently-empty tables (U1). */}
      <DatoFermo q={agg.isRefetchError ? agg : list} />
      {(fallitaSenzaDati(agg) || fallitaSenzaDati(list)) && (
        <QueryError
          message="dei portafogli 13F"
          onRetry={() => {
            agg.refetch();
            list.refetch();
          }}
          isRetrying={agg.isFetching || list.isFetching}
        />
      )}

      {/* In cima le operazioni dell'ultimo trimestre, di tutti i fondi, dalla
          piu' rilevante (richiesta del 2026-11-22). Fuori dallo scheletro
          della pagina: ha la sua query e il suo caricamento alto quanto i
          dati. */}
      <PannelloOperazioniFondi tipo={typeFilter} />

      {/* La fascia iniziale: le mosse piu' pesanti dei fondi, con le
          statistiche che dicono su che base sono calcolate. Ha ASSORBITO le
          schede «Acquisti recenti» e «Vendite recenti», che mostravano
          esattamente questi dati con lo stesso ordinamento del server. */}
      {/* ⚠️ Scheletro per il PRIMO caricamento (FA-106). Le tre schede si
          disegnavano subito con le tabelle vuote e le righe arrivavano dopo:
          «Le mosse» cresceva di 280px, «Most-picked» di 480, e ognuna spingeva
          giu' quelle sotto — CLS 0,53 su un tablet. Ora il contenuto compare
          in un colpo solo. Le `key` distinte impediscono a React di
          trasformare lo scheletro nella pagina (vedi StockDetailPage). */}
      {(agg.isLoading && !fallitaSenzaDati(agg)) || (list.isLoading && !fallitaSenzaDati(list)) ? (
        <div key="scheletro" className="flex flex-col gap-4" aria-busy="true">
          <CardSkeleton label="LE MOSSE CHE CONTANO" rows={6} strongHeader className="h-[500px]" />
          <div className="grid gap-3 lg:grid-cols-[2fr_1fr] [&>*]:min-w-0">
            <CardSkeleton label="MOST-PICKED" rows={10} strongHeader className="h-[540px]" />
            <CardSkeleton label="SETTORI" rows={6} strongHeader className="h-[540px]" />
          </div>
        </div>
      ) : (
      <div key="contenuto" className="flex flex-col gap-4">
      <SmartMoneyHighlights agg={agg.data} fondi={list.data} trimestri={trimestri} onTrimestri={setTrimestri} />

      {/* Chi e' posseduto da piu' fondi, e come si distribuisce il capitale. */}
      <div className="grid gap-3 lg:grid-cols-[2fr_1fr] [&>*]:min-w-0">
        <Card>
          <CardContent className="p-3">
            <SectionTitle
              icon={Users}
              label="Most-picked"
              className="mb-2"
              right={
                agg.data ? (
                  <span className="text-sm text-muted-foreground tabular-nums">
                    top {agg.data.most_picked.length}
                  </span>
                ) : undefined
              }
            />
            {/* max-h + overflow-y: TUTTE le righe del payload vengono
                renderizzate (prima uno slice(0,12) le troncava in
                silenzio) — il corpo scrolla invece di gonfiare la card
                oltre le sorelle buys/sells.

                Il cap vale per TUTTE E TRE le card, non solo per questa.
                Quando lo aveva solo most-picked, questa scrollava dentro una
                scatola da 420px mentre acquisti e vendite si allungavano per
                mezza pagina: la card corta accanto a due lunghissime leggeva
                come uno scroll rotto, non come una scelta. */}
            {/* ⚠️ role+tabIndex+aria-label: un contenitore che scorre e non
                puo' ricevere il fuoco non e' raggiungibile da tastiera, e il
                contenuto oltre i 30rem non esiste per chi non usa il mouse.
                Il gate UI l'ha trovato su due di queste tre card; la terza e'
                identica e lo diventa appena i suoi dati crescono. */}
            <div
              role="region"
              aria-label="Titoli piu' posseduti dai superinvestor"
              tabIndex={0}
              className="overflow-x-auto overflow-y-auto max-h-[30rem]"
            >
              {/* Body bumped from text-sm → text-base per user request,
                  but the ticker cell explicitly resets to text-sm
                  inside TickerNameCell so the ticker font keeps its
                  current size. The "Nome" column is gone — name is
                  now stacked under the ticker à la TopPicksCard. */}
              <table className="w-full text-sm">
                <thead className="text-[0.7647rem] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-1.5 py-1.5 text-left sm:px-2">Ticker</th>
                    <th className="px-1.5 py-1.5 text-right sm:px-2">N° fondi</th>
                    <th className="px-1.5 py-1.5 text-right sm:px-2">Tot $</th>
                    {/* Su telefono i nomi dei fondi spingevano fuori il totale (FA-222). */}
                    <th className="hidden px-2 py-1.5 text-left sm:table-cell">Holders</th>
                  </tr>
                </thead>
                <tbody>
                  {agg.data?.most_picked.map((row) => (
                    <MostPickedRow key={row.ticker} row={row} />
                  ))}
                  {!agg.isLoading && agg.data && agg.data.most_picked.length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-2 py-3 text-center text-muted-foreground text-sm"
                      >
                        Nessun dato — esegui un seed dei portafogli.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {agg.data && Object.keys(agg.data.sector_tilt).length > 0 && (
          <SectorTiltBar tilt={agg.data.sector_tilt} />
        )}
      </div>

      {!chiave && tabellaFondi}
      </div>
      )}
    </div>
  );
}
