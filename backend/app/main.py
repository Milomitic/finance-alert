"""FastAPI application entry point."""
import threading
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from loguru import logger
from prometheus_fastapi_instrumentator import Instrumentator, metrics
from starlette.responses import JSONResponse

from app.api import alerts as alerts_router
from app.api import auth as auth_router
from app.api import calendar as calendar_router
from app.api import catalog as catalog_router
from app.api import catalogo as catalogo_router
from app.api import cruscotto as cruscotto_router
from app.api import dashboard as dashboard_router
from app.api import etoro as etoro_router
from app.api import institutionals as institutionals_router
from app.api import kpi as kpi_router
from app.api import market as market_router
from app.api import market_detail as market_detail_router
from app.api import multi_tf as multi_tf_router
from app.api import platform_health as platform_health_router
from app.api import positions as positions_router
from app.api import preferiti as preferiti_router
from app.api import price_alerts as price_alerts_router
from app.api import rule_performance as rule_performance_router
from app.api import rum as rum_router
from app.api import scan_log as scan_log_router
from app.api import scores as scores_router
from app.api import sectors as sectors_router
from app.api import setups as setups_router
from app.api import spotlight as spotlight_router
from app.api import stock_drawings as stock_drawings_router
from app.api import stocks as stocks_router
from app.api import studio as studio_router
from app.api import titolo_confronti as titolo_confronti_router
from app.api import uso as uso_router
from app.api.deps import get_current_user, require_json
from app.core.config import settings
from app.core.errors import UpstreamError
from app.core.logging import configure_logging, hydrate_log_buffer_from_disk
from app.models import User
from app.scheduler import get_scheduler, start_scheduler, stop_scheduler
from app.services import scan_lock

configure_logging()


def _cleanup_orphan_scans() -> None:
    """Mark any ScanRun still in 'running' state at startup as failed.

    Rationale: backend processes are uvicorn workers. If the previous instance
    crashed mid-scan (or was killed by `taskkill`), the row stays 'running'
    forever — the UI shows a phantom scan with a duration counter that grows
    indefinitely and the user can't trigger a new scan. Sweeping at startup
    closes the loop deterministically.

    Uses last_progress_at (or started_at as fallback) for the message so the
    user can tell how far the orphan got before dying.
    """
    from datetime import UTC, datetime

    from sqlalchemy import select

    from app.core.db import SessionLocal
    from app.models import ScanRun
    from app.scheduler.jobs.cleanup_orphan_scans_job import _STALE_AFTER_MINUTES

    with SessionLocal() as db:
        orphans = db.execute(
            select(ScanRun).where(ScanRun.status == "running")
        ).scalars().all()
        if not orphans:
            return
        now = datetime.now(UTC)
        closed_ids: list[int] = []
        kept_ids: list[int] = []
        for r in orphans:
            ref = r.last_progress_at or r.started_at
            if ref is not None and ref.tzinfo is None:
                ref = ref.replace(tzinfo=UTC)
            elapsed_min = int((now - ref).total_seconds() / 60) if ref else 999
            # Heartbeat-aware: a 'running' row with a RECENT heartbeat is
            # likely still alive in an EXTERNAL process (e.g. a scoped backfill
            # launched outside uvicorn). Restarting uvicorn must NOT false-fail
            # it — the row's heartbeat keeps advancing and the scan completes
            # and self-marks 'success'. Only close genuinely-stale rows here;
            # the periodic cleanup_orphan_scans_job catches any that go stale
            # later. (Same _STALE_AFTER_MINUTES threshold so the two agree.)
            if elapsed_min < _STALE_AFTER_MINUTES:
                kept_ids.append(r.id)
                continue
            r.status = "failed"
            r.phase = None
            r.error_message = (
                f"Backend riavviato durante lo scan (ultimo heartbeat ~{elapsed_min}min fa). "
                "Cleanup automatico all'avvio."
            )
            r.completed_at = now
            closed_ids.append(r.id)
        db.commit()
        if closed_ids:
            logger.warning(
                f"[startup] cleaned up {len(closed_ids)} orphan ScanRun row(s) "
                f"(ids={closed_ids})"
            )
        if kept_ids:
            logger.info(
                f"[startup] left {len(kept_ids)} ScanRun(s) running — recent "
                f"heartbeat, likely an external-process scan (ids={kept_ids})"
            )


def _hydrate_fetch_caches() -> None:
    """Restore L1 caches da L2. Logga timing + count di righe corrotte
    skippate, così una L2 sempre più sporca emerge nelle metriche."""
    import time as _time

    from app.services import (
        live_quote_service,
        stock_fundamentals_service,
        stock_news_service,
    )

    t0 = _time.perf_counter()
    try:
        n_fund_ok, n_fund_skip = stock_fundamentals_service.hydrate_l1_from_db()
        n_news_ok, n_news_skip = stock_news_service.hydrate_l1_from_db()
        # Live-quote snapshots: makes the first page load after a restart
        # instant instead of a cold fan-out to a rate-limited Yahoo.
        live_quote_service.hydrate_l2_snapshots()
    except Exception as exc:  # noqa: BLE001 — boot-time best effort
        logger.warning(f"[startup] L1 hydration failed (non-fatal): {exc}")
        return

    elapsed_ms = (_time.perf_counter() - t0) * 1000
    if n_fund_ok or n_news_ok or n_fund_skip or n_news_skip:
        logger.info(
            f"[startup] L1 hydrated in {elapsed_ms:.0f}ms: "
            f"fundamentals={n_fund_ok} (skipped {n_fund_skip}), "
            f"news={n_news_ok} (skipped {n_news_skip})"
        )



