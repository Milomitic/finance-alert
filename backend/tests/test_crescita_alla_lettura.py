"""FA-224: le schede salvate prima della correzione si leggono gia' giuste,
senza aspettare i sette giorni del rinnovo. Cifre inventate."""
import time
from dataclasses import asdict

import pytest

from app.services import fetch_cache_store
from app.services import stock_fundamentals_service as sfs


def _salvata() -> sfs.Fundamentals:
    """Come era prima: la crescita di Yahoo (+900%) promossa senza controllo."""
    f = sfs.Fundamentals(ticker="XXXX.T")
    f.micro = sfs.MicroData(revenue_growth=9.0, revenue_growth_curr_fy=9.0, trailing_pe=12.0)
    f.curr_fy_revenue_estimate = 1000.0
    f.valuta_conti = f.valuta_stima_ricavi = "JPY"
    f.annual = [sfs.AnnualPoint(fiscal_year_end="2025-03-31", revenue=950.0, net_income=None, eps=None)]
    f.fetched_at = time.time()
    # calcolata con la scheda, da serie che qui non ci sono: non e' da rifare
    f.micro.revenue_growth_5y = 0.5
    return f


@pytest.fixture
def scheda_vecchia(db):
    sfs._CACHE.clear()
    fetch_cache_store.write_fundamentals(db, _salvata())
    yield db
    sfs._CACHE.clear()


def _idratata(db):
    sfs.hydrate_l1_from_db()
    return sfs._CACHE["XXXX.T"]


@pytest.mark.parametrize("leggi", [
    lambda db: sfs.get_fundamentals_cached(db, "XXXX.T"),
    lambda db: sfs.get_fundamentals("XXXX.T"),
    _idratata,
], ids=["per la scansione", "per la pagina", "all'avvio"])
def test_la_scheda_salvata_si_legge_corretta(scheda_vecchia, monkeypatch, leggi):
    monkeypatch.setattr(sfs, "_fetch_fresh", lambda t: pytest.fail("non deve scaricare"))

    f = leggi(scheda_vecchia)

    assert f.micro.revenue_growth == pytest.approx(1000 / 950 - 1)
    attesa = asdict(_salvata())
    letta = asdict(f)
    attesa["micro"]["revenue_growth"] = letta["micro"]["revenue_growth"]
    attesa["fetched_at"] = letta["fetched_at"]
    assert letta == attesa
    # una seconda lettura non cambia niente
    assert asdict(leggi(scheda_vecchia)) == letta


def test_le_valute_arrivate_dopo_ricalcolano_la_crescita(db):
    """Senza valuta della stima non si confronta; quando l'innesto la porta, la
    crescita si corregge senza aspettare un riavvio."""
    f = _salvata()
    f.valuta_stima_ricavi = None
    sfs._CACHE.clear()
    sfs._CACHE[f.ticker] = f

    sfs.innesta_bilanci(f.ticker, {"valuta_stima_ricavi": "JPY"})

    assert sfs._CACHE[f.ticker].micro.revenue_growth == pytest.approx(1000 / 950 - 1)
    sfs._CACHE.clear()
