import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { EarningsEvent } from "@/api/types";
import { AgendaCompatta } from "@/components/dashboard/AgendaCompatta";
import { TooltipProvider } from "@/components/ui/tooltip";

import { DayDetailPanel } from "./DayDetailPanel";
import { EventChip } from "./EventChip";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";

import { WeekGrid } from "./WeekGrid";

/* FA-213 — ogni cifra di una trimestrale nella sua valuta, e l'ordine in
 * dollari. Prima tutto portava un «$»: Samsung usciva a «$1159.77T» e stava
 * davanti ad Apple, e i ricavi di TSMC in dollari taiwanesi erano dollari. */

const GIORNO = "2027-01-28"; // giovedi'

function ev(ticker: string, extra: Partial<EarningsEvent> = {}): EarningsEvent {
  return {
    kind: "earnings", date: GIORNO, ticker, name: `${ticker} Inc`,
    eps_estimate: null, revenue_estimate: null, sector: null,
    market_cap: null, currency: null, market_cap_usd: null,
    revenue_currency: null, revenue_estimate_currency: null, eps_currency: null, eps_usd_rate: null, ...extra,
  };
}

const SAMSUNG = ev("005930.KS", {
  market_cap: 1_159_770_000_000_000, currency: "KRW", market_cap_usd: 892_130_000_000,
  eps_estimate: 2625.01, eps_currency: "KRW", eps_usd_rate: 1 / 1300,
});
const APPLE = ev("AAPL", {
  market_cap: 5_023_000_000_000, currency: "USD", market_cap_usd: 5_023_000_000_000,
  eps_estimate: 2.92, eps_currency: "USD", eps_usd_rate: 1,
});
const TSMC = ev("TSM", {
  market_cap: 1_800_000_000_000, currency: "USD", market_cap_usd: 1_800_000_000_000,
  eps_estimate: 5.16, eps_currency: "USD", eps_usd_rate: 1,
  revenue_estimate: 1_250_000_000_000, revenue_currency: "TWD", revenue_estimate_currency: "TWD",
});
const IGNOTA = ev("IGNOTA", { market_cap: 9e15, eps_estimate: -0.21, revenue_estimate: 4e9 });

const monta = (ui: ReactElement) =>
  render(<MemoryRouter><TooltipProvider delayDuration={0}>{ui}</TooltipProvider></MemoryRouter>);

const pannello = (eventi: EarningsEvent[]) =>
  monta(<DayDetailPanel date={GIORNO} events={eventi} onClose={() => {}} />);

/** I ticker delle righe della tabella, nell'ordine in cui si leggono. */
const ordine = () =>
  screen.getAllByRole("link").map((a) => decodeURIComponent(a.getAttribute("href")!.split("/").pop()!));

const riga = (ticker: string) =>
  screen.getAllByRole("link").find((a) => a.getAttribute("href") === `/stocks/${encodeURIComponent(ticker)}`)!;

describe("il dettaglio del giorno", () => {
  it("ordina per capitalizzazione in dollari, in tutti e due i versi", () => {
    pannello([IGNOTA, SAMSUNG, TSMC, APPLE]);
    expect(ordine()).toEqual(["AAPL", "TSM", "005930.KS", "IGNOTA"]);
    fireEvent.click(screen.getByRole("columnheader", { name: "Cap" }));
    // Chi non ha una cifra confrontabile resta in fondo anche al contrario.
    expect(ordine()).toEqual(["005930.KS", "TSM", "AAPL", "IGNOTA"]);
  });

  it("spareggia in dollari anche quando si ordina per altro", () => {
    // «Ultimo» e' vuoto per tutti: decide lo spareggio.
    const { unmount } = pannello([SAMSUNG, APPLE, TSMC]);
    fireEvent.click(screen.getByRole("columnheader", { name: "Ultimo" }));
    expect(ordine()).toEqual(["AAPL", "TSM", "005930.KS"]);
    unmount();
    // E a parita' di valore.
    pannello([SAMSUNG, APPLE, TSMC].map((e) => ({ ...e, surprise_pct: 3 })));
    fireEvent.click(screen.getByRole("columnheader", { name: "Sorpresa" }));
    expect(ordine()).toEqual(["AAPL", "TSM", "005930.KS"]);
  });

  it("ordina anche gli EPS in dollari, e chi non ha un cambio va in fondo", () => {
    // Samsung: 2.625 won sono due dollari, meno di Apple e di TSMC.
    const pubblicati = [IGNOTA, SAMSUNG, APPLE, TSMC].map((e) => ({ ...e, eps_reported: e.eps_estimate }));
    for (const colonna of ["Atteso", "Ultimo"]) {
      const { unmount } = pannello(pubblicati);
      fireEvent.click(screen.getByRole("columnheader", { name: colonna }));
      expect(ordine()).toEqual(["TSM", "AAPL", "005930.KS", "IGNOTA"]);
      unmount();
    }
  });

  it("scrive ogni cifra nella sua valuta, e il cambio nel suggerimento", () => {
    pannello([SAMSUNG, APPLE, TSMC]);
    const s = within(riga("005930.KS"));
    expect(s.getByText("₩1159,77T")).toHaveAttribute("title", "≈ $892,1B — il valore su cui si ordina");
    expect(s.getByText("₩2625,01")).toBeInTheDocument();
    // In dollari il suggerimento ripeterebbe la cifra.
    expect(within(riga("AAPL")).getByText("$5,02T")).not.toHaveAttribute("title");
    expect(within(riga("AAPL")).getByText("$2,92")).toBeInTheDocument();
  });

  it("una valuta ignota lascia la cifra nuda", () => {
    pannello([IGNOTA]);
    const r = riga("IGNOTA");
    expect(within(r).getByText("9000,00T")).not.toHaveAttribute("title");
    expect(within(r).getByText("−0,21")).toBeInTheDocument();
    expect(r.textContent).not.toContain("$");
  });
});

