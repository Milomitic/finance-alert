"""Single BFF endpoint that aggregates KPI + chart + top + feed + system status."""
from fastapi import APIRouter, BackgroundTasks, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, require_json
from app.core.cache_fresca import CacheFresca
from app.core.db import SessionLocal
from app.models import OhlcvDaily, ScanRun, Stock, User
from app.schemas.alert import AlertOut, ScanStatusOut
from app.schemas.dashboard import (
    AlertsByDayPointOut,
    AlertsByIndexPointOut,
    AnalystActionOut,
    DashboardSummaryOut,
    KpiSummaryOut,
    PremarketMoversOut,
    SuiTuoiTitoliOut,
    SystemStatusOut,
    TopStockOut,
)
from app.services import (
    alert_service,
    analyst_actions_feed,
    premarket_service,
    rilevanza_service,
    stats_service,
)
from app.services.fx_service import to_usd_cached
from app.services.stock_fundamentals_service import valuta_quotazione

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


def _latest_scan(db: Session) -> ScanStatusOut | None:
    latest = (
        db.execute(select(ScanRun).order_by(ScanRun.started_at.desc()).limit(1))
        .scalar_one_or_none()
    )
    if latest is None:
        return None
    return ScanStatusOut(
        is_running=latest.status == "running",
        last_run_id=latest.id,
        trigger=latest.trigger,
        status=latest.status,
        phase=latest.phase,
        started_at=latest.started_at,
        completed_at=latest.completed_at,
        progress_done=latest.progress_done,
        progress_total=latest.progress_total,
        stocks_scanned=latest.stocks_scanned,
        stocks_skipped=latest.stocks_skipped,
        alerts_fired=latest.alerts_fired,
        current_target=latest.current_target,
        error_message=latest.error_message,
    )


