import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type { Alert } from "@/api/types";
import { parametriDaUrl } from "@/lib/studio";

import { AlertDetailDialog } from "./AlertDetailDialog";

/* FA-202 fetta 4: dalla scheda di un segnale si apre «Dopo un segnale» con i
 * suoi tre parametri. Il link non deve aprire un detector diverso da quello
 * del segnale. */

vi.mock("@/api/alerts", async (orig) => {
  const vero = await orig<Record<string, unknown>>();
  return {
    ...vero,
    alerts: {
      ...(vero.alerts as Record<string, unknown>),
      signalCalibration: async () => ({ detectors: {} }),
    },
  };
});

function alert(extra: Record<string, unknown> = {}): Alert {
  return {
    id: 1, rule_kind: "signal:trend_pullback", stock_id: 1, ticker: "ENI.MI",
    name: "Eni", currency: "EUR", triggered_at: "2026-11-05T20:00:00Z",
    signal_date: "2026-11-05", trigger_price: 14.2,
    snapshot: { tone: "bull", strength: 70, probability: 50, chain: [] },
    read_at: null, archived_at: null,
    ...extra,
  } as unknown as Alert;
}

const ricerca = () => screen.getByTestId("url").textContent ?? "";
function Dove() {
  return <span data-testid="url">{useLocation().search}</span>;
}

function monta(a: Alert, onClose: () => void = () => {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/alerts?segnale=1"]}>
        <Dove />
        <AlertDetailDialog alert={a} onClose={onClose} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const link = () => screen.queryByRole("link", { name: /Le altre volte su/ });

/** I parametri che la pagina Studio leggerà dall'href. */
function letti() {
  const href = link()?.getAttribute("href") ?? "";
  expect(href.startsWith("/studio?")).toBe(true);
  return parametriDaUrl(new URLSearchParams(href.slice("/studio?".length)));
}

describe("AlertDetailDialog — «Le altre volte su…»", () => {
  it("porta allo Studio con titolo, detector e verso del segnale", () => {
    monta(alert());
    expect(link()).toHaveTextContent("Le altre volte su ENI.MI");
    expect(letti()).toMatchObject({
      simbolo: "ENI.MI", modello: "dopo_segnale", detector: "trend_pullback", tono: "bull",
    });
  });

  it("un detector non più emesso apre il suo studio, non un altro", () => {
    monta(alert({ rule_kind: "signal:adx_confirmation", snapshot: { tone: "bear", chain: [] } }));
    expect(letti()).toMatchObject({ detector: "adx_confirmation", tono: "bear" });
  });

  it("senza un verso nel segnale lo studio li mostra entrambi", () => {
    monta(alert({ snapshot: { chain: [] } }));
    expect(letti().tono).toBe("");
    expect(link()?.getAttribute("href")).not.toContain("tono=");
  });

  it("seguendolo si naviga e basta: chiudere tornerebbe indietro (FA-228)", () => {
    // L'indirizzo nuovo non ha `segnale`, quindi la finestra si chiude da sé.
    const onClose = vi.fn();
    monta(alert(), onClose);
    expect(ricerca()).toBe("?segnale=1");
    fireEvent.click(link()!);
    expect(onClose).not.toHaveBeenCalled();
    expect(new URLSearchParams(ricerca()).has("segnale")).toBe(false);
    expect(new URLSearchParams(ricerca()).get("simbolo")).toBeTruthy();
  });

  it.each([
    ["un avviso di prezzo", { rule_kind: "price_target", snapshot: {} }],
    ["un detector che la pagina non conosce", { rule_kind: "signal:boh" }],
    ["un segnale senza titolo", { ticker: null }],
  ])("non compare per %s", (_nome, extra) => {
    monta(alert(extra));
    // Il dialogo è montato: l'assenza del link non è l'assenza di tutto.
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(link()).not.toBeInTheDocument();
  });
});