def _warm_premarket_on_boot() -> None:
    """Pre-market cache lives in-process, so a backend restart blanks it
    → the pre-market card vanishes (its only refresh button is INSIDE
    the card, so the user has no manual recourse) until the 5-min
    scheduler tick. Kick one refresh at boot, in a daemon thread so
    startup isn't blocked. Reuses the scheduler job verbatim — it
    self-gates to the US pre-market window and no-ops cheaply
    otherwise, so this is safe to call unconditionally on every boot."""
    import os

    # Mai un thread di riscaldamento dal ciclo di vita di un TestClient: vedi
    # la nota in `_warm_sector_performance_on_boot`.
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    try:
        from app.scheduler.jobs.refresh_premarket import (
            run_refresh_premarket,
        )
        threading.Thread(
            target=run_refresh_premarket,
            name="premarket-boot-warm",
            daemon=True,
        ).start()
    except Exception as exc:  # noqa: BLE001 — never block startup
        logger.warning(f"[startup] premarket warm skipped: {exc}")


def _warm_home_cache_on_boot() -> None:
    """FA-179, fase B: dopo un rilascio la prima apertura della home non
    paga il riepilogo a freddo (6,3 s). In un thread, e spento sotto i test
    come gli altri lavori d'avvio."""
    import os

    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    try:
        from app.scheduler.jobs.riscalda_cache_home import run_riscalda_cache_home
        from app.scheduler.jobs.riscalda_dettagli import run_riscalda_dettagli

        def riscalda() -> None:
            run_riscalda_cache_home()
            run_riscalda_dettagli()  # FA-181, dopo la home: e' la pagina che si apre prima
            from app.services import studio_domande_oggi  # noqa: PLC0415

            studio_domande_oggi.ricalcola()  # le domande dello Studio, dopo le serie calde

        threading.Thread(target=riscalda, name="home-boot-warm", daemon=True).start()
    except Exception as exc:  # noqa: BLE001 — never block startup
        logger.warning(f"[startup] riscaldamento della home saltato: {exc}")


def _warm_sector_performance_on_boot() -> None:
    """L'andamento dei settori costa decine di secondi a freddo nel worker vivo
    (`sector_performance_service`): lo si precalcola all'avvio, in un thread,
    cosi' la tabella di /sectors e i dettagli rispondono subito anche dopo un
    rilascio.

    ⚠️ Mai sotto pytest. Il thread legge `app.core.db.SessionLocal` quando
    gira, non quando parte, e sopravvive al test che l'ha avviato: se il test
    successivo nello stesso processo sostituisce `SessionLocal` con la propria
    connessione SQLite in memoria, il thread la usa INSIEME al test e SQLite
    cade con un segmentation fault. Successo in CI il 2026-11-14, due volte su
    tre, su test che non c'entravano (`test_list_sectors_basic`,
    `test_stream_requires_auth`): il processo muore nel test che sta girando,
    non in quello che ha lasciato il thread acceso. Stessa guardia degli altri
    lavori d'avvio."""
    import os

    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    try:
        from app.api.sectors import SECTOR_ETF_PROXY
        from app.services import sector_performance_service

        def _lancia() -> None:
            n = sector_performance_service.precalcola(SECTOR_ETF_PROXY)
            logger.info(f"[startup] andamento di {n} settori precalcolato")

        threading.Thread(target=_lancia, name="settori-boot-warm", daemon=True).start()
    except Exception as exc:  # noqa: BLE001 — never block startup
        logger.warning(f"[startup] precalcolo dei settori saltato: {exc}")


#: Quanto aspettare prima di dichiarare morta una scansione rimasta 'running'
#: all'avvio. Una scansione viva batte l'heartbeat almeno ogni 5 secondi
#: (`heartbeat_pulse`), quindi 150 secondi fermi non sono una pausa; ed e' meno
#: dei 5 minuti dopo cui la pulizia periodica la chiuderebbe da sola.
_RECOVERY_WAIT_SECONDS = 150.0

#: Il prefisso con cui `_cleanup_orphan_scans` chiude all'avvio una scansione
#: il cui heartbeat era gia' fermo da oltre 5 minuti.
_CLOSED_BY_RESTART = "Backend riavviato"

#: Il messaggio con cui il recupero chiude una scansione uccisa dal riavvio.
#: ⚠️ Il prefisso e' in `app_metrics.NOT_A_PIPELINE_FAILURE`: un rilascio non
#: deve contare come guasto nella serie di fallimenti (FA-079 #7).
_INTERRUPTED_BY_RESTART = "Interrotta da un riavvio del backend; rilanciata automaticamente."


def _running_alert_scans(db) -> dict:
    """{id: last_progress_at} delle scansioni di segnali ancora 'running'."""
    from sqlalchemy import select

    from app.models.scan_run import KIND_ALERTS_SCAN, ScanRun

    return dict(db.execute(
        select(ScanRun.id, ScanRun.last_progress_at).where(
            ScanRun.kind == KIND_ALERTS_SCAN, ScanRun.status == "running"
        )
    ).all())


