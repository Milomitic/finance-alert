import { onlineManager, useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useMisuraFreschezza } from "@/hooks/useMisuraFreschezza";
import { useNowTick } from "@/hooks/useNowTick";
import { dividiScadute } from "@/lib/freschezzaHome";
import { Ferme, Scadute } from "@/lib/scadute";

/** Quanto puo' tacere una richiesta prima di non trattenere piu' la pagina. */
const ATTESA_MASSIMA_MS = 8_000;

/** L'orologio, letto fuori dal componente (`react-hooks/purity`). */
const adesso = () => Date.now();

/** FA-179, fase A: la home non mostra dati oltre la loro eta' massima. Se
 *  una query critica e' scaduta (la scheda e' rimasta aperta giorni, il
 *  computer ha dormito) si vede lo scheletro e la si richiede subito, invece
 *  di mostrare i numeri di allora finche' non riparte il suo timer.
 *
 *  FA-249: senza rete, o se la richiesta tace da 8 secondi, i dati di prima
 *  tornano a schermo CON LA LORO ORA: uno scheletro che non finisce mai non
 *  dice niente.
 *
 *  ⚠️ `refetchQueries`, non `invalidateQueries`: di chi e' coperto dallo
 *  scheletro puo' non restare nessun osservatore attivo. */
export function CancelloFreschezza({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  // FA-179, fase D: quanto ci mette la home ad avere i dati freschi.
  useMisuraFreschezza();
  // Si rivaluta col tempo e a ogni richiesta che parte o arriva.
  const ora = useNowTick(15_000);
  useIsFetching();
  const inRete = useSyncExternalStore(
    (avvisa) => onlineManager.subscribe(avvisa),
    () => onlineManager.isOnline(),
  );
  // chiave → dato che si aveva quando la richiesta ha superato l'attesa: con un
  // dato nuovo la chiave torna a contare da capo.
  const [appese, setAppese] = useState<Record<string, number>>({});
  const { trattenute, ferme } = dividiScadute((k) => qc.getQueryState(k), ora, inRete, appese);
  const chiaviScadute = trattenute.map((q) => JSON.stringify(q.chiave)).join("|");
  // Da quando si aspetta ciascuna: una che risponde non fa ricominciare le altre.
  const inizio = useRef(new Map<string, number>());
  useEffect(() => {
    const chiavi = chiaviScadute ? chiaviScadute.split("|") : [];
    const attese = inizio.current;
    for (const k of [...attese.keys()]) if (!chiavi.includes(k)) attese.delete(k);
    if (chiavi.length === 0) return;
    for (const k of chiavi) {
      if (!attese.has(k)) attese.set(k, adesso());
      const chiave = JSON.parse(k) as unknown[];
      if (qc.getQueryState(chiave)?.fetchStatus !== "fetching") void qc.refetchQueries({ queryKey: chiave });
    }
    const manca = Math.min(...chiavi.map((k) => attese.get(k)! + ATTESA_MASSIMA_MS - adesso()));
    const scadenza = window.setTimeout(() => {
      const passate = chiavi.filter((k) => adesso() - attese.get(k)! >= ATTESA_MASSIMA_MS);
      setAppese((prima) => ({
        ...prima,
        ...Object.fromEntries(passate.map((k) => [k, qc.getQueryState(JSON.parse(k) as unknown[])?.dataUpdatedAt ?? 0])),
      }));
    }, Math.max(0, manca));
    return () => window.clearTimeout(scadenza);
  }, [chiaviScadute, qc]);

  // L'ora e' quella del dato piu' vecchio fra quelli lasciati passare.
  const istanti = ferme.map((q) => qc.getQueryState(q.chiave)?.dataUpdatedAt ?? 0).filter((t) => t > 0);
  const vecchio = istanti.length > 0 ? new Date(Math.min(...istanti)) : null;

  // FA-226: scadono le singole parti, non la pagina. Prima spariva tutto,
  // comprese le schede coi dati ancora buoni.
  return (
    <Scadute.Provider value={chiaviScadute}>
      <Ferme.Provider value={ferme.map((q) => JSON.stringify(q.chiave)).join("|")}>
      {(!inRete || vecchio) && (
        <div role="status" className="mb-2 flex min-h-7 flex-wrap items-center gap-x-2 text-xs text-amber-700 dark:text-amber-300">
          {inRete ? "Aggiornamento in ritardo" : "Connessione assente"}
          {vecchio && ` · dati ${quando(vecchio, ora)}`}
        </div>
      )}
      {children}
      </Ferme.Provider>
    </Scadute.Provider>
  );
}

/** «delle 15:46», col giorno se non e' oggi. */
function quando(istante: Date, ora: number): string {
  const ore = istante.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  return istante.toDateString() === new Date(ora).toDateString()
    ? `delle ${ore}`
    : `delle ${ore} del ${istante.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" })}`;
}
