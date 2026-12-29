"""Read-only API for the platform-health UI. Three endpoints:
- GET /health    -> combined snapshot
- GET /logs      -> filtered log slice
- GET /stream    -> SSE stream (snapshot + log push + keepalive)
"""
import asyncio
import contextlib
import json
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from loguru import logger
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, require_json
from app.core.app_metrics import STALE_OHLCV_WINDOW_DAYS
from app.core.log_buffer import _INSTANCE as log_buffer
from app.models import Alert, ScanRun, User
from app.schemas.calendar import MacroCoperturaOut
from app.schemas.platform import (
    ArretratoOut,
    CatalogoOut,
    CorsaCiOut,
    DataHealthOut,
    DegradedSourceOut,
    DeployHealthOut,
    DetectorPerformanceOut,
    InfraHealthOut,
    InfraLogSourceOut,
    InfraLogsOut,
    LogRecordOut,
    PlanPerformanceOut,
    PlatformHealthOut,
    RecentScanOut,
    SchedulerJobStatOut,
    SignalDriftOut,
    TitoloFermoOut,
    UsoPagineOut,
    UsoRottaOut,
    VerificationOut,
)
from app.services import (
    cache_metrics,
    catalogo_fermi_service,
    data_source_metrics,
    detector_performance_service,
    health_rollup,
    image_provenance,
    infra_health_service,
    loki_log_service,
    orizzonte_macro_service,
    plan_performance_service,
    signal_drift_service,
    source_catalog,
    uso_pagine_service,
    verification_posture,
    yfinance_health,
)

router = APIRouter(prefix="/api/platform", tags=["platform"])


def _iso_utc(dt: datetime | None) -> str | None:
    """Serialize a datetime as an ISO-8601 string with explicit UTC offset.

    SQLite + SQLAlchemy round-trips ``DateTime(timezone=True)`` columns as
    NAIVE Python datetimes (the timezone is silently dropped). Project
    convention: all timestamps are stored in UTC. We re-attach the
    timezone before serialization so the browser sees ``+00:00`` and
    parses correctly — without this marker, ``new Date(iso)`` in JS
    interprets the string as LOCAL time and a CEST viewer sees scans
    apparently started 2h ago, tripping stuck-scan heuristics."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.isoformat()


def _recent_scans(db: Session, limit: int = 10) -> list[RecentScanOut]:
    rows = db.execute(
        select(ScanRun).order_by(desc(ScanRun.id)).limit(limit)
    ).scalars().all()
    out: list[RecentScanOut] = []
    for r in rows:
        alerts_count: int | None = None
        if r.started_at and r.completed_at:
            # Gli alert NATI durante la scansione (FA-100). Su `triggered_at`
            # contava anche ogni alert che la scansione aveva solo rivisto.
            alerts_count = db.execute(
                select(func.count()).select_from(Alert).where(
                    Alert.emitted_at >= r.started_at,
                    Alert.emitted_at <= r.completed_at,
                )
            ).scalar_one()
        duration_s: float | None = None
        if r.started_at and r.completed_at:
            duration_s = (r.completed_at - r.started_at).total_seconds()
        out.append(RecentScanOut(
            id=r.id,
            status=r.status,
            phase=r.phase,
            trigger=r.trigger,
            started_at=_iso_utc(r.started_at),
            completed_at=_iso_utc(r.completed_at),
            duration_s=duration_s,
            progress_done=r.progress_done,
            progress_total=r.progress_total,
            alerts_count=alerts_count,
            error_message=r.error_message,
            stocks_scanned=r.stocks_scanned,
            stocks_skipped=r.stocks_skipped,
        ))
    return out


def _sources_payload(sources: list | None = None) -> list[dict]:
    """Catalog-enriched data-source snapshot. Includes every known source
    (idle entries with zero counts) plus rate-limit usage when applicable.
    Accepts a pre-built `full_snapshot()` so callers that also feed the
    rollup don't snapshot twice."""
    if sources is None:
        sources = source_catalog.full_snapshot()
    return [
        {
            "source": s.source, "op": s.op, "label": s.label, "role": s.role,
            "per_minute_limit": s.per_minute_limit,
            "per_day_limit": s.per_day_limit,
            "notes": s.notes,
            "success": s.success, "failure": s.failure,
            "success_rate": s.success_rate,
            "last_success_at": s.last_success_at,
            "last_failure_at": s.last_failure_at,
            "last_failure_reason": s.last_failure_reason,
            "health": s.health,
            "calls_last_minute": s.calls_last_minute,
            "calls_last_day": s.calls_last_day,
            "log_match": s.log_match,
        }
        for s in sources
    ]


