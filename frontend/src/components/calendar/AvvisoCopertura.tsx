import { AlertTriangle } from "lucide-react";

import type { MacroCopertura } from "@/api/types";
import { fraseCopertura, giorno, vociScoperte } from "@/lib/coperturaMacro";

/* ─── «L'elenco finisce qui» (FA-216) ─────────────────────────────────────
 * Un giorno senza eventi macro puo' essere tranquillo o solo non ancora
 * scritto. Quando il periodo guardato va oltre l'ultima data di una voce, la
 * si nomina. `details` nativo: si apre anche al tocco. */
export function AvvisoCopertura({ voci, finoA }: { voci: MacroCopertura[]; finoA: string }) {
  const scoperte = vociScoperte(voci, finoA);
  if (scoperte.length === 0) return null;
  const riquadro =
    "rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200";
  const frase = (
    <>
      <AlertTriangle className="mr-1.5 inline h-3.5 w-3.5 align-text-bottom" aria-hidden />
      {fraseCopertura(scoperte)}
    </>
  );
  // La frase basta se nomina tutte le voci e la data vale per ognuna; se no
  // l'elenco dice quale data e' di chi.
  const unaSolaData = new Set(scoperte.map((v) => v.ultima_data)).size === 1;
  if (scoperte.length <= 3 && unaSolaData) return <p className={riquadro}>{frase}</p>;
  return (
    <details className={riquadro}>
      <summary className="cursor-pointer py-1">{frase}</summary>
      <ul className="mt-1 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
        {scoperte.map((v) => (
          <li key={v.label}>
            {v.label}: {v.ultima_data === null ? "nessuna data" : `ultima data ${giorno(v.ultima_data)}`}
          </li>
        ))}
      </ul>
    </details>
  );
}
