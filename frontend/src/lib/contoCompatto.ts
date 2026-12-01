/* La scelta «conto eToro compatto» della home, ricordata nel browser
 * (2026-12-01). La leggono sia la scheda sia il suo scheletro, cosi' quello
 * che occupa il posto mentre arrivano i dati ha gia' l'altezza giusta e la
 * home non salta (gate CLS). */

const CHIAVE = "home.conto.compatto";

export function contoCompattoSalvato(): boolean {
  try {
    return localStorage.getItem(CHIAVE) === "1";
  } catch {
    return false;
  }
}

export function salvaContoCompatto(v: boolean): void {
  try {
    localStorage.setItem(CHIAVE, v ? "1" : "0");
  } catch {
    /* storage bloccato: la scelta vale per questa visita */
  }
}
