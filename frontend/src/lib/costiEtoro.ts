/** Il costo vero di un piano su eToro (FA-126), da un preventivo eToro.
 *
 *  Il preventivo dice quanto costa APRIRE (commissione, ricarico, spread) e
 *  quanto costa una NOTTE (overnight). Quante notti dipende dalla tenuta
 *  attesa del piano: «Breve», «Medio», «Lungo», che `tradePlaybook` dichiara
 *  come «qualche giorno - 2 settimane», «2 - 6 settimane», «1 - 3 mesi». Qui
 *  si prende il MEZZO di ciascuna fascia, e lo si dice a schermo: e' una
 *  stima della durata, non una misura. */

/** Sedute di mercato al centro della tenuta attesa dichiarata. */
export const SEDUTE_TENUTA: Record<string, number> = { Breve: 7, Medio: 20, Lungo: 45 };

/** Le notti di calendario in N sedute: 5 sedute sono 7 notti. */
export function notti(sedute: number): number {
  return Math.round((sedute * 7) / 5);
}

/** Le leve fra cui si sceglie a schermo. */
export const LEVE = [1, 2, 5, 10] as const;

/** Oltre questa quota del margine lo stop non e' piu' una perdita a cui
 *  arrivare: prudente, perche' i costi si aggiungono (FA-228). */
const MARGINE_MASSIMO_PCT = 90;

export interface StimaCosti {
  apertura: number | null;
  detenzione: number | null;
  totale: number | null;
  notti: number;
  /** Il totale in % del margine investito. */
  pctMargine: number | null;
  /** Il totale in unita' di R: il rischio e' margine x leva x distanza dello stop. */
  inR: number | null;
  /** Quanto del margine si perde se scatta lo stop. */
  stopPctMargine: number;
  /** Lo stop vale oltre il 90% del margine: il margine puo' finire prima. */
  marginePoco: boolean;
  /** La leva piu' alta fra quelle offerte che sta entro il 90%. */
  levaMassima: number | null;
}

export function stimaCosti(p: {
  aperturaUsd: number | null;
  notteUsd: number | null;
  tenuta: string;
  importo: number;
  leva: number;
  stopPct: number;
}): StimaCosti {
  const n = notti(SEDUTE_TENUTA[p.tenuta] ?? SEDUTE_TENUTA.Medio);
  const detenzione = p.notteUsd == null ? null : p.notteUsd * n;
  const totale = p.aperturaUsd == null || detenzione == null ? null : p.aperturaUsd + detenzione;
  const rischio = p.importo * p.leva * (p.stopPct / 100);
  const marginePoco = p.stopPct * p.leva > MARGINE_MASSIMO_PCT;
  const levaMassima = LEVE.filter((l) => p.stopPct * l <= MARGINE_MASSIMO_PCT).at(-1) ?? null;
  return {
    apertura: p.aperturaUsd,
    detenzione,
    totale,
    notti: n,
    pctMargine: totale == null || p.importo <= 0 ? null : (totale / p.importo) * 100,
    // Oltre il margine il rischio vero non e' quello del nozionale: niente R.
    inR: totale == null || rischio <= 0 || marginePoco ? null : totale / rischio,
    stopPctMargine: -p.stopPct * p.leva,
    marginePoco,
    levaMassima,
  };
}
