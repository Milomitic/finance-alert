import type { Misura } from "@/api/studio";
import { SIGNAL_NAMES } from "@/lib/alertMeta";

/* Formati e lettura dei parametri della pagina Studio (FA-157). */

export type Modello = "dopo_movimento" | "dopo_livello" | "stagionalita" | "evento" | "primo_passaggio" | "cali" | "cono" | "dopo_segnale" | "legame";

export const MODELLI: { id: Modello; label: string }[] = [
  { id: "dopo_movimento", label: "Dopo un movimento" },
  { id: "dopo_livello", label: "Dopo un livello" },
  { id: "stagionalita", label: "Stagionalità" },
  { id: "evento", label: "Attorno a un evento" },
  { id: "primo_passaggio", label: "Toccare prima" },
  { id: "cali", label: "Cali e recuperi" },
  { id: "cono", label: "Cono dei movimenti" },
  { id: "dopo_segnale", label: "Dopo un segnale" },
  { id: "legame", label: "Legame col mercato" },
];

/** FA-197: i riferimenti per «al netto di». */
export const RIFERIMENTI: { id: string; label: string }[] = [
  { id: "^GSPC", label: "S&P 500" },
  { id: "^IXIC", label: "Nasdaq" },
  { id: "^STOXX50E", label: "Euro Stoxx 50" },
  { id: "FTSEMIB.MI", label: "FTSE MIB" },
  { id: "^N225", label: "Nikkei 225" },
];

/** Il nome a schermo di un riferimento, o il suo simbolo. */
export function nomeRiferimento(s: string): string {
  return RIFERIMENTI.find((r) => r.id === s)?.label ?? s;
}

/** FA-215: le finestre di «legame col mercato», e il riferimento se non se ne
 *  sceglie uno (il campo e' `netto`, lo stesso di «al netto di»). */
export const FINESTRE_LEGAME = [60, 120, 252] as const;
export const RIFERIMENTO_LEGAME = "^GSPC";
export function riferimentoLegame(p: Pick<ParametriStudio, "netto">): string {
  return p.netto.trim().toUpperCase() || RIFERIMENTO_LEGAME;
}

/** Le domande che accettano «al netto di». */
export const CON_NETTO: readonly Modello[] = ["dopo_movimento", "dopo_livello", "stagionalita", "evento"];

export type ParametriStudio = {
  simbolo: string;
  modello: Modello;
  sedute: number;
  soglia: number;
  orizzonte: number;
  tipo: "trimestrali" | "macro";
  serie: string;
  /** FA-196 */
  lato: "long" | "short";
  target: number;
  stop: number;
  /** FA-197: il simbolo di riferimento, "" = nessuno. */
  netto: string;
  /** FA-203: su che cosa sta la condizione, il prezzo di A o il rapporto A/B. */
  su: "prezzo" | "rapporto";
  /** FA-203: i simboli messi a confronto col principale. */
  altri: string[];
  /** FA-198 */
  sogliaCali: number;
  /** F3 (2026-12-03): battute o mancate per le trimestrali; FA-204: sopra o
   *  sotto il consenso per le macro. Si legge con `sorpresaPer`. */
  sorpresa: "tutte" | "battute" | "mancate" | "sopra" | "sotto";
  /** F4 (2026-12-03) */
  condizione: Condizione;
  /** F5: "" = nessun filtro. */
  contesto: ContestoMacro | "";
  /** FA-202: il detector del motore e il verso ("" = i due insieme). */
  detector: string;
  tono: "" | "bull" | "bear";
  /** FA-215: le sedute della finestra del beta. */
  finestra: (typeof FINESTRE_LEGAME)[number];
};

/** FA-202: i detector che il motore non emette piu' (`registry.NON_EMESSI`).
 *  Il modulo non li propone; un link vecchio li apre ancora, perche' la loro
 *  storia e' nel magazzino. Un test del backend confronta i due elenchi. */
export const DETECTOR_NON_EMESSI: readonly string[] = ["adx_confirmation"];

