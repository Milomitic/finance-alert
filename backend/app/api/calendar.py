"""Economic calendar endpoint: aggregated earnings + macro events.

Single read-only GET. Auth required (consistent with the rest of /api).
"""
from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Final

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

# Sentinel distinct from any possible MacroObservation.value (which is
# float or None). Used as the "no previous value seen yet" initial state
# in the change-point dedup loop further below.
_UNSET: Final = object()

from app.api.deps import get_current_user, get_db
from app.core.cache_fresca import CachePerChiave
from app.models import MacroObservation, MacroReleaseDate, MacroSeries, User
from app.schemas.calendar import (
    CalendarOut,
    ConsensoPeriodoOut,
    EarningsEventOut,
    MacroAnalisiOut,
    MacroEventOut,
    MacroObservationOut,
    MacroReleaseOut,
    MacroSeriesDetailOut,
    ReazioneRilascioOut,
)
from app.services import calendar_service
from app.services.calendar_service import (
    EarningsEvent,
    MacroEventDC,
    currency_for_region,
)

router = APIRouter(prefix="/api", tags=["calendar"])


_VALID_KINDS = {"earnings", "macro"}
_VALID_IMPORTANCE = {"high", "medium", "low"}
_MAX_RANGE_DAYS = 366


def _parse_csv(raw: str | None, valid: set[str], param_name: str) -> set[str] | None:
    """Comma-separated query param → validated set, or None for "no filter".

    Raises 422 on unknown values. Empty/missing string → None (full set).
    """
    if raw is None:
        return None
    parts = [p.strip() for p in raw.split(",") if p.strip()]
    if not parts:
        return None
    invalid = sorted(set(parts) - valid)
    if invalid:
        raise HTTPException(
            status_code=422,
            detail=f"{param_name} contains invalid values: {invalid}. Allowed: {sorted(valid)}",
        )
    return set(parts)


CACHE_CALENDARIO: CachePerChiave = CachePerChiave("calendario", 120)


@router.get("/calendar", response_model=CalendarOut)
def get_calendar(
    date_from: Annotated[date | None, Query(alias="from")] = None,
    date_to: Annotated[date | None, Query(alias="to")] = None,
    kinds: Annotated[str | None, Query()] = None,
    importance: Annotated[str | None, Query()] = None,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> CalendarOut:
    """Aggregate calendar events.

    Query params:
      from        ISO date, default = today UTC
      to          ISO date, default = today UTC + 30 days
      kinds       comma-separated subset of {earnings, macro}, default both
      importance  comma-separated subset of {high, medium, low}; macros only

    Validation:
      - from <= to  (else 422)
      - to - from <= 366 days (else 422 — abuse cap)
      - unknown kinds / importance values → 422
    """
    today = datetime.now(UTC).date()
    if date_from is None:
        date_from = today
    if date_to is None:
        date_to = today + timedelta(days=30)

    if date_from > date_to:
        raise HTTPException(
            status_code=422,
            detail=f"from ({date_from}) must be <= to ({date_to})",
        )
    if (date_to - date_from).days > _MAX_RANGE_DAYS:
        raise HTTPException(
            status_code=422,
            detail=f"range too wide ({(date_to - date_from).days} days); max {_MAX_RANGE_DAYS}",
        )

    kinds_set = _parse_csv(kinds, _VALID_KINDS, "kinds")
    importance_set = _parse_csv(importance, _VALID_IMPORTANCE, "importance")

    def calcola() -> CalendarOut:
        events = calendar_service.get_events(
            db,
            date_from,
            date_to,
            kinds=kinds_set,
            importance=importance_set,
        )

        out_events: list[EarningsEventOut | MacroEventOut] = []
        for e in events:
            if isinstance(e, EarningsEvent):
                out_events.append(EarningsEventOut(
                    date=e.date,
                    ticker=e.ticker,
                    name=e.name,
                    eps_estimate=e.eps_estimate,
                    revenue_estimate=e.revenue_estimate,
                    sector=e.sector,
                    market_cap=e.market_cap,
                    forward_pe=e.forward_pe,
                    earnings_growth=e.earnings_growth,
                    composite_score=e.composite_score,
                    risk_tier=e.risk_tier,  # type: ignore[arg-type]
                    earnings_when=e.earnings_when,  # type: ignore[arg-type]
                    eps_reported=e.eps_reported,
                    surprise_pct=e.surprise_pct,
                ))
            elif isinstance(e, MacroEventDC):
                out_events.append(MacroEventOut(
                    date=e.date,
                    label=e.label,
                    importance=e.importance,  # type: ignore[arg-type]
                    region=e.region,  # type: ignore[arg-type]
                    prev_value=e.prev_value,
                    prev_date=e.prev_date,
                    prior_value=e.prior_value,
                    prior_date=e.prior_date,
                    change_pct=e.change_pct,
                    unit=e.unit,
                    history=[
                        MacroObservationOut(date=d, value=v)
                        for d, v in e.history
                    ],
                    release_time=e.release_time,
                    expected_value=e.expected_value,
                    actual_value=e.actual_value,
                    surprise_pct=e.surprise_pct,
                    attuale_consenso=e.attuale_consenso,
                    previsto_consenso=e.previsto_consenso,
                    precedente_consenso=e.precedente_consenso,
                    formato_consenso=e.formato_consenso,
                    previsto_attuale=e.previsto_attuale,
                    storico_consenso=[
                        ConsensoPeriodoOut(periodo=d, previsto=p, attuale=a)
                        for d, p, a in e.storico_consenso
                    ],
                    series_id=e.series_id,
                    source=e.source,
                    currency=currency_for_region(e.region),
                ))

        return CalendarOut(
            date_from=date_from,
            date_to=date_to,
            events=out_events,
        )

    # La raffica della home (2026-12-01): 328 ms a cache calde, e il
    # calendario cambia con i job di rinfresco, non a ogni apertura.
    chiave = (date_from, date_to, frozenset(kinds_set or ()), frozenset(importance_set or ()))
    return CACHE_CALENDARIO.leggi(chiave, calcola)


def _period_label(d: date) -> str:
    """Italian short-month label for a release date — "Apr", "Mag", "Set"…
    Mirrors the "(Apr)" suffix Investing.com shows in its history table.
    """
    months = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu",
              "Lug", "Ago", "Set", "Ott", "Nov", "Dic"]
    return months[d.month - 1]


