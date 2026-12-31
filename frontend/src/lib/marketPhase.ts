import type { MarketPhase } from "@/components/dashboard/MarketStateBadge";
/* Derivazione della fase di mercato, estratta dal badge che la mostra */

export function deriveMarketPhase(
  states: (string | null | undefined)[],
): MarketPhase {
  if (states.some((s) => s === "OPEN")) return "open";
  if (states.some((s) => s === "PRE")) return "pre";
  // `every`, not `some`: one un-refreshed ticker in a 50-name card must not
  // label the whole card stale — that overstates the problem. A single-quote
  // badge (StockHeader) has one state, so every === some there anyway.
  if (states.length > 0 && states.every((s) => s === "STALE")) return "stale";
  return "closed";
}

/** Dopo quanto senza risposte buone un prezzo «dal vivo» e' fermo: sei giri
 *  da 15 secondi (FA-225). */
export const FERMO_DOPO_S = 90;

/** `aggiornatoA` e' il `dataUpdatedAt` di React Query, cioe' l'orologio di
 *  questo dispositivo: un telefono con l'ora sfasata non sbaglia. Senza una
 *  risposta buona (0) non si dice niente. */
export function eFermo(aggiornatoA: number | undefined, ora: number, sogliaS = FERMO_DOPO_S): boolean {
  return !!aggiornatoA && ora - aggiornatoA > sogliaS * 1000;
}

/** La fase da dichiarare: col server che tace, «aperto» e «pre» diventano
 *  «fermo». A mercato chiuso il prezzo non doveva muoversi. */
export function faseMostrata(fase: MarketPhase, aggiornatoA: number | undefined, ora: number): MarketPhase {
  return (fase === "open" || fase === "pre") && eFermo(aggiornatoA, ora) ? "stale" : fase;
}

/** «15:46», l'ora dell'ultima risposta buona. */
export function oraBreve(istante: number): string {
  return new Date(istante).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
}
