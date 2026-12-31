/* L'asse del tempo dei grafici sulle durate a minuti: l'ora e' quella della
 * BORSA. Un proprietario per il grafico dei prezzi e per i due pannelli, che
 * scrivevano la sola data, ripetuta (FA-223). */
import type { Time } from "lightweight-charts";

export function formatiOraDiBorsa(fuso: () => string) {
  const tacca = (time: Time, tipo: number): string => {
    const d = new Date((time as unknown as number) * 1000);
    if (tipo <= 2) {
      // Year | Month | DayOfMonth boundary → show the date.
      return d.toLocaleDateString("it-IT", { day: "2-digit", month: "short", timeZone: fuso() });
    }
    return d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: fuso() });
  };
  const mirino = (time: Time): string =>
    new Date((time as unknown as number) * 1000).toLocaleString("it-IT", {
      day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: fuso(),
    });
  return { tacca, mirino };
}

/** «ora di New York» quando la borsa ha un'ora diversa da chi guarda,
 *  altrimenti `null`. Si confrontano gli orologi, non i nomi dei fusi: Parigi
 *  e Roma segnano la stessa ora. */
export function fusoDiverso(
  borsa: string,
  qui: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
  quando: Date = new Date(),
): string | null {
  const ora = (timeZone: string) =>
    quando.toLocaleString("it-IT", { timeZone, day: "2-digit", hour: "2-digit", minute: "2-digit" });
  if (ora(borsa) === ora(qui)) return null;
  const citta = borsa.split("/").pop()!.replace(/_/g, " ");
  return `ora di ${citta}`;
}
