"""Auto-archive of CONCLUDED alerts at scan end (SEG-2 audit item 3).

Concluded = outcome row exists, signal_date has left the confluence window
(settings.signal_max_age_days) AND the horizon is over from the bar the alert
shows, on the same clock the scan's dedup uses. It must never touch pending,
still-recent or still-live alerts, and it is gated by
settings.auto_archive_concluded.

⚠️ The third condition went missing between 2026-12-23 and 2026-12-28: outcomes
started being measured from the day an alert appeared, so an alert amended for
weeks had its outcome while still live. In production 403 of the 679 alerts
archived in those five days still had their horizon open.
"""
from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import pytest

from app.models import Alert, OhlcvDaily, SignalOutcome, Stock
from app.services.alert_service import archive_concluded_alerts
from app.signals.signal_scan_service import _orizzonte_concluso

_SETTINGS = "app.services.alert_service.settings"
ORIZZONTE = 3


@pytest.fixture(autouse=True)
def _orizzonte_corto(monkeypatch):
    monkeypatch.setattr("app.services.signal_drift_service._horizon_days", lambda _d: ORIZZONTE)


def _seed(db, ticker, *, signal_date, matured, archived=False, bars_after=ORIZZONTE + 1):
    """Signal alert; `matured` adds the SignalOutcome row (concluded Esito),
    `bars_after` the stored bars that follow the one the alert shows."""
    s = Stock(ticker=ticker, exchange="NASDAQ", name=ticker, country="US")
    db.add(s)
    db.flush()
    for i in range(-5, bars_after + 1):
        db.add(OhlcvDaily(stock_id=s.id, date=signal_date + timedelta(days=i),
                          open=10, high=10, low=10, close=10, volume=1000))
    a = Alert(
        stock_id=s.id, trigger_price=10.0, signal_date=signal_date,
        signal_name="volume_breakout",
        snapshot=json.dumps({"tone": "bull", "strength": 70}),
        archived_at=datetime.now(UTC) if archived else None,
    )
    db.add(a)
    db.flush()
    if matured:
        db.add(SignalOutcome(
            alert_id=a.id, stock_id=s.id, detector="volume_breakout",
            signal_date=signal_date, tone="bull", horizon_days=10,
            entry_close=10.0, forward_close=11.0, fwd_return=0.1, abs_hit=1,
        ))
    db.commit()
    return a


def test_concluded_and_old_gets_archived(db, monkeypatch):
    monkeypatch.setattr(f"{_SETTINGS}.signal_max_age_days", 7)
    old = datetime.now(UTC).date() - timedelta(days=10)
    a = _seed(db, "CONC_OLD", signal_date=old, matured=True)

    n = archive_concluded_alerts(db)
    assert n == 1
    db.expire_all()
    assert a.archived_at is not None


def test_concluded_but_recent_untouched(db, monkeypatch):
    """Still inside the confluence window → stays active even though matured."""
    monkeypatch.setattr(f"{_SETTINGS}.signal_max_age_days", 7)
    recent = datetime.now(UTC).date() - timedelta(days=3)
    a = _seed(db, "CONC_NEW", signal_date=recent, matured=True)

    assert archive_concluded_alerts(db) == 0
    db.expire_all()
    assert a.archived_at is None


def test_pending_outcome_untouched_even_if_old(db, monkeypatch):
    """No outcome row (still maturing / never matured) → never auto-archived."""
    monkeypatch.setattr(f"{_SETTINGS}.signal_max_age_days", 7)
    old = datetime.now(UTC).date() - timedelta(days=30)
    a = _seed(db, "PEND_OLD", signal_date=old, matured=False)

    assert archive_concluded_alerts(db) == 0
    db.expire_all()
    assert a.archived_at is None


def test_boundary_exactly_window_days_old_untouched(db, monkeypatch):
    """signal_date == today - window is the LAST day inside the window (the
    confluence cutoff is inclusive) → not archived; one day older is."""
    monkeypatch.setattr(f"{_SETTINGS}.signal_max_age_days", 7)
    at_edge = _seed(db, "EDGE_IN", signal_date=datetime.now(UTC).date() - timedelta(days=7),
                    matured=True)
    past_edge = _seed(db, "EDGE_OUT", signal_date=datetime.now(UTC).date() - timedelta(days=8),
                      matured=True)

    assert archive_concluded_alerts(db) == 1
    db.expire_all()
    assert at_edge.archived_at is None
    assert past_edge.archived_at is not None


def test_already_archived_not_double_counted(db, monkeypatch):
    monkeypatch.setattr(f"{_SETTINGS}.signal_max_age_days", 7)
    old = datetime.now(UTC).date() - timedelta(days=10)
    _seed(db, "PRE_ARCH", signal_date=old, matured=True, archived=True)

    assert archive_concluded_alerts(db) == 0


def test_flag_off_is_a_noop(db, monkeypatch):
    monkeypatch.setattr(f"{_SETTINGS}.auto_archive_concluded", False)
    monkeypatch.setattr(f"{_SETTINGS}.signal_max_age_days", 7)
    old = datetime.now(UTC).date() - timedelta(days=10)
    a = _seed(db, "FLAG_OFF", signal_date=old, matured=True)

    assert archive_concluded_alerts(db) == 0
    db.expire_all()
    assert a.archived_at is None


def test_an_alert_whose_horizon_is_still_open_stays_even_if_matured(db, monkeypatch):
    """Il difetto: l'esito c'e' (parte dalla nascita), ma l'alert e' stato rivisto
    e dalla barra che mostra l'orizzonte non e' finito."""
    monkeypatch.setattr(f"{_SETTINGS}.signal_max_age_days", 7)
    old = datetime.now(UTC).date() - timedelta(days=10)
    vivo = _seed(db, "VIVO", signal_date=old, matured=True, bars_after=ORIZZONTE)
    # Le barre di un altro titolo non contano per questo.
    finito = _seed(db, "FINITO", signal_date=old, matured=True, bars_after=ORIZZONTE + 1)

    assert archive_concluded_alerts(db) == 1
    db.expire_all()
    assert vivo.archived_at is None
    assert finito.archived_at is not None


@pytest.mark.parametrize(("manca", "attesi"), [(False, {4, 5, 6, 7}), (True, {5, 6, 7})])
def test_the_archive_and_the_dedup_read_the_same_clock(db, monkeypatch, manca, attesi):
    """⚠️ Se l'archivio va avanti alla deduplica, la rilevazione dopo trova un
    alert archiviato e sparisce: niente aggiornamento e niente alert nuovo.
    `manca`: una riparazione ha tolto dalla serie la barra dell'alert."""
    monkeypatch.setattr(f"{_SETTINGS}.signal_max_age_days", 7)
    old = datetime.now(UTC).date() - timedelta(days=30)
    alert = {k: _seed(db, f"K{k}", signal_date=old, matured=True, bars_after=k) for k in range(8)}
    if manca:
        db.query(OhlcvDaily).filter(OhlcvDaily.date == old).delete()
        db.commit()
    archive_concluded_alerts(db)
    db.expire_all()
    archiviati = {k for k, a in alert.items() if a.archived_at is not None}
    conclusi = {
        k for k in alert
        if _orizzonte_concluso("volume_breakout", old,
                               {(old + timedelta(days=i)).isoformat(): i
                                for i in range(-5, k + 1) if i or not manca})
    }
    assert archiviati == conclusi == attesi
    # Senza una barra non c'e' un orologio: mai concluso.
    assert _orizzonte_concluso("volume_breakout", None, {"2026-01-01": 0}) is False
