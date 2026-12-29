import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import CalendarPage from "./CalendarPage";

vi.mock("@/api/calendar", () => ({
  calendar: {
    events: async () => ({
      from: "2027-02-01",
      to: "2027-03-14",
      events: [],
      macro_copertura: [{ label: "US CPI release", ultima_data: "2027-02-03", in_scadenza: true, importance: "high" }],
    }),
  },
}));
vi.mock("@/hooks/useTitoliSeguiti", () => ({
  useTitoliSeguiti: () => ({ titoli: new Set<string>(), pronto: true }),
}));

function apri(query: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/calendar?${query}`]}>
        <CalendarPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Calendario: fin dove arriva l'elenco (FA-216)", () => {
  it("avvisa quando il mese va oltre l'ultima data nota", async () => {
    apri("date=2027-02-15");
    expect(await screen.findByText(/Elenco non completo/)).toBeInTheDocument();
  });

  it("guardando solo le trimestrali non parla dei dati macro", async () => {
    apri("date=2027-02-15&kind=earnings");
    // Si aspetta che i dati siano arrivati, o l'assenza sarebbe vera per forza.
    expect(await screen.findByText(/Nessun evento questo mese/)).toBeInTheDocument();
    expect(screen.queryByText(/Elenco non completo/)).not.toBeInTheDocument();
  });

  it("non nomina voci che il filtro d'importanza ha nascosto", async () => {
    apri("date=2027-02-15&importance=low");
    expect(await screen.findByText(/Nessun evento questo mese/)).toBeInTheDocument();
    expect(screen.queryByText(/Elenco non completo/)).not.toBeInTheDocument();
  });

  it("si misura sul mese guardato, non sui giorni di bordo della griglia", async () => {
    // La griglia di gennaio 2027 finisce a febbraio: l'elenco copre il mese.
    apri("date=2027-01-15");
    expect(await screen.findByText(/Nessun evento questo mese/)).toBeInTheDocument();
    expect(screen.queryByText(/Elenco non completo/)).not.toBeInTheDocument();
  });
});
