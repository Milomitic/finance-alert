import type { QueryClient } from "@tanstack/react-query";

import { api } from "@/api/client";
import { dashboard } from "@/api/dashboard";
import { fetchEtoroVivo } from "@/api/etoro";
import { market } from "@/api/market";
import { stocks } from "@/api/stocks";
import { resolveRange } from "@/lib/chartPrefs";
import { QUERY_CRITICHE_HOME } from "@/lib/freschezzaHome";

/* ─── Il primo caricamento della home parte prima (FA-179, fase C) ─────────
 *
 * Due cose, entrambe prima che React monti la pagina:
 *
 * 1. Le richieste della home partono SUBITO, in parallelo al download del
 *    codice delle schede, invece che dopo il montaggio.
 * 2. L'ultima risposta buona di ogni query critica si conserva sul
 *    dispositivo e si rimette in cache all'apertura, ma SOLO se e' entro la
 *    sua eta' massima (`freschezzaHome`) e se l'ha salvata la stessa versione
 *    dell'app. Altrimenti niente: meglio lo scheletro di un dato di tre giorni
 *    prima, e meglio nessun dato di uno con una forma che il codice nuovo non
 *    conosce. */

const PREFISSO = "home:";

/** Le funzioni d'accesso delle query critiche: le stesse dei loro hook. */
const CARICA: Record<string, (signal?: AbortSignal) => Promise<unknown>> = {
  "dashboard/summary": (s) => dashboard.summary(s),
  "dashboard/market-summary": (s) => market.summary(s),
  "live-assets": (s) => api("/api/dashboard/live-assets", { signal: s }),
  "etoro/vivo": (s) => fetchEtoroVivo(s),
};

const nome = (chiave: readonly unknown[]) => chiave.join("/");

/** La versione dell'app: il bundle d'ingresso ha l'hash nel nome, e cambia a
 *  ogni rilascio. Un dato salvato da un'altra versione non si ripristina. */
export function versioneApp(doc: Document = document): string {
  return doc.querySelector('script[type="module"][src*="/assets/index-"]')?.getAttribute("src") ?? "sviluppo";
}

export function ripristinaHome(qc: QueryClient, ora: number = Date.now(), versione = versioneApp()): number {
  let ripristinate = 0;
  for (const c of QUERY_CRITICHE_HOME) {
    try {
      const testo = localStorage.getItem(PREFISSO + nome(c.chiave));
      if (!testo) continue;
      const salvato = JSON.parse(testo) as { v: string; t: number; d: unknown };
      if (salvato.v !== versione || ora - salvato.t > c.etaMassimaMs) continue;
      qc.setQueryData(c.chiave, salvato.d, { updatedAt: salvato.t });
      ripristinate += 1;
    } catch {
      /* storage assente o voce rovinata: si carica dal server */
    }
  }
  return ripristinate;
}

/** Salva ogni risposta riuscita delle query critiche. Rende la funzione che
 *  smette di ascoltare. */
export function persistiHome(qc: QueryClient, versione = versioneApp()): () => void {
  const critiche = new Set(QUERY_CRITICHE_HOME.map((c) => nome(c.chiave)));
  return qc.getQueryCache().subscribe((evento) => {
    if (evento.type !== "updated" || evento.action.type !== "success") return;
    const chiave = nome(evento.query.queryKey);
    if (!critiche.has(chiave)) return;
    try {
      localStorage.setItem(
        PREFISSO + chiave,
        JSON.stringify({ v: versione, t: evento.query.state.dataUpdatedAt, d: evento.query.state.data }),
      );
    } catch {
      /* storage pieno o bloccato: la cache sul dispositivo e' un di piu' */
    }
  });
}

/** Toglie dal dispositivo le risposte salvate: fra loro c'e' il conto. Si chiama
 *  quando la sessione finisce, comunque finisca. */
export function dimenticaHome(): void {
  try {
    const chiavi = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const k of chiavi) if (k?.startsWith(PREFISSO)) localStorage.removeItem(k);
  } catch {
    /* storage bloccato: non c'e' niente di salvato */
  }
}

/** Fa partire le richieste della home prima del montaggio, solo sulla home. */
export function precaricaHome(qc: QueryClient, percorso: string = window.location.pathname): void {
  if (percorso !== "/") return;
  for (const c of QUERY_CRITICHE_HOME) {
    const carica = CARICA[nome(c.chiave)];
    if (carica) void qc.prefetchQuery({ queryKey: c.chiave, queryFn: ({ signal }) => carica(signal) });
  }
}

/** FA-181: aprendo direttamente la pagina di un titolo, dettaglio e quotazione
 *  partono in parallelo al download del codice della pagina, con le STESSE
 *  chiavi e lo stesso timeframe che la pagina leggera'. Misurato il 27/11: il
 *  codice della pagina teneva ferme le richieste per ~1,6 s. */
export function precaricaTitolo(
  qc: QueryClient,
  percorso: string = window.location.pathname,
  ricerca: string = window.location.search,
): void {
  const m = /^\/stocks\/([^/]+)\/?$/.exec(percorso);
  if (!m) return;
  const ticker = decodeURIComponent(m[1]);
  const range = resolveRange(new URLSearchParams(ricerca).get("range"));
  void qc.prefetchQuery({
    queryKey: ["stock-detail", ticker, range],
    queryFn: ({ signal }) => stocks.detail(ticker, range, signal),
    staleTime: 30_000,
  });
  void qc.prefetchQuery({
    queryKey: ["live-quote", ticker],
    queryFn: ({ signal }) => api(`/api/stocks/${encodeURIComponent(ticker)}/quote`, { signal }),
    staleTime: 5_000,
  });
}
