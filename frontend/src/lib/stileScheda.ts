/* La cornice delle schede della home, uguale per tutte (2026-12-01).
 *
 * Il modello e' «Sui tuoi titoli»: il titolo della scheda senza fascia
 * colorata e senza bordo sotto, le colonne e le sezioni interne con
 * un'intestazione in maiuscoletto piccolo, preceduta dall'icona. Prima ogni
 * scheda aveva la sua: fasce grigie, fasce verdi e rosse, etichette da 10, 11
 * e 14px, tre spaziature di lettera diverse.
 *
 * ⚠️ Stringhe intere: il purger di Tailwind legge solo letterali. */

/** Il contenitore del titolo di una scheda a `p-0` (quelle con le liste che
 *  scorrono fino al bordo). Alto quanto la vecchia fascia, un pixel meno. */
export const TESTATA_SCHEDA = "shrink-0 px-3 pt-3 pb-1";

/** L'intestazione di una colonna o di una sezione dentro la scheda. */
export const TESTATA_COLONNA =
  "flex shrink-0 items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground";

/** L'icona accanto a `TESTATA_COLONNA`. */
export const ICONA_COLONNA = "h-3.5 w-3.5 shrink-0";

/** Il pulsante «Comprimi» / «Espandi» di una scheda. */
export const PULSANTE_COMPRIMI =
  "inline-flex h-6 shrink-0 items-center gap-0.5 rounded-md px-1.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground";

/** La scelta «compatta» di una scheda, ricordata nel browser. La legge anche
 *  lo scheletro, cosi' il posto tenuto mentre arrivano i dati ha gia'
 *  l'altezza giusta e la home non salta (gate CLS). */
export function compattaSalvata(chiave: string): boolean {
  try {
    return localStorage.getItem(chiave) === "1";
  } catch {
    return false;
  }
}

export function salvaCompatta(chiave: string, v: boolean): void {
  try {
    localStorage.setItem(chiave, v ? "1" : "0");
  } catch {
    /* storage bloccato: la scelta vale per questa visita */
  }
}
