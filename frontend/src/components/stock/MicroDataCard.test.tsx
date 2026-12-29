import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Fundamentals, Stock, StockKpis } from "@/api/types";
import { TooltipProvider } from "@/components/ui/tooltip";

import { MicroDataCard } from "./MicroDataCard";

/* Ogni cifra nella valuta della sua famiglia (FA-218). La scheda scriveva «$» su
 * tutti i totali: sbagliato per i 311 titoli che non hanno i conti in dollari. */

let dati: Partial<Fundamentals> = {};
vi.mock("@/hooks/useStockFundamentals", () => ({
  useStockFundamentals: () => ({ isLoading: false, data: dati }),
}));

const MICRO = {
  enterprise_value: 160e9, book_value: 11, eps_trailing: 2.5, eps_forward: 3.5, eps_current_year: 4.5,
  total_revenue: 500e9, revenue_per_share: 90, gross_profits: 240e9, net_income_to_common: 60e9, ebitda: 250e9,
  total_cash: 50e9, total_cash_per_share: 9, total_debt: 350e9, free_cashflow: -90e9, dividend_rate: 1.2, operating_cashflow: 180e9,
} as Fundamentals["micro"];

/** Il valore accanto all'etichetta: la riga ha due sole celle. */
const cella = (etichetta: string) => screen.getByText(etichetta).nextElementSibling?.textContent;

const monta = (valute: Partial<Fundamentals>, quotazione: string | null = "USD") => {
  dati = { micro: MICRO, currency: quotazione, ...valute };
  render(
    <TooltipProvider>
      {/* Il catalogo puo' sbagliare (IHG.L): vale la valuta che arriva coi dati. */}
      <MicroDataCard ticker="X" stock={{ currency: "GBP", market_cap: 100e9 } as Stock} kpis={{} as StockKpis} />
    </TooltipProvider>,
  );
};

const TOTALI: [string, string][] = [
  ["Total Revenue", "500,0B"], ["Gross profits", "240,0B"], ["Net income", "60,0B"], ["EBITDA", "250,0B"],
  ["Total cash", "50,0B"], ["Total debt", "350,0B"], ["Operating CF", "180,0B"],
];

describe("MicroDataCard — valute", () => {
  it("tre valute su un titolo solo: conti, quotazione, stime", () => {
    monta({ financial_currency: "BRL", eps_currency: "CNY" });
    for (const [voce, cifra] of TOTALI) expect(cella(voce), voce).toBe(`R$${cifra}`);
    expect(cella("Free Cash Flow")).toBe("−R$90,0B");
    expect(cella("Revenue/share")).toBe("R$90,00");
    expect(cella("Cash/share")).toBe("R$9,00");
    expect(cella("Enterprise Value")).toBe("$160,0B");
    expect(cella("Market cap")).toBe("$100,0B");
    expect(cella("Book Value/share")).toBe("$11,00");
    expect(cella("Dividend rate")).toBe("$1,20");
    expect(cella("EPS (TTM)")).toBe("$2,50");
    expect(cella("EPS (Forward)")).toBe("$3,50");
    expect(cella("EPS (curr. yr)")).toBe("CN¥4,50");
  });

  it("un titolo americano resta in dollari", () => {
    monta({ financial_currency: "USD", eps_currency: "USD" });
    for (const [voce, cifra] of TOTALI) expect(cella(voce), voce).toBe(`$${cifra}`);
    expect(cella("Enterprise Value")).toBe("$160,0B");
    expect(cella("EPS (curr. yr)")).toBe("$4,50");
  });

  it("una valuta ignota lascia la cifra nuda, mai in dollari", () => {
    monta({ financial_currency: null, eps_currency: null });
    for (const [voce, cifra] of TOTALI) expect(cella(voce), voce).toBe(cifra);
    expect(cella("Enterprise Value")).toBe("160,0B");
    expect(cella("Revenue/share")).toBe("90,00");
    expect(cella("EPS (curr. yr)")).toBe("4,50");
  });
});