def _last_scan_was_closed_by_restart(db) -> bool:
    """L'ULTIMA scansione di segnali e' stata chiusa da `_cleanup_orphan_scans`
    in questo avvio, cioe' e' morta con il processo precedente."""
    from sqlalchemy import select

    from app.models.scan_run import KIND_ALERTS_SCAN, ScanRun

    ultima = db.execute(
        select(ScanRun.status, ScanRun.error_message)
        .where(ScanRun.kind == KIND_ALERTS_SCAN)
        .order_by(ScanRun.started_at.desc(), ScanRun.id.desc())
        .limit(1)
    ).first()
    return bool(
        ultima and ultima[0] == "failed" and (ultima[1] or "").startswith(_CLOSED_BY_RESTART)
    )


def _recover_interrupted_scans(snapshot: dict) -> None:
    """Thread del recupero: dopo l'attesa, rilancia se le scansioni 'running'
    trovate all'avvio non hanno piu' battuto l'heartbeat.

    ⚠️ L'attesa distingue due casi che all'avvio sono identici: una scansione
    uccisa dal riavvio e una viva in un ALTRO processo (in sviluppo, uno script
    lanciato fuori da uvicorn — il motivo per cui `_cleanup_orphan_scans` non
    chiude le righe con heartbeat recente). Rilanciare la seconda vorrebbe dire
    due scansioni in parallelo.
    """
    import time
    from datetime import UTC, datetime

    from app.core import app_metrics
    from app.core.db import SessionLocal
    from app.models.scan_run import ScanRun

    time.sleep(_RECOVERY_WAIT_SECONDS)
    try:
        with SessionLocal() as db:
            morte = []
            for run_id, battito in snapshot.items():
                r = db.get(ScanRun, run_id)
                if r is None or r.status != "running":
                    continue          # finita da sola: era viva altrove
                if r.last_progress_at != battito:
                    continue          # l'heartbeat si e' mosso: e' viva altrove
                morte.append(r)
            if not morte:
                logger.info("[startup] le scansioni 'running' erano vive — nessun recupero")
                return
            adesso = datetime.now(UTC)
            for r in morte:
                r.status = "failed"
                r.phase = None
                r.current_target = None
                r.error_message = _INTERRUPTED_BY_RESTART
                r.completed_at = adesso
            db.commit()
            app_metrics.refresh_failure_streak_gauge(db)
            ids = [r.id for r in morte]
    except Exception as exc:  # noqa: BLE001 — never crash a daemon thread silently
        logger.warning(f"[startup] recupero della scansione interrotta saltato: {exc}")
        return

    from app.scheduler.jobs.scan_alerts import run_scan_alerts

    logger.warning(f"[startup] scansione/i {ids} uccise dal riavvio — la rilancio")
    run_scan_alerts()


def _catch_up_scan_on_boot() -> None:
    """Local-first timeliness fix. The in-process scan cron only fires while
    the backend is running, so on a desktop machine that's off overnight the
    nightly scan is silently missed and signals surface days late (only on the
    user's next manual scan — the "rilevato in ritardo" complaint). On boot,
    if the last SUCCESSFUL scan is older than settings.scan_startup_stale_hours,
    kick a full scan in a daemon thread so opening the app detects the signals
    from the days the machine was off — without blocking startup."""
    import os
    from datetime import UTC, datetime, timedelta

    from app.core.config import settings

    # Never kick a real universe scan from a test's TestClient lifespan.
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    stale_hours = settings.scan_startup_stale_hours
    if stale_hours <= 0:
        return
    try:
        from app.core.db import SessionLocal
        from app.models.scan_run import last_successful_completed_at

        # ⚠️ PRIMA della freschezza: una scansione uccisa da un riavvio
        # (FA-079 #6). Con la freschezza sola, un rilascio che ammazza la
        # scansione delle 23:30 lascerebbe come «ultima riuscita» quella delle
        # 18:30, meno di 16 ore prima, e la notte andrebbe persa fino al
        # giorno dopo. Far aspettare lo spegnimento del pod non e' l'alternativa:
        # con una replica sola l'app resterebbe irraggiungibile per tutta la
        # scansione, a ogni rilascio.
        with SessionLocal() as db:
            interrotte = _running_alert_scans(db)
            chiusa_all_avvio = _last_scan_was_closed_by_restart(db)
        if interrotte:
            logger.info(
                f"[startup] {len(interrotte)} scansione/i ancora 'running' "
                f"(ids={sorted(interrotte)}): fra {int(_RECOVERY_WAIT_SECONDS)}s "
                "verifico se sono morte col riavvio"
            )
            threading.Thread(
                target=_recover_interrupted_scans,
                args=(interrotte,),
                name="scan-boot-recovery",
                daemon=True,
            ).start()
            return
        if chiusa_all_avvio:
            from app.scheduler.jobs.scan_alerts import run_scan_alerts

            logger.warning(
                "[startup] l'ultima scansione e' stata chiusa da questo riavvio — la rilancio"
            )
            threading.Thread(
                target=run_scan_alerts, name="scan-boot-recovery", daemon=True
            ).start()
            return

        # ⚠️ Non un ORDER BY completed_at DESC: su Postgres i NULL vengono
        # primi e ogni ricreazione del pod lanciava una scansione completa.
        # Vedi il docstring di `last_successful_completed_at`.
        with SessionLocal() as db:
            done = last_successful_completed_at(db)
        fresh = False
        if done is not None:
            if done.tzinfo is None:
                done = done.replace(tzinfo=UTC)
            fresh = (datetime.now(UTC) - done) < timedelta(hours=stale_hours)
        if fresh:
            logger.info("[startup] last scan is fresh — skipping catch-up")
            return

        # Don't pile a catch-up on top of a scan the user already kicked: two
        # concurrent scans both run fetch_and_upsert and deadlock SQLite
        # ('database is locked'). run_scan_alerts also guards via the slot, but
        # skipping here avoids even spawning a thread that would immediately bail.
        from app.services import scan_lock

        if scan_lock.is_running():
            logger.info("[startup] a scan is already running — skipping catch-up")
            return

        from app.scheduler.jobs.scan_alerts import run_scan_alerts
        logger.info("[startup] last scan stale/absent — kicking catch-up scan")
        threading.Thread(
            target=run_scan_alerts,
            name="scan-boot-catchup",
            daemon=True,
        ).start()
    except Exception as exc:  # noqa: BLE001 — never block startup
        logger.warning(f"[startup] catch-up scan skipped: {exc}")


