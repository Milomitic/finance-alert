import { useEffect, useRef, useState } from "react";

import { PASSO_ELENCO } from "@/lib/elenchi";

/** Un elenco lungo disegnato a tappe (FA-222): `iniziali` voci, poi
 *  `PASSO_ELENCO` per volta. `chiave` cambia quando cambia l'elenco (un filtro):
 *  si riparte dall'inizio.
 *
 *  Dopo «Mostra altre» il fuoco va al primo collegamento nuovo: `radice` va sul
 *  contenitore della scheda e ogni elenco porta `data-tappe`, una voce = un
 *  collegamento. */
export function useATappe<T>(voci: T[], iniziali: number, chiave = "") {
  const [stato, setStato] = useState({ chiave, passi: 0 });
  if (stato.chiave !== chiave) setStato({ chiave, passi: 0 });
  const passi = stato.chiave === chiave ? stato.passi : 0;
  const mostrate = Math.min(voci.length, iniziali + passi * PASSO_ELENCO);

  const radice = useRef<HTMLDivElement>(null);
  const daFuoco = useRef<number | null>(null);
  useEffect(() => {
    const indice = daFuoco.current;
    if (indice === null) return;
    daFuoco.current = null;
    // Un elenco nascosto dal CSS ignora `focus()`: si prova su tutti.
    for (const elenco of Array.from(radice.current?.querySelectorAll("[data-tappe]") ?? [])) {
      elenco.querySelectorAll<HTMLElement>("a[href]")[indice]?.focus();
    }
  }, [passi]);

  return {
    visibili: voci.slice(0, mostrate),
    radice,
    altre: () => {
      daFuoco.current = mostrate;
      setStato({ chiave, passi: passi + 1 });
    },
  };
}
