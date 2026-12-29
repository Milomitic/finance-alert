"""FA-213 — le valute delle trimestrali nel calendario.

`Stock.market_cap` e' nella valuta di quotazione. Il calendario la ordinava
grezza e la scriveva col «$»: in un giorno con Samsung e Apple i mille miliardi
di won stavano davanti ai mille miliardi di dollari. EPS, ricavi e stime hanno
ciascuno la valuta che dichiara la fonte (`valute_scheda`, FA-217).
"""
from __future__ import annotations

import json
from dataclasses import fields
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import Stock, StockScore, User
from app.schemas.calendar import EarningsEventOut
from app.services import calendar_service, fx_service
from app.services import stock_fundamentals_service as sfs
from app.services.calendar_service import EarningsEvent
from app.services.stock_fundamentals_service import (
    EarningsPoint,
    Fundamentals,
)

GIORNO = date(2027, 1, 28)


@pytest.fixture(autouse=True)
def _senza_cache_ne_rete(monkeypatch):
    """I cambi sono quelli della tabella di riserva, uguali a ogni corsa."""
    monkeypatch.setattr(fx_service, "_CACHE", {})
    sfs._CACHE.clear()
    yield
    sfs._CACHE.clear()


def _titolo(db: Session, ticker: str, currency: str | None, cap: int | None, **fond) -> None:
    s = Stock(ticker=ticker, exchange="NASDAQ", name=ticker, currency=currency, market_cap=cap)
    db.add(s)
    db.flush()
    db.add(StockScore(
        stock_id=s.id, composite=70.0, quality=50.0, growth=50.0, value=50.0,
        momentum=50.0, sentiment=50.0, risk_tier="moderate",
        computed_at=datetime.now(UTC), breakdown=json.dumps({}),
    ))
    db.commit()
    sfs._CACHE[ticker] = Fundamentals(
        ticker=ticker, next_earnings_date=GIORNO.isoformat(),
        fetched_at=datetime.now(UTC).timestamp(), **fond,
    )


def _eventi(db: Session) -> list[EarningsEvent]:
    ev = calendar_service.get_events(db, GIORNO, GIORNO, kinds={"earnings"})
    return [e for e in ev if isinstance(e, EarningsEvent)]


# ─── capitalizzazione ───────────────────────────────────────────────────


def test_le_trimestrali_del_giorno_si_ordinano_in_dollari(db: Session):
    """Il numero piu' grande e' quello in won, l'azienda piu' grande no."""
    _titolo(db, "WON", "KRW", 1_100_000_000_000_000)   # ~846 miliardi di $
    _titolo(db, "YEN", "JPY", 45_000_000_000_000)      # ~300 miliardi di $
    _titolo(db, "DOLLARI", "USD", 3_000_000_000_000)
    _titolo(db, "HONGKONG", "HKD", 4_000_000_000_000)  # ~513 miliardi di $
    assert [e.ticker for e in _eventi(db)] == ["DOLLARI", "WON", "HONGKONG", "YEN"]


def test_la_cifra_resta_nativa_e_porta_la_sua_valuta(db: Session):
    _titolo(db, "WON", "KRW", 1_300_000_000_000)
    e = _eventi(db)[0]
    assert (e.market_cap, e.currency) == (1_300_000_000_000, "KRW")
    assert e.market_cap_usd == pytest.approx(1_000_000_000)


@pytest.mark.parametrize("valuta", [None, "", "ZZZ"])
def test_una_valuta_ignota_va_in_fondo_e_non_vale_dollari(db: Session, valuta):
    _titolo(db, "IGNOTA", valuta, 9_000_000_000_000_000)
    _titolo(db, "PICCOLA", "USD", 1_000_000)
    ev = _eventi(db)
    assert [e.ticker for e in ev] == ["PICCOLA", "IGNOTA"]
    assert ev[1].market_cap_usd is None


# ─── ricavi ed EPS ──────────────────────────────────────────────────────


