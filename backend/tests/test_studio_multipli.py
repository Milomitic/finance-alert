"""FA-203: la stessa domanda su 2-4 simboli (`/api/studio/multipli`).

Il vincolo che conta e' la PARITA': ogni voce deve essere la risposta del
modello singolo sullo stesso simbolo, e il tentativo registrato la stessa
variante. Se i multipli calcolassero per conto loro, la stessa domanda darebbe
due numeri e conterebbe due volte nel contatore di FA-200."""
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import MacroObservation, MacroSeries, OhlcvDaily, Stock, StudioTentativo, User
from app.services import studio_multipli_service as sm

D0 = date(2024, 1, 1)
#: Il riscaldamento di «dopo un livello» ne prende 251: ne servono molte di piu'.
SEDUTE = 640


def _titolo(db, ticker: str, prezzi: dict[int, float]) -> None:
    s = Stock(ticker=ticker, exchange="X", name=ticker)
    db.add(s)
    db.flush()
    db.add_all([OhlcvDaily(stock_id=s.id, date=D0 + timedelta(days=i), open=p, high=p, low=p,
                           close=p, volume=1) for i, p in prezzi.items()])


def _a_denti(passo: int, caduta: float) -> dict[int, float]:
    """Cali periodici, per avere casi distribuiti e un intervallo della media."""
    return {i: 100.0 - caduta if i % passo < 5 else 100.0 + (i % 3) for i in range(SEDUTE)}


