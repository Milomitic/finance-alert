import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SuiTuoiTitoliCard } from "./SuiTuoiTitoliCard";

/* FA-222: sotto i 1024px le voci oltre il taglio restavano tutte (la classe
 * passata alle righe non arrivava), l'ultima tagliata a meta' e «+N altre» fuori
 * dal riquadro. */

vi.mock("@/api/client", async () => ({
  ...(await vi.importActual<typeof import("@/api/client")>("@/api/client")),
  api: async () => ({
    titoli: 2,
    trimestrali: [],
    analisti: Array.from({ length: 8 }, (_, i) => (
      { ticker: `AN${i}`, rilevanza: "preferito", data: "2026-01-14", societa: "Banca", azione: "up", da: null, a: "Buy" })),
    notizie: Array.from({ length: 5 }, (_, i) => (
      { ticker: `NO${i}`, rilevanza: "preferito", titolo: `Titolo inventato ${i}`, fonte: "Prova", link: null, pubblicata: "2026-01-14T10:00:00Z" })),
  }),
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
      <MemoryRouter><SuiTuoiTitoliCard /></MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText("AN0");
}

const quanti = (re: RegExp) => screen.queryAllByRole("link", { name: re }).length;

describe("Sui tuoi titoli su telefono", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("sotto i 1024px disegna 5 analisti e 3 notizie, e conta il resto", async () => {
    schermo(true);
    await monta();
    expect(quanti(/^AN\d$/)).toBe(5);
    expect(quanti(/^NO\d$/)).toBe(3);
    expect(screen.getByText("+3 altre")).toBeInTheDocument();
    expect(screen.getByText("+2 altre")).toBeInTheDocument();
  });

  it("da 1024px in su le disegna tutte, senza «altre»", async () => {
    schermo(false);
    await monta();
    expect(quanti(/^AN\d$/)).toBe(8);
    expect(quanti(/^NO\d$/)).toBe(5);
    expect(screen.queryByText(/altre$/)).toBeNull();
  });
});
