import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SignalChartSvg } from "./SignalChartSvg";

/* FA-228: la linea e' l'invalidazione, non lo stop del piano. L'etichetta
 * salvata nei segnali di prima dice «Stop / invalidazione». */
const bars = Array.from({ length: 40 }, (_, i) => ({
  date: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
  open: 100 + i, high: 102 + i, low: 98 + i, close: 101 + i, volume: 1000,
}));

describe("SignalChartSvg", () => {
  it("chiama la linea «Invalidazione» anche sui segnali salvati col nome vecchio", () => {
    const { container } = render(
      <SignalChartSvg
        bars={bars}
        chain={[]}
        annotations={{ levels: [{ label: "Stop / invalidazione", price: 105, kind: "stop" }], points: [] }}
      />,
    );
    const testi = Array.from(container.querySelectorAll("text"), (t) => t.textContent);
    expect(testi).toContain("Invalidazione");
    expect(testi).not.toContain("Stop / invalidazione");
  });
});
