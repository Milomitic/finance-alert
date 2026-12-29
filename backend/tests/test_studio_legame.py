"""FA-215 fetta 1: «quanto si muove col mercato?». Beta e correlazione di un
simbolo contro un riferimento, l'ultima finestra accanto a quelle passate."""
from __future__ import annotations

import random
from datetime import date, timedelta

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import OhlcvDaily, Stock, User
from app.services import legame_service as lg
from app.services import rischio_posizioni_service as rp
from app.services import studio_tentativi_service as sts
from app.services.studio_service import Serie


def _giorni(n: int) -> list[date]:
    out, g = [], date(2018, 1, 1)
    while len(out) < n:
        if g.weekday() < 5:
            out.append(g)
        g += timedelta(days=1)
    return out


def _chiusure(rendimenti: list[float]) -> list[float]:
    c = [100.0]
    for r in rendimenti:
        c.append(c[-1] * (1 + r))
    return c


def _mercato(n: int, seme: int = 1) -> list[float]:
    caso = random.Random(seme)
    return [caso.gauss(0, 0.01) for _ in range(n)]


def _coppia(x: list[float], y: list[float]) -> tuple[Serie, Serie]:
    g = _giorni(len(x) + 1)
    return Serie(list(g), _chiusure(y)), Serie(list(g), _chiusure(x))


def test_un_beta_noto_si_ritrova_con_correlazione_uno():
    x = _mercato(300)
    s, rif = _coppia(x, [2 * r for r in x])
    r = lg.legame(s, rif, finestra=60)
    assert r["oggi"]["beta"] == pytest.approx(2.0)
    assert r["oggi"]["correlazione"] == pytest.approx(1.0)
    assert r["oggi"]["errore_standard"] == pytest.approx(0.0, abs=1e-9)
    assert r["oggi"]["rendimenti"] == 60 and r["sedute_comuni"] == 301
    assert (r["oggi"]["al"], r["al"]) == (s.date[-1].isoformat(),) * 2
    assert r["oggi"]["dal"] == s.date[-60].isoformat()


def test_l_errore_standard_e_quello_della_pendenza():
    x = _mercato(60)
    rumore = _mercato(60, seme=7)
    y = [1.5 * a + b for a, b in zip(x, rumore, strict=True)]
    m = lg.regressione(x, y)
    _coeff, cov = np.polyfit(x, y, 1, cov=True)
    assert m["errore_standard"] == pytest.approx(float(np.sqrt(cov[0, 0])))
    assert m["correlazione"] == pytest.approx(float(np.corrcoef(x, y)[0, 1]))


def test_le_finestre_passate_sono_disgiunte_e_non_contengono_quella_di_oggi():
    # Ultime 60 sedute a beta 3, tutto il prima a beta 1.
    x = _mercato(330)
    s, rif = _coppia(x, [r if i < 270 else 3 * r for i, r in enumerate(x)])
    r = lg.legame(s, rif, finestra=60)
    assert r["oggi"]["beta"] == pytest.approx(3.0)
    # 270 rendimenti prima di oggi: quattro finestre intere da 60, non 211 mobili.
    assert r["finestre"]["numero"] == 4 and r["finestre"]["piu_basse"] == 4
    assert r["finestre"]["p10"] is None and r["finestre"]["p50"] is None and r["finestre"]["p90"] is None


def test_i_percentili_arrivano_solo_da_venti_finestre():
    def con(passate: int) -> tuple[dict, list[float]]:
        x = _mercato(60 * (passate + 1), seme=3)
        y = [a + b for a, b in zip(x, _mercato(len(x), seme=4), strict=True)]
        s, rif = _coppia(x, y)
        betas = [lg.regressione(x[i:i + 60], y[i:i + 60])["beta"] for i in range(0, 60 * passate, 60)]
        return lg.legame(s, rif, finestra=60)["finestre"], betas

    (venti, betas), (diciannove, _) = con(20), con(19)
    assert (venti["numero"], diciannove["numero"]) == (20, 19)
    assert [venti["p10"], venti["p50"], venti["p90"]] == pytest.approx(list(np.percentile(betas, [10, 50, 90])))
    assert diciannove["p50"] is None


def test_la_storia_mobile_ha_al_piu_seicento_punti_e_finisce_oggi():
    x = _mercato(2001)  # 1941 finestre, passo 4: contando in avanti oggi si perderebbe
    s, rif = _coppia(x, [2 * r for r in x])
    storia = lg.legame(s, rif, finestra=60)["storia"]
    assert 300 < len(storia) <= 600
    assert storia[-1]["data"] == s.date[-1].isoformat()
    assert [p["data"] for p in storia] == sorted(p["data"] for p in storia)
    assert storia[0]["beta"] == pytest.approx(2.0) and storia[0]["correlazione"] == pytest.approx(1.0)


