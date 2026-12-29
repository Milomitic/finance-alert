import { api } from "@/api/client";
import type { DopoSegnaleOut, MultipliOut, StoriaSegnaliOut } from "@/api/schema.gen";
import type { Calendario } from "@/hooks/useMercati";

/* La pagina Studio (FA-157). Forme del server: `backend/app/services/studio_service.py`. */

export type Misura = {
  casi: number;
  finestre: number;
  media: number | null;
  mediana?: number | null;
  quota_positivi: number | null;
  intervallo: [number, number] | null;
  /** Forma della distribuzione (ondata 1, F1); assenti nella stagionalita'. */
  p10?: number | null;
  p90?: number | null;
  peggiore?: number | null;
  migliore?: number | null;
  /** Solo nella stagionalita': sopravvive alla correzione per famiglia (F5). */
  significativo?: boolean;
};

export type Stabilita = { prima: number | null; seconda: number | null; concordi: boolean; taglio?: string };
export type Fascia = { da: number; a: number; condizione: number; base: number };

export type Verdetto = "non_concludente" | "compatibile_con_zero" | "instabile" | "diversa_dalla_base";

export type Confronto = {
  differenza: number | null;
  intervallo_differenza: [number, number] | null;
  verdetto: Verdetto;
  stabilita?: Stabilita;
  istogramma?: Fascia[];
};

/** FA-193: un caso, dal piu' recente. `episodio` e' la finestra indipendente
 *  (numerata in ordine di tempo da 1), `primo` il suo primo giorno. */
export type Caso = {
  data: string; esito: number; episodio: number; primo: boolean; mossa?: number;
  /** Il punto peggiore e il migliore della finestra, dal prezzo d'ingresso. */
  mae?: number; mfe?: number;
  /** Il calo piu' profondo subito PRIMA del giorno del massimo della finestra. */
  calo_prima_del_massimo?: number;
  /** Il periodo delle tre misure: la seduta d'ingresso, l'ultima della
   *  finestra, e quelle del minimo e del massimo (null se non c'e' stata
   *  discesa, o salita). */
  ingresso?: string; fine?: string;
  giorno_discesa?: string | null; giorno_salita?: string | null;
};

/** FA-194: il rendimento cumulato seduta per seduta. */
export type PuntoPercorso = {
  seduta: number; media: number; mediana?: number; p10?: number; p90?: number;
  base?: number; n?: number;
};

export type Escursioni = {
  mae_mediana: number; mae_p10: number; mfe_mediana: number; mfe_p90: number; casi: number;
  /** Il calo subito prima di arrivare al massimo della finestra (2026-12-03). */
  calo_prima_mediana?: number; calo_prima_p10?: number;
};

/** Le stesse mediane su tutte le finestre della stessa lunghezza: il caso base. */
export type EscursioniBase = {
  mae_mediana: number; mfe_mediana: number; calo_prima_mediana: number; casi: number;
};

export type DopoMovimento = Confronto & {
  simbolo: string;
  condizione: Misura;
  base: Misura;
  parametri: { sedute: number; soglia_pct: number; orizzonte: number };
  /** FA-203: su che cosa sta la condizione, e le sedute su cui si e' calcolato
   *  (col rapporto, quelle in comune fra A e B). */
  su?: string;
  netto?: string | null;
  dal?: string;
  al?: string;
  sedute_comuni?: number;
  elenco_casi?: Caso[];
  percorso?: PuntoPercorso[];
  escursioni?: Escursioni | null;
  escursioni_base?: EscursioniBase | null;
  /** F1 (2026-12-03): la stessa condizione calcolata sull'ultima seduta. */
  oggi?: { data: string; mossa: number; dentro: boolean } | null;
  /** F5: i casi ristretti a un contesto macro; la base resta tutte le finestre. */
  contesto?: { nome: string; casi_esclusi_senza_dato: number };
  base_contesto?: Misura;
};

/** F4 (2026-12-03): dopo che il prezzo ENTRA in uno stato. */
export type DopoLivello = Omit<DopoMovimento, "oggi" | "parametri"> & {
  parametri: { condizione: string; orizzonte: number };
  /** `valore`: l'RSI, o lo scarto dalla media o dal massimo/minimo. */
  oggi?: { data: string; dentro: boolean; valore: number | null } | null;
};

/** F7 (2026-12-03): la distribuzione passata dei rendimenti a k sedute. */
export type Cono = {
  simbolo: string; orizzonte: number; finestre_disgiunte: number;
  punti: { seduta: number; n: number; p5: number; p25: number; p50: number; p75: number; p95: number }[];
  oggi: { data: string; chiusura: number; livelli: { p5: number; p50: number; p95: number } } | null;
};