@router.get("/macro/{series_id}", response_model=MacroSeriesDetailOut)
def get_macro_detail(
    series_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> MacroSeriesDetailOut:
    """Detail view for a single macro indicator — the data behind the
    /macro/:series_id frontend page (Investing-style layout).

    Returns:
      - Series metadata (label, region, currency, source, importance, unit, description)
      - Latest release (actual / expected / previous, with surprise)
      - Full release history (newest → oldest, no truncation — UI applies range filter)
      - Upcoming scheduled release dates (next ~3)

    `expected_value` on historical rows is NULL: we don't backfill consensus
    for past releases (Forexfactory's free feed only carries the current
    week's forecasts). Frontend renders "—" in that column for old rows.
    """
    series = db.get(MacroSeries, series_id)
    if series is None:
        raise HTTPException(status_code=404, detail=f"MacroSeries {series_id} not found")

    # Full history: every observation ever stored, newest first. The
    # frontend bar chart applies range filtering (1Y / 5Y / MAX) client-
    # side — no need for a date filter param on this endpoint since the
    # row count per series is bounded (~360 monthly = 30y of history).
    obs_rows = db.execute(
        select(MacroObservation.date, MacroObservation.value)
        .where(MacroObservation.series_id == series_id)
        .order_by(MacroObservation.date.desc())
    ).all()

    # Collapse consecutive identical observation values into single
    # "change points". FRED stores some indicators on a DAILY cadence
    # (DFEDTARU / FOMC rate, DGS10 / 10y yield, DFF / fed-funds effective)
    # but the values only ever change at discrete events (FOMC meetings,
    # market opens). Showing 30 daily rows of "3.75%" pollutes the
    # history table with mechanical noise; the user wants to see WHEN
    # the rate actually changed. Walk oldest→newest and keep each row
    # whose value differs from the previous, then preserve newest-first
    # order for the response.
    if len(obs_rows) > 1:
        changes: list = []
        last_kept_value: object = _UNSET
        for row in reversed(obs_rows):  # oldest first
            if row.value != last_kept_value:
                changes.append(row)
                last_kept_value = row.value
        changes.reverse()  # back to newest-first
        # Series with one constant value forever (test fixtures, broken
        # imports) collapse to a single row — keep the original list in
        # that pathological case so the UI has something to render.
        if len(changes) > 1 or len(obs_rows) == 1:
            obs_rows = changes

    acquired_at = (
        series.last_refreshed_at.isoformat() if series.last_refreshed_at else None
    )

    # Build observation history with previous_value = the observation
    # immediately before this one, so the table can show "Precedente"
    # per row without a frontend pass over the same data. obs_rows is
    # newest-first, so the previous value for row i is the value at
    # row i+1 (older).
    history: list[MacroReleaseOut] = []
    for i, row in enumerate(obs_rows):
        prev_v = obs_rows[i + 1].value if i + 1 < len(obs_rows) else None
        history.append(
            MacroReleaseOut(
                observation_period=row.date,
                publication_date=None,
                acquired_at=acquired_at,
                period_label=_period_label(row.date),
                actual_value=row.value,
                expected_value=None,  # not backfilled — see docstring
                previous_value=prev_v,
                release_time_utc=None,  # observations carry no time info
            )
        )

    latest = history[0] if history else None

    # "Release pending" override: if today has a scheduled release for
    # this series whose release_time UTC is still in the future, the
    # ACTUAL value isn't out yet — wipe `latest.actual_value` so the UI
    # renders "—" in the ATTUALE slot. The previous value rolls into
    # PRECEDENTE so the user still sees the rate currently in effect.
    # Two scheduling sources: MacroReleaseDate (FRED-sourced for CPI/NFP)
    # and the hardcoded `calendar_macros._MACRO_EVENTS` list for events
    # FRED doesn't publish release_dates for (FOMC / ECB / BoE rate
    # decisions). Either path triggers the override.
    now_utc = datetime.now(UTC)
    today_utc = now_utc.date()
    has_today_release_db = db.execute(
        select(MacroReleaseDate.id).where(
            MacroReleaseDate.series_id == series_id,
            MacroReleaseDate.date == today_utc,
        ).limit(1)
    ).first() is not None
    if not has_today_release_db:
        from app.services import calendar_macros as _cm
        has_today_release = any(
            e.date == today_utc and e.label == series.label
            for e in _cm._MACRO_EVENTS
        )
    else:
        has_today_release = True
    if has_today_release and latest is not None:
        from app.services.calendar_macros import release_time_for
        rel_time_str = release_time_for(series.label)
        if rel_time_str and ":" in rel_time_str:
            try:
                hh, mm = rel_time_str.split(":", 1)
                release_dt = now_utc.replace(
                    hour=int(hh), minute=int(mm), second=0, microsecond=0,
                )
                if now_utc < release_dt:
                    # Pending — swap actual→None and bubble the prior
                    # known value into PRECEDENTE.
                    latest = MacroReleaseOut(
                        observation_period=None,
                        publication_date=today_utc,
                        acquired_at=acquired_at,
                        period_label=None,
                        actual_value=None,
                        expected_value=None,
                        previous_value=latest.actual_value,
                        release_time_utc=rel_time_str,
                    )
            except (ValueError, AttributeError):
                # release_time string malformed — leave the latest as-is.
                pass

    upcoming_rows = db.execute(
        select(MacroReleaseDate.date)
        .where(
            MacroReleaseDate.series_id == series_id,
            MacroReleaseDate.date > datetime.now(UTC).date(),
        )
        .order_by(MacroReleaseDate.date.asc())
        .limit(5)
    ).scalars().all()

    # Variazioni e numeri della pagina (2026-10-11): vedi `macro_analisi_service`.
    from app.services import macro_analisi_service, macro_consenso_service

    an = macro_analisi_service.analisi(db, series)
    per_data = {v.data: v for v in an.variazioni}
    archivio = macro_consenso_service.per_periodo(
        db, series.label, [h.observation_period for h in history if h.observation_period])
    misura = macro_consenso_service.misura(series.label)
    for h in history:
        v = per_data.get(h.observation_period) if h.observation_period else None
        if v is not None:
            h.variazione, h.variazione_annua = v.sul_periodo, v.sull_anno
        c = archivio.get(h.observation_period) if h.observation_period else None
        if c is not None:
            h.previsto_consenso, h.attuale_consenso = c.previsto, c.attuale
            h.previsto_annuo_consenso, h.attuale_annuo_consenso = c.previsto_annuo, c.attuale_annuo
        h.esito_periodo, h.esito_anno = macro_consenso_service.esiti(c, misura)
    formato = next((c.formato for c in archivio.values() if c.formato), None)
    analisi_out = MacroAnalisiOut(
        ultima=an.ultima, media=an.media, dev_std=an.dev_std, zscore=an.zscore,
        percentile=an.percentile, annualizzata_3m=an.annualizzata_3m, serie=an.serie,
        n_variazioni=sum(1 for v in an.variazioni if v.sul_periodo is not None),
        massimo=an.massimo[1] if an.massimo else None, massimo_il=an.massimo[0] if an.massimo else None,
        minimo=an.minimo[1] if an.minimo else None, minimo_il=an.minimo[0] if an.minimo else None,
        reazione_n=an.reazione.n if an.reazione else None,
        reazione_rilascio=an.reazione.medio_rilascio if an.reazione else None,
        reazione_altri=an.reazione.medio_altri if an.reazione else None,
        reazione_ultimi=[ReazioneRilascioOut(data=d, rendimento=r) for d, r in an.reazione.ultimi]
        if an.reazione else [],
        correlazione_r=an.correlazione.r if an.correlazione else None,
        correlazione_n=an.correlazione.n if an.correlazione else None,
        correlazione_dal=an.correlazione.dal if an.correlazione else None,
        correlazione_al=an.correlazione.al if an.correlazione else None,
    )

    return MacroSeriesDetailOut(
        series_id=series.id,
        fred_series_id=series.fred_series_id,
        label=series.label,
        region=series.region,
        currency=currency_for_region(series.region),
        importance=series.importance,  # type: ignore[arg-type]
        value_kind=series.unit,
        source_scale=series.source_scale,
        description=series.description,
        source=series.source,
        data_acquired_at=acquired_at,
        latest=latest,
        history=history,
        upcoming=list(upcoming_rows),
        unita_variazione=an.unita_variazione,
        formato_consenso=formato,
        misura_consenso=misura,
        analisi=analisi_out,
    )
