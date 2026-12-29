import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { MacroCopertura } from "@/api/types";
import { axeViolations, describeViolations } from "@/test/axe";

import { AvvisoCopertura } from "./AvvisoCopertura";

const voce = (label: string, ultima_data: string | null): MacroCopertura => ({
  label,
  ultima_data,
  in_scadenza: ultima_data === null,
  importance: "high",
});

const testo = (c: HTMLElement) => c.textContent ?? "";

describe("AvvisoCopertura", () => {
  it("nomina la voce finita anche se le altre sono coperte", () => {
    const { container } = render(
      <AvvisoCopertura
        voci={[voce("US CPI release", "2026-12-10"), voce("FOMC rate decision", "2027-03-17")]}
        finoA="2026-12-31"
      />,
    );
    expect(testo(container)).toContain(
      "Elenco non completo: per US CPI release non ci sono date dopo il 10/12/2026.",
    );
    expect(testo(container)).not.toContain("FOMC");
  });

  it("non dice niente quando ogni voce arriva in fondo a cio' che si guarda", () => {
    const { container } = render(
      <AvvisoCopertura voci={[voce("US CPI release", "2026-12-31")]} finoA="2026-12-31" />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("senza nessuna data lo dice, invece di inventare un giorno", () => {
    const { container } = render(
      <AvvisoCopertura voci={[voce("BoE rate decision", null)]} finoA="2026-12-31" />,
    );
    expect(testo(container)).toContain("per BoE rate decision non c'è nessuna data.");
  });

  it("con tante voci ne nomina due, conta le altre e le elenca tutte", () => {
    render(
      <AvvisoCopertura
        voci={[
          voce("US CPI release", "2026-12-10"),
          voce("US PPI release", "2026-12-11"),
          voce("US GDP (real)", null),
          voce("US Retail Sales", "2026-11-17"),
          voce("BoJ rate decision", null),
        ]}
        finoA="2026-12-31"
      />,
    );
    expect(screen.getByText(/Elenco non completo/).textContent).toBe(
      "Elenco non completo: per US CPI release, US PPI release e altre 3 non ci sono date dopo l'11/12/2026 (o nessuna data).",
    );
    const righe = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(righe).toHaveLength(5);
    expect(righe).toContain("US Retail Sales: ultima data 17/11/2026");
    expect(righe).toContain("BoJ rate decision: nessuna data");
  });

  it("con tre voci le nomina tutte", () => {
    const { container } = render(
      <AvvisoCopertura voci={[voce("A", null), voce("B", null), voce("C", null)]} finoA="2026-12-31" />,
    );
    expect(testo(container)).toContain("per A, B e C non c'è nessuna data.");
  });

  it("con due voci e date diverse dice quale data e' di chi", () => {
    render(
      <AvvisoCopertura
        voci={[voce("FOMC rate decision", "2026-07-30"), voce("BoE rate decision", null)]}
        finoA="2026-12-31"
      />,
    );
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "FOMC rate decision: ultima data 30/07/2026",
      "BoE rate decision: nessuna data",
    ]);
  });

  it("con due voci ferme allo stesso giorno basta la frase", () => {
    render(
      <AvvisoCopertura voci={[voce("A", "2026-12-08"), voce("B", "2026-12-08")]} finoA="2026-12-31" />,
    );
    expect(screen.getByText(/Elenco non completo/).textContent).toBe(
      "Elenco non completo: per A e B non ci sono date dopo l'08/12/2026.",
    );
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("non ha violazioni strutturali", async () => {
    const { container } = render(
      <AvvisoCopertura
        voci={[voce("A", null), voce("B", null), voce("C", null), voce("D", null)]}
        finoA="2026-12-31"
      />,
    );
    const v = await axeViolations(container);
    expect(v, describeViolations(v)).toEqual([]);
  });
});
