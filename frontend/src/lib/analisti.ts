import type { AnalystAction } from "@/api/dashboard";

/* Il P/L atteso dall'analisi di un analista (2026-12-01). In `lib/` e non nel
 * componente: un file di componenti che esporta anche funzioni rompe il Fast
 * Refresh (react-refresh/only-export-components). */

function targetPositivo(v: number | null | undefined): number | null {
  return v != null && v > 0 ? v : null;
}

/* P/L atteso dall'analisi: (target / prezzo attuale − 1). Colorato per
 * segno. Nulla quando manca uno dei due numeri. */
export function plAtteso(a: Pick<AnalystAction, "current_price_target" | "current_price">): number | null {
  const target = targetPositivo(a.current_price_target);
  const cur = a.current_price;
  if (target == null || cur == null || cur <= 0) return null;
  return (target / cur - 1) * 100;
}
