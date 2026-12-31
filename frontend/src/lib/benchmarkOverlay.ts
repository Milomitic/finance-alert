import type { UTCTimestamp } from "lightweight-charts";

import { ApiError } from "@/api/client";
import type { OhlcvBar } from "@/api/types";

export interface BenchmarkBar {
  date: string;
  close: number;
}

export interface LinePoint {
  time: UTCTimestamp;
  value: number;
}

/** Last benchmark close with time ≤ t (the close on that date, or the most
 *  recent prior one when the benchmark didn't trade that day). `bTimes` must
 *  be ascending. Returns null when t precedes the first benchmark bar. */
function benchCloseAt(
  closes: number[],
  bTimes: number[],
  t: number,
): number | null {
  let lo = 0;
  let hi = bTimes.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bTimes[mid] <= t) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return idx < 0 ? null : closes[idx];
}

/** Il confronto ribasato e, se c'e', la sua base: da che data partono insieme
 *  e quanto hanno fatto da li' all'ultima barra. */
export interface Confronto {
  punti: LinePoint[];
  base: { data: string; titoloPct: number; confrontoPct: number } | null;
}

const secondi = (data: string) => Math.floor(Date.parse(data) / 1000);

/** Rebase a benchmark's closes onto the stock's price scale, so the two curves
 *  cross at the BASE bar and their divergence reads as relative performance.
 *  Aligned by date (benchmark close on the stock's bar date, or the most recent
 *  prior one). Result is strictly ascending and unique in time, as
 *  lightweight-charts requires.
 *
 *  La base e' la prima barra IN COMUNE dentro le ultime `visibili` (quelle con
 *  cui il grafico si apre; senza, tutta la storia). La prima barra in assoluto
 *  non va bene: bastava un indice piu' giovane di un giorno per non disegnare
 *  niente, e con dieci anni di storia le due curve partivano fuori schermo
 *  (FA-223). Le barre prima della base restano disegnate, sulla stessa scala. */
export function rebaseConfronto(stock: OhlcvBar[], bench: BenchmarkBar[], visibili?: number | null): Confronto {
  const niente: Confronto = { punti: [], base: null };
  const b = bench
    .map((x) => ({ t: secondi(x.date), close: x.close }))
    .filter((x) => Number.isFinite(x.t) && x.close > 0)
    .sort((a, z) => a.t - z.t);
  if (stock.length === 0 || b.length === 0) return niente;
  const bTimes = b.map((x) => x.t);
  const bCloses = b.map((x) => x.close);
  const al = (data: string) => benchCloseAt(bCloses, bTimes, secondi(data));

  let i0 = visibili ? Math.max(0, stock.length - visibili) : 0;
  while (i0 < stock.length && al(stock[i0].date) == null) i0++;
  if (i0 >= stock.length) return niente;
  const partenza = stock[i0];
  const base = al(partenza.date);
  if (base == null || base <= 0 || partenza.close <= 0) return niente;

  const punti: LinePoint[] = [];
  let lastT = -1;
  for (const bar of stock) {
    const t = secondi(bar.date);
    if (!Number.isFinite(t) || t <= lastT) continue; // strictly ascending, unique
    const bc = benchCloseAt(bCloses, bTimes, t);
    if (bc == null) continue;
    punti.push({ time: t as UTCTimestamp, value: partenza.close * (bc / base) });
    lastT = t;
  }
  const fine = stock[stock.length - 1];
  return {
    punti,
    base: {
      data: partenza.date,
      titoloPct: (fine.close / partenza.close - 1) * 100,
      confrontoPct: ((al(fine.date) ?? base) / base - 1) * 100,
    },
  };
}

const PERCENTO = new Intl.NumberFormat("it-IT", {
  signDisplay: "exceptZero", minimumFractionDigits: 1, maximumFractionDigits: 1,
});

/** «S&P 500 +7,1% · AAPL +25,7% dal 29/12/25». */
export function voceConfronto(nome: string, titolo: string, c: Confronto): string | null {
  if (!c.base) return null;
  const d = c.base.data;
  const giorno = `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
  return `${nome} ${PERCENTO.format(c.base.confrontoPct)}% · ${titolo} ${PERCENTO.format(c.base.titoloPct)}% dal ${giorno}`;
}

export interface AvvisoConfronto {
  testo: string;
  errore: boolean;
}

/** Che cosa dire accanto al campo quando la linea chiesta non c'e'. Un titolo
 *  inesistente (404) si nomina; ogni altro guasto non accusa il ticker. */
export function avvisoConfronto(
  nome: string,
  q: { isLoading: boolean; error: unknown; data: unknown; isPlaceholderData?: boolean },
  punti: number,
): AvvisoConfronto | null {
  if (q.isLoading || q.isPlaceholderData) return { testo: `Carico ${nome}…`, errore: false };
  if (q.error instanceof ApiError && q.error.status === 404) {
    return { testo: `Titolo ${nome} non trovato`, errore: true };
  }
  if (q.error && !q.data) return { testo: "Confronto non disponibile ora", errore: true };
  if (q.data && punti === 0) return { testo: `Nessun dato di ${nome} per questa durata`, errore: false };
  return null;
}
