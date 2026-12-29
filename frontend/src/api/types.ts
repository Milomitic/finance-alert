export interface Me {
  username: string;
}

export interface Stock {
  id: number;
  ticker: string;
  exchange: string;
  name: string;
  sector: string | null;
  industry: string | null;
  country: string | null;
  currency: string | null;
  /** Nella valuta di QUOTAZIONE: yfinance restituisce `marketCap` denominato
   *  nella valuta di scambio. La cifra resta nativa a schermo, coerente con il
   *  prezzo sulla stessa riga. */
  market_cap: number | null;
  /** La stessa capitalizzazione in dollari — il valore su cui il SERVER ordina.
   *
   *  ⚠️ Ordinare sulla cifra nativa non e un'etichetta sbagliata su una
   *  classifica giusta: misurato in produzione l'11 settembre 2026 su 984
   *  titoli, la top 10 nativa e quella convertita non hanno un titolo in
   *  comune — la prima e fatta di dieci nomi coreani, perche una cifra in KRW
   *  e circa 1300 volte piu grande.
   *
   *  null = valuta mancante o non convertibile, mai parita: quelle righe
   *  finiscono in fondo in entrambi i versi dell'ordinamento. */
  market_cap_usd?: number | null;
  /** "equity" | "etf" — ETF/ETN rows carry no fundamental Qualità score
   *  (excluded by design); the screener badges them. Optional for
   *  back-compat with cached pre-field responses. */
  instrument_type?: "equity" | "etf";
  /** Funds that carry this stock among their LARGEST positions — the reverse
   *  of the ETF-components view, built from the same 25-holding cache. It is
   *  NOT full membership: SPY has 503 constituents and only its top 25 are
   *  known here, so an empty list means "not a top holding", never "not in
   *  any fund". The chip wording has to carry that. Optional for back-compat
   *  with cached pre-field responses. */
  in_etfs?: string[];
  /** Indici di cui il titolo fa parte. A differenza di `in_etfs` questo e'
   *  COMPLETO — il catalogo tiene tutti i costituenti che ingerisce — quindi
   *  l'assenza di un codice significa davvero "non e' in quell'indice".
   *  Opzionale per retrocompatibilita' con risposte in cache precedenti. */
  in_indices?: IndexOption[];
  /** Quanti fondi tracciati (13F / superinvestor) lo detengono nell'ultima
   *  dichiarazione. Solo sulle rotte del singolo titolo; null altrove. */
  fondi_detentori?: number | null;
}

/** A row in the screener result. Stock anagrafica plus a join to the
 *  composite score (when computed). Score is null for stocks the score
 *  service hasn't yet processed — the table renders "—" for those. */
export interface StockSearchItem {
  stock: Stock;
  score: {
    composite: number | null;
    risk_tier: "conservative" | "moderate" | "aggressive" | null;
    profitability: number | null;
    sustainability: number | null;
    growth: number | null;
    value: number | null;
    /* No momentum field: the FUNDAMENTAL momentum pillar was dropped from
     * the composite and the API no longer serializes it (it was always
     * null). Price-action momentum lives on `technical.momentum` (the
     * "T-Mom" screener column) instead. */
    sentiment: number | null;
    /** Trend: Δ del composite vs lo snapshot score_history (lens qualita)
     *  più recente di almeno 7 giorni fa. Null con storia insufficiente.
     *  Optional per back-compat con risposte cached pre-campo. */
    composite_delta_7d?: number | null;
  };
  technical: {
    composite: number | null;
    trend: number | null;
    momentum: number | null;
    structure: number | null;
    volume: number | null;
    rel_strength: number | null;
    signals: number | null;
    posture: string | null;
  };
  /** EOD per-stock metrics joined from `stock_metrics` (as of the last
   *  scan). Powers the table's RSI / Δ% / Vol× columns and the price/volume
   *  + technical filters. Optional for back-compat with pre-Phase-A
   *  responses; every field is null when the stock lacks enough bars. */
  metrics?: {
    last_close: number | null;
    change_pct: number | null;
    ema50: number | null;
    ema200: number | null;
    rsi14: number | null;
    high_252: number | null;
    low_252: number | null;
    vol_ratio: number | null;
    /** Raw volume pair behind vol_ratio: today's share count + 20-bar
     *  average. Optional for back-compat with cached pre-field responses. */
    vol_today?: number | null;
    vol_avg_20?: number | null;
  } | null;
}

export interface StockSearch {
  items: StockSearchItem[];
  total: number;
  has_more: boolean;
  /** As-of (ISO, UTC) of the last stock_metrics refresh — one value for the
   *  whole table. Null when no scan has persisted metrics yet. */
  metrics_computed_at?: string | null;
}

export interface IndexOption {
  code: string;
  name: string;
}

export interface FilterOptions {
  exchanges: string[];
  sectors: string[];
  industries: string[];
  countries: string[];
  indices: IndexOption[];
}

export interface IndexStatus {
  index_code: string;
  last_started_at: string | null;
  last_completed_at: string | null;
  last_status: string | null;
  stocks_added: number | null;
  stocks_updated: number | null;
  stocks_removed: number | null;
  error_message: string | null;
}

export interface CatalogStatus {
  indices: IndexStatus[];
}

/** Signal-engine alerts use the "signal:<detector-name>" convention for
 *  rule_kind (e.g. "signal:volume_breakout").
 *
 *  This used to add "…they have rule_id === null", and `Alert` declared
 *  `rule_id: number | null` as REQUIRED. `AlertOut` in the backend has no such
 *  field and never did — it survives there only as a comment on the model —
 *  so the value was `undefined` at runtime while the type promised otherwise,
 *  and the `=== null` check the sentence invited would have been silently
 *  false. Nothing read it; two test fixtures set it purely to satisfy the
 *  phantom. Removed 2026-09-07. */
export type SignalKind = `signal:${string}`;

/** Un titolo contato in `same_day_same_tone`. Una riga per titolo. */
export interface AlertPeer {
  alert_id: number;
  stock_id: number;
  ticker: string;
  name: string | null;
  sector: string | null;
}

/** La gara stop-contro-target di un segnale (`plan_outcomes`).
 *
 * ⚠️ Le tre date delle gambe sono GREZZE: l'ordine si deduce, e «stop il 5,
 * target il 18» dice due cose — il trade e' andato a -1R, e quello stop era
 * troppo stretto. Nessun booleano precalcolato, perche' una conclusione
 * congelata qui vivrebbe in due posti il giorno che qualcuno la affina.
 * I lettori sono in `lib/planOutcome.ts`. */
export interface PlanBrief {
  peak_fraction?: number | null;
  peak_date?: string | null;
  close_fraction?: number | null;
  /** tp1 | stop | ambigua | scaduto */
  esito: string;
  resolved_date: string;
  /** La barra da cui parte la gara: la PRIMA emissione dell'alert. */
  entry_date: string;
  entry: number;
  stop: number;
  tp1: number;
  tp2: number | null;
  /** La distanza di rischio in prezzo: 1R. */
  r: number;
  r_multiple: number;
  bars_to_outcome: number;
  horizon_days: number;
  mae_r: number;
  mfe_r: number;
  tp2_reached: boolean;
  stop_hit_date: string | null;
  tp1_hit_date: string | null;
  tp2_hit_date: string | null;
}

export interface AlertConflitto {
  alert_id: number;
  signal_name: string | null;
  tone: string;
}

