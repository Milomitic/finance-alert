"""Il seme del gate semina gli esiti a piu' orizzonti (FA-202, fetta 2).

Senza righe in `esiti_orizzonti` lo Studio «Dopo un segnale» rende una frase sola
(«nessun segnale di questo tipo») e il pavimento di contenuto del gate
misurerebbe quella: un test vero di niente. Qui si pretende che il seme dia alla
pagina cio' che deve mostrare — i casi di un titolo, la sua riga dentro quella
del settore e dell'universo, e orizzonti non ancora maturati — con la stessa
funzione che la serve in produzione.
"""
from datetime import date

import pytest

from app.models import Alert, EsitoOrizzonte
from app.models.ohlcv import OhlcvDaily
from app.models.stock import Stock
from app.scripts import seed_e2e
from app.scripts.seed_e2e import BARRE, CATALOGO, _giorni_feriali, semina_esiti_orizzonti
from app.services import replay_segnali_service, studio_segnali_service, studio_service

#: Un lunedi', un sabato e una domenica: i giorni che spostavano il conto dei feriali.
GIORNI = [date(2026, 12, 21), date(2026, 12, 19), date(2026, 12, 20)]


def _catalogo_con_barre(db, oggi: date) -> list[Stock]:
    """Il catalogo del seme con barre semplici (una per feriale, prezzo che sale)."""
    stocks = []
    feriali = _giorni_feriali(oggi, BARRE)
    for i, (ticker, nome, borsa, settore, *_resto) in enumerate(CATALOGO):
        s = Stock(ticker=ticker, exchange=borsa, name=nome, sector=settore)
        db.add(s)
        db.flush()
        for k, g in enumerate(feriali):
            prezzo = 100.0 + i + 0.1 * k
            db.add(OhlcvDaily(stock_id=s.id, date=g, open=prezzo, high=prezzo, low=prezzo,
                              close=prezzo, volume=1000))
        stocks.append(s)
    db.flush()
    return stocks


@pytest.mark.parametrize("oggi", GIORNI)
def test_lo_studio_trova_i_casi_di_aapl_dentro_settore_e_universo(db, oggi):
    stocks = _catalogo_con_barre(db, oggi)
    scritte = semina_esiti_orizzonti(db, stocks, oggi)
    db.commit()

    out = studio_segnali_service.dopo_segnale(
        db, stocks[0], detector=seed_e2e.DETECTOR_PASSATO, tono=None, oggi=oggi)

    assert scritte > 0 and scritte == db.query(EsitoOrizzonte).count()
    ambiti = {a["ambito"]: a for a in out["ambiti"]}
    assert list(ambiti) == ["titolo", "settore", "universo"]
    # Pavimento sui conteggi: «cinque casi» e non «qualche caso».
    assert len(out["casi"]) == 5
    esiti_aapl = {h: sum(1 for c in out["casi"] if c["esiti"][str(h)]) for h in (1, 5, 21, 63)}
    # 90 e 70 sedute le hanno tutte; 40, 12 e 3 lasciano «—» agli orizzonti piu' lunghi.
    assert esiti_aapl == {1: 5, 5: 4, 21: 3, 63: 2}
    # Il verso conta: un caso ribassista c'e', e il filtro lo toglie.
    assert {c["tono"] for c in out["casi"]} == {"bull", "bear"}
    solo_bull = studio_segnali_service.dopo_segnale(
        db, stocks[0], detector=seed_e2e.DETECTOR_PASSATO, tono="bull", oggi=oggi)
    assert len(solo_bull["casi"]) == 4

    # Il titolo sta dentro il settore e il settore dentro l'universo, a ogni orizzonte.
    n = {nome: {c["orizzonte"]: c["n"] for c in a["celle"]} for nome, a in ambiti.items()}
    for h in (1, 5, 21, 63):
        assert 0 < n["titolo"][h] < n["settore"][h] < n["universo"][h], (h, n)
    # Il controllo c'e' (cinque titoli): le celle portano il loro campione.
    assert all(c["n_controllo"] > 0 for a in ambiti.values() for c in a["celle"])