def _run_institutionals_catchup() -> None:
    """Thread target for `_catch_up_institutionals_on_boot`: run BOTH weekly
    refresh jobs, sequentially (SQLite has a single writer — running them
    concurrently only adds lock churn; the cron spacing sat 04:00/04:30
    exists for the same reason). One source failing must not block the
    other, hence the per-job guard."""
    from app.scheduler.jobs.refresh_institutionals import run_refresh_institutionals
    from app.scheduler.jobs.refresh_sec_13f import run_refresh_sec_13f

    for job in (run_refresh_institutionals, run_refresh_sec_13f):
        try:
            job()
        except Exception as exc:  # noqa: BLE001 — best-effort catch-up
            logger.warning(
                f"[startup] institutionals catch-up job "
                f"{job.__name__} failed: {exc}"
            )


def _catch_up_institutionals_on_boot() -> None:
    """Same local-first fix as `_catch_up_scan_on_boot`, for the weekly
    institutional crons (sat 04:00 Dataroma + 04:30 SEC 13F): on a desktop
    that's off on Saturday mornings those jobs never fire and the 13F
    snapshot silently ages. On boot, if the newest `institutional_filings`
    row is older than 8 days, kick both refresh jobs in a daemon thread —
    best-effort, never blocking startup. The misfire_grace_time on the two
    cron registrations covers the laptop-asleep-at-04:00 case; this covers
    the machine-fully-off case."""
    import os

    # Never kick real scraper jobs from a test's TestClient lifespan.
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    try:
        from app.core.db import SessionLocal
        from app.services.institutional_service import filings_refresh_is_stale

        with SessionLocal() as db:
            if not filings_refresh_is_stale(db):
                logger.info(
                    "[startup] institutional filings are fresh — skipping catch-up"
                )
                return
        logger.info(
            "[startup] institutional filings stale/absent — kicking refresh catch-up"
        )
        threading.Thread(
            target=_run_institutionals_catchup,
            name="institutionals-boot-catchup",
            daemon=True,
        ).start()
    except Exception as exc:  # noqa: BLE001 — never block startup
        logger.warning(f"[startup] institutionals catch-up skipped: {exc}")


def _ensure_admin_on_boot() -> None:
    """Provision the admin login from ADMIN_PASSWORD_HASH (no-op when unset or
    already in sync). Makes a fresh deployment with an empty DB log-in-able
    without a manual step — the K8s chart feeds the env var via its Secret."""
    import os

    # Never touch the real dev DB from a test's TestClient lifespan.
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    try:
        from app.services.auth_service import ensure_admin_user

        ensure_admin_user()
    except Exception as exc:  # noqa: BLE001 — boot-time best effort
        logger.warning(f"[startup] ensure admin user failed (non-fatal): {exc}")


def _ensure_hand_picked_on_boot() -> None:
    """Rimette in catalogo le righe scelte a mano (ADR asiatici + YINN).

    ⚠️ Esisteva gia' lo script — `app.scripts.seed_asia_adr` — e non era mai
    stato eseguito in produzione, quindi YINN non si trovava dalla barra di
    ricerca: la riga non c'era. Uno script che va lanciato a mano viene
    lanciato quando qualcuno se lo ricorda, che e' la stessa ragione per cui il
    drill di ripristino e' diventato un CronJob.

    Stessa forma di `_ensure_admin_on_boot`: idempotente (upsert per riga), a
    costo trascurabile (~15 righe, nessuna rete), e best-effort — un catalogo
    che non si semina non deve impedire all'app di partire.

    ⚠️ E' ristretto ALLE RIGHE volute, non ai file: `direxion_etfs.csv`
    dichiara 36 prodotti di cui 26 tolti dalla potatura, e riseminare il file
    intero li riporterebbe dentro tutti, in silenzio. Il filtro vive dentro lo
    script (`SOLO_DA_DIREXION`) ed e' li' che va cambiato.

    Lo storico arriva da se': una riga senza barre entra nel gruppo `backfill`
    del piano OHLCV e paga il download alla prima scansione utile.
    """
    import os

    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    try:
        from app.scripts.seed_asia_adr import run as semina_scelti_a_mano

        semina_scelti_a_mano()
    except Exception as exc:  # noqa: BLE001 — boot-time best effort
        logger.warning(f"[startup] semina delle righe scelte a mano saltata: {exc}")


