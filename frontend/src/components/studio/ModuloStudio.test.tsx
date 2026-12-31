import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { MODELLI, type ParametriStudio, parametriDaUrl, urlDaParametri } from "@/lib/studio";

/* FA-199: il modulo dello Studio scritto come la domanda. */

vi.mock("@/api/client", async () => {
  const vero = await vi.importActual<typeof import("@/api/client")>("@/api/client");
  return {
    ...vero,
    api: async (url: string) => {
      if (url.startsWith("/api/studio/serie_macro")) return [{ id: "CPIAUCSL", nome: "US CPI release", rilasci: 19 }];
      if (url.startsWith("/api/stocks/search")) return { items: [{ stock: { ticker: "AAPL", name: "Apple" } }], total: 1, has_more: false };
      if (url.startsWith("/api/dashboard/live-assets")) return { assets: [{ symbol: "^GSPC", name: "S&P 500" }] };
      return null;
    },
  };
});

const { ModuloStudio } = await import("./ModuloStudio");

let ultima: ParametriStudio | null = null;

function Banco({ iniziale }: { iniziale: string }) {
  const [b, setB] = useState(parametriDaUrl(new URLSearchParams(iniziale)));
  const cambia = (p: ParametriStudio) => {
    ultima = p;
    setB(p);
  };
  return <ModuloStudio bozza={b} onBozza={cambia} onCalcola={() => {}} />;
}

function monta(iniziale: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><Banco iniziale={iniziale} /></QueryClientProvider>);
}