def test_gli_alert_del_seme_sono_archiviati_e_la_seconda_corsa_non_raddoppia(db):
    oggi = GIORNI[0]
    stocks = _catalogo_con_barre(db, oggi)
    prima = semina_esiti_orizzonti(db, stocks, oggi)
    assert prima > 0
    assert semina_esiti_orizzonti(db, stocks, oggi) == 0
    assert db.query(EsitoOrizzonte).count() == prima
    # /alerts non li elenca: archiviati, e il verso sta nello snapshot come per gli alert veri.
    alert = db.query(Alert).all()
    assert len(alert) == 17
    assert all(a.archived_at is not None for a in alert)


def test_un_titolo_senza_barre_non_fa_cadere_il_seme(db):
    """Controllo negativo sul ramo difensivo: niente chiusura, niente alert."""
    oggi = GIORNI[0]
    stocks = []
    for ticker, nome, borsa, *_ in CATALOGO:
        s = Stock(ticker=ticker, exchange=borsa, name=nome)
        db.add(s)
        stocks.append(s)
    db.flush()
    assert semina_esiti_orizzonti(db, stocks, oggi) == 0
    assert db.query(Alert).count() == 0


def test_righe_gia_scritte_dalla_valutazione_non_spengono_la_semina(db):
    """Nel seme vero la valutazione scrive GIA' delle righe (28, a uno o due
    orizzonti) prima di questa semina: una guardia «ci sono righe» la
    lascerebbe a zero e il gate misurerebbe lo Studio vuoto. Il segno e' il
    marcatore dei suoi alert."""
    oggi = GIORNI[0]
    stocks = _catalogo_con_barre(db, oggi)
    giorno = _giorni_feriali(oggi, BARRE)[-3]
    a = Alert(stock_id=stocks[0].id, signal_date=giorno, signal_name="trend_pullback",
              trigger_price=100, snapshot='{"tone": "bull"}')
    db.add(a)
    db.flush()
    db.add(EsitoOrizzonte(alert_id=a.id, stock_id=stocks[0].id, detector="trend_pullback", tono="bull",
                          ancora=giorno, orizzonte=1, ingresso=1.0, uscita=1.01, rendimento=0.01,
                          metodo="1", maturato_il=_ancora_di(oggi)))
    db.commit()

    assert semina_esiti_orizzonti(db, stocks, oggi) > 0
    assert semina_esiti_orizzonti(db, stocks, oggi) == 0


def _ancora_di(oggi: date):
    return seed_e2e._ancora(oggi)


def test_main_semina_gli_esiti_dopo_la_valutazione():
    """Chiamare la funzione non basta: deve essere chiamata da `main()`, e DOPO
    `valuta_senza_rete`, che puo' rivedere gli alert. Senza questo la riga si
    puo' togliere o spostare e i test sopra restano verdi."""
    import inspect

    corpo = inspect.getsource(seed_e2e.main)
    assert "semina_esiti_orizzonti(db, stocks, oggi)" in corpo
    assert corpo.index("valuta_senza_rete(db)") < corpo.index("semina_esiti_orizzonti(db, stocks, oggi)")


@pytest.mark.parametrize("oggi", GIORNI)
def test_lo_studio_trova_la_storia_lunga_gia_calcolata(db, oggi, monkeypatch):
    """FA-208: senza la riga di cache (o con un'impronta vecchia) la rotta
    lancerebbe il calcolo e il gate misurerebbe «sto rileggendo»."""
    stocks = _catalogo_con_barre(db, oggi)
    lanci: list[str] = []
    monkeypatch.setattr(replay_segnali_service, "_lancia", lanci.append)
    assert seed_e2e.semina_replay_segnali(db, stocks[0], oggi) > 20

    out = replay_segnali_service.storia_segnali(
        db, stocks[0].ticker, studio_service.serie_di(db, stocks[0].ticker),
        detector=seed_e2e.DETECTOR_PASSATO, tono="bull", puo_avviare=True)

    assert out["stato"] == "pronto" and lanci == []
    # Pavimento: celle piene a ogni orizzonte, 63 sedute comprese.
    assert [c["orizzonte"] for c in out["celle"]] == [1, 5, 21, 63]
    assert all(c["condizione"]["casi"] >= 15 and c["base"]["casi"] > 100 for c in out["celle"])


def test_main_semina_la_storia_lunga():
    import inspect

    assert "semina_replay_segnali(db, stocks[0], oggi)" in inspect.getsource(seed_e2e.main)
