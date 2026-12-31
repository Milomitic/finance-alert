import { describe, expect, it } from "vitest";

import { freschezza, giornoDelPrezzo, sedutaPiuVecchiaBuona } from "./freschezza";

/* 2026-01-14 e' un mercoledi', il 18 una domenica. Cifre inventate. */
const mercoledi = new Date(2026, 0, 14, 12, 0);
const domenica = new Date(2026, 0, 18, 12, 0);

describe("freschezza di una quotazione", () => {
  it.each([
    ["in seduta", { price: 1, market_state: "OPEN", as_of_date: "2026-01-14" }, mercoledi, "viva"],
    ["Hong Kong chiusa oggi, dalla copia salvata", { price: 1, market_state: "STALE", as_of_date: "2026-01-14" }, mercoledi, "chiusura"],
    ["ieri, a Wall Street non ancora aperta", { price: 1, market_state: "CLOSED", as_of_date: "2026-01-13" }, mercoledi, "chiusura"],
    ["venerdi' visto di domenica", { price: 1, market_state: "CLOSED", as_of_date: "2026-01-16" }, domenica, "chiusura"],
    ["otto giorni fa", { price: 1, market_state: "STALE", as_of_date: "2026-01-06" }, mercoledi, "vecchia"],
    ["salvata senza data", { price: 1, market_state: "STALE" }, mercoledi, "vecchia"],
    ["con un errore", { price: 1, market_state: "CLOSED", error: "not_found" }, mercoledi, "vecchia"],
    ["senza prezzo", { price: null, market_state: "OPEN" }, mercoledi, "vecchia"],
  ] as const)("%s", (_nome, q, oggi, atteso) => {
    expect(freschezza(q, oggi)).toBe(atteso);
  });

  it("dopo una festa la chiusura buona resta tale", () => {
    // 2 gennaio 2027, sabato: il venerdi' 1 la borsa era chiusa.
    const q = { price: 1, market_state: "CLOSED", as_of_date: "2026-12-31" };
    expect(freschezza(q, new Date(2027, 0, 2, 12, 0))).toBe("chiusura");
    expect(sedutaPiuVecchiaBuona(new Date(2026, 0, 19, 8, 0))).toBe("2026-01-15");
    expect(giornoDelPrezzo({ as_of_date: "2026-01-06" })).toBe("06/01");
    expect(giornoDelPrezzo({})).toBeNull();
  });
});
