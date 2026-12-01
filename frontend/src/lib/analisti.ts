import type { AnalystAction } from "@/api/dashboard";

/* Il P/L atteso dall'analisi di un analista (2026-12-01). In `lib/` e non nel
 * componente: un file di componenti che esporta anche funzioni rompe il Fast
 * Refresh (react-refresh/only-export-components). */

function targetPositivo(v: number | null | undefined): number | null {
  return v != null && v > 0 ? v : null;
}

/** Oltre questo rapporto fra target e prezzo il confronto non e' una stima:
 *  e' un frazionamento avvenuto dopo l'azione, o un target in un'altra
 *  unita'. Misurato sulla home il 2026-12-01: SNDK, target $2400 contro un
 *  prezzo di $87, si leggeva «+2571,7%». */
export const RAPPORTO_MAX_TARGET = 5;

/* P/L atteso dall'analisi: (target / prezzo attuale − 1). Colorato per
 * segno. Nulla quando manca uno dei due numeri, o quando il target e' piu'
 * di cinque volte sopra o sotto il prezzo. */
export function plAtteso(a: Pick<AnalystAction, "current_price_target" | "current_price">): number | null {
  const target = targetPositivo(a.current_price_target);
  const cur = a.current_price;
  if (target == null || cur == null || cur <= 0) return null;
  const rapporto = target / cur;
  if (rapporto > RAPPORTO_MAX_TARGET || rapporto < 1 / RAPPORTO_MAX_TARGET) return null;
  return (rapporto - 1) * 100;
}