def _gap_suggestions() -> list[dict]:
    """Gap-analysis hints (an op whose EVERY source is failing/degraded →
    fallback suggestion). Previously served by the dedicated
    /api/health/data-sources endpoint, which duplicated this snapshot —
    the endpoint was deleted and its one useful half folded in here."""
    return [
        {"op": g.op, "why": g.why, "suggestion": g.suggestion}
        for g in data_source_metrics.analyse_gaps()
    ]


@router.get("/health", response_model=PlatformHealthOut)
def health_snapshot(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> PlatformHealthOut:
    sources = source_catalog.full_snapshot()
    breaker = yfinance_health.status()
    # Merged view: every REGISTERED job (next_run_time + trigger) joined with
    # its event stats — jobs are visible BEFORE their first run/error.
    scheduler_jobs = health_rollup.scheduler_jobs_payload()
    scans = _recent_scans(db)
    overall, reasons = health_rollup.compute_rollup(
        sources=sources, breaker=breaker, scheduler=scheduler_jobs, scans=scans
    )
    # Transition push (best-effort, self-gated on state change + cooldown).
    health_rollup.maybe_notify_transition(overall, reasons)
    return PlatformHealthOut(
        data_sources=_sources_payload(sources),
        yfinance_breaker=breaker,
        scheduler=[SchedulerJobStatOut(**s) for s in scheduler_jobs],
        scans=scans,
        cache=cache_metrics.snapshot(),
        overall=overall,
        reasons=reasons,
        suggestions=_gap_suggestions(),
        data_health=_data_health(db),
        deploy=_deploy_health(),
        verification=_verification(),
        uso_pagine=_uso_pagine(db),
        catalogo=_catalogo(db),
        macro_copertura=_copertura_macro(db),
    )


def _copertura_macro(db: Session) -> list[MacroCoperturaOut] | None:
    """Fin dove arriva il calendario macro (FA-216). Una lettura che fallisce
    dice NON SO e non toglie lo snapshot."""
    try:
        voci = orizzonte_macro_service.copertura(db, datetime.now(UTC).date())
    except Exception as exc:  # noqa: BLE001 — la salute non dipende da questo
        logger.warning(f"[platform] copertura macro non leggibile: {exc}")
        return None
    return [MacroCoperturaOut.model_validate(v, from_attributes=True) for v in voci]


def _catalogo(db: Session) -> CatalogoOut | None:
    """I titoli fermi e i dati mancanti del catalogo. Come l'uso delle pagine:
    una lettura che fallisce dice NON SO e non toglie lo snapshot."""
    try:
        c = catalogo_fermi_service.catalogo(db)
    except Exception as exc:  # noqa: BLE001 — la salute non dipende da questo
        logger.warning(f"[platform] catalogo non leggibile: {exc}")
        return None
    return CatalogoOut(
        totale=c.totale,
        senza_settore=c.senza_settore,
        senza_capitalizzazione=c.senza_capitalizzazione,
        fermi=[
            TitoloFermoOut(
                ticker=f.ticker, nome=f.nome, borsa=f.borsa,
                ultima_barra=f.ultima_barra.isoformat() if f.ultima_barra else None,
                tentativi=f.tentativi,
                ultimo_tentativo=f.ultimo_tentativo.isoformat() if f.ultimo_tentativo else None,
                indici=f.indici, in_posizione=f.in_posizione, preferito=f.preferito,
            )
            for f in c.fermi
        ],
    )


def _uso_pagine(db: Session) -> UsoPagineOut | None:
    """Il contatore d'uso (FA-114). Una lettura che fallisce non toglie lo
    snapshot intero: la scheda dice NON SO e le altre restano."""
    try:
        r = uso_pagine_service.riepilogo(db)
    except Exception as exc:  # noqa: BLE001 — la salute non dipende da questo
        logger.warning(f"[platform] uso delle pagine non leggibile: {exc}")
        return None
    return UsoPagineOut(
        dal=r.dal.isoformat() if r.dal else None,
        oggi=r.oggi.isoformat(),
        rotte=[
            UsoRottaOut(rotta=u.rotta, ultimi_7=u.ultimi_7, ultimi_30=u.ultimi_30,
                        ultimo_giorno=u.ultimo_giorno.isoformat())
            for u in r.rotte
        ],
    )


def _deploy_health() -> DeployHealthOut:
    """Which commit this process is running, and for how long."""
    import os
    import time

    started = getattr(_deploy_health, "_boot", None)
    if started is None:
        started = _deploy_health._boot = time.time()  # noqa: SLF001
    # Provenienza: cosa l'immagine puo' dimostrare di se'. Proprietario unico
    # della regola di eta' e della soglia e' `image_provenance` — qui si legge
    # soltanto. Mai solleva: in sviluppo il file non esiste e i campi restano
    # None, che significa NON SO e non «fresca».
    prov = image_provenance.read_provenance()
    apt_date = prov.apt_security_date if prov else None
    return DeployHealthOut(
        git_sha=os.environ.get("GIT_SHA") or None,
        uptime_seconds=int(time.time() - started),
        started_at=datetime.fromtimestamp(started, UTC).isoformat(),
        apt_layer_built_at=(
            prov.apt_layer_built_at.isoformat()
            if prov and prov.apt_layer_built_at
            else None
        ),
        apt_security_date=apt_date.isoformat() if apt_date else None,
        apt_age_days=image_provenance.apt_age_days(apt_date),
        apt_stale=image_provenance.is_stale(apt_date),
    )


def _verification() -> VerificationOut:
    """Gli arretrati che i cancelli fanno rispettare, letti dall'immagine.

    Mai solleva: una linea di base assente diventa `None`, che significa NON SO
    e non «nessun arretrato».
    """
    def _out(a):
        if a is None:
            return None
        return ArretratoOut(conteggio=a.conteggio, totale=a.totale, perche=a.perche)

    return VerificationOut(
        codice_mai_eseguito=_out(verification_posture.codice_mai_eseguito()),
        violazioni_a11y=_out(verification_posture.violazioni_a11y()),
        mutanti_sopravvissuti=_out(verification_posture.mutanti_sopravvissuti()),
    )


def _data_health(db: Session) -> DataHealthOut:
    """Freshness + inventory, read straight from the DB.

    Reads the SAME questions the Prometheus gauges answer, but from SQL rather
    than from the gauges: a gauge only holds what the last refresh wrote, so
    reading it here would serve a value up to a scan old and give no way to
    tell. These are indexed max()/count() over one table each.

    Never raises. This block sits inside the platform-health payload and a
    failed sub-query must degrade to a null field, not blank the whole page —
    each one is isolated so one broken table cannot take the others with it.
    """
    from sqlalchemy import text

    from app.core.app_metrics import BASIS_BREAKS
    from app.core.config import settings

    out = DataHealthOut()

    def _q(fn, label: str):
        try:
            return fn()
        except Exception as exc:  # noqa: BLE001
            logger.warning(f"[platform-health] {label} non disponibile: {exc}")
            return None

    def _age(sql: str) -> int | None:
        """Giorni dalla riga piu' recente, calcolati in PYTHON.

        La differenza di date NON si fa in SQL qui. Postgres valuta
        `CURRENT_DATE - MAX(date)` come giorni interi, ma SQLite tratta le date
        come stringhe: la stessa espressione non fallisce, sottrae due stringhe
        e restituisce un numero privo di senso. Un'eta' SBAGLIATA e' peggio di
        un'eta' assente, e nessun test l'avrebbe vista perche' il campo si
        popola comunque. (Il cast Postgres `::date` invece esplode su SQLite,
        ed e' cosi' che il problema e' emerso.)
        """
        v = db.execute(text(sql)).scalar()
        if v is None:
            return None
        if isinstance(v, str):
            v = datetime.fromisoformat(v.replace("Z", "+00:00"))
        d = v.date() if isinstance(v, datetime) else v
        return (datetime.now(UTC).date() - d).days

    out.ohlcv_age_days = _q(
        lambda: _age("SELECT MAX(date) FROM ohlcv_daily"), "eta ohlcv")
    out.macro_age_days = _q(
        lambda: _age("SELECT MAX(date) FROM macro_observations"), "eta macro")
    # `triggered_at` di proposito (FA-100): l'eta' dice se la scansione TOCCA
    # ancora gli alert, e una revisione lo prova quanto una nascita.
    out.alert_age_days = _q(
        lambda: _age("SELECT MAX(triggered_at) FROM alerts"), "eta alert")
    out.catalog_stocks = _q(
        lambda: int(db.execute(text("SELECT COUNT(*) FROM stocks")).scalar_one()), "catalogo")
    out.stale_ohlcv_stocks = _q(
        lambda: int(db.execute(text(
            "SELECT COUNT(*) FROM stocks s WHERE (SELECT MAX(date) FROM ohlcv_daily o"
            " WHERE o.stock_id = s.id) < CURRENT_DATE - :w"
        ), {"w": STALE_OHLCV_WINDOW_DAYS}).scalar_one()), "ohlcv stantii")

    def _setups() -> None:
        rows = db.execute(text(
            "SELECT status, COUNT(*) FROM stock_setups GROUP BY status")).all()
        by = {str(k): int(v) for k, v in rows}
        out.setups_active = by.get("active", 0)
        out.setups_converted = by.get("converted", 0)
        out.setups_expired = by.get("expired", 0)
    _q(_setups, "setup")

    out.api_keys = {
        "fred": bool((settings.fred_api_key or "").strip()),
        "finnhub": bool((settings.finnhub_api_key or "").strip()),
        "marketaux": bool((settings.marketaux_api_key or "").strip()),
    }
    # The one value that IS read from its gauge: recomputing it here would run
    # the real detector over every stock's series inside a page load. The daily
    # job owns it; `None` until that job has run once since boot.
    try:
        v = BASIS_BREAKS._value.get()  # noqa: SLF001
        out.basis_breaks = int(v) if v is not None else None
    except Exception:  # noqa: BLE001
        out.basis_breaks = None
    return out


@router.get("/source-health", response_model=list[DegradedSourceOut])
def source_health_by_op(
    op: str = Query(..., description="Tipo di dato, es. news / fundamentals / live_quote"),
    _user: User = Depends(get_current_user),
) -> list[DegradedSourceOut]:
    """Le fonti NON sane che alimentano un tipo di dato.

    Voce 4.4 del piano, audit §7.5: Salute sapeva che Marketaux era fuori
    servizio e la scheda News mostrava solo meno articoli, quindi il degrado
    era visibile solo a chi andava a cercarlo. Un'assenza inspiegata e peggio
    di un'assenza spiegata — la stessa distinzione fra `—` e `0` che il repo
    applica ai numeri.

    ⚠️ Deliberatamente STRETTO, e non e il ritorno di `/api/health/data-sources`:
    quell'endpoint fu cancellato perche duplicava l'INTERO snapshot. Qui il
    contratto e quattro campi sulle sole righe non sane, pensato per una scheda
    di prodotto — nessun contatore, nessuna quota, nessun timestamp, nessun
    motivo d'errore.

    ⚠️ Un `op` sconosciuto e un 422, non una lista vuota. Vuota significa
    «tutto sano», quindi un refuso nel frontend renderebbe una scheda muta per
    sempre e nessuno lo vedrebbe: e la forma del test vero di niente, applicata
    a un contratto invece che a un'asserzione.
    """
    ops = source_catalog.known_ops()
    if op not in ops:
        raise HTTPException(
            status_code=422,
            detail=f"op sconosciuto: {op!r}. Tipi noti: {', '.join(sorted(ops))}",
        )
    return [
        DegradedSourceOut(source=s.source, label=s.label, role=s.role, health=s.health)
        for s in source_catalog.degraded_for_op(op)
    ]


@router.get("/signal-drift", response_model=SignalDriftOut)
def signal_drift(
    window_days: Annotated[int, Query(ge=7, le=365)] = 90,
    min_n: Annotated[int, Query(ge=1, le=500)] = 30,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> SignalDriftOut:
    """Per-detector signal DRIFT / DECAY monitor (read-only, computed on demand).

    Compares each detector's REALISED recent hit-rate (over MATURED signal
    alerts, read from the `signal_outcomes` warehouse — `abs_hit` is labeled
    with the same definition the calibration was built on) against its
    CALIBRATED base rate, and flags drift when the base rate falls outside the
    recent rate's Wilson 95% confidence interval (and the matured sample clears
    `min_n`). Tells us WHEN to retune a detector on evidence, instead of
    continuously. Sorted by descending |delta|. Outcomes mature at scan end, so
    the window reflects the warehouse "as of the last scan".

      window_days  rolling window of matured alerts to measure (calendar days)
      min_n        minimum matured sample before a detector can be flagged
    """
    rows = signal_drift_service.compute_signal_drift(
        db, window_days=window_days, min_n=min_n
    )
    summary = signal_drift_service.drift_summary(
        rows, window_days=window_days, min_n=min_n
    )
    return SignalDriftOut(summary=summary, detectors=rows)


@router.get("/ci", response_model=CorsaCiOut)
def ci_ultima_corsa(_user: User = Depends(get_current_user)) -> CorsaCiOut:
    """L'ultima corsa della CI sul ramo `cloud`, per il flusso della scheda
    Infrastruttura. Mai un 500: senza GitHub `disponibile` e' falso."""
    from app.services import ci_service  # noqa: PLC0415

    return CorsaCiOut(**ci_service.ultima_corsa())


@router.get("/infra", response_model=InfraHealthOut)
def infra_health(_user: User = Depends(get_current_user)) -> InfraHealthOut:
    """Cluster + observability rollup, read from Prometheus (read-only).

    Answers here what previously required Grafana: scrape targets up/down and
    WHICH are down, alerts firing (Watchdog excluded — it fires by design),
    pod restarts in 24h, memory against the container limit, days to
    certificate expiry, and ArgoCD's sync/health.

    Never 500s and never fakes a number: when Prometheus cannot be reached
    (any local run) `available` is false, every count is null and `error`
    says why. A card of zeros would read as a clean bill of health, which is
    the exact failure this is built to prevent — the app's own metrics target
    was down for months behind uniformly green dashboards.
    """
    return InfraHealthOut(**infra_health_service.compute_infra_health())


@router.get("/plan-performance", response_model=PlanPerformanceOut)
def plan_performance(
    min_n: Annotated[int, Query(ge=1, le=500)] = 30,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> PlanPerformanceOut:
    """Il magazzino degli esiti di PIANO, aggregato per detector (sola lettura).

    Risponde a una domanda diversa da `/detector-performance`, e le due non
    vanno confuse: quella misura se il detector prevede la deriva a orizzonte
    fisso, questa se il piano mostrato a schermo avrebbe pagato — cioe' quale
    fra stop e target e' stato toccato per primo.

    ⚠️ L'intestazione e' l'ATTESA IN R e non il tasso di successo: TP1 sta a
    R:R fino a 4,0, quindi un tasso letto da solo sembrerebbe pessimo mentre il
    sistema guadagna. Ogni riga porta le FINESTRE INDIPENDENTI e un intervallo
    largo quanto quelle giustificano; sotto due finestre non c'e' intervallo e
    il verdetto e' «non concludente», che e' la risposta vera.

    `meta.coverage` dichiara quanti alert di ogni detector NON hanno un piano:
    sei detector non emettevano un livello di invalidazione, e senza questa
    sezione la classifica li ometterebbe in silenzio.

      min_n   pavimento sotto il quale una riga e' marcata low_confidence
    """
    return PlanPerformanceOut(
        **plan_performance_service.compute_plan_performance(db, min_n=min_n)
    )


@router.get("/detector-performance", response_model=DetectorPerformanceOut)
def detector_performance(
    min_n: Annotated[int, Query(ge=1, le=500)] = 30,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> DetectorPerformanceOut:
    """Detector performance explorer (read-only, computed on demand).

    Aggregates the `signal_outcomes` warehouse into a per-detector cube:
    overall totals plus breakdowns by regime-at-signal (bull/bear/n-d), tone
    (bull/bear) and Forza band (<60 / 60-74 / >=75 / n-d). Per cell: n,
    absolute hit-rate, market-neutral hit-rate and mean forward return, with a
    `low_confidence` honesty flag when n < min_n (default 30 — the same floor
    the drift monitor uses). The `meta` envelope states the warehouse's actual
    coverage (rows, detectors present vs the 17-detector universe, date range)
    because long-horizon outcomes mature months after their signals — the UI
    must surface the partial coverage rather than imply completeness.

      min_n   per-cell sample floor below which a cell is flagged low_confidence
    """
    data = detector_performance_service.compute_detector_performance(
        db, min_n=min_n
    )
    return DetectorPerformanceOut(**data)


@router.post("/probes/run", status_code=202, dependencies=[Depends(require_json)])
def run_probes_now(
    background: BackgroundTasks,
    _user: User = Depends(get_current_user),
) -> dict:
    """Manually trigger all health probes (fast + slow). Runs in the
    BACKGROUND (returns 202 immediately) so the UI "Aggiorna" button
    can show live progress instead of a blind ~5-10s block — poll
    GET /probes/progress for {refreshing, progress_pct} (same contract
    as the pre-market card). Each probe records to
    `data_source_metrics` so the next /health snapshot reflects it.
    De-duped: a run already in flight keeps going, this is a no-op.

    Marketaux note: consumes 1 of its 100/day quota (slow set includes
    its probe), so don't hammer this."""
    from app.services import probes

    if not probes.progress()["refreshing"]:
        background.add_task(probes.run_all_probes)
    return {"accepted": True}


@router.get("/probes/progress")
def probes_progress(
    _user: User = Depends(get_current_user),
) -> dict:
    """{refreshing, progress_pct} of the manual probe run — polled by
    the Salute "Aggiorna" spinner. Same shape the pre-market card uses
    so the frontend reuses one progress component."""
    from app.services import probes

    return probes.progress()


@router.get("/logs", response_model=list[LogRecordOut])
def logs(
    level: Annotated[str | None, Query()] = None,
    module: Annotated[str | None, Query()] = None,
    search: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=2000)] = 500,
    _user: User = Depends(get_current_user),
) -> list[LogRecordOut]:
    records = log_buffer.get_snapshot(
        level=level, module=module, search=search, limit=limit
    )
    return [LogRecordOut(**r) for r in records]


@router.get("/infra-logs/sources", response_model=list[InfraLogSourceOut])
def infra_log_sources(
    _user: User = Depends(get_current_user),
) -> list[InfraLogSourceOut]:
    """What the picker may ask for. Served from the same table the query uses,
    so the UI cannot offer a source the backend would refuse."""
    return [InfraLogSourceOut(**s) for s in loki_log_service.sources_payload()]


@router.get("/infra-logs", response_model=InfraLogsOut)
def infra_logs(
    source: Annotated[str, Query()],
    level: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=1000)] = 300,
    minutes: Annotated[int, Query(ge=1, le=1440)] = 60,
    _user: User = Depends(get_current_user),
) -> InfraLogsOut:
    """Logs for one infrastructure component, from Loki.

    `source` is a KEY into a closed table, never a LogQL expression: this
    endpoint must not become an authenticated proxy for arbitrary reads of
    every namespace's output.

    A failed query returns `reachable: false` with no records rather than a
    200 with an empty list. They look identical over the wire and mean the
    opposite — a quiet component versus a log pipeline that is down.
    """
    records = loki_log_service.query(
        source, level=level, limit=limit, minutes=minutes
    )
    if records is None:
        return InfraLogsOut(source=source, reachable=False, records=[])
    return InfraLogsOut(
        source=source, reachable=True,
        records=[LogRecordOut(**r) for r in records],
    )


