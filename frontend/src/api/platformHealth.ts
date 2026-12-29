/**
 * Typed REST + SSE client for /api/platform/*.
 * Mirrors the Pydantic shapes in backend/app/schemas/platform.py.
 */
import type { MacroCopertura } from "@/api/types";

export type DataSourceMetric = {
  source: string;
  op: string;
  label: string;
  role: "primary" | "fallback" | "scheduled" | string;
  per_minute_limit: number | null;
  per_day_limit: number | null;
  notes: string;
  success: number;
  failure: number;
  success_rate: number; // -1 when idle
  last_success_at: number | null;
  last_failure_at: number | null;
  last_failure_reason: string | null;
  /** "unavailable" = plan-gated (tutti i fallimenti HTTP 403): slate,
   *  esclusa dalla derivazione del banner degradato.
   *  "stale" = nessun successo entro la cadenza attesa della fonte
   *  (cron/probe morto con contatori congelati sul verde). */
  health: "healthy" | "degraded" | "failing" | "unavailable" | "idle" | "stale" | string;
  calls_last_minute: number | null;
  calls_last_day: number | null;
  /** Lowercase substrings that identify this source's log lines (module or
   *  message). Used to filter the live-log table when a source is clicked.
   *  Optional for back-compat with older API responses. */
  log_match?: string[];
};

export type SchedulerJobStat = {
  job_id: string;
  last_run_at: number | null;
  last_result: string | null;
  last_duration_ms: number | null;
  last_error: string | null;
  runs: number;
  errors: number;
  /** Prossima esecuzione pianificata (epoch s). Assente/null sui payload
   *  vecchi o quando il job non è più registrato. */
  next_run_time?: number | null;
  /** Repr del trigger APScheduler, es. "cron[hour='23', minute='30']". */
  trigger?: string | null;
};

export type RecentScan = {
  id: number;
  status: string;
  phase: string | null;
  trigger: string;
  started_at: string | null;
  completed_at: string | null;
  duration_s: number | null;
  progress_done: number | null;
  progress_total: number | null;
  alerts_count: number | null;
  error_message: string | null;
};

export type CacheKindStat = {
  l1_entries: number;
  l2_entries: number;
  // L1 (in-process) freshness — resets on restart.
  oldest_age_s: number | null;
  newest_age_s: number | null;
  // L2 (persisted fetch_cache) freshness — survives restarts.
  l2_oldest_age_s: number | null;
  l2_newest_age_s: number | null;
};

/** Hint di gap-analysis: un'operazione con TUTTE le fonti in errore/degradate
 *  + il suggerimento di fallback. Prima viveva sul (rimosso) endpoint
 *  /api/health/data-sources; ora viaggia dentro il payload piattaforma. */
export type GapSuggestion = {
  op: string;
  why: string;
  suggestion: string;
};

/** Freschezza e inventario dei dati su cui gira l'app. */
export type DataHealth = {
  ohlcv_age_days: number | null;
  macro_age_days: number | null;
  alert_age_days: number | null;
  stale_ohlcv_stocks: number | null;
  catalog_stocks: number | null;
  setups_active: number | null;
  setups_converted: number | null;
  setups_expired: number | null;
  api_keys: Record<string, boolean>;
  basis_breaks: number | null;
};

/** Cosa sta girando adesso: l'unica risposta diretta a "la mia modifica e' a
 *  schermo". CI verde e ArgoCD Synced non la danno — il bump del tag immagine
 *  e' un commit successivo, quindi esiste sempre una finestra in cui tutto e'
 *  verde e il pod esegue l'immagine precedente. */
