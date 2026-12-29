"""LSE pence scaling on analyst price targets (HLMA.L regression).

yfinance returns .L analyst targets in PENCE (currency GBp) while all our
price paths normalize to POUNDS — unscaled, the analyst card showed a 4276
"target" next to a 39.40 price. The fetch-time extractors take a `scale`."""
import pandas as pd
import pytest

from app.services import stock_fundamentals_service as servizio
from app.services.stock_fundamentals_service import (
    _extract_price_target,
)


def test_price_target_scaled_pence_to_pounds():
    pt = {"current": 4300.0, "low": 3050.0, "mean": 4276.56, "median": 4300.0, "high": 5060.0}
    out = _extract_price_target(pt, scale=0.01)
    assert out.mean == pytest.approx(42.7656)
    assert out.low == pytest.approx(30.50)
    assert out.high == pytest.approx(50.60)


def test_price_target_default_scale_is_identity():
    pt = {"mean": 250.0, "low": 200.0, "high": 300.0}
    out = _extract_price_target(pt)
    assert out.mean == 250.0 and out.low == 200.0 and out.high == 300.0


def test_price_target_none_fields_stay_none():
    out = _extract_price_target({"mean": 4000.0}, scale=0.01)
    assert out.mean == pytest.approx(40.0)
    assert out.low is None and out.high is None


def test_i_target_dei_singoli_analisti_restano_in_dollari(monkeypatch):
    """FA-218: per CCEP.L Yahoo rende le righe di CCEP, in dollari. Diviso per
    cento, il target di 120 dollari usciva «£1,20» accanto a un prezzo di 91."""
    righe = pd.DataFrame(
        {"Firm": ["UBS"], "ToGrade": ["Buy"], "FromGrade": ["Buy"], "Action": ["main"],
         "priceTargetAction": ["Raises"], "currentPriceTarget": [120.0], "priorPriceTarget": [115.0]},
        index=pd.to_datetime(["2026-12-02"]),
    )
    monkeypatch.setattr(servizio, "_throttle_upstream_fetch", lambda: None)
    monkeypatch.setattr(servizio, "_merge_finnhub_revenue", lambda *_: None)
    monkeypatch.setattr(servizio, "_yf_fetch_with_retry", lambda _t: {
        "info": {"currency": "GBp", "financialCurrency": "EUR", "marketCap": 1.0, "trailingPE": 20.0},
        "analyst_price_targets": {"mean": 8700.0}, "upgrades_downgrades": righe,
    })
    f = servizio._fetch_fresh("CCEP.L")
    azione = f.analyst_actions[0]
    assert (azione.current_price_target, azione.prior_price_target) == (120.0, 115.0)
    # Il consenso invece e' nella valuta di quotazione, cioe' in pence.
    assert f.price_target.mean == pytest.approx(87.0)
    assert f.valuta_quotazione == "GBP"
