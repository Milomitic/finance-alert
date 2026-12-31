import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { BreadthMatrixTable } from "./BreadthMatrixTable";
import { MarketStateBadge } from "./MarketStateBadge";
import { PastigliaSessione } from "./PastigliaSessione";

/* FA-225: parole che dicevano il falso o in un'altra lingua. */

const riga = (code: string, advancers: number, decliners: number) => ({
  code, n: 99, advancers, decliners, avg_change_pct: 0, pct_above_ema200: 50, pct_above_ema50: 50,
  rsi_oversold_count: 0, rsi_overbought_count: 0, new_52w_highs: 0, new_52w_lows: 0, volume_spikes_count: 0,
});

describe("etichette di freschezza", () => {
  it("in italiano, e niente pastiglia a mercato chiuso", () => {
    render(<><MarketStateBadge phase="closed" /><MarketStateBadge phase="stale" /></>);
    expect(screen.getByText("Chiuso")).toBeInTheDocument();
    expect(screen.getByText("FERMO")).toBeInTheDocument();
    const { container } = render(<PastigliaSessione fase="closed" haQuotazioni aggiornatoA={Date.now()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("un indice senza rialzi ne' ribassi non scrive «0/0»", () => {
    render(
      <MemoryRouter>
        <BreadthMatrixTable data={[riga("FTSE100", 0, 0), riga("SP500", 3, 2)] as never} />
      </MemoryRouter>,
    );
    expect(screen.queryByText("0/0")).toBeNull();
    expect(screen.getByText("3/2")).toBeInTheDocument();
    expect(screen.getByTitle(/borsa chiusa o dati non arrivati/)).toHaveTextContent("—");
  });
});
