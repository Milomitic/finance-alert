import { describe, expect, it } from "vitest";

import { parametriDaUrl, posizioneSulleFasce, sogliaInFrase, urlDaParametri } from "./studio";

describe("posizioneSulleFasce (FA-192)", () => {
  const fasce = [{ da: -0.1, a: -0.05 }, { da: -0.05, a: 0 }, { da: 0, a: 0.05 }, { da: 0.05, a: 0.1 }];
  it("interpola dentro la fascia", () => {
    expect(posizioneSulleFasce(0, fasce)).toBe(0.5);
    expect(posizioneSulleFasce(-0.075, fasce)).toBeCloseTo(0.125);
    expect(posizioneSulleFasce(0.1, fasce)).toBe(1);
  });
  it("fuori dall'asse non si disegna", () => {
    expect(posizioneSulleFasce(0.2, fasce)).toBeNull();
    expect(posizioneSulleFasce(null, fasce)).toBeNull();
    expect(posizioneSulleFasce(0, [])).toBeNull();
  });
});

describe("la sorpresa dell'evento (FA-204)", () => {
  const giro = (q: string) => urlDaParametri(parametriDaUrl(new URLSearchParams(q))).get("sorpresa");
  it("ogni tipo di evento ha i suoi valori, e viaggiano nell'URL", () => {
    expect(giro("modello=evento&tipo=macro&serie=CPIAUCSL&sorpresa=sopra")).toBe("sopra");
    expect(giro("modello=evento&tipo=macro&serie=CPIAUCSL&sorpresa=sotto")).toBe("sotto");
    expect(giro("modello=evento&tipo=trimestrali&sorpresa=mancate")).toBe("mancate");
  });
  it("il valore dell'altro tipo non viaggia", () => {
    expect(giro("modello=evento&tipo=macro&serie=CPIAUCSL&sorpresa=battute")).toBeNull();
    expect(giro("modello=evento&tipo=trimestrali&sorpresa=sopra")).toBeNull();
  });
});

describe("sogliaInFrase (FA-192)", () => {
  it("usa il meno tipografico e la virgola", () => {
    expect(sogliaInFrase(-10)).toBe("−10%");
    expect(sogliaInFrase(7.5)).toBe("+7,5%");
  });
});

describe("domandePronte (FA-199)", () => {
  it("le domande con l'URL dello Studio, e l'evento giusto per titolo o mercato", async () => {
    const { domandePronte, parametriDaUrl } = await import("./studio");
    const t = domandePronte("AAPL", "titolo");
    expect(t).toHaveLength(4);
    expect(parametriDaUrl(new URLSearchParams(t[3].url.split("?")[1]))).toMatchObject({ simbolo: "AAPL", modello: "legame" });
    const p = parametriDaUrl(new URLSearchParams(t[0].url.split("?")[1]));
    expect(p).toMatchObject({ simbolo: "AAPL", modello: "dopo_movimento", soglia: -5, sedute: 5, orizzonte: 21 });
    expect(t[2].url).toContain("tipo=trimestrali");
    const m = domandePronte("^GSPC", "mercato");
    // L'S&P 500 e' il riferimento predefinito: contro se stesso non si chiede.
    expect(m).toHaveLength(3);
    // Un altro mercato la domanda sul legame ce l'ha.
    expect(domandePronte("^N225", "mercato")).toHaveLength(4);
    expect(parametriDaUrl(new URLSearchParams(m[2].url.split("?")[1]))).toMatchObject({ simbolo: "^GSPC", tipo: "macro", serie: "CPIAUCSL" });
  });
});

describe("urlDaParametri (FA-196/197/198)", () => {
  it("l'URL tiene solo cio' che la domanda usa, e torna uguale", async () => {
    const { parametriDaUrl, urlDaParametri } = await import("./studio");
    for (const q of [
      "simbolo=AAPL&modello=dopo_movimento&sedute=5&soglia=-10&orizzonte=21&netto=%5EGSPC",
      "simbolo=AAPL&modello=primo_passaggio&lato=short&target=8&stop=5&orizzonte=21",
      "simbolo=%5EGSPC&modello=cali&soglia_cali=15",
    ]) {
      const p = parametriDaUrl(new URLSearchParams(q));
      expect(urlDaParametri(p).toString()).toBe(new URLSearchParams(q).toString());
    }
  });

  it("il netto si scrive solo dove la domanda lo accetta", async () => {
    const { parametriDaUrl, urlDaParametri } = await import("./studio");
    const p = parametriDaUrl(new URLSearchParams("simbolo=AAPL&modello=cali&netto=%5EGSPC"));
    expect(urlDaParametri(p).has("netto")).toBe(false);
  });
});

