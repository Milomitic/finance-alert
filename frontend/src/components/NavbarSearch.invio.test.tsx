import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NavbarSearch } from "./NavbarSearch";

/* FA-222: Invio premuto subito apriva il titolo cercato PRIMA, perche' in lista
 * c'erano ancora i risultati vecchi. */

vi.mock("@/api/client", async () => ({
  ...(await vi.importActual<typeof import("@/api/client")>("@/api/client")),
  api: async (url: string) => {
    if (url.startsWith("/api/stocks/search")) {
      const q = new URL(url, "http://x").searchParams.get("q") ?? "";
      await new Promise((r) => setTimeout(r, 250));
      // Cercando «MSFT» il ticker identico non e' il primo dei risultati.
      const tickers = q === "MSFT" ? ["MSFTX", "MSFT"] : [q];
      return { items: tickers.map((t) => ({ stock: { ticker: t, name: `${t} Inc` } })), total: tickers.length, has_more: false };
    }
    if (url.startsWith("/api/dashboard/live-assets")) {
      return { assets: [{ symbol: "^VIX", name: "Indice di volatilita VIX" }] };
    }
    return null;
  },
}));

function Dove() {
  return <output data-testid="dove">{useLocation().pathname}</output>;
}

const passa = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const campo = () => screen.getByRole("combobox");
const scrivi = (v: string) => fireEvent.change(campo(), { target: { value: v } });
const invio = () => fireEvent.keyDown(campo(), { key: "Enter" });
const dove = () => screen.getByTestId("dove").textContent;

describe("NavbarSearch — Invio", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  function monta() {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><NavbarSearch /><Dove /></MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.focus(campo());
  }

  it("alla prima e alla seconda ricerca apre il titolo scritto adesso", async () => {
    monta();
    scrivi("AAPL");
    invio();
    await passa(700);
    expect(dove()).toBe("/stocks/AAPL");

    fireEvent.focus(campo());
    scrivi("MSFT");
    await passa(100);
    invio();
    expect(dove()).toBe("/stocks/AAPL"); // non si apre ancora niente
    await passa(700);
    expect(dove()).toBe("/stocks/MSFT"); // e fra i risultati, quello esatto
  });

  it("a risultati arrivati, Invio apre il ticker identico anche se sopra c'e' un mercato", async () => {
    monta();
    scrivi("V");
    // Due passi: la richiesta parte solo dopo il ridisegno che segue l'attesa.
    await passa(400);
    await passa(500);
    expect(screen.getByRole("option", { name: /V Inc/ })).toBeInTheDocument();
    invio();
    expect(dove()).toBe("/stocks/V");
  });

  it("scegliere un'altra riga annulla l'invio in sospeso", async () => {
    monta();
    scrivi("V");
    await passa(10);
    invio(); // in sospeso: il mercato e' gia' in lista, il titolo no
    await passa(20);
    fireEvent.click(screen.getByRole("option", { name: /VIX/ }));
    const scelto = dove();
    expect(scelto).toMatch(/^\/markets\//);
    await passa(900);
    expect(dove()).toBe(scelto);
  });

  it("Esc annulla l'invio in sospeso", async () => {
    monta();
    scrivi("AAPL");
    invio();
    fireEvent.keyDown(campo(), { key: "Escape" });
    await passa(900);
    expect(dove()).toBe("/");
  });

  it("cambiare il testo annulla l'invio in sospeso", async () => {
    monta();
    scrivi("AAPL");
    invio();
    scrivi("AAP");
    await passa(900);
    expect(dove()).toBe("/");
  });
});
