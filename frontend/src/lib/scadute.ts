import { createContext, useContext } from "react";

/** Le chiavi della home oltre l'eta' massima (FA-179), in una stringa unica.
 *  Le riempie `CancelloFreschezza`. */
export const Scadute = createContext("");

/** Le chiavi lasciate passare coi dati vecchi (senza rete o in ritardo): chi le
 *  mostra non li puo' dire «dal vivo» (FA-249). */
export const Ferme = createContext("");

export function useFerme(): string {
  return useContext(Ferme);
}

export function useScadute(): string {
  return useContext(Scadute);
}
