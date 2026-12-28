"""Studio: condizione di oggi, sensibilita', trimestrali battute o mancate, toccare prima in R."""
import random
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import MacroReleaseDate, MacroSeries, OhlcvDaily, Stock, User
from app.services import stock_fundamentals_service as sfs
from app.services import studio_service as ss

D0 = date(2024, 1, 1)


def _serie(chiusure):
    return ss.Serie([D0 + timedelta(days=i) for i in range(len(chiusure))], chiusure)


def _con_estremi(chiusure, alto=0.02, basso=0.02):
    s = _serie(chiusure)
    return ss.Serie(s.date, s.chiusure, [c * (1 + alto) for c in s.chiusure], [c * (1 - basso) for c in s.chiusure])


@pytest.fixture
def client(db):
    u = User(username="st2", password_hash="x")
    s = Stock(ticker="STU", exchange="X", name="Stu")
    db.add_all([u, s])
    db.flush()
    for i in range(200):
        db.add(OhlcvDaily(stock_id=s.id, date=D0 + timedelta(days=i), open=1, high=1, low=1,
                          close=100.0 + i, volume=1))
    serie = MacroSeries(fred_series_id="CPIX", label="CPI", region="US", importance="high")
    db.add(serie)
    db.flush()
    db.add(MacroReleaseDate(series_id=serie.id, date=D0 + timedelta(days=100)))
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: u
    yield TestClient(app)
    app.dependency_overrides.clear()


# ── F1: la condizione e' vera oggi ──────────────────────────────────────────

def test_oggi_dentro_quando_l_ultima_mossa_soddisfa_la_condizione():
    c = [100.0] * 60 + [96, 92, 88, 84, 80]                    # -20% nelle ultime 5 sedute
    out = ss.dopo_movimento(_serie(c), sedute=5, soglia_pct=-15, orizzonte=5)
    assert out["oggi"]["dentro"] is True
    assert out["oggi"]["mossa"] == pytest.approx(-0.20)
    assert out["oggi"]["data"] == (D0 + timedelta(days=len(c) - 1)).isoformat()


def test_oggi_fuori_se_la_mossa_non_arriva_alla_soglia_o_ha_verso_opposto():
    c = [100.0] * 60 + [99, 98, 97, 96, 95]                    # -5%: meno del -15%
    assert ss.dopo_movimento(_serie(c), sedute=5, soglia_pct=-15, orizzonte=5)["oggi"]["dentro"] is False
    # Controllo negativo: lo stesso -5% con soglia -3 e' dentro, e una salita no.
    assert ss.dopo_movimento(_serie(c), sedute=5, soglia_pct=-3, orizzonte=5)["oggi"]["dentro"] is True
    su = [100.0] * 60 + [101, 102, 103, 104, 105]
    assert ss.dopo_movimento(_serie(su), sedute=5, soglia_pct=-3, orizzonte=5)["oggi"]["dentro"] is False
    assert ss.dopo_movimento(_serie(su), sedute=5, soglia_pct=4, orizzonte=5)["oggi"]["dentro"] is True


def test_oggi_e_none_con_una_serie_troppo_corta():
    assert ss.dopo_movimento(_serie([100.0] * 5), sedute=5, soglia_pct=-5, orizzonte=2)["oggi"] is None


# ── F2: sensibilita' ────────────────────────────────────────────────────────

def _cicli(n):
    c = []
    for _ in range(n):
        c += [100.0] * 40 + [96, 92, 88, 84, 80] + [85, 90, 95, 100, 100]
    return c


def test_la_griglia_di_sensibilita_ha_la_forma_attesa():
    out = ss.sensibilita(_serie(_cicli(60)), sedute=5, soglia_pct=-15)
    assert out["soglie"] == [-9.0, -12.0, -15.0, -18.8, -22.5]
    assert out["orizzonti"] == [5, 10, 21, 63]
    assert len(out["celle"]) == out["confronti"] == 20
    chiavi = {"soglia_pct", "orizzonte", "casi", "finestre", "differenza", "intervallo_differenza",
              "mediana", "verdetto", "p_valore", "significativo"}
    assert all(set(c) == chiavi for c in out["celle"])
    assert out["sopravvissuti"] == sum(c["significativo"] for c in out["celle"])


def test_un_effetto_forte_sopravvive_e_il_rumore_no():
    forte = ss.sensibilita(_serie(_cicli(60)), sedute=5, soglia_pct=-15)
    assert forte["sopravvissuti"] > 0                          # controllo negativo: il test sa vedere un effetto
    assert all(c["verdetto"] == "diversa_dalla_base" for c in forte["celle"] if c["significativo"])
    rng = random.Random(7)
    c = [100.0]
    for _ in range(2500):
        c.append(c[-1] * (1 + rng.gauss(0, 0.01)))
    assert ss.sensibilita(_serie(c), sedute=5, soglia_pct=-5)["sopravvissuti"] == 0
    costante = ss.sensibilita(_serie([100.0] * 400), sedute=5, soglia_pct=-5)
    assert costante["sopravvissuti"] == 0 and all(x["casi"] == 0 for x in costante["celle"])


