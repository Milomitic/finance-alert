import { type ReactNode, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/* ─── Una tabella che si divide in due colonne quando c'e' spazio (2026-12-03)
 *
 * Su un monitor largo un elenco di cinque colonne strette occupava un terzo
 * della scheda e scorreva in un riquadro alto 18rem, col resto vuoto. Qui le
 * righe si dividono a meta': la prima meta' a sinistra, la seconda a destra,
 * ognuna con la sua intestazione, cosi' l'ordine si legge in giu' e poi a
 * destra come in un giornale.
 *
 * Si misura la LARGHEZZA DEL CONTENITORE, non della finestra: la stessa
 * finestra lascia al risultato 1.300px con la domanda aperta e 1.800px con la
 * domanda chiusa. Senza ResizeObserver (jsdom) resta una colonna. */

export function TabellaDivisa<T>({ righe, intestazione, riga, minimaPerColonna = 520, className }: {
  righe: T[];
  /** Il contenuto di `<tr>` dell'intestazione. */
  intestazione: ReactNode;
  /** Una riga intera, `<tr>` compreso. */
  riga: (r: T, i: number) => ReactNode;
  /** La larghezza sotto cui una colonna sola si legge meglio di due. */
  minimaPerColonna?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [larghezza, setLarghezza] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((voci) => setLarghezza(voci[0]?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const due = righe.length > 6 && larghezza >= minimaPerColonna * 2;
  const meta = Math.ceil(righe.length / 2);
  const gruppi = due ? [righe.slice(0, meta), righe.slice(meta)] : [righe];
  return (
    <div ref={ref} className={cn("grid gap-x-6", due && "grid-cols-2", className)}>
      {gruppi.map((g, k) => (
        <table key={k} className="w-full self-start text-sm tabular-nums">
          <thead className="sticky top-0 bg-card">
            <tr className="border-b text-left text-xs text-muted-foreground">{intestazione}</tr>
          </thead>
          <tbody>{g.map((r, i) => riga(r, k === 0 ? i : meta + i))}</tbody>
        </table>
      ))}
    </div>
  );
}
