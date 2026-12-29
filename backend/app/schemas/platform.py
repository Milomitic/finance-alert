"""Pydantic response schemas for /api/platform/* endpoints."""
from pydantic import BaseModel

from app.schemas.calendar import MacroCoperturaOut


class DataSourceMetricOut(BaseModel):
    """Catalog entry + live counters + rate-limit usage for one (source, op).

    Mirrors `app.services.source_catalog.SourceWithUsage`. The frontend
    uses `role` to group sources (primary / fallback / scheduled), the
    rate-limit fields to render usage progress bars, and `health` to
    color-code the status badge."""
    source: str
    op: str
    label: str
    role: str                          # "primary" | "fallback" | "scheduled"
    per_minute_limit: int | None
    per_day_limit: int | None
    notes: str
    success: int
    failure: int
    success_rate: float
    last_success_at: float | None
    last_failure_at: float | None
    last_failure_reason: str | None
    # "healthy" | "degraded" | "failing" | "unavailable" (plan-gated: all
    # failures HTTP 403 — slate chip, excluded from the banner rollup) |
    # "idle" | "stale" (no success within the source's expected cadence —
    # dead cron/probe with frozen-green counters)
    health: str
    calls_last_minute: int | None
    calls_last_day: int | None
    # Lowercase substrings that identify this source's log lines (module or
    # message). The UI's "click a source → filter live logs" uses these.
    log_match: list[str] = []


class SchedulerJobStatOut(BaseModel):
    """One scheduler job: REGISTERED metadata (next_run_time + trigger, from
    APScheduler's live job list) merged with the event stats. Jobs that have
    never fired still appear (runs=0, last_* None) — a cron that silently
    never runs must be visible, not absent (audit 2026-07-08)."""
    job_id: str
    last_run_at: float | None
    last_result: str | None
    last_duration_ms: float | None
    last_error: str | None
    runs: int
    errors: int
    # Next scheduled fire time (epoch seconds). None when the job is not
    # currently registered (stats-only leftover) or the scheduler is down.
    next_run_time: float | None = None
    # Human-readable trigger repr, e.g. "cron[hour='23', minute='30']".
    trigger: str | None = None


class RecentScanOut(BaseModel):
    id: int
    status: str
    phase: str | None
    trigger: str
    started_at: str | None
    completed_at: str | None
    duration_s: float | None
    progress_done: int | None
    progress_total: int | None
    alerts_count: int | None
    error_message: str | None
    # Work counters. Not decoration: health_rollup judges the last successful
    # run on these to catch a scan that "succeeded" over nothing. Drop them
    # and that rule reads None — "unknown" — and stops firing on the REST and
    # SSE paths without any test noticing. test_health_rollup pins this.
    stocks_scanned: int | None = None
    stocks_skipped: int | None = None


class CacheKindStatOut(BaseModel):
    l1_entries: int
    l2_entries: int
    # L1 (in-process) freshness: oldest = staleness tail, newest = freshness head.
    oldest_age_s: float | None
    newest_age_s: float | None = None
    # L2 (persisted fetch_cache) freshness — survives restarts.
    l2_oldest_age_s: float | None = None
    l2_newest_age_s: float | None = None


class OhlcvFreshnessOut(BaseModel):
    """Freshness of the STORED OHLCV (what scans read): newest bar date +
    how many stocks have a bar on that date. Memoized 60s server-side."""
    max_date: str | None = None      # ISO "YYYY-MM-DD"; None on an empty table
    stocks_at_max: int = 0


class CacheStatsOut(BaseModel):
    fundamentals: CacheKindStatOut
    news: CacheKindStatOut
    db: dict   # {"size_mb": float}
    ohlcv: OhlcvFreshnessOut = OhlcvFreshnessOut()


