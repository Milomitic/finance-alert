import { scores } from "@/api/scores";
import { Card, CardContent } from "@/components/ui/card";
import { CardErrorOverlay } from "@/components/stock/CardErrorOverlay";
import { CardRefreshButton } from "@/components/stock/CardRefreshButton";
import { CardUpdatedAt } from "@/components/stock/CardUpdatedAt";
import { useCardRefresh } from "@/hooks/useCardRefresh";
import { useStockTechnical } from "@/hooks/useStockTechnical";
import {
  BARRA_PUNTEGGIO, ETICHETTA_PUNTEGGIO, FONDO_PUNTEGGIO, RIGA_PUNTEGGIO, VALORE_PUNTEGGIO,
} from "@/lib/rigaPunteggio";
import { scoreBgColor, scoreColor } from "@/lib/scoreMeta";
import { CONFIDENZA_BASSA } from "@/lib/confidenza";
import { cn } from "@/lib/utils";
import { QueryError } from "@/components/ui/query-error";

const DIMS: { key: "trend" | "momentum" | "structure" | "volume" | "rel_strength"; label: string }[] = [
  { key: "trend", label: "Trend" },
  { key: "momentum", label: "Momentum" },
  { key: "structure", label: "Struttura" },
  { key: "volume", label: "Volume" },
  { key: "rel_strength", label: "Forza relativa" },
];

const POSTURE_CLS: Record<string, string> = {
  Forte: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
  Neutro: "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
  Debole: "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
};

/** Continuous technical evaluation card (composite + dimensions + posture),
 *  the technical twin of StockScoreCard. */
export function StockTechnicalCard({ ticker }: { ticker: string | undefined }) {
  const { data, isLoading, isError, error, isFetching, refetch, noScoreYet } = useStockTechnical(ticker);
  const { refresh, isRefreshing, refreshError } = useCardRefresh({
    queryKey: ["stock-technical", ticker],
    mutationFn: () => scores.recomputeTechnicalForStock(ticker!),
  });
  return (
    /* Altezza minima comune a caricamento e contenuto: vedi StockScoreCard. */
    <Card className="min-h-[15.75rem]">
      <CardContent className="p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold">
            Valutazione tecnica
          </span>
          <div className="flex items-center gap-2">
            {data && (
              <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[0.7059rem] font-semibold", POSTURE_CLS[data.posture] ?? "bg-muted text-muted-foreground")}>
                {data.posture}
              </span>
            )}
            <CardUpdatedAt updatedAt={data?.computed_at} />
            <CardRefreshButton
              onClick={refresh}
              busy={isRefreshing}
              title="Ricalcola score tecnico"
            />
          </div>
        </div>
        {refreshError ? (
          <CardErrorOverlay
            error={refreshError}
            onRetry={refresh}
            retrying={isRefreshing}
          />
        ) : isLoading ? (
          /* ⚠️ La STESSA struttura del contenuto, con i valori a «—»: una
              riga «Caricamento...» alta 16px diventava una scheda di ~180px
              all'arrivo dei dati, e la riga in alto della pagina si allungava
              con lei — CLS 0,389 nel gate di CI il 2026-11-03, dove il
              punteggio arriva dopo il primo disegno. */
          <div aria-busy="true" aria-label="Caricamento della valutazione tecnica">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold tabular-nums text-muted-foreground/50">—</span>
              <span className="text-xs text-muted-foreground">/ 100</span>
            </div>
            <div className="text-[0.7059rem]" aria-hidden>{" "}</div>
            <div className="mt-2.5 space-y-0.5">
              {DIMS.map((d) => (
                <div key={d.key} className={RIGA_PUNTEGGIO}>
                  <span className={ETICHETTA_PUNTEGGIO}>{d.label}</span>
                  <div className={cn(FONDO_PUNTEGGIO, "animate-pulse")} />
                  <span className={cn(VALORE_PUNTEGGIO, "text-muted-foreground")}>—</span>
                </div>
              ))}
            </div>
          </div>
        ) : isError ? (
          <QueryError message="del punteggio tecnico" errore={error} onRetry={refetch} isRetrying={isFetching} />
        ) : noScoreYet || !data ? (
          <div className="text-xs text-muted-foreground italic">Punteggio tecnico non ancora calcolato.</div>
        ) : (
          <>
            <div>
              <div className="flex items-baseline gap-2">
                <span className={cn("text-3xl font-bold tabular-nums", scoreColor(data.composite))}>
                  {data.composite.toFixed(0)}
                </span>
                <span className="text-xs text-muted-foreground">/ 100</span>
                {/* La confidenza dell'ultimo segnale si mostra solo quando e'
                    BASSA (sotto il 50%): e' un avvertimento, e un 95% accanto
                    a ogni punteggio era rumore che nessuno leggeva. Stessa
                    regola della scheda Stock Score. */}
                {data.signals != null && data.signals < CONFIDENZA_BASSA && (
                  <span
                    className="ml-auto self-center text-[0.7059rem] text-muted-foreground"
                    title="Confidenza dell'ultimo segnale emesso su questo titolo: sotto il 50% va letto con cautela"
                  >
                    Confidenza{" "}
                    <span className="font-semibold text-foreground/80">
                      {data.signals.toFixed(0)}%
                    </span>
                  </span>
                )}
              </div>
              {/* Rango di SETTORE, sotto il punteggio. Non c'e' un rango
                  d'universo perche' la "Forza relativa" qui sotto e' gia'
                  misurata su tutto il catalogo: sarebbe il percentile di un
                  percentile. Questo dice un'altra cosa — un titolo puo' essere
                  anonimo nell'universo e il piu' forte di un settore debole.
                  Con un solo pari non e' una classifica e non la si mostra. */}
              {/* La riga c'e' sempre, vuota senza un confronto: comparire dopo
                  sposterebbe di una riga tutto cio' che sta sotto. */}
              {!(data.sector_rank != null && data.sector_peers != null && data.sector_peers > 1) && (
                <div className="text-[0.7059rem]" aria-hidden>{" "}</div>
              )}
              {data.sector_rank != null &&
                data.sector_peers != null &&
                data.sector_peers > 1 && (
                  <div
                    className="text-[0.7059rem] text-muted-foreground"
                    title={`Posizione del composito tecnico fra i ${data.sector_peers} titoli del settore con un punteggio calcolato (1 = il più forte). La Forza relativa qui sotto è invece misurata sull'intero catalogo.`}
                  >
                    <span className="font-semibold text-foreground/80 tabular-nums">
                      {data.sector_rank}ª
                    </span>{" "}
                    su {data.sector_peers} nel settore
                  </div>
                )}
            </div>
            {/* Stessa forma dei pilastri della scheda Stock Score
                (`lib/rigaPunteggio`): due schede affiancate con la stessa
                scala 0-100 la devono dire allo stesso modo. */}
            <div className="space-y-0.5">
              {DIMS.map((d) => {
                const v = data[d.key];
                const pct = v != null ? Math.max(0, Math.min(100, v)) : 0;
                return (
                  <div key={d.key} className={RIGA_PUNTEGGIO}>
                    <span className={ETICHETTA_PUNTEGGIO}>{d.label}</span>
                    <div className={FONDO_PUNTEGGIO}>
                      <div
                        className={cn(BARRA_PUNTEGGIO, v != null ? scoreBgColor(v) : "bg-muted")}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className={cn(VALORE_PUNTEGGIO, v != null ? scoreColor(v) : "text-muted-foreground")}>
                      {v != null ? v.toFixed(0) : "—"}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