def test_le_soglie_si_limitano_al_campo_valido_senza_doppioni():
    giu = ss.sensibilita(_serie([100.0] * 120), sedute=5, soglia_pct=-80)
    assert giu["soglie"] == [-48.0, -64.0, -80.0, -90.0]       # -100 e -120 cadono su -90, una volta
    su = ss.sensibilita(_serie([100.0] * 120), sedute=5, soglia_pct=400)
    assert su["soglie"] == [240.0, 320.0, 400.0, 500.0]


def test_l_endpoint_sensibilita(client):
    r = client.get("/api/studio/sensibilita", params={"simbolo": "stu", "soglia_pct": 1, "sedute": 5})
    assert r.status_code == 200 and r.json()["simbolo"] == "STU" and r.json()["confronti"] == 20
    assert client.get("/api/studio/sensibilita", params={"simbolo": "STU", "soglia_pct": 0}).status_code == 422
    assert client.get("/api/studio/sensibilita", params={"simbolo": "NESSUNO"}).status_code == 404


# ── F3: trimestrali battute o mancate ───────────────────────────────────────

def _e(giorno, stima, reale):
    return sfs.EarningsPoint(date=(D0 + timedelta(days=giorno)).isoformat(), eps_estimate=stima,
                             eps_reported=reale, surprise_pct=None)


def test_trimestrali_battute_e_mancate(db, monkeypatch):
    monkeypatch.setitem(sfs._CACHE, "FFF", sfs.Fundamentals(ticker="FFF", earnings=[
        _e(10, 1.0, 1.2), _e(20, 1.0, 1.0), _e(30, 1.0, 0.8), _e(40, None, 0.5), _e(50, 1.0, None)]))

    def g(n):
        return D0 + timedelta(days=n)

    assert ss.date_trimestrali(db, "fff") == [g(10), g(20), g(30), g(40)]
    assert ss.date_trimestrali(db, "FFF", "battute") == [g(10), g(20)]      # >= la stima
    assert ss.date_trimestrali(db, "FFF", "mancate") == [g(30)]
    assert ss.date_trimestrali_e_sorprese(db, "FFF")[1] == {"battute": 2, "mancate": 1, "senza_stima": 1}


def test_l_endpoint_evento_filtra_per_sorpresa(client, monkeypatch):
    monkeypatch.setitem(sfs._CACHE, "STU", sfs.Fundamentals(ticker="STU", earnings=[
        _e(50, 1, 2), _e(90, 1, 0), _e(120, None, 1)]))
    p = {"simbolo": "STU"}
    assert client.get("/api/studio/evento", params=p).json()["eventi"] == 3
    b = client.get("/api/studio/evento", params={**p, "sorpresa": "battute"}).json()
    assert b["eventi"] == 1 and b["sorprese"] == {"battute": 1, "mancate": 1, "senza_stima": 1}
    assert client.get("/api/studio/evento", params={**p, "sorpresa": "mancate"}).json()["eventi"] == 1
    assert client.get("/api/studio/evento", params={**p, "sorpresa": "boh"}).status_code == 422
    m = client.get("/api/studio/evento", params={**p, "tipo": "macro", "serie_macro": "CPIX"}).json()
    assert m["sorprese"] is None and m["sorpresa"] is None


# ── F8: toccare prima, in R ─────────────────────────────────────────────────

def test_r_atteso_su_serie_note():
    sale = ss.primo_passaggio(_con_estremi([100.0 * 1.01 ** i for i in range(600)]),
                              lato="long", target_pct=5, stop_pct=5, orizzonte=21)
    assert sale["rapporto_r"] == 1.0 and sale["r_atteso"] == pytest.approx(1.0)   # sempre target: +1R
    assert sale["esito_medio_nessuno"] is None
    scende = ss.primo_passaggio(_con_estremi([100.0 * 0.99 ** i for i in range(600)]),
                                lato="long", target_pct=10, stop_pct=5, orizzonte=21)
    assert scende["r_atteso"] == pytest.approx(-1.0)                              # sempre stop: -1R
    assert scende["rapporto_r"] == 2.0


def test_r_atteso_con_finestre_senza_tocco_e_segno_per_lo_short():
    c = [100.0 * 1.001 ** i for i in range(600)]               # +0,1% al giorno, estremi a +-1%: mai toccati
    lungo = ss.primo_passaggio(_con_estremi(c, 0.01, 0.01), lato="long", target_pct=5, stop_pct=5, orizzonte=21)
    atteso = 1.001 ** 21 - 1
    assert lungo["nessuno"] == lungo["finestre"]
    assert lungo["esito_medio_nessuno"] == pytest.approx(atteso)
    assert lungo["r_atteso"] == pytest.approx(atteso * 100 / 5)
    corto = ss.primo_passaggio(_con_estremi(c, 0.01, 0.01), lato="short", target_pct=5, stop_pct=5, orizzonte=21)
    assert corto["esito_medio_nessuno"] == pytest.approx(-atteso)                 # il segno di chi e' short
    assert corto["r_atteso"] == pytest.approx(-atteso * 100 / 5)


def test_la_quota_di_target_casuale_e_la_rovina_del_giocatore():
    s = _con_estremi([100.0 * 1.01 ** i for i in range(600)])
    a = ss.primo_passaggio(s, lato="long", target_pct=10, stop_pct=5, orizzonte=21)
    assert a["quota_target_casuale"] == pytest.approx(1 / 3)
    b = ss.primo_passaggio(s, lato="long", target_pct=5, stop_pct=5, orizzonte=21)
    assert b["quota_target_casuale"] == 0.5