/** F2 (2026-12-03): lo stesso studio su soglie e orizzonti vicini. */
export type CellaSensibilita = {
  soglia_pct: number; orizzonte: number; casi: number; finestre: number;
  differenza: number | null; intervallo_differenza: [number, number] | null;
  mediana: number | null; verdetto: Verdetto; p_valore: number | null; significativo: boolean;
};

export type Sensibilita = {
  simbolo: string; netto: string | null; sedute: number;
  soglie: number[]; orizzonti: number[]; celle: CellaSensibilita[];
  confronti: number; sopravvissuti: number;
};

export type Stagionalita = {
  simbolo: string;
  mesi: ({ mese: string } & Misura)[];
  base_mesi: Misura;
  giorni: ({ giorno: string } & Misura)[];
  base_giorni: Misura;
  confronti?: number;
  sopravvissuti?: number;
  /** FA-195: anni per mesi, dallo stesso calcolo della pagina Mercati. */
  calendario?: Calendario;
};

export type Evento = Confronto & {
  simbolo: string;
  tipo: string;
  serie_macro: string | null;
  eventi: number;
  percorso: PuntoPercorso[];
  singoli?: { data: string; valori: number[] }[];
  elenco_casi?: Caso[];
  a_orizzonte: Misura;
  base: Misura;
  /** Il filtro applicato (F3 trimestrali, FA-204 macro); null se nessuno. */
  sorpresa?: string | null;
  /** FA-204: solo per le macro, i rilasci per esito contro il consenso. */
  consenso?: { sopra: number; in_linea: number; sotto: number; senza_consenso: number; dal: string | null } | null;
  /** Gli eventi con i prezzi per misurarli (`eventi` conta tutte le date note). */
  casi_misurati?: number;
  sorprese?: { battute: number; mancate: number; senza_stima: number } | null;
  orizzonte: number;
  escursioni?: Escursioni | null;
  escursioni_base?: EscursioniBase | null;
};

/** FA-215: beta e correlazione contro un riferimento. Forma del server:
 *  `backend/app/services/legame_service.py`. */
export type Legame = {
  simbolo: string;
  contro: string;
  finestra: number;
  dal: string;
  al: string;
  sedute_comuni: number;
  oggi: {
    beta: number | null; errore_standard: number | null; correlazione: number | null;
    rendimenti: number; dal: string; al: string;
  };
  storia: { data: string; beta: number | null; correlazione: number | null }[];
  /** Le finestre disgiunte prima di quella di oggi; i percentili solo da 20 in su. */
  finestre: { numero: number; piu_basse: number | null; p10: number | null; p50: number | null; p90: number | null };
  /** Le sedute in cui il riferimento e' sceso o salito; beta null sotto 120. */
  versi: Record<"giu" | "su", { sedute: number; beta: number | null }>;
};

/** FA-196 */
export type PrimoPassaggio = {
  simbolo: string;
  disponibile: boolean;
  motivo?: string;
  finestre?: number;
  target?: number;
  stop?: number;
  nessuno?: number;
  intervallo_target?: [number, number];
  intervallo_stop?: [number, number];
  intervallo_nessuno?: [number, number];
  dal?: string;
  al?: string;
  verdetto?: "non_concludente" | "descritto";
  /** F8 (2026-12-03): in multipli di R, e il confronto con il caso. */
  rapporto_r?: number;
  esito_medio_nessuno?: number | null;
  r_atteso?: number | null;
  quota_target_casuale?: number;
};

/** FA-198 */
export type EpisodioCalo = {
  picco: string; minimo: string; recupero: string | null; profondita: number;
  sedute_discesa: number; sedute_recupero: number | null;
};

export type Cali = {
  simbolo: string;
  soglia_pct: number;
  dal: string;
  episodi: EpisodioCalo[];
  numero: number;
  recuperati: number;
  profondita_mediana: number | null;
  sedute_recupero_mediane: number | null;
  sedute_discesa_mediane: number | null;
  corrente: { profondita: number; picco: string; sedute_dal_picco: number } | null;
  /** Quanti cali PASSATI (escluso quello in corso) sono stati piu' profondi di oggi. */
  episodi_piu_profondi_del_corrente: number;
  /** I cali passati oltre la soglia, escluso quello in corso. */
  cali_passati?: number;
  /** Quanti cali passati sono stati meno profondi di oggi. */
  meno_profondi_del_corrente?: number;
  corrente_in_corso?: boolean;
  sott_acqua: { data: string; valore: number }[];
};

function q(p: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== "") sp.set(k, String(v));
  return sp.toString();
}

