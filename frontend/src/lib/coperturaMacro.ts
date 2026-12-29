/* Fin dove arriva il calendario macro (FA-216): la regola e le date in un
   posto solo, per l'avviso del calendario e la scheda in Diagnostica. */
import type { MacroCopertura } from "@/api/types";

/** `2026-12-10` → `10/12/2026`, senza passare da un fuso. */
export function giorno(iso: string): string {
  const [a, m, g] = iso.slice(0, 10).split("-");
  return `${g}/${m}/${a}`;
}

/** «il 10/12/2026», «l'11/12/2026»: l'8 e l'11 cominciano per vocale. */
function ilGiorno(iso: string): string {
  const g = iso.slice(8, 10);
  return `${g === "08" || g === "11" ? "l'" : "il "}${giorno(iso)}`;
}

/** Le voci il cui elenco finisce prima dell'ultimo giorno che si sta guardando. */
export function vociScoperte(voci: MacroCopertura[], finoA: string): MacroCopertura[] {
  return voci.filter((v) => v.ultima_data === null || v.ultima_data < finoA);
}

function elenca(nomi: string[]): string {
  if (nomi.length <= 1) return nomi.join("");
  if (nomi.length <= 3) return `${nomi.slice(0, -1).join(", ")} e ${nomi[nomi.length - 1]}`;
  return `${nomi[0]}, ${nomi[1]} e altre ${nomi.length - 2}`;
}

/** La frase dell'avviso. La data e' la piu' avanzata fra le voci scoperte:
 *  oltre quella non ce n'e' per nessuna di loro. */
export function fraseCopertura(scoperte: MacroCopertura[]): string {
  const nomi = elenca(scoperte.map((v) => v.label));
  const date = scoperte.flatMap((v) => (v.ultima_data === null ? [] : [v.ultima_data])).sort();
  if (date.length === 0) return `Elenco non completo: per ${nomi} non c'è nessuna data.`;
  const senza = date.length < scoperte.length ? " (o nessuna data)" : "";
  return `Elenco non completo: per ${nomi} non ci sono date dopo ${ilGiorno(date[date.length - 1])}${senza}.`;
}