def _hydrate_revoked_sessions() -> None:
    """Restore the session revocation list from the DB.

    Without this the list lives only in process memory, so a restart un-revokes
    every token someone deliberately logged out of — for the remaining
    `session_max_age_days`, seven days. And a restart is not rare here: every
    deploy is one, and the GitOps loop deploys on every push to `cloud`.

    Best-effort like the caches above: an unreachable table must not stop the
    app from booting. The failure mode is the OLD behaviour, not a worse one.
    """
    from app.core.db import SessionLocal
    from app.core.security import hydrate_revoked
    from app.services import session_revocation_service

    try:
        with SessionLocal() as db:
            purged = session_revocation_service.purge_expired(db)
            entries = session_revocation_service.load_active(db)
        total = hydrate_revoked(entries)
        if entries or purged:
            logger.info(
                f"[startup] revocations restored: {len(entries)} active "
                f"({total} in memory), {purged} expired rows purged"
            )
    except Exception as exc:  # noqa: BLE001 — boot-time best effort
        logger.warning(f"[startup] revocation hydration failed (non-fatal): {exc}")


def _hydrate_run_metrics() -> None:
    """Restore `finance_alert_last_successful_run_timestamp_seconds` from the DB.

    A Prometheus gauge lives in process memory and starts empty, so without
    this a restart would report "no successful scan" — including the OOM
    restart the alert on this metric exists to detect. The metric would then
    fire a second, false alarm about scanning at exactly the moment a real
    incident was already being handled. `scan_runs` already knows the answer;
    the gauge is a projection of it.
    """
    from app.core import app_metrics
    from app.core.db import SessionLocal

    # Cache occupancy is read at scrape time, so registering the collector is
    # all that is needed — see its note in app_metrics for why the numbers are
    # not maintained by the caches themselves.
    app_metrics.register_cache_collector()
    try:
        with SessionLocal() as db:
            app_metrics.hydrate_from_db(db)
            # Dopo `_cleanup_orphan_scans`, che gira prima nel lifespan: le
            # righe chiuse all'avvio sono gia' nel conto (FA-079 #7).
            app_metrics.refresh_failure_streak_gauge(db)
            app_metrics.refresh_stale_ohlcv_gauge(db)
            app_metrics.refresh_data_health_gauges(db)
    except Exception as exc:  # noqa: BLE001 — boot-time best effort
        logger.warning(f"[startup] run-metrics hydration failed (non-fatal): {exc}")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    # Fail FAST, not at first login. Without this, an empty SECRET_KEY lets the
    # app boot happily and only blows up (RuntimeError in _serializer) the first
    # time someone tries to log in — i.e. in front of a user, not at deploy. In
    # production a missing key is a hard stop; dev/.env may legitimately leave it
    # blank (the test fixture and localhost bootstrap fill it in).
    if not settings.is_dev and not settings.secret_key:
        raise RuntimeError(
            "SECRET_KEY is empty but APP_ENV is not 'development' — refusing to "
            "start. Set it in the finance-alert-prod Secret (see "
            "infra/oci/recreate-app-secret.sh)."
        )
    _cleanup_orphan_scans()
    _ensure_admin_on_boot()
    _ensure_hand_picked_on_boot()
    _hydrate_fetch_caches()
    _hydrate_run_metrics()
    _hydrate_revoked_sessions()
    # Pre-fill the live-log ring buffer from the on-disk log tail so the
    # Salute log view (and its per-source filter) survives restarts.
    hydrate_log_buffer_from_disk()
    # Restore operational state so a kill+restart doesn't blank the Salute page:
    # data-source health/outage counters, scheduler job history, and the yfinance
    # breaker (the 4 fallback breakers already persist via breakers.json).
    from app.services import data_source_metrics, scheduler_metrics, yfinance_health
    data_source_metrics.load_from_disk()
    scheduler_metrics._INSTANCE.load_from_disk()
    yfinance_health.load_from_disk()
    start_scheduler()
    _warm_premarket_on_boot()
    _warm_sector_performance_on_boot()
    _warm_home_cache_on_boot()
    _catch_up_scan_on_boot()
    _catch_up_institutionals_on_boot()
    try:
        yield
    finally:
        stop_scheduler()


app = FastAPI(title="Finance Alert", version="0.1.0", lifespan=lifespan)

# Prometheus metrics (M6 observability). instrument() adds a middleware that
# times/counts every HTTP request; expose() registers GET /metrics. It MUST be
# registered here — BEFORE the SPA catch-all `/{full_path:path}` further down —
# or the index.html fallback would shadow it. Prometheus scrapes it in-cluster
# directly via the PodMonitor. Public HTTPS is reachable from the internet;
# the dedicated /metrics ingress uses an IPAllowList to block public access.
# The per-handler histogram's DEFAULT buckets are (0.1, 0.5, 1) and that made
# every latency question unanswerable. Measured 2026-09-09: p95 came back as
# exactly 1.000 for nine different handlers, which is not a latency at all — it
# is the highest finite bucket edge, returned because the quantile fell in the
# +Inf bucket. Meanwhile the true means were 4.6s for /api/stocks/quotes, 2.6s
# for multi-tf-kpis and 2.1s for fundamentals, every one of them above the last
# measurable boundary.
#
# The library's OTHER histogram, `http_request_duration_highr_seconds`, already
# has fine buckets out to 60s but carries no handler label, so it can say the
# app is slow and never which endpoint. Splitting resolution that way is the
# helper's design, not a mistake, but it leaves per-endpoint percentiles blind
# above one second — the only range this app actually lives in, since quotes
# depend on an upstream that has been measured at 43-50s under rate limiting.
#
# 30 and 60 exist to bound that documented worst case. The cost is ~2x the
# series in one metric family, which is nothing against a Prometheus already
# capped at 2500MB.
Instrumentator().add(
    metrics.default(
        latency_lowr_buckets=(0.1, 0.5, 1, 2.5, 5, 10, 30, 60),
    )
).instrument(app).expose(app, endpoint="/metrics", include_in_schema=False)