class GapSuggestionOut(BaseModel):
    """Gap-analysis hint (data_source_metrics.analyse_gaps): an operation
    whose every source is failing/degraded, with a fallback suggestion.
    Folded into the platform payload when the dedicated
    /api/health/data-sources endpoint was deleted (audit 2026-07-08)."""
    op: str
    why: str
    suggestion: str


class DataHealthOut(BaseModel):
    """Freshness + inventory of the data the app runs on.

    Lives here rather than only in Prometheus because these are the questions a
    manual "is everything OK?" pass actually asks, and the answer belongs where
    the user already is — behind the app's own auth, not behind a second login.
    The same numbers still feed the Grafana panels; this is the second reader,
    not a duplicate source.
    """
    # Days between today and the newest row of each dataset. Freshness is the
    # failure mode that hides: the page renders, the pod stays 1/1 Running, and
    # the number on screen is simply old. The macro calendar sat 60 days stale
    # with FRED_API_KEY unset and nothing anywhere said so.
    ohlcv_age_days: int | None = None
    macro_age_days: int | None = None
    alert_age_days: int | None = None
    # Stocks whose newest bar is older than the staleness window. A handful is
    # normal (delisted symbols); the TREND is the signal, not the count.
    stale_ohlcv_stocks: int | None = None
    catalog_stocks: int | None = None
    # Setups by status. `expired` is the honest half of the conversion rate:
    # without it only conversions ever resolve and the rate reads 100%.
    setups_active: int | None = None
    setups_converted: int | None = None
    setups_expired: int | None = None
    # 1/0 per provider. A missing key degrades a whole feature to a WARNING
    # logged on every scheduler tick and nothing else.
    api_keys: dict[str, bool] = {}
    # Tickers whose stored history carries an unrepaired split. Refreshed by
    # the daily job, so it can lag by up to a day — stated, not hidden.
    basis_breaks: int | None = None


class DeployHealthOut(BaseModel):
    """Cosa sta girando, adesso.

    Esiste per una ragione precisa: dopo un deploy, ne' una CI verde ne' un
    ArgoCD "Synced/Healthy" rispondono alla domanda "la mia modifica e' a
    schermo". Il bump del tag immagine e' un commit SUCCESSIVO a quello del
    codice — la CI puo' scriverlo solo dopo aver costruito l'immagine — quindi
    c'e' sempre una finestra in cui ogni semaforo e' verde e il pod esegue
    ancora l'immagine precedente. Questo campo e' l'unica risposta diretta.
    """
    # Commit impresso nell'immagine al momento della build (ARG GIT_SHA).
    # "unknown" su un'immagine costruita a mano senza build-arg.
    git_sha: str | None = None
    # Da quanto e' vivo questo processo. Un valore piccolo subito dopo un push
    # e' la conferma che il rollout e' avvenuto.
    uptime_seconds: int | None = None
    started_at: str | None = None
    # ── Provenienza dell'immagine (image_provenance) ────────────────────────
    # Quando questa immagine e' stata costruita, e quando ha letto l'archivio
    # di sicurezza Debian.
    #
    # ⚠️ La seconda data non e' un dettaglio da build: il 12 settembre 2026 il
    # livello che scarica le patch e' risultato inerte da 24 giorni perche' la
    # cache di buildkit lo riusava. Nessun cruscotto lo mostrava, quindi
    # l'unico modo di scoprirlo e' stato che trivy rompesse la pipeline. Ora la
    # data e' impressa nell'artefatto e leggibile da qui.
    #
    # `None` ovunque significa NON SO (immagine costruita a mano, o sviluppo):
    # non va letto come «fresca».
    # ⚠️ Istante del LIVELLO delle patch, non dell'immagine: con la cache
    # riusata due immagini diverse riportano lo stesso valore.
    apt_layer_built_at: str | None = None
    apt_security_date: str | None = None
    apt_age_days: int | None = None
    apt_stale: bool | None = None