describe("ModuloStudio", () => {
  it("la domanda si legge come una frase, e il verso cambia il segno della soglia", () => {
    monta("simbolo=AAPL&modello=dopo_movimento&soglia=-10&sedute=5&orizzonte=21");
    expect(screen.getByText("% o più in")).toBeInTheDocument();
    expect(screen.getByLabelText(/Entità del movimento/)).toHaveValue(10);
    fireEvent.change(screen.getByLabelText("Verso del movimento"), { target: { value: "su" } });
    expect(ultima?.soglia).toBe(10);
    fireEvent.change(screen.getByLabelText(/Entità del movimento/), { target: { value: "7" } });
    expect(ultima?.soglia).toBe(7);
  });

  it("la serie macro si sceglie per nome, con quanti rilasci ha", async () => {
    monta("simbolo=^GSPC&modello=evento&tipo=macro");
    const opzione = await screen.findByRole("option", { name: "US CPI release (19 rilasci)" });
    expect(opzione).toHaveValue("CPIAUCSL");
    expect(screen.getByRole("button", { name: "Calcola" })).toBeDisabled();   // serie non ancora scelta
    fireEvent.change(screen.getByLabelText("Serie macro"), { target: { value: "CPIAUCSL" } });
    expect(screen.getByRole("button", { name: "Calcola" })).toBeEnabled();
  });

  it("per le macro la sorpresa e' contro il consenso (FA-204)", () => {
    monta("simbolo=^GSPC&modello=evento&tipo=macro&serie=CPIAUCSL");
    expect(screen.queryByLabelText("Esito delle trimestrali")).toBeNull();
    const scelta = screen.getByLabelText("Esito contro il consenso");
    expect(within(scelta).getAllByRole("option").map((o) => o.textContent))
      .toEqual(["tutti", "sopra il consenso", "sotto il consenso"]);
    fireEvent.change(scelta, { target: { value: "sopra" } });
    expect(ultima?.sorpresa).toBe("sopra");
    // Passando alle trimestrali il valore delle macro non viaggia piu'. Il
    // menu non basta a dirlo: con un valore sconosciuto mostra la prima voce.
    fireEvent.change(screen.getByLabelText("Evento"), { target: { value: "trimestrali" } });
    expect(urlDaParametri(ultima!).get("sorpresa")).toBeNull();
  });

  it("senza simbolo non si calcola; il simbolo suggerisce titoli e mercati", async () => {
    monta("modello=stagionalita");
    expect(screen.getByRole("button", { name: "Calcola" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Simbolo/), { target: { value: "s" } });   // «S&P 500»; Apple viene dalla ricerca finta
    // G5: un combobox vero, con il nome e il tipo di ogni suggerimento.
    const apple = await screen.findByRole("option", { name: /AAPL\s*Apple\s*Titolo/ });
    expect(screen.getByRole("option", { name: /\^GSPC\s*S&P 500\s*Mercato/ })).toBeInTheDocument();
    // Le frecce e Invio scelgono senza inviare il modulo.
    const campo = screen.getByRole("combobox", { name: /Simbolo/ });
    fireEvent.keyDown(campo, { key: "ArrowDown" });
    expect(campo).toHaveAttribute("aria-activedescendant");
    fireEvent.mouseDown(apple);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("toccare prima, cali e recuperi, e al netto di (FA-196/197/198)", () => {
    monta("simbolo=AAPL&modello=primo_passaggio");
    expect(screen.getByLabelText("Verso dell'operazione")).toHaveValue("long");
    expect(screen.getByLabelText(/Obiettivo in percentuale/)).toHaveValue(8);
    expect(screen.queryByRole("combobox", { name: /Contro/ })).toBeNull();     // non vale qui
    fireEvent.click(screen.getByRole("button", { name: "Dopo un movimento" }));
    fireEvent.change(screen.getByRole("combobox", { name: /Contro/ }), { target: { value: "^GSPC" } });
    expect(ultima?.netto).toBe("^GSPC");
    fireEvent.click(screen.getByRole("button", { name: "Cali e recuperi" }));
    expect(screen.getByLabelText(/Soglia del calo/)).toHaveValue(10);
  });
});

describe("ModuloStudio, dopo un segnale (FA-202)", () => {
  const opzioni = () => [...screen.getByLabelText("Segnale del motore").querySelectorAll("option")].map((o) => o.value);

  it("propone i detector emessi, senza orizzonte da scegliere", () => {
    monta("simbolo=AAPL&modello=dopo_segnale");
    expect(opzioni().length).toBeGreaterThanOrEqual(16);
    expect(opzioni()).not.toContain("adx_confirmation");
    expect(screen.queryByLabelText(/Sedute/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Verso del segnale"), { target: { value: "bear" } });
    expect(ultima?.tono).toBe("bear");
  });

  it("un detector ritirato arrivato da un link resta selezionato", () => {
    monta("simbolo=AAPL&modello=dopo_segnale&detector=adx_confirmation");
    expect(screen.getByLabelText("Segnale del motore")).toHaveValue("adx_confirmation");
  });
});

describe("ModuloStudio: «Contro» e la condizione sul rapporto (FA-203)", () => {
  const nomeGruppo = "Condizione su";

  it("l'interruttore compare solo con «Contro» pieno e nei due modelli", () => {
    monta("simbolo=AAPL&modello=dopo_movimento");
    expect(screen.queryByRole("group", { name: nomeGruppo })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: /Contro/ }), { target: { value: "tsm" } });
    expect(ultima?.netto).toBe("TSM");
    expect(screen.getByRole("group", { name: nomeGruppo })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "il rapporto AAPL/TSM" }));
    expect(ultima?.su).toBe("rapporto");
    // La frase della domanda non parla più del prezzo di AAPL da solo.
    expect(screen.getByText("Se il rapporto fra")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stagionalità" }));
    expect(screen.queryByRole("group", { name: nomeGruppo })).toBeNull();
  });

  it("«Contro» uguale al simbolo blocca il calcolo e lo dice", () => {
    monta("simbolo=AAPL&modello=dopo_livello");
    fireEvent.change(screen.getByRole("combobox", { name: /Contro/ }), { target: { value: "aapl" } });
    expect(screen.getByRole("button", { name: "Calcola" })).toBeDisabled();
    expect(screen.getByText(/scegli un simbolo diverso/i)).toBeInTheDocument();
  });

  it("senza testo «Contro» suggerisce i cinque riferimenti", () => {
    monta("simbolo=AAPL&modello=dopo_movimento");
    fireEvent.focus(screen.getByRole("combobox", { name: /Contro/ }));
    const lista = within(screen.getByRole("listbox", { name: "Suggerimenti" }));
    expect(lista.getAllByRole("option")).toHaveLength(5);
    expect(lista.getByRole("option", { name: /S&P 500/ })).toBeInTheDocument();
  });
});

describe("ModuloStudio: rifiniture di «Contro» (FA-203)", () => {
  it("in «Contro» si può scrivere uno spazio, e il nome si cerca", () => {
    monta("simbolo=AAPL&modello=dopo_movimento");
    const campo = screen.getByRole("combobox", { name: /Contro/ });
    fireEvent.change(campo, { target: { value: "euro " } });
    expect(campo).toHaveValue("EURO ");
  });

  it("col rapporto, lo stato non è più «del prezzo»", () => {
    monta("simbolo=AAPL&modello=dopo_livello&netto=TSM&su=rapporto");
    expect(screen.getByRole("combobox", { name: "Stato in cui entra il rapporto" })).toBeInTheDocument();
  });

  it("la lista dei suggerimenti non esce dal lato destro dello schermo", () => {
    monta("simbolo=AAPL&modello=dopo_movimento");
    const campo = screen.getByRole("combobox", { name: /Contro/ });
    const larghezza = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    campo.getBoundingClientRect = () => ({ left: 147 }) as DOMRect;
    try {
      fireEvent.focus(campo);
      // 375 - 16 di margine - (147 + 288 di lista) = -76
      expect(screen.getByRole("listbox", { name: "Suggerimenti" }).style.left).toBe("-76px");
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: larghezza });
    }
  });
});

