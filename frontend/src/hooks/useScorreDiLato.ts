import { useEffect, useState } from "react";

/** Vero quando il contenuto e' piu' largo del contenitore (E-04).
 *
 *  Una regione che scorre di lato senza nulla di focalizzabile dentro non si
 *  puo' far scorrere da tastiera: e' `scrollable-region-focusable` della
 *  linea di base axe. Il `tabIndex` va pero' solo sulle regioni che scorrono
 *  davvero, altrimenti ogni tabella diventa una fermata in piu' del Tab. Lo
 *  stato cambia solo nella callback dell'osservatore, che parte da sola
 *  alla prima osservazione.
 *
 *  Il primo valore va sul contenitore come `ref`: e' una callback e non un
 *  oggetto, cosi' vale anche per un riquadro che compare dopo i dati. */
export function useScorreDiLato() {
  const [el, rif] = useState<HTMLDivElement | null>(null);
  const [scorre, setScorre] = useState(false);
  useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setScorre(el.scrollWidth > el.clientWidth + 1));
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [el]);
  return [rif, scorre] as const;
}
