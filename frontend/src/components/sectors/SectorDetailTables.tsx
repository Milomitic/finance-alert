import { ArrowDown, ArrowUp, ArrowUpDown, Building2, TrendingDown, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { StockIdentity } from "@/components/dashboard/StockIdentity";
import { Card, CardContent } from "@/components/ui/card";
import { MetricCardList, type MetricColumn } from "@/components/ui/metric-card-list";
import { SectionTitle } from "@/components/ui/section-title";
import type { SectorStockRow } from "@/hooks/useSectorDetail";
import { fmtNum } from "@/lib/format";
import { formatCompactMoney } from "@/lib/money";
import { getStockFlagCode } from "@/lib/stockMeta";
import { scoreColor } from "@/lib/scoreMeta";
import { formatRendimento, tonoRendimento } from "@/lib/sectorPerformance";
import { cn } from "@/lib/utils";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";

/* Score→text-color for the DETAIL page's tables — a bolder palette
 * (green/red, semibold on the top tier) kept LOCAL on purpose: the
 * overview hub uses a softer emerald/rose map and the two pages never
 * render together, so sharing would shift this table's colors. Literal
 * class strings per the Tailwind-purger rule (CLAUDE.md). */

function CountryFlag({ country, ticker }: { country: string | null; ticker: string }) {
  // Best-effort flag rendering — mirrors StockHeader's pattern. If the
  // helper can't resolve a code (e.g. exotic suffix), render a short
  // country-code chip instead of a missing image.
  const code = getStockFlagCode(country ?? null, ticker);
  if (!code) {
    return country ? (
      <span className="text-[0.6765rem] text-muted-foreground uppercase tracking-wider tabular-nums">
        {country}
      </span>
    ) : (
      <span className="text-muted-foreground">—</span>
    );
  }
  return (
    <img
      src={`/flags/${code}.svg`}
      alt={country ?? ""}
      width={18}
      height={12}
      style={{ width: "18px", height: "12px", objectFit: "cover" }}
      className="rounded-sm shadow-sm shrink-0"
      title={country ?? code.toUpperCase()}
      aria-hidden
    />
  );
}

function StockRow({ row }: { row: SectorStockRow }) {
  return (
    <tr className="hover:bg-muted/30 transition-colors">
      {/* Identity = logo + ticker (link) + name muted underneath. Same
          treatment as the dashboard's TopStocksTable so a user moving
          between the two surfaces sees identical row chrome. */}
      <td className="px-2 py-1.5 min-w-0">
        <Link
          to={`/stocks/${encodeURIComponent(row.ticker)}`}
          className="flex items-center gap-2 hover:underline min-w-0"
        >
          <StockIdentity ticker={row.ticker} name={row.name} />
        </Link>
      </td>
      <td className="px-2 py-1.5 whitespace-nowrap">
        <CountryFlag country={row.country} ticker={row.ticker} />
      </td>
      <td className={cn("px-2 py-1.5 text-right tabular-nums", scoreColor(row.composite))}>
        {fmtNum(row.composite, 0)}
      </td>
      <td className={cn("px-2 py-1.5 text-right tabular-nums", scoreColor(row.technical ?? null))}>
        {fmtNum(row.technical ?? null, 0)}
      </td>
      <td className={cn("px-2 py-1.5 text-right tabular-nums font-medium", tonoRendimento(row.r_1m))}>
        {formatRendimento(row.r_1m)}
      </td>
      <td className={cn("px-2 py-1.5 text-right tabular-nums font-medium", tonoRendimento(row.r_1a))}>
        {formatRendimento(row.r_1a)}
      </td>
      <td className="px-2 py-1.5 text-right tabular-nums">{fmtNum(row.pe, 1)}</td>
      <td className="px-2 py-1.5 text-right tabular-nums">{fmtNum(row.pb, 2)}</td>
      <td className="px-2 py-1.5 text-right tabular-nums">{fmtNum(row.roe, 1, "%")}</td>
      <td className="px-2 py-1.5 text-right tabular-nums">
        {fmtNum(row.revenue_growth, 1, "%")}
      </td>
      <td className="px-2 py-1.5 text-right tabular-nums">
        {fmtNum(row.dividend_yield, 2, "%")}
      </td>
      <td
        className="px-2 py-1.5 text-right tabular-nums"
        title={
          row.market_cap_usd != null && row.currency !== "USD"
            ? `≈ ${formatCompactMoney(row.market_cap_usd, "USD")} — il valore su cui si ordina`
            : undefined
        }
      >
        {formatCompactMoney(row.market_cap, row.currency)}
      </td>
    </tr>
  );
}

export function PicksCard({
  title,
  rows,
  accent,
}: {
  title: string;
  rows: SectorStockRow[];
  accent: "green" | "red";
}) {
  const accentTone =
    accent === "green"
      ? TESTO_SU
      : TESTO_GIU;
  const Icon = accent === "green" ? TrendingUp : TrendingDown;
  return (
    <Card>
      <CardContent className="p-4">
        <SectionTitle
          icon={Icon}
          label={title}
          tone={accentTone}
          className="mb-3"
        />
        {rows.length === 0 ? (
          <div className="text-sm text-muted-foreground py-3">
            Dati insufficienti
          </div>
        ) : (
          // Su telefono il nome lungo spingeva la tabella 23px oltre il bordo
          // (A-39): scorre dentro la sua scheda invece di uscire dalla pagina.
          <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <tbody>
              {rows.map((r) => (
                <tr key={r.ticker} className="hover:bg-muted/30">
                  {/* Same Identity treatment as the main table → logo +
                      ticker + name muted under it. Visual rhythm matches
                      the dashboard's TopMovers/TopPicks list rows. */}
                  <td className="px-2 py-1.5 min-w-0">
                    <Link
                      to={`/stocks/${encodeURIComponent(r.ticker)}`}
                      className="flex items-center gap-2 hover:underline min-w-0"
                    >
                      <StockIdentity ticker={r.ticker} name={r.name} />
                    </Link>
                  </td>
                  <td
                    className={cn(
                      "px-2 py-1.5 text-right tabular-nums font-semibold whitespace-nowrap",
                      scoreColor(r.composite),
                    )}
                  >
                    {fmtNum(r.composite, 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ─── SortableStocksTable ────────────────────────────────────────────────── */
/* Client-side sortable variant of the main "Tutte le aziende" table.
 * State lives here (not lifted) — sort is a pure view concern and the
 * page never needs to read it back. Sort columns map to the SectorStockRow
 * field; the comparator handles null-last consistently for both numeric
 * and string columns.
 *
 * UX:
 *   - Click header → set sort key (default desc for numeric, asc for
 *     ticker/country); same key → flip direction.
 *   - Active column shows an up/down chevron; inactive columns show a
 *     dim two-way arrow so the user knows they ARE clickable.
 *   - Default sort is composite DESC (mirrors top-picks ordering) so
 *     the table opens on the highest-score stocks first.
 */

type SortKey =
  | "ticker"
  | "country"
  | "composite"
  | "technical"
  | "r_1m"
  | "r_1a"
  | "pe"
  | "pb"
  | "roe"
  | "revenue_growth"
  | "dividend_yield"
  | "market_cap_usd";

type SortDir = "asc" | "desc";

interface ColumnSpec {
  key: SortKey;
  label: string;
  align: "left" | "right";
  /** Default sort direction the column flips to when first clicked.
   *  Numeric columns default desc (largest first), string columns asc. */
  defaultDir: SortDir;
}

const COLUMNS: ColumnSpec[] = [
  { key: "ticker", label: "Stock", align: "left", defaultDir: "asc" },
  { key: "country", label: "Paese", align: "left", defaultDir: "asc" },
  { key: "composite", label: "Qualità", align: "right", defaultDir: "desc" },
  { key: "technical", label: "Tecnico", align: "right", defaultDir: "desc" },
  { key: "r_1m", label: "1 mese", align: "right", defaultDir: "desc" },
  { key: "r_1a", label: "1 anno", align: "right", defaultDir: "desc" },
  { key: "pe", label: "P/E", align: "right", defaultDir: "asc" },
  { key: "pb", label: "P/B", align: "right", defaultDir: "asc" },
  { key: "roe", label: "ROE", align: "right", defaultDir: "desc" },
  { key: "revenue_growth", label: "Cresc. ric.", align: "right", defaultDir: "desc" },
  { key: "dividend_yield", label: "Div. Y", align: "right", defaultDir: "desc" },
  { key: "market_cap_usd", label: "Mkt cap", align: "right", defaultDir: "desc" },
];

function compareRows(a: SectorStockRow, b: SectorStockRow, key: SortKey, dir: SortDir): number {
  const av = a[key];
  const bv = b[key];
  // Null-last regardless of direction: a row with no value (e.g. no P/E)
  // should never bubble to the top of either asc or desc sort.
  const aNull = av === null || av === undefined;
  const bNull = bv === null || bv === undefined;
  if (aNull && bNull) return 0;
  if (aNull) return 1;
  if (bNull) return -1;
  let cmp: number;
  if (typeof av === "number" && typeof bv === "number") {
    cmp = av - bv;
  } else {
    cmp = String(av).localeCompare(String(bv));
  }
  return dir === "asc" ? cmp : -cmp;
}

/* Phone card fields. Ticker/score are not here — they are the card's identity
 * and headline. `country` becomes a labelled field because on a card there is
 * no column position to infer it from. */
const MOBILE_COLUMNS: MetricColumn<SectorStockRow>[] = [
  {
    key: "country",
    label: "Paese",
    cell: (r) => <CountryFlag country={r.country} ticker={r.ticker} />,
  },
  { key: "technical", label: "Tecnico", cell: (r) => fmtNum(r.technical ?? null, 0) },
  {
    key: "r_1m",
    label: "1 mese",
    cell: (r) => <span className={tonoRendimento(r.r_1m)}>{formatRendimento(r.r_1m)}</span>,
  },
  {
    key: "r_1a",
    label: "1 anno",
    cell: (r) => <span className={tonoRendimento(r.r_1a)}>{formatRendimento(r.r_1a)}</span>,
  },
  { key: "pe", label: "P/E", cell: (r) => fmtNum(r.pe, 1) },
  { key: "pb", label: "P/B", cell: (r) => fmtNum(r.pb, 2) },
  { key: "roe", label: "ROE", cell: (r) => fmtNum(r.roe, 1, "%") },
  { key: "revenue_growth", label: "Cresc. ric.", cell: (r) => fmtNum(r.revenue_growth, 1, "%") },
  { key: "dividend_yield", label: "Div. Y", cell: (r) => fmtNum(r.dividend_yield, 2, "%") },
  { key: "market_cap", label: "Mkt cap", cell: (r) => formatCompactMoney(r.market_cap, r.currency) },
];

/** Quante aziende mostrare prima di «Mostra tutte» (A-38). Un settore ne ha
 *  fino a 125: rese tutte, a schede, la pagina era lunga 32.958px su telefono
 *  (40 schermate) e le sezioni sotto non si raggiungevano. */
export const AZIENDE_MOSTRATE_PRIMA = 20;

export function SortableStocksTable({ rows }: { rows: SectorStockRow[] }) {
  const [sortKey, setSortKey] = useState<SortKey>("composite");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [tutte, setTutte] = useState(false);

  const sorted = useMemo(() => {
    // Slice() so we don't mutate the prop array (React rules + downstream
    // memoisation guarantees in the parent hook).
    return [...rows].sort((a, b) => compareRows(a, b, sortKey, sortDir));
  }, [rows, sortKey, sortDir]);
  // L'ordinamento vale su TUTTE le aziende, il taglio viene dopo: «le prime
  // 20 per Qualita'» sono davvero le prime 20, non 20 qualsiasi riordinate.
  const visibili = tutte ? sorted : sorted.slice(0, AZIENDE_MOSTRATE_PRIMA);
  const nascoste = sorted.length - visibili.length;

  function onHeaderClick(col: ColumnSpec) {
    if (col.key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(col.key);
      setSortDir(col.defaultDir);
    }
  }

  return (
    <Card>
      <CardContent className="p-4">
        <SectionTitle
          icon={Building2}
          label={`Tutte le aziende (${rows.length})`}
          className="mb-3"
        />
        {/* ── Phone: cards, not a 9-column table ────────────────────────
            Sorting moves to a native <select> because a card list has no
            header row to click — and a native select is a full-height,
            OS-rendered touch target, which beats any custom dropdown on a
            phone. The direction toggle keeps a 44px hit area. */}
        <div className="sm:hidden">
          <div className="flex items-center gap-2 mb-3">
            <span className="shrink-0 text-xs text-muted-foreground">Ordina</span>
            <select
              aria-label="Ordina le aziende per"
              value={sortKey}
              onChange={(e) => {
                const col = COLUMNS.find((c) => c.key === e.target.value);
                if (col) {
                  setSortKey(col.key);
                  setSortDir(col.defaultDir);
                }
              }}
              className="min-h-[44px] flex-1 min-w-0 rounded-md border bg-background px-2 text-sm"
            >
              {COLUMNS.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
              className="min-h-[44px] min-w-[44px] shrink-0 inline-flex items-center justify-center rounded-md border hover:bg-accent transition-colors"
              aria-label={
                sortDir === "asc" ? "Ordine crescente — inverti" : "Ordine decrescente — inverti"
              }
            >
              {sortDir === "asc" ? (
                <ArrowUp className="h-4 w-4" aria-hidden />
              ) : (
                <ArrowDown className="h-4 w-4" aria-hidden />
              )}
            </button>
          </div>
          <MetricCardList
            rows={visibili}
            columns={MOBILE_COLUMNS}
            rowKey={(r) => r.ticker}
            identity={(r) => (
              <Link
                to={`/stocks/${encodeURIComponent(r.ticker)}`}
                className="flex items-center gap-2 min-w-0"
              >
                <StockIdentity ticker={r.ticker} name={r.name} />
              </Link>
            )}
            headline={(r) => (
              <span className={cn("text-lg font-semibold", scoreColor(r.composite))}>
                {fmtNum(r.composite, 0)}
              </span>
            )}
          />
        </div>

        {/* ── sm and up: the existing table, untouched ─────────────────── */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="text-[0.6765rem] uppercase tracking-wider text-muted-foreground border-b border-border/60">
                {COLUMNS.map((col) => {
                  const active = col.key === sortKey;
                  const Indicator = active
                    ? sortDir === "asc"
                      ? ArrowUp
                      : ArrowDown
                    : ArrowUpDown;
                  return (
                    <th
                      key={col.key}
                      // Clickable header: small hover affordance + cursor.
                      // The chevron flips between Up/Down for the active
                      // column and stays dim two-way for inactive ones —
                      // a discoverability hint per the "every clickable
                      // surface MUST look clickable" UX rule.
                      onClick={() => onHeaderClick(col)}
                      className={cn(
                        "px-2 py-2 font-mono select-none cursor-pointer",
                        "hover:text-foreground transition-colors",
                        col.align === "right" ? "text-right" : "text-left",
                        active && "text-foreground",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex items-center gap-1",
                          col.align === "right" && "flex-row-reverse",
                        )}
                      >
                        <span>{col.label}</span>
                        <Indicator
                          className={cn(
                            "h-3 w-3 shrink-0",
                            active ? "opacity-100" : "opacity-40",
                          )}
                          aria-hidden
                        />
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visibili.map((row) => (
                <StockRow key={row.ticker} row={row} />
              ))}
            </tbody>
          </table>
        </div>
        {(nascoste > 0 || tutte) && sorted.length > AZIENDE_MOSTRATE_PRIMA && (
          <button
            type="button"
            onClick={() => setTutte((t) => !t)}
            className="mt-3 min-h-[44px] w-full rounded-md border text-sm font-medium hover:bg-accent transition-colors"
          >
            {tutte ? `Mostra le prime ${AZIENDE_MOSTRATE_PRIMA}` : `Mostra tutte le ${sorted.length} aziende`}
          </button>
        )}
      </CardContent>
    </Card>
  );
}
