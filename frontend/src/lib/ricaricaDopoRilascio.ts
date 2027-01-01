/* Dopo un rilascio, una scheda aperta col bundle VECCHIO ricarica da sola.
 *
 * Le pagine sono tutte `lazy()`, e ogni rilascio cambia i nomi dei chunk. Una
 * scheda aperta prima — la PWA sul telefono, ripresa dal background, e' il
 * caso tipico — continua a chiedere i nomi vecchi, il server risponde 404 e la
 * pagina mostra «Questa pagina ha avuto un problema: Failed to fetch dynamically imported
 * module». Navigare altrove non aiuta: anche le altre pagine chiedono chunk del
 * bundle vecchio. Misurato in produzione il 2026-09-28 alle 16:02: 46 chunk in
 * 404, e una ricarica a mano 2,5 secondi dopo.
 *
 * ⚠️ `sw.js` e' network-first e dice di evitare «the stale-hashed-bundle
 * trap»: vale per le NAVIGAZIONI, non per il JavaScript gia' in memoria.
 *
 * Vite emette `vite:preloadError` quando fallisce un import dinamico (anche
 * l'import vero, non solo il precaricamento: `e().catch(i)` nel suo helper).
 *
 * ⚠️ La guardia e' la parte che conta. Se il chunk manca DAVVERO — un server
 * rotto, non un rilascio — una ricarica incondizionata girerebbe per sempre.
 * Se ne concede UNA per finestra; la seconda lascia l'errore all'ErrorBoundary,
 * cioe' al comportamento di prima. Senza uno storage usabile non si ricarica
 * affatto, per la stessa ragione: non si saprebbe di averlo gia' fatto. */

export const CHIAVE = "ricarica-dopo-rilascio";
/** Quando la ricarica e' stata ridata l'ultima volta (`riarmaRicarica`). */
export const CHIAVE_RIARMO = "ricarica-riarmata";

/** Largo di proposito: una pagina che impiega piu' della finestra a caricarsi
 *  e a fallire ricaricherebbe in ciclo, una volta per giro. */
export const FINESTRA_MS = 60_000;

export interface Ambiente {
  storage: Pick<Storage, "getItem" | "setItem"> | null;
  ricarica: () => void;
  ora: () => number;
}

/** Ricarica se non l'ha gia' fatto nella finestra. Rende true se ha ricaricato. */
export function ricaricaSeServe({ storage, ricarica, ora }: Ambiente): boolean {
  if (!storage) return false;
  try {
    const adesso = ora();
    const prima = Number(storage.getItem(CHIAVE));
    if (prima > 0 && adesso - prima < FINESTRA_MS) return false;
    storage.setItem(CHIAVE, String(adesso));
  } catch {
    return false;
  }
  ricarica();
  return true;
}

/** Ridà la ricarica: il server era giu' ed e' tornato. Quella spesa mentre non
 *  rispondeva non poteva trovare la versione nuova, e adesso i chunk vecchi
 *  danno 404: senza, la pagina resterebbe su «Questa pagina ha avuto un problema».
 *
 *  ⚠️ Anche questa si concede UNA volta per finestra. Con un chunk che manca
 *  davvero e la verifica della sessione che cade al primo tentativo di ogni
 *  caricamento, senza tetto la pagina ricaricava ogni cinque secondi. */
export function riarmaRicarica(win: Window = window, ora: () => number = Date.now): void {
  try {
    const storage = sessione(win);
    if (!storage?.getItem(CHIAVE)) return;
    const adesso = ora();
    const prima = Number(storage.getItem(CHIAVE_RIARMO));
    if (prima > 0 && adesso - prima < FINESTRA_MS) return;
    storage.setItem(CHIAVE_RIARMO, String(adesso));
    storage.removeItem(CHIAVE);
  } catch {
    /* storage bloccato: senza guardia non si ricaricava comunque */
  }
}

function sessione(win: Window): Storage | null {
  try {
    // Leggere `sessionStorage` puo' gia' lanciare, con i dati del sito bloccati.
    return win.sessionStorage;
  } catch {
    return null;
  }
}

export function installaRicaricaDopoRilascio(win: Window = window): void {
  win.addEventListener("vite:preloadError", () => {
    ricaricaSeServe({ storage: sessione(win), ricarica: () => win.location.reload(), ora: Date.now });
  });
}
