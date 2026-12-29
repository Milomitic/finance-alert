import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CellaStoriaOut, StoriaSegnaliOut } from "@/api/schema.gen";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";

import { StoriaSegnali } from "./StoriaSegnali";

/* FA-208 fetta 3: «Sulla storia di X». Chiusa finche' non la si apre, coi due
 * limiti scritti sopra i numeri e il verdetto solo sull'orizzonte proprio. */

const chiamata = vi.fn();
// Il finto restituisce sempre, a lanciare e' il guscio (frontend/CLAUDE.md).
vi.mock("@/api/studio", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  studio: {
    storiaSegnali: async (p: unknown) => {
      const r = chiamata(p);
      if (r instanceof Error) throw r;
      return r;
    },
  },
}));

const misura = (over = {}) => ({
  casi: 24, finestre: 12, media: 0.031, mediana: 0.02, quota_positivi: 0.625,
  intervallo: [0.01, 0.05], p10: -0.05, p90: 0.1, peggiore: -0.1, migliore: 0.2, ...over,
});

const cella = (orizzonte: number, over: Partial<CellaStoriaOut> = {}): CellaStoriaOut => ({
  orizzonte, condizione: misura(), base: misura({ casi: 2000, finestre: 300, media: 0.01, mediana: 0.008 }),
  differenza: 0.021, intervallo_differenza: [0.004, 0.038], verdetto: null, ...over,
});

const risposta = (over: Partial<StoriaSegnaliOut> = {}): StoriaSegnaliOut => ({
  simbolo: "ENI.MI", detector: "trend_pullback", tono: "bull", stato: "pronto", orizzonte_proprio: 63,
  dal: "2017-03-01", al: "2026-12-28", calcolato_il: "2026-12-29T01:00:00+00:00",
  celle: [1, 5, 21, 63].map((h) => cella(h, h === 63 ? { verdetto: "diversa_dalla_base" } : {})),
  ...over,
});

function Url() {
  return <p data-testid="url">{useLocation().search}</p>;
}

function monta(tono: string | null = "bull", url = "/studio?storia=1", qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <StoriaSegnali simbolo="ENI.MI" detector="trend_pullback" tono={tono} />
        <Url />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  chiamata.mockReset();
  chiamata.mockReturnValue(risposta());
});