class ArretratoOut(BaseModel):
    """Un arretrato MISURATO, col suo totale e la ragione per cui non e' zero.

    ⚠️ La ragione viaggia col numero di proposito. Un arretrato mostrato nudo
    diventa un obiettivo da azzerare a forza, e qui azzerarlo sarebbe sbagliato:
    contiene voci legittime (script one-off, rami difensivi, link di testo in
    tabelle dense). Il cancello sorveglia la CRESCITA, non pretende lo zero.
    """

    conteggio: int
    #: Il denominatore quando esiste (funzioni censite, rotte censite).
    #: ⚠️ Un tasso senza campione e' la cosa che questo progetto non fa.
    totale: int | None = None
    perche: str = ""


class VerificationOut(BaseModel):
    """Quanto e' sorvegliata questa build, letto dall'immagine stessa.

    `None` significa NON SO — la linea di base non e' nell'immagine — e non va
    letto come «nessun arretrato».
    """

    codice_mai_eseguito: ArretratoOut | None = None
    violazioni_a11y: ArretratoOut | None = None
    mutanti_sopravvissuti: ArretratoOut | None = None


class UsoRottaOut(BaseModel):
    rotta: str
    ultimi_7: int
    ultimi_30: int
    ultimo_giorno: str


class UsoPagineOut(BaseModel):
    """Quante volte si apre ogni pagina (FA-114). `dal` e' il primo giorno
    contato: 30 giorni di finestra su un contatore acceso ieri valgono uno."""

    dal: str | None = None
    oggi: str
    rotte: list[UsoRottaOut] = []


class TitoloFermoOut(BaseModel):
    ticker: str
    nome: str | None = None
    borsa: str | None = None
    ultima_barra: str | None = None
    tentativi: int
    ultimo_tentativo: str | None = None
    indici: list[str] = []
    in_posizione: bool = False
    preferito: bool = False


class CatalogoOut(BaseModel):
    """I titoli fermi del catalogo e i dati che mancano
    (`catalogo_fermi_service`)."""

    totale: int
    senza_settore: int
    senza_capitalizzazione: int
    fermi: list[TitoloFermoOut] = []


class PlatformHealthOut(BaseModel):
    data_sources: list[DataSourceMetricOut]
    yfinance_breaker: dict   # the existing yfinance_health.status() shape
    scheduler: list[SchedulerJobStatOut]
    scans: list[RecentScanOut]
    cache: CacheStatsOut
    # Server-side rollup (health_rollup.compute_rollup): one truth for the
    # banner/SSE/Telegram instead of N client-side derivations. The frontend
    # keeps its old derivation only as a fallback for pre-rollup payloads.
    overall: str = "operational"     # "operational" | "degraded" | "outage"
    reasons: list[str] = []          # Italian, human-readable, outage first
    # Gap-analysis hints — empty when every op has at least one healthy source.
    suggestions: list[GapSuggestionOut] = []
    data_health: DataHealthOut | None = None
    deploy: DeployHealthOut | None = None
    # Gli arretrati che i cancelli fanno rispettare, a schermo invece che solo
    # in CI: un arretrato che nessuno vede non cala mai.
    verification: VerificationOut | None = None
    uso_pagine: UsoPagineOut | None = None
    catalogo: CatalogoOut | None = None
    # None = non leggibile; l'elenco non e' mai vuoto quando si legge (FA-216).
    macro_copertura: list[MacroCoperturaOut] | None = None



class LogRecordOut(BaseModel):
    ts: float
    level: str
    module: str
    function: str
    line: int
    message: str
    exception: str | None = None


class InfraLogSourceOut(BaseModel):
    """One selectable infrastructure log source."""
    key: str
    label: str
    note: str


class InfraLogsOut(BaseModel):
    """Infra logs for one source.

    `reachable` is the field that must not be dropped. An empty `records` list
    is ambiguous on its own -- it is either a quiet component or a log pipeline
    that is down, and those want opposite reactions from whoever is reading.
    The app's own SSE stream never needs this because it reads an in-process
    buffer that cannot be unreachable.
    """
    source: str
    reachable: bool
    records: list[LogRecordOut] = []


