import { QueryClient } from "@tanstack/react-query";

import { ApiError } from "@/api/client";

/** Ogni quanto riprovare una query che e' in errore: la pagina torna da sola
 *  quando il server torna (FA-226). Solo per la rete e i 5xx: un 401 o un 404
 *  non passano aspettando. Chi ha un suo `refetchInterval` tiene il suo. */
export function riprovaDaSola(query: { state: { error: unknown; errorUpdateCount: number } }): number | false {
  const { error, errorUpdateCount } = query.state;
  if (!error || (error instanceof ApiError && error.status < 500)) return false;
  return errorUpdateCount <= 1 ? 15_000 : errorUpdateCount === 2 ? 30_000 : 60_000;
}

/** Senza niente da mostrare e gia' fallita. Resta vero durante il nuovo
 *  tentativo, quando React Query torna «pending»: chi decide su `isLoading` o
 *  `isError` farebbe lampeggiare lo scheletro a ogni giro (FA-226). */
export function fallitaSenzaDati(q: Stato): boolean {
  // Il segnaposto e' la risposta di un'altra domanda: non e' un dato proprio.
  const propri = q.data !== undefined && !q.isPlaceholderData;
  return !propri && (Boolean(q.isError) || (q.errorUpdateCount ?? 0) > 0);
}

type Stato = { data?: unknown; isError?: boolean; errorUpdateCount?: number; isPlaceholderData?: boolean };

/** La query come la deve leggere una scheda (FA-226): `isError` vero solo se
 *  non c'e' niente di suo da mostrare, e allora resta anche mentre riprova,
 *  senza scheletro e senza le righe di un'altra domanda. Con dati propri un
 *  aggiornamento fallito non e' un errore (lo dice `isRefetchError`). */
export function statoStabile<Q extends Stato & { isLoading: boolean }>(q: Q): Q {
  const fallita = fallitaSenzaDati(q);
  return {
    ...q,
    data: fallita ? undefined : q.data,
    isError: fallita,
    isLoading: q.isLoading && !fallita,
  };
}

/** Il predefinito di tutte le query: solo quelle CON dati. Senza, le schede che
 *  decidono con `isLoading` tornerebbero allo scheletro a ogni tentativo; le
 *  pagine che tengono il riquadro d'errore lo chiedono da sole. */
export function riprovaSeHaDati(query: { state: { error: unknown; errorUpdateCount: number; data?: unknown } }) {
  return query.state.data === undefined ? false : riprovaDaSola(query);
}

/** Il ritentativo di ogni query: uno, ma non dopo una scadenza (FA-249). Chi ha
 *  gia' aspettato 20 s non deve aspettarne altri 20 prima di «Riprova». */
export function ritenta(tentativi: number, errore: unknown): boolean {
  return (errore as { name?: string } | null)?.name !== "TimeoutError" && tentativi < 1;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: ritenta,
      refetchInterval: riprovaSeHaDati,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      /* Quanto a lungo i dati di una query SMONTATA restano in cache.
       *
       * Non era impostato, quindi valeva il default di React Query: cinque
       * minuti. Si apriva la dashboard, si andava altrove, si tornava dopo sei
       * minuti — e la cache era stata raccolta, quindi ogni query ripartiva da
       * capo come primo caricamento, con la barra da zero. E' la ragione per
       * cui la home "si ricaricava ogni volta".
       *
       * Mezz'ora invece di cinque minuti: tornare su una pagina mostra
       * SUBITO i valori di prima e l'aggiornamento avviene dietro, perche'
       * `staleTime` decide quando ri-chiedere e questo decide soltanto per
       * quanto si conserva la risposta. Il costo e' memoria, non richieste. */
      gcTime: 30 * 60_000,
    },
    mutations: { retry: 0 },
  },
});
