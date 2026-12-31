import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { MicroDataCard } from "./MicroDataCard";

/* FA-225: a mercato aperto «Volume oggi» era il volume di ieri. */

vi.mock("@/hooks/useStockFundamentals", () => ({
  useStockFundamentals: () => ({ isLoading: true, data: undefined }),
}));

const titolo = { currency: "USD", market_cap: 1 } as never;
const kpis = { vol_today: 1000, vol_ratio: 1 } as never;

function etichetta(seduta: string | null) {
  const { unmount } = render(
    <TooltipProvider><MemoryRouter><MicroDataCard ticker="XXX" stock={titolo} kpis={kpis} seduta={seduta} /></MemoryRouter></TooltipProvider>,
  );
  const testo = screen.getByText(/^Volume /).textContent;
  unmount();
  return testo;
}

describe("il volume porta la data della sua seduta", () => {
  it("oggi, un giorno passato, o nessuna data", () => {
    expect(etichetta(new Date().toLocaleDateString("sv-SE"))).toBe("Volume oggi");
    expect(etichetta("2026-01-14")).toBe("Volume 14/01");
    expect(etichetta(null)).toBe("Volume ultima seduta");
  });
});
