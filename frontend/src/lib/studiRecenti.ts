/* ─── Gli ultimi studi aperti (2026-12-03) ────────────────────────────────
 *
 * Lo stato di uno studio vive tutto nell'URL, quindi un recente e' solo la
 * sua query e la frase che la riassume. Nel browser, non sul server: e' una
 * scorciatoia, non un archivio. Un browser che blocca i dati del sito rende
 * una lista vuota invece di un errore. */

const CHIAVE = "studio.recenti";
export const MAX_RECENTI = 8;

export type StudioRecente = { query: string; testo: string };

export function studiRecenti(): StudioRecente[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x?.query === "string" && typeof x?.testo === "string") : [];
  } catch {
    return [];
  }
}

/** In testa, senza doppioni, al massimo `MAX_RECENTI`. Puro. */
export function unisci(r: StudioRecente, lista: StudioRecente[]): StudioRecente[] {
  return [r, ...lista.filter((x) => x.query !== r.query)].slice(0, MAX_RECENTI);
}

/** Scrive `r` in testa alla lista salvata e rende la lista nuova. */
export function ricordaStudio(r: StudioRecente): StudioRecente[] {
  const lista = unisci(r, studiRecenti());
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(lista));
  } catch {
    // Dati del sito bloccati: la lista vale per questa vista e basta.
  }
  return lista;
}