class SignalDriftRowOut(BaseModel):
    """One detector's drift verdict: realised recent hit-rate vs the calibrated
    base rate, with the sized band that decides significance. All rates are
    percentages (0..100)."""
    detector: str
    n_matured: int                 # matured signal alerts in the recent window
    #: Non-overlapping horizon-length windows those alerts span — the honest
    #: denominator, and the one the band and the flag are sized on. Two fires
    #: three days apart at a 21-day horizon share 18/21 of their outcome
    #: window; fires on one day across many stocks are one day seen N times.
    #: ⚠️ Read it beside `horizon_days`: without it, 12 windows for a 5-day
    #: detector and 3 for a 21-day one over the same span looks arbitrary.
    effective_n: int
    recent_hit_rate: float         # realised hit-rate over those matured alerts
    base_rate: float               # calibrated base rate (signal_calibration.json)
    delta: float                   # recent_hit_rate - base_rate (signed)
    ci_low: float                  # sized Wilson lower bound on recent_hit_rate
    ci_high: float                 # sized Wilson upper bound on recent_hit_rate
    drift_flag: bool               # base outside [ci_low, ci_high] AND effective_n>=min_n
    #: "decaying" | "improving" | "stable" | "insufficient".
    #: ⚠️ "insufficient" is not a fourth flavour of stable: it means the sample
    #: cannot answer. Everything unflagged used to read "stable", which
    #: presented the absence of evidence as evidence of stability.
    direction: str
    horizon_days: int              # detector's forward horizon (trading days)


class SignalDriftSummaryOut(BaseModel):
    n_detectors: int               # detectors with >=1 matured alert in window
    n_flagged: int
    #: Detectors whose sample is too thin to answer. Without this count the
    #: envelope reads "0 flagged of 11" and looks like eleven healthy detectors.
    n_insufficient: int
    n_decaying: int
    n_improving: int
    window_days: int               # rolling window of matured alerts (calendar)
    min_n: int                     # min matured-sample size before a flag
    computed_at: str               # ISO-8601 UTC


class SignalDriftOut(BaseModel):
    summary: SignalDriftSummaryOut
    detectors: list[SignalDriftRowOut]   # sorted by descending |delta|


class DetectorPerfCellOut(BaseModel):
    """One aggregation bucket of matured outcomes (a breakdown value, or the
    detector total when key == "totale"). All rates are percentages (0..100)."""
    key: str                             # bucket label: "bull"/"bear"/"<60"/"n/d"/...
    n: int                               # matured outcome rows in the bucket
    abs_hit_rate: float                  # absolute directional hit-rate
    mkt_neutral_hit_rate: float | None   # over rows with a market-neutral label; None if none
    avg_fwd_return: float                # mean forward return over the horizon (%)
    low_confidence: bool                 # n < min_n → thin evidence, render muted

    # Independent-window count and the interval sized on it. `n` counts rows;
    # overlapping forward windows mean those rows are not independent draws,
    # and a rate quoted without this reads far stronger than the evidence is.
    # None on replay cells: the artifact stores counts, not signal dates.
    effective_n: int | None = None
    # The forward horizon that set the block length — it explains the count.
    horizon_days: int | None = None
    skill_ci_low: float | None = None    # Wilson 95% bounds on the market-
    skill_ci_high: float | None = None   # neutral rate, sized by effective_n
    # "above" / "below" only when the interval clears 50 outright, else
    # "inconclusive". Distinct from calibration_map's edge/coinflip/negative,
    # which keys on a point estimate with no sample behind it.
    skill_verdict: str | None = None
    # Il tasso market-neutral con ogni giorno a peso uguale, e quanti giorni
    # (FA-140). None sulle celle del replay, che non conservano le date.
    mkt_neutral_hit_rate_per_giorno: float | None = None
    giorni: int | None = None


