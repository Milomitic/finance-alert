import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EtoroAndamento, EtoroVivo } from "@/api/etoro";
import { axeViolations, describeViolations } from "@/test/axe";

import { ContoEtoroHero } from "./ContoEtoroHero";

/* ─── Il conto eToro in cima alla home (FA-127) ───────────────────────────
 *
 * I numeri sono INVENTATI, come in ogni test sul conto: il repository e'
 * pubblico. jsdom non fa layout: qui si fissano testi, struttura, ARIA e l'altezza dichiarata; lo
 * spostamento vero lo misura il gate CLS.
 */

let andamento: EtoroAndamento | undefined;

vi.mock("@/hooks/useEtoro", () => ({
  useEtoroAndamento: () => ({ data: andamento, isLoading: andamento === undefined }),
}));

const VIVO: EtoroVivo = {
  configurato: true, aggiornato_il: "2026-10-06T10:03:00Z", in_ritardo: false, valuta: "USD",
  valore: 8234.56, valore_ieri: 8765.43, guadagno_giorno: -530.87, guadagno_giorno_pct: -6.06,
  pnl_aperto: 600, margine_usato: 7500, cassa: 100, esposizione: 37000, leva_effettiva: 4.5,
  posizioni: 12,
  strumenti: [
    { instrument_id: 3226, ticker: "SOXL", simbolo: "SOXL", nome: null, guadagno_giorno: -300, pnl: 900, esposizione: 8000, margine: 1600 },
    { instrument_id: 1069, ticker: "SMCI", simbolo: "SMCI", nome: null, guadagno_giorno: 120, pnl: 200, esposizione: 4000, margine: 800 },
    { instrument_id: 99, ticker: null, simbolo: "XYZ", nome: null, guadagno_giorno: -10, pnl: 0, esposizione: 100, margine: 20 },
  ],
};

