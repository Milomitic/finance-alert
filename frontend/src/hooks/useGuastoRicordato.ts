import { useState } from "react";

import { ApiError } from "@/api/client";

/** L'ultimo guasto VERO (non un 404) di una query rimasta senza dati.
 *
 *  Nuovo tentativo: React Query torna «pending» e azzera `error`, quindi la
 *  scheda rimetterebbe lo scheletro e butterebbe via il bottone premuto.
 *  `errorUpdateCount` non basta: dopo un 404 («non ancora calcolato») farebbe
 *  di ogni nuova richiesta un errore. */
export function useGuastoRicordato(
  query: { data?: unknown; isError: boolean; isSuccess: boolean; error: Error | null },
  chiave: string | undefined,
): Error | null {
  const [guasto, setGuasto] = useState<{ chiave: string | undefined; errore: Error } | null>(null);
  const errore = query.isError && query.data === undefined ? query.error : null;
  const mancante = errore instanceof ApiError && errore.status === 404;
  if (errore && !mancante) {
    if (guasto?.errore !== errore || guasto.chiave !== chiave) setGuasto({ chiave, errore });
    return errore;
  }
  if (guasto && (query.isSuccess || mancante)) setGuasto(null);
  if (mancante || query.data !== undefined) return null;
  return guasto && guasto.chiave === chiave ? guasto.errore : null;
}