describe("dopo un segnale (FA-202)", () => {
  it("l'URL va e torna, col detector e il verso", async () => {
    const { parametriDaUrl, urlDaParametri } = await import("./studio");
    for (const q of [
      "simbolo=ENI.MI&modello=dopo_segnale&detector=trend_pullback",
      "simbolo=ENI.MI&modello=dopo_segnale&detector=candle_reversal&tono=bear",
    ]) {
      const p = parametriDaUrl(new URLSearchParams(q));
      expect(p.modello).toBe("dopo_segnale");
      expect(urlDaParametri(p).toString()).toBe(new URLSearchParams(q).toString());
    }
  });

  it("un detector non piu' emesso arrivato dall'URL resta quello, non diventa un altro", async () => {
    const { parametriDaUrl, urlDaParametri } = await import("./studio");
    const p = parametriDaUrl(new URLSearchParams("simbolo=ENI.MI&modello=dopo_segnale&detector=adx_confirmation"));
    expect(p.detector).toBe("adx_confirmation");
    expect(urlDaParametri(p).get("detector")).toBe("adx_confirmation");
  });

  it("un detector o un verso sconosciuti non producono un 422", async () => {
    const { parametriDaUrl } = await import("./studio");
    const p = parametriDaUrl(new URLSearchParams("simbolo=ENI.MI&modello=dopo_segnale&detector=boh&tono=su"));
    expect(p.detector).toBe("trend_pullback");
    expect(p.tono).toBe("");
  });
});

describe("FA-203: la condizione sul rapporto nell'URL", () => {
  const base = "simbolo=AAPL&modello=dopo_movimento&sedute=5&soglia=-10&orizzonte=21&netto=TSM";

  it("va e torna", async () => {
    const { parametriDaUrl, urlDaParametri, usaRapporto } = await import("@/lib/studio");
    const p = parametriDaUrl(new URLSearchParams(`${base}&su=rapporto`));
    expect(p.su).toBe("rapporto");
    expect(usaRapporto(p)).toBe(true);
    const n = urlDaParametri(p);
    expect(n.get("su")).toBe("rapporto");
    expect(parametriDaUrl(n)).toEqual(p);
  });

  it("col prezzo, o dove il rapporto non esiste, `su` non si scrive", async () => {
    const { parametriDaUrl, urlDaParametri } = await import("@/lib/studio");
    for (const q of [
      base,
      "simbolo=AAPL&modello=dopo_movimento&su=rapporto",               // senza «Contro»
      "simbolo=AAPL&modello=dopo_movimento&netto=AAPL&su=rapporto",    // A = B
      "simbolo=AAPL&modello=stagionalita&netto=TSM&su=rapporto",       // modello escluso
    ]) {
      expect(urlDaParametri(parametriDaUrl(new URLSearchParams(q))).has("su"), q).toBe(false);
    }
  });
});

describe("FA-203: i simboli messi a confronto nell'URL", () => {
  const base = "simbolo=AAPL&modello=dopo_movimento&sedute=5&soglia=-10&orizzonte=21";

  it("va e torna, col simbolo principale sempre pieno", async () => {
    const { parametriDaUrl, urlDaParametri, usaMultipli } = await import("@/lib/studio");
    const p = parametriDaUrl(new URLSearchParams(`${base}&altri=tsm,%20msft`));
    expect(p.altri).toEqual(["TSM", "MSFT"]);
    expect(usaMultipli(p)).toBe(true);
    const n = urlDaParametri(p);
    expect(n.get("simbolo")).toBe("AAPL");
    expect(n.get("altri")).toBe("TSM,MSFT");
    expect(parametriDaUrl(n)).toEqual(p);
  });

  it("toglie vuoti, doppioni e il simbolo principale, e si ferma a tre", async () => {
    const { parametriDaUrl, simboliAltri } = await import("@/lib/studio");
    const p = parametriDaUrl(new URLSearchParams(`${base}&altri=,aapl,TSM,tsm,MSFT,NVDA,AMD`));
    expect(p.altri).toEqual(["TSM", "MSFT", "NVDA"]);
    // La bozza del modulo ha campi vuoti mentre si scrive: non viaggiano.
    expect(simboliAltri({ ...p, altri: ["", " tsm ", "AAPL"] })).toEqual(["TSM"]);
  });

  it("si scrive solo nei due modelli che confrontano, e solo se c'e' qualcuno", async () => {
    const { parametriDaUrl, urlDaParametri } = await import("@/lib/studio");
    for (const q of [base, `${base}&altri=AAPL`, "simbolo=AAPL&modello=stagionalita&altri=TSM",
      "simbolo=AAPL&modello=cono&altri=TSM"]) {
      expect(urlDaParametri(parametriDaUrl(new URLSearchParams(q))).has("altri"), q).toBe(false);
    }
    const livello = parametriDaUrl(new URLSearchParams("simbolo=AAPL&modello=dopo_livello&altri=TSM"));
    expect(urlDaParametri(livello).get("altri")).toBe("TSM");
  });
});

describe("legame col mercato (FA-215)", () => {
  it("l'URL porta finestra e riferimento, e una finestra ignota torna a 60", () => {
    const p = parametriDaUrl(new URLSearchParams("simbolo=aapl&modello=legame&netto=tsm&finestra=252"));
    expect([p.modello, p.netto, p.finestra]).toEqual(["legame", "TSM", 252]);
    expect(urlDaParametri(p).toString()).toBe("simbolo=AAPL&modello=legame&finestra=252&netto=TSM");
    expect(parametriDaUrl(new URLSearchParams("simbolo=AAPL&modello=legame&finestra=90")).finestra).toBe(60);
  });
});
