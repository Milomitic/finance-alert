"""FA-203: la condizione sul RAPPORTO A/B (`su=rapporto`).

«Al netto di» (FA-197) tiene la condizione sul prezzo di A e misura l'esito sul
rapporto; `su=rapporto` mette sul rapporto anche la condizione. Le serie di
prova sono costruite perche' i due insiemi di casi siano disgiunti: se la rotta
rispondesse alla domanda sbagliata, le date lo direbbero."""
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import OhlcvDaily, Stock, StudioTentativo, User
from app.services import studio_service as ss
from app.services import studio_tentativi_service as sts

D0 = date(2024, 1, 1)


def _g(i: int) -> date:
    return D0 + timedelta(days=i)


def _titolo(db, ticker: str, prezzi: dict[int, float]) -> None:
    s = Stock(ticker=ticker, exchange="X", name=ticker)
    db.add(s)
    db.flush()
    db.add_all([OhlcvDaily(stock_id=s.id, date=_g(i), open=p, high=p, low=p, close=p, volume=1)
                for i, p in prezzi.items()])


@pytest.fixture
def client(db):
    u = User(username="st", password_hash="x")
    db.add(u)
    # «Dopo un movimento»: al giorno 30 A e B calano insieme (il rapporto non si
    # muove); al giorno 70 B sale e A sta fermo (cala solo il rapporto).
    _titolo(db, "AAA", {i: 100.0 if i < 30 else 85.0 for i in range(120)})
    _titolo(db, "BBB", {i: 100.0 if i < 30 else 85.0 if i < 70 else 105.0 for i in range(120)})
    # Storia che comincia dopo e finisce prima: le date in comune sono 10..109.
    _titolo(db, "CCC", {i: 50.0 + (i % 7) for i in range(10, 110)})
    # «Dopo un livello»: al giorno 270 A e B salgono insieme (il prezzo di A
    # passa sopra la EMA, il rapporto resta 1); al 290 scende solo B.
    _titolo(db, "LVA", {i: 100.0 if i < 270 else 110.0 for i in range(320)})
    _titolo(db, "LVB", {i: 100.0 if i < 270 else 110.0 if i < 290 else 99.0 for i in range(320)})
    # Dopo il caso il rapporto si muove e A no: B sale a 70 e torna giu' a 75.
    _titolo(db, "PTA", {i: 100.0 for i in range(120)})
    _titolo(db, "PTB", {i: 125.0 if 70 <= i < 75 else 100.0 for i in range(120)})
    _titolo(db, "POCO", {i: 10.0 for i in range(20)})
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: u
    yield TestClient(app)
    app.dependency_overrides.clear()


def _get(client, rotta: str, **q) -> dict:
    r = client.get(f"/api/studio/{rotta}", params=q)
    assert r.status_code == 200, r.text
    return r.json()


def _date_casi(r: dict) -> list[str]:
    return sorted(c["data"] for c in r["elenco_casi"])


MOSSA = {"simbolo": "AAA", "netto": "BBB", "sedute": 5, "soglia_pct": -5, "orizzonte": 5}


def test_la_condizione_sul_rapporto_trova_i_giorni_del_rapporto(client):
    prezzo = _get(client, "dopo_movimento", **MOSSA)
    rapporto = _get(client, "dopo_movimento", **MOSSA, su="rapporto")
    assert _date_casi(prezzo) == [_g(i).isoformat() for i in range(30, 35)]
    assert _date_casi(rapporto) == [_g(i).isoformat() for i in range(70, 75)]
    assert rapporto["su"] == "rapporto" and rapporto["netto"] == "BBB"
    assert prezzo["su"] == "prezzo"
    # `oggi` descrive il rapporto: oggi fermo, la mossa e' zero.
    assert rapporto["oggi"]["mossa"] == 0.0 and rapporto["oggi"]["dentro"] is False


def test_anche_l_esito_sta_sul_rapporto(client):
    q = {"simbolo": "PTA", "netto": "PTB", "sedute": 5, "soglia_pct": -5, "orizzonte": 5, "su": "rapporto"}
    r = _get(client, "dopo_movimento", **q)
    # Cinque casi (70..74): il rapporto va da 0,8 a 1 (+25%), A resta fermo.
    assert [c["esito"] for c in r["elenco_casi"]] == [pytest.approx(0.25)] * 5
    griglia = _get(client, "sensibilita", simbolo="PTA", netto="PTB", sedute=5, soglia_pct=-5, su="rapporto")
    cella = next(c for c in griglia["celle"] if c["soglia_pct"] == -5 and c["orizzonte"] == 5)
    assert cella["mediana"] == pytest.approx(0.25)


def test_il_livello_sul_rapporto_trova_l_ingresso_del_rapporto(client):
    q = {"simbolo": "LVA", "netto": "LVB", "condizione": "sopra_ema200", "orizzonte": 5}
    assert _date_casi(_get(client, "dopo_livello", **q)) == [_g(270).isoformat()]
    r = _get(client, "dopo_livello", **q, su="rapporto")
    assert _date_casi(r) == [_g(290).isoformat()]
    assert r["su"] == "rapporto" and r["oggi"]["dentro"] is True