export const studio = {
  domandeDiOggi: (signal?: AbortSignal) =>
    api<{ domande: DomandaDiOggi[]; in_preparazione?: boolean }>("/api/studio/domande_di_oggi", { signal }),
  dopoMovimento: (p: { simbolo: string; sedute: number; soglia_pct: number; orizzonte: number; netto?: string; su?: string; contesto?: string }, signal?: AbortSignal) =>
    api<DopoMovimento>(`/api/studio/dopo_movimento?${q(p)}`, { signal }),
  stagionalita: (simbolo: string, signal?: AbortSignal, netto?: string) =>
    api<Stagionalita>(`/api/studio/stagionalita?${q({ simbolo, netto })}`, { signal }),
  dopoLivello: (p: { simbolo: string; condizione: string; orizzonte: number; netto?: string; su?: string; contesto?: string }, signal?: AbortSignal) =>
    api<DopoLivello>(`/api/studio/dopo_livello?${q(p)}`, { signal }),
  // FA-203: la stessa domanda su piu' simboli.
  multipli: (p: { simbolo: string; altri: string; modello: string; sedute?: number; soglia_pct?: number; condizione?: string; orizzonte: number; netto?: string; su?: string; contesto?: string }, signal?: AbortSignal) =>
    api<MultipliOut>(`/api/studio/multipli?${q(p)}`, { signal }),
  cono: (p: { simbolo: string; orizzonte: number }, signal?: AbortSignal) =>
    api<Cono>(`/api/studio/cono?${q(p)}`, { signal }),
  sensibilita: (p: { simbolo: string; sedute: number; soglia_pct: number; netto?: string; su?: string }, signal?: AbortSignal) =>
    api<Sensibilita>(`/api/studio/sensibilita?${q(p)}`, { signal }),
  evento: (p: { simbolo: string; tipo: string; serie_macro?: string; orizzonte: number; netto?: string; sorpresa?: string }, signal?: AbortSignal) =>
    api<Evento>(`/api/studio/evento?${q(p)}`, { signal }),
  primoPassaggio: (p: { simbolo: string; lato: string; target_pct: number; stop_pct: number; orizzonte: number }, signal?: AbortSignal) =>
    api<PrimoPassaggio>(`/api/studio/primo_passaggio?${q(p)}`, { signal }),
  cali: (p: { simbolo: string; soglia_pct: number }, signal?: AbortSignal) =>
    api<Cali>(`/api/studio/cali?${q(p)}`, { signal }),
  legame: (p: { simbolo: string; contro: string; finestra: number }, signal?: AbortSignal) =>
    api<Legame>(`/api/studio/legame?${q(p)}`, { signal }),
  // FA-202: la risposta e' quella dello schema generato.
  dopoSegnale: (p: { simbolo: string; detector: string; tono?: string }, signal?: AbortSignal) =>
    api<DopoSegnaleOut>(`/api/studio/dopo_segnale?${q(p)}`, { signal }),
  // FA-208: i detector di oggi sulla storia lunga; il calcolo si segue da `stato`.
  storiaSegnali: (p: { simbolo: string; detector: string; tono: string; riprova?: 1 }, signal?: AbortSignal) =>
    api<StoriaSegnaliOut>(`/api/studio/storia_segnali?${q(p)}`, { signal }),
  // FA-200
  tentativi: (p: { simbolo: string; modello: string }, signal?: AbortSignal) =>
    api<Tentativi>(`/api/studio/tentativi?${q(p)}`, { signal }),
  salvati: (signal?: AbortSignal) => api<StudioSalvato[]>("/api/studio/salvati", { signal }),
  salva: (corpo: { nome: string; simbolo: string; modello: string; parametri: Record<string, string> }) =>
    api<StudioSalvato>("/api/studio/salvati", { method: "POST", body: JSON.stringify(corpo) }),
  cancellaSalvato: (id: number) => api<void>(`/api/studio/salvati/${id}`, { method: "DELETE" }),
};

/** FA-200: le varianti distinte di una domanda (simbolo, modello) negli
 *  ultimi `giorni` giorni. Forma del server: `api/studio.py::tentativi`. */
export type Tentativi = {
  simbolo: string;
  modello: string;
  giorni: number;
  varianti: number;
  /** 1 − 0,95ⁿ: almeno un confronto «diverso dalla base» per caso. */
  probabilita_falso: number;
};

/** FA-200: uno studio salvato. `parametri` sono quelli dell'URL che lo riapre. */
export interface StudioSalvato {
  id: number;
  nome: string;
  simbolo: string;
  modello: string;
  parametri: Record<string, string>;
  creato_il: string;
}

/** Una domanda di partenza la cui condizione e' vera oggi (2026-12-03). */
export type DomandaDiOggi = {
  simbolo: string; nome: string;
  /** «posizione» (aperta su eToro), «mercato» o «titolo». */
  origine: string; tipo: string;
  domanda: string;
  /** Il perche': «Oggi −14,0% in 5 sedute», «RSI oggi 24». */
  oggi: string;
  /** I parametri dello studio, come nell'URL. */
  parametri: Record<string, string>;
};
