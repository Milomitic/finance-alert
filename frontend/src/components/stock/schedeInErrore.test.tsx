import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AnalystTargetCard } from "./AnalystTargetCard";
import { CompanyOverviewCard } from "./CompanyOverviewCard";
import { FundamentalsCard } from "./FundamentalsCard";
import { InsidersAnalystCard } from "./InsidersAnalystCard";
import { InstitutionalHoldersCard } from "./InstitutionalHoldersCard";
import { MicroDataCard } from "./MicroDataCard";
import { NewsCard } from "./NewsCard";
import { StockScoreCard } from "./StockScoreCard";
import { StockTechnicalCard } from "./StockTechnicalCard";
import { TechnicalKpiCard } from "./TechnicalKpiCard";

/* FA-249: «non c'e'» e «non e' arrivato» sono due frasi diverse. Le query sono
 * quelle vere: a rispondere male e' `fetch`. */

const STOCK = { ticker: "ZZZ", name: "Zeta", country: "US", exchange: "NYSE", industry: "Software", currency: "USD" } as unknown as Parameters<typeof CompanyOverviewCard>[0]["stock"];

const SCHEDE: { nome: string; scheda: () => ReactNode; testo: RegExp; riprova: boolean; menzogna: RegExp }[] = [
  { nome: "fondi", scheda: () => <InstitutionalHoldersCard ticker="ZZZ" />, testo: /caricamento dei fondi/, riprova: true, menzogna: /Nessun fondo/ },
  { nome: "punteggio tecnico", scheda: () => <StockTechnicalCard ticker="ZZZ" />, testo: /caricamento del punteggio tecnico/, riprova: true, menzogna: /non ancora calcolato/ },
  { nome: "punteggio", scheda: () => <StockScoreCard ticker="ZZZ" />, testo: /caricamento dello score/, riprova: true, menzogna: /non ancora calcolato/ },
  { nome: "profilo", scheda: () => <CompanyOverviewCard ticker="ZZZ" stock={STOCK} />, testo: /caricamento del profilo/, riprova: true, menzogna: /Descrizione non disponibile/ },
  { nome: "fondamentali", scheda: () => <FundamentalsCard ticker="ZZZ" />, testo: /caricamento dei fondamentali/, riprova: true, menzogna: /Dati non disponibili/ },
  { nome: "notizie", scheda: () => <NewsCard ticker="ZZZ" />, testo: /caricamento delle notizie/, riprova: true, menzogna: /News non disponibili/ },
  { nome: "indicatori", scheda: () => <TechnicalKpiCard ticker="ZZZ" />, testo: /caricamento degli indicatori/, riprova: true, menzogna: /non disponibili/ },
  { nome: "insider", scheda: () => <InsidersAnalystCard ticker="ZZZ" />, testo: /Fondamentali non caricati/, riprova: false, menzogna: /Nessuna transazione/ },
  { nome: "analisti", scheda: () => <AnalystTargetCard ticker="ZZZ" />, testo: /Fondamentali non caricati/, riprova: false, menzogna: /Nessuna stima/ },
  { nome: "valutazione", scheda: () => <MicroDataCard ticker="ZZZ" stock={STOCK as never} kpis={null as never} />, testo: /Fondamentali non caricati/, riprova: false, menzogna: /P\/E|—|Dati non disponibili/ },
];

function monta(scheda: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const vista = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{scheda}</MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...vista, qc };
}

/** Una risposta buona e senza niente dentro, valida per ogni scheda. */
const VUOTA = {
  ticker: "ZZZ", holders: [], historical: [], items: [], annual: [], quarterly: [], earnings: [],
  insiders: [], analyst_ratings: [], analyst_actions: [], price_target: null, profile: null, micro: {},
};

function rispondiVuoto() {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    new Response(JSON.stringify(String(url).includes("health") ? [] : VUOTA), { status: 200 })));
}