function monta(v: EtoroVivo = VIVO) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ContoEtoroHero v={v} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  // L'orologio fermo al giorno in cui i dati della fixture sono stati letti: il
  // grafico «1M» filtra la serie rispetto a OGGI, e dal 6 novembre 2026 i punti
  // di settembre e ottobre cadevano fuori dalla finestra (CI rossa su un commit
  // che non toccava il frontend). Solo `Date`: i timer di react-query restano veri.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-06T10:03:00Z"));
  andamento = {
    configurato: true,
    giorni: [
      { giorno: "2026-09-01", valore: 7900, pnl_aperto: 300, fonte: "storico" },
      { giorno: "2026-10-05", valore: 8765.43, pnl_aperto: 900, fonte: "storico" },
    ],
    oggi: [{ istante: "2026-10-06T08:00:00Z", valore: 8600 }],
    periodi: [{ chiave: "1M", dal: "2026-09-05", valore_iniziale: 7900, valore_finale: 8234.56, variazione: 334.56,
      generato: 300, realizzato: 50, flussi: 34.56, generato_pct: 3.8 }],
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ContoEtoroHero", () => {
  it("il valore, il giorno e le quattro grandezze di un conto a leva", () => {
    monta();
    const s = screen.getByRole("region", { name: "Il tuo conto eToro" });
    // Il numero grande e, nella curva, il minimo della scala.
    expect(within(s).getAllByText("$8.234,56")[0].className).toContain("text-[2.35rem]");
    expect(within(s).getByText("−$530,87")).toBeTruthy();
    expect(within(s).getByText("(−6,06%)")).toBeTruthy();
    expect(within(s).getByText("leva effettiva ×4,5")).toBeTruthy();
    // Tolti su richiesta il 2026-10-06: il numero di posizioni sotto il margine
    // e la riga della chiusura di ieri sotto il risultato del giorno.
    expect(within(s).queryByText("12 posizioni")).toBeNull();
    expect(within(s).queryByText(/chiusura di ieri \$/)).toBeNull();
    expect(within(s).getByText(/dal vivo/)).toBeTruthy();
  });

  it("dice quando i numeri sono in ritardo", () => {
    monta({ ...VIVO, in_ritardo: true });
    expect(screen.getByText(/in ritardo/)).toBeTruthy();
  });

  it("ha un'altezza fissa per ogni larghezza (gate CLS)", () => {
    monta();
    const cls = screen.getByRole("region", { name: "Il tuo conto eToro" }).className;
    expect(cls).toContain("h-[700px]");
    expect(cls).toContain("lg:h-[300px]");
  });

  it("sotto la curva il P/L generato, non la variazione del valore", () => {
    monta();
    expect(screen.getByRole("button", { name: "1M" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("+$300,00 (+3,8%)")).toBeTruthy();
    expect(screen.getByText("+$34,56")).toBeTruthy();
    expect(screen.getByRole("img", { name: /Valore del conto, intervallo 1M/ })).toBeTruthy();
  });

  it("su «Oggi» la curva parte dalla chiusura di ieri e sotto c'e' il giorno", () => {
    monta();
    fireEvent.click(screen.getByRole("button", { name: "Oggi" }));
    expect(screen.getByRole("button", { name: "Oggi" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/Dalla chiusura di ieri/)).toBeTruthy();
  });

  it("un intervallo senza periodo lo dice invece di inventare un numero", () => {
    monta();
    fireEvent.click(screen.getByRole("button", { name: "3M" }));
    expect(screen.getByText("Rendimento del periodo non ancora calcolabile.")).toBeTruthy();
  });

  it("senza storico la curva lo dice, mentre carica pulsa", () => {
    andamento = { configurato: true, giorni: [], oggi: [], periodi: [] };
    monta({ ...VIVO, valore: null });
    expect(screen.getByText("Storico non ancora disponibile.")).toBeTruthy();
  });

  it("i movers: in ordine, col link solo se il titolo e' nel catalogo", () => {
    monta();
    expect(screen.getByText("Movers")).toBeTruthy();
    const righe = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(righe.map((r) => r.textContent)).toEqual([
      expect.stringContaining("SOXL"), expect.stringContaining("SMCI"), expect.stringContaining("XYZ"),
    ]);
    expect(within(righe[0]).getByRole("link", { name: "SOXL" }).getAttribute("href")).toBe("/stocks/SOXL");
    expect(within(righe[2]).queryByRole("link")).toBeNull();
  });

  it("i movers riempiono il riquadro: dieci da lg, cinque sul telefono, niente frase in fondo", () => {
    const strumenti = Array.from({ length: 12 }, (_, i) => ({
      instrument_id: i + 1, ticker: `T${i + 1}`, simbolo: `T${i + 1}`, nome: null,
      guadagno_giorno: 100 - i, pnl: 0, esposizione: 100, margine: 20,
    }));
    monta({ ...VIVO, strumenti });
    const righe = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(righe).toHaveLength(10);
    expect(righe.slice(0, 5).every((r) => r.className.split(" ").includes("grid"))).toBe(true);
    expect(righe.slice(5).every((r) => r.className.includes("hidden lg:grid"))).toBe(true);
    expect(screen.queryByText(/calcolato da eToro\./)).toBeNull();
  });

  it("i tre titoli stanno alla stessa altezza", () => {
    // Stessa intestazione a altezza fissa per le tre colonne: prima la curva,
    // che ha i bottoni accanto al titolo, lo portava piu' in basso degli altri.
    monta();
    for (const t of ["Conto eToro", "Movers"]) {
      expect(screen.getByText(t).parentElement!.className).toContain("h-7");
    }
    expect(screen.getByText("Andamento").parentElement!.className).toContain("h-7");
  });

  it("nessuna violazione strutturale", async () => {
    const { container } = monta();
    const v = await axeViolations(container);
    expect(v, describeViolations(v)).toHaveLength(0);
  });
});

describe("ContoEtoroHero compatto (2026-12-01)", () => {
  it("si comprime in una riga, la scelta resta, e si riespande", () => {
    const { unmount } = monta();
    fireEvent.click(screen.getByRole("button", { name: "Comprimi" }));
    const riga = screen.getByRole("region", { name: "Il tuo conto eToro, compatto" });
    // Una riga: niente curva ne' movimenti.
    expect(within(riga).queryByRole("img")).toBeNull();
    expect(within(riga).getByText(/P\/L aperto/)).toBeInTheDocument();
    unmount();

    monta();
    expect(screen.getByRole("region", { name: "Il tuo conto eToro, compatto" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Espandi/ }));
    expect(screen.getByRole("region", { name: "Il tuo conto eToro" })).toBeInTheDocument();
  });
});