@router.get("/stream")
async def stream(
    request: Request,
    _user: User = Depends(get_current_user),
) -> StreamingResponse:
    """SSE stream emitting:
       - event: snapshot   (initial + every 5s)
       - event: log        (on each new log record)
       - : keepalive       (every 30s, SSE comment)
    """
    queue: asyncio.Queue[tuple[str, str]] = asyncio.Queue(maxsize=1000)
    loop = asyncio.get_running_loop()

    def on_log(record: dict) -> None:
        # Called from the loguru sink thread. Schedule the put on the
        # event loop so we cross thread boundaries safely.
        try:
            payload = json.dumps(record, default=str)

            def _enqueue() -> None:
                with contextlib.suppress(asyncio.QueueFull):
                    queue.put_nowait(("log", payload))

            loop.call_soon_threadsafe(_enqueue)
        except Exception:  # noqa: BLE001 — never break logging
            pass

    unsub = log_buffer.subscribe(on_log)

    def _read_scans() -> list[RecentScanOut]:
        # Own the session in the worker that uses it. Never retain a transaction
        # between SSE events or block the event loop on a synchronous DB call.
        from app.core.db import SessionLocal

        with SessionLocal() as db:
            return _recent_scans(db)

    async def _snapshot_payload() -> str:
        sources = source_catalog.full_snapshot()
        breaker = yfinance_health.status()
        scheduler_jobs = health_rollup.scheduler_jobs_payload()
        scans = await asyncio.to_thread(_read_scans)
        overall, reasons = health_rollup.compute_rollup(
            sources=sources, breaker=breaker,
            scheduler=scheduler_jobs, scans=scans,
        )
        # Same transition push as the REST snapshot — self-gated on state
        # change + 6h cooldown, so the 5s SSE cadence can't spam Telegram.
        # Off-loop thread: the (rare) Telegram POST must not block the SSE
        # event loop for its 10s timeout.
        await asyncio.to_thread(health_rollup.maybe_notify_transition, overall, reasons)
        snap_dict = {
            "data_sources": _sources_payload(sources),
            "yfinance_breaker": breaker,
            "scheduler": scheduler_jobs,
            "scans": [s.model_dump() for s in scans],
            "cache": cache_metrics.snapshot(),
            "overall": overall,
            "reasons": reasons,
            "suggestions": _gap_suggestions(),
        }
        return json.dumps(snap_dict, default=str)

    async def _snapshot_loop() -> None:
        while True:
            await asyncio.sleep(5.0)
            try:
                payload = await _snapshot_payload()
                queue.put_nowait(("snapshot", payload))
            except asyncio.QueueFull:
                pass
            except Exception:  # noqa: BLE001
                pass

    async def event_gen():
        snapshot_task = None
        try:
            initial = await _snapshot_payload()
            yield f"event: snapshot\ndata: {initial}\n\n"
            snapshot_task = asyncio.create_task(_snapshot_loop())
            while True:
                if await request.is_disconnected():
                    return
                try:
                    event_type, data = await asyncio.wait_for(
                        queue.get(), timeout=30.0
                    )
                except TimeoutError:
                    yield ": keepalive\n\n"
                    continue
                yield f"event: {event_type}\ndata: {data}\n\n"
        finally:
            if snapshot_task is not None:
                snapshot_task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await snapshot_task
            unsub()

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
