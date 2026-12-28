"""Tests for the signal equity-curve simulator (service + endpoint).

Seeds the signal_outcomes warehouse directly and checks the arithmetic of the
independent windows, the filters and the drawdown.
"""
from __future__ import annotations

import json
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import Alert, SignalOutcome, Stock, User

_SEQ = {"n": 0}


def _mk(
    db: Session,
    *,
    detector: str = "volume_breakout",
    tone: str = "bull",
    regime: str = "bull",
    strength: int = 80,
    fwd_return: float = 0.05,
    excess: float = 0.03,
    abs_hit: int = 1,
    horizon_days: int = 21,
    signal_date: date = date(2026, 6, 1),
) -> None:
    _SEQ["n"] += 1
    k = _SEQ["n"]
    stock = Stock(ticker=f"E{k}", exchange="TST", name=f"E{k}")
    db.add(stock)
    db.flush()
    alert = Alert(
        stock_id=stock.id,
        signal_name=detector,
        signal_date=signal_date,
        trigger_price=100.0,
        snapshot=json.dumps({"tone": tone, "strength": strength}),
    )
    db.add(alert)
    db.flush()
    db.add(
        SignalOutcome(
            alert_id=alert.id,
            stock_id=stock.id,
            detector=detector,
            signal_date=signal_date,
            tone=tone,
            horizon_days=horizon_days,
            entry_close=100.0,
            forward_close=100.0 * (1 + fwd_return),
            fwd_return=fwd_return,
            universe_mean_fwd=fwd_return - excess,
            mkt_neutral_excess=excess,
            abs_hit=abs_hit,
            mkt_neutral_hit=1,
            regime_at_signal=regime,
            strength=strength,
            probability=55,
        )
    )


@pytest.fixture
def client(db: Session) -> TestClient:
    user = User(username="admin", password_hash="x")
    db.add(user)
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: user
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_empty_warehouse(client):
    b = client.get("/api/rule-performance/equity-curve").json()
    assert b["n_signals"] == 0
    assert b["points"] == []
    assert b["total_return_pct"] == 0.0


def test_windows_add_up_and_are_not_reinvested(db, client):
    # tre +5% in tre finestre diverse → +15%, non 1,05³ = +15,76%
    for mese in (3, 5, 7):
        _mk(db, fwd_return=0.05, signal_date=date(2026, mese, 1))
    db.commit()
    b = client.get("/api/rule-performance/equity-curve").json()
    assert (b["n_signals"], b["n_windows"]) == (3, 3)
    assert b["total_return_pct"] == 15.0
    assert [p["equity"] for p in b["points"]] == [1.0, 1.05, 1.1, 1.15]
    assert b["win_rate_pct"] == 100.0


def test_overlapping_signals_share_one_stake(db, client):
    """Dieci segnali negli stessi giorni sono UNA scommessa divisa in dieci, non
    dieci guadagni in fila: qui il reinvestimento avrebbe dato +159%."""
    for i in range(10):
        _mk(db, fwd_return=0.10, excess=0.04, signal_date=date(2026, 6, 1 + i))
    db.commit()
    b = client.get("/api/rule-performance/equity-curve").json()
    assert (b["n_signals"], b["n_windows"]) == (10, 1)
    assert (b["total_return_pct"], b["mkt_neutral_return_pct"]) == (10.0, 4.0)
    # Una finestra sola e' comunque un movimento: dal capitale al risultato.
    assert b["points"] == [
        {"date": "2026-06-01", "equity": 1.0, "equity_mkt_neutral": 1.0},
        {"date": "2026-06-10", "equity": 1.1, "equity_mkt_neutral": 1.04},
    ]


def test_a_bear_signal_on_a_stock_that_soared_cannot_flip_the_curve(db, client):
    """⚠️ Il numero impossibile del 2026-12-23: un ribassista a +128,9% rendeva
    negativo il capitale, e da li' ogni guadagno contava come perdita. In
    produzione: ribasso massimo 102,3% e +951 miliardi per cento."""
    _mk(db, tone="bear", fwd_return=1.289, excess=-1.2, abs_hit=0, signal_date=date(2026, 3, 1))
    _mk(db, tone="bull", fwd_return=0.10, excess=0.10, signal_date=date(2026, 5, 1))
    db.commit()
    b = client.get("/api/rule-performance/equity-curve").json()
    # Perde la quota e non di piu'; poi non c'e' piu' capitale da investire.
    assert [p["equity"] for p in b["points"]] == [1.0, 0.0, 0.0]
    assert [p["equity_mkt_neutral"] for p in b["points"]] == [1.0, 0.0, 0.0]
    assert (b["total_return_pct"], b["max_drawdown_pct"]) == (-100.0, 100.0)


