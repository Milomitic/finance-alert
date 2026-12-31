import { ArrowDown, ArrowUp, ArrowUpDown, Gauge } from "lucide-react";
import { Link } from "react-router-dom";
import { useMemo, useState } from "react";

import type { IndexBreadth } from "@/api/types";
import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/components/ui/section-title";
import { HintAnchor, HintUnderline } from "@/components/ui/info-hint";
import { ACRONYM_HELP } from "@/lib/acronymHelp";
import { getIndexMeta } from "@/lib/indexMeta";
import { cn } from "@/lib/utils";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";
import { percentuale, segnato } from "@/lib/numeri";
import { TESTATA_SCHEDA } from "@/lib/stileScheda";

interface Props {
  data: IndexBreadth[];
}

// `n` and `total_market_cap` were dropped from the visible table per
// user request — the card was bleeding horizontal space in the
// dashboard row and those two columns are static catalog facts (count
// of stocks, sum of market caps) that don't help read *today's*
// breadth. The keys are kept in `IndexBreadth` (still served by the
// API) so we don't disturb backend/payload shape.
type SortKey =
  | "code"
  | "pct_above_ema200"
  | "pct_above_ema50"
  | "rsi_oversold_count"
  | "rsi_overbought_count"
  | "avg_change_pct"
  | "ad_ratio"
  | "new_52w_highs"
  | "new_52w_lows"
  | "volume_spikes_count";

type SortDir = "asc" | "desc" | null;

interface SortState {
  key: SortKey | null;
  dir: SortDir;
}

function fmtPct(v: number | null): string {
  if (v === null) return "—";
  return percentuale(v, 0, { segno: false });
}

function fmtNum(v: number | null): string {
  if (v === null) return "—";
  return String(v);
}

function fmtChange(v: number | null): string {
  if (v === null) return "—";
  return segnato(v, 2);
}

function rowHighlight(r: IndexBreadth): string {
  if (r.pct_above_ema200 !== null && r.pct_above_ema200 >= 70 && (r.avg_change_pct ?? 0) > 0) {
    return "bg-yellow-50/60 dark:bg-yellow-900/10";
  }
  if (r.pct_above_ema200 !== null && r.pct_above_ema200 <= 45 && (r.avg_change_pct ?? 0) < 0) {
    return "bg-rose-50/60 dark:bg-rose-900/10";
  }
  return "";
}

function cellTone(value: number | null, kind: "pct" | "change"): string {
  if (value === null) return "text-muted-foreground";
  if (kind === "pct") {
    if (value >= 70) return "text-emerald-800 dark:text-emerald-400 font-semibold";
    if (value <= 40) return "text-rose-600 dark:text-rose-400 font-semibold";
  }
  if (kind === "change") {
    if (value > 0) return TESTO_SU;
    if (value < 0) return TESTO_GIU;
  }
  return "";
}

function getSortValue(r: IndexBreadth, key: SortKey): number | string {
  if (key === "code") return r.code;
  if (key === "ad_ratio") return r.advancers / Math.max(1, r.decliners);
  const v = r[key];
  if (v === null || v === undefined) return -Infinity;
  return v as number;
}

interface HeaderProps {
  column: SortKey;
  label: string;
  align?: "left" | "right";
  help?: string;
  state: SortState;
  onClick: (col: SortKey) => void;
}

function SortableHeader({ column, label, align = "right", help, state, onClick }: HeaderProps) {
  const active = state.key === column;
  const dir = active ? state.dir : null;
  return (
    <th className={cn("px-3 py-2", align === "left" ? "text-left" : "text-right")}>
      {/* ⚠️ Era un `title`, che su un telefono non si apre mai. Ora la sigla
          e' sottolineata a tratti e la spiegazione si apre in hover (o con
          la pressione lunga); il click resta all'ordinamento. */}
      <HintAnchor text={help}>
        <button
          type="button"
          onClick={() => onClick(column)}
          className={cn(
            "inline-flex items-center gap-1 hover:text-foreground transition-colors",
            align === "right" && "ml-auto",
          )}
        >
          {help ? <HintUnderline>{label}</HintUnderline> : <span>{label}</span>}
          {dir === "desc" && <ArrowDown className="h-3 w-3 text-foreground" />}
          {dir === "asc" && <ArrowUp className="h-3 w-3 text-foreground" />}
          {!active && <ArrowUpDown className="h-3 w-3 opacity-30" />}
        </button>
      </HintAnchor>
    </th>
  );
}

