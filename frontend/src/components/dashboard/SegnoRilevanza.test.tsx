import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";

import type { AnalystAction } from "@/api/dashboard";

import { ActionRow, SegnoRilevanza } from "./AnalystActionsCard";

const AZIONE: AnalystAction = {
  ticker: "ADBE", name: "Adobe", date: "2026-09-28", firm: "Stifel", to_grade: "Buy",
  from_grade: "Hold", action: "up", current_price_target: null, from_news: false,
};

it.each([
  ["posizione", "ADBE, in posizione"],
  ["preferito", "ADBE, preferito"],
] as const)("%s: il nome della riga dice il titolo e poi il segno", (rilevanza, inizio) => {
  render(
    <MemoryRouter>
      <ul><ActionRow a={{ ...AZIONE, rilevanza }} /></ul>
    </MemoryRouter>,
  );
  // ⚠️ Prima il testo stava prima del ticker e il nome usciva «in posizioneADBE».
  expect(screen.getByRole("link").textContent?.includes(inizio)).toBe(true);
});

it("il segno sul logo e' solo visivo e non prende larghezza", () => {
  const { container } = render(<SegnoRilevanza rilevanza="posizione" />);
  const segno = container.firstElementChild;
  expect(segno?.getAttribute("aria-hidden")).toBe("true");
  expect(segno?.className).toContain("absolute");
});

it("un titolo non seguito non porta nessun segno", () => {
  for (const r of [null, undefined, "altro"]) {
    const { container, unmount } = render(<SegnoRilevanza rilevanza={r} />);
    expect(container.innerHTML).toBe("");
    unmount();
  }
  render(<MemoryRouter><ul><ActionRow a={AZIONE} /></ul></MemoryRouter>);
  expect(screen.getByRole("link").textContent).not.toMatch(/posizione|preferito/);
});

it("la riga mostra data, società subito dopo il ticker, azione e P/L atteso (2026-12-01)", () => {
  render(
    <MemoryRouter>
      <ul><ActionRow a={{ ...AZIONE, current_price_target: 120, current_price: 100, current_price_usd: 100, currency: "USD" }} /></ul>
    </MemoryRouter>,
  );
  const testo = screen.getByRole("link").textContent ?? "";
  // Ticker, poi la società che ha emesso, poi la data; sotto l'azione.
  expect(testo.indexOf("ADBE")).toBeLessThan(testo.indexOf("Stifel"));
  expect(testo.indexOf("Stifel")).toBeLessThan(testo.indexOf("28 set"));
  expect(screen.getByText("Upgrade")).toBeInTheDocument();
  expect(screen.getByText(/^\+20/)).toBeInTheDocument();
});

it("senza target o senza prezzo il P/L atteso non si inventa", async () => {
  const { plAtteso } = await import("@/lib/analisti");
  expect(plAtteso({ current_price_target: 0, current_price_usd: 100 })).toBeNull();
  expect(plAtteso({ current_price_target: 90, current_price_usd: null })).toBeNull();
  expect(plAtteso({ current_price_target: 90, current_price_usd: 100 })).toBeCloseTo(-10);
});

it("un target cinque volte lontano dal prezzo non e' un P/L atteso (2026-12-01)", async () => {
  const { plAtteso } = await import("@/lib/analisti");
  // SNDK in produzione: target $2400, prezzo $87,26.
  expect(plAtteso({ current_price_target: 2400, current_price_usd: 87.26 })).toBeNull();
  expect(plAtteso({ current_price_target: 10, current_price_usd: 100 })).toBeNull();
  // Al bordo resta: +300% e' un'opinione forte, non un errore di unita'.
  expect(plAtteso({ current_price_target: 400, current_price_usd: 100 })).toBeCloseTo(300);
});

it("il target e' in dollari anche a Milano, e il P/L atteso confronta dollari (FA-218)", () => {
  // RACE.MI: 465 dollari contro 388 euro, cioe' 455 dollari. Non +19,8%.
  render(
    <MemoryRouter>
      <ul><ActionRow a={{ ...AZIONE, ticker: "RACE.MI", current_price_target: 465, prior_price_target: 450,
        current_price: 388, current_price_usd: 455, currency: "EUR" }} /></ul>
    </MemoryRouter>,
  );
  expect(screen.getByText("$465")).toBeInTheDocument();
  expect(screen.getByTitle("Target: $450 → $465")).toBeInTheDocument();
  expect(screen.getByText(/^\+2,2/).getAttribute("title")).toContain("€388,00");
});
