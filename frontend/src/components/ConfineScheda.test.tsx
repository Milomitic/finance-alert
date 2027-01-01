import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConfineScheda } from "@/components/ConfineScheda";
import { ConfrontiTitoloCard } from "@/components/stock/ConfrontiTitoloCard";

/* FA-249 fetta 4: una risposta malformata abbatte la sua scheda, non la pagina. */

const pari = vi.hoisted(() => ({ rotti: true }));
vi.mock("@/hooks/useTitoloConfronti", () => ({
  usePari: () => {
    if (pari.rotti) throw new Error("risposta malformata");
    return { isLoading: true };
  },
  useReazioni: () => ({ isLoading: true }),
}));
vi.mock("@/components/DomandePronte", () => ({ DomandePronte: () => null }));

beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); pari.rotti = true; });

const con = (nodo: React.ReactNode, qc = new QueryClient()) =>
  render(<QueryClientProvider client={qc}><MemoryRouter>{nodo}</MemoryRouter></QueryClientProvider>);

const stato = { rotta: true };
function Fragile() {
  if (stato.rotta) throw new Error("boom");
  return <p>contenuto</p>;
}

describe("ConfineScheda", () => {
  beforeEach(() => { stato.rotta = true; });

  it("cade solo la sua scheda, e «Riprova» richiede i dati e la rimonta", async () => {
    const qc = new QueryClient();
    const richiedi = vi.spyOn(qc, "invalidateQueries");
    con(<><ConfineScheda><Fragile /></ConfineScheda><p>le altre</p></>, qc);
    expect(screen.getByRole("alert")).toHaveTextContent("Questa scheda non si è caricata.");
    expect(screen.getByText("le altre")).toBeInTheDocument();
    stato.rotta = false;
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(richiedi).toHaveBeenCalled();
    expect(await screen.findByText("contenuto")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("«Riprova» richiede i dati della scheda CADUTA, non solo quelli a schermo", async () => {
    let chiamate = 0;
    function ConDati() {
      const q = useQuery({
        queryKey: ["fragile"],
        queryFn: async () => (++chiamate === 1 ? {} : { voci: ["eccomi"] }) as { voci: string[] },
      });
      return <p>{q.data ? q.data.voci[0] : "attesa"}</p>;
    }
    con(<ConfineScheda><ConDati /></ConfineScheda>);
    fireEvent.click(await screen.findByRole("button", { name: "Riprova" }));
    expect(await screen.findByText("eccomi")).toBeInTheDocument();
    expect(chiamate).toBe(2);
  });

  it("muto: una striscia sparisce e basta", () => {
    con(<><ConfineScheda muto><Fragile /></ConfineScheda><p>le altre</p></>);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("le altre")).toBeInTheDocument();
  });

  it("scheda titolo: se cadono i titoli simili restano le reazioni", () => {
    con(<ConfrontiTitoloCard ticker="ZZZ" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Questa scheda non si è caricata.");
    expect(screen.getByText("Reazioni alle trimestrali")).toBeInTheDocument();
    expect(screen.getByText("Titoli simili")).toBeInTheDocument();
  });
});
