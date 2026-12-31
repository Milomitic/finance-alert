import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

/* FA-226 (stati/ST11): una nota non letta appariva vuota, e «Salva» cancellava
 * quella vecchia. */

const stato = vi.hoisted(() => ({ q: {} as Record<string, unknown>, salva: vi.fn() }));
vi.mock("@/hooks/useTitoloConfronti", () => ({
  useNota: () => ({ q: stato.q, salva: { mutate: stato.salva, isPending: false, isError: false } }),
}));

const { NotaTitolo } = await import("./NotaTitolo");

describe("nota non caricata", () => {
  it("niente campo e niente «Salva», solo «Riprova»", async () => {
    stato.q = { data: undefined, isLoading: false, errorUpdateCount: 1, refetch: () => undefined };
    render(<NotaTitolo ticker="AAPL" />);
    await userEvent.click(screen.getByRole("button", { name: "Nota su AAPL" }));
    expect(screen.getByText("Nota non caricata.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Riprova" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
  });

  it("arrivata la nota, il campo parte dal suo testo", async () => {
    stato.q = { data: { testo: "stop sotto il minimo", aggiornata_il: null }, isLoading: false };
    render(<NotaTitolo ticker="AAPL" />);
    await userEvent.click(screen.getByRole("button", { name: /Nota su AAPL/ }));
    expect(screen.getByRole("textbox")).toHaveValue("stop sotto il minimo");
  });
});