describe("le altre viste", () => {
  it("la settimana: EPS e ricavi in due valute diverse", () => {
    monta(
      <WeekGrid
        cursor={new Date(2027, 0, 28)}
        events={[
          TSMC,
          ev("BABA", {
            eps_estimate: 15, eps_reported: 16.5, surprise_pct: 10, eps_currency: "CNY",
            revenue_estimate: 2.6e11, revenue_reported: 2.7e11,
            revenue_currency: "CNY", revenue_estimate_currency: "CNY",
          }),
        ]}
        selectedDate={null}
        onSelectDate={() => {}}
      />,
    );
    expect(screen.getByText("stim. $5,16")).toBeInTheDocument();
    expect(screen.getByText("stim. TWD 1,25T")).toBeInTheDocument();
    expect(screen.getByText("CN¥16,50")).toBeInTheDocument();
    expect(screen.getByText("vs CN¥15,00")).toBeInTheDocument();
    expect(screen.getByText("CN¥270,0B")).toBeInTheDocument();
    expect(screen.getByText("vs CN¥260,0B")).toBeInTheDocument();
  });

  it("la settimana: i ricavi si colorano contro la loro stima, non con l'EPS", () => {
    const uscita = (ticker: string, sorpresa: number, extra: Partial<EarningsEvent>) => ev(ticker, {
      eps_estimate: 1, eps_reported: 1 + sorpresa / 100, surprise_pct: sorpresa, eps_currency: "USD",
      revenue_currency: "USD", revenue_estimate_currency: "USD", ...extra,
    });
    monta(
      <WeekGrid
        cursor={new Date(2027, 0, 28)}
        events={[
          uscita("WMT", 9, { revenue_reported: 187.9e9, revenue_estimate: 188.6e9 }),
          uscita("CRH", -4, { revenue_reported: 10.8e9, revenue_estimate: 10.7e9 }),
          uscita("SOLO", 9, { revenue_reported: 3.3e9 }),
          // Pubblicato in reais e stima in dollari: non si confrontano.
          uscita("VALE", 9, { revenue_reported: 53.1e9, revenue_estimate: 10.3e9, revenue_currency: "BRL" }),
        ]}
        selectedDate={null}
        onSelectDate={() => {}}
      />,
    );
    expect(screen.getByText("$187,9B")).toHaveClass(...TESTO_GIU.split(" "));
    expect(screen.getByText("$10,8B")).toHaveClass(...TESTO_SU.split(" "));
    for (const cifra of ["$3,3B", "R$53,1B"]) {
      expect(screen.getByText(cifra)).toHaveClass("text-foreground");
    }
    expect(screen.getByText("vs $10,3B")).toBeInTheDocument();
    // La riga intera, per quando la colonna la taglia.
    expect(screen.getByTitle("Ricavi $187,9B vs $188,6B")).toBeInTheDocument();
    expect(screen.getByTitle("EPS $0,96 vs $1,00")).toBeInTheDocument();
  });

  it("la pastiglia del mese, nel riquadro che si apre", async () => {
    monta(<EventChip event={{ ...SAMSUNG, eps_reported: 2700, surprise_pct: 2.9 }} />);
    fireEvent.focus(screen.getByRole("link"));
    const t = await screen.findByRole("tooltip");
    expect(t).toHaveTextContent("₩2625,01");
    expect(t).toHaveTextContent("₩2700,00");
    expect(t).toHaveTextContent("₩1159,77T");
    expect(t.textContent).not.toContain("$");
  });

  it("l'agenda della home", () => {
    const giorno = (trimestrali: EarningsEvent[]) => ({
      giorno: GIORNO, distanza: 0, macro: [],
      trimestrali: trimestrali.map((evento) => ({ evento, rilevanza: null })),
    });
    monta(
      <AgendaCompatta
        stato="pronto"
        giorni={[giorno([SAMSUNG, ev("NVO", {
          eps_estimate: 4.91, eps_reported: 5, surprise_pct: 1.8, eps_currency: "DKK",
        })])]}
      />,
    );
    expect(screen.getByText("₩2625,01")).toBeInTheDocument();
    expect(screen.getByText("DKr5,00")).toBeInTheDocument();
    expect(screen.getByText("vs DKr4,91")).toBeInTheDocument();
  });
});