export type DeployHealth = {
  git_sha: string | null;
  uptime_seconds: number | null;
  started_at: string | null;
  /** ⚠️ Istante in cui il LIVELLO delle patch e' stato costruito, NON
   *  l'immagine: con la cache riusata (ogni push dello stesso giorno) due
   *  immagini diverse riportano lo stesso valore. */
  apt_layer_built_at: string | null;
  /** Quando questa immagine ha letto l'archivio di sicurezza Debian.
   *
   *  ⚠️ Non e' un dettaglio da build. Il 12 settembre 2026 il livello Docker
   *  che scarica le patch e' risultato inerte da 24 giorni — buildkit ne
   *  riusava la cache — e nessuna superficie dell'app lo mostrava, quindi si
   *  e' scoperto solo quando trivy ha rotto la pipeline con tre CVE CRITICAL.
   *  Ora la data e' impressa nell'artefatto e leggibile da qui. */
  apt_security_date: string | null;
  apt_age_days: number | null;
  /** `true` stantia, `false` fresca, **`null` ignota** — e i tre stati sono
   *  distinti apposta: collassare `null` su `false` direbbe «va tutto bene»
   *  proprio quando non si sa nulla. */
  apt_stale: boolean | null;
};

/** Un arretrato MISURATO, col suo totale e la ragione per cui non e' zero.
 *
 *  ⚠️ La ragione viaggia col numero apposta: un arretrato mostrato nudo diventa
 *  un obiettivo da azzerare a forza, e qui azzerarlo sarebbe la correzione
 *  sbagliata — contiene voci legittime. I cancelli vietano la CRESCITA. */
export type Arretrato = {
  conteggio: number;
  /** Il denominatore quando esiste. Un conteggio senza campione non si
   *  interpreta, ed e' la regola che questo progetto applica ai tassi. */
  totale: number | null;
  perche: string;
};

/** Quanto e' sorvegliata questa build, letto dall'immagine stessa.
 *  `null` significa NON SO, mai «nessun arretrato». */
export type Verification = {
  codice_mai_eseguito: Arretrato | null;
  violazioni_a11y: Arretrato | null;
  /** Il numero piu' scomodo dei tre: righe ESEGUITE dai test la cui
   *  correttezza nessuno verifica. La copertura dice che una riga e' partita,
   *  questo dice se un suo errore verrebbe notato. */
  mutanti_sopravvissuti: Arretrato | null;
};

/** Il contatore d'uso delle pagine (FA-114). `dal` e' il primo giorno
 *  contato: una finestra di 30 giorni su un contatore acceso ieri vale uno. */
export type UsoRotta = {
  rotta: string;
  ultimi_7: number;
  ultimi_30: number;
  ultimo_giorno: string;
};

export type UsoPagine = {
  dal: string | null;
  oggi: string;
  rotte: UsoRotta[];
};

export type PlatformHealth = {
  data_sources: DataSourceMetric[];
  yfinance_breaker: Record<string, unknown>;
  scheduler: SchedulerJobStat[];
  scans: RecentScan[];
  cache: {
    fundamentals: CacheKindStat;
    news: CacheKindStat;
    /** Il database vero (2026-12-01): motore, occupato, capacita' dichiarata,
     *  tabelle piu' grandi, disco del nodo. `size_mb` resta per i payload vecchi. */
    db: import("@/components/health/RiempimentoDb").MisuraDb;
    /** Freschezza dell'OHLCV memorizzato (quello che leggono gli scan):
     *  data dell'ultima barra + titoli con barra a quella data. Opzionale
     *  per retro-compatibilità con payload vecchi. */
    ohlcv?: { max_date: string | null; stocks_at_max: number };
  };
  /** Rollup calcolato server-side (health_rollup.compute_rollup). Opzionale
   *  per retro-compatibilità: sui payload vecchi il banner ricade sulla
   *  derivazione client. */
  overall?: "operational" | "degraded" | "outage" | string;
  reasons?: string[];
  /** Hint gap-analysis — vuoto quando ogni operazione ha ≥1 fonte sana. */
  suggestions?: GapSuggestion[];
  data_health?: DataHealth | null;
  deploy?: DeployHealth | null;
  /** Arretrati misurati che i cancelli CI fanno rispettare. */
  verification?: Verification | null;
  /** Quante volte si apre ogni pagina (FA-114). */
  uso_pagine?: UsoPagine | null;
  /** I titoli fermi del catalogo e i dati mancanti. */
  catalogo?: Catalogo | null;
  /** null = non leggibile (FA-216). Solo nel REST, non nello stream. */
  macro_copertura?: MacroCopertura[] | null;
};

/** Un titolo la cui serie prezzi non avanza (lo stesso predicato che lo fa
 *  saltare alla scansione, FA-071). */
