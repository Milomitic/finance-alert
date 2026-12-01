import type { PlatformHealth } from "@/api/platformHealth";

/** Lo snapshot della pagina Salute: quello completo del REST, aggiornato
 *  dallo stream (2026-12-01).
 *
 *  ⚠️ Lo stream SSE manda ogni 5 s solo la parte veloce (fonti, breaker,
 *  scheduler, scan, cache, esito). Uso delle pagine, titoli fermi, salute dei
 *  dati, rilascio e presidi stanno SOLO nel REST, perche' leggono il database
 *  e non vanno ricalcolati ogni 5 s. La pagina usava `stream ?? rest`: al
 *  primo evento le schede lente perdevano i dati e dicevano «non disponibile
 *  in questo momento», per sempre. Si fonde: lo stream vince sui campi che
 *  porta, il resto resta quello del REST. */
export function unisciSalute(
  rest: PlatformHealth | null | undefined,
  stream: PlatformHealth | null | undefined,
): PlatformHealth | null {
  if (!stream) return rest ?? null;
  if (!rest) return stream;
  return { ...rest, ...stream };
}