def test_capital_and_drawdown_stay_inside_what_can_be_lost(db, client):
    """Sommare le finestre portava il capitale sotto zero (−200%) e, dopo una
    salita, il ribasso oltre il 100%: quattro finestre a +60% e tre a −40%
    davano 120%."""
    for mese in (1, 3):
        _mk(db, fwd_return=-0.70, excess=-0.70, abs_hit=0, signal_date=date(2025, mese, 1))
    db.commit()
    b = client.get("/api/rule-performance/equity-curve").json()
    assert (b["total_return_pct"], b["mkt_neutral_return_pct"], b["max_drawdown_pct"]) == (-100.0, -100.0, 100.0)

    db.query(SignalOutcome).delete()
    for i, r in enumerate([0.6] * 4 + [-0.4] * 3):
        _mk(db, fwd_return=r, excess=r, abs_hit=int(r > 0),
            signal_date=date(2025, 1, 1) + timedelta(days=40 * i))
    db.commit()
    b = client.get("/api/rule-performance/equity-curve").json()
    # Dal massimo di 3,4 a 2,2: il 35,29% del massimo.
    assert (b["total_return_pct"], b["max_drawdown_pct"]) == (120.0, 35.29)


@pytest.mark.parametrize("seconda", [-0.30, -0.29996])
def test_a_capital_shown_as_zero_does_not_start_again(db, client, seconda):
    """1 - 0,7 - 0,3 in virgola mobile lascia un residuo sopra zero: la finestra
    dopo guadagnava il 50% su un capitale mostrato a 0,0."""
    for i, r in enumerate([-0.70, seconda, 0.50]):
        _mk(db, fwd_return=r, excess=r, abs_hit=int(r > 0),
            signal_date=date(2025, 1, 1) + timedelta(days=40 * i))
    db.commit()
    b = client.get("/api/rule-performance/equity-curve").json()
    assert [p["equity"] for p in b["points"]] == [1.0, 0.3, 0.0, 0.0]
    assert [p["equity_mkt_neutral"] for p in b["points"]] == [1.0, 0.3, 0.0, 0.0]


def test_a_window_without_benchmark_does_not_move_the_market_neutral_leg(db, client):
    _mk(db, fwd_return=0.10, excess=0.04)
    _mk(db, fwd_return=0.20, excess=0.0, signal_date=date(2026, 6, 2))
    db.flush()                     # la sessione di prova non lo fa da sola
    db.query(SignalOutcome).filter(SignalOutcome.fwd_return > 0.15).update({"mkt_neutral_excess": None})
    db.commit()
    b = client.get("/api/rule-performance/equity-curve").json()
    # Senza riferimento il segnale manca dalla media, non vale zero.
    assert (b["total_return_pct"], b["mkt_neutral_return_pct"]) == (15.0, 4.0)


def test_detector_filter_and_list(db, client):
    _mk(db, detector="volume_breakout", fwd_return=0.05)
    _mk(db, detector="rsi_divergence", tone="bear", fwd_return=-0.02, signal_date=date(2026, 6, 2))
    db.commit()
    b = client.get("/api/rule-performance/equity-curve?detector=volume_breakout").json()
    assert b["n_signals"] == 1
    # the dropdown list always reflects the full set, unfiltered
    assert set(b["detectors"]) >= {"volume_breakout", "rsi_divergence"}


def test_horizon_filter(db, client):
    _mk(db, horizon_days=5, fwd_return=0.05)
    _mk(db, horizon_days=21, fwd_return=0.10, signal_date=date(2026, 6, 2))
    db.commit()
    b5 = client.get("/api/rule-performance/equity-curve?horizon_days=5").json()
    assert b5["n_signals"] == 1 and b5["horizon_days"] == 5
    b21 = client.get("/api/rule-performance/equity-curve?horizon_days=21").json()
    assert b21["n_signals"] == 1 and b21["horizon_days"] == 21


def test_max_drawdown(db, client):
    # +10% poi -20% in due finestre → 1,1 e 0,9: dal massimo manca il 18,18%
    _mk(db, fwd_return=0.10, signal_date=date(2026, 6, 1))
    _mk(db, fwd_return=-0.20, abs_hit=0, signal_date=date(2026, 8, 1))
    db.commit()
    b = client.get("/api/rule-performance/equity-curve").json()
    assert b["max_drawdown_pct"] == 18.18
    assert b["win_rate_pct"] == 50.0


def test_bad_horizon_falls_back_to_21(db, client):
    _mk(db, horizon_days=21, fwd_return=0.05)
    db.commit()
    b = client.get("/api/rule-performance/equity-curve?horizon_days=99").json()
    assert b["horizon_days"] == 21 and b["n_signals"] == 1
