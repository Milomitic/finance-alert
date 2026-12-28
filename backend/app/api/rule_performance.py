"""Realised-calibration and equity-curve endpoints.

The root route used to serve a per-signal forward-return table replayed from
`ohlcv_daily`, for the Settings "signal effectiveness" panel. That panel now
reads the `signal_outcomes` warehouse via /api/platform/detector-performance,
so the replay had no consumer left and was removed on 2026-09-05 — two
answers to "did the signal work" that disagree by construction is worse than
one. See `rule_performance_service`'s docstring for the reasoning.

What remains: /calibration and /calibration-curve (still read by kpi_service
and the Settings calibration panel) and /equity-curve, which already reads
the warehouse.
"""
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.models import User
from app.services.detector_performance_service import compute_equity_curve
from app.services.rule_performance_service import (
    compute_calibration,
    load_calibration_seed,
)

router = APIRouter(prefix="/api/rule-performance", tags=["rule-performance"])


class EquityPointOut(BaseModel):
    date: str
    equity: float
    equity_mkt_neutral: float


class EquityCurveOut(BaseModel):
    points: list[EquityPointOut]
    n_signals: int
    #: Finestre indipendenti lunghe un orizzonte: il campione vero. I punti sono
    #: uno in piu': il primo e' la partenza a 1,0.
    n_windows: int
    total_return_pct: float
    mkt_neutral_return_pct: float
    win_rate_pct: float
    avg_return_pct: float
    max_drawdown_pct: float
    horizon_days: int
    detectors: list[str]


@router.get("/equity-curve", response_model=EquityCurveOut)
def get_equity_curve(
    horizon_days: Annotated[int, Query()] = 21,
    detector: str | None = None,
    tone: Annotated[str | None, Query(pattern=r"^(bull|bear)$")] = None,
    regime: Annotated[str | None, Query(pattern=r"^(bull|bear|flat)$")] = None,
    strength_min: Annotated[int | None, Query(ge=0, le=100)] = None,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> EquityCurveOut:
    """What following every matured signal matching the filters would have
    returned: fixed capital, split equally within each independent window, window
    results summed until the capital runs out (then flat at zero). Absolute + market-neutral. Reads the signal_outcomes
    warehouse; horizon_days is clamped to a value the warehouse actually holds."""
    if horizon_days not in (5, 21):
        horizon_days = 21
    return EquityCurveOut(
        **compute_equity_curve(
            db,
            horizon_days=horizon_days,
            detector=detector,
            tone=tone,
            regime=regime,
            strength_min=strength_min,
        )
    )


class CalibrationBucketOut(BaseModel):
    label: str
    count: int
    hit_rate: float | None
    mean_pct: float | None
    median_pct: float | None


class CalibrationOut(BaseModel):
    #: None = tutto il magazzino.
    days: int | None
    #: L'orizzonte EFFETTIVO, agganciato a uno di quelli del magazzino (5/21/63).
    window: int
    #: Tutti gli esiti maturati a quell'orizzonte: il numero da mostrare come
    #: popolazione. I bucket possono sommare a meno.
    total: int
    by_confidence: list[CalibrationBucketOut]
    by_nature: list[CalibrationBucketOut]
    by_horizon: list[CalibrationBucketOut]
    backtest_seed: dict | None = None


@router.get("/calibration", response_model=CalibrationOut)
def get_calibration(
    days: Annotated[int | None, Query(ge=7, le=730)] = None,
    window: Annotated[int, Query(ge=1, le=63)] = 21,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> CalibrationOut:
    """Calibrazione dal magazzino degli esiti: hit market-neutral e rendimento
    per fascia di Forza, natura e orizzonte dichiarato. Senza `days` legge
    tutta la popolazione; `window` si aggancia a 5, 21 o 63 giorni."""
    c = compute_calibration(db, days=days, window=window)
    return CalibrationOut(
        days=c.days,
        window=c.window,
        total=c.total,
        by_confidence=[CalibrationBucketOut(**vars(b)) for b in c.by_confidence],
        by_nature=[CalibrationBucketOut(**vars(b)) for b in c.by_nature],
        by_horizon=[CalibrationBucketOut(**vars(b)) for b in c.by_horizon],
        backtest_seed=load_calibration_seed(),
    )


@router.get("/calibration-curve")
def get_calibration_curve(
    _user: User = Depends(get_current_user),
) -> dict:
    """Lightweight: the backtest calibration seed only (hit-rate by confidence x
    horizon), no heavy per-alert recompute. Used to annotate any signal with a
    'calibrated probability'. Empty dict when no seed file is present."""
    return load_calibration_seed() or {}
