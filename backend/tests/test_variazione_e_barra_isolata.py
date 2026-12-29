"""Una barra isolata non deve azzerare la variazione di un'intera borsa.

In produzione il 29/12: a Londra il 28 era festa, ma un titolo aveva una barra
di quel giorno. La guardia sulle righe in ritardo prendeva come riferimento la
data massima della borsa, quindi quasi tutti i titoli di Londra restavano senza
variazione nello screener, nei movers, nella mappa e nei settori.
"""
from datetime import date, timedelta

from app.models import OhlcvDaily, Stock
from app.models.stock_metrics import StockMetrics
from app.services import market_stats_service

OGGI = date.today()


def _titolo(db, ticker: str, ultima: date, borsa: str = "LSE") -> int:
    s = Stock(ticker=ticker, exchange=borsa, name=ticker, country="GB", sector="Financials")
    db.add(s)
    db.flush()
    for i in range(30):
        prezzo = 100.0 + i
        db.add(OhlcvDaily(stock_id=s.id, date=ultima - timedelta(days=29 - i),
                          open=prezzo, high=prezzo + 1, low=prezzo - 1, close=prezzo, volume=1000))
    db.commit()
    return s.id


def _variazioni(db) -> dict[int, float | None]:
    market_stats_service.recompute_snapshot(db)
    return {r.stock_id: r.change_pct for r in db.query(StockMetrics).all()}


def test_una_barra_isolata_non_azzera_la_borsa(db):
    seduta = OGGI - timedelta(days=5)
    normali = [_titolo(db, f"N{i}.L", seduta) for i in range(8)]
    isolato = _titolo(db, "FESTA.L", seduta + timedelta(days=4))
    v = _variazioni(db)
    assert len(normali) == 8
    assert all(v[i] is not None for i in normali), v
    assert v[isolato] is not None


def test_chi_e_in_ritardo_resta_senza_variazione(db):
    seduta = OGGI - timedelta(days=2)
    freschi = [_titolo(db, f"F{i}.L", seduta) for i in range(8)]
    indietro = _titolo(db, "LENTO.L", seduta - timedelta(days=1))
    v = _variazioni(db)
    assert all(v[i] is not None for i in freschi)
    assert v[indietro] is None


def test_un_quarto_dei_titoli_basta_a_fare_la_seduta(db):
    """Un giro interrotto a meta': chi ha la seduta nuova fa il riferimento, gli
    altri non mostrano la mossa di ieri come se fosse di oggi."""
    nuovi = [_titolo(db, f"A{i}.L", OGGI - timedelta(days=1)) for i in range(2)]
    vecchi = [_titolo(db, f"B{i}.L", OGGI - timedelta(days=2)) for i in range(6)]
    v = _variazioni(db)
    assert all(v[i] is not None for i in nuovi)
    assert all(v[i] is None for i in vecchi)


def test_ogni_borsa_ha_il_suo_riferimento(db):
    londra = _titolo(db, "UNO.L", OGGI - timedelta(days=3))
    new_york = _titolo(db, "DUE", OGGI - timedelta(days=1), borsa="NYSE")
    v = _variazioni(db)
    assert v[londra] is not None and v[new_york] is not None
