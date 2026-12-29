import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Fundamentals } from "@/api/types";

import { FundamentalsCard } from "./FundamentalsCard";
import type { ChartPoint } from "./MiniTrendChart";

/* Le tabelle Annuale e Trimestrale su telefono (2026-09-22, richieste
 * dell'utente): scorrono di lato con la prima colonna ferma, EPS GAAP solo da
 * `sm`, due decimali al massimo, e nella trimestrale la sola data sotto `sm`.
 *
 * ⚠️ jsdom non fa layout: «scorre» e «nascosta» non si possono misurare qui.
 * Si fissano le CLASSI che le producono — la stessa scelta del censimento in
 * `mobileLayout.test.ts` — e il gate UI misura il resto in un browser vero. */

const DATI: Fundamentals = {
  ticker: "OMC",
  annual: [
    { fiscal_year_end: "2025-12-31", revenue: 15_689_000_000, net_income: 1_480_000_000, eps: 7.4567 },
    { fiscal_year_end: "2024-12-31", revenue: 15_000_000_000, net_income: 1_400_000_000, eps: 0.4567 },
  ],
  quarterly: [{ fiscal_quarter_end: "2026-06-30", revenue: 4_000_000_000, eps: 0.2345 }],
  earnings: [
    { date: "2026-08-15", eps_estimate: 0.2211, eps_reported: 0.2345, surprise_pct: 6.06, revenue_estimate: 3.9e9, revenue_reported: 4e9 },
  ],
  next_earnings_date: "2026-11-12",
  next_earnings_when: null,
  next_eps_estimate: 0.3099,
  next_revenue_estimate: 4.1e9,
  curr_fy_eps_estimate: 8.1234,
  curr_fy_revenue_estimate: 16e9,
  financial_currency: "EUR",
  statement_currency: "EUR",
  revenue_estimate_currency: "EUR",
  eps_currency: "EUR",
} as Fundamentals;

const valute = (conti: string | null, stime: string | null, eps: string | null, pubblicati = conti) => ({
  statement_currency: conti, revenue_estimate_currency: stime, eps_currency: eps, financial_currency: pubblicati,
});

/* Il dato che la scheda riceve: un test lo sostituisce, `afterEach` lo
   rimette. Letto a ogni chiamata, quindi il mock non va rifatto. */
let corrente: Fundamentals = DATI;
afterEach(() => {
  corrente = DATI;
  grafico = null;
});

vi.mock("@/hooks/useStockFundamentals", () => ({
  useStockFundamentals: () => ({ isLoading: false, data: corrente }),
}));
// Il grafico e la nota di degrado non sono l'oggetto di questi test, e
// interrogherebbero la rete.
type Grafico = { data: ChartPoint[]; currency?: string | null; epsCurrency?: string | null };
let grafico: Grafico | null = null;
vi.mock("./MiniTrendChart", () => ({
  default: (p: Grafico) => {
    grafico = p;
    return null;
  },
}));
vi.mock("@/components/stock/SourceDegradedNote", () => ({ SourceDegradedNote: () => null }));

function monta() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <FundamentalsCard ticker="OMC" />
    </QueryClientProvider>,
  ).container;
}

function tabella(c: HTMLElement): HTMLTableElement {
  const t = c.querySelector("table");
  if (!t) throw new Error("tabella non resa");
  return t;
}

/** Le celle numeriche (tutte tranne la prima di ogni riga). */
function celleNumeriche(t: HTMLTableElement): string[] {
  const out: string[] = [];
  for (const tr of Array.from(t.querySelectorAll("tbody tr"))) {
    Array.from(tr.children).slice(1).forEach((td) => out.push(td.textContent ?? ""));
  }
  return out;
}

