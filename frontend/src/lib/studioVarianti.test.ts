import { describe, expect, it } from "vitest";

import { fraseVarianti } from "@/lib/studioVarianti";

/* FA-200: il contatore delle varianti. La probabilita' arriva dal server
 * (1 − 0,95ⁿ); qui si fissa come la si dice. */

describe("fraseVarianti", () => {
  it("sotto le due varianti non dice niente: una domanda sola non e' una ricerca", () => {
    expect(fraseVarianti({ simbolo: "AAPL", varianti: 0, giorni: 30, probabilita_falso: 0 })).toBeNull();
    expect(fraseVarianti({ simbolo: "AAPL", varianti: 1, giorni: 30, probabilita_falso: 0.05 })).toBeNull();
  });

  it("da due in su dice quante, dove e con che probabilita'", () => {
    const f = fraseVarianti({ simbolo: "AAPL", varianti: 7, giorni: 30, probabilita_falso: 1 - 0.95 ** 7 });
    expect(f).toBe(
      "Hai provato 7 varianti di questa domanda su AAPL in 30 giorni. Con 7 tentativi, la probabilità " +
      "che almeno uno esca «diverso dalla base» per puro caso è circa 30%.",
    );
  });

  it("arrotonda all'intero, senza decimali finti", () => {
    const f = fraseVarianti({ simbolo: "SPY", varianti: 2, giorni: 30, probabilita_falso: 1 - 0.95 ** 2 });
    expect(f).toMatch(/circa 10%\.$/);
  });
});
