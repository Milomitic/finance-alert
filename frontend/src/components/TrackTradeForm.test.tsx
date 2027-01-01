import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Playbook } from "@/lib/tradePlaybook";

import { TrackTradeForm } from "./TrackTradeForm";

/* FA-228. Numeri inventati. */
const mutate = vi.fn();
const reset = vi.fn();
let prezzo: number | null = null;
let errore: Error | null = null;

vi.mock("@/hooks/usePositions", () => ({
  useOpenPosition: () => ({ mutate, reset, isPending: false, isSuccess: false, isError: !!errore, error: errore }),
}));
vi.mock("@/hooks/useLiveQuote", () => ({
  useLiveQuote: () => ({ data: prezzo == null ? undefined : { price: prezzo } }),
}));

const PIANO: Playbook = {
  side: "long", action: "Long", horizon: "Medio", entry: 38.15, stop: 30, stopPct: 21, stopCapped: false,
  targets: [{ label: "Target 1", price: 60, rr: 2 }], duration: "", riskBudgetPct: 1, positionPct: 10,
  leverage: 1, leverageNote: "",
};

beforeEach(() => {
  mutate.mockReset();
  reset.mockReset();
  prezzo = null;
  errore = null;
});

function apri(piano: Playbook = PIANO) {
  render(<MemoryRouter><TrackTradeForm ticker="AAA" alertId={1} playbook={piano} currency="USD" /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /Traccia trade/ }));
}
const scrivi = (campo: RegExp, v: string) => fireEvent.change(screen.getByLabelText(campo), { target: { value: v } });
const conferma = () => screen.getByRole("button", { name: "Apri posizione" });

describe("TrackTradeForm", () => {
  it("mille scritto «1.000» si registra mille, e il riepilogo lo dice prima", () => {
    apri();
    scrivi(/Quantità/, "1.000");
    expect(screen.getByTestId("riepilogo-posizione").textContent).toBe(
      "1.000 azioni a $38,15 · impegno $38.150,00",
    );
    fireEvent.click(conferma());
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ size: 1000, entry_price: 38.15, stop_price: 30 }));
  });

  it("senza quantità lo dice, e una sola è al singolare", () => {
    apri();
    expect(screen.getByTestId("riepilogo-posizione").textContent).toContain("senza quantità");
    scrivi(/Quantità/, "1");
    expect(screen.getByTestId("riepilogo-posizione").textContent).toContain("1 azione a");
  });

  it("Invio salva", () => {
    apri();
    fireEvent.submit(screen.getByLabelText(/Ingresso/).closest("form")!);
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it.each([[/Ingresso/, ""], [/Stop/, "abc"], [/Quantità/, "tanto"]])("il campo %s sbagliato dice perché", (campo, v) => {
    apri();
    scrivi(campo, v);
    expect(screen.getByText(/Scrivi un numero, per esempio/)).toBeInTheDocument();
    expect(conferma()).toBeDisabled();
  });

  it("l'ingresso fuori fra stop e target si dice", () => {
    apri();
    scrivi(/Ingresso/, "20");
    expect(screen.getByText("L'ingresso deve stare fra stop e target.")).toBeInTheDocument();
    expect(conferma()).toBeDisabled();
  });

  it("il prezzo di ora, con la distanza dall'ingresso, si usa con un tocco", () => {
    prezzo = 38.03;
    apri();
    expect(screen.getByTestId("prezzo-di-ora").textContent).toContain("Ora $38,03 · −0,3% dall'ingresso del piano");
    fireEvent.click(screen.getByRole("button", { name: "Usa il prezzo di ora" }));
    expect((screen.getByLabelText(/Ingresso/) as HTMLInputElement).value).toBe("38,03");
    expect(conferma()).toBeEnabled();
  });

  it("col prezzo già oltre lo stop non si apre", () => {
    prezzo = 29;
    apri();
    expect(screen.getByText("Il prezzo è già oltre lo stop: la posizione si chiuderebbe subito.")).toBeInTheDocument();
    expect(conferma()).toBeDisabled();
  });

  it("senza quotazione niente riga e il bottone resta acceso", () => {
    apri();
    expect(screen.queryByTestId("prezzo-di-ora")).toBeNull();
    expect(conferma()).toBeEnabled();
  });

  it("il riepilogo dice anche stop e target come sono stati letti", () => {
    apri();
    expect(screen.getByTestId("livelli-letti").textContent).toBe("Stop $30,00 · target $60,00");
  });

  it.each([
    ["long", /Stop/, "1.200", { stop: 1200, price: 1500 }],
    ["short", /Target/, "1.100", { stop: 1500, price: 1100 }],
  ] as const)("%s: un livello con le migliaia letto mille volte sotto non si salva", (side, campo, v, l) => {
    apri({ ...PIANO, side, entry: 1300, stop: l.stop, targets: [{ label: "Target 1", price: l.price, rr: 2 }] });
    expect(conferma()).toBeEnabled();
    scrivi(campo, v);
    expect(screen.getByText(/senza punti per le migliaia/)).toBeInTheDocument();
    expect(conferma()).toBeDisabled();
    fireEvent.submit(conferma().closest("form")!);
    expect(mutate).not.toHaveBeenCalled();
  });

  it("sotto l'unità i livelli precompilati non collassano", () => {
    apri({ ...PIANO, entry: 0.104, stop: 0.098, targets: [{ label: "Target 1", price: 0.12, rr: 2 }] });
    expect((screen.getByLabelText(/Stop/) as HTMLInputElement).value).toBe("0,0980");
    expect(conferma()).toBeEnabled();
  });

  it("l'errore del server si cancella al primo tasto", () => {
    errore = new Error("no");
    apri();
    scrivi(/Ingresso/, "39");
    expect(reset).toHaveBeenCalled();
  });
});
