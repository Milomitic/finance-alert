/* Byte in forma leggibile e soglie di riempimento (2026-12-01), per la scheda
 * del database. In `lib/` per il Fast Refresh. */

const NUM = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });

export function dimensione(byte: number): string {
  const unita = ["B", "KB", "MB", "GB", "TB"];
  let v = byte;
  let i = 0;
  while (v >= 1024 && i < unita.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${NUM.format(v)} ${unita[i]}`;
}

export function livello(quota: number): "ok" | "attenzione" | "pericolo" {
  return quota >= 0.85 ? "pericolo" : quota >= 0.7 ? "attenzione" : "ok";
}