def test_ricavi_ed_eps_hanno_ciascuno_la_sua_valuta(db: Session):
    _titolo(db, "TSM", "USD", 1_800_000_000_000, financial_currency="TWD",
            next_revenue_estimate=1_250_000_000_000.0,
            valuta_conti="TWD", valuta_stima_ricavi="TWD", valuta_eps="USD")
    _titolo(db, "SENZA", "USD", 1_000_000, next_revenue_estimate=5e9)
    ev = {e.ticker: e for e in _eventi(db)}
    tsm = ev["TSM"]
    assert (tsm.revenue_currency, tsm.revenue_estimate_currency, tsm.eps_currency) == ("TWD", "TWD", "USD")
    assert tsm.eps_usd_rate == 1.0
    # Bilancio di valuta ignota: ignota, non quella di quotazione.
    assert ev["SENZA"].revenue_currency is None
    assert ev["SENZA"].revenue_estimate_currency is None
    assert ev["SENZA"].eps_currency is None
    assert ev["SENZA"].eps_usd_rate is None


def test_l_evento_tiene_distinte_stima_e_pubblicato(db: Session):
    """VALE: Yahoo ha tutto in dollari, ma il ricavo pubblicato viene da Finnhub ed
    e' in reais. Etichettato coi conti, 53 miliardi battevano una stima di 11."""
    _titolo(db, "VALE", "USD", 60_000_000_000, financial_currency="BRL", next_revenue_estimate=10.3e9,
            valuta_conti="USD", valuta_stima_ricavi="USD", valuta_eps="USD")
    (e,) = _eventi(db)
    assert (e.revenue_currency, e.revenue_estimate_currency, e.eps_currency) == ("BRL", "USD", "USD")


def test_il_cambio_per_ordinare_gli_eps_e_quello_della_loro_valuta(db: Session):
    _titolo(db, "KRX", "KRW", 1_000_000, financial_currency="KRW", next_eps_estimate=2600.0)
    (e,) = _eventi(db)
    assert e.eps_usd_rate == pytest.approx(1 / 1300)


def test_una_stima_di_ricavo_a_zero_e_una_stima_che_manca(db: Session):
    """Yahoo scrive 0 per chi fattura miliardi."""
    _titolo(db, "LONDRA", "GBP", 2_000_000, financial_currency="GBP", next_revenue_estimate=0.0)
    _titolo(db, "USA", "USD", 1_000_000, financial_currency="USD", next_revenue_estimate=5e9)
    assert {e.ticker: e.revenue_estimate for e in _eventi(db)} == {"LONDRA": None, "USA": 5e9}


# ─── dall'evento alla risposta ──────────────────────────────────────────


def test_ogni_campo_dell_evento_arriva_alla_risposta(db: Session):
    """⚠️ La rotta ricopiava i campi a uno a uno e `revenue_reported`, calcolato
    qui e dichiarato la', non e' mai arrivato al calendario."""
    assert set(EarningsEventOut.model_fields) == {f.name for f in fields(EarningsEvent)}

    _titolo(db, "MIO", "KRW", 1_300_000_000_000, financial_currency="KRW", earnings=[
        EarningsPoint(date="2027-01-20", eps_estimate=1.0, eps_reported=1.5, surprise_pct=50.0,
                      revenue_estimate=10.0, revenue_reported=12.0),
    ])
    u = User(username="calendario_valuta", password_hash="x")
    db.add(u)
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: u
    try:
        r = TestClient(app).get(
            "/api/calendar", params={"from": "2027-01-20", "to": "2027-01-20", "kinds": "earnings"},
        )
    finally:
        app.dependency_overrides.clear()
    assert r.status_code == 200, r.text
    (e,) = r.json()["events"]
    assert (e["currency"], e["revenue_currency"], e["eps_currency"]) == ("KRW", "KRW", "KRW")
    assert e["market_cap_usd"] == pytest.approx(1_000_000_000)
    assert (e["revenue_estimate"], e["revenue_reported"]) == (10.0, 12.0)
