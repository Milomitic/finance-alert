import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PlanOutcomeList } from "@/api/planOutcomes";

import { OutcomesView } from "./OutcomesView";

/* I controlli della scheda Esiti.
 *
 * ⚠️ Il perimetro vive nell'URL e il filtro si applica sul SERVER, quindi le
 * asserzioni guardano due cose: che cosa e' stato chiesto e che cosa e'
 * rimasto nell'indirizzo. Contare le righe rese misurerebbe il finto. */

const mockGet = vi.fn();
vi.mock("@/api/client", () => ({ api: (...args: unknown[]) => mockGet(...args) }));

/* La sottovista «Setup» monta la lista dei setup, che ha i suoi test e le sue
   chiamate: qui e' finta, cosi' una sua richiesta non si confonde con quelle
   di questa vista quando si legge l'ultima URL interrogata. */
vi.mock("@/components/setups/SetupsView", () => ({
  SetupsView: ({ vista }: { vista: string }) => <div>finta setups: {vista}</div>,
}));

const RISPOSTA: PlanOutcomeList = {
  items: [
    {
      alert_id: 1, ticker: "AAA", name: "AAA Inc.", detector: "sr_flip", tone: "bull",
      signal_date: "2026-03-01", entry_date: "2026-03-02", entry: 100, stop: 96,
      tp1: 108, tp2: null, r: 4, horizon_days: 21, esito: "tp1",
      resolved_date: "2026-03-10", bars_to_outcome: 6, r_multiple: 2.4, mae_r: 0.3,
      mfe_r: 2.1, tp2_reached: false, stop_hit_date: null, tp1_hit_date: "2026-03-10",
      tp2_hit_date: null,
    },
  ],
  total: 1,
  has_more: false,
  counts_by_detector: { sr_flip: 1, gap_and_go: 4 },
  summary: {
    n: 1, effective_n: 1, horizon_days: 21, expectancy_r: 2.4, expectancy_ci: null,
    verdict: "inconclusive", win_rate: 100, esiti: { tp1: 1, stop: 0, ambigua: 0, scaduto: 0 },
    stop_too_tight: 0, mae_r_on_wins: 0.3, mfe_r_on_losses: null, median_bars: 6,
    low_confidence: true, open_excluded: 0,
  },
  open_excluded: 0,
};

function Posizione() {
  return <output data-testid="url">{useLocation().search}</output>;
}