class OrizzonteCellOut(BaseModel):
    """Un detector misurato a UN orizzonte, contro la mediana dell'universo e
    contro cinque controlli della stessa fascia di volatilita' (FA-138/139).
    Percentuali 0..100; il verdetto solo all'orizzonte proprio del detector."""
    orizzonte: int
    proprio: bool
    n: int
    effective_n: int
    giorni: int
    colpo_mediana: float | None = None
    colpo_mediana_ci_low: float | None = None
    colpo_mediana_ci_high: float | None = None
    colpo_controllo: float | None = None
    colpo_controllo_ci_low: float | None = None
    colpo_controllo_ci_high: float | None = None
    #: La frazione sotto venti casi: `n` conta anche gli esiti senza controllo.
    n_controllo: int = 0
    colpi_controllo: int = 0
    colpo_controllo_per_giorno: float | None = None
    eccesso_controllo_medio: float | None = None
    verdetto: str | None = None
    low_confidence: bool


class DetectorPerfRowOut(BaseModel):
    """One detector's totals + the three orthogonal breakdowns."""
    detector: str
    total: DetectorPerfCellOut
    by_regime: list[DetectorPerfCellOut]     # bull / bear / flat / n-d (null regime)
    by_tone: list[DetectorPerfCellOut]       # bull / bear
    by_strength: list[DetectorPerfCellOut]   # <60 / 60-74 / >=75 / n-d (null strength)
    per_orizzonte: list[OrizzonteCellOut] = []


class DetectorPerfMetaOut(BaseModel):
    """Coverage honesty header: the warehouse is young, entire detectors are
    still absent (63d horizons mature months after their signals) — the UI
    must SAY so instead of implying complete coverage."""
    total_rows: int                # matured outcome rows aggregated
    n_detectors: int               # detectors with >=1 matured outcome
    n_detectors_universe: int      # the full detector universe (17)
    date_min: str | None           # earliest signal_date covered (ISO)
    date_max: str | None           # latest signal_date covered (ISO)
    min_n: int                     # per-cell low_confidence threshold
    computed_at: str               # ISO-8601 UTC
    # True when the historical-replay artifact (B4-5) is present and the
    # response carries the separate `replay` segment.
    replay_available: bool = False
    #: {versione del metodo d'esito: righe}. «non registrata» = storico.
    method_versions: dict[str, int] = {}


class DetectorReplayRowOut(BaseModel):
    """One detector's REPLAY aggregates — same cube shape as the live row,
    but sourced from the historical-replay artifact (source='replay'), not
    from matured alerts. Rendered as a separate segment, never merged."""
    detector: str
    total: DetectorPerfCellOut
    by_regime: list[DetectorPerfCellOut]
    by_tone: list[DetectorPerfCellOut]
    by_strength: list[DetectorPerfCellOut]


class DetectorReplayOut(BaseModel):
    """Historical-replay segment (app.scripts.backfill_replay_outcomes).
    A DIFFERENT population from the live warehouse — the replay has no
    emission-gate survivorship of the live settings history — so the UI must
    label it 'replay' and never blend it into live hit rates."""
    generated_at: str | None = None   # artifact generation timestamp (ISO)
    n_signals: int                    # replayed occurrences aggregated
    date_min: str | None = None       # earliest observation bar covered (ISO)
    date_max: str | None = None       # latest observation bar covered (ISO)
    params: dict | None = None        # replay run parameters (years/step/window/...)
    detectors: list[DetectorReplayRowOut]   # sorted by descending total n


class DetectorPerformanceOut(BaseModel):
    meta: DetectorPerfMetaOut
    # Tutti gli esiti insieme; None col magazzino vuoto.
    overall: DetectorPerfCellOut | None = None
    detectors: list[DetectorPerfRowOut]   # sorted by descending total n
    # Present only when the replay artifact exists (meta.replay_available).
    replay: DetectorReplayOut | None = None


