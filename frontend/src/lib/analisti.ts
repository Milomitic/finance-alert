import type { AnalystAction } from "@/api/dashboard";

/* Il P/L atteso dall'analisi di un analista (2026-12-01). In `lib/` e non nel
 * componente: un file di componenti che esporta anche funzioni rompe il Fast
 * Refresh (react-refresh/only-export-components). */

/** I target dei singoli analisti sono in DOLLARI, sempre (FA-218): per Milano,
 *  Parigi e Londra Yahoo rende le righe della quotazione americana, identiche, e
 *  dalle notizie si leggono solo «$» e «US$». Il CONSENSO invece (basso, medio,
 *  alto) e' nella valuta di quotazione. */
export const VALUTA_TARGET = "USD";

/** Yahoo scrive 0 dove la societa' non ha pubblicato un target: manca. */
export function targetPositivo(v: number | null | undefined): number | null {
  return v != null && v > 0 ? v : null;
}

/** Oltre questo rapporto fra target e prezzo il confronto non e' una stima:
 *  e' un frazionamento avvenuto dopo l'azione, o un target in un'altra
 *  unita'. Misurato sulla home il 2026-12-01: SNDK, target $2400 contro un
 *  prezzo di $87, si leggeva «+2571,7%». */
export const RAPPORTO_MAX_TARGET = 5;

/* P/L atteso dall'analisi: (target / prezzo attuale − 1), tutti e due in
 * dollari: per RACE.MI il target in dollari sul prezzo in euro faceva +20%
 * invece di +2%. Nulla quando manca uno dei due numeri, o quando il target e'
 * piu' di cinque volte sopra o sotto il prezzo. */
export function plAtteso(a: Pick<AnalystAction, "current_price_target" | "current_price_usd">): number | null {
  const target = targetPositivo(a.current_price_target);
  const cur = a.current_price_usd;
  if (target == null || cur == null || cur <= 0) return null;
  const rapporto = target / cur;
  if (rapporto > RAPPORTO_MAX_TARGET || rapporto < 1 / RAPPORTO_MAX_TARGET) return null;
  return (rapporto - 1) * 100;
}
