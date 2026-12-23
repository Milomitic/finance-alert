import { useQuery } from "@tanstack/react-query";

import { type Sensibilita, studio } from "@/api/studio";
import { Titolo } from "@/components/studio/parti";
import { QueryError } from "@/components/ui/query-error";
import { pct, sogliaInFrase } from "@/lib/studio";
import { cn } from "@/lib/utils";

/* ─── Sensibilita' alla soglia e all'orizzonte (F2, 2026-12-03) ───────────
 *
 * Lo stesso studio su soglie e orizzonti vicini. Un risultato che c'e' a −10%
 * e sparisce a −8% e −12% e' una scelta dei parametri, non un fatto, e senza
 * la griglia chi cerca la soglia «che funziona» la trova sempre. Le celle
 * sono una famiglia di confronti: colorate solo quelle che reggono alla
 * correzione di Benjamini-Hochberg su tutte (lo decide il server). */

export function GrigliaSensibilita({ simbolo, sedute, soglia, orizzonte, netto, su }: {
  simbolo: string; sedute: number; soglia: number; orizzonte: number; netto?: string;
  /** FA-203: «rapporto» quando la condizione sta sul rapporto con `netto`. */
  su?: "rapporto";
}) {
  const q = useQuery<Sensibilita>({
    queryKey: ["studio", "sensibilita", simbolo, sedute, soglia, netto ?? "", su ?? ""],
    queryFn: ({ signal }) => studio.sensibilita({ simbolo, sedute, soglia_pct: soglia, netto, su }, signal),
    staleTime: 10 * 60_000,
  });
  return (
    <section className="space-y-2" aria-label="Sensibilità alla soglia e all'orizzonte">
      <Titolo>Sensibilità alla soglia e all&apos;orizzonte</Titolo>
      {q.isError ? (
        <QueryError message="della sensibilità" errore={q.error} onRetry={q.refetch} isRetrying={q.isFetching} />
      ) : !q.data ? (
        <div className="h-40 animate-pulse rounded-md bg-muted/40" aria-hidden />
      ) : (
        <Tabella r={q.data} soglia={soglia} orizzonte={orizzonte} sedute={sedute} />
      )}
    </section>
  );
}

function Tabella({ r, soglia, orizzonte, sedute }: { r: Sensibilita; soglia: number; orizzonte: number; sedute: number }) {
  const cella = (sg: number, h: number) => r.celle.find((c) => c.soglia_pct === sg && c.orizzonte === h);
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] border-separate border-spacing-1 text-sm tabular-nums">
          <caption className="sr-only">
            Differenza dalla base del rendimento mediano dopo il movimento, per soglia e per orizzonte
          </caption>
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="text-left font-medium">Mossa in {sedute} sedute</th>
              {r.orizzonti.map((h) => (
                <th key={h} scope="col" className="text-center font-medium">a {h} sedute</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.soglie.map((sg) => (
              <tr key={sg}>
                <th scope="row" className="whitespace-nowrap pr-2 text-left text-xs font-medium text-muted-foreground">
                  {sogliaInFrase(sg)}
                </th>
                {r.orizzonti.map((h) => {
                  const c = cella(sg, h);
                  const corrente = sg === soglia && h === orizzonte;
                  const scarso = !c || c.verdetto === "non_concludente";
                  return (
                    <td key={h}
                      aria-current={corrente ? "true" : undefined}
                      className={cn(
                        "rounded-md border px-2 py-1.5 text-center",
                        c?.significativo && (c.differenza ?? 0) > 0 && "border-emerald-500/40 bg-emerald-500/15",
                        c?.significativo && (c.differenza ?? 0) < 0 && "border-rose-500/40 bg-rose-500/15",
                        !c?.significativo && "bg-muted/20",
                        corrente && "ring-2 ring-primary",
                      )}>
                      <div className={cn("font-semibold", scarso && "text-muted-foreground")}>
                        {c ? pct(c.differenza, 1) : "—"}
                      </div>
                      <div className="text-xs text-muted-foreground">{c ? `${c.finestre} fin.` : ""}</div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Ogni cella: differenza della media dalla base e finestre indipendenti; in grigio quelle non concludenti (meno di 20 finestre).
        Colorate solo le celle che reggono alla correzione per {r.confronti} confronti: {r.sopravvissuti} su {r.confronti}.
        Il riquadro è la domanda che hai fatto.
      </p>
    </div>
  );
}