export interface Alert {
  id: number;
  /** «posizione» o «preferito» se il titolo conta per chi usa l'app (FA-113);
   *  null per il resto del catalogo. Assente sulle risposte piu' vecchie. */
  rilevanza?: "posizione" | "preferito" | null;
  /** ISO date (YYYY-MM-DD) of the market-data bar where the rule's
   *  condition matched. May differ from `triggered_at` (the wall-clock
   *  moment the row was created): a scan run on Monday morning may detect
   *  a signal whose underlying bar closed Friday. NULL only for legacy
   *  rows from before this column existed. */
  signal_date?: string | null;
  rule_kind: SignalKind | string | null;
  stock_id: number;
  ticker: string | null;
  name: string | null;
  /** ⚠️ L'istante dell'ULTIMA revisione, non della rilevazione. Finché il
   *  segnale persiste, ogni scansione riscrive questo campo: misurato in
   *  produzione, 73% degli alert ha una prima emissione anteriore e uno conta
   *  103 revisioni. Per datare la rilevazione si usa
   *  `lib/alertDates.detectionInstant`, che legge `snapshot.first_emitted_at`. */
  triggered_at: string;
  /** Valuta di quotazione del titolo, grezza (`GBp` compreso: l'etichetta la
   *  normalizza `displayCurrency`). null = sconosciuta, mai dollari per
   *  difetto — 2.669 segnali su 8.905 sono su titoli non quotati in dollari. */
  currency?: string | null;
  trigger_price: number;
  snapshot: Record<string, unknown>;
  read_at: string | null;
  archived_at: string | null;
  /** Quanti ALTRI titoli hanno fatto scattare lo stesso detector lo stesso
   *  giorno NELLA STESSA DIREZIONE, quanti di quelli condividono il settore, e
   *  quanti lo hanno fatto nella direzione opposta. Contesto, MAI conferma: la
   *  coincidenza di segnali e' risultata nulla in due studi indipendenti. Null
   *  per gli alert senza `signal_date` o senza tono.
   *
   *  ⚠️ FA-064. Erano `same_day_others`/`same_day_sector` e sommavano i due
   *  versi: in produzione il conteggio di 7.088 alert su 8.397 includeva titoli
   *  scattati al contrario. I nomi sono cambiati col significato, cosi' un
   *  bundle vecchio in cache legge `undefined` e non mostra niente invece di
   *  un numero che ora vuol dire altro. */
  same_day_same_tone?: number | null;
  same_day_same_tone_sector?: number | null;
  same_day_opposite_tone?: number | null;
  /** Un alert di verso OPPOSTO sullo stesso titolo, nato entro un giorno
   *  (FA-151). Contesto: i due restano, e il motore li misura separati. */
  in_conflitto_con?: AlertConflitto | null;
  /** L'esito del PIANO: quale fra stop e target e' stato toccato per primo.
   *
   *  ⚠️ Una domanda DIVERSA da `outcome_*` qui sotto, non la stessa misurata
   *  meglio — «il piano si sarebbe chiuso in guadagno?» contro «la direzione
   *  ha pagato a orizzonte fisso?». Un segnale puo' prendere il target in tre
   *  sedute e finire l'orizzonte sotto il prezzo d'ingresso: il primo lo
   *  chiama «mancato», il secondo «target», e sono entrambi veri.
   *
   *  `null` e' il caso ordinario: o il detector non ha emesso un livello di
   *  invalidazione (sei su diciassette non lo facevano), o la gara non si e'
   *  ancora chiusa. */
  plan?: PlanBrief | null;
  /** Realized outcome from the signal_outcomes warehouse (LEFT JOIN on
   *  alert_id). All four are null while the signal's forward horizon hasn't
   *  elapsed yet — the UI shows "in maturazione" for a signal alert that has
   *  a signal_date but no outcome — and for legacy/price alerts. */
  outcome_hit?: boolean | null;
  /** La chiusura del giorno in cui il segnale e' comparso, da cui il rendimento
   *  e' misurato. Non e' `trigger_price`, che si sposta a ogni revisione. Puo'
   *  differire dal primo prezzo se il segnale e' comparso prima della chiusura
   *  di quel giorno, se i mercati erano chiusi o se le barre sono state corrette
   *  dopo (FA-069). */
  outcome_entry_close?: number | null;
  /** Forward return over `outcome_horizon_days` trading days, as a FRACTION
   *  (0.0235 = +2.35%). Rounded to 4 decimals by the backend. */
  outcome_fwd_return?: number | null;
  outcome_horizon_days?: number | null;
  /** Tone-signed market-neutral excess vs the universe mean over the same
   *  horizon. Null when no universe benchmark was available at maturation. */
  outcome_mkt_excess?: number | null;
  /** La serie prezzi del titolo non avanza piu': il catalogo ha smesso di
   *  ricevere barre per questo simbolo (`ohlcv_nodata_streak` oltre la soglia
   *  di quarantena). Un alert senza esito su un titolo cosi' NON sta
   *  aspettando l'orizzonte — non lo raggiungera' mai.
   *
   *  Misurato in produzione il 2026-09-14: 12 titoli su 1.010, che reggono 48
   *  alert senza esito. Fino a quel giorno la UI li chiamava tutti «in
   *  maturazione». */
  series_stalled?: boolean;
  /** L'ultima barra che il titolo ha prodotto (ISO YYYY-MM-DD), presente solo
   *  quando `series_stalled`. ⚠️ Va MOSTRATA accanto allo stato: «non
   *  maturera'» e' una conclusione, «ultima barra il 10 luglio» e' un fatto
   *  che chi legge puo' controllare. */
  series_last_bar?: string | null;
  /** Il setup che si e' convertito in questo segnale, se ce n'e' uno (FA-066).
   *  Null e' il caso comune, non un dato mancante: la maggior parte dei segnali
   *  scatta senza essere stata preceduta da un setup. */
  setup_origin?: {
    setup_id: number;
    detector: string;
    first_seen_at: string;
    /** Giorni fra primo avvistamento e segnale; null sugli episodi vecchi. */
    lead_days: number | null;
    /** La barra dell'evento che ha convertito il setup; puo' precedere la
     *  data che il segnale mostra oggi. Null dove non fu registrata. */
    converted_signal_date?: string | null;
  } | null;
  /** Next earnings date (ISO YYYY-MM-DD) from the fundamentals cache —
   *  cache-only read on the backend, null when the cache is cold. Drives the
   *  amber "Earnings tra N gg" risk badge when it falls inside the signal's
   *  horizon. */
  next_earnings_date?: string | null;
}

export interface SignalChainStep {
  date: string;
  label: string;
  detail?: string;
  /** Present only on the non-technical (fundamental) leg of a hybrid signal.
   *  Values: "earnings" | "analyst" | "insider". Technical legs omit this key. */
  source?: string;
  /** "confirmation" for co-temporal reinforcing steps appended by chain
   *  enrichment (EMA reject, RSI rollover, volume, MACD cross, …). The primary
   *  cause steps omit this key. */
  kind?: string;
}

export interface SignalLevel { label: string; price: number; kind: string; }
export interface SignalPoint { date: string; price: number; }

export interface SignalSnapshot {
  tone: "bull" | "bear";
  /** Pattern STRENGTH (0..100) → rendered as "Forza" in the signal's tone
   *  color. First-class metric since the two-score split; always emitted by
   *  the backend (legacy alerts were backfilled). Optional on the type only
   *  for defensive parsing of malformed snapshots. */
  strength?: number;
  /** Empirical historical hit-rate (0..100) → rendered as "Probabilità" in a
   *  neutral/info treatment. Always emitted by the backend (legacy alerts were
   *  backfilled); UI shows "n/d" only if it's truly absent. Optional on the
   *  type only for defensive parsing. */
  probability?: number;
  chain: SignalChainStep[];
  factors?: Record<string, number>;
  invalidation?: { level?: number; reason?: string } | null;
  sources?: string[];
  annotations?: { levels: SignalLevel[]; points: SignalPoint[] };
  /** ATR at the signal bar (absolute price units). Anchors the Trade
   *  Playbook stop floor + target cap to volatility. Null on legacy alerts
   *  produced before ATR was added to the snapshot. */
  atr?: number | null;
  /** Signal time-horizon, classified at scan time (shared source of truth
   *  with the backend confluence + calibration services). Absent on legacy
   *  alerts -> the playbook recomputes it locally. */
  horizon?: "short" | "medium" | "long";
  /** L'istante della PRIMA emissione, fissato alla creazione e mai
   *  sovrascritto. ⚠️ È la rilevazione VERA: `triggered_at` sulla riga avanza
   *  a ogni revisione. Vedi `lib/alertDates.detectionInstant`. */
  first_emitted_at?: string;
  /** Il prezzo a quella prima emissione, fissato insieme all'istante.
   *  ⚠️ `trigger_price` sulla riga avanza con le revisioni: misurato in
   *  produzione, nel 18% dei casi dista oltre il 2% dalla chiusura della barra
   *  del segnale. Vedi `lib/alertEntry.entryPrice`. */
  first_price?: number;
  /** ATR, invalidazione e orizzonte FISSATI alla prima emissione: gli altri
   *  ingressi del piano, che senza questi verrebbero dall'ultima revisione.
   *  Vedi `lib/tradePlaybook.ingressiDelPiano`. */
  first_atr?: number;
  first_invalidation?: { level?: number; reason?: string } | null;
  first_horizon?: string;
  amended_at?: string;
  amend_count?: number;
}

