import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CalendarEvent, EarningsEvent, MoversBlock } from "@/api/types";
import { EarningsTable } from "@/components/calendar/day-detail/EarningsTable";
import { DayCell } from "@/components/calendar/DayCell";
import { EventChip } from "@/components/calendar/EventChip";
import { MonthGrid } from "@/components/calendar/MonthGrid";
import { LiveVolumeMoversCard } from "@/components/dashboard/LiveVolumeMoversCard";
import { MarketTickerTape } from "@/components/dashboard/MarketTickerTape";
import { TopMoversCard } from "@/components/dashboard/TopMoversCard";
import { TooltipProvider } from "@/components/ui/tooltip";
import { axeViolations, describeViolations } from "@/test/axe";

/* Le violazioni che il gate UI leggeva su «/» e «/calendar» (linea di base
 * a11y), riprodotte in jsdom: sono tutte strutturali, quindi qui si vedono. */

vi.mock("@/hooks/useLiveAssets", () => ({
  useLiveAssets: () => ({
    isLoading: false,
    data: {
      assets: [
        { symbol: "^GSPC", name: "S&P 500", quote: null, using_futures: false },
        { symbol: "^NDX", name: "Nasdaq 100", quote: null, using_futures: false },
      ],
    },
  }),
}));
vi.mock("@/hooks/useLiveQuote", () => ({ useLiveQuotes: () => ({ data: undefined }) }));
vi.mock("@/hooks/useLiveUniverseMovers", () => ({
  useLiveUniverseMovers: () => ({ data: undefined }),
}));
vi.mock("@/hooks/useMediaQuery", () => ({
  useIsPhone: () => false,
  useMediaQuery: () => false,
}));

const MOVERS: MoversBlock = {
  gainers: [],
  losers: [],
  volume_spikes: [],
  new_52w_high: [],
  new_52w_low: [],
};

function monta(nodo: React.ReactNode) {
  return render(
    <MemoryRouter>
      <TooltipProvider>{nodo}</TooltipProvider>
    </MemoryRouter>,
  );
}

async function nessunaViolazione(container: HTMLElement) {
  const v = await axeViolations(container);
  expect(describeViolations(v)).toBe("nessuna violazione");
}

describe("home: nastro dei prezzi", () => {
  it("la copia del nastro non mette link nel giro del Tab", async () => {
    const { container } = monta(<MarketTickerTape />);
    const copia = container.querySelector("[aria-hidden='true'] .ticker-track");
    const originali = [...container.querySelectorAll("a")].filter((a) => !copia!.contains(a));
    const copiati = [...copia!.querySelectorAll("a")];
    expect(originali).toHaveLength(2);
    expect(copiati).toHaveLength(2);
    expect(originali.map((a) => a.getAttribute("tabindex"))).toEqual([null, null]);
    expect(copiati.map((a) => a.getAttribute("tabindex"))).toEqual(["-1", "-1"]);
    // Senza quotazione (in CI non c'è rete) ogni «—» porta un bottone di
    // aiuto: due per titolo. Era il nodo che il gate contava davvero.
    const focalizzabili = [...copia!.querySelectorAll("a, button, [tabindex]")];
    expect(focalizzabili).toHaveLength(6);
    expect(focalizzabili.filter((e) => e.getAttribute("tabindex") !== "-1")).toHaveLength(0);
    // Gli originali restano raggiungibili.
    expect(container.querySelectorAll("button:not([tabindex])")).toHaveLength(4);
    await nessunaViolazione(container);
  });
});