# Compress every response over 1KB: :8000 serves both the SPA bundle (~1MB of
# JS) and fat JSON payloads (market-summary ~264KB, stock detail ~1.4MB) that
# previously travelled uncompressed. gzip cuts these 3-10x for ~ms of CPU.
# Livello 6, non il 9 di default (FA-181): sul dettaglio di un titolo (1,27
# MB) il 9 costava 165 ms per risparmiare 16 KB rispetto al 6 (38 ms).
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=6)

# Reject requests whose Host header we don't recognise (M4). Starlette rebuilds
# request.url from the Host header, so an unvalidated Host is an injection point.
# "*" (the dev default) disables the check.
#
# NOT Starlette's TrustedHostMiddleware: it validates EVERY path, and pinning the
# allowlist to the public hostname took the app DOWN — kubelet's readiness/
# liveness probes hit the pod by IP (Host: 10.42.0.x:8000) and Prometheus scrapes
# /metrics the same way, so a bare TrustedHost 400s them and the pod never goes
# Ready. These operational endpoints are exempt: /api/health returns static JSON
# and /metrics returns counters — neither derives anything from the Host header,
# so skipping the check there is safe. The exemption keys off the RAW ASGI scope
# path, never request.url.path (which is Host-derived, the very thing we distrust).
_allowed_hosts = frozenset(
    h.strip() for h in settings.allowed_hosts.split(",") if h.strip()
)
_host_check_on = bool(_allowed_hosts) and _allowed_hosts != {"*"}
_HOST_EXEMPT_PATHS = frozenset({"/api/health", "/metrics"})


@app.middleware("http")
async def validate_host(request: Request, call_next):
    if _host_check_on and request.scope.get("path") not in _HOST_EXEMPT_PATHS:
        host = (request.headers.get("host") or "").rsplit(":", 1)[0].strip("[]")
        if host not in _allowed_hosts:
            return JSONResponse({"detail": "Invalid host header"}, status_code=400)
    return await call_next(request)

# Content-Security-Policy. Honest about its one weak spot: `script-src` carries
# script-src is 'self' only (the theme script was externalised to /theme-init.js).
# style-src keeps 'unsafe-inline' because the chart libs inject inline styles at
# runtime. frame-ancestors kills clickjacking, connect-src bounds exfiltration,
# img-src pins the two logo CDNs, object-src/base-uri close classic vectors.
_CSP = "; ".join([
    "default-src 'self'",
    # No 'unsafe-inline' here: the one inline script (theme init) moved to an
    # external /theme-init.js, so 'self' covers it. This is the directive that
    # actually blunts XSS, so keeping it strict matters most.
    "script-src 'self'",
    # 'unsafe-inline' stays only on styles: lightweight-charts / recharts inject
    # inline styles at runtime, which cannot be nonce'd without patching them.
    "style-src 'self' 'unsafe-inline'",
    # the two logo providers the SPA actually loads from
    "img-src 'self' data: https://assets.parqet.com https://financialmodelingprep.com",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
])


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """Baseline security headers (M4). None of these existed before: the app was
    served over plain HTTP where most of them are meaningless, and they were
    simply never added once TLS landed."""
    response = await call_next(request)
    response.headers.setdefault("Content-Security-Policy", _CSP)
    if request.url.path.startswith("/api/"):
        # Authenticated financial data must not survive logout in HTTP caches.
        # This still permits in-memory TanStack Query caching within a session.
        response.headers["Cache-Control"] = "no-store"
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault(
        "Permissions-Policy", "geolocation=(), microphone=(), camera=(), payment=()"
    )
    # HSTS only where TLS actually terminates. Sent from the local HTTP
    # deployment it would be ignored by browsers anyway, but promising
    # "https-only for a year" from a box that has no TLS is a footgun: gate it on
    # the same flag that gates the Secure cookie.
    if not settings.is_dev:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response


