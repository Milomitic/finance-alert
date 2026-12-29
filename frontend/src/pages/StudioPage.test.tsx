import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { intervallo, parametriDaUrl } from "@/lib/studio";

import StudioPage from "./StudioPage";

/* FA-157: la pagina Studio. Lo stato e' nell'URL, e ogni numero ha il suo caso base. */

const risposte: Record<string, unknown> = {
  // F2: ogni studio «dopo un movimento» chiede anche la griglia.
  "/api/studio/sensibilita": { simbolo: "AAPL", netto: null, sedute: 5, soglie: [-10], orizzonti: [21], celle: [], confronti: 0, sopravvissuti: 0 },
  // FA-200: ogni studio chiede le sue varianti, e la colonna gli studi salvati.
  "/api/studio/tentativi": { simbolo: "AAPL", modello: "dopo_movimento", giorni: 30, varianti: 1, probabilita_falso: 0.05 },
  "/api/studio/salvati": [],
};
/** Gli URL letti, nell'ordine. */
const chieste: string[] = [];
/** Le chiamate che scrivono (FA-200): metodo, percorso e corpo. */
const scritture: { metodo: string; url: string; corpo: unknown }[] = [];
vi.mock("@/api/client", async () => {
  const actual = await vi.importActual<typeof import("@/api/client")>("@/api/client");
  return {
    ...actual,
    api: async (url: string, init?: RequestInit) => {
      if (init?.method && init.method !== "GET") {
        // Il finto restituisce o lancia da solo, senza vi.fn() di mezzo (CLAUDE.md).
        if (risposte.__scrittura_fallisce) throw new actual.ApiError(422, "il nome e' troppo lungo");
        scritture.push({ metodo: init.method, url, corpo: init.body ? JSON.parse(String(init.body)) : null });
        return init.method === "DELETE" ? undefined : { id: 99 };
      }
      chieste.push(url);
      const r = risposte[url.split("?")[0]];
      if (r === "mercato") throw new actual.ApiError(404, "^GSPC non e' un titolo del catalogo");
      return r;
    },
  };
});

const misura = (media: number, finestre = 6) => ({
  casi: 12, finestre, media, mediana: media, quota_positivi: 0.5,
  intervallo: finestre >= 2 ? [media - 0.01, media + 0.01] : null,
});

function monta(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { ...render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}><StudioPage /></MemoryRouter></QueryClientProvider>), qc };
}

describe("parametri dall'URL", () => {
  it("valori ammessi dal server anche da un link scritto a mano", () => {
    const p = parametriDaUrl(new URLSearchParams("simbolo=aapl&modello=boh&sedute=500&soglia=0&orizzonte=-3"));
    expect(p).toMatchObject({ simbolo: "AAPL", modello: "dopo_movimento", sedute: 63, soglia: -10, orizzonte: 1 });
  });

  it("l'intervallo dice perche' manca", () => {
    expect(intervallo(misura(0.02, 1) as never)).toMatch(/meno di due finestre/);
    expect(intervallo(misura(0.02) as never)).toBe("da +1,0% a +3,0%");
  });
});