describe("home: scelte delle schede dei titoli", () => {
  it("«I più mossi» offre bottoni premibili, non tab senza pannello", async () => {
    const { container } = monta(<TopMoversCard movers={MOVERS} />);
    expect(screen.getByRole("group", { name: "Periodo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1G" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    await nessunaViolazione(container);
  });

  it("«Volumi maggiori» offre bottoni premibili, non tab senza pannello", async () => {
    const { container } = monta(<LiveVolumeMoversCard movers={MOVERS} />);
    expect(screen.getByRole("group", { name: "Ordina per" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "$" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    await nessunaViolazione(container);
  });
});

describe("calendario: etichette su elementi che possono portarle", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 23, 12, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const trimestrale = (ticker: string): CalendarEvent => ({
    kind: "earnings",
    date: "2026-12-23",
    ticker,
    name: `${ticker} Inc`,
    eps_estimate: 1,
    eps_reported: 1.2,
    surprise_pct: 20,
    earnings_when: "pre",
    revenue_estimate: null,
    sector: null,
    market_cap: null,
    currency: "USD",
    market_cap_usd: null,
    revenue_currency: "USD",
    revenue_estimate_currency: "USD",
    eps_currency: "USD",
    eps_usd_rate: 1,
  });

  it("il pallino di oggi nella testata del mese", async () => {
    const { container } = monta(
      <MonthGrid cursor={new Date(2026, 11, 1)} events={[]} selectedDate={null} onSelectDate={() => {}} />,
    );
    expect(screen.getByRole("img", { name: "Oggi" })).toBeInTheDocument();
    expect((await axeViolations(container)).map((v) => v.id)).not.toContain("aria-prohibited-attr");
  });

  it("le icone di una trimestrale pubblicata prima dell'apertura", async () => {
    const { container } = monta(<EventChip event={trimestrale("AAA")} />);
    expect(screen.getByRole("img", { name: "pre-market" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "ha battuto le stime" })).toBeInTheDocument();
    await nessunaViolazione(container);
  });

  it.each([
    ["pre", "pre-market"],
    ["after", "after-market"],
  ] as const)("l'icona %s nella tabella del pannello del giorno", (quando, nome) => {
    monta(
      <EarningsTable
        rows={[{ ...trimestrale("AAA"), earnings_when: quando } as EarningsEvent]}
        sort={{ key: "marketcap", dir: "desc" }}
        onSort={() => {}}
        query=""
        onQueryChange={() => {}}
      />,
    );
    expect(screen.getByRole("img", { name: nome })).toBeInTheDocument();
  });

  it("una casella di soli eventi macro non annida controlli", async () => {
    // La pastiglia macro non porta da nessuna parte: un bottone dentro la
    // casella, che e' gia' un bottone, farebbe salire il conto del gate a ogni
    // giorno con una decisione sui tassi (FA-216).
    const eventi = ["FOMC rate decision", "BoJ rate decision"].map(
      (label) => ({ kind: "macro", date: "2027-01-27", label, importance: "high", region: "US" }) as CalendarEvent,
    );
    const { container } = monta(
      <DayCell
        day={{ iso: "2027-01-27", day: 27, inMonth: true, isWeekend: false, jsDayIndex: 3 }}
        events={eventi}
        isToday={false}
        isSelected={false}
        onSelect={() => {}}
      />,
    );
    expect(screen.getByText("FOMC rate decision")).toBeInTheDocument();
    expect(screen.getByText("BoJ rate decision")).toBeInTheDocument();
    const violazioni = (await axeViolations(container)).map((v) => v.id);
    expect(violazioni).not.toContain("nested-interactive");
    expect(violazioni).not.toContain("aria-prohibited-attr");
  });

  it("«+N altri» in una casella piena", async () => {
    const eventi = Array.from({ length: 8 }, (_, i) => trimestrale(`T${i}`));
    const { container } = monta(
      <DayCell
        day={{ iso: "2026-12-23", day: 23, inMonth: true, isWeekend: false, jsDayIndex: 3 }}
        events={eventi}
        isToday={false}
        isSelected={false}
        onSelect={() => {}}
      />,
    );
    // In jsdom axe non boccia un'etichetta su uno `span` che ha del testo
    // (la mette fra gli «incomplete»): l'attributo si controlla a mano.
    expect(screen.getByText("+2 altri")).not.toHaveAttribute("aria-label");
    // `nested-interactive` (la casella è un bottone che contiene link) resta:
    // è l'arretrato dichiarato in linea di base, non di questo test.
    expect((await axeViolations(container)).map((v) => v.id)).not.toContain("aria-prohibited-attr");
  });
});
