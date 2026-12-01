import type { ComponentType, ReactNode } from "react";

import { cn } from "@/lib/utils";

/* ─── Il titolo di una pagina, uguale ovunque (2026-12-01) ─────────────────
 *
 * Gli H1 avevano sette stili diversi: text-xl, 2xl, 3xl, 4xl, semibold o
 * bold, con o senza un'etichetta sopra, icone da 12 a 28 px. Il modello e'
 * quello di Superinvestor: l'icona della voce di menu, il titolo, sotto una
 * riga di descrizione che su telefono lascia spazio ai dati.
 *
 * Le classi stanno qui e da nessun'altra parte: chi deve scrivere un titolo
 * di pagina senza questo componente (un dettaglio con logo o bandiera) usa
 * `CLASSE_H1` e `CLASSE_ICONA`. */

export const CLASSE_H1 = "text-xl font-semibold leading-tight";
export const CLASSE_ICONA = "h-6 w-6 shrink-0 text-foreground/80";

export function TitoloPagina({
  icona: Icona,
  titolo,
  descrizione,
  children,
  className,
}: {
  icona?: ComponentType<{ className?: string }>;
  titolo: ReactNode;
  /** Una riga, nascosta su telefono. */
  descrizione?: ReactNode;
  /** I comandi della pagina, a destra. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      <div className="flex min-w-0 items-center gap-3">
        {Icona && <Icona className={CLASSE_ICONA} aria-hidden />}
        <div className="min-w-0">
          <h1 className={CLASSE_H1}>{titolo}</h1>
          {descrizione && <p className="hidden text-sm text-muted-foreground sm:block">{descrizione}</p>}
        </div>
      </div>
      {children}
    </header>
  );
}