export interface AlertList {
  items: Alert[];
  total: number;
  has_more: boolean;
}

export interface DigestResult {
  sent: boolean;
  alerts_count: number;
  reason: string | null;
}

export type ScanStatus = "running" | "success" | "failed";
export type ScanTrigger = "cron" | "manual";
/** Backend emits one of these strings on the `phase` field while a job
 *  is running. Sub-phases are colon-delimited ("fetching:backfill") —
 *  the union below enumerates every value currently emitted but the type
 *  is `string` at runtime so the UI parses prefix-before-`:` when adding
 *  new sub-phases doesn't require a frontend redeploy in lockstep.
 *
 *  Bare values ("fetching", "evaluating") are kept for back-compat with
 *  rows written before sub-phases existed. */
export type ScanPhase =
  | "fetching"
  | "fetching:planning"
  | "fetching:backfill"
  | "fetching:incremental"
  | "evaluating"
  | "evaluating:loading_rules"
  | "evaluating:scoring"
  | "evaluating:persisting"
  | "sector_stats"
  | "scoring";

export interface ScanStatusInfo {
  is_running: boolean;
  last_run_id: number | null;
  trigger: ScanTrigger | null;
  status: ScanStatus | null;
  phase: ScanPhase | null;
  started_at: string | null;
  completed_at: string | null;
  /** Last time the worker reported progress (heartbeat). NULL only for runs
   *  created before the heartbeat column was added. UI uses this to detect
   *  stuck/orphan scans without trusting the wall clock. */
  last_progress_at: string | null;
  progress_done: number;
  progress_total: number;
  stocks_scanned: number | null;
  stocks_skipped: number | null;
  alerts_fired: number | null;
  /** "What we're touching right now" — a ticker, optionally annotated
   *  ("AAPL · chunk 3/12"). NULL when the phase has no per-item focus
   *  (start/end bookends, or terminal states). Rendered as a small chip
   *  under the phase label in RunProgressToast. */
  current_target: string | null;
  error_message: string | null;
  /** True when status === 'running' but no heartbeat for >2 min. The UI shows
   *  a "Bloccato — clicca Termina" warning + Stop CTA when this is set. */
  is_stale: boolean;
  /** Computed by backend so client clocks don't drift. Used to cap the
   *  displayed running-duration when the worker is stuck (otherwise the
   *  counter would grow forever). */
  seconds_since_last_progress: number | null;
}

export interface ScanStopResultInfo {
  stopped_run_id: number | null;
  was_running: boolean;
  was_stale: boolean;
  message: string;
}

export interface KpiSummary {
  alerts_last_24h: number;
  alerts_prev_24h: number;
  stocks_monitored: number;
  indices_count: number;
  last_scan: ScanStatusInfo | null;
  next_scan_at: string | null;
  next_digest_at: string | null;
}

export interface AlertsByDayPoint {
  date: string; // ISO date "YYYY-MM-DD"
  count: number;
  by_kind: Record<string, number>;
}

export interface TopStock {
  stock_id: number;
  ticker: string;
  name: string | null;
  alert_count: number;
  top_kind: string | null;
}

export interface AlertsByIndexPoint {
  index_code: string;
  index_name: string;
  alert_count: number;
}

export interface SystemStatus {
  scheduler_running: boolean;
  scan_alerts_next_run: string | null;
  send_digest_next_run: string | null;
  refresh_catalog_next_run: string | null;
  telegram_configured: boolean;
  last_digest_sent_at: string | null;
}

export interface DashboardSummary {
  kpis: KpiSummary;
  alerts_by_day: AlertsByDayPoint[];
  top_stocks_30d: TopStock[];
  alerts_by_index_30d: AlertsByIndexPoint[];
  recent_alerts: Alert[];
  system_status: SystemStatus;
}

// === Fase 3A-bis: Market Dashboard ===

export interface MarketGlobal {
  stocks_total: number;
  stocks_with_data: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  avg_change_pct: number;
  pct_above_ema200: number;
  pct_above_ema50: number;
  rsi_oversold_count: number;
  rsi_overbought_count: number;
  near_52w_high_count: number;
  near_52w_low_count: number;
  mood: "bullish" | "neutral" | "bearish";
}

export interface IndexBreadth {
  code: string;
  name: string;
  n: number;
  pct_above_ema200: number | null;
  pct_above_ema50: number | null;
  rsi_oversold_count: number;
  rsi_overbought_count: number;
  avg_change_pct: number | null;
  total_market_cap?: number | null;
  advancers: number;
  decliners: number;
  new_52w_highs: number;
  new_52w_lows: number;
  volume_spikes_count: number;
  /** Chi tira e chi frena QUESTO indice: fino a tre per lato, gia' ordinate
   *  (il migliore e il peggiore per primi).
   *
   *  ⚠️ Perimetro INDICE, non catalogo: i Top movers del cruscotto ordinano
   *  tutto, e li' i primi posti sono quasi sempre micro-cap ed ETF a leva,
   *  che non dicono niente su come sta andando l'S&P 500.
   *
   *  Vuote quando nessun titolo si e' mosso in quel verso — il backend non le
   *  riempie col meno peggio, perche' una colonna «su» piena di ribassi
   *  direbbe il contrario di cio' che e' successo. Opzionali: un'istantanea
   *  salvata prima di questo campo non le ha. */
  top_gainers?: IndexMover[];
  top_losers?: IndexMover[];
}

export interface IndexMover {
  ticker: string;
  name: string;
  change_pct: number;
}

export interface RsiDistribution {
  all: number[];
  by_index: Record<string, number[]>;
}

export interface SectorBreadth {
  sector: string;
  n_stocks: number;
  avg_change_pct: number;
  pct_above_ema200: number;
}

export interface Mover {
  ticker: string;
  name: string;
  index: string | null;
  sector: string | null;
  change_pct: number | null;
  change_pct_5d?: number | null;
  change_pct_20d?: number | null;
  last_close: number;
  prev_close: number | null;
  sparkline?: number[];  // last ~30 close prices for the row's faded background trend
  /** Absolute share count traded today. Used by the "Top movers" card
   *  to surface volume next to the % change. Optional — older snapshot
   *  payloads predate this field. */
  vol_today?: number | null;
  /** vol_today / vol_avg_20 — multiplier vs the 20-day average. Tells
   *  the reader whether today's volume is unusual. Same value as on
   *  `VolumeSpike` / `TopVolume`. Optional. */
  vol_ratio?: number | null;
  /** Cumulative share volume over the window (SUM of daily volumes) —
   *  shown in the 1S (5d) / 1M (20d) movers tabs where "today's volume"
   *  is meaningless. Optional — older snapshots predate these. */
  vol_5d?: number | null;
  vol_20d?: number | null;
  /** USD notional turnover (vol_today × USD price). Powers the volume
   *  card's "Controvalore" view. Optional — older snapshots lack it. */
  dollar_volume?: number | null;
  /** Latest persisted composite score (0-100). Optional — null when
   *  the score service hasn't yet processed the stock. */
  composite?: number | null;
  /** Listing exchange (NASDAQ / NYSE / HKEX / ...). The movers card scopes
   *  the intraday volume projection to US-session exchanges only. */
  exchange?: string | null;
  /** Quando e' stato letto `vol_today`, se NON e' l'ora dell'istantanea di
   *  mercato: le righe del giro live lo portano, perche' il loro volume e'
   *  della sessione in corso e va proiettato a quell'istante. */
  vol_as_of?: string | null;
  /** Valuta di quotazione nell'unita' maggiore (C-20); null = sconosciuta,
   *  e allora il prezzo si mostra senza simbolo. */
  currency?: string | null;
}

export interface VolumeSpike extends Mover {
  vol_ratio: number;
}

