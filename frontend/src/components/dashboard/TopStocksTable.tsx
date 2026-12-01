import { Link } from "react-router-dom";

import type { TopStock } from "@/api/types";
import { Abbreviato } from "@/components/AlertChips";
import { StockIdentity } from "@/components/dashboard/StockIdentity";
import {
  Table,
  TableBody,
  TableCell,
  TableRow,
} from "@/components/ui/table";
import {
  NATURE_BG,
  NATURE_LABEL,
  NATURE_SHORT,
  TONE_BG,
  getAlertKindMeta,
  signalNature,
} from "@/lib/alertMeta";
import { cn } from "@/lib/utils";

interface Props {
  data: TopStock[];
}

/* ─── TopStocksTable — "stocks with most alerts in the last 30 days" ────── */
/* Lives inside the AlertsCompactPanel "Top stocks" tab. V2 rework:
 *
 *   - Identity column merges ticker + name into one cell (logo · ticker
 *     bold · name muted). Was a 2-column split where the Nome column
 *     read "—" for any stock without a populated catalog name, leaving
 *     dead space. Merging means even nameless stocks still get a tidy
 *     ticker-only row instead of a half-empty pair of cells.
 *
 *   - "Regola top" column now renders the canonical rule-kind chip
 *     (icon + tone bg) used everywhere else in the app. Was a plain
 *     `<Badge variant="secondary">` with a 4-entry KIND_LABEL map that
 *     fell through to the raw underscore-cased kind string for any
 *     newer rule type — so users saw "bollinger_squeeze" alongside
 *     "RSI Oversold" in the same column. The shared `getAlertKindMeta`
 *     helper in `alertMeta.ts` covers all 11 kinds with proper labels +
 *     bullish/bearish/warning/neutral coloring.
 *
 *   - Removed the inner `<Card>` wrapper. The component is rendered
 *     inside AlertsCompactPanel's CardContent, so wrapping in another
 *     Card produced an awkward double-border. Lifted the heading
 *     "Top 10 stock (30gg)" into a small caption above the table.
 */
export function TopStocksTable({ data }: Props) {
  if (data.length === 0) {
    return (
      <div className="p-6 text-center text-sm text-muted-foreground">
        Nessun alert nei 30 giorni.
      </div>
    );
  }

  return (
    <div>
      {/* Was: a "Top 10 stock (30 giorni)" caption above the table —
          dropped per user feedback. The parent column header
          ("TOP STOCKS") in AlertsCompactPanel already conveys this,
          and a second subtitle just stole vertical space. */}
      <Table>
        {/* Vedi la nota in cima al file: l'intestazione visibile e' stata
            tolta, il nome della tabella resta per chi la ascolta. */}
        <caption className="sr-only">
          Titoli con più segnali negli ultimi 30 giorni
        </caption>
        <TableBody>
          {data.map((s) => {
            const meta = s.top_kind ? getAlertKindMeta(s.top_kind) : null;
            const Icon = meta?.icon;
            // Nature of the stock most-frequent signal kind. No chain here
            // (aggregate row), so chart_pattern resolves to "misto".
            const nature = s.top_kind ? signalNature(s.top_kind) : null;
            return (
              <TableRow key={s.stock_id} className="hover:bg-accent/30">
                {/* Identity cell: logo + ticker (link) + name. Single column
                    means no dead "—" cells when name is missing. */}
                <TableCell className="py-1.5">
                  <Link
                    to={`/stocks/${encodeURIComponent(s.ticker)}`}
                    className="flex items-center gap-2 group/row hover:underline min-w-0"
                  >
                    <StockIdentity ticker={s.ticker} name={s.name} forma="riga" />
                  </Link>
                </TableCell>
                {/* Natura cell: continuazione / inversione chip, mirroring
                    the dashboard FEED + alerts-page Natura column. Solo
                    l'iniziale dal 2026-09-22 (richiesta dell'utente): la
                    legenda sta nel suggerimento dell'intestazione «Top
                    stocks», il nome intero nel nome accessibile. */}
                <TableCell className="py-1.5">
                  {nature ? (
                    <span
                      className={cn(
                        "inline-flex min-w-5 items-center justify-center rounded px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap",
                        NATURE_BG[nature],
                      )}
                      title={`Natura del segnale: ${NATURE_LABEL[nature].toLowerCase()}`}
                    >
                      <Abbreviato breve={NATURE_SHORT[nature]} intero={NATURE_LABEL[nature]} />
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </TableCell>
                {/* Top rule cell: canonical chip with icon + tone (matches
                    the rest of the app — alerts page, stock detail card). */}
                <TableCell className="py-1.5">
                  {meta && Icon ? (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold whitespace-nowrap",
                        TONE_BG[meta.tone],
                      )}
                      title={`Regola più frequente: ${meta.label}`}
                    >
                      <Icon className="h-3 w-3 shrink-0" />
                      <Abbreviato breve={meta.short} intero={meta.label} />
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="py-1.5 text-right tabular-nums font-semibold pr-4">
                  {s.alert_count}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
