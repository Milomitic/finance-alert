/* FA-200: il contatore delle varianti, il presidio contro la ricerca del
 * rumore. Chi prova sette soglie sulla stessa domanda deve sapere che una su
 * tre uscirebbe «diversa dalla base» per caso. La probabilita' la calcola il
 * server (`studio_tentativi_service`), qui si decide solo come dirla. */

/** La chiave di react-query degli studi salvati: chi salva la invalida. */
export const CHIAVE_SALVATI = ["studio", "salvati"] as const;

export type ConteggioVarianti = {
  simbolo: string;
  varianti: number;
  giorni: number;
  /** 1 − 0,95ⁿ, approssimazione per prove indipendenti. */
  probabilita_falso: number;
};

/** Due domande sono la stessa se i loro parametri d'URL coincidono, in
 *  qualunque ordine: serve a non salvare due volte lo stesso studio. */
export function stessaDomanda(a: Record<string, string>, b: URLSearchParams): boolean {
  const ordina = (e: [string, string][]) => JSON.stringify([...e].sort(([x], [y]) => x.localeCompare(y)));
  return ordina(Object.entries(a)) === ordina([...b.entries()]);
}

/** La frase sotto il verdetto, o null sotto le due varianti. */
export function fraseVarianti(c: ConteggioVarianti): string | null {
  if (c.varianti < 2) return null;
  const pct = Math.round(c.probabilita_falso * 100);
  return `Hai provato ${c.varianti} varianti di questa domanda su ${c.simbolo} in ${c.giorni} giorni. ` +
    `Con ${c.varianti} tentativi, la probabilità che almeno uno esca «diverso dalla base» per puro caso è circa ${pct}%.`;
}

/** FA-202: «Dopo un segnale» non ha un caso base, quindi la frase di FA-200
 *  (con 1 − 0,95ⁿ, «diverso dalla base») direbbe una cosa che qui non esiste. */
export function fraseVariantiSegnali(c: Pick<ConteggioVarianti, "simbolo" | "varianti" | "giorni">): string | null {
  if (c.varianti < 2) return null;
  return `Hai guardato ${c.varianti} combinazioni di detector e verso su ${c.simbolo} in ${c.giorni} giorni: ` +
    `la migliore di ${c.varianti} è scelta dopo aver visto i numeri.`;
}

/** FA-215: il legame col mercato non ha ne' una base ne' un verdetto: si dice
 *  quante combinazioni sono state guardate, senza probabilita'. */
export function fraseVariantiLegame(c: Pick<ConteggioVarianti, "simbolo" | "varianti" | "giorni">): string | null {
  if (c.varianti < 2) return null;
  return `Hai guardato ${c.varianti} combinazioni di riferimento e finestra su ${c.simbolo} in ${c.giorni} giorni: ` +
    `il numero che colpisce di più è scelto dopo averli visti.`;
}