class PlanCoverageOut(BaseModel):
    """Quanti alert di un detector hanno un esito di piano, e quanti no.

    ⚠️ Non e' un ornamento. Sei detector su diciassette non emettevano un
    livello di invalidazione, quindi non producevano piani: una classifica
    costruita su questi dati li avrebbe omessi IN SILENZIO, coprendo undici
    detector su diciassette e sembrando completa.
    """
    detector: str
    alerts: int
    with_plan: int
    without_plan: int


class PlanOnlyOpenOut(BaseModel):
    """Un detector i cui piani sono TUTTI in finestre ancora aperte: fuori dalla
    classifica (una media di zero righe non e' un numero), ma dichiarato."""
    detector: str
    open: int


class PlanPerfMetaOut(BaseModel):
    #: Le righe a finestra CHIUSA, cioe' quelle che le medie usano.
    rows: int
    #: Le righe a finestra aperta, escluse dalle medie: contengono solo le
    #: uscite veloci, cioe' soprattutto gli stop (misurato 2026-09-23).
    open_excluded: int = 0
    only_open: list[PlanOnlyOpenOut] = []
    detectors_present: int
    date_range: dict[str, str | None]
    coverage: list[PlanCoverageOut]
    min_n: int


class PlanPerfNettaOut(BaseModel):
    #: Su quanti trade: solo quelli il cui titolo si negozia su eToro.
    n: int
    #: Due commissioni e lo spread: a leva 1 eToro non addebita notti.
    leva_1: float | None = None
    #: Lo stesso con le notti alla leva tipica del conto.
    leva_tipica: float | None = None
    leva: int | None = None


class PlanPerfRowOut(BaseModel):
    detector: str
    n: int
    #: Le finestre INDIPENDENTI: righe le cui finestre si sovrappongono non
    #: sono estrazioni indipendenti, e l'intervallo lo paga.
    effective_n: int
    horizon_days: int
    #: L'intestazione. ⚠️ NON il tasso di successo: TP1 sta a R:R fino a 4,0,
    #: quindi un tasso letto da solo sembrerebbe pessimo mentre il sistema
    #: guadagna.
    expectancy_r: float
    expectancy_ci: list[float] | None = None
    verdict: str          # positive | negative | inconclusive
    win_rate: float
    esiti: dict[str, int]
    #: Quante volte lo stop e' stato colpito PRIMA di un target poi raggiunto
    #: lo stesso: la misura di uno stop troppo stretto.
    stop_too_tight: int
    mae_r_on_wins: float | None = None
    mfe_r_on_losses: float | None = None
    median_bars: float | None = None
    low_confidence: bool
    #: Le righe di questo detector escluse perche' a finestra ancora aperta.
    open_excluded: int = 0
    #: L'attesa al netto dei costi di eToro (FA-142), sui soli trade il cui
    #: titolo e' su eToro. None se nessuno lo e'.
    expectancy_r_netta: PlanPerfNettaOut | None = None


class PlanPerformanceOut(BaseModel):
    meta: PlanPerfMetaOut
    rows: list[PlanPerfRowOut]


class InfraComponentOut(BaseModel):
    """One scrape target, so the card can NAME what is down rather than only
    counting it — "1 target giù" sends you to kubectl; the job name is the
    answer."""
    job: str
    namespace: str
    up: bool


class TargetDownOut(BaseModel):
    """Un target di scraping giu', con abbastanza contesto per agire."""

    job: str
    namespace: str
    #: `None` quando Prometheus non espone l'etichetta: assente, non "?".
    instance: str | None = None


class AlertFiringOut(BaseModel):
    """Un alert che sta scattando, con cosa dice e da quando.

    ⚠️ `summary` e `since` vengono dalle ANNOTAZIONI di `/api/v1/alerts`, non
    dalla serie `ALERTS` che porta solo etichette. Restano `None` quando quel
    percorso non risponde: il nome da solo e' meno utile, mai sbagliato.
    """

    name: str
    severity: str | None = None
    since: str | None = None
    summary: str | None = None
    #: Su quale oggetto sta scattando (pod, istanza o job).
    target: str | None = None


