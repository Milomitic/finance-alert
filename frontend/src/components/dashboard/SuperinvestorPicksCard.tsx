import { Building2 } from "lucide-react";
import { Link } from "react-router-dom";

import { QueryError } from "@/components/ui/query-error";
import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/components/ui/section-title";
import { useInstitutionalsAggregate } from "@/hooks/useInstitutionals";
import { fmtBig } from "@/lib/format";
import { fallitaSenzaDati } from "@/lib/query-client";
import { cn } from "@/lib/utils";

import { StockLogo } from "./StockLogo";
import { TESTATA_SCHEDA } from "@/lib/stileScheda";


export function SuperinvestorPicksCard() {
  const q = useInstitutionalsAggregate({ most_picked_limit: 10 });

  return (
    <Card className="h-full overflow-hidden flex flex-col">
      <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
        <div className={TESTATA_SCHEDA}>
          <SectionTitle
            icon={Building2}
            label="Top picks superinvestor"
            right={
              <Link
                to="/institutionals"
                className="text-xs text-muted-foreground hover:text-foreground hover:underline"
              >
                vedi tutti →
              </Link>
            }
          />
        </div>
        <div className="flex-1 min-h-0 flex flex-col px-3 pb-3 pt-1">
        {q.isLoading && !fallitaSenzaDati(q) ? (
          <div className="space-y-1.5 flex-1">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-7 animate-pulse bg-muted/40 rounded" />
            ))}
          </div>
        ) : fallitaSenzaDati(q) ? (
          /* Il testo vuoto diceva "esegui il seed dei portafogli" — un
             consiglio falso quando il seed c'e' gia' e la fetch e' fallita. */
          <QueryError message="dei portafogli 13F" errore={q.error} onRetry={q.refetch} isRetrying={q.isFetching} />
        ) : q.data && q.data.most_picked.length > 0 ? (
          <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            <ul className="space-y-0">
              {q.data.most_picked.map((row, idx) => {
                const linkable = row.stock_id != null;
                const TickerNode = (
                  <span className="inline-flex items-center gap-2 font-semibold tabular-nums">
                    <StockLogo ticker={row.ticker} size="xs" />
                    <span>{row.ticker}</span>
                  </span>
                );
                return (
                  /* Una riga per voce (richiesta del 2026-11-22). Il valore
                     usciva dal bordo (A-11) perche' gli elementi fissi
                     sommavano piu' della scheda: ora a cedere e' solo il nome
                     (`flex-1 min-w-0 truncate`), fondi e valore non si
                     stringono mai. */
                  <li
                    key={row.ticker}
                    className={cn(
                      "flex items-center gap-2 py-1.5 border-t border-border/40",
                      idx === 0 && "border-t-0",
                    )}
                  >
                    <span className="text-[0.6765rem] text-muted-foreground tabular-nums w-4 shrink-0">
                      {idx + 1}
                    </span>
                    {linkable ? (
                      <Link
                        to={`/stocks/${encodeURIComponent(row.ticker)}`}
                        className="hover:underline shrink-0"
                      >
                        {TickerNode}
                      </Link>
                    ) : (
                      <span className="shrink-0">{TickerNode}</span>
                    )}
                    <span
                      className="text-xs text-muted-foreground truncate flex-1 min-w-0"
                      title={row.company_name ?? ""}
                    >
                      {row.company_name ?? "—"}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-xs tabular-nums">
                      <span className="font-bold text-emerald-800 dark:text-emerald-300">{row.holder_count}</span>
                      <span className="ml-0.5 text-muted-foreground">fondi</span>
                      <span className="ml-2 text-muted-foreground">{fmtBig(row.total_value_usd)}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className="flex-1 grid place-items-center text-sm text-muted-foreground">
            Nessun dato — esegui il seed dei portafogli.
          </div>
        )}
        </div>
      </CardContent>
    </Card>
  );
}
