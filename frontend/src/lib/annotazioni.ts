import type { SignalSnapshot } from "@/api/types";

type Annotazioni = SignalSnapshot["annotations"];

/** Le annotazioni salvate portano il livello dell'ULTIMA revisione; il
 *  riquadro e il piano usano quello della prima emissione (FA-228). */
export function conLivelloDelPiano(a: Annotazioni, livello: number | null): Annotazioni {
  if (!a?.levels || livello == null) return a;
  return { ...a, levels: a.levels.map((l) => (l.kind === "stop" ? { ...l, price: livello } : l)) };
}
