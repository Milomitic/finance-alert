import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type { Alert } from "@/api/types";

import { AlertDetailDialog } from "./AlertDetailDialog";

/* FA-228: grafico e piano per primi, poi il perché, poi com'è andata.
 * Numeri inventati. */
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

describe("AlertDetailDialog — l'ordine delle sezioni", () => {
  it("riquadri, grafico, piano operativo, perché, direzione, piano contro target", () => {
    monta();
    const nodi = [
      screen.getByTestId("riquadri-segnale"),
      screen.getByText("Grafico del segnale"),
      screen.getByText("Piano operativo"),
      screen.getByTestId("perche-del-segnale"),
      screen.getByText("Direzione all'orizzonte"),
      screen.getByText("Piano · stop contro target"),
    ];
    for (let i = 1; i < nodi.length; i++) {
      expect(
        nodi[i - 1].compareDocumentPosition(nodi[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
        `la sezione ${i} deve seguire la ${i - 1}`,
      ).toBeTruthy();
    }
  });

  it("un esito non maturo occupa una riga sola", () => {
    monta();
    expect(screen.getByText("Direzione: si misura a fine orizzonte.")).toBeInTheDocument();
    expect(screen.queryByTestId("esito-in-testata")).toBeNull();
  });

  it("un piano già chiuso si legge in testata", () => {
    monta({
      plan: {
        esito: "stop", resolved_date: "2026-03-09", entry_date: "2026-03-02", entry: 100, stop: 90,
        tp1: 120, tp2: 130, r: 10, r_multiple: -1, bars_to_outcome: 5, horizon_days: 21,
        mae_r: 1.1, mfe_r: 0.2, tp2_reached: false, stop_hit_date: "2026-03-09",
        tp1_hit_date: null, tp2_hit_date: null,
      },
    });
    expect(screen.getByTestId("esito-in-testata").textContent).toBe("Piano chiuso: Stop, −1.0R");
  });
});

describe("AlertDetailDialog — passando a un altro segnale", () => {
  it("le sezioni del primo non restano sotto quelle del secondo", () => {
    const vista = monta();
    vista.rerender(finestra({ id: 2, ticker: "BBB" }));
    expect(screen.getAllByTestId("perche-del-segnale")).toHaveLength(1);
    expect(screen.getAllByText("Direzione all'orizzonte")).toHaveLength(1);
  });
});

describe("AlertDetailDialog — mentre arrivano le barre", () => {
  it("tiene lo spazio del grafico, non dice che manca", () => {
    monta();
    expect(screen.getByTestId("spazio-grafico")).toBeInTheDocument();
    expect(screen.queryByText(/Grafico non disponibile/)).toBeNull();
  });
});

describe("AlertDetailDialog — «Apri l'altro»", () => {
  it("il nuovo segnale si legge dall'inizio, non da dove si era", () => {
    const sali = vi.fn();
    const prima = HTMLElement.prototype.scrollTo;
    HTMLElement.prototype.scrollTo = sali;
    try {
      const vista = monta();
      sali.mockClear();
      vista.rerender(finestra({ id: 2, ticker: "BBB" }));
      expect(sali).toHaveBeenCalledWith({ top: 0 });
    } finally {
      HTMLElement.prototype.scrollTo = prima;
    }
  });
});

describe("AlertDetailDialog — un piano già chiuso non si traccia", () => {
  const chiuso = (esito: string) => ({
    esito, resolved_date: "2026-03-09", entry_date: "2026-03-02", entry: 100, stop: 90,
    tp1: 120, tp2: 130, r: 10, r_multiple: -1, bars_to_outcome: 5, horizon_days: 21,
    mae_r: 1.1, mfe_r: 0.2, tp2_reached: false, stop_hit_date: null, tp1_hit_date: null, tp2_hit_date: null,
  });

  it.each([
    ["stop", "allo stop"], ["tp1", "al target"], ["scaduto", "a orizzonte scaduto"],
    ["ambigua", "con stop e target nella stessa seduta"],
  ])("chiuso con %s", (esito, come) => {
    monta({ plan: chiuso(esito) });
    expect(screen.getByTestId("piano-chiuso").textContent).toBe(
      `Piano chiuso il 9 mar ${come}. I livelli qui sopra sono quelli di allora.`,
    );
    expect(screen.getByText("Piano operativo di allora")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Traccia trade/ })).toBeNull();
  });

  it("col piano aperto il modulo c'è", () => {
    monta();
    expect(screen.getByRole("button", { name: /Traccia trade/ })).toBeInTheDocument();
    expect(screen.queryByTestId("piano-chiuso")).toBeNull();
  });
});