def test_i_due_versi_hanno_il_loro_beta_e_le_loro_sedute():
    x = _mercato(600, seme=5)
    s, rif = _coppia(x, [(2.0 if r < 0 else 0.5) * r for r in x])
    versi = lg.legame(s, rif, finestra=60)["versi"]
    giu, su = sum(1 for r in x if r < 0), sum(1 for r in x if r > 0)
    assert (versi["giu"]["sedute"], versi["su"]["sedute"]) == (giu, su)
    assert versi["giu"]["beta"] == pytest.approx(2.0) and versi["su"]["beta"] == pytest.approx(0.5)


def test_sotto_120_sedute_il_verso_non_ha_un_beta():
    x = _mercato(150, seme=5)
    versi = lg.legame(*_coppia(x, x), finestra=60)["versi"]
    assert versi["giu"]["sedute"] > 0 and versi["giu"]["sedute"] < 120
    assert versi["giu"]["beta"] is None and versi["su"]["beta"] is None


def test_un_giorno_mancante_in_una_sola_serie_non_sfasa_i_rendimenti():
    x = _mercato(200)
    s, rif = _coppia(x, [2 * r for r in x])
    # Il mercato e' chiuso un giorno in cui il titolo scambia.
    del rif.date[100], rif.chiusure[100]
    r = lg.legame(s, rif, finestra=60)
    assert r["sedute_comuni"] == 200
    # Il rendimento a cavallo del buco copre due giorni per entrambi, quindi il
    # beta resta 2 a meno del termine incrociato.
    assert lg.legame(s, rif, finestra=120)["oggi"]["beta"] == pytest.approx(2.0, abs=0.02)


def test_senza_una_finestra_intera_di_date_comuni_non_c_e_risposta():
    x = _mercato(59)
    assert lg.legame(*_coppia(x, x), finestra=60) is None
    x = _mercato(60)
    assert lg.legame(*_coppia(x, x), finestra=60) is not None


def test_un_riferimento_fermo_non_ha_un_beta():
    assert lg.regressione([0.0] * 60, _mercato(60)) is None
    fermo = lg.regressione(_mercato(60), [0.0] * 60)
    assert fermo["beta"] == 0.0 and fermo["correlazione"] is None


def test_il_beta_del_rischio_posizioni_e_lo_stesso_a_252_sedute():
    x = _mercato(400, seme=9)
    y = [1.3 * a + b for a, b in zip(x, _mercato(400, seme=10), strict=True)]
    s, rif = _coppia(x, y)
    titolo = dict(zip([d.isoformat() for d in s.date[1:]], y, strict=True))
    indice = dict(zip([d.isoformat() for d in s.date[1:]], x, strict=True))
    atteso = float(np.cov(x[-252:], y[-252:], ddof=1)[0, 1] / np.var(x[-252:], ddof=1))
    assert rp.beta(titolo, indice) == pytest.approx(atteso, rel=1e-12)
    assert lg.legame(s, rif, finestra=252)["oggi"]["beta"] == pytest.approx(atteso, rel=1e-9)


# ── la rotta ────────────────────────────────────────────────────────────────


def _titolo(db, ticker: str, rendimenti: list[float]) -> None:
    s = Stock(ticker=ticker, exchange="X", name=ticker)
    db.add(s)
    db.flush()
    for g, c in zip(_giorni(len(rendimenti) + 1), _chiusure(rendimenti), strict=True):
        db.add(OhlcvDaily(stock_id=s.id, date=g, open=c, high=c, low=c, close=c, volume=1))


@pytest.fixture
def client(db):
    u = User(username="lg", password_hash="x")
    db.add(u)
    x = _mercato(200)
    _titolo(db, "MKT", x)
    _titolo(db, "DUE", [2 * r for r in x])
    _titolo(db, "CORTO", x[:30])
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: u
    yield TestClient(app)
    app.dependency_overrides.clear()


ROTTA = "/api/studio/legame"


def test_la_rotta_risponde_e_conta_le_varianti(client, db):
    q = {"simbolo": "due", "contro": "mkt"}
    r = client.get(ROTTA, params=q)
    assert r.status_code == 200, r.text
    out = r.json()
    assert (out["simbolo"], out["contro"], out["finestra"]) == ("DUE", "MKT", 60)
    assert out["oggi"]["beta"] == pytest.approx(2.0, rel=1e-6)
    client.get(ROTTA, params=q)
    assert sts.varianti(db, "DUE", "legame") == 1
    client.get(ROTTA, params={**q, "finestra": 120})
    assert sts.varianti(db, "DUE", "legame") == 2


@pytest.mark.parametrize(("params", "codice", "parola"), [
    ({"simbolo": "DUE", "contro": "MKT", "finestra": 90}, 422, "finestra"),
    ({"simbolo": "DUE", "contro": " due "}, 422, "diverso"),
    ({"simbolo": "NIENTE", "contro": "MKT"}, 404, "NIENTE"),
    ({"simbolo": "DUE", "contro": "NIENTE"}, 404, "NIENTE"),
    ({"simbolo": "CORTO", "contro": "MKT"}, 404, "date in comune"),
])
def test_i_rifiuti(client, db, params, codice, parola):
    r = client.get(ROTTA, params=params)
    assert r.status_code == codice, r.text
    assert parola in str(r.json()["detail"])
    assert sts.varianti(db, params["simbolo"], "legame") == 0