describe("StoriaSegnali (FA-208)", () => {
  it("chiusa non chiede niente; aperta scrive storia=1 nell'URL e chiede", async () => {
    monta("bull", "/studio?simbolo=ENI.MI");
    const apri = screen.getByRole("button", { name: /Rileggi la storia lunga/ });
    expect(apri).toHaveAttribute("aria-expanded", "false");
    expect(chiamata).not.toHaveBeenCalled();
    fireEvent.click(apri);
    expect(screen.getByTestId("url").textContent).toContain("storia=1");
    await screen.findByRole("group", { name: "63 sedute" });
    expect(chiamata).toHaveBeenCalledWith({ simbolo: "ENI.MI", detector: "trend_pullback", tono: "bull" });
  });

  it("scrive i due limiti sopra i numeri, con le date, e che non si somma ai segnali emessi", async () => {
    monta();
    const limiti = await screen.findByText(/I detector di oggi applicati alle barre dal 1\/3\/2017 al 28\/12\/2026/);
    expect(limiti.textContent).toContain("nessuno ha visto questi segnali allora");
    expect(limiti.textContent).toContain("probabilmente più favorevoli");
    expect(screen.getByText(/sopravvissuti fino a oggi/)).toBeInTheDocument();
    expect(screen.getByText(/non si sommano a quelli dei segnali emessi/)).toBeInTheDocument();
    const prima = screen.getByRole("group", { name: "1 seduta" });
    expect(limiti.compareDocumentPosition(prima) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("nei due versi chiede quale guardare, e solo allora chiede", async () => {
    monta(null);
    expect(chiamata).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ribassisti" }));
    await screen.findByRole("group", { name: "63 sedute" });
    expect(chiamata).toHaveBeenCalledWith({ simbolo: "ENI.MI", detector: "trend_pullback", tono: "bear" });
  });

  it.each([
    ["in_preparazione", /servono alcuni minuti/],
    ["occupato", /un altro titolo/],
    ["non_calcolato", /Non ancora calcolato/],
  ] as const)("stato %s: lo dice e non mostra celle", async (stato, frase) => {
    chiamata.mockReturnValue(risposta({ stato, celle: [], dal: null, al: null }));
    monta();
    expect(await screen.findByText(frase)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /sedut/ })).toBeNull();
  });

  it("un calcolo fallito riparte solo premendo «Riprova»", async () => {
    chiamata.mockReturnValue(risposta({ stato: "fallito", celle: [] }));
    monta();
    const riprova = await screen.findByRole("button", { name: "Riprova" });
    expect(chiamata).toHaveBeenCalledTimes(1);
    chiamata.mockReturnValue(risposta({ stato: "in_preparazione", celle: [] }));
    fireEvent.click(riprova);
    expect(await screen.findByText(/servono alcuni minuti/)).toBeInTheDocument();
    expect(chiamata).toHaveBeenLastCalledWith({ simbolo: "ENI.MI", detector: "trend_pullback", tono: "bull", riprova: 1 });
  });

  it("un rifiuto del server si legge con la sua ragione", async () => {
    const { ApiError } = await import("@/api/client");
    chiamata.mockReturnValue(new ApiError(422, "questo segnale nasce dai fondamentali"));
    monta();
    expect(await screen.findByText(/nasce dai fondamentali/)).toBeInTheDocument();
  });

  it("ogni cella ha casi, base e campione; il verdetto e la differenza solo sull'orizzonte proprio", async () => {
    monta();
    const proprio = await screen.findByRole("group", { name: "63 sedute" });
    const altro = screen.getByRole("group", { name: "5 sedute" });
    const celle = screen.getAllByRole("group", { name: /sedut/ });
    expect(celle).toHaveLength(4);
    for (const g of celle) {
      // Ogni campione nel blocco dei suoi numeri, non in fondo alla cella.
      const casi = within(g).getByRole("group", { name: "Dopo il segnale" }).textContent;
      const base = within(g).getByRole("group", { name: "Sempre" }).textContent;
      expect(casi).toContain("media +3,1% · mediana +2,0%");
      expect(casi).toContain("24 casi · 12 fin.");
      expect(base).toContain("media +1,0% · mediana +0,8%");
      expect(base).toContain("2000 giorni · 300 fin.");
      expect(base).not.toContain("casi");
    }
    expect(within(proprio).getByText("diversa dalla base")).toBeInTheDocument();
    expect(within(proprio).getByText(/\+2,1% a favore/)).toBeInTheDocument();
    expect(within(proprio).getByText(/IC 95%: da \+0,4% a \+3,8%/)).toBeInTheDocument();
    expect(within(altro).queryByText(/a favore|diversa/)).toBeNull();
  });

  it("per un ribassista una differenza positiva e' contro il segnale, senza colore di direzione", async () => {
    chiamata.mockReturnValue(risposta({ tono: "bear" }));
    monta("bear");
    const testo = await screen.findByText(/\+2,1% contro il segnale/);
    expect(testo.className).not.toContain(TESTO_SU);
    expect(testo.className).not.toContain(TESTO_GIU);
  });

  it("sotto 20 casi la quota in positivo e' una frazione, da 20 una percentuale", async () => {
    chiamata.mockReturnValue(risposta({ celle: [
      cella(1, { condizione: misura({ casi: 8, quota_positivi: 0.625 }) }),
      cella(5, { condizione: misura({ casi: 0, media: null, mediana: null, quota_positivi: null }),
        differenza: null, intervallo_differenza: null }),
      cella(21), cella(63),
    ] }));
    monta();
    expect(within(await screen.findByRole("group", { name: "1 seduta" })).getByText(/in positivo 5 su 8/)).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "5 sedute" })).getByText("nessun caso")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "21 sedute" })).getByText(/in positivo 63%/)).toBeInTheDocument();
  });

  describe("mentre il server calcola", () => {
    afterEach(() => vi.useRealTimers());

    const passa = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    it.each(["in_preparazione", "occupato"] as const)("%s: ricontrolla da sola e si ferma a risultato pronto", async (stato) => {
      vi.useFakeTimers();
      chiamata.mockReturnValue(risposta({ stato, celle: [] }));
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const invalidate = vi.spyOn(qc, "invalidateQueries");
      monta("bull", "/studio?storia=1", qc);
      await passa(0);
      expect(chiamata).toHaveBeenCalledTimes(1);
      expect(invalidate).not.toHaveBeenCalled();
      chiamata.mockReturnValue(risposta());
      await passa(10_000);
      await passa(1);
      expect(chiamata).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("group", { name: "63 sedute" })).toBeInTheDocument();
      // A risultato pronto il server ha contato il tentativo: l'avviso si rilegge.
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["studio", "tentativi"] });
      await passa(60_000);
      expect(chiamata).toHaveBeenCalledTimes(2);
    });
  });
});