/** F4: gli stati in cui il prezzo puo' ENTRARE (il caso e' il primo giorno). */
export const CONDIZIONI = [
  { id: "rsi_sotto_30", label: "sotto 30 di RSI" },
  { id: "rsi_sopra_70", label: "sopra 70 di RSI" },
  { id: "sotto_ema200", label: "sotto la media a 200 sedute" },
  { id: "sopra_ema200", label: "sopra la media a 200 sedute" },
  { id: "massimo_52s", label: "su un nuovo massimo a 52 settimane" },
  { id: "minimo_52s", label: "su un nuovo minimo a 52 settimane" },
] as const;
export type Condizione = (typeof CONDIZIONI)[number]["id"];

/** F5: il contesto macro letto il giorno prima di ogni caso. */
export const CONTESTI = [
  { id: "vix_alto", label: "VIX alto (terzo superiore della sua storia fino ad allora)" },
  { id: "vix_basso", label: "VIX basso (terzo inferiore della sua storia fino ad allora)" },
  { id: "curva_invertita", label: "curva dei tassi invertita (10 anni sotto i 2)" },
  { id: "curva_positiva", label: "curva dei tassi positiva" },
] as const;
export type ContestoMacro = (typeof CONTESTI)[number]["id"];

/** Le domande che accettano il filtro di contesto. */
export const CON_CONTESTO: readonly Modello[] = ["dopo_movimento", "dopo_livello"];

/** FA-203: le domande in cui la condizione puo' stare sul rapporto A/B. */
export const CON_RAPPORTO: readonly Modello[] = ["dopo_movimento", "dopo_livello"];

/** FA-203: le domande che si possono mettere a confronto su piu' simboli. */
export const CON_MULTIPLI: readonly Modello[] = ["dopo_movimento", "dopo_livello"];
/** Oltre al simbolo principale: in tutto sono al massimo quattro. */
export const ALTRI_MAX = 3;

/** I simboli in piu', puliti: maiuscoli, senza vuoti, doppioni ne' il simbolo
 *  principale. La bozza del modulo tiene i campi vuoti mentre si scrive. */
export function simboliAltri(p: Pick<ParametriStudio, "simbolo" | "altri">): string[] {
  const principale = p.simbolo.trim().toUpperCase();
  const puliti = p.altri.map((s) => s.trim().toUpperCase()).filter((s) => s !== "" && s !== principale);
  return [...new Set(puliti)].slice(0, ALTRI_MAX);
}

/** La domanda e' un confronto fra simboli. */
export function usaMultipli(p: ParametriStudio): boolean {
  return CON_MULTIPLI.includes(p.modello) && simboliAltri(p).length > 0;
}

/** «Contro» uguale al simbolo: il rapporto sarebbe costante e il server
 *  rifiuta (422). */
export function controSeStesso(p: ParametriStudio): boolean {
  if (p.modello === "legame") return p.simbolo.trim() !== "" && riferimentoLegame(p) === p.simbolo.trim().toUpperCase();
  return CON_NETTO.includes(p.modello) && p.netto.trim() !== "" && p.netto.trim().toUpperCase() === p.simbolo.trim().toUpperCase();
}

/** La condizione sta davvero sul rapporto: l'unico proprietario della regola,
 *  per URL, richieste e frasi. */
export function usaRapporto(p: ParametriStudio): boolean {
  return p.su === "rapporto" && CON_RAPPORTO.includes(p.modello) && p.netto.trim() !== "" && !controSeStesso(p);
}

function num(v: string | null, def: number, lo: number, hi: number): number {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
}

/** I parametri dall'URL, con valori ammessi dal server: un link vecchio o
 *  scritto a mano non deve produrre una richiesta che risponde 422. */
