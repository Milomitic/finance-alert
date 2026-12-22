import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { DopoSegnaleOut, OrizzonteCellOut } from "@/api/schema.gen";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";
import { fraseVariantiSegnali } from "@/lib/studioVarianti";

import { RisultatoDopoSegnale } from "./RisultatoDopoSegnale";

/* FA-202 fetta 3: «Dopo un segnale». Descrive, non prevede: frazione sotto 20
 * casi, verdetto solo su «tutti i titoli», scarto nel verso del segnale. */

const cella = (orizzonte: number, over: Partial<OrizzonteCellOut> = {}): OrizzonteCellOut => ({
  orizzonte, proprio: orizzonte === 63, n: 3, effective_n: 2, giorni: 3,
  colpo_controllo: 66.7, colpo_controllo_ci_low: 8, colpo_controllo_ci_high: 89,
  n_controllo: 3, colpi_controllo: 2, verdetto: null, low_confidence: true, ...over,
});

const celle = (over: Partial<OrizzonteCellOut> = {}) => [1, 5, 21, 63].map((h) => cella(h, over));

const risposta = (over: Partial<DopoSegnaleOut> = {}): DopoSegnaleOut => ({
  simbolo: "ENI.MI", detector: "trend_pullback", tono: null, settore: "Energy", orizzonte_proprio: 63,
  dal: "2026-05-15", al: "2026-12-18", in_attesa: 0,
  ambiti: [
    { ambito: "titolo", celle: celle() },
    { ambito: "settore", celle: celle({ n: 40, n_controllo: 40, colpi_controllo: 19, colpo_controllo: 47.5 }) },
    { ambito: "universo", celle: celle({
      n: 1570, n_controllo: 1500, colpi_controllo: 681, colpo_controllo: 45.4, effective_n: 2,
    }).map((c) => (c.orizzonte === 63 ? { ...c, verdetto: "inconclusive" } : c)) },
  ],
  casi: [
    { data: "2026-11-05", tono: "bear", ingresso: 14.2,
      esiti: { "1": { rendimento: -0.04, eccesso_controllo: 0.025 }, "5": { rendimento: 0.031, eccesso_controllo: -0.012 }, "21": null, "63": null } },
  ],
  ...over,
});

const monta = (r: DopoSegnaleOut) => render(<MemoryRouter><RisultatoDopoSegnale r={r} /></MemoryRouter>);

