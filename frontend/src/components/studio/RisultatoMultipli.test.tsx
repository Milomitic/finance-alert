import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { MultipliOut } from "@/api/schema.gen";

import { RisultatoMultipli } from "./RisultatoMultipli";

/* FA-203: la stessa domanda su piu' simboli, una cella per ciascuno. */

function risultato(casi: number, media: number, intervallo: [number, number] | null) {
  const misura = (n: number, m: number, iv: [number, number] | null) => ({
    casi: n, finestre: Math.min(n, 30), media: n ? m : null, mediana: n ? m + 0.005 : null,
    quota_positivi: n ? 0.75 : null, intervallo: iv,
  });
  return {
    condizione: misura(casi, media, intervallo), base: misura(500, 0.01, [0.005, 0.015]),
    differenza: casi ? media - 0.01 : null, intervallo_differenza: null, verdetto: "non_concludente",
    dal: "2020-03-02", al: "2026-12-23", sedute_comuni: 1700,
  };
}

const R: MultipliOut = {
  modello: "dopo_movimento",
  voci: [
    { simbolo: "AAA", risultato: risultato(40, 0.02, [-0.02, 0.06]), errore: null },
    { simbolo: "BBB", risultato: risultato(12, 0.04, [0.02, 0.1]), errore: null },
    { simbolo: "CCC", risultato: risultato(0, 0, null), errore: null },
    { simbolo: "NOPE", risultato: null, errore: "Nessuna storia per NOPE" },
  ],
  scala: [-0.02, 0.1],
  simboli_guardati: 3,
  tentativi: 7,
  giorni: 30,
};

const cella = (simbolo: string) => within(screen.getByRole("region", { name: simbolo }));
const monta = (r: MultipliOut = R, rapportoCon?: string) =>
  render(
    <MemoryRouter>
      <RisultatoMultipli r={r} orizzonte={21} rapportoCon={rapportoCon} linkDi={(s) => `/studio?simbolo=${s}`} />
    </MemoryRouter>,
  );

