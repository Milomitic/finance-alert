"""Le domande di partenza dello Studio: solo condizioni vere OGGI."""
from __future__ import annotations

import math

from app.services import studio_domande_oggi as sdo


def _onda(n: int, ampiezza: float = 0.01) -> list[float]:
    """Una serie che oscilla senza tendenza: nessuna condizione estrema."""
    return [100.0 * (1 + ampiezza * math.sin(i / 3.0)) for i in range(n)]


def test_una_serie_tranquilla_non_propone_niente():
    assert sdo.candidate_di("X", "X", "titolo", _onda(320), storia_intera=False) == []


def _calo_recente() -> list[float]:
    """Un nuovo massimo storico 60 sedute fa, poi −21% lento."""
    c = _onda(600) + [120.0]
    return c + [120.0 * (1 - 0.004 * k) for k in range(1, 60)]


def test_un_crollo_di_oggi_propone_il_movimento_con_la_soglia_sotto_il_caso():
    c = _onda(320)
    c[-1] = c[-6] * 0.86          # −14% in cinque sedute
    cand = sdo.candidate_di("X", "Xco", "titolo", c, storia_intera=False)
    mov = next(x for x in cand if x.tipo == "movimento_5")
    assert mov.parametri == {"simbolo": "X", "modello": "dopo_movimento", "soglia": "-10",
                             "sedute": "5", "orizzonte": "21"}
    assert "calo del 10% in 5 sedute" in mov.domanda and mov.oggi.startswith("Oggi −14,0%")
    # E' anche un nuovo minimo a 52 settimane e un RSI basso: stesse funzioni dello Studio.
    assert {"minimo_52s", "rsi_sotto_30"} <= {x.tipo for x in cand}


def test_il_calo_dal_massimo_solo_con_la_storia_intera():
    c = _calo_recente()
    con = sdo.candidate_di("M", "M", "mercato", c, storia_intera=True)
    senza = sdo.candidate_di("M", "M", "mercato", c, storia_intera=False)
    cali = next(x for x in con if x.tipo == "cali")
    assert cali.parametri["soglia_cali"] == "20"
    assert all(x.tipo != "cali" for x in senza)


def test_la_media_a_200_conta_solo_il_giorno_dell_attraversamento():
    assert sdo._punteggio_livello("sopra_ema200", 0.05, entrato_oggi=False) == 0.0
    assert sdo._punteggio_livello("sopra_ema200", 0.01, entrato_oggi=True) > 0


def _c(simbolo, tipo, p, origine="titolo"):
    return sdo.Candidata(simbolo, simbolo, origine, tipo, p, "?", "", {})


def test_una_per_simbolo_e_al_massimo_tre_per_tipo():
    cand = [_c("A", "minimo_52s", 3.0), _c("A", "rsi_sotto_30", 2.5)] + \
        [_c(s, "minimo_52s", 2.0) for s in "BCDE"] + [_c("F", "cali", 1.0)]
    scelte = sdo.scegli(cand)
    assert [x.simbolo for x in scelte].count("A") == 1
    assert sum(x.tipo == "minimo_52s" for x in scelte) == 3
    assert "F" in [x.simbolo for x in scelte]


def test_le_posizioni_passano_davanti_a_parita_di_condizione():
    c = _onda(320)
    c[-1] = c[-6] * 0.86
    pos = sdo.candidate_di("P", "P", "posizione", c, storia_intera=False)
    tit = sdo.candidate_di("T", "T", "titolo", c, storia_intera=False)
    assert max(x.punteggio for x in pos) > max(x.punteggio for x in tit)
    assert sdo.scegli(tit + pos)[0].simbolo == "P"


