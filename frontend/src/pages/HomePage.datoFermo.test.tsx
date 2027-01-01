import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/client";
import { queryClient, riprovaDaSola, riprovaSeHaDati } from "@/lib/query-client";

/* FA-226: un aggiornamento fallito toglieva dalla home tutto il mercato. */

const stato = vi.hoisted(() => ({
  mercato: {} as Record<string, unknown>,
  etoro: { data: undefined, isLoading: false } as Record<string, unknown>,
}));
const vuoto = () => null;

vi.mock("@/hooks/useMarketSummary", () => ({ useMarketSummary: () => stato.mercato }));
vi.mock("@/hooks/useDashboardSummary", () => ({ useDashboardSummary: () => ({ data: undefined, isLoading: true }) }));
vi.mock("@/hooks/useEtoro", () => ({ useEtoroVivo: () => stato.etoro }));
vi.mock("@/lib/contoAtteso", () => ({ contoAtteso: () => true, ricordaConto: () => undefined }));
vi.mock("@/components/dashboard/ContoEtoroHero", async () => ({
  ...(await vi.importActual<typeof import("@/components/dashboard/ContoEtoroHero")>("@/components/dashboard/ContoEtoroHero")),
  ContoEtoroHero: ({ v }: { v: { in_ritardo: boolean } }) => <p>{v.in_ritardo ? "conto fermo" : "conto dal vivo"}</p>,
}));
vi.mock("@/hooks/useMisuraFreschezza", () => ({ useMisuraFreschezza: () => undefined }));
const vecchie = vi.hoisted(() => ({ chiavi: [] as string[][], ferme: [] as string[][] }));
vi.mock("@/lib/freschezzaHome", () => ({
  dividiScadute: () => ({
    trattenute: vecchie.chiavi.map((chiave) => ({ chiave })),
    ferme: vecchie.ferme.map((chiave) => ({ chiave })),
  }),
}));

vi.mock("@/components/dashboard/AlertsCompactPanel", () => ({ AlertsCompactPanel: vuoto }));
vi.mock("@/components/dashboard/BreadthMatrixTable", () => ({ BreadthMatrixTable: vuoto }));
vi.mock("@/components/dashboard/LiveVolumeMoversCard", () => ({ LiveVolumeMoversCard: vuoto }));
vi.mock("@/components/dashboard/DallUltimaVisitaStrip", () => ({ DallUltimaVisitaStrip: vuoto }));
vi.mock("@/components/dashboard/PreferitiStrip", () => ({ PreferitiStrip: vuoto }));
vi.mock("@/components/dashboard/SuiTuoiTitoliCard", () => ({ SuiTuoiTitoliCard: vuoto }));
vi.mock("@/components/dashboard/MarketEventsRail", () => ({ MarketEventsRail: vuoto }));
vi.mock("@/components/dashboard/MarketTickerTape", () => ({ MarketTickerTape: vuoto }));
vi.mock("@/components/dashboard/MarketPulseJumbotron", () => ({
  MarketPulseJumbotron: ({ global }: { global?: unknown }) => <p>{global ? "mercato presente" : "mercato assente"}</p>,
}));
const analisti = vi.hoisted(() => ({ rotti: false }));
vi.mock("@/components/dashboard/AnalystActionsCard", () => ({
  AnalystActionsCard: () => {
    if (analisti.rotti) throw new Error("risposta malformata");
    return null;
  },
}));
vi.mock("@/components/dashboard/ScanHeaderButton", () => ({ ScanHeaderButton: vuoto }));
vi.mock("@/components/dashboard/TopMoversCard", () => ({ TopMoversCard: vuoto }));
vi.mock("@/components/dashboard/TopPicksCard", () => ({ TopPicksCard: vuoto }));
vi.mock("@/components/dashboard/SectorsHeatmapCard", () => ({ SectorsHeatmapCard: vuoto }));
vi.mock("@/components/dashboard/SuperinvestorPicksCard", () => ({ SuperinvestorPicksCard: vuoto }));
vi.mock("@/components/dashboard/OperazioniFondiCard", () => ({ OperazioniFondiCard: vuoto }));
vi.mock("@/api/client", async () => ({
  ...(await vi.importActual<typeof import("@/api/client")>("@/api/client")),
  api: () => new Promise(() => {}),
}));

const { default: Home } = await import("./HomePage");

const buono = {
  available: true, global: {}, by_index: [], movers: {}, rsi_distribution: {}, sectors: [],
  computed_at: "2026-01-14T10:00:00Z",
};

function monta() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter><Home /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("home e aggiornamento fallito", () => {
  it("con i dati in memoria il mercato resta, con la riga «Dati delle»", async () => {
    stato.mercato = {
      data: buono, isLoading: false, isError: true, isRefetchError: true, isFetching: false,
      dataUpdatedAt: Date.parse("2026-01-14T14:46:00"), refetch: () => undefined,
    };
    monta();
    expect(await screen.findByText("mercato presente")).toBeInTheDocument();
    expect(screen.getByText(/Dati delle 14:46 del 14\/01/)).toBeInTheDocument();
    expect(screen.queryByText(/Errore nel caricamento del riepilogo/)).toBeNull();
  });

  it("senza dati l'errore resta anche mentre riprova", async () => {
    stato.mercato = {
      data: undefined, isLoading: true, isError: false, errorUpdateCount: 1, isFetching: true,
      refetch: () => undefined,
    };
    monta();
    expect(await screen.findByText(/Errore nel caricamento del riepilogo/)).toBeInTheDocument();
    expect(screen.getByText("Riprova").closest("button")).toBeDisabled();
  });
});