export function BreadthMatrixTable({ data }: Props) {
  // Default: sort by "% above EMA200" desc — the breadth headline:
  // "how many constituents are above their long-term trend". This
  // replaced the old `total_market_cap` default after that column was
  // removed from the table. Click any header to override; clicking
  // the same header twice cycles through desc -> asc -> default.
  const [sort, setSort] = useState<SortState>({
    key: "pct_above_ema200",
    dir: "desc",
  });

  const handleSort = (col: SortKey) => {
    if (sort.key !== col) {
      // Default first click: descending for numbers, ascending for code
      setSort({ key: col, dir: col === "code" ? "asc" : "desc" });
    } else if (sort.dir === "desc") {
      setSort({ key: col, dir: "asc" });
    } else if (sort.dir === "asc") {
      setSort({ key: null, dir: null });
    } else {
      setSort({ key: col, dir: "desc" });
    }
  };

  const sortedData = useMemo(() => {
    if (!sort.key || !sort.dir) return data;
    const key = sort.key;
    const dir = sort.dir;
    return [...data].sort((a, b) => {
      const aVal = getSortValue(a, key);
      const bVal = getSortValue(b, key);
      if (aVal < bVal) return dir === "asc" ? -1 : 1;
      if (aVal > bVal) return dir === "asc" ? 1 : -1;
      return 0;
    });
  }, [data, sort]);

  return (
    /* `h-full overflow-hidden flex flex-col` come RsiHistogramCard e
       SectorsHeatmapCard. Era l'unica delle tre senza: si dimensionava sul
       contenuto, quindi nella riga a tre colonne restava piu' bassa delle
       vicine — e senza `overflow-hidden` sotto lg, dove il tetto degli
       scroller viene sciolto, dipingeva sopra la riga successiva. */
    <Card className="h-full overflow-hidden flex flex-col">
      <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
        {/* 2026-12-01: era l'unica scheda della home senza SectionTitle, col
            titolo nero in un'altra taglia dentro una fascia grigia. */}
        <div className={TESTATA_SCHEDA}>
          <SectionTitle
            icon={Gauge}
            label="Ampiezza per indice"
            right={<span className="text-xs text-muted-foreground">ultima chiusura · clic sull'intestazione per ordinare</span>}
          />
        </div>
        <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto">
          <table className="w-full border-collapse text-sm tabular-nums">
            <thead>
              <tr className="bg-muted/30 text-xs uppercase tracking-wide text-muted-foreground">
                <SortableHeader column="code" label="Indice" align="left" state={sort} onClick={handleSort} />
                <SortableHeader column="pct_above_ema200" label=">EMA200" help={ACRONYM_HELP.EMA200} state={sort} onClick={handleSort} />
                <SortableHeader column="pct_above_ema50" label=">EMA50" help={ACRONYM_HELP.EMA50} state={sort} onClick={handleSort} />
                <SortableHeader column="rsi_oversold_count" label="RSI<30" help={ACRONYM_HELP.RSI_OVERSOLD} state={sort} onClick={handleSort} />
                <SortableHeader column="rsi_overbought_count" label="RSI>70" help={ACRONYM_HELP.RSI_OVERBOUGHT} state={sort} onClick={handleSort} />
                <SortableHeader column="avg_change_pct" label="Avg Δ%" help={ACRONYM_HELP.AVG_CHANGE} state={sort} onClick={handleSort} />
                <SortableHeader column="ad_ratio" label="A/D" help={ACRONYM_HELP.AD_RATIO} state={sort} onClick={handleSort} />
                <SortableHeader column="new_52w_highs" label="Max 52s" help={ACRONYM_HELP.NEW_52W_HIGH} state={sort} onClick={handleSort} />
                <SortableHeader column="new_52w_lows" label="Min 52s" help={ACRONYM_HELP.NEW_52W_LOW} state={sort} onClick={handleSort} />
                <SortableHeader column="volume_spikes_count" label="Vol×" help={ACRONYM_HELP.VOL_SPIKE} state={sort} onClick={handleSort} />
              </tr>
            </thead>
            <tbody>
              {sortedData.map((r) => (
                <tr
                  key={r.code}
                  className={cn(
                    "border-b border-border/50 hover:bg-muted/40 transition-colors",
                    rowHighlight(r),
                  )}
                  title={`${getIndexMeta(r.code).fullName} — click per filtrare browser`}
                >
                  <td className="px-4 py-2 font-semibold">
                    <Link
                      to={`/stocks?index=${encodeURIComponent(r.code)}`}
                      className="inline-flex items-center gap-2 hover:underline"
                    >
                      {getIndexMeta(r.code).countryCode && (
                        <img
                          src={`/flags/${getIndexMeta(r.code).countryCode}.svg`}
                          alt={getIndexMeta(r.code).country}
                          width={24}
                          height={16}
                          style={{ width: "24px", height: "16px", objectFit: "cover" }}
                          className="rounded-[1px] shadow-sm shrink-0"
                        />
                      )}
                      <span>{getIndexMeta(r.code).shortName}</span>
                    </Link>
                  </td>
                  <td className={cn("text-right px-3 py-2", cellTone(r.pct_above_ema200, "pct"))}>{fmtPct(r.pct_above_ema200)}</td>
                  <td className={cn("text-right px-3 py-2", cellTone(r.pct_above_ema50, "pct"))}>{fmtPct(r.pct_above_ema50)}</td>
                  <td className={cn("text-right px-3 py-2", r.rsi_oversold_count > 0 ? "text-amber-700" : "")}>{r.rsi_oversold_count}</td>
                  <td className={cn("text-right px-3 py-2", r.rsi_overbought_count > 0 ? "text-rose-600" : "")}>{r.rsi_overbought_count}</td>
                  {/* Zero rialzi e zero ribassi: seduta che non c'e' (FA-225). */}
                  {r.advancers + r.decliners === 0 ? (
                    <>
                      <td className="text-right px-3 py-2 text-muted-foreground" title="Nessuna variazione nell'ultima seduta: borsa chiusa o dati non arrivati">—</td>
                      <td className="text-right px-3 py-2 text-muted-foreground">—</td>
                    </>
                  ) : (
                    <>
                      <td className={cn("text-right px-3 py-2", cellTone(r.avg_change_pct, "change"))}>{fmtChange(r.avg_change_pct)}</td>
                      <td className="text-right px-3 py-2">{fmtNum(r.advancers)}/{fmtNum(r.decliners)}</td>
                    </>
                  )}
                  <td className="text-right px-3 py-2 text-emerald-800 dark:text-emerald-400">{r.new_52w_highs}</td>
                  <td className={cn("text-right px-3 py-2", r.new_52w_lows > 0 ? "text-rose-600" : "")}>{r.new_52w_lows}</td>
                  <td className="text-right px-3 py-2 pr-4">{r.volume_spikes_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