export interface TopVolume extends Mover {
  /** Absolute share count traded today (raw count, not millions). */
  vol_today: number;
  /** vol_today / vol_avg_20 — kept alongside the absolute count so the
   *  card can show both "X shares" + "Y× normal" context. */
  vol_ratio?: number | null;
  /** Latest persisted composite score (0-100) — None when not yet
   *  recomputed for the stock. Surfaced as the right-most chip on the
   *  dashboard's "Volumi maggiori" row. */
  composite?: number | null;
}

export interface MoversBlock {
  gainers: Mover[];
  losers: Mover[];
  gainers_5d?: Mover[];
  losers_5d?: Mover[];
  gainers_20d?: Mover[];
  losers_20d?: Mover[];
  volume_spikes: VolumeSpike[];
  /** Optional — older market_snapshot rows didn't include this list.
   *  Falls back to empty when missing. */
  top_volume?: TopVolume[];
  /** Same rows as top_volume but ranked by USD notional turnover. The
   *  volume card toggles between share-count and this. Optional. */
  top_dollar_volume?: TopVolume[];
  new_52w_high: Mover[];
  new_52w_low: Mover[];
  /** Leveraged-bull ETFs (SOXL/TNA…) + highest-volatility names. Folded
   *  into the Top-movers card's 15s live-polling + intraday display
   *  pools so these high-beta names surface intraday. Optional — older
   *  snapshots predate it. */
  high_beta?: Mover[];
}

export interface TreemapLeaf {
  ticker: string;
  index: string | null;
  sector: string | null;
  market_cap: number;
  change_pct: number;
  /** Listing-currency last close. Null when the snapshot is from an
   *  older schema version (pre-Phase 3D). */
  last_close?: number | null;
  /** ISO-3 currency, e.g. "USD"/"EUR"/"HKD". Used by the screener's
   *  Prezzo column to format the close with the right symbol. */
  currency?: string | null;
  /** Volume on the day the snapshot was taken. */
  vol_today?: number | null;
}

export interface MarketSummary {
  available: boolean;
  is_stale: boolean;
  reason?: string | null;
  computed_at?: string | null;
  scan_run_id?: number | null;
  global?: MarketGlobal;
  by_index?: IndexBreadth[];
  rsi_distribution?: RsiDistribution;
  sectors?: SectorBreadth[];
  movers?: MoversBlock;
  treemap?: TreemapLeaf[];
}

// === Fase 3B: Stock Detail ===

export interface OhlcvBar {
  date: string;     // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface IndicatorPoint {
  date: string;
  value: number | null;
}

/** Actual periods used to compute the indicator series for the requested
 *  range. The series-key names (ema20/ema50/ema200, rsi14) are SLOT names —
 *  the real periods adapt per range. The UI reads this to label toggles
 *  with the actual values used (e.g. "SMA 10" on a 1m chart). */
export interface IndicatorPeriods {
  ema_fast: number;
  ema_mid: number;
  ema_slow: number;
  rsi: number;
  bb_period: number;
  bb_k: number;
  macd_fast: number;
  macd_slow: number;
  macd_signal: number;
}

export interface IndicatorSeries {
  ema20?: IndicatorPoint[];
  ema50: IndicatorPoint[];
  ema200: IndicatorPoint[];
  rsi14: IndicatorPoint[];
  bb_upper?: IndicatorPoint[];
  bb_middle?: IndicatorPoint[];
  bb_lower?: IndicatorPoint[];
  macd_line?: IndicatorPoint[];
  macd_signal?: IndicatorPoint[];
  macd_hist?: IndicatorPoint[];
  /** Optional for back-compat with older API responses; new responses always
   *  include it. UI falls back to default labels when missing. */
  periods?: IndicatorPeriods;
}

export interface StockKpis {
  last_close: number | null;
  prev_close: number | null;
  change_pct: number | null;
  high_52w: number | null;
  low_52w: number | null;
  vol_avg_20: number | null;
  vol_today: number | null;
  vol_ratio: number | null;
}

export interface EffectiveRule {
  kind: string;
  enabled: boolean;
  params: Record<string, unknown>;
  /** Always "tier1" after watchlists were removed. Field kept for
   *  forward-compat with any new override mechanism. */
  source: "tier1";
}

export interface StockDetail {
  stock: Stock;
  ohlcv: OhlcvBar[];
  indicators: IndicatorSeries;
  kpis: StockKpis;
  effective_rules: EffectiveRule[];
  alerts_history: Alert[];
  /** IANA timezone of the listing exchange — the chart renders intraday axes
   *  in this zone. Optional for back-compat with cached payloads (→ "UTC"). */
  exchange_tz?: string;
  /** Negoziabile su eToro (FA-126). */
  su_etoro?: boolean;
}

export interface StockNewsItem {
  title: string;
  link: string;
  publisher: string;
  published_at: string | null;
  /** Server-classified headline sentiment via the finance-keyword
   *  scorer in `backend/app/services/news_sentiment.py`. The
   *  classifier biases toward "neutral" — only emits "bullish" /
   *  "bearish" when there's a decisive signal in the title. Defaults
   *  to "neutral" for cached pre-sentiment items so the field is
   *  always present on read. */
  sentiment?: "bullish" | "neutral" | "bearish";
}

export interface StockNews {
  items: StockNewsItem[];
  /** Epoch-seconds timestamp of the upstream fetch (true data age). Null when
   *  the items were never persisted to the L2 cache. Feeds the "aggiornato …"
   *  label. */
  fetched_at?: number | null;
}

export interface PriceAlert {
  id: number;
  stock_id: number;
  target_price: number;
  direction: "above" | "below";
  enabled: boolean;
  note: string | null;
  triggered_at: string | null;
  created_at: string;
}

export interface PriceAlertCreate {
  target_price: number;
  direction: "above" | "below";
  note?: string | null;
}

export interface PriceAlertUpdate {
  enabled?: boolean;
  target_price?: number;
  direction?: "above" | "below";
  note?: string | null;
}

/** Tracked trade (B3-6): a playbook entry persisted as a position with
 *  read-time P&L. `last_price`/`unrealized_*` are filled only for OPEN
 *  positions (`price_source`: "live" quote or "eod" stored-close fallback);
 *  `realized_*` only for CLOSED ones. The `_abs` figures are null for
 *  notional-only positions (no `size`). */
export interface Position {
  id: number;
  stock_id: number;
  ticker: string;
  name: string | null;
  alert_id: number | null;
  side: "long" | "short";
  entry_price: number;
  stop_price: number | null;
  target_price: number | null;
  size: number | null;
  opened_at: string;
  closed_at: string | null;
  exit_price: number | null;
  exit_reason: "stop" | "target" | "manual" | null;
  notes: string | null;
  last_price: number | null;
  price_source: "live" | "eod" | null;
  unrealized_pct: number | null;
  unrealized_abs: number | null;
  realized_pct: number | null;
  realized_abs: number | null;
  /** Native currency (= the stock's), and the abs P&L + cost basis converted
   *  to USD so the portfolio rollup can sum across currencies. */
  currency: string | null;
  unrealized_usd: number | null;
  realized_usd: number | null;
  cost_usd: number | null;
  /** Prossima trimestrale, solo per le aperte e solo dalla cache del server;
   *  null se sconosciuta. */
  next_earnings_date?: string | null;
}

export interface PositionCreate {
  ticker: string;
  side?: "long" | "short";
  /** Omit to let the backend default to the live/last price. */
  entry_price?: number | null;
  stop_price?: number | null;
  target_price?: number | null;
  /** Share count; omit for notional-only tracking (P&L in % only). */
  size?: number | null;
  alert_id?: number | null;
  notes?: string | null;
}

export interface PositionUpdate {
  /** true → close manually (exit_price defaults to the live/last price). */
  close?: boolean;
  exit_price?: number | null;
  stop_price?: number | null;
  target_price?: number | null;
  notes?: string | null;
}

export type SpotlightCardType = "top_gainer" | "top_loser" | "most_alerted_7d" | "vol_spike";

export interface SpotlightCard {
  type: SpotlightCardType;
  ticker: string;
  last_close: number | null;
  sparkline: number[];
  change_pct?: number | null;
  vol_ratio?: number | null;
  alerts_count?: number | null;
}

export interface SpotlightSummary {
  cards: SpotlightCard[];
}


