import { CalendarRange, Gauge, LineChart, Radar, Sigma, Triangle, TrendingDown, Waves, Link2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { Misura } from "@/api/studio";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";

/* Le costanti e le funzioni dei pezzi dello Studio (components/studio/parti):
 * un file di componenti esporta solo componenti, o il Fast Refresh si rompe. */

/** Il tono di un rendimento: il verso, rose/emerald come nel resto dell'app. */
export function tono(v: number | null | undefined): string {
  return v == null || v === 0 ? "" : v > 0 ? TESTO_SU : TESTO_GIU;
}

/** Sotto questo campione un tasso si scrive come frazione grezza. */
export const CASI_PER_PERCENTUALE = 20;

export function quotaPositivi(m: Pick<Misura, "casi" | "quota_positivi">): string {
  if (m.quota_positivi == null) return "—";
  return m.casi < CASI_PER_PERCENTUALE ? `${Math.round(m.quota_positivi * m.casi)} su ${m.casi}` : `${Math.round(m.quota_positivi * 100)}%`;
}

/** L'icona di ogni modello, per gli esempi e l'intestazione del risultato. */
export const ICONA_MODELLO: Record<string, LucideIcon> = {
  dopo_movimento: LineChart,
  stagionalita: CalendarRange,
  evento: Sigma,
  primo_passaggio: Waves,
  cali: TrendingDown,
  dopo_livello: Gauge,
  cono: Triangle,
  dopo_segnale: Radar,
  legame: Link2,
};

/** Le spiegazioni dei tre termini che ogni risposta usa. */
export const SPIEGAZIONI = {
  base: "La stessa misura su tutte le finestre della stessa lunghezza, senza condizione. Il numero da battere: «+3% dopo un calo» non dice niente se in un periodo qualunque il titolo ha fatto +2,5%.",
  finestre: "Giorni vicini che soddisfano la condizione condividono quasi tutto il loro esito: dieci giorni di fila sono un episodio, non dieci casi. Le finestre indipendenti sono quelle che non si sovrappongono, ed e' su queste che si misura l'incertezza.",
  episodio: "Un gruppo di casi la cui finestra si sovrappone: conta come un'osservazione sola.",
} as const;


/** «1 seduta», «21 sedute». */
export const sedute = (h: number) => `${h} ${h === 1 ? "seduta" : "sedute"}`;

/** «2026-03-01» → «1/3/2026», senza passare dal fuso. */
export function giorno(iso: string): string {
  const [a, m, g] = iso.split("-");
  return `${Number(g)}/${Number(m)}/${a}`;
}
