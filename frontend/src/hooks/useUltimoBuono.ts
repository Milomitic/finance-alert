import { useState } from "react";

/** L'ultima risposta buona dello stesso soggetto (FA-223).
 *
 *  Cambiando durata la query e' un'altra: se fallisce, non ha dati, e la pagina
 *  intera spariva insieme al selettore per tornare indietro. `soggetto` e' cio'
 *  che NON cambia con la durata (il ticker, il simbolo): la risposta di un altro
 *  soggetto non torna mai. */
export function useUltimoBuono<T>(soggetto: string, dati: T | undefined, segnaposto = false): T | undefined {
  const [buono, setBuono] = useState<{ soggetto: string; dati: T } | null>(null);
  if (dati !== undefined && !segnaposto && (buono?.dati !== dati || buono.soggetto !== soggetto)) {
    setBuono({ soggetto, dati });
  }
  return dati ?? (buono?.soggetto === soggetto ? buono.dati : undefined);
}