export interface FundamentalsAnnual {
  fiscal_year_end: string;
  revenue: number | null;
  net_income: number | null;
  eps: number | null;
}

export interface FundamentalsQuarterly {
  fiscal_quarter_end: string;
  revenue: number | null;
  eps: number | null;
}

export interface FundamentalsEarnings {
  date: string;
  eps_estimate: number | null;
  eps_reported: number | null;
  surprise_pct: number | null;
  revenue_estimate?: number | null;
  revenue_reported?: number | null;
}

export interface MicroData {
  // Valuation multiples
  trailing_pe: number | null;
  forward_pe: number | null;
  peg_ratio: number | null;
  trailing_peg_ratio?: number | null;
  price_to_book: number | null;
  price_to_sales: number | null;
  enterprise_to_ebitda: number | null;
  enterprise_to_revenue?: number | null;
  enterprise_value: number | null;
  book_value: number | null;
  price_eps_current_year?: number | null;
  // Profitability / margins
  return_on_equity: number | null;
  return_on_assets: number | null;
  profit_margins: number | null;
  operating_margins: number | null;
  gross_margins: number | null;
  ebitda_margins?: number | null;
  ebitda?: number | null;
  gross_profits?: number | null;
  net_income_to_common?: number | null;
  // Earnings / EPS
  eps_trailing?: number | null;
  eps_forward?: number | null;
  eps_current_year?: number | null;
  earnings_quarterly_growth?: number | null;
  // Revenue
  total_revenue?: number | null;
  revenue_per_share?: number | null;
  // Leverage / liquidity
  debt_to_equity: number | null;
  current_ratio: number | null;
  quick_ratio: number | null;
  total_cash?: number | null;
  total_cash_per_share?: number | null;
  total_debt?: number | null;
  // Cash flow
  free_cashflow: number | null;
  operating_cashflow: number | null;
  // Growth
  revenue_growth: number | null;
  earnings_growth: number | null;
  revenue_quarterly_growth?: number | null;
  earnings_growth_5y?: number | null;
  revenue_growth_5y?: number | null;
  // Dividend
  dividend_rate?: number | null;
  dividend_yield: number | null;
  five_year_avg_dividend_yield?: number | null;
  trailing_annual_dividend_rate?: number | null;
  trailing_annual_dividend_yield?: number | null;
  payout_ratio: number | null;
  // Beta / risk
  beta: number | null;
  // Shares / float / short interest
  shares_outstanding?: number | null;
  float_shares?: number | null;
  shares_short?: number | null;
  short_ratio?: number | null;
  short_percent_of_float?: number | null;
  // Holdings
  held_percent_insiders: number | null;
  held_percent_institutions: number | null;
  // Analyst aggregate
  recommendation_mean?: number | null;
  number_of_analyst_opinions?: number | null;
  // Performance vs market
  fifty_two_week_change: number | null;
  sp500_fifty_two_week_change: number | null;
  // Governance / risk scores (Yahoo's 1-10)
  audit_risk?: number | null;
  board_risk?: number | null;
  compensation_risk?: number | null;
  share_holder_rights_risk?: number | null;
  overall_risk?: number | null;
}

export interface InsiderTransaction {
  insider: string;
  position: string;
  transaction: string;
  date: string;
  shares: number | null;
  value: number | null;
}

export interface AnalystRating {
  period: string;
  strong_buy: number;
  buy: number;
  hold: number;
  sell: number;
  strong_sell: number;
}

export interface AnalystPriceTarget {
  /** Base dell'upside: ultima chiusura memorizzata (come la card Stock Score),
   *  o il prezzo di yfinance per un titolo senza barre. */
  current: number | null;
  /** Data ISO di quella chiusura; null quando la base e' quella di yfinance. */
  current_as_of?: string | null;
  low: number | null;
  mean: number | null;
  median: number | null;
  high: number | null;
}

export interface AnalystAction {
  date: string;
  firm: string;
  to_grade: string;
  from_grade: string;
  /** Rating-grade movement code: "main" | "up" | "down" | "init" | "reit" | other. */
  action: string;
  /** Per-analyst price target the firm assigned in this action.
   *  Optional — present only when yfinance exposes the price-target columns
   *  (recent versions). Older API responses leave it null and the UI
   *  shows a placeholder. */
  current_price_target?: number | null;
  /** Same firm's previous target. Pair with `current_price_target` to
   *  show "Raises 287→296" instead of just "Raises to 296". */
  prior_price_target?: number | null;
  /** Yahoo's labeled change: "Raises" | "Lowers" | "Maintains" | "Initiates".
   *  Distinct from `action` — a Maintain on the rating can pair with a
   *  target raise/lower. */
  price_target_action?: string | null;
  /** True when this row was extracted from a news headline (regex parse)
   *  rather than yfinance's structured upgrades_downgrades table. Drives
   *  the "from news" badge + click-through link in the UI. */
  from_news?: boolean;
  /** When `from_news`, the article URL the user clicks through to. */
  source_link?: string | null;
  /** When `from_news`, the original headline (rendered as hover-title). */
  source_title?: string | null;
}

/** Identity / "anagrafica" data extracted from yfinance Ticker.info.
 *  All fields optional — the UI gracefully hides what's missing rather
 *  than rendering placeholder rows. Returned on the new
 *  CompanyOverviewCard. */
export interface CompanyProfile {
  long_business_summary: string | null;
  website: string | null;
  employees: number | null;
  city: string | null;
  country: string | null;
  ceo: string | null;
  founded: number | null;
}

export interface Fundamentals {
  ticker: string;
  annual: FundamentalsAnnual[];
  quarterly: FundamentalsQuarterly[];
  earnings: FundamentalsEarnings[];
  next_earnings_date: string | null;
  /** When the next earnings is released relative to the session.
   *  "pre"   -> render sun glyph;
   *  "after" -> moon glyph;
   *  null    -> no glyph.
   *  Computed server-side from yfinance UTC time + listing country.
   *  Currently populated only for US stocks; non-US returns null. */
  next_earnings_when?: "pre" | "after" | null;
  next_eps_estimate: number | null;
  /** Revenue forecast (analyst consensus) for the upcoming earnings event,
   *  when yfinance exposes it. NULL when the field isn't in the
   *  earnings_dates DataFrame (older yfinance versions or missing data). */
  next_revenue_estimate: number | null;
  /** Consensus full-year EPS/revenue for the CURRENT fiscal year (yfinance
   *  estimate tables `0y` avg). Drive the estimate row at the top of the
   *  Fundamentals annual table. Optional: cached pre-existing API payloads
   *  and thin-coverage tickers lack them. */
  curr_fy_eps_estimate?: number | null;
  curr_fy_revenue_estimate?: number | null;
  /** La valuta dei totali a dodici mesi di `micro` (`financialCurrency` di
   *  yfinance) e del ricavo pubblicato in `earnings`, distinta da quella di quotazione: SHEL.L quota in pence e
   *  rendiconta in dollari. null = ignota, e allora il numero si mostra NUDO;
   *  vale per tutte e cinque. */
  financial_currency?: string | null;
  /** Valuta di quotazione dichiarata da Yahoo; in `micro` vale per EV, valore
   *  contabile, dividendo, EPS TTM e atteso. */
  currency?: string | null;
  /** Ricavi, utile ed EPS di `annual` e `quarterly`. */
  statement_currency?: string | null;
  /** Le stime di ricavo: del trimestre, dell'anno e quelle in `earnings`. */
  revenue_estimate_currency?: string | null;
  /** L'EPS delle trimestrali, pubblicato e stimato. */
  eps_currency?: string | null;
  micro: MicroData;
  /** Optional for back-compat with cached pre-V2 API responses. */
  profile?: CompanyProfile;
  insiders: InsiderTransaction[];
  analyst_ratings: AnalystRating[];
  analyst_actions: AnalystAction[];
  price_target: AnalystPriceTarget;
  /** Epoch-seconds timestamp of the upstream fetch (true data age, from the
   *  L1/L2 cache row). Feeds the "aggiornato …" label. */
  fetched_at?: number | null;
  error: string | null;
}

/** One ETF component holding, enriched with live price + day variation
 *  + a short OHLCV sparkline. Powers the stock-detail "Componenti ETF"
 *  view. */