describe("ModuloStudio: «Confronta con…» (FA-203)", () => {
  const aggiungi = () => screen.queryByRole("button", { name: "Confronta con…" });
  const campi = () => screen.queryAllByRole("combobox", { name: /^Confronta con: simbolo/ });

  it("aggiunge fino a tre simboli, e li toglie", () => {
    monta("simbolo=AAPL&modello=dopo_movimento");
    expect(campi()).toHaveLength(0);
    fireEvent.click(aggiungi()!);
    fireEvent.change(campi()[0], { target: { value: "tsm" } });
    expect(ultima?.altri).toEqual(["TSM"]);
    fireEvent.click(aggiungi()!);
    fireEvent.click(aggiungi()!);
    expect(campi()).toHaveLength(3);
    expect(aggiungi()).toBeNull();
    fireEvent.change(campi()[2], { target: { value: "msft" } });
    fireEvent.click(screen.getByRole("button", { name: "Togli il simbolo 2" }));
    expect(ultima?.altri).toEqual(["TSM", "MSFT"]);
    expect(campi()).toHaveLength(2);
    expect(aggiungi()).not.toBeNull();
  });

  it("c'e' solo nei due modelli che confrontano", () => {
    monta("simbolo=AAPL&modello=dopo_livello");
    expect(aggiungi()).not.toBeNull();
    for (const nome of ["Stagionalità", "Cono dei movimenti", "Toccare prima"]) {
      fireEvent.click(screen.getByRole("button", { name: nome }));
      expect(aggiungi(), nome).toBeNull();
    }
  });
});

describe("ModuloStudio: rifiniture di «Confronta con…» (FA-203)", () => {
  it("il suggerimento evidenziato non sopravvive all'uscita dal campo", async () => {
    monta("simbolo=MSFT&modello=dopo_movimento");
    fireEvent.click(screen.getByRole("button", { name: "Confronta con…" }));
    const campo = screen.getByRole("combobox", { name: "Confronta con: simbolo 1" });
    fireEvent.focus(campo);
    fireEvent.change(campo, { target: { value: "s" } });
    await screen.findByRole("option", { name: /AAPL/ });
    fireEvent.keyDown(campo, { key: "ArrowDown" });
    expect(campo).toHaveAttribute("aria-activedescendant");
    fireEvent.blur(campo);
    fireEvent.focus(campo);
    // La lista si riapre, ma senza niente di scelto: Invio non sostituisce.
    expect(screen.getByRole("listbox", { name: "Suggerimenti" })).toBeInTheDocument();
    expect(campo).not.toHaveAttribute("aria-activedescendant");
  });

  it("dice quando un simbolo non entra nel confronto", () => {
    monta("simbolo=AAPL&modello=dopo_movimento&altri=TSM");
    const avviso = () => screen.queryByText(/contano una volta sola/);
    expect(avviso()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confronta con…" }));
    expect(avviso()).toBeNull();           // un campo ancora vuoto non e' un errore
    fireEvent.change(screen.getByRole("combobox", { name: "Confronta con: simbolo 2" }), { target: { value: "tsm" } });
    expect(avviso()).not.toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Confronta con: simbolo 2" }), { target: { value: "aapl" } });
    expect(avviso()).not.toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Confronta con: simbolo 2" }), { target: { value: "msft" } });
    expect(avviso()).toBeNull();
  });
});

/* FA-222: col passo implicito 1 e un minimo di 0,5 erano validi solo 0,5, 1,5,
 * 2,5…: «Toccare prima» coi valori proposti non partiva. */
describe("ModuloStudio — il modulo proposto si puo' inviare", () => {
  const valido = () => document.querySelector("form")!.checkValidity();

  it.each(MODELLI.map((m) => m.id))("%s parte coi valori di partenza", (modello) => {
    monta(`simbolo=AAPL&modello=${modello}&serie=CPIAUCSL`);
    expect(document.querySelector("form")).not.toBeNull();
    expect(valido()).toBe(true);
  });

  it("anche con una soglia decimale arrivata da un collegamento", () => {
    monta("simbolo=AAPL&modello=dopo_movimento&soglia=-9.5&sedute=5&orizzonte=21");
    expect(valido()).toBe(true);
  });
});
