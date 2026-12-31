import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SectorStockRow } from "@/hooks/useSectorDetail";

import { SortableStocksTable } from "./SectorDetailTables";

/* FA-222: 8 aziende su telefono e 12 altrove, poi 20 per tocco. */

const RIGHE = Array.from(
  { length: 60 },
  (_, i) =>
    ({ ticker: `T${i}`, name: `Societa' ${i}`, country: null, composite: 60 - i }) as SectorStockRow,
);

function schermo(telefono: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: telefono && query === "(max-width: 639px)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

const monta = () => render(<MemoryRouter><SortableStocksTable rows={RIGHE} /></MemoryRouter>);
const inTabella = () => within(screen.getByRole("table")).getAllByRole("row").length - 1;

describe("SortableStocksTable — tetto all'elenco", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("su telefono parte da 8 e aggiunge 20 per tocco, col totale scritto", () => {
    schermo(true);
    monta();
    expect(inTabella()).toBe(8);
    fireEvent.click(screen.getByRole("button", { name: "Mostra altre 20 (60 in tutto)" }));
    expect(inTabella()).toBe(28);
    const nuova = within(screen.getByRole("table")).getAllByRole("link")[8];
    expect(document.activeElement).toBe(nuova);
  });

  it("altrove parte da 12", () => {
    schermo(false);
    monta();
    expect(inTabella()).toBe(12);
  });
});

describe("SortableStocksTable — fuoco sulle schede del telefono", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /* jsdom non applica il CSS: tabella e schede ci sono entrambe e vince l'ultimo
   * `focus()`. Nel browser quella nascosta lo ignora, quindi devono riceverlo
   * entrambe. */
  it("il nono collegamento delle schede riceve il fuoco, non solo la tabella", () => {
    schermo(true);
    monta();
    const spia = vi.spyOn(HTMLElement.prototype, "focus");
    fireEvent.click(screen.getByRole("button", { name: "Mostra altre 20 (60 in tutto)" }));
    const fuoriTabella = spia.mock.contexts.filter((el) => !(el as HTMLElement).closest("table"));
    expect(fuoriTabella.map((el) => (el as HTMLElement).getAttribute("href"))).toEqual(["/stocks/T8"]);
  });
});
