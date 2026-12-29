"""FA-204 fetta 6: lo studio unisce la tabella delle trimestrali e la cache."""
from datetime import date, timedelta

import pytest

from app.models import TrimestraleStorica
from app.services import stock_fundamentals_service as sfs
from app.services import studio_service as ss

#: Un giorno di riferimento; le trimestrali distano 90 giorni l'una dall'altra.
D0 = date(2015, 1, 5)


def _g(n: int) -> date:
    return D0 + timedelta(days=90 * n)


def _cache(monkeypatch: pytest.MonkeyPatch, *righe: tuple[date, float | None, float]) -> None:
    monkeypatch.setitem(sfs._CACHE, "UNI", sfs.Fundamentals(ticker="UNI", earnings=[
        sfs.EarningsPoint(date=g.isoformat(), eps_estimate=stima, eps_reported=reale, surprise_pct=None)
        for g, stima, reale in righe]))


def _tabella(db, *righe: tuple[date, float | None, float | None]) -> None:
    db.add_all(TrimestraleStorica(simbolo="UNI", data=g, stima=stima, riportato=reale)
               for g, stima, reale in righe)
    db.commit()


def test_una_riga_in_tabella_non_toglie_le_venti_della_cache(db, monkeypatch):
    _cache(monkeypatch, *((_g(n), 1.0, 2.0) for n in range(1, 21)))
    _tabella(db, (_g(0), 1.0, 2.0))
    assert ss.date_trimestrali(db, "uni") == [_g(n) for n in range(21)]


def test_senza_cache_bastano_le_righe_della_tabella(db, monkeypatch):
    monkeypatch.delitem(sfs._CACHE, "UNI", raising=False)
    _tabella(db, (_g(1), 1.0, 0.5), (_g(0), None, 0.5), (_g(2), 1.0, None))
    date_, conti = ss.date_trimestrali_e_sorprese(db, "UNI")
    assert date_ == [_g(0), _g(1)]                      # senza EPS riportato non conta
    assert conti == {"battute": 0, "mancate": 1, "senza_stima": 1}


def test_a_parita_di_data_prevale_la_tabella(db, monkeypatch):
    _cache(monkeypatch, (_g(0), 1.0, 0.8))              # per la cache: mancata
    _tabella(db, (_g(0), 1.0, 1.2))                     # per la tabella: battuta
    assert ss.date_trimestrali_e_sorprese(db, "UNI")[1] == {"battute": 1, "mancate": 0, "senza_stima": 0}
    assert ss.date_trimestrali(db, "UNI", "battute") == [_g(0)]


def test_un_vuoto_della_tabella_non_cancella_la_stima_della_cache(db, monkeypatch):
    _cache(monkeypatch, (_g(0), 1.0, 1.0))
    _tabella(db, (_g(0), None, 1.0))
    assert ss.date_trimestrali_e_sorprese(db, "UNI")[1] == {"battute": 1, "mancate": 0, "senza_stima": 0}


@pytest.mark.parametrize("scarto", [-1, 1])
def test_un_giorno_di_scarto_fra_le_fonti_e_la_stessa_trimestrale(db, monkeypatch, scarto):
    _cache(monkeypatch, (_g(0) + timedelta(days=scarto), 1.0, 1.2), (_g(1), 1.0, 1.2))
    _tabella(db, (_g(0), 1.0, 1.2))
    assert ss.date_trimestrali(db, "UNI") == [_g(0), _g(1)]


def test_due_giorni_di_scarto_restano_due(db, monkeypatch):
    _cache(monkeypatch, (_g(0) + timedelta(days=2), 1.0, 1.2))
    _tabella(db, (_g(0), 1.0, 1.2))
    assert len(ss.date_trimestrali(db, "UNI")) == 2


def test_una_data_corretta_dalla_fonte_non_la_conta_due_volte(db, monkeypatch):
    """La fonte sposta il giorno: in tabella restano due righe, la storia non si
    cancella. Prevale l'ultima scritta, coi vuoti presi dalla prima."""
    monkeypatch.delitem(sfs._CACHE, "UNI", raising=False)
    _tabella(db, (_g(0), 1.0, 0.8))
    _tabella(db, (_g(0) - timedelta(days=1), None, 1.2))
    _tabella(db, (_g(1), 1.0, 1.2))
    date_, conti = ss.date_trimestrali_e_sorprese(db, "UNI")
    assert date_ == [_g(0) - timedelta(days=1), _g(1)]
    assert conti == {"battute": 2, "mancate": 0, "senza_stima": 0}