describe("RisultatoMultipli", () => {
  it("una cella per simbolo, col campione e la mediana detta a parte dalla media", () => {
    monta();
    expect(screen.getAllByRole("region")).toHaveLength(4);
    expect(cella("AAA").getByText("40 casi, 30 finestre indipendenti")).toBeInTheDocument();
    expect(cella("AAA").getByText("+2,0%")).toBeInTheDocument();
    expect(cella("AAA").getByText("da −2,0% a +6,0%")).toBeInTheDocument();
    expect(cella("AAA").getByText("+2,5%")).toBeInTheDocument();          // la mediana
    expect(cella("AAA").getByText("75%")).toBeInTheDocument();
  });

  it("sotto i 20 casi la quota positiva e' una frazione, non una percentuale", () => {
    monta();
    expect(cella("BBB").getByText("9 su 12")).toBeInTheDocument();
    expect(cella("BBB").queryByText("75%")).toBeNull();
    // La base ha 500 casi: la sua resta una percentuale.
    expect(cella("BBB").getByText("base 75% su 500 casi")).toBeInTheDocument();
  });

  it("anche la base porta il suo campione, e sotto i 20 casi e' una frazione", () => {
    const corta = risultato(12, 0.04, [0.02, 0.1]);
    corta.base = { ...corta.base, casi: 8, finestre: 3 };
    monta({ ...R, voci: [{ simbolo: "BBB", risultato: corta, errore: null }] });
    expect(cella("BBB").getByText("base 6 su 8")).toBeInTheDocument();
    expect(cella("BBB").queryByText(/base 75%/)).toBeNull();
  });

  it("le strisce stanno tutte sulla stessa scala", () => {
    monta();
    const barra = (s: string) => cella(s).getByTestId("intervallo").style;
    // La scala va da −2% a +10%: 12 punti.
    expect(parseFloat(barra("AAA").left)).toBeCloseTo(0, 5);
    expect(parseFloat(barra("AAA").width)).toBeCloseTo((8 / 12) * 100, 5);
    expect(parseFloat(barra("BBB").left)).toBeCloseTo((4 / 12) * 100, 5);
    expect(parseFloat(barra("BBB").width)).toBeCloseTo((8 / 12) * 100, 5);
    expect(cella("AAA").getByRole("img").getAttribute("aria-label")).toContain("scala comune da −2,0% a +10,0%");
  });

  it("senza casi o senza storia lo dice, senza numeri inventati", () => {
    monta();
    expect(cella("CCC").getByText("Nessun caso nella sua storia.")).toBeInTheDocument();
    expect(cella("CCC").queryByRole("img")).toBeNull();
    expect(cella("NOPE").getByText("Non calcolato: Nessuna storia per NOPE")).toBeInTheDocument();
    expect(cella("NOPE").queryByRole("img")).toBeNull();
  });

  it("ogni cella calcolata porta al suo studio da solo, raggiungibile con la tastiera", () => {
    // Senza niente di raggiungibile il riquadro che scorre non si scorre da tastiera (axe nel gate).
    monta();
    expect(cella("AAA").getByRole("link", { name: "Apri lo studio di AAA" })).toHaveAttribute("href", "/studio?simbolo=AAA");
    expect(cella("CCC").getByRole("link", { name: "Apri lo studio di CCC" })).toBeInTheDocument();
    expect(cella("NOPE").queryByRole("link")).toBeNull();
  });

  it("dice quanti simboli si sono guardati, senza inventare una probabilita'", () => {
    monta();
    const frase = screen.getByText(/Hai guardato 3 simboli/);
    expect(frase.textContent).toContain("il migliore di 3 è scelto dopo aver visto i numeri");
    expect(frase.textContent).toContain("7 varianti di questa domanda in 30 giorni");
    expect(frase.textContent).not.toMatch(/%|probabilit/);
  });

  it("le date di ogni storia ci sono anche sul prezzo, e i casi senza dato macro si contano", () => {
    const conContesto = {
      ...risultato(40, 0.02, [-0.02, 0.06]),
      contesto: { nome: "vix_alto", casi_esclusi_senza_dato: 4 },
      base_contesto: { casi: 210, finestre: 40, media: 0.01, mediana: 0.012, quota_positivi: 0.6, intervallo: null },
    };
    monta({ ...R, voci: [{ simbolo: "AAA", risultato: conContesto, errore: null }] });
    expect(cella("AAA").getByText("1700 sedute, dal 2/3/2020 al 23/12/2026")).toBeInTheDocument();
    expect(cella("AAA").getByText(/mediana \+1,2% su 210 casi/)).toBeInTheDocument();
    expect(cella("AAA").getByText(/4 casi esclusi per mancanza del dato macro/)).toBeInTheDocument();
  });

  it("zero casi col contesto: i casi li ha tolti il filtro, non la storia", () => {
    const vuoto = {
      ...risultato(0, 0, null),
      contesto: { nome: "vix_alto", casi_esclusi_senza_dato: 4 },
      base_contesto: { casi: 210, finestre: 40, media: 0.01, mediana: 0.012, quota_positivi: 0.6, intervallo: null },
    };
    monta({ ...R, voci: [{ simbolo: "CCC", risultato: vuoto, errore: null }] });
    expect(cella("CCC").getByText("Nessun caso con questo contesto.")).toBeInTheDocument();
    expect(cella("CCC").queryByText("Nessun caso nella sua storia.")).toBeNull();
    expect(cella("CCC").getByText(/4 casi esclusi per mancanza del dato macro/)).toBeInTheDocument();
    expect(cella("CCC").getByText(/mediana \+1,2% su 210 casi/)).toBeInTheDocument();
  });

  it("con un solo simbolo riuscito il conteggio delle varianti resta", () => {
    monta({ ...R, voci: [R.voci[0], R.voci[3]], simboli_guardati: 1, tentativi: 5 });
    expect(screen.getByText(/5 varianti di questa domanda in 30 giorni/)).toBeInTheDocument();
    expect(screen.queryByText(/il migliore di/)).toBeNull();
  });

  it("col rapporto ogni cella porta il riferimento e le sedute in comune", () => {
    monta(R, "S&P 500");
    expect(screen.getByRole("region", { name: "AAA / S&P 500" })).toBeInTheDocument();
    expect(cella("AAA / S&P 500").getByText("1700 sedute in comune, dal 2/3/2020 al 23/12/2026")).toBeInTheDocument();
  });
});
