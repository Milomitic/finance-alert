import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/client";
import { queryClient, riprovaDaSola, riprovaSeHaDati } from "@/lib/query-client";

/* FA-226: un aggiornamento fallito toglieva dalla home tutto il mercato. */

const stato = vi.hoisted(() => ({ mercato: {} as Record<string, unknown> }));
const vuoto = () => null;

vi.mock("@/hooks/useMarketSummary", () => ({ useMarketSummary: () => stato.mercato }));
vi.mock("@/hooks/useDashboardSummary", () => ({ useDashboardSummary: () => ({ data: undefined, isLoading: true }) }));
vi.mock("@/hooks/useEtoro", () => ({ useEtoroVivo: () => ({ data: undefined, isLoading: false }) }));
vi.mock("@/hooks/useMisuraFreschezza", () => ({ useMisuraFreschezza: () => undefined }));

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
vi.mock("@/components/dashboard/AnalystActionsCard", () => ({ AnalystActionsCard: vuoto }));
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
