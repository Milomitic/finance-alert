import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AnalystActionsCard } from "./AnalystActionsCard";

/* FA-222: la scheda disegnava ogni riga arrivata, e coi titoli seguiti erano
 * centinaia: su telefono la home era lunga decine di schermate. */

vi.mock("@/api/dashboard", () => ({
  dashboard: {
    analystActions: async () =>
      Array.from({ length: 60 }, (_, i) => ({
        ticker: `T${i}`,
        name: `Societa' ${i}`,
        firm: "Casa di prova",
        action: "up",
        date: "2026-01-15",
        from_grade: null,
        to_grade: "Buy",
        rilevanza: "preferito",
      })),
  },
}));

function schermo(stretto: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: stretto && query === "(max-width: 1023px)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

async function monta() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AnalystActionsCard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText("T0");
}

const righe = () => screen.getAllByRole("link");

describe("AnalystActionsCard — tetto all'elenco", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sotto i 1024px ne disegna 8, poi 20 per tocco, col totale scritto", async () => {
    schermo(true);
    await monta();
    expect(righe()).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Mostra altre 20 (60 in tutto)" }));
    expect(righe()).toHaveLength(28);
    expect(document.activeElement).toBe(righe()[8]);
    fireEvent.click(screen.getByRole("button", { name: "Mostra altre 20 (60 in tutto)" }));
    fireEvent.click(screen.getByRole("button", { name: "Mostra le altre 12 (60 in tutto)" }));
    expect(righe()).toHaveLength(60);
    expect(screen.queryByRole("button", { name: /Mostra/ })).toBeNull();
    expect(screen.getByText("60 in tutto")).toBeTruthy();
  });

  it("su PC parte da 12", async () => {
    schermo(false);
    await monta();
    expect(righe()).toHaveLength(12);
  });

  it("cambiando elenco riparte dall'inizio", async () => {
    schermo(false);
    await monta();
    fireEvent.click(screen.getByRole("button", { name: "Mostra altre 20 (60 in tutto)" }));
    fireEvent.click(screen.getByRole("button", { name: "Tutti" }));
    expect(righe()).toHaveLength(12);
  });
});

describe("AnalystActionsCard — il totale dice il vero", () => {
  afterEach(() => vi.unstubAllGlobals());

  /* Il server manda le 40 azioni piu' recenti del catalogo (piu' quelle dei
   * titoli seguiti): in «Tutti» il numero non e' un totale. */
  it("in «Tutti» parla di azioni recenti, non di «in tutto»", async () => {
    schermo(false);
    await monta();
    fireEvent.click(screen.getByRole("button", { name: "Tutti" }));
    expect(screen.getByRole("button", { name: "Mostra altre 20 (60 recenti)" })).toBeTruthy();
    expect(screen.queryByText(/in tutto/)).toBeNull();
  });
});
