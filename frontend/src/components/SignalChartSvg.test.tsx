import { fireEvent, render } from "@testing-library/react";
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

/* FA-228: i grigi fissi del tema chiaro sparivano in scuro. */
describe("SignalChartSvg — colori del tema e date", () => {
  const giorni = bars.map((b, i) => ({ ...b, date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10) }));
  const passo = (date: string) => ({ date, label: "passo" });

  function disegna(chain: { date: string; label: string }[]) {
    return render(
      <SignalChartSvg
        bars={giorni}
        chain={chain as never}
        annotations={{ levels: [{ label: "x", price: 105, kind: "stop" }], points: [] }}
      />,
    ).container;
  }
  const date = (c: HTMLElement) =>
    Array.from(c.querySelectorAll("text")).filter((t) => /^\d\d\/\d\d$/.test(t.textContent ?? ""));

  it("date e collegamenti usano i colori del tema", () => {
    const c = disegna([passo(giorni[5].date)]);
    expect(date(c)[0].getAttribute("fill")).toBe("hsl(var(--muted-foreground))");
    const collegamenti = c.querySelectorAll('line[stroke="hsl(var(--foreground))"]');
    expect(collegamenti.length).toBe(1);
    const stop = Array.from(c.querySelectorAll("text")).find((t) => t.textContent === "Invalidazione")!;
    expect(stop.getAttribute("paint-order")).toBe("stroke");
    expect(stop.getAttribute("stroke")).toBe("hsl(var(--background))");
  });

  it("la stessa candela porta una data sola, e due vicine non si sovrappongono", () => {
    const c = disegna([passo(giorni[5].date), passo(giorni[5].date), passo(giorni[6].date), passo(giorni[30].date)]);
    expect(date(c).map((t) => t.textContent)).toEqual(["06/01", "31/01"]);
  });
});

describe("SignalChartSvg — sopra le candele e col mirino", () => {
  const disegna = () => render(
    <SignalChartSvg bars={bars} chain={[]}
      annotations={{ levels: [{ label: "x", price: 105, kind: "stop" }], points: [] }} />,
  ).container;

  it("la scritta del livello viene disegnata dopo le candele, o le passerebbero sopra", () => {
    const c = disegna();
    const scritta = Array.from(c.querySelectorAll("text")).find((t) => t.textContent === "Invalidazione")!;
    const candele = c.querySelectorAll("g > rect");
    expect(candele.length).toBeGreaterThanOrEqual(30);
    expect(candele[candele.length - 1].compareDocumentPosition(scritta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("il mirino usa i colori del tema", () => {
    const c = disegna();
    const svg = c.querySelector("svg")!;
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 680, height: 264 }) as DOMRect;
    fireEvent.mouseMove(svg, { clientX: 300, clientY: 100 });
    expect(c.querySelectorAll('line[stroke="hsl(var(--muted-foreground))"]')).toHaveLength(2);
    expect(c.querySelectorAll('rect[fill="hsl(var(--foreground))"]')).toHaveLength(2);
  });
});
