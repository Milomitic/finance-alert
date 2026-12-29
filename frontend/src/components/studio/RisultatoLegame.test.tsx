import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Legame } from "@/api/studio";

import { RisultatoLegame } from "./RisultatoLegame";

/* FA-215 fetta 2: «quanto si muove col mercato?». Ogni numero col suo campione,
 * le finestre passate come frazione, e nessuna promessa. */

const risposta = (over: Partial<Legame> = {}): Legame => ({
  simbolo: "NVDA", contro: "^GSPC", finestra: 60, dal: "2017-01-03", al: "2026-12-21", sedute_comuni: 2500,
  oggi: { beta: 3.1, errore_standard: 0.33, correlazione: 0.78, rendimenti: 60, dal: "2026-09-28", al: "2026-12-21" },
  storia: [
    { data: "2026-09-25", beta: 1.9, correlazione: 0.6 },
    { data: "2026-12-21", beta: 3.1, correlazione: 0.78 },
  ],
  finestre: { numero: 40, piu_basse: 37, p10: 1.2, p50: 1.7, p90: 2.4 },
  versi: { giu: { sedute: 1100, beta: 1.85 }, su: { sedute: 1390, beta: 1.6 } },
  ...over,
});

const testo = () => document.body.textContent ?? "";

describe("RisultatoLegame (FA-215)", () => {
  it("dice contro chi, su quante sedute, fino a quando, con l'errore", () => {
    render(<RisultatoLegame r={risposta()} />);
    expect(testo()).toContain("Nelle ultime 60 sedute in comune, dal 28/9/2026 al 21/12/2026");
    expect(testo()).toContain("il beta di NVDA contro S&P 500 è stato 3,10 ± 0,33, con correlazione 0,78");
    expect(testo()).toContain("2500 sedute in comune dal 3/1/2017");
    expect(testo()).toContain("non è il «Beta (5y)»");
    expect(testo()).toContain("non è una promessa");
  });

  it("le finestre passate sono una frazione, coi percentili solo se ci sono", () => {
    const { unmount } = render(<RisultatoLegame r={risposta()} />);
    expect(screen.getByText("37 su 40")).toBeInTheDocument();
    expect(testo()).toContain("su 40 finestre: 10° 1,20 · mediana 1,70 · 90° 2,40");
    unmount();
    render(<RisultatoLegame r={risposta({ finestre: { numero: 9, piu_basse: 8, p10: null, p50: null, p90: null } })} />);
    expect(screen.getByText("8 su 9")).toBeInTheDocument();
    expect(testo()).not.toContain("mediana");
    expect(testo()).not.toContain("10°");
  });

  it("i due versi portano le sedute, e senza abbastanza non hanno un beta", () => {
    render(<RisultatoLegame r={risposta({ versi: { giu: { sedute: 90, beta: null }, su: { sedute: 1390, beta: 1.6 } } })} />);
    expect(screen.getByText("non calcolato: 90 sedute, ne servono 120")).toBeInTheDocument();
    expect(screen.getByText("1,60")).toBeInTheDocument();
    expect(testo()).toContain("1390 sedute");
  });

  it.each([
    ["NVDA", "^GSPC", false],
    ["ENI.MI", "FTSEMIB.MI", false],
    ["7203.T", "^N225", false],
    ["7203.T", "^GSPC", true],
    ["NVDA", "^N225", true],
    ["NVDA", "^STOXX50E", true],
    ["^N225", "^GSPC", true],
  ])("%s contro %s: avviso sugli orari %s", (simbolo, contro, atteso) => {
    render(<RisultatoLegame r={risposta({ simbolo, contro })} />);
    expect(testo().includes("orari diversi")).toBe(atteso);
  });

  it("senza beta non inventa un numero", () => {
    render(<RisultatoLegame r={risposta({
      oggi: { ...risposta().oggi, beta: null, errore_standard: null, correlazione: null },
      finestre: { numero: 40, piu_basse: null, p10: 1.2, p50: 1.7, p90: 2.4 },
    })} />);
    expect(testo()).toContain("il riferimento non si è mosso");
    expect(screen.queryByText(/^\d+ su 40$/)).toBeNull();
  });
});