def test_la_risposta_dichiara_le_date_in_comune(client):
    r = _get(client, "dopo_movimento", **{**MOSSA, "netto": "CCC"}, su="rapporto")
    assert (r["dal"], r["al"], r["sedute_comuni"]) == (_g(10).isoformat(), _g(109).isoformat(), 100)
    solo = _get(client, "dopo_movimento", simbolo="AAA", sedute=5, soglia_pct=-5, orizzonte=5)
    assert (solo["dal"], solo["al"], solo["sedute_comuni"]) == (_g(0).isoformat(), _g(119).isoformat(), 120)
    assert solo["netto"] is None and solo["su"] == "prezzo"


@pytest.mark.parametrize(("rotta", "extra"), [
    ("dopo_movimento", {}), ("sensibilita", {}), ("dopo_livello", {"condizione": "sopra_ema200"}),
])
def test_il_rapporto_senza_riferimento_o_con_se_stesso_e_422(client, rotta, extra):
    base = {"simbolo": "AAA", "su": "rapporto", **extra}
    assert client.get(f"/api/studio/{rotta}", params=base).status_code == 422
    assert client.get(f"/api/studio/{rotta}", params={**base, "netto": "aaa"}).status_code == 422
    assert client.get(f"/api/studio/{rotta}", params={**base, "netto": "NOPE"}).status_code == 404
    assert client.get(f"/api/studio/{rotta}", params={**base, "netto": "POCO"}).status_code == 404
    assert client.get(f"/api/studio/{rotta}", params={**base, "netto": "BBB", "su": "altro"}).status_code == 422


def test_la_cella_corrente_della_sensibilita_e_il_risultato_principale(client):
    for su, attesi in (("prezzo", 5), ("rapporto", 5)):
        principale = _get(client, "dopo_movimento", **MOSSA, su=su)
        griglia = _get(client, "sensibilita", simbolo="AAA", netto="BBB", sedute=5, soglia_pct=-5, su=su)
        cella = next(c for c in griglia["celle"] if c["soglia_pct"] == -5 and c["orizzonte"] == 5)
        assert cella["casi"] == principale["condizione"]["casi"] == attesi
        assert cella["differenza"] == principale["differenza"]
        assert griglia["su"] == su and griglia["sedute_comuni"] == 120
    # La griglia sul rapporto non e' quella sul prezzo: su una coppia dove le
    # due condizioni scattano un numero diverso di volte si vede dai casi.
    sul_prezzo = _get(client, "sensibilita", simbolo="CCC", netto="AAA", sedute=5, soglia_pct=-5)
    sul_rapporto = _get(client, "sensibilita", simbolo="CCC", netto="AAA", sedute=5, soglia_pct=-5,
                        su="rapporto")
    assert [c["casi"] for c in sul_prezzo["celle"]] != [c["casi"] for c in sul_rapporto["celle"]]


def test_su_prezzo_lascia_l_impronta_di_prima_e_il_rapporto_la_cambia(client, db):
    _get(client, "dopo_movimento", **MOSSA)
    _get(client, "dopo_movimento", **MOSSA, su="prezzo")
    _get(client, "dopo_movimento", **MOSSA, su="rapporto")
    _get(client, "dopo_livello", simbolo="LVA", netto="LVB", condizione="sopra_ema200", orizzonte=5)
    _get(client, "dopo_livello", simbolo="LVA", netto="LVB", condizione="sopra_ema200", orizzonte=5,
         su="rapporto")
    righe = db.execute(select(StudioTentativo.impronta).order_by(StudioTentativo.id)).scalars().all()
    # Le chiavi scritte per intero: sono quelle di prima di FA-203.
    di_prima = sts.impronta({"sedute": 5, "soglia_pct": -5.0, "orizzonte": 5, "netto": "BBB", "contesto": None})
    livello = sts.impronta({"condizione": "sopra_ema200", "orizzonte": 5, "netto": "LVB", "contesto": None})
    assert len(righe) == 5
    assert righe[0] == righe[1] == di_prima and righe[2] != di_prima
    assert righe[3] == livello and righe[4] != livello


def test_la_stagionalita_al_netto_e_quella_del_rapporto(client, db):
    a, c = ss.serie_di(db, "AAA"), ss.serie_di(db, "CCC")
    r = ss.rapporto_di(a, c)
    assert r.alti is None and r.bassi is None and len(r.chiusure) == 100
    assert r.chiusure[0] == pytest.approx(100.0 / c.chiusure[0])
    via_rotta = _get(client, "stagionalita", simbolo="AAA", netto="CCC")
    assert via_rotta["mesi"] == ss.stagionalita(r)["mesi"]
    assert client.get("/api/studio/stagionalita", params={"simbolo": "AAA", "netto": "POCO"}).status_code == 404