export type TitoloFermo = {
  ticker: string;
  nome: string | null;
  borsa: string | null;
  ultima_barra: string | null;
  tentativi: number;
  ultimo_tentativo: string | null;
  indici: string[];
  in_posizione: boolean;
  preferito: boolean;
};

export type Catalogo = {
  totale: number;
  senza_settore: number;
  senza_capitalizzazione: number;
  fermi: TitoloFermo[];
};

export type LogRecord = {
  ts: number;
  level: string;
  module: string;
  function: string;
  line: number;
  message: string;
  exception: string | null;
};

/** One selectable infrastructure log source (ArgoCD, Postgres, Traefik...). */
export type InfraLogSource = {
  key: string;
  label: string;
  note: string;
};

/** Infra logs for one source.
 *
 * `reachable` is the field that must survive every refactor. An empty
 * `records` is ambiguous on its own — a quiet component and a log pipeline
 * that is down look identical — and those want opposite reactions from
 * whoever is reading the panel. The app's own SSE stream needs no equivalent
 * because it reads an in-process buffer that cannot be unreachable.
 */
export type InfraLogs = {
  source: string;
  reachable: boolean;
  records: LogRecord[];
};

export async function fetchInfraLogSources(signal?: AbortSignal): Promise<InfraLogSource[]> {
  const r = await fetch("/api/platform/infra-logs/sources", { credentials: "include", signal });
  if (!r.ok) throw new Error(`infra-log-sources ${r.status}`);
  return r.json();
}

export async function fetchInfraLogs(
  source: string,
  opts: { minutes: number; limit?: number },
  signal?: AbortSignal,
): Promise<InfraLogs> {
  const q = new URLSearchParams({
    source,
    minutes: String(opts.minutes),
    limit: String(opts.limit ?? 300),
  });
  const r = await fetch(`/api/platform/infra-logs?${q}`, { credentials: "include", signal });
  if (!r.ok) throw new Error(`infra-logs ${r.status}`);
  return r.json();
}

export async function fetchHealth(signal?: AbortSignal): Promise<PlatformHealth> {
  const r = await fetch("/api/platform/health", { credentials: "include", signal });
  if (!r.ok) throw new Error(`health ${r.status}`);
  return r.json();
}

/** One detector's drift verdict (realised recent hit-rate vs calibrated base). */
export type SignalDriftRow = {
  detector: string;
  n_matured: number;
  /** Non-overlapping horizon-length windows those alerts span — the honest
   *  denominator, and the one the band and the flag are sized on. Always
   *  smaller than `n_matured`, usually by a lot: fires on one day across many
   *  stocks are one day of market seen N times. Show THIS beside a rate, never
   *  the row count. */
  effective_n: number;
  recent_hit_rate: number;
  base_rate: number;
  delta: number;
  ci_low: number;
  ci_high: number;
  drift_flag: boolean;
  /** "decaying" | "improving" | "stable" | "insufficient".
   *  ⚠️ "insufficient" is not a fourth flavour of stable — it means the sample
   *  cannot answer. */
  direction: string;
  horizon_days: number;
};

export async function fetchSignalDrift(signal?: AbortSignal): Promise<{ detectors: SignalDriftRow[] }> {
  const r = await fetch("/api/platform/signal-drift", { credentials: "include", signal });
  if (!r.ok) throw new Error(`signal-drift ${r.status}`);
  return r.json();
}

/** One aggregation bucket of matured outcomes (breakdown value, or the
 *  detector total when key === "totale"). Rates are percentages (0..100). */