describe("StudioPage", () => {
  it("senza simbolo propone le domande di OGGI, e una scelta apre lo studio (D-81, 2026-12-03)", async () => {
    risposte["/api/studio/domande_di_oggi"] = { domande: [{
      simbolo: "TJX", nome: "TJX Companies", origine: "posizione", tipo: "rsi_sotto_30",
      domanda: "Cosa ha fatto TJX Companies nelle 21 sedute dopo essere sceso sotto 30 di RSI?", oggi: "RSI oggi 17",
      parametri: { simbolo: "TJX", modello: "dopo_livello", condizione: "rsi_sotto_30", orizzonte: "21" },
    }] };
    risposte["/api/studio/dopo_livello"] = {
      simbolo: "TJX", condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
      intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
      parametri: { condizione: "rsi_sotto_30", orizzonte: 21 },
    };
    monta("/studio");
    const b = await screen.findByRole("button", { name: /TJX Companies nelle 21 sedute.*RSI oggi 17/ });
    expect(b).toHaveTextContent("In portafoglio");
    fireEvent.click(b);
    expect(await screen.findByRole("heading", { name: /TJX · Dopo un livello/ })).toBeInTheDocument();
  });

  it("mentre il server le prepara lo dice, e non le chiama «nessuna»", async () => {
    risposte["/api/studio/domande_di_oggi"] = { domande: [], in_preparazione: true };
    monta("/studio");
    expect(await screen.findByText(/serve circa un minuto/)).toBeInTheDocument();
    expect(screen.queryByText(/Oggi nessuna condizione insolita/)).toBeNull();
  });

  it("un giorno senza condizioni insolite lo dice, invece di inventare domande", async () => {
    risposte["/api/studio/domande_di_oggi"] = { domande: [] };
    monta("/studio");
    expect(await screen.findByText(/Oggi nessuna condizione insolita/)).toBeInTheDocument();
  });

  it("dopo un movimento: condizione contro base", async () => {
    risposte["/api/studio/dopo_movimento"] = {
      simbolo: "AAPL", condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
      intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
      parametri: { sedute: 5, soglia_pct: -10, orizzonte: 21 },
    };
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-10&sedute=5&orizzonte=21");
    expect(await screen.findByText("Dopo il movimento")).toBeInTheDocument();
    expect(screen.getByText("Base: tutte le finestre")).toBeInTheDocument();
    expect(screen.getByText("+2,00%")).toBeInTheDocument();
    // D-84: il verdetto sta sopra i numeri, con l'intervallo della differenza.
    expect(screen.getByText("Non concludente")).toBeInTheDocument();
    expect(screen.getByText(/da −1,00% a \+5,00%, 95%/)).toBeInTheDocument();
  });

  it("attorno a un evento: il percorso e la misura", async () => {
    risposte["/api/studio/evento"] = {
      simbolo: "AAPL", tipo: "trimestrali", serie_macro: null, eventi: 0, percorso: [],
      a_orizzonte: misura(0, 0), base: misura(0.001), orizzonte: 5,
      differenza: null, intervallo_differenza: null, verdetto: "non_concludente",
    };
    monta("/studio?simbolo=AAPL&modello=evento");
    // FA-192: un messaggio solo, senza verdetto «0 finestre» ne' tabella di trattini.
    expect(await screen.findByText(/Nessuna trimestrale nota per AAPL/)).toBeInTheDocument();
    expect(screen.queryByText("Non concludente")).toBeNull();
    expect(screen.queryByText("Base: tutte le finestre")).toBeNull();
  });

  it("un effetto che cambia segno fra le due meta' non e' «diverso», e la distribuzione si vede (ondata 1)", async () => {
    risposte["/api/studio/dopo_movimento"] = {
      simbolo: "AAPL",
      condizione: { ...misura(0.03, 40), mediana: -0.01, p10: -0.08, p90: 0.12, peggiore: -0.2, migliore: 0.3 },
      base: misura(0.01, 120), differenza: 0.02, intervallo_differenza: [0.005, 0.035], verdetto: "instabile",
      stabilita: { prima: 0.05, seconda: -0.01, concordi: false },
      istogramma: [{ da: -0.1, a: 0, condizione: 0.4, base: 0.5 }, { da: 0, a: 0.1, condizione: 0.6, base: 0.5 }],
      parametri: { sedute: 5, soglia_pct: -10, orizzonte: 21 },
    };
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-10&sedute=5&orizzonte=21");
    expect(await screen.findByText("Non regge nelle due metà")).toBeInTheDocument();
    expect(screen.getByText(/Prima metà \+5,00% · seconda metà −1,00%/)).toBeInTheDocument();
    expect(screen.getByText("Distribuzione")).toBeInTheDocument();
    expect(screen.getByText("−20,0%")).toBeInTheDocument();
    // D-87: il risultato ripete la domanda.
    expect(screen.getByRole("heading", { name: /AAPL · Dopo un movimento/ })).toBeInTheDocument();
    // FA-192: la frase col meno tipografico, e l'istogramma dice le mediane e lo zero.
    expect(screen.getByText(/si era mosso di −10% o peggio in 5 sedute/)).toBeInTheDocument();
    expect(screen.getByText(/linea: mediana −1,0%/)).toBeInTheDocument();
    expect(screen.getByText("tratteggio: zero")).toBeInTheDocument();
    // 2026-12-01: il riepilogo in testa, quattro tessere ciascuna con la base.
    expect(screen.getByText("Mediana a 21 sedute")).toBeInTheDocument();
    expect(screen.getByText("Campione")).toBeInTheDocument();
    expect(screen.getAllByText(/^base /).length).toBeGreaterThanOrEqual(3);
  });

  it("su telefono, a studio calcolato, il modulo e' una riga che si riapre (FA-192)", async () => {
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      matches: q.includes("max-width"), media: q, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    try {
      risposte["/api/studio/dopo_movimento"] = {
        simbolo: "AAPL", condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
        intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
        parametri: { sedute: 5, soglia_pct: -10, orizzonte: 21 },
      };
      monta("/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-10&sedute=5&orizzonte=21");
      expect(await screen.findByText("AAPL · −10% in 5 · 21 sedute")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Calcola" })).toBeNull();
      screen.getByRole("button", { name: "Modifica" }).click();
      expect(await screen.findByRole("button", { name: "Calcola" })).toBeInTheDocument();
      // I tre modelli in un menu: a 375 px il gruppo usciva dal bordo.
      expect(screen.getByRole("combobox", { name: "Domanda" })).toBeInTheDocument();
    } finally {
      window.matchMedia = mm;
    }
  });

  it("il percorso con la discesa massima, e i casi uno per uno (FA-193, FA-194)", async () => {
    risposte["/api/studio/dopo_movimento"] = {
      simbolo: "AAPL", condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
      intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
      parametri: { sedute: 5, soglia_pct: -10, orizzonte: 21 },
      percorso: [0, 1, 2].map((k) => ({ seduta: k, media: 0.01 * k, mediana: 0.008 * k, p10: -0.02 * k, p90: 0.03 * k, base: 0.002 * k })),
      escursioni: { mae_mediana: -0.041, mae_p10: -0.112, mfe_mediana: 0.065, mfe_p90: 0.2, casi: 12,
        calo_prima_mediana: -0.023, calo_prima_p10: -0.087 },
      escursioni_base: { mae_mediana: -0.031, mfe_mediana: 0.052, calo_prima_mediana: -0.015, casi: 900 },
      elenco_casi: [
        { data: "2025-04-07", esito: 0.05, episodio: 6, primo: false, mossa: -0.12, mae: -0.064, mfe: 0.071, calo_prima_del_massimo: -0.033,
          ingresso: "2025-04-07", fine: "2025-05-06", giorno_discesa: "2025-04-21", giorno_salita: null },
        { data: "2025-04-04", esito: 0.08, episodio: 6, primo: true, mossa: -0.14 },
        { data: "2020-03-12", esito: -0.03, episodio: 5, primo: true, mossa: -0.2 },
      ],
    };
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-10&sedute=5&orizzonte=21");
    // 2026-12-03: le escursioni in tessere, ognuna col suo caso base.
    expect(await screen.findByText("Calo prima del massimo")).toBeInTheDocument();
    expect(screen.getByText("−4,1%")).toBeInTheDocument();
    expect(screen.getByText(/1 su 10 oltre −11,2%/)).toBeInTheDocument();
    expect(screen.getByText(/base −1,5%/)).toBeInTheDocument();
    // E caso per caso, nella tabella.
    expect(screen.getByRole("columnheader", { name: "Calo prima del max" })).toBeInTheDocument();
    expect(screen.getByText("−3,3%")).toBeInTheDocument();
    // E il periodo a cui si riferiscono: fine della finestra e giorno del minimo.
    expect(screen.getByRole("columnheader", { name: "Fino al" })).toBeInTheDocument();
    expect(screen.getByText("2025-05-06")).toBeInTheDocument();
    expect(screen.getByText("21/4/25")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Rendimento cumulato di AAPL nelle 21 sedute/ })).toBeInTheDocument();
    expect(screen.getByText("I 12 casi (6 episodi)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Esporta CSV/ })).toBeInTheDocument();
    expect(screen.getByText("2020-03-12")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Solo il primo giorno di ogni episodio/));
    expect(screen.queryByText("2025-04-07")).toBeNull();
    expect(screen.getByText("2025-04-04")).toBeInTheDocument();
  });

  it("la stagionalita' e' un forest plot con il calendario anno per anno (FA-195)", async () => {
    const mese = (n: string, media: number, sig: boolean) => ({ mese: n, ...misura(media, 30), significativo: sig });
    risposte["/api/studio/stagionalita"] = {
      simbolo: "^GSPC",
      mesi: [mese("gen", 0.012, false), mese("apr", 0.0136, true)],
      base_mesi: misura(0.006, 360), giorni: [{ giorno: "lun", ...misura(0.0002, 900) }], base_giorni: misura(0.0003, 4500),
      confronti: 17, sopravvissuti: 4,
      calendario: { anni: [{ anno: 2025, mesi: Array(12).fill(0.01), anno_totale: 0.12, parziale: false }],
        media_mesi: Array(12).fill(0.01), positivi_mesi: Array(12).fill(0.6), casi_mesi: Array(12).fill(1), ultimo_mese: "2025-12" },
    };
    monta("/studio?simbolo=%5EGSPC&modello=stagionalita");
    expect(await screen.findByRole("img", { name: /Rendimento medio per mese di \^GSPC, con l'intervallo al 95%/ })).toBeInTheDocument();
    expect(screen.getByText(/Punto: media del mese; barra: intervallo al 95%/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Anno per anno" })).toBeInTheDocument();
  });

  it("toccare prima: la barra divisa con gli intervalli (FA-196)", async () => {
    risposte["/api/studio/primo_passaggio"] = {
      simbolo: "AAPL", disponibile: true, finestre: 120, target: 48, stop: 42, nessuno: 30,
      intervallo_target: [0.31, 0.49], intervallo_stop: [0.27, 0.44], intervallo_nessuno: [0.18, 0.33],
      dal: "2016-05-05", al: "2026-11-26", verdetto: "descritto",
    };
    monta("/studio?simbolo=AAPL&modello=primo_passaggio&target=8&stop=5&orizzonte=21");
    expect(await screen.findByText("prima l'obiettivo")).toBeInTheDocument();
    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.getByText(/48 su 120 · da 31% a 49%/)).toBeInTheDocument();
    expect(screen.getByText(/non una probabilità per domani/)).toBeInTheDocument();
  });

  it("cali e recuperi: il calo di oggi fra quelli della storia (FA-198)", async () => {
    risposte["/api/studio/cali"] = {
      simbolo: "^GSPC", soglia_pct: 10, dal: "1927-12-30",
      episodi: [{ picco: "2020-02-19", minimo: "2020-03-23", recupero: "2020-08-18", profondita: -0.339, sedute_discesa: 23, sedute_recupero: 103 }],
      numero: 30, recuperati: 29, profondita_mediana: -0.19, sedute_recupero_mediane: 250, sedute_discesa_mediane: 60,
      corrente: { profondita: -0.063, picco: "2026-10-06", sedute_dal_picco: 36 }, episodi_piu_profondi_del_corrente: 26,
      cali_passati: 29, meno_profondi_del_corrente: 3, corrente_in_corso: true,
      sott_acqua: [{ data: "2020-01-02", valore: 0 }, { data: "2020-03-23", valore: -0.339 }, { data: "2026-11-26", valore: -0.063 }],
    };
    monta("/studio?simbolo=%5EGSPC&modello=cali&soglia_cali=10");
    expect(await screen.findByText(/sotto il massimo del 6\/10\/2026/)).toBeInTheDocument();
    // 2026-12-03: il calo di oggi contro i cali PASSATI, e nel verso giusto.
    expect(screen.getByText(/cali passati oltre il 10%/))
      .toHaveTextContent(/più profondo di 3 dei 29 cali passati.*\(più profondi: 26\)/);
    expect(screen.getByText("−33,9%")).toBeInTheDocument();
    expect(screen.getByText("103 sedute")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Distanza di \^GSPC dal massimo precedente/ })).toBeInTheDocument();
  });

  it("al netto di un riferimento lo dice nel titolo e nella frase (FA-197)", async () => {
    risposte["/api/studio/dopo_movimento"] = {
      simbolo: "AAPL", netto: "^GSPC", condizione: misura(0.01), base: misura(0.002), differenza: 0.008,
      intervallo_differenza: [-0.01, 0.02], verdetto: "compatibile_con_zero",
      parametri: { sedute: 5, soglia_pct: -10, orizzonte: 21 },
    };
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-10&sedute=5&orizzonte=21&netto=%5EGSPC");
    expect(await screen.findByRole("heading", { name: /AAPL · Dopo un movimento · al netto di S&P 500/ })).toBeInTheDocument();
    // Il titolo c'e' subito, la frase arriva con i dati.
    expect(await screen.findByText(/misurate in eccesso su S&P 500/)).toBeInTheDocument();
  });

  it("gli studi recenti stanno nella colonna della domanda, senza ripetere il corrente (2026-12-03)", async () => {
    localStorage.setItem("studio.recenti", JSON.stringify([
      { query: "simbolo=MSFT&modello=stagionalita", testo: "MSFT · stagionalità" },
    ]));
    risposte["/api/studio/dopo_movimento"] = {
      simbolo: "AAPL", condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
      intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
      parametri: { sedute: 5, soglia_pct: -10, orizzonte: 21 },
    };
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-10&sedute=5&orizzonte=21");
    const nav = await screen.findByRole("navigation", { name: "Studi recenti" });
    expect(nav).toHaveTextContent("MSFT · stagionalità");
    expect(nav).not.toHaveTextContent("AAPL");
    // Il corrente e' stato ricordato per la prossima visita.
    expect(JSON.parse(localStorage.getItem("studio.recenti") ?? "[]")[0].testo).toBe("AAPL · −10% in 5 · 21 sedute");
    expect(screen.getByRole("button", { name: /Copia link/ })).toBeInTheDocument();
    // U1: il verdetto viene prima dei numeri.
    const verdetto = await screen.findByText("Non concludente");
    const numeri = screen.getByText("Mediana a 21 sedute");
    expect(verdetto.compareDocumentPosition(numeri) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("ondata 2: la condizione di oggi, la griglia di sensibilita' colorata solo dove regge (F1, F2)", async () => {
    risposte["/api/studio/dopo_movimento"] = {
      simbolo: "AAPL", condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
      intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
      parametri: { sedute: 5, soglia_pct: -10, orizzonte: 21 },
      oggi: { data: "2026-12-02", mossa: -0.112, dentro: true },
    };
    const cella = (soglia_pct: number, orizzonte: number, differenza: number, significativo: boolean) => ({
      soglia_pct, orizzonte, casi: 40, finestre: 25, differenza, intervallo_differenza: null, mediana: null,
      verdetto: significativo ? "diversa_dalla_base" : "compatibile_con_zero", p_valore: 0.01, significativo,
    });
    risposte["/api/studio/sensibilita"] = {
      simbolo: "AAPL", netto: null, sedute: 5, soglie: [-8, -10], orizzonti: [5, 21],
      celle: [cella(-8, 5, 0.004, false), cella(-8, 21, 0.031, true), cella(-10, 5, -0.02, true), cella(-10, 21, 0.012, false)],
      confronti: 4, sopravvissuti: 2,
    };
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-10&sedute=5&orizzonte=21");
    expect(await screen.findByText("La condizione è vera oggi")).toBeInTheDocument();
    expect(screen.getByText("−11,2%")).toBeInTheDocument();
    const griglia = await screen.findByRole("region", { name: /Sensibilità alla soglia/ });
    const su = (await screen.findByText("+3,1%")).closest("td")!;
    const giu = screen.getByText("−2,0%").closest("td")!;
    const grigia = screen.getByText("+0,4%").closest("td")!;
    expect(su.className).toMatch(/emerald/);
    expect(giu.className).toMatch(/rose/);
    expect(grigia.className).not.toMatch(/emerald|rose/);
    // La domanda fatta e' segnata nella griglia.
    expect(screen.getByText("+1,2%").closest("td")).toHaveAttribute("aria-current", "true");
    expect(griglia).toHaveTextContent("2 su 4");
  });

  it("fuori dalla condizione oggi, una riga e non un avviso (F1)", async () => {
    risposte["/api/studio/dopo_movimento"] = {
      simbolo: "AAPL", condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
      intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
      parametri: { sedute: 5, soglia_pct: -10, orizzonte: 21 },
      oggi: { data: "2026-12-02", mossa: 0.013, dentro: false },
    };
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-10&sedute=5&orizzonte=21");
    expect(await screen.findByText(/Oggi la condizione non c'è/)).toBeInTheDocument();
    expect(screen.queryByText("La condizione è vera oggi")).toBeNull();
  });

  it("trimestrali battute: nell'URL, nella frase e con i conteggi (F3)", async () => {
    risposte["/api/studio/evento"] = {
      simbolo: "NVDA", tipo: "trimestrali", serie_macro: null, eventi: 2, casi_misurati: 2,
      percorso: [{ seduta: -1, media: 0 }, { seduta: 0, media: 0.01, n: 2 }],
      a_orizzonte: misura(0.02), base: misura(0.001), orizzonte: 5,
      differenza: 0.019, intervallo_differenza: [-0.01, 0.04], verdetto: "non_concludente",
      sorpresa: "battute", sorprese: { battute: 30, mancate: 8, senza_stima: 2 },
    };
    monta("/studio?simbolo=NVDA&modello=evento&tipo=trimestrali&orizzonte=5&sorpresa=battute");
    expect(await screen.findByText(/trimestrali passate battute \(.*\), 2 misurate;/)).toBeInTheDocument();
    expect(screen.getByText(/In tutto 30 battute, 8 mancate, 2 senza stima/)).toBeInTheDocument();
    expect(screen.getByText(/La stima è quella conservata dalla fonte/)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Esito delle trimestrali" })).toHaveValue("battute");
  });

  const macro = (extra: Record<string, unknown>) => ({
    simbolo: "AAPL", tipo: "macro", serie_macro: "CPIAUCSL", eventi: 14, casi_misurati: 12,
    percorso: [{ seduta: -1, media: 0 }, { seduta: 0, media: 0.01, n: 12 }],
    a_orizzonte: misura(0.02), base: misura(0.001), orizzonte: 5,
    differenza: 0.019, intervallo_differenza: [-0.01, 0.04], verdetto: "non_concludente",
    sorpresa: "sopra", consenso: { sopra: 14, in_linea: 5, sotto: 8, senza_consenso: 392, dal: "2023-01-12" },
    ...extra,
  });
  const URL_MACRO = "/studio?simbolo=AAPL&modello=evento&tipo=macro&serie=CPIAUCSL&orizzonte=5&sorpresa=sopra";

  it("rilasci sopra il consenso: casi misurati, da quando, e le quote in frazione (FA-204)", async () => {
    risposte["/api/studio/evento"] = macro({});
    monta(URL_MACRO);
    expect(await screen.findByText(/14 rilasci di CPIAUCSL usciti sopra il consenso, 12 misurati/)).toBeInTheDocument();
    expect(screen.getByText(/Con consenso dal 12\/1\/2023: 14 sopra, 5 in linea, 8 sotto, 392 senza \(quelli precedenti, quelli non ancora usciti e quelli senza stima\)/)).toBeInTheDocument();
    expect(chieste.some((u) => u.startsWith("/api/studio/evento") && u.includes("sorpresa=sopra"))).toBe(true);
    // Sotto i 20 casi la quota e' una frazione.
    expect(screen.getAllByText(/6 su 12/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("50%")).toBeNull();
  });

  it("se nessun rilascio passa il filtro lo dice, con quel che il consenso copre (FA-204)", async () => {
    risposte["/api/studio/evento"] = macro({
      eventi: 0, casi_misurati: 0, a_orizzonte: misura(0, 0), percorso: [],
      consenso: { sopra: 0, in_linea: 0, sotto: 0, senza_consenso: 415, dal: null },
    });
    monta(URL_MACRO);
    expect(await screen.findByText(/Nessun rilascio di CPIAUCSL uscito sopra il consenso si può misurare su AAPL/)).toBeInTheDocument();
    expect(screen.getByText(/Nessun rilascio di questa serie ha un consenso abbinato/)).toBeInTheDocument();
  });

  it("toccare prima in R, accanto alla quota che darebbe il caso (F8)", async () => {
    risposte["/api/studio/primo_passaggio"] = {
      simbolo: "AAPL", disponibile: true, finestre: 120, target: 48, stop: 42, nessuno: 30,
      intervallo_target: [0.31, 0.49], intervallo_stop: [0.27, 0.44], intervallo_nessuno: [0.18, 0.33],
      dal: "2016-05-05", al: "2026-11-26", verdetto: "descritto",
      rapporto_r: 1.6, esito_medio_nessuno: 0.01, r_atteso: 0.29, quota_target_casuale: 0.384,
    };
    monta("/studio?simbolo=AAPL&modello=primo_passaggio&target=8&stop=5&orizzonte=21");
    expect(await screen.findByText("+0,29 R")).toBeInTheDocument();
    expect(screen.getByText("a caso 38% obiettivo · rapporto 1,6")).toBeInTheDocument();
  });

  it("dopo un livello, con il contesto e la sua base (F4, F5)", async () => {
    risposte["/api/studio/dopo_livello"] = {
      simbolo: "AAPL", condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
      intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
      parametri: { condizione: "rsi_sotto_30", orizzonte: 21 },
      oggi: { data: "2026-12-02", dentro: true, valore: 27.4 },
      contesto: { nome: "vix_alto", casi_esclusi_senza_dato: 3 },
      base_contesto: { ...misura(0.015), mediana: 0.017 },
    };
    monta("/studio?simbolo=AAPL&modello=dopo_livello&condizione=rsi_sotto_30&orizzonte=21&contesto=vix_alto");
    expect(await screen.findByText(/è entrato sotto 30 di RSI \(il primo giorno/)).toBeInTheDocument();
    expect(screen.getByText(/solo con VIX alto/)).toBeInTheDocument();
    expect(screen.getByText(/Il solo contesto, in ogni giorno, dà una mediana di \+1,7%/)).toBeInTheDocument();
    expect(screen.getByText(/3 casi esclusi/)).toBeInTheDocument();
    expect(screen.getByText("Lo stato c'è oggi")).toBeInTheDocument();
    expect(screen.getByText("Solo il contesto, ogni giorno")).toBeInTheDocument();
    // Niente griglia di sensibilita': non ha una soglia da far variare.
    expect(screen.queryByRole("region", { name: /Sensibilità/ })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Contesto di mercato" })).toHaveValue("vix_alto");
  });

  it("il cono: percentili e livelli da oggi (F7)", async () => {
    risposte["/api/studio/cono"] = {
      simbolo: "AAPL", orizzonte: 2, finestre_disgiunte: 1200,
      punti: [
        { seduta: 1, n: 2500, p5: -0.03, p25: -0.01, p50: 0.001, p75: 0.012, p95: 0.031 },
        { seduta: 2, n: 2499, p5: -0.042, p25: -0.013, p50: 0.002, p75: 0.016, p95: 0.044 },
      ],
      oggi: { data: "2026-12-02", chiusura: 200, livelli: { p5: 191.6, p50: 200.4, p95: 208.8 } },
    };
    monta("/studio?simbolo=AAPL&modello=cono&orizzonte=2");
    expect(await screen.findByText("−4,2% / +4,4%")).toBeInTheDocument();
    expect(screen.getByText("192 – 209")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Percentili del rendimento di AAPL a 1-2 sedute/ })).toBeInTheDocument();
    expect(screen.getByText(/1200 finestre\s+disgiunte/)).toBeInTheDocument();
  });
});

describe("FA-200: varianti e studi salvati", () => {
  const movimento = {
    simbolo: "AAPL", condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
    intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
    parametri: { sedute: 5, soglia_pct: -10, orizzonte: 21 },
  };

  it("sotto il verdetto, da due varianti in su, la probabilita' di un falso positivo", async () => {
    risposte["/api/studio/dopo_movimento"] = movimento;
    risposte["/api/studio/tentativi"] = { simbolo: "AAPL", modello: "dopo_movimento", giorni: 30, varianti: 7, probabilita_falso: 1 - 0.95 ** 7 };
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&sedute=5&soglia=-10&orizzonte=21");
    expect(await screen.findByText(/Hai provato 7 varianti di questa domanda su AAPL in 30 giorni/)).toBeInTheDocument();
    expect(screen.getByText(/circa 30%/)).toBeInTheDocument();
    expect(screen.getByText(/approssimazione/)).toBeInTheDocument();
  });

  it("con una variante sola non dice niente", async () => {
    risposte["/api/studio/dopo_movimento"] = movimento;
    risposte["/api/studio/tentativi"] = { simbolo: "AAPL", modello: "dopo_movimento", giorni: 30, varianti: 1, probabilita_falso: 0.05 };
    const { qc } = monta("/studio?simbolo=AAPL&modello=dopo_movimento&sedute=5&soglia=-10&orizzonte=21");
    // Il risultato e' reso (pavimento), e la frase non c'e'.
    expect(await screen.findByRole("heading", { name: /AAPL · Dopo un movimento/ })).toBeInTheDocument();
    await screen.findByText(/sedute dopo ogni giorno in cui AAPL/);
    // Si aspetta che il conteggio sia ARRIVATO: senza, l'assenza della frase
    // sarebbe vera anche prima della risposta, cioe' vera di niente.
    await waitFor(() => expect(qc.getQueryCache().findAll({ queryKey: ["studio", "tentativi"] })
      .some((q) => q.state.status === "success")).toBe(true));
    expect(screen.queryByText(/Hai provato/)).toBeNull();
  });

  it("«Salva» manda la domanda del modulo, e l'elenco dei salvati la riapre e la cancella", async () => {
    scritture.length = 0;
    delete risposte.__scrittura_fallisce;
    const conferma = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    risposte["/api/studio/dopo_movimento"] = movimento;
    risposte["/api/studio/salvati"] = [{
      id: 3, nome: "TJX · entrato RSI sotto 30", simbolo: "TJX", modello: "dopo_livello",
      parametri: { simbolo: "TJX", modello: "dopo_livello", condizione: "rsi_sotto_30", orizzonte: "21" },
      creato_il: "2026-12-20T10:00:00Z",
    }];
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&sedute=5&soglia=-10&orizzonte=21");
    const salvato = await screen.findByRole("link", { name: "TJX · entrato RSI sotto 30" });
    expect(salvato).toHaveAttribute("href", "/studio?simbolo=TJX&modello=dopo_livello&condizione=rsi_sotto_30&orizzonte=21");

    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(scritture).toHaveLength(1));
    expect(scritture[0]).toMatchObject({
      metodo: "POST", url: "/api/studio/salvati",
      corpo: { simbolo: "AAPL", modello: "dopo_movimento",
        parametri: { simbolo: "AAPL", modello: "dopo_movimento", sedute: "5", soglia: "-10", orizzonte: "21" } },
    });
    expect((scritture[0].corpo as { nome: string }).nome).toMatch(/^AAPL · /);

    // Senza conferma non si cancella niente; con la conferma si'.
    const elimina = screen.getByRole("button", { name: "Elimina lo studio salvato «TJX · entrato RSI sotto 30»" });
    fireEvent.click(elimina);
    expect(conferma).toHaveBeenCalledTimes(1);
    expect(scritture).toHaveLength(1);
    fireEvent.click(elimina);
    await waitFor(() => expect(scritture).toHaveLength(2));
    expect(scritture[1]).toMatchObject({ metodo: "DELETE", url: "/api/studio/salvati/3" });
    conferma.mockRestore();
  });

  it("una domanda gia' salvata non si salva due volte", async () => {
    delete risposte.__scrittura_fallisce;
    risposte["/api/studio/dopo_movimento"] = movimento;
    risposte["/api/studio/salvati"] = [{
      id: 4, nome: "AAPL dopo un calo", simbolo: "AAPL", modello: "dopo_movimento",
      // Stessi parametri in un altro ordine: e' la stessa domanda.
      parametri: { orizzonte: "21", soglia: "-10", sedute: "5", modello: "dopo_movimento", simbolo: "AAPL" },
      creato_il: "2026-12-20T10:00:00Z",
    }];
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&sedute=5&soglia=-10&orizzonte=21");
    expect(await screen.findByRole("button", { name: "Salvato" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
  });

  it("un salvataggio fallito lo dice, invece di non fare niente", async () => {
    risposte.__scrittura_fallisce = true;
    risposte["/api/studio/dopo_movimento"] = movimento;
    risposte["/api/studio/salvati"] = [];
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&sedute=5&soglia=-10&orizzonte=21");
    fireEvent.click(await screen.findByRole("button", { name: "Salva" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Studio non salvato: il nome e' troppo lungo");
    delete risposte.__scrittura_fallisce;
  });
});

describe("StudioPage: un 404 si legge senza il codice HTTP", () => {
  it.each([
    ["contro un riferimento", "&netto=%5EGSPC", "^GSPC non e' un titolo del catalogo: scegli un altro riferimento."],
    ["nel confronto", "&altri=TSM", "^GSPC non e' un titolo del catalogo"],
  ])("%s", async (_nome, parametri, frase) => {
    risposte["/api/studio/dopo_movimento"] = "mercato";
    risposte["/api/studio/multipli"] = "mercato";
    monta(`/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-5${parametri}`);
    expect(await screen.findByText(frase)).toBeInTheDocument();
    expect(screen.queryByText(/HTTP 404/)).toBeNull();
  });
});

describe("dopo un segnale (FA-202)", () => {
  it("dall'URL chiede il detector e il verso, e conta le combinazioni senza probabilita'", async () => {
    risposte["/api/studio/dopo_segnale"] = {
      simbolo: "ENI.MI", detector: "trend_pullback", tono: "bull", settore: null, orizzonte_proprio: 63,
      dal: "2026-05-15", al: "2026-12-18", in_attesa: 0, ambiti: [{ ambito: "universo", celle: [] }], casi: [],
    };
    risposte["/api/studio/tentativi"] = { simbolo: "ENI.MI", modello: "dopo_segnale", giorni: 30, varianti: 3, probabilita_falso: 0.14 };
    monta("/studio?simbolo=ENI.MI&modello=dopo_segnale&detector=trend_pullback&tono=bull");
    expect(await screen.findByText(/Hai guardato 3 combinazioni di detector e verso su ENI\.MI/)).toBeInTheDocument();
    expect(screen.queryByText(/0,95/)).toBeNull();
    expect(chieste).toContain("/api/studio/dopo_segnale?simbolo=ENI.MI&detector=trend_pullback&tono=bull");
    expect(screen.getByRole("heading", { name: "ENI.MI · Dopo un segnale" })).toBeInTheDocument();
  });

  it("un mercato non ha segnali, e la pagina non dice che non esiste", async () => {
    risposte["/api/studio/dopo_segnale"] = "mercato";
    monta("/studio?simbolo=%5EGSPC&modello=dopo_segnale&detector=trend_pullback");
    expect(await screen.findByText(/solo i titoli hanno segnali, i mercati no/)).toBeInTheDocument();
    expect(screen.queryByText(/né fra i mercati/)).toBeNull();
  });
});

describe("StudioPage: la condizione sul rapporto (FA-203)", () => {
  const url = "/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-10&sedute=5&orizzonte=21&netto=%5EGSPC&su=rapporto";
  const risposta = {
    simbolo: "AAPL", netto: "^GSPC", su: "rapporto", dal: "2020-03-02", al: "2026-12-18", sedute_comuni: 1712,
    condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
    intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
    parametri: { sedute: 5, soglia_pct: -10, orizzonte: 21 },
    oggi: { data: "2026-12-18", mossa: -0.04, dentro: false },
    percorso: [{ seduta: 0, media: 0 }, { seduta: 1, media: 0.01 }],
  };

  it("chiede il rapporto e non nomina il prezzo di A da solo", async () => {
    risposte["/api/studio/dopo_movimento"] = risposta;
    chieste.length = 0;
    const { container } = monta(url);
    expect(await screen.findByRole("heading", { name: "AAPL · Dopo un movimento · rapporto con S&P 500" })).toBeInTheDocument();
    await waitFor(() => expect(chieste.some((u) => u.startsWith("/api/studio/sensibilita"))).toBe(true));
    for (const rotta of ["/api/studio/dopo_movimento", "/api/studio/sensibilita"]) {
      const chiesta = chieste.find((u) => u.startsWith(rotta))!;
      expect(new URLSearchParams(chiesta.split("?")[1]).get("su"), rotta).toBe("rapporto");
    }
    const testo = container.textContent ?? "";
    expect(testo).toContain("ogni giorno in cui il rapporto AAPL/S&P 500 si era mosso");
    expect(testo).toContain("il rapporto AAPL/S&P 500 ha fatto −4,0%");
    expect(testo).toContain("1712 sedute in comune, dal 2/3/2020 al 18/12/2026");
    expect(testo).toContain("significa che AAPL ha battuto S&P 500, non che AAPL è salito");
    // Nessuna frase con A come soggetto della mossa.
    expect(testo).not.toMatch(/(in cui|—|c'è:|c’è:) AAPL (si era mosso|ha fatto)/);
    expect(testo).not.toContain("in eccesso su");
    // Il nome dello studio (recenti e salvati) distingue le due domande.
    expect(screen.getByRole("heading", { name: /rapporto con/ })).toBeInTheDocument();
    expect(testo).toContain("rapporto con S&P 500");
  });

  it("col prezzo il netto resta detto, e il nome dello studio lo porta", async () => {
    risposte["/api/studio/dopo_movimento"] = { ...risposta, su: "prezzo" };
    chieste.length = 0;
    const { container } = monta(url.replace("&su=rapporto", ""));
    expect(await screen.findByRole("heading", { name: "AAPL · Dopo un movimento · al netto di S&P 500" })).toBeInTheDocument();
    const chiesta = chieste.find((u) => u.startsWith("/api/studio/dopo_movimento"))!;
    expect(new URLSearchParams(chiesta.split("?")[1]).has("su")).toBe(false);
    expect(await screen.findByText(/in eccesso su S&P 500/)).toBeInTheDocument();
    expect(container.textContent).not.toContain("sedute in comune");
  });
});

describe("StudioPage: rapporto, i casi ai bordi (FA-203)", () => {
  const base = {
    simbolo: "AAPL", netto: "TSM", condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
    intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
  };

  it("«dopo un livello» parla del rapporto", async () => {
    risposte["/api/studio/dopo_livello"] = {
      ...base, parametri: { condizione: "rsi_sotto_30", orizzonte: 21 },
      oggi: { data: "2026-12-18", dentro: false, valore: 44 },
    };
    const { container } = monta("/studio?simbolo=AAPL&modello=dopo_livello&condizione=rsi_sotto_30&orizzonte=21&netto=TSM&su=rapporto");
    expect(await screen.findByText(/il rapporto AAPL\/TSM oggi \(al 18\/12\/2026\) non è/)).toBeInTheDocument();
    expect(container.textContent).toContain("ogni volta che il rapporto AAPL/TSM è entrato");
  });

  it("un link con «Contro» uguale al simbolo lo dice, e non chiede niente", async () => {
    chieste.length = 0;
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&netto=AAPL&su=rapporto");
    expect(await screen.findByText(/non si può fare il rapporto di AAPL con se stesso/i)).toBeInTheDocument();
    expect(chieste.filter((u) => u.startsWith("/api/studio/dopo_movimento"))).toHaveLength(0);
  });

  it("«Salva» dà al nome il riferimento, e cambiare «Condizione su» rifà la richiesta", async () => {
    risposte["/api/studio/dopo_movimento"] = { ...base, parametri: { sedute: 5, soglia_pct: -10, orizzonte: 21 } };
    chieste.length = 0;
    scritture.length = 0;
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-10&sedute=5&orizzonte=21&netto=TSM&su=rapporto");
    await screen.findByRole("heading", { name: /rapporto con TSM/ });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(scritture).toHaveLength(1));
    expect((scritture[0].corpo as { nome: string }).nome).toMatch(/^AAPL · .*· rapporto con TSM$/);
    fireEvent.click(screen.getByRole("button", { name: "il prezzo di AAPL" }));
    fireEvent.click(screen.getByRole("button", { name: "Calcola" }));
    await waitFor(() => {
      const movimenti = chieste.filter((u) => u.startsWith("/api/studio/dopo_movimento"));
      expect(movimenti).toHaveLength(2);
      expect(new URLSearchParams(movimenti[1].split("?")[1]).has("su")).toBe(false);
    });
  });
});

describe("FA-203: salvare un confronto fra simboli", () => {
  it("il nome dice con chi, sta nei 120 caratteri del server e i simboli sono nei parametri", async () => {
    scritture.length = 0;
    delete risposte.__scrittura_fallisce;
    risposte["/api/studio/dopo_livello"] = {
      simbolo: "FTSEMIB.MI", condizione: misura(0.03), base: misura(0.01), differenza: 0.02,
      intervallo_differenza: [-0.01, 0.05], verdetto: "non_concludente",
      parametri: { condizione: "massimo_52s", orizzonte: 252 },
    };
    monta("/studio?simbolo=FTSEMIB.MI&modello=dopo_livello&condizione=massimo_52s&orizzonte=252"
      + "&netto=%5ESTOXX50E&altri=STMMI.MI,ENEL.MI,ISP.MI");
    fireEvent.click(await screen.findByRole("button", { name: "Salva" }));
    await waitFor(() => expect(scritture).toHaveLength(1));
    const corpo = scritture[0].corpo as { nome: string; simbolo: string; parametri: Record<string, string> };
    expect(corpo.simbolo).toBe("FTSEMIB.MI");
    expect(corpo.parametri.altri).toBe("STMMI.MI,ENEL.MI,ISP.MI");
    expect(corpo.nome).toContain("nuovo massimo");
    expect(corpo.nome.length).toBeLessThanOrEqual(120);
    // Si accorcia la domanda, non l'elenco dei simboli: e' cio' che distingue due confronti.
    expect(corpo.nome.endsWith("… · con STMMI.MI, ENEL.MI, ISP.MI")).toBe(true);
  });
});

describe("FA-203: il confronto fra simboli nella pagina", () => {
  const voce = (simbolo: string) => ({
    simbolo, errore: null,
    risultato: {
      simbolo, condizione: misura(0.03, 30), base: misura(0.01, 90), differenza: 0.02,
      intervallo_differenza: [-0.01, 0.05], verdetto: "compatibile_con_zero",
      dal: "2020-03-02", al: "2026-12-23", sedute_comuni: 1700,
    },
  });
  const prepara = () => {
    risposte["/api/studio/multipli"] = {
      modello: "dopo_movimento", voci: [voce("AAPL"), voce("MSFT")], scala: [0.02, 0.04],
      simboli_guardati: 2, tentativi: 2, giorni: 30,
    };
  };

  it("chiede la rotta del confronto, con la stessa domanda, e mostra una cella per simbolo", async () => {
    prepara();
    chieste.length = 0;
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&sedute=5&soglia=-7&orizzonte=10&altri=MSFT");
    expect(await screen.findByRole("region", { name: "MSFT" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "AAPL" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "AAPL · Dopo un movimento · con MSFT" })).toBeInTheDocument();
    expect(screen.getByText(/10 sedute dopo ogni giorno in cui ciascun simbolo si era mosso di −7%/)).toBeInTheDocument();
    const url = chieste.find((u) => u.startsWith("/api/studio/multipli"))!;
    const q = new URLSearchParams(url.split("?")[1]);
    expect(Object.fromEntries(q)).toEqual({ simbolo: "AAPL", altri: "MSFT", modello: "dopo_movimento",
      sedute: "5", soglia_pct: "-7", orizzonte: "10" });
    // Niente rotte del simbolo solo, che registrerebbero varianti in piu'.
    expect(chieste.filter((u) => /dopo_movimento\?|sensibilita|tentativi/.test(u))).toEqual([]);
  });

  it("col rapporto ogni cella e la frase parlano del rapporto", async () => {
    prepara();
    chieste.length = 0;
    monta("/studio?simbolo=AAPL&modello=dopo_movimento&sedute=5&soglia=-7&orizzonte=10&netto=TSM&su=rapporto&altri=MSFT");
    expect(await screen.findByRole("region", { name: "MSFT / TSM" })).toBeInTheDocument();
    expect(screen.getByText(/il rapporto fra ciascun simbolo e TSM si era mosso/)).toBeInTheDocument();
    const q = new URLSearchParams(chieste.find((u) => u.startsWith("/api/studio/multipli"))!.split("?")[1]);
    expect([q.get("netto"), q.get("su")]).toEqual(["TSM", "rapporto"]);
    expect(screen.queryByText(/in cui ciascun simbolo si era mosso/)).toBeNull();
    expect(screen.queryByText(/in eccesso su/)).toBeNull();
  });

  it("«dopo un livello» chiede la condizione, non soglia e sedute", async () => {
    prepara();
    chieste.length = 0;
    monta("/studio?simbolo=AAPL&modello=dopo_livello&condizione=sopra_ema200&orizzonte=10&altri=MSFT");
    expect(await screen.findByText(/ciascun simbolo è entrato sopra la media a 200 sedute/)).toBeInTheDocument();
    const q = new URLSearchParams(chieste.find((u) => u.startsWith("/api/studio/multipli"))!.split("?")[1]);
    expect(Object.fromEntries(q)).toEqual({ simbolo: "AAPL", altri: "MSFT", modello: "dopo_livello",
      condizione: "sopra_ema200", orizzonte: "10" });
  });
});

describe("StudioPage: legame col mercato (FA-215)", () => {
  const legame = {
    simbolo: "AAPL", contro: "^GSPC", finestra: 120, dal: "2020-01-02", al: "2026-12-18", sedute_comuni: 1700,
    oggi: { beta: 1.2, errore_standard: 0.1, correlazione: 0.7, rendimenti: 120, dal: "2026-06-01", al: "2026-12-18" },
    storia: [], finestre: { numero: 13, piu_basse: 5, p10: null, p50: null, p90: null },
    versi: { giu: { sedute: 800, beta: 1.3 }, su: { sedute: 899, beta: 1.1 } },
  };

  it("senza «Contro» chiede l'S&P 500 con la finestra dell'URL, e ha la sua frase delle varianti", async () => {
    risposte["/api/studio/legame"] = legame;
    risposte["/api/studio/tentativi"] = { simbolo: "AAPL", modello: "legame", giorni: 30, varianti: 3, probabilita_falso: 0.14 };
    chieste.length = 0;
    monta("/studio?simbolo=AAPL&modello=legame&finestra=120");
    expect(await screen.findByText(/combinazioni di riferimento e finestra su AAPL/)).toBeInTheDocument();
    expect(screen.queryByText(/0,95/)).toBeNull();
    expect(chieste).toContain("/api/studio/legame?simbolo=AAPL&contro=%5EGSPC&finestra=120");
    expect(screen.getByRole("heading", { name: "AAPL · Legame col mercato" })).toBeInTheDocument();
  });

  it("un 404 dice la ragione del server, senza il codice HTTP", async () => {
    risposte["/api/studio/legame"] = "mercato";
    monta("/studio?simbolo=XYZ&modello=legame");
    expect(await screen.findByText("^GSPC non e' un titolo del catalogo.")).toBeInTheDocument();
    expect(screen.queryByText(/HTTP 404/)).toBeNull();
  });

  it("il riferimento contro se stesso non parte, e lo dice", async () => {
    chieste.length = 0;
    monta("/studio?simbolo=%5EGSPC&modello=legame");
    expect(await screen.findByText(/contro se stesso non dice niente/)).toBeInTheDocument();
    expect(chieste.filter((u) => u.startsWith("/api/studio/legame"))).toEqual([]);
  });
});

describe("StudioPage: aprire «sulla storia» (FA-208)", () => {
  it("non cancella la domanda scritta e non ancora calcolata", async () => {
    risposte["/api/studio/dopo_segnale"] = {
      simbolo: "ENI.MI", detector: "trend_pullback", tono: "bull", settore: null, orizzonte_proprio: 63,
      dal: "2026-05-15", al: "2026-12-18", in_attesa: 0, ambiti: [{ ambito: "universo", celle: [] }], casi: [],
    };
    risposte["/api/studio/storia_segnali"] = { simbolo: "ENI.MI", stato: "in_preparazione", celle: [] };
    monta("/studio?simbolo=ENI.MI&modello=dopo_segnale&detector=trend_pullback&tono=bull");
    const apri = await screen.findByRole("button", { name: /Rileggi la storia lunga/ });
    const campo = screen.getByLabelText("Simbolo: un titolo o un mercato");
    fireEvent.change(campo, { target: { value: "MSFT" } });
    fireEvent.click(apri);
    expect(await screen.findByText(/servono alcuni minuti/)).toBeInTheDocument();
    expect(campo).toHaveValue("MSFT");
  });
});