describe("la query in errore riprova da sola", () => {
  const q = (error: unknown, errorUpdateCount = 1) => ({ state: { error, errorUpdateCount } });

  it("su rete e 5xx, sempre piu' di rado; mai sui 4xx o senza errore", () => {
    expect(riprovaDaSola(q(new ApiError(503, "x")))).toBe(15_000);
    expect(riprovaDaSola(q(new TypeError("rete"), 2))).toBe(30_000);
    expect(riprovaDaSola(q(new ApiError(500, "x"), 9))).toBe(60_000);
    expect(riprovaDaSola(q(new ApiError(401, "x")))).toBe(false);
    expect(riprovaDaSola(q(new ApiError(404, "x")))).toBe(false);
    expect(riprovaDaSola(q(null))).toBe(false);
  });

  it("il client usa il predefinito, che senza dati non riprova", () => {
    expect(queryClient.getDefaultOptions().queries?.refetchInterval).toBe(riprovaSeHaDati);
    expect(riprovaSeHaDati(q(new ApiError(503, "x")))).toBe(false);
    expect(riprovaSeHaDati({ state: { error: new ApiError(503, "x"), errorUpdateCount: 1, data: {} } })).toBe(15_000);
  });
});

/* FA-226, fetta 4: con eToro guasto il conto spariva e la pagina saliva di 700px,
 * poi a ogni tentativo scendeva e risaliva. */
describe("il conto quando eToro non risponde", () => {
  const mercato = { data: buono, isLoading: false, isError: false, refetch: () => undefined };
  // La pagina sta sotto la barra di avvio (`inert`): per etichetta, non per ruolo.
  const alto = () => screen.getByLabelText("Il tuo conto eToro");

  it.each([
    ["dopo l'errore", { data: undefined, isLoading: false, isError: true, errorUpdateCount: 1, isFetching: false }],
    ["mentre riprova", { data: undefined, isLoading: true, isError: false, errorUpdateCount: 2, isFetching: true }],
  ])("%s il posto resta, alto uguale, senza scheletro", async (_nome, q) => {
    stato.mercato = mercato;
    stato.etoro = { ...q, refetch: () => undefined };
    monta();
    await screen.findByText("mercato presente");
    expect(alto().className).toContain("h-[700px]");
    expect(screen.queryByLabelText("Caricamento del conto eToro")).toBeNull();
  });

  it("al primo tentativo c'e' lo scheletro", async () => {
    stato.mercato = mercato;
    stato.etoro = { data: undefined, isLoading: true, isError: false, errorUpdateCount: 0 };
    monta();
    expect(await screen.findByLabelText("Caricamento del conto eToro")).toBeInTheDocument();
  });

  it("con il conto in memoria e l'aggiornamento fallito i valori restano, detti fermi", async () => {
    stato.mercato = mercato;
    stato.etoro = {
      data: { configurato: true, valore: 1, in_ritardo: false }, isLoading: false, isError: true,
      isRefetchError: true, errorUpdateCount: 1,
    };
    monta();
    expect(await screen.findByText("conto fermo")).toBeInTheDocument();
  });
});

describe("il conto lasciato passare dal cancello (FA-249)", () => {
  it("non si dice «dal vivo»", async () => {
    stato.mercato = { data: buono, isLoading: false, isError: false, refetch: () => undefined };
    stato.etoro = { data: { configurato: true, valore: 1, in_ritardo: false }, isLoading: false };
    vecchie.ferme = [["etoro", "vivo"]];
    try {
      monta();
      expect(await screen.findByText("conto fermo")).toBeInTheDocument();
    } finally {
      vecchie.ferme = [];
    }
  });
});

describe("una scheda che lancia (FA-249)", () => {
  it("non porta via la home", async () => {
    stato.mercato = { data: buono, isLoading: false, isError: false, refetch: () => undefined };
    const spia = vi.spyOn(console, "error").mockImplementation(() => undefined);
    analisti.rotti = true;
    try {
      monta();
      expect(await screen.findByText("Questa scheda non si è caricata.")).toBeInTheDocument();
      expect(document.querySelector("h1")).toHaveTextContent("Dashboard");
      expect(screen.getByText("mercato presente")).toBeInTheDocument();
    } finally {
      analisti.rotti = false;
      spia.mockRestore();
    }
  });
});

/* FA-226, fetta 5: tornando dopo due minuti spariva tutta la pagina. */
describe("tornando con un dato scaduto", () => {
  it("si copre solo chi lo legge, il resto resta montato", async () => {
    stato.mercato = { data: buono, isLoading: false, isError: false, refetch: () => undefined };
    stato.etoro = { data: { configurato: true, valore: 1, in_ritardo: false }, isLoading: false };
    vecchie.chiavi = [["etoro", "vivo"]];
    monta();
    expect(await screen.findByLabelText("Caricamento del conto eToro")).toBeInTheDocument();
    expect(screen.getByText("mercato presente")).toBeInTheDocument();
    expect(screen.queryByText("conto dal vivo")).toBeNull();
    vecchie.chiavi = [];
  });
});