export type DetectorPerfCell = {
  key: string;
  n: number;
  abs_hit_rate: number;
  /** Over rows with a market-neutral label only; null when none have one. */
  mkt_neutral_hit_rate: number | null;
  avg_fwd_return: number;
  /** n < min_n → thin evidence, render muted with an "n<30" chip. */
  low_confidence: boolean;

  /** Non-overlapping forward windows the rows span. `n` counts rows, and rows
   *  that share a forward window are not independent draws — a 21-day signal
   *  firing on 20 stocks in one day is ONE observation, not twenty. This is
   *  the number a rate should be trusted in proportion to. Null on replay
   *  cells (the artifact stores counts, not signal dates). */
  effective_n: number | null;
  /** The forward horizon that set the block length. It EXPLAINS effective_n:
   *  over one identical span a 5-day detector yields ~16 independent windows
   *  and a 63-day one yields 1. */
  horizon_days: number | null;
  /** Wilson 95% bounds on `mkt_neutral_hit_rate`, sized by `effective_n`. */
  skill_ci_low: number | null;
  skill_ci_high: number | null;
  /** "above" / "below" only where the interval clears 50 outright, else
   *  "inconclusive". NOT the same vocabulary as the calibration artifact's
   *  edge/coinflip/negative, which keys on a point estimate with no sample
   *  behind it — same word, different bar would be worse than no word. */
  skill_verdict: "above" | "below" | "inconclusive" | null;
  /** Lo stesso tasso market-neutral con ogni GIORNO a peso uguale (FA-140):
   *  un giorno con trecento segnali e' il mercato di quel giorno visto
   *  trecento volte. Null sulle celle del replay. */
  mkt_neutral_hit_rate_per_giorno?: number | null;
  giorni?: number | null;
};

/** Un detector a UN orizzonte (FA-138), contro la mediana dell'universo e
 *  contro la mediana di cinque titoli dello stesso giorno e della stessa
 *  fascia di volatilita' (FA-139). Sotto ipotesi nulla il colpo sul
 *  controllo vale 50% esatti. Il verdetto c'e' solo all'orizzonte proprio. */
export type OrizzonteCell = {
  orizzonte: number;
  proprio: boolean;
  n: number;
  effective_n: number;
  giorni: number;
  colpo_mediana: number | null;
  colpo_mediana_ci_low: number | null;
  colpo_mediana_ci_high: number | null;
  colpo_controllo: number | null;
  colpo_controllo_ci_low: number | null;
  colpo_controllo_ci_high: number | null;
  colpo_controllo_per_giorno: number | null;
  eccesso_controllo_medio: number | null;
  verdetto: "above" | "below" | "inconclusive" | null;
  low_confidence: boolean;
};

/** One detector's totals + the three orthogonal breakdowns. */
export type DetectorPerfRow = {
  detector: string;
  total: DetectorPerfCell;
  by_regime: DetectorPerfCell[]; // bull / bear / flat / n-d
  by_tone: DetectorPerfCell[]; // bull / bear
  by_strength: DetectorPerfCell[]; // <60 / 60-74 / >=75 / n-d
  per_orizzonte?: OrizzonteCell[];
};

/** Coverage honesty header: the warehouse is young and partial — the UI must
 *  say so instead of implying complete coverage. */
export type DetectorPerfMeta = {
  total_rows: number;
  n_detectors: number;
  n_detectors_universe: number; // 17
  date_min: string | null;
  date_max: string | null;
  min_n: number;
  computed_at: string;
};

export type DetectorPerformance = {
  meta: DetectorPerfMeta;
  /** Tutti gli esiti del magazzino insieme; null col magazzino vuoto. Legge
   *  le metriche in evidenza sopra la tabella dei segnali. */
  overall?: DetectorPerfCell | null;
  detectors: DetectorPerfRow[]; // sorted by descending total n
};

export async function fetchDetectorPerformance(signal?: AbortSignal): Promise<DetectorPerformance> {
  const r = await fetch("/api/platform/detector-performance", {
    credentials: "include",
    signal,
  });
  if (!r.ok) throw new Error(`detector-performance ${r.status}`);
  return r.json();
}

/* ─── Esiti di PIANO: la gara fra stop e target ──────────────────────────
 *
 * Domanda diversa da `DetectorPerformance`, e le due non vanno confuse:
 * quella misura se il detector prevede la deriva a orizzonte fisso, questa se
 * il piano mostrato a schermo avrebbe pagato.
 */
export type PlanCoverage = {
  detector: string;
  alerts: number;
  with_plan: number;
  without_plan: number;
};