describe("RisultatoDopoSegnale (FA-202)", () => {
  it("dice che sono segnali emessi, con le date del magazzino", () => {
    monta(risposta());
    expect(screen.getByText(/I segnali emessi dal motore, su barre dal 15\/5\/2026 al 18\/12\/2026: non una simulazione/)).toBeInTheDocument();
  });

  it("lo scarto di un ribassista con il titolo sceso piu' dei simili si legge «a favore», senza colore di direzione", () => {
    monta(risposta());
    const caso = screen.getByRole("listitem", { name: /5\/11\/2026/ });
    const favore = within(caso).getByText("+2,5 a favore");
    const contro = within(caso).getByText("−1,2 contro");
    for (const el of [favore, contro]) {
      expect(el.className).not.toContain(TESTO_SU);
      expect(el.className).not.toContain(TESTO_GIU);
    }
    // Il rendimento del prezzo invece usa la direzione.
    expect(within(caso).getByText("−4,0%").className).toContain(TESTO_GIU);
    expect(within(caso).getByText("+3,1%").className).toContain(TESTO_SU);
    // Orizzonti non maturati: «—», mai 0%.
    expect(within(caso).getAllByText("—")).toHaveLength(2);
  });

  it("sotto 20 esiti con controllo scrive la frazione, da 20 in su la percentuale", () => {
    monta(risposta());
    const titolo = screen.getByRole("group", { name: "ENI.MI" });
    expect(within(titolo).getAllByText("2 su 3")).toHaveLength(4);
    expect(within(titolo).queryByText(/66/)).toBeNull();
    const settore = screen.getByRole("group", { name: "Energy" });
    expect(within(settore).getAllByText("48%")).toHaveLength(4);
  });

  it("il confine e' 20: 19 e' una frazione, 20 una percentuale", () => {
    const base = risposta();
    const uno = (n: number) => ({ ...base, ambiti: [{ ambito: "universo" as const, celle: [cella(5, { n, n_controllo: n, colpi_controllo: 10, colpo_controllo: 50 })] }] });
    const { unmount } = monta(uno(19));
    expect(screen.getByText("10 su 19")).toBeInTheDocument();
    unmount();
    monta(uno(20));
    expect(screen.getByText("50%")).toBeInTheDocument();
  });

  it("il verdetto sta solo su «tutti i titoli»", () => {
    const base = risposta();
    // Anche se il server (per errore) lo mettesse altrove, qui non si mostra.
    base.ambiti[0].celle[3].verdetto = "above";
    monta(base);
    expect(screen.getByText("non concludente")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "ENI.MI" })).queryByText(/sopra il 50%|non concludente/)).toBeNull();
    expect(within(screen.getByRole("group", { name: "Tutti i titoli" })).getByText("non concludente")).toBeInTheDocument();
  });

  it("il campione accanto al tasso e' quello del tasso, anche con esiti senza controllo", () => {
    monta(risposta());
    const tutti = screen.getByRole("group", { name: "Tutti i titoli" });
    expect(within(tutti).getAllByText("1500 con controllo su 1570 esiti · 2 fin.")).toHaveLength(4);
    const titolo = screen.getByRole("group", { name: "ENI.MI" });
    expect(within(titolo).getAllByText("3 esiti · 2 fin.")).toHaveLength(4);
  });

  it("l'intervallo dice livello e unita'", () => {
    monta(risposta());
    expect(within(screen.getByRole("group", { name: "ENI.MI" })).getAllByText("IC 95%: 8–89%")).toHaveLength(4);
  });

  it("con poche finestre non afferma ne' sopra ne' sotto il 50%", () => {
    const uno = (low_confidence: boolean) => risposta({ ambiti: [{ ambito: "universo", celle: [
      cella(63, { n: 4, n_controllo: 4, colpi_controllo: 4, verdetto: "above", low_confidence }),
    ] }] });
    const { unmount } = monta(uno(true));
    expect(screen.queryByText("sopra il 50%")).toBeNull();
    expect(screen.getByText("poche finestre: nessun verdetto")).toBeInTheDocument();
    unmount();
    monta(uno(false));
    expect(screen.getByText("sopra il 50%")).toBeInTheDocument();
  });

  it("una finestra sola si scrive al singolare", () => {
    monta(risposta({ ambiti: [{ ambito: "universo", celle: [cella(63, { effective_n: 1 })] }] }));
    expect(screen.getByText(/A 63 sedute la finestra indipendente è una sola/)).toBeInTheDocument();
  });

  it("senza settore non c'e' la riga del settore", () => {
    const base = risposta({ settore: null });
    base.ambiti = base.ambiti.filter((a) => a.ambito !== "settore");
    monta(base);
    expect(screen.queryByRole("group", { name: "Energy" })).toBeNull();
    expect(screen.getAllByRole("group")).toHaveLength(2);
  });

  it("la riga di lettura porta le finestre indipendenti dell'universo", () => {
    monta(risposta());
    expect(screen.getByText(/A 63 sedute le finestre indipendenti sono 2/)).toBeInTheDocument();
  });

  it("nessun caso: una frase sola, e il confronto resta", () => {
    monta(risposta({ casi: [], in_attesa: 2 }));
    expect(screen.getByText("Nessun segnale di questo tipo su ENI.MI con un esito maturato dal 15/5/2026.")).toBeInTheDocument();
    expect(screen.getByText(/2 segnali di questo tipo su ENI.MI non hanno ancora un esito/)).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).toBeNull();
    expect(screen.getByRole("group", { name: "Tutti i titoli" })).toBeInTheDocument();
  });

  it("porta alla vista Esiti con gli stessi filtri", () => {
    monta(risposta({ tono: "bear" }));
    expect(screen.getByRole("link", { name: /Esiti/ })).toHaveAttribute(
      "href", "/alerts?vista=esiti&ticker=ENI.MI&condizione=trend_pullback&tono=ribassisti");
  });
});

describe("fraseVariantiSegnali (FA-202)", () => {
  const c = { simbolo: "ENI.MI", varianti: 4, giorni: 30, probabilita_falso: 0.19 };
  it("conta le combinazioni senza stampare una probabilita'", () => {
    expect(fraseVariantiSegnali(c)).toBe(
      "Hai guardato 4 combinazioni di detector e verso su ENI.MI in 30 giorni: la migliore di 4 è scelta dopo aver visto i numeri.");
    expect(fraseVariantiSegnali(c)).not.toContain("%");
  });
  it("sotto le due tace", () => {
    expect(fraseVariantiSegnali({ ...c, varianti: 1 })).toBeNull();
  });
});
