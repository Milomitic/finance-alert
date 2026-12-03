import { describe, expect, it } from "vitest";

import { MAX_RECENTI, ricordaStudio, studiRecenti } from "./studiRecenti";

describe("studi recenti", () => {
  it("il piu' recente in testa, senza doppioni, con un tetto", () => {
    for (let i = 0; i < MAX_RECENTI + 3; i++) ricordaStudio({ query: `simbolo=T${i}`, testo: `T${i}` });
    ricordaStudio({ query: "simbolo=T5", testo: "T5" });
    const l = studiRecenti();
    expect(l).toHaveLength(MAX_RECENTI);
    expect(l[0].query).toBe("simbolo=T5");
    expect(l.filter((x) => x.query === "simbolo=T5")).toHaveLength(1);
  });

  it("un contenuto illeggibile rende una lista vuota", () => {
    localStorage.setItem("studio.recenti", "{rotto");
    expect(studiRecenti()).toEqual([]);
  });
});
