/* Le durate delle candele: il selettore e i messaggi le chiamano allo stesso modo. */
/* C-43: «5m» erano cinque minuti e «1m» un mese, con la stessa lettera, e
 * l'avviso della pagina diceva «1G», un'etichetta che qui non esisteva. Ora i
 * minuti si scrivono «min», giorno, settimana e mese con le iniziali italiane.
 * Le chiavi (URL, API) restano quelle. */
export const DURATE = [
  { key: "5m",  label: "5min", nome: "candele da 5 minuti" },
  { key: "30m", label: "30min", nome: "candele da 30 minuti" },
  { key: "1h",  label: "1h", nome: "candele da un'ora" },
  { key: "1d",  label: "1G", nome: "candele giornaliere" },
  { key: "1w",  label: "1S", nome: "candele settimanali" },
  { key: "1m",  label: "1M", nome: "candele mensili" },
  // "All" removed: it duplicated "1m" (same monthly bars, differing
  // only in default zoom) and cluttered the selector. Legacy ?range=all
  // links still resolve server-side → monthly.
];

export function etichettaDurata(range: string): string {
  return DURATE.find((d) => d.key === range)?.label ?? range;
}
