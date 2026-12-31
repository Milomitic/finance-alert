import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

/* FA-226: tornando alla home dopo qualche minuto il nastro restava scheletro
 * per sempre, perche' in ascolto dei prezzi c'era solo la ricerca, spenta. Qui
 * il cancello di freschezza e l'hook dei prezzi sono quelli veri. */

const chieste = vi.hoisted(() => [] as string[]);
const vuoto = () => null;

vi.mock("@/hooks/useMarketSummary", () => ({ useMarketSummary: () => ({ data: undefined, isLoading: false }) }));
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
  api: async (url: string) => {
    chieste.push(url);
    return url.startsWith("/api/dashboard/live-assets") ? { assets: [] } : new Promise(() => {});
  },
}));

const { default: Home } = await import("./HomePage");

/** La barra di ricerca: stessa chiave, sempre montata, spenta. */
function RicercaSpenta() {
  useQuery({ queryKey: ["live-assets"], queryFn: () => null, enabled: false });
  return null;
}

describe("un prezzo scaduto viene davvero richiesto", () => {
  it("anche con la ricerca spenta in ascolto sulla stessa chiave", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["live-assets"], { assets: [] }, { updatedAt: Date.now() - 10 * 60_000 });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><RicercaSpenta /><Home /></MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(chieste.filter((u) => u.includes("live-assets")).length).toBeGreaterThanOrEqual(1));
    await waitFor(() => expect(screen.queryByLabelText("Caricamento del nastro dei prezzi")).toBeNull());
  });
});
