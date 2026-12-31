import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import type { Alert } from "@/api/types";

import { AlertDetailDialog } from "./AlertDetailDialog";

/* FA-228: la finestra si apre senza aspettare grafico, perché ed esiti. Qui
 * `Dopo` rende solo la riserva, cioè il primo disegno. Numeri inventati. */
vi.mock("@/components/ui/dopo", () => ({ Dopo: ({ riserva }: { riserva?: ReactNode }) => riserva ?? null }));
vi.mock("@/api/alerts", async (orig) => {
  const vero = await orig<Record<string, unknown>>();
  return {
    ...vero,
    alerts: { ...(vero.alerts as Record<string, unknown>), signalCalibration: async () => ({ detectors: {} }) },
  };
});

function finestra(extra: Record<string, unknown> = {}) {
  const alert = {
    id: 1, rule_kind: "signal:sr_flip", stock_id: 1, ticker: "AAA", name: "Prova", currency: "USD",
    triggered_at: "2026-03-02T20:00:00Z", signal_date: "2026-03-02", trigger_price: 100,
    snapshot: {
      tone: "bull", strength: 70, probability: 50, atr: 3, horizon: "medium",
      chain: [{ date: "2026-03-02", label: "Ritorno sul livello" }], invalidation: { level: 90 },
    },
    read_at: null, archived_at: null, ...extra,
  } as unknown as Alert;
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AlertDetailDialog alert={alert} onClose={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>
  );
}
const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const monta = (extra: Record<string, unknown> = {}) => render(finestra(extra));

describe("AlertDetailDialog — il primo disegno", () => {
  it("porta riquadri e piano, non grafico, perché ed esiti", () => {
    monta();
    expect(screen.getByTestId("riquadri-segnale")).toBeInTheDocument();
    expect(screen.getByText("Piano operativo")).toBeInTheDocument();
    expect(screen.queryByTestId("spazio-grafico")).not.toBeNull();
    expect(screen.queryByText(/Grafico non disponibile/)).toBeNull();
    expect(screen.queryByTestId("perche-del-segnale")).toBeNull();
    expect(screen.queryByText("Direzione all'orizzonte")).toBeNull();
  });
});
