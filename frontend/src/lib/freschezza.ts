/* ─── Quanto e' fresco un prezzo: una regola sola (FA-225) ─────────────────
 *
 * Il server serve, quando non puo' fare di meglio, l'ultima quotazione che ha:
 * la home la mostrava come di adesso, percentuale colorata compresa. Si guarda
 * la DATA e non il solo stato «STALE»: la chiusura di oggi di Hong Kong o
 * Tokyo, ripescata dalla copia salvata, resta buona. */

export type Freschezza = "viva" | "chiusura" | "vecchia";

export interface QuotazioneDatata {
  price?: number | null;
  market_state?: string | null;
  as_of_date?: string | null;
  error?: string | null;
}

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const ferialePrima = (giorno: Date) => {
  const d = new Date(giorno);
  do d.setDate(d.getDate() - 1);
  while (d.getDay() === 0 || d.getDay() === 6);
  return d;
};

/** La seduta piu' vecchia che puo' ancora essere «l'ultima»: DUE giorni feriali
 *  indietro. Le festivita' non si conoscono, e con uno solo il sabato dopo
 *  Capodanno o il Venerdi' Santo la chiusura buona diventava «vecchia». Che una
 *  quotazione non sia piu' vecchia dell'ultima barra lo garantisce il server. */
export function sedutaPiuVecchiaBuona(oggi: Date = new Date()): string {
  return iso(ferialePrima(ferialePrima(oggi)));
}

export function freschezza(q: QuotazioneDatata | null | undefined, oggi: Date = new Date()): Freschezza {
  if (!q || q.error || q.price == null) return "vecchia";
  if (q.market_state === "OPEN" || q.market_state === "PRE") return "viva";
  if (!q.as_of_date) return q.market_state === "STALE" ? "vecchia" : "chiusura";
  return q.as_of_date >= sedutaPiuVecchiaBuona(oggi) ? "chiusura" : "vecchia";
}

/** «21/12», la data di un prezzo vecchio; `null` se non la si conosce. */
export function giornoDelPrezzo(q: QuotazioneDatata): string | null {
  const d = q.as_of_date;
  return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : null;
}
