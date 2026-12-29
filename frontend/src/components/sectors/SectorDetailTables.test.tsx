import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { SectorStockRow } from "@/hooks/useSectorDetail";

import { SortableStocksTable } from "./SectorDetailTables";

/* Le capitalizzazioni di un settore sono in valute diverse (FA-218): si mostrano
 * nella loro e si ordinano in dollari. */

const riga = (ticker: string, market_cap: number, currency: string | null, market_cap_usd: number | null) =>
  ({ ticker, name: `${ticker} Inc`, country: null, composite: 50, market_cap, currency, market_cap_usd }) as SectorStockRow;

const RIGHE = [
  riga("COREA.KS", 2.5e12, "KRW", 1.9e9),
  riga("USA", 300e9, "USD", 300e9),
  riga("LONDRA.L", 100e9, "GBP", 128e9),
  riga("IGNOTA", 9e12, null, null),
];

const monta = () => {
  render(<MemoryRouter><SortableStocksTable rows={RIGHE} /></MemoryRouter>);
  return within(screen.getByRole("table"));
};

const ordine = () =>
  within(screen.getByRole("table")).getAllByRole("row").slice(1)
    .map((r) => RIGHE.find((x) => r.textContent?.includes(x.ticker))?.ticker);

describe("SortableStocksTable — capitalizzazione", () => {
  it("ordina in dollari, con l'ignota in fondo nei due versi", () => {
    const colonna = monta().getByText("Mkt cap");
    fireEvent.click(colonna);
    expect(ordine()).toEqual(["USA", "LONDRA.L", "COREA.KS", "IGNOTA"]);
    fireEvent.click(colonna);
    expect(ordine()).toEqual(["COREA.KS", "LONDRA.L", "USA", "IGNOTA"]);
  });

  it("mostra la cifra nella valuta del titolo, e nuda se ignota", () => {
    const tabella = monta();
    for (const cifra of ["₩2,50T", "$300,0B", "£100,0B", "9,00T"]) {
      expect(tabella.getByText(cifra), cifra).toBeInTheDocument();
    }
    expect(tabella.getByText("₩2,50T")).toHaveAttribute("title", expect.stringContaining("$1,9B"));
  });
});
