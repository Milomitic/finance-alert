import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/client";
import type { Alert } from "@/api/types";

import { useSegnaleAperto } from "./useSegnaleAperto";

const byId = vi.fn();
vi.mock("@/api/alerts", async (orig) => {
  const vero = await orig<Record<string, unknown>>();
  return {
    ...vero,
    alerts: {
      ...(vero.alerts as Record<string, unknown>),
      byId: async (id: number) => {
        const r = byId(id);
        if (r instanceof Error) throw r;
        return r;
      },
    },
  };
});

const riga = { id: 5, ticker: "AAA" } as unknown as Alert;

function monta(partenza = "/alerts?tone=bull") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/", partenza]} initialIndex={1}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return renderHook(
    () => ({ s: useSegnaleAperto(), dove: useLocation(), vai: useNavigate(), tipo: useNavigationType() }),
    { wrapper },
  );
}

beforeEach(() => {
  byId.mockReset();
  byId.mockImplementation((id: number) => ({ id, ticker: `T${id}` }));
});

describe("useSegnaleAperto", () => {
  it("aprire aggiunge il parametro accanto ai filtri, e indietro chiude", async () => {
    const { result } = monta();
    act(() => result.current.s.apri(riga));
    expect(result.current.dove.search).toBe("?tone=bull&segnale=5");
    expect(result.current.s.alert).toBe(riga);
    expect(byId).not.toHaveBeenCalled();
    act(() => result.current.vai(-1));
    expect(result.current.dove.search).toBe("?tone=bull");
    expect(result.current.s.alert).toBeNull();
  });

  it("la X torna indietro: non lascia un passo in più", () => {
    const { result } = monta();
    act(() => result.current.s.apri(riga));
    act(() => result.current.s.chiudi());
    expect(result.current.tipo).toBe("POP");
    expect(result.current.dove.search).toBe("?tone=bull");
  });

  it("da un indirizzo diretto apre, e la X toglie il parametro senza uscire dalla pagina", async () => {
    const { result } = monta("/alerts?segnale=7");
    await waitFor(() => expect(result.current.s.alert?.ticker).toBe("T7"));
    act(() => result.current.s.chiudi());
    expect(result.current.tipo).toBe("REPLACE");
    expect(result.current.dove.pathname).toBe("/alerts");
    expect(result.current.dove.search).toBe("");
  });

  it("il segnale opposto sostituisce l'indirizzo e resta il primo finché arriva", async () => {
    const { result } = monta();
    act(() => result.current.s.apri(riga));
    act(() => result.current.s.sostituisci(9));
    expect(result.current.tipo).toBe("REPLACE");
    expect(result.current.s.alert).toBe(riga);
    await waitFor(() => expect(result.current.s.alert?.ticker).toBe("T9"));
    act(() => result.current.s.chiudi());
    expect(result.current.dove.search).toBe("?tone=bull");
  });

  it("un segnale che non esiste toglie il parametro", async () => {
    byId.mockImplementation(() => new ApiError(404, "non trovato"));
    const { result } = monta("/alerts?segnale=404");
    await waitFor(() => expect(result.current.dove.search).toBe(""));
    expect(result.current.s.alert).toBeNull();
  });

  it("se era stato aperto da una riga, torna indietro senza lasciare un passo in più", async () => {
    byId.mockImplementation(() => new ApiError(404, "non trovato"));
    const { result } = monta();
    act(() => result.current.s.apri(404));
    await waitFor(() => expect(result.current.dove.search).toBe("?tone=bull"));
    expect(result.current.tipo).toBe("POP");
  });

  it("un errore del server lascia l'indirizzo com'è", async () => {
    byId.mockImplementation(() => new ApiError(503, "giù"));
    const { result } = monta("/alerts?segnale=7");
    await waitFor(() => expect(byId).toHaveBeenCalled());
    await waitFor(() => expect(result.current.s.inAttesa).toBe(false));
    expect(result.current.dove.search).toBe("?segnale=7");
  });
});

/* Due gesti prima che il disegno successivo arrivi: su un telefono lento la
 * finestra resta toccabile finche' la navigazione non e' a schermo. */
describe("useSegnaleAperto — gesti ripetuti", () => {
  const dueVoci = () => {
    const r = monta();
    act(() => r.result.current.s.apri(riga));
    return r;
  };

  it("chiudere due volte non esce dalla pagina", () => {
    const { result } = dueVoci();
    act(() => { result.current.s.chiudi(); result.current.s.chiudi(); });
    expect(result.current.dove.pathname).toBe("/alerts");
  });

  it("aprire due volte aggiunge un passo solo", () => {
    const { result } = monta();
    act(() => { result.current.s.apri(riga); result.current.s.apri(6); });
    expect(result.current.dove.search).toBe("?tone=bull&segnale=6");
    act(() => result.current.s.chiudi());
    expect(result.current.dove.search).toBe("?tone=bull");
  });

  it("una chiusura arrivata in ritardo (dopo «Archivia») non torna indietro un'altra volta", () => {
    const { result } = dueVoci();
    const inRitardo = result.current.s.chiudi;
    act(() => result.current.s.chiudi());
    act(() => inRitardo());
    expect(result.current.dove.pathname).toBe("/alerts");
    // E non chiude il segnale aperto nel frattempo.
    act(() => result.current.s.apri(6));
    act(() => inRitardo());
    expect(result.current.dove.search).toBe("?tone=bull&segnale=6");
  });

  it("se l'altro segnale non si carica, l'indirizzo torna a quello a schermo", async () => {
    byId.mockImplementation(() => new ApiError(503, "giù"));
    const { result } = dueVoci();
    act(() => result.current.s.sostituisci(9));
    await waitFor(() => expect(result.current.dove.search).toBe("?tone=bull&segnale=5"));
    expect(result.current.s.alert).toBe(riga);
  });
});
