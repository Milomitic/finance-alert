import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { axeViolations, describeViolations } from "@/test/axe";

import CalendarioMacroCard from "./CalendarioMacroCard";

const VOCI = [
  { label: "US CPI release", ultima_data: "2026-12-10", in_scadenza: true, importance: "high" as const },
  { label: "FOMC rate decision", ultima_data: "2027-03-17", in_scadenza: false, importance: "high" as const },
  { label: "BoE rate decision", ultima_data: null, in_scadenza: true, importance: "high" as const },
];

describe("CalendarioMacroCard", () => {
  it("elenca ogni voce con la sua ultima data e segna quelle sotto i 30 giorni", () => {
    render(<CalendarioMacroCard voci={VOCI} />);
    const riga = (nome: string) => screen.getByRole("row", { name: new RegExp(nome) });
    expect(screen.getAllByRole("row")).toHaveLength(1 + VOCI.length);
    expect(within(riga("US CPI")).getByText("10/12/2026")).toBeInTheDocument();
    expect(within(riga("US CPI")).getByLabelText("meno di 30 giorni di date")).toBeInTheDocument();
    expect(within(riga("FOMC")).queryByLabelText("meno di 30 giorni di date")).not.toBeInTheDocument();
    expect(within(riga("BoE")).getByText("nessuna data")).toBeInTheDocument();
    expect(screen.getByText("2 su 3 sotto i 30 giorni")).toBeInTheDocument();
  });

  it("se il server non ha potuto leggere dice che non lo sa", () => {
    render(<CalendarioMacroCard voci={null} />);
    expect(screen.getByText(/non disponibili/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("non ha violazioni strutturali", async () => {
    const { container } = render(<CalendarioMacroCard voci={VOCI} />);
    const v = await axeViolations(container);
    expect(v, describeViolations(v)).toEqual([]);
  });
});