export interface EtfHolding {
  symbol: string;
  name: string;
  weight: number;             // fraction 0..1 of the fund
  price: number | null;
  change_pct: number | null;  // daily
  currency: string | null;
  sparkline: number[];        // last ~30 closes (catalog holdings only)
  in_catalog: boolean;
}

export interface EtfHoldings {
  is_etf: boolean;
  holdings: EtfHolding[];
  /** Weighted average of the components' day variation — proxy for the
   *  underlying index's move. Null when no component has a quote. */
  weighted_change_pct: number | null;
  /** For a leveraged/inverse ETF: the physical ETF whose basket is shown
   *  in place of the swaps (e.g. SOXL → "SOXX"). Null for plain ETFs. */
  underlying?: string | null;
  /** Variazione del giorno di `underlying`, dallo stesso lotto delle componenti. */
  underlying_change_pct?: number | null;
  /** `underlying` ha una pagina nel catalogo (8 sottostanti non ce l'hanno). */
  underlying_in_catalog?: boolean;
}

export interface LiveQuote {
  ticker: string;
  price: number | null;
  prev_close: number | null;
  change_abs: number | null;
  change_pct: number | null;
  day_open: number | null;
  day_high: number | null;
  day_low: number | null;
  volume: number | null;
  market_state: string | null;
  currency: string | null;
  fetched_at: number;
  error: string | null;
  /** ISO date (YYYY-MM-DD) the `price` refers to. The chart overlays a
   *  "today" candle when this equals today, even at market CLOSED
   *  (provisional/official today close before the EOD scan). */
  as_of_date?: string | null;
  /** «finnhub» quando Yahoo limita e il prezzo arriva dalla riserva (FA-158). */
  source?: string | null;
}

// === Stock scoring ===

export type RiskTier = "conservative" | "moderate" | "aggressive";

export type ScoreCategory =
  | "composite"
  | "quality"        // legacy V3.1 alias = avg(profitability, sustainability)
  | "profitability"
  | "sustainability"
  | "growth"
  | "value"
  | "momentum"
  | "sentiment";

export interface SubScores {
  /** Legacy V3.1 alias; = avg(profitability, sustainability) on the
   *  backend so old screener queries keep working. New UI surfaces
   *  should read profitability + sustainability directly. */
  quality: number | null;
  profitability: number | null;
  sustainability: number | null;
  growth: number | null;
  value: number | null;
  momentum: number | null;
  sentiment: number | null;
}

/** One component inside a sub-score breakdown (score engine v2 shape).
 *
 *  `raw` is the input value from upstream (yfinance, technicals, news,
 *  analyst data, …); null when the data is missing. `score` is the
 *  component's normalized contribution in [0, 100], or null when the
 *  raw input wasn't available. `weight` is the relative weight of the
 *  component within its pillar (the aggregator computes
 *  `pillar = Σ score·weight / Σ weight` over the *present* components
 *  only — missing ones contribute to NEITHER numerator nor denominator).
 *  `present` is the redundant boolean flag for fast UI checks.
 */
export interface ScoreBreakdownComponent {
  raw: number | string | null;
  score: number | null;
  weight: number;
  present: boolean;
  /** Sector peer median used by the sector-aware blended scoring
   *  (V3.1+). Null when no benchmark was available — the lane fell
   *  back to pure absolute scoring. The UI can surface this as
   *  "vs peer median 19.6%" tooltip without altering the main raw
   *  value display. */
  sector_median?: number | null;
}

/** Optional per-pillar meta entry (key `_meta`). Carries the
 *  active-component count + the sum of weights actually contributing,
 *  so the UI can show "8 di 12 componenti attivi · pesi rinormalizzati"
 *  in the breakdown tooltip. */
export interface ScoreBreakdownMeta {
  components_present: number;
  components_total: number;
  weight_sum_present: number;
}

/** Per-pillar breakdown — keys are component names plus the optional
 *  `_meta`. Each pillar dict has the meta in addition to the components,
 *  so the consumer must filter `_meta` out when iterating components. */
export type ScoreBreakdown = Record<
  string,
  Record<string, ScoreBreakdownComponent | ScoreBreakdownMeta>
>;

export interface StockScore {
  stock_id: number;
  ticker: string;
  composite: number;
  sub_scores: SubScores;
  risk_tier: RiskTier;
  computed_at: string;
  breakdown: ScoreBreakdown;
  /** Average composite of all scored stocks in this stock's sector — the
   *  gauge's "media settore" reference marker. Null when unavailable. */
  sector_avg?: number | null;
  /** Percentile rank (0-100, higher = better) of this composite within the
   *  stock's sector / the whole universe, + the sector peer count. */
  sector_percentile?: number | null;
  universe_percentile?: number | null;
  peer_n?: number | null;
  /** Read-time informational enrichment (NOT part of the composite): governance
   *  risk sub-scores (1=best..10=worst) + analyst consensus/target. */
  quality_extras?: {
    governance?: { audit?: number; board?: number; compensation?: number; overall?: number } | null;
    analyst?: {
      recommendation_mean?: number;
      n_analysts?: number;
      price_target?: number;
      target_upside_pct?: number;
      /** Il prezzo su cui `target_upside_pct` e calcolato, e la sua data.
       *
       *  ⚠️ Viaggiano con la percentuale e non sono decorativi. Lo stesso
       *  target rendeva +11.5% qui e +4.3% nel pannello analisti sulla stessa
       *  pagina, perche i due partivano da prezzi diversi e nessuno dei due
       *  diceva quale: la contraddizione non era leggibile a schermo. E la
       *  stessa regola che questo repo applica ai tassi — un numero senza il
       *  proprio denominatore non si pubblica. */
      upside_base_price?: number;
      upside_base_as_of?: string;
    } | null;
  } | null;
}

export interface TopPickItem {
  stock_id: number;
  ticker: string;
  name: string;
  composite: number;
  risk_tier: RiskTier;
  sector: string | null;
  market_cap: number | null;
  change_pct: number | null;
}

export interface TopPicks {
  category: ScoreCategory;
  risk: RiskTier | null;
  items: TopPickItem[];
}

/** Score lens for the daily history snapshots (score_history table). */
export type ScoreLens = "qualita" | "tecnico";

/** One daily composite snapshot, captured at scan end. */
export interface ScoreHistoryPoint {
  /** ISO YYYY-MM-DD of the snapshot day. */
  date: string;
  composite: number;
}

/** Composite time series for one (ticker, lens), ascending by date.
 *  The table only accrues forward — `points` may legitimately hold 0-1
 *  entries for a while; the UI must degrade gracefully. */
export interface ScoreHistoryOut {
  ticker: string;
  lens: ScoreLens;
  points: ScoreHistoryPoint[];
}

// === Economic calendar ===

/** Macro-event importance tier. Drives chip color and the importance filter
 *  pill set on the calendar page. Mirrors the backend Pydantic schema. */
export type MacroImportance = "high" | "medium" | "low";

export interface EarningsEvent {
  /** ISO YYYY-MM-DD — the trading day of the release. */
  date: string;
  /** Discriminator. */
  kind: "earnings";
  ticker: string;
  name: string;
  eps_estimate: number | null;
  revenue_estimate: number | null;
  /** Ricavo REALE, presente solo dopo la pubblicazione. */
  revenue_reported?: number | null;
  sector: string | null;
  /** Nella valuta di quotazione (`currency`): si mostra, non si ordina. */
  market_cap: number | null;
  currency: string | null;
  /** La capitalizzazione in dollari, per ordinare e confrontare. Null = valuta
   *  ignota, e il titolo va in fondo. */
  market_cap_usd: number | null;
  /** Ricavo pubblicato, stima dei ricavi ed EPS: ognuno puo' avere una valuta
   *  diversa dagli altri e da quella di quotazione. Null = ignota, cifra nuda. */
  revenue_currency: string | null;
  revenue_estimate_currency: string | null;
  eps_currency: string | null;
  /** Dollari per un'unita' di `eps_currency`: serve a ordinare gli EPS. */
  eps_usd_rate: number | null;
  // Extras used by the right-pane stock list (split-view detail panel).
  // Optional — older API responses (pre-calendar-UX-rework) won't have them.
  forward_pe?: number | null;
  earnings_growth?: number | null;       // YoY EPS growth, fraction (0.27 = 27%)
  composite_score?: number | null;       // 0-100
  risk_tier?: "conservative" | "moderate" | "aggressive" | null;
  /** Inferred release timing relative to the trading session:
   *   - "pre"   → before market open (the day-icon ☀ goes BEFORE the close)
   *   - "after" → after market close (☾ moon icon)
   *   - null    → no signal available
   *  Inferred from yfinance earnings_dates timestamp UTC hour vs
   *  the typical US session (US: pre = before 14:00 UTC, after = on/after 20:00). */
  earnings_when?: "pre" | "after" | null;
  /** Phase 3G: actual EPS reported. Null for upcoming quarters. */
  eps_reported?: number | null;
  /** Surprise = (reported - estimate) / |estimate| * 100. Null when
   *  the quarter hasn't reported yet or estimate was missing. */
  surprise_pct?: number | null;
}