export type PlanPerfMeta = {
  /** Le righe a finestra CHIUSA: quelle che le medie usano. */
  rows: number;
  /** ⚠️ Le righe a finestra ancora aperta, ESCLUSE dalle medie. Contengono solo
   *  le uscite veloci — cioè soprattutto gli stop — e contate insieme alle
   *  altre ribaltavano il segno di un detector (misurato 2026-09-23). */
  open_excluded: number;
  /** I detector con le SOLE finestre aperte: fuori classifica, ma dichiarati. */
  only_open: { detector: string; open: number }[];
  detectors_present: number;
  date_range: { from: string | null; to: string | null };
  /** ⚠️ Quanti alert di ogni detector NON hanno un piano. Senza, la classifica
   *  ometterebbe in silenzio i detector che non emettevano un livello. */
  coverage: PlanCoverage[];
  min_n: number;
};

export type PlanPerfRow = {
  detector: string;
  n: number;
  /** Finestre INDIPENDENTI: righe che si sovrappongono non sono estrazioni
   *  indipendenti, e l'intervallo lo paga. */
  effective_n: number;
  horizon_days: number;
  /** L'intestazione. ⚠️ NON il tasso di successo. */
  expectancy_r: number;
  expectancy_ci: [number, number] | null;
  verdict: "positive" | "negative" | "inconclusive";
  win_rate: number;
  esiti: Record<string, number>;
  /** Stop colpito PRIMA di un target poi raggiunto: stop troppo stretto. */
  stop_too_tight: number;
  mae_r_on_wins: number | null;
  mfe_r_on_losses: number | null;
  median_bars: number | null;
  low_confidence: boolean;
  /** Righe di questo detector escluse perché a finestra ancora aperta. */
  open_excluded: number;
  /** L'attesa al netto dei costi di eToro (FA-142), sui soli trade il cui
   *  titolo è su eToro: `n` dice quanti. null se nessuno lo è. */
  expectancy_r_netta: PlanPerfNetta | null;
};

export type PlanPerfNetta = {
  n: number;
  /** Commissioni andata e ritorno e spread: a leva 1 eToro non addebita notti. */
  leva_1: number | null;
  /** Lo stesso con le notti alla leva tipica del conto. */
  leva_tipica: number | null;
  leva: number | null;
};

export type PlanPerformance = { meta: PlanPerfMeta; rows: PlanPerfRow[] };

export async function fetchPlanPerformance(signal?: AbortSignal): Promise<PlanPerformance> {
  const r = await fetch("/api/platform/plan-performance", {
    credentials: "include",
    signal,
  });
  if (!r.ok) throw new Error(`plan-performance ${r.status}`);
  return r.json();
}

export async function runProbesNow(): Promise<{ accepted: boolean }> {
  const r = await fetch("/api/platform/probes/run", {
    method: "POST",
    credentials: "include",
  });
  if (!r.ok) throw new Error(`probes ${r.status}`);
  return r.json();
}

/** {refreshing, progress_pct} of the manual probe run — same contract
 *  as the pre-market card's progress, polled while the spinner shows. */
export async function fetchProbeProgress(): Promise<{
  refreshing: boolean;
  progress_pct: number;
}> {
  const r = await fetch("/api/platform/probes/progress", {
    credentials: "include",
  });
  if (!r.ok) throw new Error(`probe-progress ${r.status}`);
  return r.json();
}

export async function fetchLogs(
  params: {
    level?: string;
    module?: string;
    search?: string;
    limit?: number;
  },
  signal?: AbortSignal,
): Promise<LogRecord[]> {
  const q = new URLSearchParams();
  if (params.level) q.set("level", params.level);
  if (params.module) q.set("module", params.module);
  if (params.search) q.set("search", params.search);
  if (params.limit) q.set("limit", String(params.limit));
  const r = await fetch(`/api/platform/logs?${q}`, { credentials: "include", signal });
  if (!r.ok) throw new Error(`logs ${r.status}`);
  return r.json();
}

/** One scrape target. Named, not just counted: "1 target giù" sends you to
 *  kubectl — the job name is the answer. */
export type InfraComponent = {
  job: string;
  namespace: string;
  up: boolean;
};