function monta(url = "/alerts?vista=esiti", finto?: (u: string) => unknown) {
  if (finto) mockGet.mockImplementation(async (u: unknown) => finto(String(u ?? "")));
  else mockGet.mockResolvedValue(RISPOSTA);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <OutcomesView />
        <Posizione />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** L'ultima URL chiesta al server. */
function ultimaUrl(): string {
  return String(mockGet.mock.calls.at(-1)?.[0] ?? "");
}

beforeEach(() => mockGet.mockReset());

describe("OutcomesView — i controlli", () => {
  it("i filtri sono gruppi con un'etichetta, non una fila di pastiglie uguali", async () => {
    // ⚠️ «Target» accanto a «Divergenza RSI» senza etichette sembra lo stesso
    // tipo di scelta. Tre dimensioni, tre gruppi nominati.
    monta();
    await screen.findByText("AAA");
    expect(screen.getByRole("group", { name: "Esito" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Verso" })).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });

  it("il verso va al SERVER e resta nell'indirizzo", async () => {
    monta();
    await screen.findByText("AAA");

    await userEvent.click(screen.getByRole("button", { name: "Ribassisti" }));

    await waitFor(() => expect(ultimaUrl()).toContain("tone=bear"));
    expect(screen.getByTestId("url")).toHaveTextContent("tono=ribassisti");
  });

  it("l'esito va al server col nome che il backend conosce", async () => {
    monta();
    await screen.findByText("AAA");

    await userEvent.click(screen.getByRole("button", { name: "Stessa barra" }));

    await waitFor(() => expect(ultimaUrl()).toContain("esito=ambigua"));
  });

  it("⚠️ il menu delle condizioni non si svuota scegliendone una", async () => {
    // I conteggi arrivano dal server misurati PRIMA del filtro per
    // condizione. Misurati dopo, il controllo si disabiliterebbe da solo al
    // primo uso: resterebbe la sola condizione scelta, e per tornare indietro
    // bisognerebbe sapere che esiste un «Tutte».
    monta("/alerts?vista=esiti&condizione=sr_flip");
    await screen.findByText("AAA");

    const opzioni = screen.getAllByRole("option").map((o) => o.textContent);
    expect(opzioni).toHaveLength(3);                       // Tutte + due condizioni
    expect(opzioni.join(" ")).toMatch(/Tutte \(5\)/);      // 1 + 4, non il totale filtrato
  });

  it("un perimetro nuovo riporta alla prima pagina", async () => {
    // Restare alla pagina 4 dopo aver cambiato filtro mostrerebbe una fetta di
    // mezzo di una popolazione diversa, senza che niente lo dica.
    monta("/alerts?vista=esiti&pagina=4");
    await screen.findByText("AAA");

    await userEvent.click(screen.getByRole("button", { name: "Rialzisti" }));

    expect(screen.getByTestId("url")).not.toHaveTextContent("pagina");
  });

  it("«Azzera i filtri» compare solo quando ce n'e' uno, e li toglie tutti", async () => {
    monta("/alerts?vista=esiti&gara=stop&tono=ribassisti&condizione=sr_flip&ticker=AAPL");
    await screen.findByText("AAA");

    await userEvent.click(screen.getByRole("button", { name: /azzera i filtri/i }));

    const url = screen.getByTestId("url");
    for (const chiave of ["gara", "tono", "condizione", "ticker"]) {
      expect(url).not.toHaveTextContent(chiave);
    }
    // La scheda resta quella: azzerare i filtri non e' uscire dalla vista.
    expect(url).toHaveTextContent("vista=esiti");
    // Controllo negativo: senza filtri il comando non ha niente da fare e non
    // deve occupare spazio.
    expect(screen.queryByRole("button", { name: /azzera i filtri/i })).not.toBeInTheDocument();
  });

  it("?ticker= si vede e si toglie", async () => {
    monta("/alerts?vista=esiti&ticker=aapl");
    await waitFor(() => expect(ultimaUrl()).toContain("ticker=AAPL"));

    await userEvent.click(await screen.findByRole("button", { name: /solo AAPL/i }));

    expect(screen.getByTestId("url")).not.toHaveTextContent("ticker");
  });

  it("la sottovista Setup non interroga i piani", async () => {
    // Una vista alla volta: `enabled` spento evita una richiesta per dati che
    // nessuno sta guardando.
    monta("/alerts?vista=esiti&esiti=setup");
    expect(await screen.findByText("finta setups: esiti")).toBeInTheDocument();
    expect(mockGet).not.toHaveBeenCalled();
  });
});

/* L'ordinamento (2026-09-22): come nella tabella Segnali, ma ⚠️ lo fa il
 * SERVER sull'intera popolazione filtrata — la lista e' paginata, e ordinare la
 * pagina ricevuta metterebbe in cima il migliore di cinquanta righe. */
describe("OutcomesView — le finestre ancora aperte", () => {
  /* ⚠️ L'elenco le mostra e le misure no (2026-09-23): fra i segnali recenti
     ci sono solo le uscite veloci, cioè soprattutto gli stop. Una media che
     esclude righe visibili senza dirlo sembra sbagliata a chi le conta. */
  it("dice quante righe dell'elenco restano fuori dalle misure, e perché", async () => {
    mockGet.mockResolvedValue({
      ...RISPOSTA,
      open_excluded: 3,
      summary: { ...RISPOSTA.summary!, open_excluded: 3 },
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/alerts?vista=esiti"]}>
          <OutcomesView />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const nota = await screen.findByText(/Altri 3 piani sono ancora/);
    expect(nota.textContent).toMatch(/soprattutto gli stop/);
    expect(nota.textContent).toMatch(/piani a finestra chiusa/);
  });

  it("senza finestre chiuse non inventa un'attesa ma dice «in corso»", async () => {
    mockGet.mockResolvedValue({ ...RISPOSTA, summary: null, open_excluded: 1 });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/alerts?vista=esiti"]}>
          <OutcomesView />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Nessun piano a finestra chiusa/)).toBeInTheDocument();
    expect(screen.getByText(/Un altro piano è ancora/)).toBeInTheDocument();
    // Controllo negativo: nessuna tessera d'attesa, che sarebbe una media di
    // zero righe.
    expect(screen.queryByText("Attesa per segnale")).not.toBeInTheDocument();
  });

  it("con zero finestre aperte la nota non compare", async () => {
    // Senza questo, la nota potrebbe comparire sempre e non direbbe niente.
    monta();
    await screen.findByText("AAA");
    expect(screen.queryByText(/ancora in corso/)).not.toBeInTheDocument();
  });
});

describe("OutcomesView — l'ordinamento", () => {
  it("un clic sull'intestazione chiede l'ordine al server; un secondo lo inverte", async () => {
    monta();
    await screen.findByText("AAA");

    await userEvent.click(screen.getByRole("button", { name: "R" }));
    await waitFor(() => expect(ultimaUrl()).toContain("sort_by=r_multiple"));
    expect(ultimaUrl()).toContain("sort_dir=desc");
    expect(screen.getByTestId("url")).toHaveTextContent("ordina=r_multiple");

    await userEvent.click(screen.getByRole("button", { name: "R" }));
    await waitFor(() => expect(ultimaUrl()).toContain("sort_dir=asc"));
  });

  it("una colonna di parole parte dall'A", async () => {
    monta();
    await screen.findByText("AAA");
    await userEvent.click(screen.getByRole("button", { name: "Titolo" }));
    await waitFor(() => expect(ultimaUrl()).toContain("sort_by=ticker"));
    expect(ultimaUrl()).toContain("sort_dir=asc");
  });

  it("cambiare ordine torna alla prima pagina", async () => {
    monta("/alerts?vista=esiti&pagina=3");
    await screen.findByText("AAA");
    await userEvent.click(screen.getByRole("button", { name: "P/L" }));
    expect(screen.getByTestId("url")).not.toHaveTextContent("pagina");
  });

  it("senza un ordine scelto la richiesta non ne porta uno", async () => {
    // Controllo negativo: l'ordine predefinito resta quello del server.
    monta();
    await screen.findByText("AAA");
    expect(ultimaUrl()).not.toContain("sort_by");
  });

  it("un ordinamento sconosciuto nell'URL non arriva al server", async () => {
    monta("/alerts?vista=esiti&ordina=forza");
    await screen.findByText("AAA");
    expect(ultimaUrl()).not.toContain("sort_by");
  });

  it("il bottone «Colonne» c'e', come nel resto dell'app", async () => {
    monta();
    await screen.findByText("AAA");
    expect(screen.getByRole("button", { name: /colonne/i })).toBeInTheDocument();
  });
});


describe("OutcomesView — la scala storica della condizione (FA-206)", () => {
  const scala = (tone: string) => ({
    detector: "sr_flip", tone, piani: tone === "bull" ? 40 : 3, sufficiente: tone === "bull",
    orizzonte: 21, finestre: 5, dal: "2026-05-22", al: "2026-10-29", giorni_al_picco: 6,
    gradini: [{ soglia: 50, toccati: 16, quota: 40, intervallo: [12, 75], esiti: { tp1: 8, stop: 5, scaduto: 3 } }],
    stop: { numero: 20, passati_da_meta: 5, passati_da_un_quarto: 9, picco_mediano: 0.2 },
    scaduti: { numero: 10, picco_mediano: 0.4, chiusura_mediana: 0.1 },
  });

  const rispondi = (url: string) => (url.startsWith("/api/alerts/plan-outcomes/scala")
    ? scala(new URL(url, "http://x").searchParams.get("tone") ?? "")
    : RISPOSTA);

  it("senza condizione non c'è", async () => {
    monta();
    await screen.findByText("AAA");
    expect(screen.queryByLabelText("Scala storica della condizione")).toBeNull();
  });

  it("con una condizione mostra i due versi; col verso scelto solo quello", async () => {
    monta("/alerts?vista=esiti&condizione=sr_flip", rispondi);
    expect(await screen.findByText("poi stop 5 su 16")).toBeInTheDocument();
    expect(screen.getByText(/Solo 3 piani chiusi/)).toBeInTheDocument();      // ribassisti
    expect(mockGet.mock.calls.some(([u]) => String(u).includes("scala?detector=sr_flip&tone=bear"))).toBe(true);
  });

  it("col verso nel filtro chiede solo quello", async () => {
    monta("/alerts?vista=esiti&condizione=sr_flip&tono=ribassisti", rispondi);
    expect(await screen.findByText(/Solo 3 piani chiusi/)).toBeInTheDocument();
    expect(mockGet.mock.calls.some(([u]) => String(u).includes("tone=bull"))).toBe(false);
  });
});

describe("OutcomesView — l'escursione contraria (FA-228)", () => {
  it("la tessera sui vinti la scrive col segno meno", async () => {
    monta();
    await screen.findByText("AAA");
    expect(screen.getByText("−0.3R")).toBeInTheDocument();
  });
});