export function parametriDaUrl(sp: URLSearchParams): ParametriStudio {
  const m = sp.get("modello");
  const soglia = num(sp.get("soglia"), -10, -90, 500);
  return {
    simbolo: (sp.get("simbolo") ?? "").trim().toUpperCase(),
    modello: MODELLI.some((x) => x.id === m) ? (m as Modello) : "dopo_movimento",
    sedute: Math.round(num(sp.get("sedute"), 5, 1, 63)),
    soglia: soglia === 0 ? -10 : soglia,
    orizzonte: Math.round(num(sp.get("orizzonte"), 21, 1, 252)),
    tipo: sp.get("tipo") === "macro" ? "macro" : "trimestrali",
    serie: (sp.get("serie") ?? "").trim().toUpperCase(),
    lato: sp.get("lato") === "short" ? "short" : "long",
    target: num(sp.get("target"), 8, 0.5, 200),
    stop: num(sp.get("stop"), 5, 0.5, 90),
    netto: (sp.get("netto") ?? "").trim().toUpperCase(),
    su: sp.get("su") === "rapporto" ? "rapporto" : "prezzo",
    altri: simboliAltri({ simbolo: sp.get("simbolo") ?? "", altri: (sp.get("altri") ?? "").split(",") }),
    sogliaCali: num(sp.get("soglia_cali"), 10, 2, 90),
    sorpresa: SORPRESE.find((v) => v === sp.get("sorpresa")) ?? "tutte",
    condizione: CONDIZIONI.find((c) => c.id === sp.get("condizione"))?.id ?? "rsi_sotto_30",
    contesto: CONTESTI.find((c) => c.id === sp.get("contesto"))?.id ?? "",
    detector: SIGNAL_NAMES.find((n) => n === sp.get("detector")) ?? "trend_pullback",
    tono: sp.get("tono") === "bull" ? "bull" : sp.get("tono") === "bear" ? "bear" : "",
    finestra: FINESTRE_LEGAME.find((v) => String(v) === sp.get("finestra")) ?? 60,
  };
}

const SORPRESE = ["battute", "mancate", "sopra", "sotto"] as const;

/** La sorpresa che vale per quel tipo di evento: il valore dell'altro tipo
 *  (rimasto nel modulo dopo un cambio, o in un link a mano) non conta. */
export function sorpresaPer(tipo: ParametriStudio["tipo"], s: ParametriStudio["sorpresa"]): ParametriStudio["sorpresa"] {
  const macro = s === "sopra" || s === "sotto";
  return s !== "tutte" && macro === (tipo === "macro") ? s : "tutte";
}

/** L'URL di uno studio dai suoi parametri: solo quelli che la domanda usa. */
export function urlDaParametri(p: ParametriStudio): URLSearchParams {
  const n = new URLSearchParams();
  n.set("simbolo", p.simbolo.trim().toUpperCase());
  n.set("modello", p.modello);
  if (p.modello === "dopo_segnale") {
    n.set("detector", p.detector);
    if (p.tono) n.set("tono", p.tono);
  }
  if (p.modello === "dopo_movimento") {
    n.set("sedute", String(p.sedute));
    n.set("soglia", String(p.soglia));
    n.set("orizzonte", String(p.orizzonte));
  }
  if (p.modello === "evento") {
    n.set("tipo", p.tipo);
    n.set("orizzonte", String(Math.min(p.orizzonte, 10)));
    if (p.tipo === "macro") n.set("serie", p.serie.trim().toUpperCase());
    if (sorpresaPer(p.tipo, p.sorpresa) !== "tutte") n.set("sorpresa", p.sorpresa);
  }
  if (p.modello === "primo_passaggio") {
    n.set("lato", p.lato);
    n.set("target", String(p.target));
    n.set("stop", String(p.stop));
    n.set("orizzonte", String(p.orizzonte));
  }
  if (p.modello === "cali") n.set("soglia_cali", String(p.sogliaCali));
  if (p.modello === "legame") {
    n.set("finestra", String(p.finestra));
    if (p.netto.trim()) n.set("netto", p.netto.trim());
  }
  if (p.modello === "dopo_livello") {
    n.set("condizione", p.condizione);
    n.set("orizzonte", String(p.orizzonte));
  }
  if (p.modello === "cono") n.set("orizzonte", String(p.orizzonte));
  if (CON_CONTESTO.includes(p.modello) && p.contesto) n.set("contesto", p.contesto);
  if (CON_NETTO.includes(p.modello) && p.netto.trim()) n.set("netto", p.netto.trim());
  if (usaRapporto(p)) n.set("su", "rapporto");
  if (usaMultipli(p)) n.set("altri", simboliAltri(p).join(","));
  return n;
}

