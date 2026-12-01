/* La scelta «conto eToro compatto» della home, ricordata nel browser
 * (2026-12-01). La leggono sia la scheda sia il suo scheletro, cosi' quello
 * che occupa il posto mentre arrivano i dati ha gia' l'altezza giusta e la
 * home non salta (gate CLS). */

import { compattaSalvata, salvaCompatta } from "@/lib/stileScheda";

const CHIAVE = "home.conto.compatto";

export const contoCompattoSalvato = (): boolean => compattaSalvata(CHIAVE);

export const salvaContoCompatto = (v: boolean): void => salvaCompatta(CHIAVE, v);