export interface MacroObservationPoint {
  /** ISO date of the reference period (e.g. "2026-04-01" for April CPI). */
  date: string;
  /** FRED-reported value. NULL when missing/withheld. */
  value: number | null;
}

export interface MacroEvent {
  date: string;
  kind: "macro";
  /** Human-readable label, e.g. "FOMC rate decision", "US CPI release". */
  label: string;
  importance: MacroImportance;
  /** Two-letter region code: "US" | "EU" | "UK" | "JP" | etc. */
  region: string;
  /** FRED-driven insight fields. Populated when the event came from
   *  the macro_release_dates + macro_observations join; null when
   *  it's from the hardcoded fallback list. The UI shows the prev /
   *  change / sparkline only when present. */
  prev_value?: number | null;
  /** ISO date of the most-recent prior reading (when the indicator
   *  last published). Lets the UI render "Precedente: 3.2% (1 mar 2026)"
   *  so the user knows which period the prev value covers. */
  prev_date?: string | null;
  prior_value?: number | null;
  prior_date?: string | null;
  change_pct?: number | null;
  unit?: string | null;
  history?: MacroObservationPoint[];
  /** UTC HH:MM of the scheduled release ("12:30" = 8:30 ET). */
  release_time?: string | null;
  /** Phase 3G: median analyst forecast for this release, sourced from
   *  Forexfactory's free weekly XML feed. Null when the event isn't in
   *  the consensus mapping or the forecast hasn't yet been published. */
  expected_value?: number | null;
  /** Post-release actual, also from Forexfactory. Often arrives faster
   *  than FRED's official observation update — use this to show the
   *  number on the calendar moments after release. */
  actual_value?: number | null;
  /** Surprise = (actual - expected) / |expected| * 100. Null when either
   *  side is missing or expected is zero (rare). */
  surprise_pct?: number | null;
  /** Attuale, previsto e precedente NELL'UNITA' DEL CONSENSO (es. la
   *  variazione m/m del CPI), e come scriverli: "%", "K", "M", "B" o "".
   *  Null senza consenso. Vedi `calendar_service.valori_nel_consenso`. */
  attuale_consenso?: number | null;
  previsto_consenso?: number | null;
  precedente_consenso?: number | null;
  formato_consenso?: string | null;
  /** La stima del rilascio mostrato come «Attuale», dall'archivio dei
   *  consensi: «Attuale» si colora contro QUESTA, non contro il previsto del
   *  rilascio dopo (che riguarda un altro periodo). */
  previsto_attuale?: number | null;
  /** Per ogni periodo dello storico: la stima del suo rilascio e il dato,
   *  nell'unita' del consenso. Null dove non si sa. */
  storico_consenso?: { periodo: string; previsto?: number | null; attuale?: number | null }[];
  /** Stable id of the underlying MacroSeries — drives the deep-link from
   *  a calendar chip to /macro/:series_id. Null for events without a
   *  backing series row (hardcoded fallback list); the "Apri dettaglio"
   *  link stays hidden in that case. */
  series_id?: number | null;
  /** Publishing organization — "Fonte: …" line in the detail header. */
  source?: string | null;
  /** ISO 4217 currency derived from `region` (US→USD, EZ→EUR, ...). */
  currency?: string | null;
}

/** One historical release row, returned by `/api/macro/{series_id}`.
 *  Used by the detail page's bar chart + history table. */
export interface MacroRelease {
  /** The reference period the reading DESCRIBES — August's payrolls, not the
   *  day they were published. FRED observations carry this and nothing else.
   *
   *  ⚠️ Kept apart from `publication_date` on purpose. The two used to be one
   *  field built from the observation date, so August's NFP was shown as
   *  released on 1 August when it is actually published in early September:
   *  a reading dated before the period it measures had even ended. */
  observation_period?: string | null;
  /** When the figure was PUBLISHED. Null on historical rows: FRED does not
   *  supply it, and reconstructing it from the period is the bug above. Only
   *  the scheduled-release path can fill it. */
  publication_date?: string | null;
  /** When WE fetched it. The third distinct date, and the only one that says
   *  how stale the screen is. */
  acquired_at?: string | null;
  /** Italian short-month label of the period the release refers to —
   *  "Apr", "Mag", "Set". Mirrors the "(Apr)" suffix Investing shows. */
  period_label?: string | null;
  actual_value?: number | null;
  /** Null on historical rows: we don't backfill consensus (Forexfactory's
   *  free feed is week-of only). */
  expected_value?: number | null;
  /** Value of the immediately-prior release — pre-computed by the
   *  endpoint so the table doesn't need a second pass. */
  previous_value?: number | null;
  release_time_utc?: string | null;
  /** Variazione sul periodo prima e sull'anno prima: % su un indice o un
   *  livello, punti su un tasso (`MacroSeriesDetail.unita_variazione`). */
  variazione?: number | null;
  variazione_annua?: number | null;
  /** Dall'archivio dei consensi: stima del rilascio di questo periodo e dato
   *  pubblicato, nell'unita' del consenso. Null prima dell'archivio. */
  previsto_consenso?: number | null;
  attuale_consenso?: number | null;
  /** La stima e il dato sull'anno, quando la misura principale e' sul periodo. */
  previsto_annuo_consenso?: number | null;
  attuale_annuo_consenso?: number | null;
  /** Ogni variazione contro la stima della SUA misura: "sopra" | "sotto" |
   *  "in_linea", null senza stima. */
  esito_periodo?: string | null;
  esito_anno?: string | null;
}

/** I numeri della pagina di dettaglio (`macro_analisi_service`). Ogni
 *  statistica porta il suo campione; null dove i dati non bastano. */
export interface MacroAnalisi {
  ultima?: number | null;
  media?: number | null;
  dev_std?: number | null;
  zscore?: number | null;
  percentile?: number | null;
  annualizzata_3m?: number | null;
  serie?: number;
  n_variazioni?: number;
  massimo?: number | null;
  massimo_il?: string | null;
  minimo?: number | null;
  minimo_il?: string | null;
  reazione_n?: number | null;
  reazione_rilascio?: number | null;
  reazione_altri?: number | null;
  reazione_ultimi?: { data: string; rendimento: number }[];
  correlazione_r?: number | null;
  correlazione_n?: number | null;
  correlazione_dal?: string | null;
  correlazione_al?: string | null;
}

/** Full payload of `/api/macro/{series_id}`. The detail page renders
 *  everything from a single fetch. */
export interface MacroSeriesDetail {
  series_id: number;
  fred_series_id: string;
  label: string;
  region: string;
  currency?: string | null;
  importance: MacroImportance;
  /** What SHAPE the value has: "pct" | "level" | "index" | "yield". Renamed
   *  from `unit` because it never carried the unit — a level in thousands and
   *  a level in billions both read "level", which is exactly how PAYEMS got a
   *  second "K" glued onto a number already in thousands. */
  value_kind?: string | null;
  /** The SCALE the upstream series stores its numbers in: "ones" |
   *  "thousands" | "millions" | "billions". A PAYEMS value of 159100 means
   *  159.1 million people. Null means unknown, and a formatter must then
   *  refuse to compact rather than guess. */
  source_scale?: string | null;
  description?: string | null;
  source?: string | null;
  /** When WE fetched the series. Renamed from `last_refreshed_at`, which read
   *  like a property of the DATA and is a property of our cache. */
  data_acquired_at?: string | null;
  /** Most-recent release with previous_value pointing at the one before. */
  latest?: MacroRelease | null;
  /** Newest → oldest. The chart reverses for left-to-right rendering. */
  history: MacroRelease[];
  /** Future scheduled publications (date only). */
  upcoming: string[];
  /** "%" su un indice o un livello, "pp" su un tasso. */
  unita_variazione?: string;
  formato_consenso?: string | null;
  /** Quale variazione misura il consenso: "periodo" | "anno" | "livello". */
  misura_consenso?: string;
  analisi?: MacroAnalisi | null;
}

