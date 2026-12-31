import { useEffect, useState } from "react";

import { useNowTick } from "@/hooks/useNowTick";
import { eFermo } from "@/lib/marketPhase";

/** Quanto si aspetta, appena tornati, prima di dire «fermo»: il tempo che la
 *  richiesta di ritorno arrivi. */
export const GRAZIA_MS = 10_000;

/** Vero se il server tace da troppo (FA-225).
 *
 *  Al ritorno sulla scheda o sulla pagina il dato in memoria e' vecchio per un
 *  attimo anche col server sano: per `GRAZIA_MS` non si accusa nessuno. */
export function useFermo(aggiornatoA: number | undefined): boolean {
  const ora = useNowTick(5_000);
  const [ripresoA, setRipresoA] = useState(() => Date.now());

  useEffect(() => {
    const torna = () => {
      if (!document.hidden) setRipresoA(Date.now());
    };
    document.addEventListener("visibilitychange", torna);
    return () => document.removeEventListener("visibilitychange", torna);
  }, []);

  return eFermo(aggiornatoA, ora) && ora - ripresoA >= GRAZIA_MS;
}