@pytest.fixture
def client(db):
    u = User(username="mu", password_hash="x")
    db.add(u)
    _titolo(db, "AAA", _a_denti(40, 12.0))
    _titolo(db, "BBB", _a_denti(55, 20.0))
    _titolo(db, "CCC", _a_denti(70, 8.0))
    _titolo(db, "PIATTO", {i: 100.0 for i in range(SEDUTE)})
    _titolo(db, "REF", {i: 100.0 + i * 0.01 for i in range(SEDUTE)})
    _titolo(db, "POCO", {i: 10.0 for i in range(20)})
    # La curva: positiva nella prima meta', invertita nella seconda.
    curva = MacroSeries(fred_series_id="T10Y2Y", label="Curva", region="US", importance="low")
    db.add(curva)
    db.flush()
    db.add_all([MacroObservation(series_id=curva.id, date=D0 + timedelta(days=i),
                                 value=0.5 if i < SEDUTE // 2 else -0.5) for i in range(-1, SEDUTE)])
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: u
    yield TestClient(app)
    app.dependency_overrides.clear()


MOSSA = {"modello": "dopo_movimento", "sedute": 5, "soglia_pct": -5, "orizzonte": 5}
LIVELLO = {"modello": "dopo_livello", "condizione": "sopra_ema200", "orizzonte": 5}


def _multipli(client, simbolo: str, altri: str, **q) -> dict:
    r = client.get("/api/studio/multipli", params={"simbolo": simbolo, "altri": altri, **q})
    assert r.status_code == 200, r.text
    return r.json()


def _singolo(client, simbolo: str, **q) -> dict:
    q = dict(q)
    r = client.get(f"/api/studio/{q.pop('modello')}", params={"simbolo": simbolo, **q})
    assert r.status_code == 200, r.text
    return r.json()


def _impronte(db) -> list[tuple[str, str, str]]:
    return [(r.simbolo, r.modello, r.impronta)
            for r in db.scalars(select(StudioTentativo).order_by(StudioTentativo.id))]


@pytest.mark.parametrize("domanda", [
    MOSSA, LIVELLO, {**MOSSA, "netto": "REF"}, {**MOSSA, "netto": "REF", "su": "rapporto"},
    {**LIVELLO, "netto": "REF", "su": "rapporto"},
    {**MOSSA, "contesto": "curva_positiva"}, {**LIVELLO, "contesto": "curva_invertita"},
])
def test_ogni_voce_e_il_modello_singolo_con_la_stessa_variante(client, db, domanda):
    singoli = [_singolo(client, t, **domanda) for t in ("AAA", "BBB", "CCC")]
    del_singolo = _impronte(db)
    r = _multipli(client, "aaa", "bbb,CCC", **domanda)
    assert [v["simbolo"] for v in r["voci"]] == ["AAA", "BBB", "CCC"]
    assert [v["risultato"] for v in r["voci"]] == singoli
    assert [v["errore"] for v in r["voci"]] == [None] * 3
    assert r["modello"] == domanda["modello"] and r["simboli_guardati"] == 3
    assert len(del_singolo) == 3
    assert _impronte(db)[3:] == del_singolo
    # La stessa domanda rifatta non e' una variante nuova: una per simbolo.
    assert r["tentativi"] == 3 and r["giorni"] == 30


@pytest.mark.parametrize(("domanda", "pavimento"), [
    (MOSSA, 20), (LIVELLO, 5), ({**LIVELLO, "netto": "REF", "su": "rapporto"}, 5),
    ({**MOSSA, "contesto": "curva_positiva"}, 10), ({**LIVELLO, "contesto": "curva_invertita"}, 2),
])
def test_i_casi_della_parita_non_sono_vuoti(client, domanda, pavimento):
    r = _multipli(client, "AAA", "BBB,CCC", **domanda)
    casi = [v["risultato"]["condizione"]["casi"] for v in r["voci"]]
    assert min(casi) >= pavimento, casi


def test_il_contesto_restringe_davvero_i_casi_di_ogni_voce(client):
    senza = _multipli(client, "AAA", "BBB,CCC", **MOSSA)
    con = _multipli(client, "AAA", "BBB,CCC", **MOSSA, contesto="curva_positiva")
    for a, b in zip(senza["voci"], con["voci"], strict=True):
        assert b["risultato"]["condizione"]["casi"] < a["risultato"]["condizione"]["casi"]


@pytest.mark.parametrize("altri", ["", "AAA", " aaa ,AAA", "BBB,CCC,REF,PIATTO"])
def test_meno_di_due_o_piu_di_quattro_simboli_e_422(client, db, altri):
    r = client.get("/api/studio/multipli", params={"simbolo": "AAA", "altri": altri, **MOSSA})
    assert r.status_code == 422, r.text
    assert _impronte(db) == []


def test_quattro_simboli_e_i_doppioni_tolti_nell_ordine(client):
    r = _multipli(client, "CCC", "bbb,ccc,AAA,,BBB,REF", **MOSSA)
    assert [v["simbolo"] for v in r["voci"]] == ["CCC", "BBB", "AAA", "REF"]


def test_un_simbolo_senza_storia_non_ferma_gli_altri_e_non_conta(client, db):
    r = _multipli(client, "AAA", "NOPE,POCO,BBB", **MOSSA)
    voci = {v["simbolo"]: v for v in r["voci"]}
    assert voci["NOPE"]["risultato"] is None and "NOPE" in voci["NOPE"]["errore"]
    assert voci["POCO"]["risultato"] is None and "POCO" in voci["POCO"]["errore"]
    assert voci["AAA"]["risultato"]["condizione"]["casi"] > 0
    assert r["simboli_guardati"] == 2 and r["tentativi"] == 2
    assert [s for s, _m, _i in _impronte(db)] == ["AAA", "BBB"]


def test_il_simbolo_uguale_al_riferimento_e_un_errore_della_sua_voce(client):
    r = _multipli(client, "AAA", "REF", **MOSSA, netto="REF", su="rapporto")
    assert r["voci"][0]["risultato"] is not None
    assert r["voci"][1]["risultato"] is None and "diverso" in r["voci"][1]["errore"]


def test_i_tentativi_dell_insieme_sommano_le_varianti_dei_suoi_simboli(client):
    _singolo(client, "AAA", **{**MOSSA, "soglia_pct": -8})
    _singolo(client, "CCC", **{**MOSSA, "soglia_pct": -8})  # fuori dall'insieme
    assert _multipli(client, "AAA", "BBB", **MOSSA)["tentativi"] == 3


def test_la_scala_e_comune_e_copre_gli_intervalli_di_tutte_le_voci(client):
    r = _multipli(client, "AAA", "BBB,CCC", **MOSSA)
    intervalli = [v["risultato"]["condizione"]["intervallo"] for v in r["voci"]]
    assert all(intervalli)
    assert r["scala"] == [min(i[0] for i in intervalli), max(i[1] for i in intervalli)]
    assert len({tuple(i) for i in intervalli}) == 3  # non e' la scala di uno solo
    # Nessun caso in nessuna voce: nessun asse da disegnare.
    assert _multipli(client, "PIATTO", "REF", **MOSSA)["scala"] is None


def test_una_media_senza_intervallo_sta_comunque_sulla_scala():
    voci = [{"risultato": {"condizione": {"media": 0.01, "intervallo": [-0.02, 0.04]}}},
            {"risultato": {"condizione": {"media": 0.09, "intervallo": None}}},
            {"risultato": {"condizione": {"media": None, "intervallo": None}}},
            {"risultato": None}]
    assert sm.scala_comune(voci) == [-0.02, 0.09]


@pytest.mark.parametrize(("q", "stato"), [
    ({"modello": "cono"}, 422),
    ({**MOSSA, "soglia_pct": 0}, 422),
    ({"modello": "dopo_livello", "orizzonte": 5}, 422),
    ({**MOSSA, "su": "rapporto"}, 422),
    ({**MOSSA, "netto": "NOPE"}, 404),
    ({**MOSSA, "netto": "POCO"}, 404),
    ({**MOSSA, "contesto": "vix_alto"}, 404),
])
def test_un_errore_della_domanda_vale_per_tutta_la_richiesta(client, db, q, stato):
    r = client.get("/api/studio/multipli", params={"simbolo": "AAA", "altri": "BBB", **q})
    assert r.status_code == stato, r.text
    assert _impronte(db) == []


def test_al_netto_di_se_stesso_non_e_una_cella_di_zeri(client, db):
    """Con la condizione sul PREZZO l'esito di REF al netto di REF e' zero per
    costruzione: non e' un risultato, e non conta come variante."""
    r = _multipli(client, "AAA", "REF", **MOSSA, netto="ref")
    assert r["voci"][0]["risultato"] is not None
    assert r["voci"][1]["risultato"] is None and "diverso" in r["voci"][1]["errore"]
    assert r["simboli_guardati"] == 1
    assert [s for s, _m, _i in _impronte(db)] == ["AAA"]
