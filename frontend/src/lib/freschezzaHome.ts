/* ─── L'eta' massima dei dati della home (FA-179, fase A) ──────────────────
 *
 * La home non mostra un numero piu' vecchio della sua eta' massima: al suo
 * posto lo scheletro, finche' arriva quello nuovo. Prima una scheda ripresa
 * dopo giorni mostrava i dati di allora per 15 secondi. Le eta' sono una
 * scelta dichiarata, non il caso del timer. */

export interface QueryCritica {
  chiave: readonly unknown[];
  etaMassimaMs: number;
}

export const QUERY_CRITICHE_HOME: readonly QueryCritica[] = [
  // Prezzi e mercato si muovono di minuto in minuto.
  { chiave: ["live-assets"], etaMassimaMs: 2 * 60_000 },
  { chiave: ["etoro", "vivo"], etaMassimaMs: 2 * 60_000 },
  // Riepilogo e mercato derivano dalle scansioni: cambiano di ora in ora.
  { chiave: ["dashboard", "summary"], etaMassimaMs: 15 * 60_000 },
  { chiave: ["dashboard", "market-summary"], etaMassimaMs: 15 * 60_000 },
];

type Stato = (chiave: readonly unknown[]) =>
  | { dataUpdatedAt: number; errorUpdatedAt?: number; data?: unknown; fetchStatus?: string }
  | undefined;

/** Fra le query oltre l'eta': `trattenute` (scheletro, si aspetta) e `ferme`
 *  (niente rete, o richiesta che tace: si mostra il dato con la sua ora). */
export function dividiScadute(
  stato: Stato,
  ora: number,
  inRete: boolean,
  appese: Readonly<Record<string, number>>,
  critiche: readonly QueryCritica[] = QUERY_CRITICHE_HOME,
): { trattenute: QueryCritica[]; ferme: QueryCritica[] } {
  const perEta = queryScadute((k) => {
    const s = stato(k);
    return s && { ...s, fetchStatus: undefined, errorUpdatedAt: undefined };
  }, ora, critiche);
  const ferma = (c: QueryCritica) => {
    const s = stato(c.chiave);
    // Gia' fallita: non trattiene, ma il dato resta vecchio e va detto.
    const fallita = (s?.errorUpdatedAt ?? 0) > (s?.dataUpdatedAt ?? 0);
    return !inRete || fallita || s?.fetchStatus === "paused"
      || appese[JSON.stringify(c.chiave)] === s?.dataUpdatedAt;
  };
  return { trattenute: perEta.filter((c) => !ferma(c)), ferme: perEta.filter(ferma) };
}

/** Le query critiche il cui dato esiste ma e' oltre l'eta' massima. Un dato
 *  ASSENTE non e' «vecchio»: lo gestisce il caricamento normale. E una query
 *  il cui ultimo tentativo e' FALLITO dopo quel dato non trattiene la pagina:
 *  lo scheletro resterebbe per sempre, mentre la scheda sa dire il guasto. */
export function queryScadute(
  stato: Stato,
  ora: number,
  critiche: readonly QueryCritica[] = QUERY_CRITICHE_HOME,
): QueryCritica[] {
  return critiche.filter((c) => {
    const s = stato(c.chiave);
    if (s == null || s.data === undefined || s.dataUpdatedAt <= 0) return false;
    if ((s.errorUpdatedAt ?? 0) > s.dataUpdatedAt) return false;
    // In pausa (senza rete) non fallira' mai: aspettarla non finisce (FA-249).
    if (s.fetchStatus === "paused") return false;
    return ora - s.dataUpdatedAt > c.etaMassimaMs;
  });
}