/** Cluster + observability rollup, read from Prometheus.
 *
 *  Every count is nullable and that is the contract: a query that could not
 *  run reads as UNAVAILABLE, never as zero. "0 target giù" and "non ho potuto
 *  chiedere" are opposite statements, and drawing the second as the first is
 *  how a monitoring panel goes green by going blind. */
/** Un target di scraping giu'. L'istanza accanto al job: su un job con piu'
 *  endpoint, il solo nome del job non dice QUALE e' caduto. */
export type TargetDown = {
  job: string;
  namespace: string;
  instance: string | null;
};

/** Un alert che sta scattando, con cosa dice e da quando.
 *
 *  ⚠️ `summary` e `since` arrivano dalle ANNOTAZIONI di Prometheus e restano
 *  `null` quando quel percorso non risponde: il nome da solo e' meno utile,
 *  mai sbagliato. */
export type AlertFiring = {
  name: string;
  severity: string | null;
  since: string | null;
  summary: string | null;
  target: string | null;
};

/** Un contenitore che si e' riavviato nelle 24 ore. */
export type RestartDetail = {
  pod: string;
  container: string;
  count: number;
  /** Motivo dell'ULTIMA terminazione. `null` quando manca — un pod ricreato da
   *  zero non ne ha uno, e inventarlo lo farebbe sembrare letto. */
  reason: string | null;
};

export type InfraHealth = {
  available: boolean;
  error: string | null;
  prometheus_url: string | null;
  targets_up: number | null;
  targets_down: number | null;
  down_targets: TargetDown[];
  /** Watchdog excluded — it fires forever by design, as the canary proving
   *  Alertmanager delivers. */
  alerts_firing: number | null;
  firing_alerts: AlertFiring[];
  restarts_24h: number | null;
  /** Quale contenitore si e' riavviato, quante volte e perche'. Il conteggio
   *  da solo non e' azionabile: «3» manda a cercare, «app OOMKilled x3» dice
   *  gia' che fare. */
  restart_details: RestartDetail[];
  memory_pct: number | null;
  cert_days: number | null;
  /** Null when nobody scrapes argocd-metrics: "non monitorato" is honest, a
   *  fabricated sync status is not. */
  argocd: { sync: string; health: string } | null;
  components: InfraComponent[];
};

export async function fetchInfraHealth(signal?: AbortSignal): Promise<InfraHealth> {
  const r = await fetch("/api/platform/infra", { credentials: "include", signal });
  if (!r.ok) throw new Error(`infra ${r.status}`);
  return r.json();
}

/** Una fonte NON sana che alimenta un tipo di dato.
 *
 * ⚠️ Nessun campo per il motivo dell'errore, e non e una dimenticanza del
 * client: il backend non lo manda. `last_failure_reason` e una stringa grezza
 * dell'upstream, non redatta, e fra quelle misurate c'e una URL che puo
 * portare un token in query string. Sulla pagina Diagnostica ha senso; su una
 * scheda di prodotto sarebbe uno stack trace con dentro un rischio di
 * credenziale, e il modo piu solido di non farlo uscire e non avere il campo.
 *
 * ⚠️ `unavailable` non compare mai qui: e plan-gated, cioe un fatto di
 * configurazione permanente, e questa lista e fatta di incidenti. La
 * distinzione e gia quella di `DataSourcesCard`. */
export type DegradedSource = {
  source: string;
  label: string;
  /** Cambia cosa il lettore deve concludere: una primaria giu spiega
   *  un'assenza, una riserva giu al piu un impoverimento. */
  role: "primary" | "fallback" | "scheduled" | string;
  health: "degraded" | "failing" | "stale" | string;
};

/** Le fonti non sane che alimentano `op` (news, fundamentals, live_quote…).
 *
 * Un `op` sconosciuto torna 422 e non una lista vuota: vuota significa «tutto
 * sano», quindi un refuso renderebbe una scheda muta per sempre. */
export async function fetchDegradedSources(
  op: string,
  signal?: AbortSignal,
): Promise<DegradedSource[]> {
  const r = await fetch(`/api/platform/source-health?op=${encodeURIComponent(op)}`, {
    credentials: "include",
    signal,
  });
  if (!r.ok) throw new Error(`source-health ${r.status}`);
  return r.json();
}
