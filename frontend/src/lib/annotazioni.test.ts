import { describe, expect, it } from "vitest";

import { conLivelloDelPiano } from "./annotazioni";

/* FA-228: riquadro, frase e linea «Invalidazione» dicono lo stesso prezzo. */
describe("conLivelloDelPiano", () => {
  const a = {
    levels: [
      { label: "Stop / invalidazione", price: 149.73, kind: "stop" },
      { label: "Resistenza", price: 120, kind: "resistance" },
    ],
    points: [],
  };

  it("porta sulla linea il livello della prima emissione, e solo su quella", () => {
    expect(conLivelloDelPiano(a, 59.49)!.levels!.map((l) => l.price)).toEqual([59.49, 120]);
    expect(a.levels[0].price).toBe(149.73);
  });

  it("senza livello o senza annotazioni non tocca niente", () => {
    expect(conLivelloDelPiano(a, null)).toBe(a);
    expect(conLivelloDelPiano(undefined, 59.49)).toBeUndefined();
  });
});
