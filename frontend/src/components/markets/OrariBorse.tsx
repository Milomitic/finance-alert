import { useQuery } from "@tanstack/react-query";
import { CalendarX2 } from "lucide-react";

import { api } from "@/api/client";
import { useNowTick } from "@/hooks/useNowTick";
import { type Fase, NOME_FASE, prossimoCambio } from "@/lib/sessioni";
import { cn } from "@/lib/utils";

/* ─── Gli orari delle borse (FA-191, rivista 2026-12-03) ──────────────────
 *
 * Una tessera per borsa: la fase in un'etichetta colorata, il conto alla
 * rovescia in evidenza, e sotto le chiusure dei prossimi trenta giorni (feste
 * e mezze giornate) dove il calendario dell'app le ha — oggi New York, FA-205.
 * Per le altre borse non si scrive niente: la riga vuota non afferma che non
 * ci siano feste. */

export interface Chiusura {
  data: string;
  tipo: "festa" | "anticipata" | string;
  chiude_alle: string | null;
}

export interface Borsa {
  regione: string;
  nome: string;
  fase: Fase;
  fino_alle: string | null;
  prossima_fase: string | null;
  dalle: string | null;
  festivita_note: boolean;
  prossime_chiusure: Chiusura[];
}

export interface Sessioni {
  adesso: string;
  borse: Borsa[];
}

const PUNTO: Record<Fase, string> = {
  seduta: "bg-emerald-500",
  pre: "bg-amber-500",
  after: "bg-amber-500",
  chiusa: "bg-muted-foreground/40",
};

const ETICHETTA: Record<Fase, string> = {
  seduta: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  pre: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  after: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  chiusa: "bg-muted text-muted-foreground",
};

const GIORNO = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** «gio 24 dic» dalla data AAAA-MM-GG, senza passare dal fuso locale. */
function giorno(d: string): string {
  return GIORNO.format(new Date(`${d}T12:00:00Z`));
}

export function OrariBorse() {
  const adesso = useNowTick(30_000);
  const q = useQuery({
    queryKey: ["markets", "sessioni"],
    queryFn: ({ signal }) => api<Sessioni>("/api/markets/sessioni", { signal }),
    // Ogni minuto: il conto alla rovescia si aggiorna da solo, il server
    // dice quando una fase e' finita davvero.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  if (!q.data) return <div className="h-[4.5rem]" aria-hidden />;
  return (
    <section aria-label="Orari delle borse">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {q.data.borse.map((b) => {
          const cambio = prossimoCambio(b, adesso);
          const chiusure = (b.prossime_chiusure ?? []).slice(0, 2);
          return (
            <li key={b.regione} className="min-w-0 rounded-lg border bg-muted/20 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", PUNTO[b.fase])} aria-hidden />
                  <span className="truncate text-sm font-semibold">{b.nome}</span>
                </span>
                <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-[0.6875rem] font-medium", ETICHETTA[b.fase])}>
                  {NOME_FASE[b.fase]}
                </span>
              </div>
              {cambio && <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">{cambio}</p>}
              {chiusure.length > 0 && (
                <ul className="mt-1 space-y-0.5 border-t pt-1 text-[0.6875rem] text-muted-foreground">
                  {chiusure.map((c) => (
                    <li key={c.data} className="flex items-center gap-1">
                      <CalendarX2 className="h-3 w-3 shrink-0" aria-hidden />
                      <span className="tabular-nums">{giorno(c.data)}</span>
                      <span>· {c.tipo === "festa" ? "chiusa per festa" : `chiude alle ${c.chiude_alle}`}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
