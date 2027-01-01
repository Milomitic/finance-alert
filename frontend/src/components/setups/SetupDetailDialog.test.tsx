import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Setup } from "@/hooks/useSetups";
import { etichettaFattore } from "@/lib/fattori";

import { SetupDetailDialog } from "./SetupDetailDialog";

/* FA-228: da quando si aspetta, quando scade, trimestrale. Numeri inventati. */
vi.mock("@/hooks/useLiveQuote", () => ({ useLiveQuote: () => ({ data: undefined }) }));

function setup(extra: Record<string, unknown> = {}): Setup {
  return {
    id: 1, ticker: "AAA", name: "Prova", detector: "trend_pullback", status: "active", tone: "bull",
    first_seen_at: "2026-12-12T20:00:00Z", pending_until: "2027-01-21", next_earnings_date: null,
    missing: "manca la ripartenza", convenience: 55, proximity: 0.8, distance_atr: 0.4,
    factors: { gate_tagged: 1, trend_strength: 0.5 }, annotations: null, ...extra,
  } as unknown as Setup;
}

const monta = (s: Setup) => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><SetupDetailDialog setup={s} onClose={() => {}} /></MemoryRouter>
  </QueryClientProvider>,
);
const date = () => screen.getByTestId("date-del-setup").textContent;

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-31T12:00:00Z")); });
afterEach(() => vi.useRealTimers());

describe("SetupDetailDialog", () => {
  it("dice da quando si aspetta e quando scade", () => {
    monta(setup());
    expect(date()).toBe("In formazione dal 12 dic · scade il 21 gen");
  });

  it("la trimestrale compare se cade entro la scadenza", () => {
    monta(setup({ next_earnings_date: "2027-01-14" }));
    expect(date()).toBe("In formazione dal 12 dic · scade il 21 gen · trimestrale il 14 gen");
  });

  it("e non se cade dopo", () => {
    monta(setup({ next_earnings_date: "2027-02-10" }));
    expect(date()).not.toContain("trimestrale");
  });

  it("senza scadenza non la inventa", () => {
    monta(setup({ pending_until: null, next_earnings_date: "2027-01-14" }));
    expect(date()).toBe("In formazione dal 12 dic");
  });

  it("un giorno è al singolare", () => {
    monta(setup({ first_seen_at: "2026-12-30T12:00:00Z" }));
    expect(screen.getByText(/in attesa da 1 giorno$/)).toBeInTheDocument();
  });

  it("i fattori hanno nomi italiani e le spiegazioni stanno dietro un comando", () => {
    monta(setup());
    expect(screen.getByText("Media veloce toccata")).toBeInTheDocument();
    expect(screen.queryByText(/gate tagged/)).toBeNull();
    expect(screen.getByRole("button", { name: "Spiegazione: Priorità" })).toBeInTheDocument();
    expect(screen.queryByText(/Ordina la lista per attenzione/)).toBeNull();
  });

  it("porta agli esiti passati del titolo", () => {
    monta(setup());
    expect(screen.getByRole("link", { name: "Esiti passati su AAA" }))
      .toHaveAttribute("href", "/alerts?vista=esiti&esiti=setup&ticker=AAA");
  });

  it("ogni fattore che un detector emette ha un nome", () => {
    const chiavi = [
      "adx_strength", "at_level", "break", "break_decisiveness", "breakout", "breakout_strength", "candle_strength",
      "confirmation", "confirmation_count", "di_spread", "divergence_amplitude", "expansion_strength", "extremity",
      "gap_size", "gate_at_level", "gate_rsi_extreme", "gate_squeeze", "gate_tagged", "hold", "level_distance",
      "level_strength", "momentum", "neckline_break", "pattern_amplitude", "proximity", "resume", "retest_proximity",
      "rsi_extremity", "structure", "surprise_strength", "technical_strength", "tightness", "trend",
      "trend_alignment", "trend_context", "trend_maturity", "trend_strength", "turn", "upgrade_present",
      "volume_strength",
    ];
    expect(chiavi.filter((k) => etichettaFattore(k).includes("_") || etichettaFattore(k) === k.replace(/_/g, " "))).toEqual([]);
  });
});