describe.each([
  ["Trimestrale", false],
  ["Annuale", true],
])("FundamentalsCard — tabella %s su telefono", (_nome, annuale) => {
  function apri() {
    const c = monta();
    if (annuale) fireEvent.click(screen.getByRole("button", { name: "Annuale" }));
    return tabella(c);
  }

  it("non va a capo sotto sm, quindi prende la larghezza naturale e scorre", () => {
    const t = apri();
    expect(t.className).toMatch(/\bmax-sm:whitespace-nowrap\b/);
    // Il contenitore che scorre: `overflow-y-auto` porta anche l'asse x.
    expect(t.parentElement?.className).toMatch(/\boverflow-y-auto\b/);
  });

  it("la prima colonna resta ferma, intestazione compresa", () => {
    const t = apri();
    const righe = Array.from(t.querySelectorAll("tr"));
    // Il pavimento: intestazione + riga di stima + almeno una riga vera.
    expect(righe.length).toBeGreaterThanOrEqual(3);
    for (const tr of righe) {
      expect(tr.children[0].className, tr.textContent ?? "").toMatch(/max-sm:sticky/);
      expect(tr.children[0].className).toMatch(/max-sm:left-0/);
    }
  });

  it("EPS GAAP si vede solo da sm, in OGNI riga", () => {
    const t = apri();
    const intestazioni = Array.from(t.querySelectorAll("th"));
    const i = intestazioni.findIndex((th) => /GAAP/.test(th.textContent ?? ""));
    expect(i).toBeGreaterThan(0);
    for (const tr of Array.from(t.querySelectorAll("tr"))) {
      expect(tr.children[i].className).toMatch(/\bhidden\b/);
      expect(tr.children[i].className).toMatch(/\bsm:table-cell\b/);
    }
    // Controllo negativo: le altre colonne restano visibili.
    const nascoste = intestazioni.filter((th) => /\bhidden\b/.test(th.className));
    expect(nascoste).toHaveLength(1);
  });

  it("nessuna cifra con piu' di due decimali", () => {
    const t = apri();
    const celle = celleNumeriche(t);
    expect(celle.length).toBeGreaterThanOrEqual(10);
    // Il fixture porta 0.2345, 0.4567, 0.3099: sotto l'unita' la precisione automatica
    // di formatMoney ne darebbe quattro, in entrambe le tabelle.
    for (const c of celle) expect(c, c).not.toMatch(/\d[.,]\d{3,}\b/);
    expect(celle.join(" ")).toMatch(/€\d+,\d{2}\b/);
  });
});

describe("FundamentalsCard — la data della trimestrale", () => {
  it("sotto sm solo la data, il trimestre e le parentesi da sm", () => {
    const t = tabella(monta());
    const prima = t.querySelectorAll("tbody tr")[1].children[0];
    const trimestre = Array.from(prima.querySelectorAll("span")).find((s) => /^Q[1-4] \d{2}$/.test(s.textContent ?? ""));
    expect(trimestre, prima.innerHTML).toBeTruthy();
    expect(trimestre!.className).toMatch(/\bhidden\b.*\bsm:inline\b|\bsm:inline\b.*\bhidden\b/);
    // La data e' a schermo a ogni larghezza.
    expect(prima.textContent).toContain("15/08/26");
    const parentesi = Array.from(prima.querySelectorAll("span")).filter((s) => /^[()]$/.test(s.textContent ?? ""));
    expect(parentesi).toHaveLength(2);
    for (const p of parentesi) expect(p.className).toMatch(/\bhidden\b/);
  });
});

describe("FundamentalsCard — la prossima trimestrale nell'intestazione", () => {
  it("l'EPS atteso porta la sua valuta, non un dollaro scritto a mano", () => {
    corrente = { ...DATI, ...valute("USD", "USD", "EUR") };
    const c = monta();
    expect(c.textContent).toContain("est €0,31");
    expect(c.textContent).not.toMatch(/est \$/);
    expect(c.querySelector("[title*='EPS atteso']")).toHaveAttribute("title", expect.stringContaining("€0,31"));
  });
});

