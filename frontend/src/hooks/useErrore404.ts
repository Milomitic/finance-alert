import { useState } from "react";

import { ApiError } from "@/api/client";

/** Il «non trovato» di una domanda, anche mentre la si richiede (FA-226).
 *
 *  Un nuovo tentativo senza dati azzera `error`: per un attimo il 404
 *  diventava un guasto generico, con un «Riprova» che gira. */
export function useErrore404(chiave: string, errore: unknown): ApiError | null {
  const [visto, setVisto] = useState<{ chiave: string; errore: ApiError } | null>(null);
  const adesso = errore instanceof ApiError && errore.status === 404 ? errore : null;
  if (adesso && (visto?.errore !== adesso || visto.chiave !== chiave)) setVisto({ chiave, errore: adesso });
  if (errore && !adesso && visto) setVisto(null);
  if (adesso) return adesso;
  return !errore && visto?.chiave === chiave ? visto.errore : null;
}