@app.middleware("http")
async def log_requests(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    dur_ms = (time.perf_counter() - start) * 1000
    logger.info(f"{request.method} {request.url.path} -> {response.status_code} ({dur_ms:.1f}ms)")
    return response


app.include_router(auth_router.router)
app.include_router(stocks_router.router)
app.include_router(titolo_confronti_router.router)
app.include_router(studio_router.router)
app.include_router(catalog_router.router)
app.include_router(rule_performance_router.router)
app.include_router(scan_log_router.router)
app.include_router(alerts_router.router)
app.include_router(dashboard_router.router)
app.include_router(market_router.router)
app.include_router(market_detail_router.router)
app.include_router(multi_tf_router.router)
app.include_router(price_alerts_router.router)
app.include_router(stock_drawings_router.router)
app.include_router(positions_router.router)
app.include_router(spotlight_router.router)
app.include_router(scores_router.router)
app.include_router(setups_router.router)
app.include_router(sectors_router.router)
app.include_router(calendar_router.router)
app.include_router(institutionals_router.router)
app.include_router(platform_health_router.router)
app.include_router(rum_router.router)
app.include_router(uso_router.router)
app.include_router(cruscotto_router.router)
app.include_router(etoro_router.router)
app.include_router(catalogo_router.router)
app.include_router(preferiti_router.router)
app.include_router(kpi_router.router)


# `async` ON PURPOSE — do not turn this back into a plain `def`.
#
# A sync handler is dispatched to the anyio threadpool, so it needs a free
# worker slot to answer. When slow SYNC endpoints saturate that pool this
# trivially-fast probe target starves: on 2026-07-23 six /api/stocks/quotes +
# /api/dashboard/live-assets calls held workers for 43-50s each (yfinance
# 429'd nearly every ticker until the circuit breaker opened), /api/health
# stopped answering inside the kubelet's probe timeout, and the LIVENESS probe
# killed a container that was merely BUSY — every one of those requests still
# returned 200. Traefik then served "no available server" for the whole
# restart: a real outage manufactured out of a non-fatal slowdown.
#
# Declaring it async runs it directly on the event loop, so it stays
# answerable no matter how full the threadpool is. Safe because the body does
# no I/O — every value is an in-memory read.
#
# `scan_running` (FA-109) is what the ArgoCD PreSync hook reads before a
# release: a restart mid-scan throws ~10 minutes of work away. It is the
# single-scan LOCK, a non-blocking in-memory acquire — never a query on
# scan_runs, which would put the database back in the probe's path.
@app.get("/api/health")
async def health() -> dict[str, object]:
    return {
        "status": "ok",
        "scheduler_running": get_scheduler().running,
        "version": app.version,
        "scan_running": scan_lock.is_running(),
    }


@app.post("/api/admin/warmup-fundamentals", dependencies=[Depends(require_json)])
def warmup_fundamentals(
    limit: int | None = None,
    skip_cached: bool = True,
    _user: User = Depends(get_current_user),
) -> dict[str, object]:
    """Iterate the catalog (largest market_cap first) and prefetch fundamentals
    in-process. Honors the yfinance circuit breaker — when it opens we abort
    cleanly instead of wasting requests on a blocked endpoint.

    `limit`: cap how many tickers to process (None = all).
    `skip_cached`: don't hit network for tickers whose cache is still fresh.

    Runs synchronously (blocks the request). For ~1100 stocks at ~0.4s each
    this is ~7-8min on a warm Yahoo, instant when the breaker is open.
    """
    import time

    from sqlalchemy import select

    from app.core.db import SessionLocal
    from app.models import Stock
    from app.services import scan_lock, yfinance_health
    from app.services.stock_fundamentals_service import (
        _CACHE,
        _TTL_SECONDS,
        get_fundamentals,
    )

    # Same single-scan slot as the scan entry points and as
    # `redownload-ohlcv` directly below. This is an equally heavy
    # single-writer: several minutes of upstream fetching followed by
    # `score_service.recompute_all`, which is the same recompute a scan
    # does. It was the only multi-minute writer in the app NOT holding the
    # slot — an omission, not a choice: scan_lock's own docstring names
    # "chunked fetch_and_upsert + recompute" as exactly what it guards.
    #
    # Running it beside a live scan means two writers recomputing the same
    # score rows and competing for the same rate-limited upstream. On
    # SQLite that is the 'database is locked' contention the mutex exists
    # to prevent.
    with scan_lock.scan_slot() as acquired:
        if not acquired:
            raise HTTPException(
                status_code=409,
                detail="uno scan è in corso — riprova al termine",
            )
        db = SessionLocal()
        try:
            stocks = db.execute(
                select(Stock).order_by(Stock.market_cap.desc().nullslast())
            ).scalars().all()
            if limit:
                stocks = stocks[:limit]
            ok = err = empty = cached_skip = 0
            breaker_aborted_at: int | None = None
            now = time.time()
            for i, s in enumerate(stocks):
                if yfinance_health.is_open():
                    breaker_aborted_at = i
                    break
                if skip_cached:
                    c = _CACHE.get(s.ticker)
                    if c is not None and (now - c.fetched_at) < _TTL_SECONDS:
                        cached_skip += 1
                        continue
                try:
                    f = get_fundamentals(s.ticker)
                    if f.error:
                        err += 1
                    elif f.annual or (f.micro and f.micro.trailing_pe is not None):
                        ok += 1
                    else:
                        empty += 1
                except UpstreamError as e:
                    logger.warning(
                        f"[warmup] upstream {e.source}.{e.op} failed for {s.ticker}: {e}"
                    )
                    err += 1
                except Exception:  # noqa: BLE001 — defensive last-resort
                    err += 1
                time.sleep(0.3)
            # Now that the fundamentals cache is warm, recompute scores so the
            # values reflect the freshly-fetched data. Non-fatal — warmup itself
            # has already reported its own success/failure counts.
            scores_recomputed = 0
            try:
                from app.services import score_service
                scores_recomputed, scores_failed = score_service.recompute_all(db)
                logger.info(
                    f"[warmup] recomputed {scores_recomputed} stock scores "
                    f"({scores_failed} failed)"
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning(f"[warmup] score recompute failed (non-fatal): {exc}")
            return {
                "total_stocks": len(stocks),
                "succeeded": ok,
                "errors": err,
                "empty_payload": empty,
                "skipped_cached": cached_skip,
                "breaker_aborted_at": breaker_aborted_at,
                "yfinance_breaker": yfinance_health.status(),
                "scores_recomputed": scores_recomputed,
            }
        finally:
            db.close()


@app.post("/api/admin/redownload-ohlcv", dependencies=[Depends(require_json)])
def redownload_ohlcv(
    limit: int | None = None,
    period: str = "10y",
    _user: User = Depends(get_current_user),
) -> dict[str, object]:
    """One-shot deep-backfill: wipe + re-fetch OHLCV for every stock at the
    requested yfinance period.

    Why this exists: the regular scan path uses `period="1mo"` for stocks
    whose latest bar is < 30 days old. So when the chart range was extended
    to 5Y, existing stocks (which already had 1Y of data) never qualified
    for the new 10Y deep-backfill — `needs_backfill` was always False.
    This endpoint forces the deep-backfill once across the catalog;
    afterwards, normal scans stay cheap.

    `limit`: cap how many stocks to process (None = all). Useful for
    smoke-testing the path on a small subset before committing to the
    full multi-minute run.
    `period`: yfinance period string. "10y" gives plenty of headroom for
    5Y views + long-window indicators; "max" pulls everything yfinance
    has but is slower. "5y" is the practical floor for the new chart range.

    Runs synchronously (blocks the request) — for ~1100 stocks at a
    chunk-of-100 cadence with yfinance batch fetch, expect ~3-5 minutes.
    """
    from sqlalchemy import delete, select

    from app.core.db import SessionLocal
    from app.models import OhlcvDaily, Stock
    from app.services import scan_lock, yfinance_health
    from app.services.ohlcv_service import fetch_and_upsert

    if period not in ("1y", "2y", "5y", "10y", "max"):
        raise HTTPException(
            status_code=422,
            detail="period must be one of 1y/2y/5y/10y/max",
        )

    # Same single-scan slot as the scan entry points: this is an equally heavy
    # single-writer (bulk DELETE + chunked 10y refetch). Running it beside a
    # live scan recreates the 'database is locked' contention the mutex fixed.
    with scan_lock.scan_slot() as acquired:
        if not acquired:
            raise HTTPException(
                status_code=409,
                detail="uno scan è in corso — riprova al termine",
            )
        # Never destroy data we provably can't re-download: if the breaker is
        # already open, refuse up front (previously the wipe committed FIRST,
        # so a breaker-open request left every targeted stock with zero bars).
        if yfinance_health.is_open():
            raise HTTPException(
                status_code=503,
                detail="yfinance breaker aperto — riprova più tardi",
            )

        db = SessionLocal()
        try:
            stocks = db.execute(
                select(Stock).order_by(Stock.market_cap.desc().nullslast())
            ).scalars().all()
            if limit:
                stocks = stocks[:limit]

            # Wipe + refetch PER CHUNK, inside one transaction per chunk: a
            # crash/breaker-abort strands at most one chunk without bars (and
            # a failed chunk's delete is rolled back with it), instead of the
            # old global upfront wipe that left the WHOLE catalog empty when
            # the loop aborted early.
            chunk_size = 100
            ok = err = 0
            breaker_aborted_at: int | None = None
            for i in range(0, len(stocks), chunk_size):
                if yfinance_health.is_open():
                    breaker_aborted_at = i
                    break
                chunk = stocks[i : i + chunk_size]
                try:
                    db.execute(delete(OhlcvDaily).where(
                        OhlcvDaily.stock_id.in_([s.id for s in chunk])
                    ))
                    res = fetch_and_upsert(db, chunk, period=period)
                    if res.stocks_succeeded == 0:
                        # Whole-chunk failure (fetch_and_upsert swallows batch
                        # errors into the result) — roll the DELETE back too,
                        # keeping the old bars instead of stranding the chunk.
                        db.rollback()
                        err += len(chunk)
                        continue
                    db.commit()
                    ok += res.stocks_succeeded
                    err += res.stocks_failed
                except Exception as exc:  # noqa: BLE001
                    logger.warning(f"[redownload-ohlcv] chunk failed: {exc}")
                    db.rollback()
                    err += len(chunk)
            return {
                "total_stocks": len(stocks),
                "succeeded": ok,
                "errors": err,
                "breaker_aborted_at": breaker_aborted_at,
                "period_used": period,
                "yfinance_breaker": yfinance_health.status(),
            }
        finally:
            db.close()


# NOTE: the old GET /api/health/data-sources endpoint was DELETED (audit
# 2026-07-08): it duplicated /api/platform/health's data_sources snapshot
# with a poorer shape. Its one unique piece — the gap-analysis
# `suggestions` — now rides inside the platform payload (see
# app/api/platform_health.py) and renders as a hint strip on the
# DataSourcesCard.


# Serve built frontend in prod-local mode if dist exists.
# Resolve relative to this file's location: backend/app/main.py -> ../../frontend/dist
FRONTEND_DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"

if FRONTEND_DIST.exists():
    # Serve hashed assets under /assets
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    # Serve top-level static files (favicon, etc.) and SPA fallback
    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa_fallback(full_path: str) -> FileResponse:
        # Anything under /api/ that wasn't matched by a real router is 404
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")

        # Try a literal file first (e.g. /vite.svg, /favicon.ico).
        # Defense-in-depth: resolve and verify the candidate stays inside FRONTEND_DIST
        # to prevent any path-traversal via crafted full_path values.
        if full_path:
            candidate = (FRONTEND_DIST / full_path).resolve()
            try:
                candidate.relative_to(FRONTEND_DIST)
            except ValueError:
                # Outside dist root — treat as not-found, fall through to SPA shell.
                candidate = None
            if candidate is not None and candidate.is_file():
                return FileResponse(candidate)

        # Otherwise serve the SPA shell
        index = FRONTEND_DIST / "index.html"
        return FileResponse(index)
    logger.info(f"Frontend dist served from {FRONTEND_DIST}")
else:
    logger.info(f"Frontend dist not built; SPA fallback disabled. (Expected at {FRONTEND_DIST})")