/* Ogni famiglia di cifre ha la valuta che dichiara la fonte (FA-217). SHEL.L
 * quota a Londra e ha tutto in dollari; TSM e PBR ne hanno due. */
describe("FundamentalsCard — la valuta di ogni cifra", () => {
  function celle(tr: Element): string[] {
    return Array.from(tr.children).map((td) => td.textContent ?? "");
  }

  it("ricavi, utile, EPS di bilancio ed EPS del calendario: tutti in dollari", () => {
    corrente = { ...DATI, ...valute("USD", "USD", "USD") };
    const c = monta();

    // Trimestrale: [data, Rev, Est Rev, EPS GAAP, EPS adj., Est EPS, Surp].
    const [prossima, trimestre] = Array.from(tabella(c).querySelectorAll("tbody tr")).map(celle);
    expect(prossima[2]).toBe("$4,10B");
    expect(prossima[5]).toBe("$0,31");
    expect(trimestre[1]).toBe("$4,00B");
    expect(trimestre[2]).toBe("$3,90B");
    expect(trimestre[4]).toBe("$0,23");
    expect(trimestre[5]).toBe("$0,22");
    // L'intestazione della scheda, idem.
    expect(c.textContent).toContain("est $0,31");

    // Annuale: [FY, Rev, YoY, Net Inc, EPS GAAP, EPS adj., Est EPS, Surp].
    fireEvent.click(screen.getByRole("button", { name: "Annuale" }));
    const [stima, fy25] = Array.from(tabella(c).querySelectorAll("tbody tr")).map(celle);
    expect(stima[1]).toBe("$16,00B");
    expect(fy25[1]).toBe("$15,69B");
    expect(fy25[3]).toBe("$1,48B");
    expect(fy25[4]).toBe("$7,46");
  });

  function dueTabelle(): { prossima: string[]; trimestre: string[]; stima: string[]; fy25: string[] } {
    const c = monta();
    const [prossima, trimestre] = Array.from(tabella(c).querySelectorAll("tbody tr")).map(celle);
    fireEvent.click(screen.getByRole("button", { name: "Annuale" }));
    const [stima, fy25] = Array.from(tabella(c).querySelectorAll("tbody tr")).map(celle);
    return { prossima, trimestre, stima, fy25 };
  }

  it("TSM: conti e ricavi stimati in dollari taiwanesi, EPS delle trimestrali in dollari", () => {
    // Una data che cade nel trimestre dei conti, per avere anche l'EPS GAAP.
    const earnings = [{ ...DATI.earnings[0], date: "2026-08-01" }];
    corrente = { ...DATI, earnings, ...valute("TWD", "TWD", "USD") };
    const { prossima, trimestre, stima, fy25 } = dueTabelle();
    // [data, Rev, Est Rev, EPS GAAP, EPS adj., Est EPS]
    expect([prossima[2], prossima[5]]).toEqual(["TWD 4,10B", "$0,31"]);
    expect(trimestre.slice(1, 6)).toEqual(["TWD 4,00B", "TWD 3,90B", "TWD 0,23", "$0,23", "$0,22"]);
    // [FY, Rev, YoY, Net Inc, EPS GAAP, EPS adj., Est EPS]
    expect([stima[1], stima[2], stima[6]]).toEqual(["TWD 16,00B", "+2.0%", "$8,12"]);
    expect([fy25[1], fy25[3], fy25[4]]).toEqual(["TWD 15,69B", "TWD 1,48B", "TWD 7,46"]);
  });

  it("GFI: il ricavo stimato in rand non si confronta con quello in dollari", () => {
    corrente = { ...DATI, ...valute("USD", "ZAR", "USD") };
    const c = monta();
    const riga = tabella(c).querySelectorAll("tbody tr")[1];
    expect(celle(riga).slice(1, 3)).toEqual(["$4,00B", "R3,90B"]);
    // Superare 3,9 miliardi di rand con 4 di dollari non e' un esito.
    expect(riga.children[1].className).not.toMatch(/emerald|green|red|rose/);
    fireEvent.click(screen.getByRole("button", { name: "Annuale" }));
    const stima = celle(tabella(c).querySelectorAll("tbody tr")[0]);
    expect([stima[1], stima[2]]).toEqual(["R16,00B", "—"]);
  });

  it("VALE: il ricavo pubblicato e' in reais e non batte una stima in dollari", () => {
    const earnings = [{ ...DATI.earnings[0], revenue_reported: 53.1e9, revenue_estimate: 10.8e9 }];
    corrente = { ...DATI, earnings, ...valute("USD", "USD", "USD", "BRL") };
    const riga = tabella(monta()).querySelectorAll("tbody tr")[1];
    expect(celle(riga).slice(1, 3)).toEqual(["R$53,10B", "$10,80B"]);
    expect(riga.children[1].className).not.toMatch(/emerald|green|red|rose/);
  });

  it("PBR: conti in dollari, ricavo pubblicato e stimato in reais, che fra loro si confrontano", () => {
    const earnings = [{ ...DATI.earnings[0], revenue_reported: 140e9, revenue_estimate: 135e9 }];
    corrente = { ...DATI, earnings, ...valute("USD", "BRL", "USD", "BRL") };
    const c = monta();
    const riga = tabella(c).querySelectorAll("tbody tr")[1];
    expect(celle(riga).slice(1, 3)).toEqual(["R$140,00B", "R$135,00B"]);
    expect(riga.children[1].className).toMatch(/emerald|green/);
    fireEvent.click(screen.getByRole("button", { name: "Annuale" }));
    expect(celle(tabella(c).querySelectorAll("tbody tr")[0]).slice(1, 3)).toEqual(["R$16,00B", "—"]);
  });

  it("senza ricavo pubblicato la cella prende quello dei conti, con la valuta dei conti", () => {
    const earnings = [{ ...DATI.earnings[0], date: "2026-08-01", revenue_reported: null, revenue_estimate: 1e9 }];
    corrente = { ...DATI, earnings, ...valute("USD", "BRL", "USD", "BRL") };
    const riga = tabella(monta()).querySelectorAll("tbody tr")[1];
    expect(celle(riga)[1]).toMatch(/^\$\d/);
    expect(riga.children[1].className).not.toMatch(/emerald|green|red|rose/);
  });

  it("nella stessa valuta il confronto resta", () => {
    const riga = tabella(monta()).querySelectorAll("tbody tr")[1];
    expect(riga.children[1].className).toMatch(/emerald|green/);
  });

  describe("il grafico", () => {
    const conRisultati: Fundamentals = {
      ...DATI,
      earnings: ["2025-02-15", "2025-05-15", "2025-08-15", "2025-11-15"].map((date) => ({
        date, eps_estimate: 2, eps_reported: 2.5, surprise_pct: 25, revenue_estimate: 3e9, revenue_reported: null,
      })),
    };
    async function disegnato(
      v: ReturnType<typeof valute>, annuale: boolean, date = conRisultati.earnings,
    ): Promise<Grafico> {
      corrente = { ...conRisultati, earnings: date, ...v };
      monta();
      if (annuale) fireEvent.click(screen.getByRole("button", { name: "Annuale" }));
      await waitFor(() => expect(grafico?.data.some((p) => p.label.startsWith("FY"))).toBe(annuale));
      return grafico!;
    }

    it("ogni asse porta la valuta delle cifre che disegna", async () => {
      const trimestrale = await disegnato(valute("TWD", "TWD", "USD"), false);
      expect([trimestrale.currency, trimestrale.epsCurrency]).toEqual(["TWD", "USD"]);
      document.body.innerHTML = "";
      grafico = null;
      // L'annuale disegna i conti: gli EPS sono in dollari taiwanesi anche loro.
      const annuale = await disegnato(valute("TWD", "TWD", "USD"), true);
      expect([annuale.currency, annuale.epsCurrency]).toEqual(["TWD", "TWD"]);
    });

    it("le stime di EPS in un'altra valuta non stanno sull'asse degli EPS dei conti", async () => {
      const tsm = await disegnato(valute("TWD", "TWD", "USD"), true);
      expect(tsm.data.find((p) => p.label === "FY25")).toMatchObject({ eps: 7.4567, eps_est: null });
      expect(tsm.data.every((p) => p.eps_est == null)).toBe(true);
      document.body.innerHTML = "";
      grafico = null;
      const usa = await disegnato(valute("USD", "USD", "USD"), true);
      expect(usa.data.find((p) => p.label === "FY25")).toMatchObject({ eps: 7.4567, eps_est: 8 });
      expect(usa.data.at(-1)).toMatchObject({ eps: null, eps_est: 8.1234 });
    });

    it("PRU.L: senza una stima da disegnare l'anno in corso non e' una colonna vuota", async () => {
      const g = await disegnato(valute("USD", "GBP", "GBP"), true, []);
      expect(g.data.at(-1)).toMatchObject({ eps: expect.any(Number) });
      document.body.innerHTML = "";
      grafico = null;
      const usa = await disegnato(valute("USD", "USD", "USD"), true, []);
      expect(usa.data.length).toBe(g.data.length + 1);
    });

    it("VALE: fra le trimestrali il ricavo e' in reais, e le stime in dollari non gli stanno accanto", async () => {
      const g = await disegnato(valute("USD", "USD", "USD", "BRL"), false);
      expect(g.currency).toBe("BRL");
      expect(g.data.every((p) => p.revenue_est == null)).toBe(true);
    });

    it("le barre dei ricavi stimati spariscono se sono in un'altra valuta", async () => {
      for (const annuale of [false, true]) {
        const gfi = await disegnato(valute("USD", "ZAR", "USD"), annuale);
        expect(gfi.data.map((p) => p.revenue_est ?? null).filter((v) => v !== null)).toEqual([]);
        document.body.innerHTML = "";
        grafico = null;
        const usa = await disegnato(valute("USD", "USD", "USD"), annuale);
        expect(usa.data.filter((p) => p.revenue_est).length).toBeGreaterThan(1);
        document.body.innerHTML = "";
        grafico = null;
      }
    });
  });

  it("valute ignote: le cifre restano NUDE, mai dollari", () => {
    corrente = { ...DATI, ...valute(null, null, null) };
    const c = monta();
    const trimestre = celle(tabella(c).querySelectorAll("tbody tr")[1]);
    expect(trimestre[1]).toBe("4,00B");
    fireEvent.click(screen.getByRole("button", { name: "Annuale" }));
    const fy25 = celle(tabella(c).querySelectorAll("tbody tr")[1]);
    expect(fy25[1]).toBe("15,69B");
    expect(fy25[3]).toBe("1,48B");
    // Il controllo che conta: da nessuna parte un dollaro preso in prestito.
    expect(tabella(c).textContent).not.toContain("$");
  });
});

describe("FundamentalsCard — la confidenza", () => {
  it("compare sotto il 90%: due anni di bilancio su quattro attesi", () => {
    monta();
    // 6 valori annuali su 12, trimestrale 2 su 2, risultato passato 2 su 2.
    expect(screen.getByText("Confidenza 63%")).toHaveAttribute("title", expect.stringContaining("10 valori su 16"));
  });

  it("con il bilancio completo non c'e'", () => {
    const anno = (y: number) => ({ fiscal_year_end: `${y}-12-31`, revenue: 1e9, net_income: 1e8, eps: 1 });
    corrente = { ...DATI, annual: [anno(2025), anno(2024), anno(2023), anno(2022)] };
    monta();
    expect(screen.queryByText(/Confidenza/)).toBeNull();
  });
});
