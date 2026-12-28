"""FA-213 — le valute delle trimestrali nel calendario.

`Stock.market_cap` e' nella valuta di quotazione. Il calendario la ordinava
grezza e la scriveva col «$»: in un giorno con Samsung e Apple i mille miliardi
di won stavano davanti ai mille miliardi di dollari. EPS e ricavi hanno una
valuta loro, quella dei rendiconti, con l'eccezione degli ADR che pubblicano
l'EPS in dollari.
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
    MicroData,
    ValuteTrimestrale,
    valute_trimestrale,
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


def _quattro(eps: float) -> list[EarningsPoint]:
    return [
        EarningsPoint(date=d, eps_estimate=eps, eps_reported=eps, surprise_pct=0.0)
        for d in ("2026-01-15", "2026-04-15", "2026-07-15", "2026-10-15")
    ]


def _f(bilancio: str | None, *, trimestre: float | None = None, ttm: float | None = None,
       earnings: list[EarningsPoint] | None = None) -> Fundamentals:
    return Fundamentals(
        ticker="X", financial_currency=bilancio,
        earnings=earnings if earnings is not None else (_quattro(trimestre) if trimestre else []),
        micro=MicroData(eps_trailing=ttm),
    )


def test_ricavi_ed_eps_hanno_ciascuno_la_sua_valuta(db: Session):
    _titolo(db, "TSM", "USD", 1_800_000_000_000, financial_currency="TWD",
            next_revenue_estimate=1_250_000_000_000.0,
            earnings=_quattro(3.9), micro=MicroData(eps_trailing=15.4))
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
    _titolo(db, "VALE", "USD", 60_000_000_000, financial_currency="BRL",
            next_revenue_estimate=10.3e9, micro=MicroData(total_revenue=218e9))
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


@pytest.mark.parametrize(
    ("caso", "quotazione", "bilancio", "trimestre", "ttm", "attesa"),
    [
        # Stessa valuta: nessuna domanda da fare.
        ("USA", "USD", "USD", 2.0, 8.0, "USD"),
        # ADR che pubblica l'EPS in dollari: la somma dei quattro e' l'EPS a
        # dodici mesi, che sta nella valuta del prezzo.
        ("TSM", "USD", "TWD", 3.9, 15.4, "USD"),
        ("TM", "USD", "JPY", 5.0, 20.0, "USD"),
        # In perdita il rapporto dice la stessa cosa.
        ("PERDITA", "USD", "JPY", -5.0, -20.0, "USD"),
        # ADR con l'EPS nella valuta di bilancio: la somma vale il cambio volte
        # quello a dodici mesi.
        ("PDD", "USD", "CNY", 20.0, 11.4, "CNY"),
        ("KB", "USD", "KRW", 2600.0, 8.0, "KRW"),
        ("HSBC", "HKD", "USD", 0.32, 9.9, "USD"),
        # Cambio vicino a uno: gli utili che crescono spostano il rapporto piu'
        # del cambio, quindi i dati non decidono e resta la regola generale.
        ("ASML", "USD", "EUR", 7.0, 28.0, "EUR"),
        ("SHEL", "GBP", "USD", 1.0, 4.0, "USD"),
        # Un titolo di Londra in pence quota comunque in sterline.
        ("PENCE", "GBp", "GBP", 0.1, 0.4, "GBP"),
    ],
)
def test_la_valuta_dell_eps_la_dicono_i_numeri_del_titolo(
    caso, quotazione, bilancio, trimestre, ttm, attesa,
):
    f = _f(bilancio, trimestre=trimestre, ttm=ttm)
    assert valute_trimestrale(f, quotazione).eps == attesa, caso


def test_senza_prove_vale_la_valuta_dei_rendiconti():
    """Ogni ramo in cui il confronto non si puo' fare: mai un'ipotesi nuova."""
    tre = _quattro(5.0)[:3]
    perdite = _quattro(-5.0)
    for f in (
        _f("JPY"),                                  # nessun trimestre
        _f("JPY", ttm=20.0, earnings=tre),          # meno di un anno
        _f("JPY", trimestre=5.0),                   # nessun EPS a dodici mesi
        _f("JPY", trimestre=5.0, ttm=-20.0),        # in perdita
        _f("JPY", ttm=20.0, earnings=perdite),
    ):
        assert valute_trimestrale(f, "USD") == ValuteTrimestrale("JPY", "JPY", "JPY")


@pytest.mark.parametrize(("bilancio", "quotazione"), [("GEL", "GBP"), ("JPY", None), ("JPY", "ZZZ")])
def test_due_valute_senza_cambio_non_si_affermano(bilancio, quotazione):
    """BGEO.L: rendiconti in lari, EPS in sterline, e nessun cambio per il lari
    con cui accorgersene. Il ricavo pubblicato resta quello dei rendiconti."""
    f = _f(bilancio, trimestre=4.0, ttm=15.7)
    assert valute_trimestrale(f, quotazione) == ValuteTrimestrale(bilancio, None, None)


@pytest.mark.parametrize("fra_i_trimestri", [False, True])
def test_vale_stima_in_dollari_e_pubblicato_in_reais(fra_i_trimestri):
    """Il consenso di VALE e' tutto in dollari: gli EPS da soli non lo dicono,
    perche' l'EPS a dodici mesi e' schiacciato dalle svalutazioni."""
    trimestri = _quattro(0.36)
    if fra_i_trimestri:
        trimestri[-1].revenue_estimate = 10.3e9
    f = Fundamentals(
        ticker="VALE", financial_currency="BRL", earnings=trimestri,
        next_revenue_estimate=None if fra_i_trimestri else 10.3e9,
        micro=MicroData(eps_trailing=0.16, total_revenue=218e9),
    )
    assert valute_trimestrale(f, "USD") == ValuteTrimestrale("BRL", "USD", "USD")


def test_una_stima_nella_valuta_dei_rendiconti_non_dice_niente_sugli_eps():
    """TSM: ricavi stimati in dollari taiwanesi, EPS in dollari."""
    f = _f("TWD", trimestre=3.9, ttm=15.4)
    f.next_revenue_estimate, f.micro.total_revenue = 1.25e12, 3.6e12
    assert valute_trimestrale(f, "USD") == ValuteTrimestrale("TWD", "TWD", "USD")


def test_la_stima_e_di_un_trimestre_e_i_ricavi_di_un_anno():
    """PBR: col cambio a 5, confrontare un trimestre con l'anno intero
    basterebbe a scambiare i reais per dollari."""
    f = Fundamentals(ticker="PBR", financial_currency="BRL", next_revenue_estimate=1.36e11,
                     micro=MicroData(total_revenue=4.0e11))
    assert valute_trimestrale(f, "USD") == ValuteTrimestrale("BRL", "BRL", "BRL")


def test_contano_gli_ultimi_quattro_trimestri_non_i_primi():
    """Lo storico tiene anni: la somma di tutti direbbe un'altra valuta."""
    vecchi = [
        EarningsPoint(date=f"20{a}-01-15", eps_estimate=0.0, eps_reported=300.0, surprise_pct=0.0)
        for a in range(18, 26)
    ]
    f = _f("TWD", ttm=20.0, earnings=[*vecchi, *_quattro(5.0)])
    assert valute_trimestrale(f, "USD").eps == "USD"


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
