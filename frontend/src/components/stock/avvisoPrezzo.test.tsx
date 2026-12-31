import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/client";
import type { PriceAlert } from "@/api/types";
import { useInvioAvviso } from "@/hooks/useInvioAvviso";

import { PriceAlertDialog } from "./PriceAlertDialog";

/* FA-222: la finestra si chiudeva prima della risposta: un avviso rifiutato dal
 * server spariva in silenzio, e si credeva di averlo. */

let risposta: ApiError | null = null;
const crea = vi.fn();

// Il finto restituisce sempre, a lanciare e' il guscio (frontend/CLAUDE.md).
vi.mock("@/api/priceAlerts", () => ({
  priceAlerts: {
    create: async (...a: unknown[]) => {
      crea(...a);
      await new Promise((r) => setTimeout(r, 20));
      if (risposta) throw risposta;
      return {};
    },
    remove: async () => {
      await new Promise((r) => setTimeout(r, 20));
    },
  },
}));

function Banco({ modifica = false }: { modifica?: boolean }) {
  const [aperto, setAperto] = useState(true);
  const inModifica = modifica
    ? ({ id: 7, target_price: 123.45, direction: "above", note: null } as PriceAlert)
    : null;
  const avviso = useInvioAvviso("AAA", inModifica, () => setAperto(false));
  return (
    <PriceAlertDialog open={aperto} initialPrice={123.45} editing={inModifica} onClose={avviso.annulla}
      onSubmit={avviso.invia} onDelete={avviso.elimina} inviando={avviso.inviando}
      eliminando={avviso.eliminando} errore={avviso.errore} />
  );
}

const monta = (modifica = false) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
      <Banco modifica={modifica} />
    </QueryClientProvider>,
  );

describe("avviso di prezzo: la finestra aspetta il server", () => {
  afterEach(() => {
    risposta = null;
    crea.mockClear();
  });

  it.each([
    [500, "Avviso non creato: il server ha avuto un problema. Riprova."],
    [422, "Avviso non creato: la richiesta non è valida. Riprova."],
  ])("con un %i resta aperta, col motivo e i valori scritti", async (stato, testo) => {
    risposta = new ApiError(stato, "rifiutato");
    monta();
    fireEvent.click(screen.getByRole("button", { name: "Crea" }));
    expect(await screen.findByRole("button", { name: "Creo…" })).toBeDisabled();
    expect(await screen.findByRole("alert")).toHaveTextContent(testo);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText(/Prezzo obiettivo/)).toHaveValue(123.45);
  });

  it("il vecchio errore del campo non copre il motivo del server", async () => {
    risposta = new ApiError(500, "rifiutato");
    monta();
    fireEvent.change(screen.getByLabelText(/Prezzo obiettivo/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Crea" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Inserisci un prezzo positivo");
    fireEvent.change(screen.getByLabelText(/Prezzo obiettivo/), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: "Crea" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Avviso non creato"));
  });

  it("un 429 non dice «riprova» due volte", async () => {
    risposta = new ApiError(429, "rifiutato");
    monta();
    fireEvent.click(screen.getByRole("button", { name: "Crea" }));
    const testo = (await screen.findByRole("alert")).textContent!;
    expect(testo.match(/riprova/gi)).toHaveLength(1);
  });

  it("senza rete non resta bloccata: la richiesta parte e fallisce", async () => {
    onlineManager.setOnline(false);
    try {
      risposta = new ApiError(503, "rifiutato");
      monta();
      fireEvent.click(screen.getByRole("button", { name: "Crea" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Avviso non creato");
      expect(screen.getByRole("button", { name: "Annulla" })).toBeEnabled();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("eliminando dice «Elimino…», non «Salvo…»", async () => {
    monta(true);
    fireEvent.click(screen.getByRole("button", { name: "Elimina" }));
    fireEvent.click(screen.getByRole("button", { name: "Confermi? Elimina" }));
    expect(await screen.findByRole("button", { name: "Elimino…" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Salvo…" })).toBeNull();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("a conferma arrivata si chiude", async () => {
    monta();
    fireEvent.click(screen.getByRole("button", { name: "Crea" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(crea).toHaveBeenCalledTimes(1);
  });
});