function appendi() {
  const appesa = vi.fn(() => new Promise<Response>(() => {}));
  vi.stubGlobal("fetch", appesa);
  return appesa;
}

function rispondi(stato: number) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "x" }), { status: stato })));
}

afterEach(() => vi.unstubAllGlobals());

describe("scheda titolo: errore non e' vuoto", () => {
  it("copre tutte le schede", () => {
    expect(SCHEDE.length).toBeGreaterThanOrEqual(10);
  });

  it.each(SCHEDE)("$nome: con un 500 dice l'errore e non nega il dato", async ({ scheda, testo, riprova, menzogna }) => {
    rispondi(500);
    const { container } = monta(scheda());
    await waitFor(() => expect(container).toHaveTextContent(testo), { timeout: 3000 });
    expect(container).toHaveTextContent("Il server ha avuto un problema.");
    expect(container).not.toHaveTextContent(menzogna);
    expect(screen.queryByRole("button", { name: "Riprova" }) !== null).toBe(riprova);
  });

  it.each(SCHEDE.filter((s) => !s.nome.startsWith("punteggio")))(
    "$nome: un 404 ha il suo testo",
    async ({ scheda, testo }) => {
      rispondi(404);
      const { container } = monta(scheda());
      await waitFor(() => expect(container).toHaveTextContent(testo), { timeout: 3000 });
      expect(container).toHaveTextContent("Il dato richiesto non esiste.");
    },
  );

  it.each(SCHEDE.filter((s) => s.nome.startsWith("punteggio")))(
    "$nome: un 404 resta «non ancora calcolato»",
    async ({ scheda }) => {
      rispondi(404);
      const { container } = monta(scheda());
      await waitFor(() => expect(container).toHaveTextContent(/non ancora calcolato/), { timeout: 3000 });
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  // I punteggi non hanno una risposta vuota: «non c'e'» e' il 404, provato sopra.
  it.each(SCHEDE.filter((s) => !s.nome.startsWith("punteggio")))(
    "$nome: la risposta vuota ha il suo testo, non quello del guasto",
    async ({ scheda, testo, menzogna }) => {
      rispondiVuoto();
      const { container } = monta(scheda());
      await waitFor(() => expect(container).toHaveTextContent(menzogna), { timeout: 3000 });
      expect(container).not.toHaveTextContent(testo);
    },
  );

  it.each(SCHEDE.filter((s) => s.riprova))(
    "$nome: «Riprova» richiede di nuovo, e intanto l'errore resta",
    async ({ scheda, testo }) => {
      rispondi(500);
      const { container } = monta(scheda());
      const bottone = await screen.findByRole("button", { name: "Riprova" }, { timeout: 3000 });
      const appesa = appendi();
      fireEvent.click(bottone);
      await waitFor(() => expect(bottone).toBeDisabled());
      expect(appesa).toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Riprova" })).toBe(bottone);
      expect(container).toHaveTextContent(testo);
    },
  );

  it.each(SCHEDE.filter((s) => s.nome.startsWith("punteggio")))(
    "$nome: dopo un 404, una nuova richiesta non diventa un errore",
    async ({ scheda }) => {
      rispondi(404);
      const { container, qc } = monta(scheda());
      await waitFor(() => expect(container).toHaveTextContent(/non ancora calcolato/), { timeout: 3000 });
      const appesa = appendi();
      void qc.refetchQueries();
      await waitFor(() => expect(appesa).toHaveBeenCalled());
      await waitFor(() => expect(container).not.toHaveTextContent(/non ancora calcolato/));
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("indicatori: «Riprova» rilancia tutte e due le richieste fallite", async () => {
    rispondi(500);
    monta(<TechnicalKpiCard ticker="ZZZ" />);
    const bottone = await screen.findByRole("button", { name: "Riprova" }, { timeout: 3000 });
    const appesa = appendi();
    fireEvent.click(bottone);
    await waitFor(() => expect(appesa).toHaveBeenCalledTimes(2));
  });
});
