import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { Alert } from "@/api/types";

import { SegnaliRighe } from "./SegnaliRighe";

/* FA-227: su telefono prezzo, forza e P/L dal segnale stanno nella riga. */

const segnale = {
  id: 1, ticker: "ZZZ", currency: "USD", trigger_price: 100, signal_date: "2026-01-14",
  triggered_at: "2026-01-14T00:00:00Z", rule_kind: "signal",
  snapshot: { horizon: "long", strength: 62, first_price: 100, tone: "bull", signal_name: "trend_pullback" },
} as unknown as Alert;

describe("SegnaliRighe", () => {
  it("dice orizzonte, forza, prezzo e la perdita dal segnale, e si apre al tocco", async () => {
    const apri = vi.fn();
    render(<SegnaliRighe alerts={[segnale]} prezzoAttuale={90} onRowClick={apri} />);
    const riga = screen.getByRole("button");
    expect(riga).toHaveTextContent("Lungo");
    expect(riga).toHaveTextContent("Forza 62%");
    expect(riga).toHaveTextContent("da $100");
    expect(riga).toHaveTextContent("−10.0%");
    await userEvent.click(riga);
    expect(apri).toHaveBeenCalledWith(segnale);
  });
});
