import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { EMPTY_FILTERS } from "@/lib/screenerFilters";

import { StockFiltersCard } from "./StockFiltersCard";

/* 2026-12-01: la card dei filtri dello screener si comprime in una riga. */

describe("StockFiltersCard comprimibile", () => {
  it("si comprime e si riapre, e ricorda la scelta", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <StockFiltersCard comprimibile state={{ ...EMPTY_FILTERS, aboveEma50: true }} onChange={vi.fn()} filters={undefined} />,
    );
    const aree = () => screen.queryAllByRole("button", { expanded: false }).filter((b) => /Mercato|Fondamentali|Tecnici|Prezzo/.test(b.textContent ?? ""));
    expect(aree().length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Comprimi" }));
    expect(aree()).toHaveLength(0);
    // I chip dei filtri attivi restano: dicono cosa sta filtrando la tabella.
    expect(screen.getByText("1 attivi")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mostra filtri" })).toHaveAttribute("aria-expanded", "false");

    unmount();
    render(<StockFiltersCard comprimibile state={EMPTY_FILTERS} onChange={vi.fn()} filters={undefined} />);
    expect(screen.getByRole("button", { name: "Mostra filtri" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mostra filtri" }));
    expect(aree().length).toBeGreaterThan(0);
  });

  it("senza `comprimibile` (la finestra del telefono) non c'e' il pulsante", () => {
    render(<StockFiltersCard state={EMPTY_FILTERS} onChange={vi.fn()} filters={undefined} />);
    expect(screen.queryByRole("button", { name: "Comprimi" })).toBeNull();
  });
});