@router.get("/sui-tuoi-titoli", response_model=SuiTuoiTitoliOut)
def get_sui_tuoi_titoli(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> SuiTuoiTitoliOut:
    """FA-149: che cosa succede ai titoli in posizione e fra i preferiti.
    Solo cache, nessuna chiamata di rete."""
    from app.services import sui_tuoi_titoli_service  # noqa: PLC0415

    return SuiTuoiTitoliOut(**sui_tuoi_titoli_service.riepilogo(db))


@router.get("/analyst-actions", response_model=list[AnalystActionOut])
def get_analyst_actions(
    limit: int = 40,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[AnalystActionOut]:
    """Recent analyst upgrades/downgrades/initiations across the pool,
    newest first. Aggregated from the in-memory L1 fundamentals cache
    (see `analyst_actions_feed`), then enriched with company names via a
    single batched query against the Stock table."""
    # Filter to genuine rating CHANGES (up/down/init) on the backend so the
    # `limit` bounds the changes stream - not the Maintain-dominated raw feed.
    # (The frontend also filters, but that ran AFTER the limit, leaving only a
    # couple of changes when 40 maintains crowded the window.)
    items = analyst_actions_feed.recent_actions(
        limit=max(1, min(limit, 100)),
        actions=analyst_actions_feed.CHANGE_ACTIONS,
    )
    # I titoli seguiti (FA-113) non spariscono sotto il tetto: le loro azioni
    # degli ultimi 90 giorni restano anche oltre le prime `limit` del
    # catalogo, e la riga porta il segno. Prima una promozione su una propria
    # posizione poteva essere la 41esima del giorno, cioe' invisibile.
    per_id = rilevanza_service.titoli_rilevanti(db)
    rilevanti = {
        ticker: per_id[sid]
        for sid, ticker in db.execute(
            select(Stock.id, Stock.ticker).where(Stock.id.in_(per_id))
        ).all()
    } if per_id else {}
    if rilevanti:
        extra = [
            it for it in analyst_actions_feed.recent_actions(
                limit=10_000, actions=analyst_actions_feed.CHANGE_ACTIONS,
            )
            if it.ticker in rilevanti and it not in items
        ]
        if extra:
            items = sorted(items + extra, key=lambda it: it.ticker)
            items.sort(key=lambda it: it.date, reverse=True)
    if not items:
        return []
    # Batch-resolve ticker → name in one query instead of N.
    tickers = {it.ticker for it in items}
    anagrafica = {
        t: (nome, valuta)
        for t, nome, valuta in db.execute(
            select(Stock.ticker, Stock.name, Stock.currency).where(Stock.ticker.in_(tickers))
        ).all()
    }
    # Batch-resolve ticker → latest stored close (for the target's implied
    # upside vs current price). One correlated query for the ~N involved
    # tickers — each stock's most-recent ohlcv_daily bar.
    price_map = {
        t: float(c)
        for t, c in db.execute(
            select(Stock.ticker, OhlcvDaily.close)
            .join(OhlcvDaily, OhlcvDaily.stock_id == Stock.id)
            .where(
                Stock.ticker.in_(tickers),
                OhlcvDaily.date == (
                    select(func.max(OhlcvDaily.date))
                    .where(OhlcvDaily.stock_id == Stock.id)
                    .correlate(Stock)   # correlate ONLY the outer Stock, keep
                    .scalar_subquery()  # OhlcvDaily in the subquery's FROM
                ),
            )
        ).all()
        if c is not None
    }
    # Quella che dichiara Yahoo: IHG.L a catalogo e' in sterline e quota in dollari.
    valute = {t: valuta_quotazione(t, v) for t, (_, v) in anagrafica.items()}
    return [
        AnalystActionOut(
            ticker=it.ticker,
            name=anagrafica.get(it.ticker, (None, None))[0] or it.ticker,
            date=it.date,
            firm=it.firm,
            to_grade=it.to_grade,
            from_grade=it.from_grade,
            action=it.action,
            current_price_target=it.current_price_target,
            prior_price_target=it.prior_price_target,
            price_target_action=it.price_target_action,
            from_news=it.from_news,
            current_price=price_map.get(it.ticker),
            current_price_usd=to_usd_cached(price_map.get(it.ticker), valute.get(it.ticker)),
            currency=valute.get(it.ticker),
            rilevanza=rilevanti.get(it.ticker),
        )
        for it in items
    ]


@router.get("/premarket-movers", response_model=PremarketMoversOut)
def get_premarket_movers(
    _user: User = Depends(get_current_user),
) -> PremarketMoversOut:
    """US pre-market top gainers/losers (cached by the scheduler job
    during the pre-market window). `available` is False — and the
    frontend hides the card — whenever the US regular market is open or
    the cached pre-market data is stale/empty."""
    s = premarket_service.get_state()
    return PremarketMoversOut(
        available=s["available"],
        market_open=s["market_open"],
        as_of=s.get("as_of"),
        computed_at=s.get("computed_at"),
        refreshing=s.get("refreshing", False),
        progress_pct=s.get("progress_pct", 0),
        gainers=s.get("gainers", []),
        losers=s.get("losers", []),
    )


def _premarket_refresh_task() -> None:
    db = SessionLocal()
    try:
        premarket_service.refresh(db)
    finally:
        db.close()


@router.post(
    "/premarket-movers/refresh", status_code=202, dependencies=[Depends(require_json)]
)
def refresh_premarket_movers(
    background: BackgroundTasks,
    _user: User = Depends(get_current_user),
) -> dict[str, bool]:
    """On-demand recompute (the card's manual refresh button). Returns
    202 immediately; progress is polled via GET /premarket-movers
    (`refreshing` + `progress_pct`). De-duped: if a refresh is already
    in flight the in-flight one keeps running and this is a no-op."""
    state = premarket_service.get_state()
    if not state.get("refreshing"):
        background.add_task(_premarket_refresh_task)
    return {"accepted": True}


def _riepilogo_da_sessione() -> DashboardSummaryOut:
    with SessionLocal() as db:
        return calcola_riepilogo(db)


#: FA-179, fase B: il riepilogo a freddo costava 6,3 s. Eta' massima 60 s; il
#: job `riscalda_cache_home` e il riscaldamento all'avvio lo tengono pronto.
CACHE_RIEPILOGO = CacheFresca("riepilogo", 60, _riepilogo_da_sessione)


@router.get("/summary", response_model=DashboardSummaryOut)
def get_summary(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> DashboardSummaryOut:
    # Senza cache (sotto i test) si calcola sulla sessione della richiesta.
    if not CACHE_RIEPILOGO.accesa():
        return calcola_riepilogo(db)
    return CACHE_RIEPILOGO.leggi()


def calcola_riepilogo(db: Session) -> DashboardSummaryOut:
    kpi = stats_service.get_kpi_summary(db)
    by_day = stats_service.get_alerts_by_day(db, days=30)
    top = stats_service.get_top_stocks(db, days=30, limit=10)
    by_index = stats_service.get_alerts_by_index(db, days=30)
    sys_status = stats_service.get_system_status(db)
    last_scan = _latest_scan(db)
    recent_items, _, _ = alert_service.list_alerts(db, limit=10, offset=0, archived=False)

    return DashboardSummaryOut(
        kpis=KpiSummaryOut(
            alerts_last_24h=kpi.alerts_last_24h,
            alerts_prev_24h=kpi.alerts_prev_24h,
            stocks_monitored=kpi.stocks_monitored,
            indices_count=kpi.indices_count,
            last_scan=last_scan,
            next_scan_at=sys_status.scan_alerts_next_run,
            next_digest_at=sys_status.send_digest_next_run,
        ),
        alerts_by_day=[
            AlertsByDayPointOut(date=p.date, count=p.count, by_kind=p.by_kind)
            for p in by_day
        ],
        top_stocks_30d=[
            TopStockOut(
                stock_id=t.stock_id,
                ticker=t.ticker,
                alert_count=t.alert_count,
                top_kind=t.top_kind,
            )
            for t in top
        ],
        alerts_by_index_30d=[
            AlertsByIndexPointOut(
                index_code=p.index_code,
                index_name=p.index_name,
                alert_count=p.alert_count,
            )
            for p in by_index
        ],
        recent_alerts=[AlertOut(**i) for i in recent_items],
        system_status=SystemStatusOut(
            scheduler_running=sys_status.scheduler_running,
            scan_alerts_next_run=sys_status.scan_alerts_next_run,
            send_digest_next_run=sys_status.send_digest_next_run,
            refresh_catalog_next_run=sys_status.refresh_catalog_next_run,
            telegram_configured=sys_status.telegram_configured,
            last_digest_sent_at=sys_status.last_digest_sent_at,
        ),
    )