/** Discriminated union over the `kind` tag — narrowing on `kind` gives full
 *  field type safety in components without runtime checks. */
export type CalendarEvent = EarningsEvent | MacroEvent;

/** Fin dove arriva il calendario macro per una voce (FA-216). */
export interface MacroCopertura {
  label: string;
  /** ISO YYYY-MM-DD; null = nessuna data nota. */
  ultima_data: string | null;
  /** Mancano meno di 30 giorni, o non c'e' nessuna data. Lo decide il server. */
  in_scadenza: boolean;
  importance: MacroImportance;
}

export interface Calendar {
  /** ISO date — start of the requested range (inclusive). */
  from: string;
  /** ISO date — end of the requested range (inclusive). */
  to: string;
  /** Sorted ascending by date, then earnings-first within a date, then
   *  macros by descending importance (per backend contract). */
  events: CalendarEvent[];
  /** Assente sulle risposte di un server precedente. */
  macro_copertura?: MacroCopertura[];
}

// ---------------------------------------------------------------------------
// Institutional / superinvestor portfolios
// ---------------------------------------------------------------------------

/** Open string — backend uses "superinvestor" | "institutional" | "hedge_fund"
 *  but Phase 2/3 sources may add more, and the UI doesn't care. */
export type InstitutionalType = string;

export interface InstitutionalSummary {
  id: number;
  slug: string;
  name: string;
  manager_name: string | null;
  type: InstitutionalType;
  source: string;
  source_url: string | null;
  description: string | null;
  aum_usd: number | null;
  /** ISO date — null if no filing yet. */
  latest_period_end: string | null;
  total_value_usd: number | null;
  total_positions: number | null;
}

export interface HoldingDetail {
  ticker: string;
  company_name: string | null;
  shares: number | null;
  value_usd: number | null;
  portfolio_pct: number | null;
  qoq_change_pct: number | null;
  qoq_change_shares: number | null;
  /** "new" | "add" | "reduce" | "sold_out" | "hold" — kept open for forward-compat. */
  action: string | null;
  /** Catalog enrichment: present when ticker matches a row in `stocks`. */
  stock_id: number | null;
  stock_country: string | null;
  stock_sector: string | null;
}

export interface InstitutionalDetail {
  /** Righe della dichiarazione IN TUTTO — `holdings` ne porta al piu `limit`.
   *
   *  ⚠️ Diverso da `institutional.total_positions`, e i due differiscono su 145
   *  dichiarazioni su 356 in ENTRAMBE le direzioni: sui fondi SEC le righe
   *  eccedono (righe sintetiche per le uscite), sui fondi Dataroma mancano
   *  (scrape incompleto). Due misure di cose diverse. */
  holdings_total?: number;
  /** Le righe per gli AGGREGATI di portafoglio, indipendenti dalla pagina:
   *  le piu pesanti piu un pugno di uscite. Le uscite hanno peso zero e non
   *  comparirebbero mai in un prefisso ordinato per peso. */
  composition?: HoldingDetail[];
  institutional: InstitutionalSummary;
  holdings: HoldingDetail[];
  filed_date: string | null;
  /** All quarter-end dates for which we have a snapshot, newest first. */
  available_periods: string[];
}

export interface TickerAggregate {
  ticker: string;
  company_name: string | null;
  /** How many tracked institutionals hold this ticker in their latest filing. */
  holder_count: number;
  total_value_usd: number;
  /** Sum of portfolio_pct across holders — proxy for collective conviction. */
  total_pct_sum: number;
  /** Up to 5 holder names for display. */
  holders: string[];
  stock_id: number | null;
  stock_country: string | null;
  stock_sector: string | null;
}

export interface ActionAggregate {
  ticker: string;
  company_name: string | null;
  institutional_slug: string;
  institutional_name: string;
  period_end_date: string;
  action: string;
  qoq_change_pct: number | null;
  portfolio_pct: number | null;
  /** Position value at the filing's report date — absolute $ context
   *  for the +/- % delta. Null when the filing didn't expose it. */
  value_usd: number | null;
  /** Catalog hit (drives ticker linking + StockLogo CDN lookup). */
  stock_id: number | null;
}

/** Un'operazione di un fondo nell'ultimo trimestre: pesi in punti di
 *  portafoglio, e `delta_pp` e' la rilevanza con cui il server ordina. */
export interface OperazioneFondo {
  ticker: string;
  company_name: string | null;
  stock_id: number | null;
  institutional_slug: string;
  institutional_name: string;
  action: string;
  peso_prima: number;
  peso_dopo: number;
  delta_pp: number;
  /** Valore dell'operazione in dollari: l'ordine del server. */
  valore_operazione: number | null;
  qoq_change_pct: number | null;
  value_usd: number | null;
}

export interface OperazioniTrimestre {
  trimestre: string | null;
  fondi: number;
  operazioni: OperazioneFondo[];
}

export interface AggregateStats {
  most_picked: TickerAggregate[];
  recent_buys: ActionAggregate[];
  recent_sells: ActionAggregate[];
  /** Sector -> total $ across latest filings. Sorted descending in the
   *  backend response. */
  sector_tilt: Record<string, number>;
}

export interface TickerHolder {
  institutional_id: number;
  institutional_slug: string;
  institutional_name: string;
  institutional_manager: string | null;
  institutional_type: InstitutionalType;
  period_end_date: string;
  shares: number | null;
  value_usd: number | null;
  portfolio_pct: number | null;
  /** Quarter-on-quarter change in share count, in percent. */
  shares_change_pct: number | null;
  /** Quarter-on-quarter change in portfolio weight, in percentage points. */
  portfolio_weight_delta_pp: number | null;
  action: string | null;
  /** Valore delle sole quote scambiate nel trimestre (la posizione intera per
   *  una nuova, quella di prima per un'uscita), in dollari. */
  valore_operazione?: number | null;
}

export interface TickerHolders {
  ticker: string;
  holders: TickerHolder[];
  /** Funds that USED to hold the ticker but are no longer current
   *  holders (sold out / stale). Each row is their most recent
   *  holding. Only populated when fetched with include_historical. */
  historical?: TickerHolder[];
}

export interface TechnicalScoreDetail {
  stock_id: number;
  ticker: string;
  composite: number;
  trend: number | null;
  momentum: number | null;
  structure: number | null;
  volume: number | null;
  rel_strength: number | null;
  signals: number | null;
  posture: string;
  computed_at: string;
  /** Posizione del composite fra i pari di SETTORE (1 = il piu' forte), col
   *  denominatore accanto. Nessun percentile d'universo: `rel_strength` e' gia'
   *  misurata sull'intero catalogo, quindi sarebbe il percentile di un
   *  percentile. Il denominatore non e' ornamento — "1 su 1" non e' una
   *  classifica, e solo il totale permette di dirlo. */
  sector_rank?: number | null;
  sector_peers?: number | null;
}

/** Point-in-time Information-Coefficient study of the Qualità pillars
 *  (backend app.scripts.score_ic_backtest → app/data/score_ic_report.json).
 *  `available: false` when the artifact was never generated on this deploy. */
export interface ScoreIcPillar {
  n_dates: number;
  ic_mean: number;
  ic_std: number;
  t_stat: number;
  decile_spread?: number;
  decile_monotonic?: boolean;
}
export interface ScoreIcReport {
  available: boolean;
  generated_at?: string;
  params?: { start: string; horizons: number[] };
  coverage?: {
    universe_stocks: number;
    with_pit_facts: number;
    n_observations: number;
    n_dates_observed: number;
    pillars_reconstructed: string[];
    pillars_excluded: Record<string, string>;
    caveats: string[];
  };
  results?: Record<string, Record<string, ScoreIcPillar>>;
}