class RestartDetailOut(BaseModel):
    """Quale contenitore si e' riavviato, quante volte e perche'."""

    pod: str
    container: str
    count: int
    #: Motivo dell'ULTIMA terminazione (OOMKilled, Error, ...). `None` quando
    #: manca — un pod ricreato da zero non ne ha uno, e inventare una stringa
    #: la farebbe sembrare un motivo letto.
    reason: str | None = None


class InfraHealthOut(BaseModel):
    """Cluster + observability rollup read from Prometheus.

    Every count is nullable, and that is the contract, not laziness: a query
    that could not run must read as UNAVAILABLE, never as zero. "0 target giù"
    and "I could not ask" are opposite statements, and rendering the second as
    the first is how a monitoring panel goes green by going blind. The app's
    own metrics endpoint was a down target for months behind calm dashboards.
    """
    # False on any local run (no in-cluster Prometheus). The UI must then say
    # so instead of drawing empty rows that look like good news.
    available: bool
    error: str | None = None
    prometheus_url: str | None = None

    targets_up: int | None = None
    targets_down: int | None = None
    # ⚠️ Oggetti e non stringhe: «1 target giu'» manda a kubectl, il job piu'
    # l'istanza sono la risposta.
    down_targets: list[TargetDownOut] = []
    # Watchdog is excluded: it fires forever by design, as the canary proving
    # Alertmanager delivers. Counted, it leaves the card permanently red.
    alerts_firing: int | None = None
    firing_alerts: list[AlertFiringOut] = []
    restarts_24h: int | None = None
    # ⚠️ Il conteggio dei riavvii non e' azionabile da solo: «3» manda a
    # cercare, «app OOMKilled x3» dice gia' che fare.
    restart_details: list[RestartDetailOut] = []
    memory_pct: float | None = None
    cert_days: float | None = None
    # None when nobody scrapes argocd-metrics — "non monitorato" is honest,
    # a fabricated sync status is not.
    argocd: dict | None = None
    components: list[InfraComponentOut] = []


class DegradedSourceOut(BaseModel):
    """Una fonte non sana che alimenta un tipo di dato.

    ⚠️ Nessun campo per il motivo dell'errore, e non e una dimenticanza.
    `last_failure_reason` e una stringa grezza dell'upstream, troncata a 200
    caratteri e non redatta; fra quelle misurate in produzione c'e
    `HTTPSConnectionPool(host='finnhub.io', port=443): ...`, cioe una URL che
    puo portare un token in query string. Sulla pagina Diagnostica ha senso —
    la guarda un operatore e il contesto e quello. Su una scheda di prodotto
    sarebbe uno stack trace con dentro un rischio di credenziale, e il modo
    piu solido di non farlo uscire e non avere il campo.
    """
    source: str
    label: str
    #: "primary" | "fallback" | "scheduled". Il ruolo cambia cosa il lettore
    #: deve concludere: una primaria giu spiega un'assenza, una riserva giu
    #: spiega al piu un impoverimento.
    role: str
    #: "degraded" | "failing" | "unavailable" | "stale". Mai "idle": una
    #: riserva mai servita e sana per omissione.
    health: str


class JobCiOut(BaseModel):
    nome: str
    #: test | immagine | rilascio — il tratto del flusso.
    fase: str
    stato: str | None = None
    esito: str | None = None
    inizio: str | None = None
    fine: str | None = None


class CorsaCiOut(BaseModel):
    """L'ultima corsa della CI sul ramo rilasciato (2026-12-01)."""
    disponibile: bool
    errore: str | None = None
    sha: str | None = None
    titolo: str | None = None
    creata: str | None = None
    aggiornata: str | None = None
    stato: str | None = None
    esito: str | None = None
    url: str | None = None
    jobs: list[JobCiOut] = []
