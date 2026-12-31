import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NewsCard } from "./NewsCard";

/* FA-222: sotto i 1024px la scheda cresce col contenuto, quindi le notizie si
 * mostrano cinque per volta. Da 1024 in su scorrono dentro la scheda, tutte. */

const tutteLeNotizie = Array.from({ length: 10 }, (_, i) => ({
  title: `Notizia inventata ${i + 1}`,
  link: `https://example.test/${i}`,
  publisher: "Testata di prova",
  published_at: new Date(Date.UTC(2026, 0, 20 - i)).toISOString(),
  sentiment: "neutral",
}));

let notizie = tutteLeNotizie;

vi.mock("@/hooks/useStockNews", () => ({
  useStockNews: () => ({ isLoading: false, data: { items: notizie, fetched_at: null } }),
}));

function schermo(stretto: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: stretto && query === "(max-width: 1023px)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function monta() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NewsCard ticker="AAA" />
    </QueryClientProvider>,
  );
}

const righe = () => screen.getAllByRole("link");

describe("NewsCard", () => {
  afterEach(() => {
    notizie = tutteLeNotizie;
    vi.unstubAllGlobals();
  });

  it("con una sola notizia in piu' il bottone parla al singolare", () => {
    notizie = tutteLeNotizie.slice(0, 6);
    schermo(true);
    monta();
    expect(screen.getByRole("button", { name: "Mostra l'altra" })).toBeTruthy();
  });

  it("sotto i 1024px ne mostra 5, poi le altre, e il fuoco va alla prima nuova", () => {
    schermo(true);
    monta();
    expect(righe()).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Mostra le altre 5" }));
    expect(righe()).toHaveLength(10);
    expect(document.activeElement).toBe(righe()[5]);
    expect(screen.queryByRole("button", { name: /Mostra le altre/ })).toBeNull();
  });

  it("da 1024px in su le mostra tutte, senza bottone", () => {
    schermo(false);
    monta();
    expect(righe()).toHaveLength(10);
    expect(screen.queryByRole("button", { name: /Mostra le altre/ })).toBeNull();
  });
});
