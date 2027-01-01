import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { buildPlaybook } from "@/lib/tradePlaybook";

import { PlaybookView } from "./PlaybookView";

/* FA-228: «Invalidazione» in cima e «Stop» in fondo sono due prezzi diversi.
 * Numeri inventati. */
function piano(livello: number, atr: number | null = 3, tone = "bull") {
  return buildPlaybook({ tone, atr: atr ?? undefined, invalidation: { level: livello }, horizon: "medium" }, 100, "sr_flip")!;
}
function frase(livello: number, atr: number | null = 3, tone = "bull") {
  const { container, unmount } = render(<PlaybookView playbook={piano(livello, atr, tone)} currency="USD" />);
  const testo = container.querySelector("[data-testid=stop-e-invalidazione]")?.textContent ?? null;
  expect(container.textContent).not.toContain("cap vol");
  unmount();
  return testo;
}

describe("stop e invalidazione", () => {
  it("pavimento: lo stop sta più largo, col multiplo di QUESTA tenuta", () => {
    expect(frase(98)).toBe(
      "Stop più largo dell'invalidazione ($98,00): non sta a meno di 2,5 ATR dall'ingresso.",
    );
  });

  it("tetto: lo stop sta più stretto", () => {
    expect(frase(60)).toBe("Stop più stretto dell'invalidazione ($60,00): si ferma a 8 ATR dall'ingresso.");
  });

  it("invalidazione già oltre l'ingresso, nei due versi", () => {
    expect(frase(102)).toContain("L'invalidazione ($102,00) è già oltre l'ingresso");
    expect(frase(98, 3, "bear")).toContain("L'invalidazione ($98,00) è già oltre l'ingresso");
  });

  it("un'invalidazione uguale all'ingresso non è «oltre»", () => {
    expect(frase(100)).toContain("Stop più largo dell'invalidazione ($100,00)");
  });

  it("senza ATR non lo nomina", () => {
    expect(frase(99, null)).toBe(
      "Stop più largo dell'invalidazione ($99,00): non sta a meno della distanza minima stimata dall'ingresso.",
    );
  });

  it("quando coincidono non dice niente", () => {
    expect(frase(90)).toBeNull();
  });
});

describe("due target sullo stesso prezzo", () => {
  it("diventano un riquadro solo", () => {
    render(<PlaybookView playbook={piano(98, 30)} currency="USD" />);
    expect(screen.getByText(/^Target - R:R/)).toBeTruthy();
    expect(screen.queryByText(/^Target 1|^Target 2/)).toBeNull();
  });

  it("due prezzi diversi restano due", () => {
    render(<PlaybookView playbook={piano(98)} currency="USD" />);
    expect(screen.getByText(/^Target 1/)).toBeTruthy();
    expect(screen.getByText(/^Target 2/)).toBeTruthy();
  });
});