def test_l_endpoint_legge_il_catalogo_e_le_posizioni_dal_database(db, monkeypatch):
    """Un titolo crollato oggi e in posizione aperta: la sua domanda arriva
    prima, coi parametri dello studio. I mercati sono spenti (nessuna rete)."""
    from datetime import UTC, date, datetime, timedelta

    from fastapi.testclient import TestClient

    from app.api.deps import get_current_user, get_db
    from app.main import app
    from app.models import OhlcvDaily, Stock, User
    from app.models.etoro import EtoroPosizione, EtoroStrumento

    monkeypatch.setattr(sdo.ss, "serie_di", lambda _db, _s: None)
    monkeypatch.setattr(sdo, "_CACHE", None)
    monkeypatch.setattr(sdo, "_IN_CORSO", False)
    u = User(username="dq", password_hash="x")
    giu, calma = Stock(ticker="GIU", exchange="X", name="Giu Spa"), Stock(ticker="CALM", exchange="X", name="Calma")
    db.add_all([u, giu, calma])
    db.flush()
    oggi = date.today()
    c = _onda(320)
    c[-1] = c[-6] * 0.86
    for k, (a, b) in enumerate(zip(c, _onda(320), strict=True)):
        g = oggi - timedelta(days=319 - k)
        db.add(OhlcvDaily(stock_id=giu.id, date=g, open=a, high=a, low=a, close=a, volume=1))
        db.add(OhlcvDaily(stock_id=calma.id, date=g, open=b, high=b, low=b, close=b, volume=1))
    adesso = datetime.now(UTC)
    db.add(EtoroStrumento(instrument_id=1, simbolo="GIU", stock_id=giu.id, abbinamento="esatto", aggiornato_il=adesso))
    db.flush()
    db.add(EtoroPosizione(position_id=1, instrument_id=1, lato="long", leva=1, regolamento="reale", aperta_il=adesso,
                          prezzo_apertura=100, unita=1, importo_usd=100, vista_il=adesso))
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: u
    try:
        risposta = TestClient(app).get("/api/studio/domande_di_oggi").json()
    finally:
        app.dependency_overrides.clear()
    # Sotto pytest il calcolo gira sul posto, quindi la prima risposta e' pronta.
    assert risposta["in_preparazione"] is False
    r = risposta["domande"]
    assert [d["simbolo"] for d in r] == ["GIU"]
    assert r[0]["origine"] == "posizione" and r[0]["parametri"]["simbolo"] == "GIU"
    # La seconda lettura viene dalla cache, senza ricalcolare.
    monkeypatch.setattr(sdo, "calcola", lambda _db: [])
    assert sdo.domande_di_oggi()["domande"] == r
    # Una cache scaduta si ricalcola (in produzione dietro, sotto pytest sul posto).
    monkeypatch.setattr(sdo, "_CACHE", (sdo._CACHE[0] - sdo.DURATA_CACHE_S - 1, r))
    assert sdo.domande_di_oggi()["domande"] == []


def test_un_calcolo_fallito_lascia_la_pagina_in_preparazione_senza_errore(monkeypatch, db):
    monkeypatch.setattr(sdo, "_CACHE", None)
    monkeypatch.setattr(sdo, "_IN_CORSO", False)

    def rompi(_db):
        raise RuntimeError("giu")

    monkeypatch.setattr(sdo, "calcola", rompi)
    assert sdo.domande_di_oggi() == {"domande": [], "in_preparazione": True}
    assert sdo._IN_CORSO is False


def test_una_barra_rotta_nelle_ultime_sedute_spegne_le_domande_del_simbolo():
    """SOXX il 3/12/2026: +188% e poi −70% in due sedute, cioe' un dato rotto."""
    c = _onda(320)
    c[-1] = c[-6] * 0.86
    assert sdo.candidate_di("X", "X", "titolo", c, storia_intera=False)
    c[-10] = c[-11] * 2.88
    assert sdo.serie_sospetta(c)
    assert sdo.candidate_di("X", "X", "titolo", c, storia_intera=False) == []


def test_un_calo_dal_massimo_di_anni_fa_non_e_una_domanda_di_oggi_e_il_vix_mai():
    c = [200.0] + _onda(700)                      # il massimo e' la prima seduta
    assert all(x.tipo != "cali" for x in sdo.candidate_di("NG", "Gas", "mercato", c, storia_intera=True))
    recente = _calo_recente()
    assert any(x.tipo == "cali" for x in sdo.candidate_di("M", "M", "mercato", recente, storia_intera=True))
    assert all(x.tipo != "cali" for x in sdo.candidate_di("^VIX", "VIX", "mercato", recente, storia_intera=True))


def test_un_massimo_toccato_anni_fa_e_di_nuovo_quest_anno_conta_come_recente():
    """Con `c.index(picco)` (la PRIMA volta) questo calo sparirebbe."""
    c = [120.0] + _onda(700) + [120.0]
    c += [120.0 * (1 - 0.004 * k) for k in range(1, 60)]
    assert c.index(max(c)) == 0
    assert any(x.tipo == "cali" for x in sdo.candidate_di("M", "M", "mercato", c, storia_intera=True))
