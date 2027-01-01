import { describe, expect, it } from "vitest";

import { numeroDigitato } from "./numeroDigitato";

/* FA-228: «1.000» azioni diventavano 1. Numeri inventati. */
describe("numeroDigitato", () => {
  it("nella quantità il punto con tre cifre separa le migliaia", () => {
    expect(numeroDigitato("1.000", "quantita")).toBe(1000);
    expect(numeroDigitato("12.500", "quantita")).toBe(12500);
    expect(numeroDigitato("1.000,5", "quantita")).toBe(1000.5);
    expect(numeroDigitato("2,5", "quantita")).toBe(2.5);
    expect(numeroDigitato("0.500", "quantita")).toBe(0.5);
  });

  it("nei prezzi un solo punto resta un decimale, la virgola porta le migliaia", () => {
    expect(numeroDigitato("1.234", "prezzo")).toBe(1.234);
    expect(numeroDigitato("1.234,50", "prezzo")).toBe(1234.5);
    expect(numeroDigitato("1.234.567", "prezzo")).toBe(1234567);
    expect(numeroDigitato("142,50", "prezzo")).toBe(142.5);
    expect(numeroDigitato(" 142.5 ", "prezzo")).toBe(142.5);
  });

  it("quello che non è un numero positivo resta nullo", () => {
    for (const s of ["", "abc", "0", "-3", "1,000.5", "1,2,3", "1.00,5", "Infinity", "1e3"]) {
      expect(numeroDigitato(s, "quantita"), s).toBeNull();
    }
  });
});
