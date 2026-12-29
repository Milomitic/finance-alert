import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AnalystAction, AnalystPriceTarget } from "@/api/types";

import { AnalystTargetCard } from "./AnalystTargetCard";

/* ─── La card Analyst dichiara su QUALE prezzo calcola l'upside ────────────
 *
 * Il backend ora mette in `price_target.current` l'ultima chiusura
 * memorizzata — la stessa base della card Stock Score — con la sua data in
 * `current_as_of`. Prima era il prezzo allegato da yfinance, vecchio fino a
 * sette giorni, e le due card davano due upside diversi dello stesso target
 * (`backend/tests/test_base_prezzo_unica_fra_schede.py`).
 *
 * Qui si fissa la meta' visibile: il marcatore non dice piu' «ora» (non e' il
 * prezzo live), dice di quale giorno e' la chiusura, e il prezzo e' nella
 * valuta del titolo invece di un `$` scritto a mano.
 */

let pt: AnalystPriceTarget;
let azioni: AnalystAction[] = [];
let quotazione: string | undefined;

vi.mock("@/hooks/useStockFundamentals", () => ({
  useStockFundamentals: () => ({
    isLoading: false,
    data: { currency: quotazione, price_target: pt, analyst_ratings: [], analyst_actions: azioni, fetched_at: null },
  }),
}));

function monta(currency: string) {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <AnalystTargetCard ticker="ENEL.MI" currency={currency} />
    </QueryClientProvider>,
  );
}

describe("AnalystTargetCard — base dell'upside", () => {
  beforeEach(() => {
    pt = { current: 55.41, current_as_of: "2026-09-14", low: 50, mean: 67.43, median: 68, high: 80 };
  });

  it("il marcatore porta la data della chiusura, non «ora»", () => {
    monta("EUR");
    expect(screen.getByText("14/09")).toBeInTheDocument();
    expect(screen.queryByText("ora")).toBeNull();
  });

  it("l'upside e' calcolato sulla chiusura", () => {
    monta("EUR");
    // (67.43 / 55.41 - 1) * 100 = 21.7
    expect(screen.getByText(/\+21\.7%/)).toBeInTheDocument();
  });

  it("il prezzo e' nella valuta del titolo, non in dollari", () => {
    const { container } = monta("EUR");
    expect(container.textContent).not.toContain("$55.41");
  });

  it("senza data la base non finge di essere una chiusura", () => {
    pt = { ...pt, current_as_of: null };
    monta("EUR");
    expect(screen.queryByText("14/09")).toBeNull();
    expect(screen.getByText("prezzo")).toBeInTheDocument();
  });
});

describe("AnalystTargetCard — il target in cima (spostato dalla scheda Stock Score)", () => {
  it("prezzo target e variazione al target, in cima alla scheda", () => {
    pt = { current: 55.41, current_as_of: "2026-09-14", low: 50, mean: 67.43, median: 68, high: 80 };
    monta("EUR");
    expect(screen.getByText("target medio")).toBeInTheDocument();
    expect(screen.getByText(/\+21\.7% al target/)).toBeInTheDocument();
  });

  it("⚠️ senza minimo e massimo il target resta: manca solo la barra", () => {
    // Prima il target stava DENTRO la barra, e un intervallo mancante lo
    // faceva sparire insieme a lei. Controllo negativo: il marcatore della
    // barra («14/09») non c'e', quindi la barra non e' resa davvero.
    pt = { current: 55.41, current_as_of: "2026-09-14", low: null, mean: 40.4, median: null, high: null };
    monta("EUR");
    expect(screen.getByText("target medio")).toBeInTheDocument();
    expect(screen.getByText(/−?-?27\.1% al target/)).toBeInTheDocument();
    expect(screen.queryByText("14/09")).toBeNull();
  });
});

describe("AnalystTargetCard — i target dei singoli analisti", () => {
  it("sono in dollari anche a Milano, mentre il consenso e' in euro (FA-218)", () => {
    // Le righe di RACE.MI sono quelle di RACE: «€465» stava sopra il massimo del consenso.
    pt = { current: 388, current_as_of: "2026-12-28", low: 340, mean: 401, median: 400, high: 430 };
    azioni = [{
      date: "2026-11-25", firm: "UBS", to_grade: "Buy", from_grade: "Buy", action: "main",
      current_price_target: 465, prior_price_target: 450, price_target_action: "Raises",
    } as AnalystAction];
    monta("EUR");
    expect(screen.getByText("$465")).toBeInTheDocument();
    expect(screen.getByTitle(/Target Raises: \$450,00 → \$465,00/)).toBeInTheDocument();
    expect(screen.getByText("€401,00")).toBeInTheDocument();
  });

  it("un target a zero manca, non vale zero dollari", () => {
    azioni = [{
      date: "2026-07-07", firm: "Wolfe Research", to_grade: "Buy", from_grade: "", action: "init",
      current_price_target: 0, prior_price_target: 0, price_target_action: "Announces",
    } as AnalystAction];
    monta("EUR");
    expect(screen.queryByText("$0")).toBeNull();
    expect(screen.queryByTitle(/\$0,00/)).toBeNull();
    expect(screen.getByTitle("Target non fornito da questa fonte")).toBeInTheDocument();
  });

  it("il consenso prende la valuta che dichiara Yahoo, non quella del catalogo", () => {
    quotazione = "USD";
    pt = { current: 154, current_as_of: "2026-12-28", low: 140, mean: 174, median: 175, high: 195 };
    monta("GBP");   // IHG.L: a catalogo in sterline
    expect(screen.getByText("$174,00")).toBeInTheDocument();
    quotazione = undefined;
  });
});