export function pct(v: number | null | undefined, cifre = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const p = v * 100;
  return `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p).toFixed(cifre).replace(".", ",")}%`;
}

/** «da −1,2% a +3,4%», o la frase che dice perche' manca. */
export function intervallo(m: Misura): string {
  if (!m.intervallo) return m.finestre < 2 ? "meno di due finestre indipendenti: non stimabile" : "—";
  return `da ${pct(m.intervallo[0])} a ${pct(m.intervallo[1])}`;
}

/** FA-192: dove cade `v` sull'asse dell'istogramma, da 0 (bordo sinistro
 *  della prima fascia) a 1 (bordo destro dell'ultima), interpolando dentro la
 *  fascia che lo contiene. Fuori dall'asse: null — una linea dello zero non si
 *  disegna se lo zero non c'e'. */
export function posizioneSulleFasce(
  v: number | null | undefined,
  fasce: readonly { da: number; a: number }[],
): number | null {
  if (v == null || !Number.isFinite(v) || fasce.length === 0) return null;
  const n = fasce.length;
  for (let i = 0; i < n; i++) {
    const f = fasce[i];
    const ultima = i === n - 1;
    if (v >= f.da && (v < f.a || (ultima && v <= f.a))) {
      const dentro = f.a > f.da ? (v - f.da) / (f.a - f.da) : 0.5;
      return (i + dentro) / n;
    }
  }
  return null;
}

/** La soglia di un movimento nella frase: «−10%» e «+5%», col meno tipografico. */
export function sogliaInFrase(soglia: number): string {
  const corpo = Math.abs(soglia).toLocaleString("it-IT", { maximumFractionDigits: 2 });
  return `${soglia < 0 ? "−" : "+"}${corpo}%`;
}

/** FA-202: l'URL di «Dopo un segnale» per un segnale del motore, o null.
 *  Null anche per un detector che il modulo non conosce: `parametriDaUrl` lo
 *  cambierebbe in silenzio in un altro. */
export function urlDopoSegnale(a: {
  rule_kind?: string | null;
  ticker?: string | null;
  snapshot?: unknown;
}): string | null {
  const detector = SIGNAL_NAMES.find((n) => a.rule_kind === `signal:${n}`);
  if (!detector || !a.ticker) return null;
  const tono = (a.snapshot as { tone?: unknown } | null | undefined)?.tone;
  return `/studio?${urlDaParametri({
    ...parametriDaUrl(new URLSearchParams()),
    simbolo: a.ticker,
    modello: "dopo_segnale",
    detector,
    tono: tono === "bull" || tono === "bear" ? tono : "",
  }).toString()}`;
}

/** FA-199 (F15): le domande pronte su un simbolo, con l'URL dello Studio. */
export function domandePronte(simbolo: string, tipo: "titolo" | "mercato"): { testo: string; url: string }[] {
  const url = (p: Record<string, string>) => `/studio?${new URLSearchParams({ simbolo, ...p }).toString()}`;
  return [
    { testo: "Dopo un calo del 5% in 5 sedute, cosa è successo nel mese dopo?",
      url: url({ modello: "dopo_movimento", soglia: "-5", sedute: "5", orizzonte: "21" }) },
    { testo: "In quali mesi è andato meglio, e con quale regolarità?", url: url({ modello: "stagionalita" }) },
    tipo === "titolo"
      ? { testo: "Cosa fa attorno alle trimestrali?", url: url({ modello: "evento", tipo: "trimestrali", orizzonte: "5" }) }
      : { testo: "Cosa fa attorno ai dati sull'inflazione USA?",
          url: url({ modello: "evento", tipo: "macro", serie: "CPIAUCSL", orizzonte: "5" }) },
    // FA-215: il riferimento contro se stesso non e' una domanda.
    ...(simbolo.toUpperCase() === RIFERIMENTO_LEGAME
      ? []
      : [{ testo: "Quanto si muove col mercato, e se è cambiato?", url: url({ modello: "legame" }) }]),
  ];
}
