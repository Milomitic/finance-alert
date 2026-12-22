"""FA-202: «dopo un segnale» nello Studio. I casi sul titolo e il confronto fra
titolo, settore e universo, dagli esiti gia' maturati in `esiti_orizzonti`."""
from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import Alert, EsitoOrizzonte, Stock, User
from app.models.studio import StudioTentativo
from app.services import esiti_orizzonti_service as eo
from app.services import studio_segnali_service as sseg

D0 = date(2026, 5, 18)
OGGI = date(2026, 12, 21)
ORIZZONTI = (1, 5, 21, 63)


def _titolo(db, ticker: str, settore: str | None = "Energy") -> Stock:
    s = Stock(ticker=ticker, exchange="NASDAQ", name=f"Titolo {ticker}", country="US", sector=settore)
    db.add(s)
    db.flush()
    return s


def _segnale(db, s: Stock, *, giorno: int, detector: str = "trend_pullback", tono: str = "bull",
             archiviato: bool = False) -> Alert:
    nato = D0 + timedelta(days=giorno)
    a = Alert(stock_id=s.id, trigger_price=100.0, signal_name=detector, signal_date=nato,
              snapshot=json.dumps({"tone": tono, "first_emitted_at": f"{nato}T23:30:00+00:00"}),
              archived_at=datetime(2026, 12, 1, tzinfo=UTC) if archiviato else None)
    db.add(a)
    db.flush()
    return a


def _esito(db, a: Alert, orizzonte: int, *, giorno: int, colpo: int = 1, ecc: float = 0.02,
           rend: float = 0.03) -> None:
    tono = json.loads(a.snapshot)["tone"]
    db.add(EsitoOrizzonte(
        alert_id=a.id, stock_id=a.stock_id, detector=a.signal_name, tono=tono, orizzonte=orizzonte,
        ancora=D0 + timedelta(days=giorno), ingresso=100.0, uscita=100.0 * (1 + rend), rendimento=rend,
        mediana_universo=0.01, eccesso_mediana=ecc, colpo_mediana=colpo, controllo=0.01, controlli_n=5,
        eccesso_controllo=ecc, colpo_controllo=colpo, metodo=eo.METODO, maturato_il=datetime.now(UTC)))


def _segnale_maturo(db, s: Stock, *, giorno: int, orizzonti=ORIZZONTI, **kw) -> Alert:
    esito = {k: kw.pop(k) for k in ("colpo", "ecc", "rend") if k in kw}
    a = _segnale(db, s, giorno=giorno, **kw)
    for h in orizzonti:
        _esito(db, a, h, giorno=giorno, **esito)
    return a


def _calcola(db, s: Stock, **kw) -> dict:
    db.commit()
    return sseg.dopo_segnale(db, s, detector=kw.pop("detector", "trend_pullback"), oggi=OGGI, **kw)


def _celle(r: dict, ambito: str) -> dict[int, dict]:
    a = next(x for x in r["ambiti"] if x["ambito"] == ambito)
    return {c["orizzonte"]: c for c in a["celle"]}


def test_la_riga_dell_universo_e_quella_del_pannello_delle_prestazioni(db):
    """Un proprietario solo: se le due strade divergessero, la pagina e il
    pannello mostrerebbero due numeri diversi per la stessa domanda."""
    tech, energy = _titolo(db, "AAA", "Information Technology"), _titolo(db, "BBB")
    for k in range(6):
        _segnale_maturo(db, tech, giorno=k * 7, colpo=k % 2, tono="bull" if k % 3 else "bear")
        _segnale_maturo(db, energy, giorno=k * 7 + 2, colpo=1 - k % 2)
        _segnale_maturo(db, energy, giorno=k * 7 + 3, detector="candle_reversal")
    r = _calcola(db, tech)
    attese = eo.celle_per_detector(db, min_n=30)["trend_pullback"]
    assert [c["orizzonte"] for c in attese] == list(ORIZZONTI) and attese[0]["n"] == 12
    assert r["ambiti"][-1] == {"ambito": "universo", "celle": attese}


def test_titolo_dentro_settore_dentro_universo(db):
    a, b, c = _titolo(db, "AAA", "Energy"), _titolo(db, "BBB", "Energy"), _titolo(db, "CCC", "Utilities")
    for s, quanti in ((a, 2), (b, 3), (c, 4)):
        for k in range(quanti):
            _segnale_maturo(db, s, giorno=k * 5)
    r = _calcola(db, a)
    assert r["settore"] == "Energy" and [x["ambito"] for x in r["ambiti"]] == ["titolo", "settore", "universo"]
    assert {amb: _celle(r, amb)[21]["n"] for amb in ("titolo", "settore", "universo")} == {
        "titolo": 2, "settore": 5, "universo": 9}


def test_il_verso_filtra_i_casi_e_tutti_gli_ambiti(db):
    s = _titolo(db, "AAA")
    _segnale_maturo(db, s, giorno=0, tono="bull", ecc=0.04)
    _segnale_maturo(db, s, giorno=10, tono="bear", ecc=-0.03)
    r = _calcola(db, s, tono="bear")
    assert [c["tono"] for c in r["casi"]] == ["bear"]
    assert {amb["ambito"]: amb["celle"][0]["n"] for amb in r["ambiti"]} == {"titolo": 1, "settore": 1, "universo": 1}
    assert _celle(r, "universo")[1]["eccesso_controllo_medio"] == -3.0
    assert len(_calcola(db, s)["casi"]) == 2


def test_il_verdetto_sta_solo_sull_universo_all_orizzonte_proprio(db):
    """Trenta segnali vincenti in finestre a 5 sedute disgiunte (l'orizzonte
    proprio di candle_reversal): l'universo ha un verdetto, titolo e settore
    descrivono, e gli altri orizzonti pure."""
    s = _titolo(db, "AAA")
    for k in range(30):
        _segnale_maturo(db, s, giorno=k * 7, detector="candle_reversal", orizzonti=(1, 5), colpo=1)
    r = _calcola(db, s, detector="candle_reversal")
    assert r["orizzonte_proprio"] == 5
    assert _celle(r, "universo")[5]["verdetto"] == "above"      # senza questo, il resto non proverebbe niente
    assert _celle(r, "universo")[1]["verdetto"] is None
    for ambito in ("titolo", "settore"):
        cella = _celle(r, ambito)[5]
        assert cella["proprio"] is True and cella["verdetto"] is None, ambito
        assert cella["n"] == _celle(r, "universo")[5]["n"] == 30


def test_un_segnale_archiviato_conta_come_gli_altri(db):
    s = _titolo(db, "AAA")
    _segnale_maturo(db, s, giorno=0, archiviato=True)
    _segnale_maturo(db, s, giorno=20)
    r = _calcola(db, s)
    assert len(r["casi"]) == 2 and _celle(r, "titolo")[1]["n"] == 2


def test_senza_settore_la_riga_del_settore_non_c_e(db):
    s = _titolo(db, "AAA", None)
    _segnale_maturo(db, s, giorno=0)
    r = _calcola(db, s)
    assert r["settore"] is None
    assert [x["ambito"] for x in r["ambiti"]] == ["titolo", "universo"]


def test_i_casi_dal_piu_recente_con_gli_orizzonti_non_maturati(db):
    s = _titolo(db, "AAA")
    _segnale_maturo(db, s, giorno=0, rend=0.10, ecc=0.05)
    _segnale_maturo(db, s, giorno=200, orizzonti=(1,), rend=-0.02, ecc=-0.01)
    casi = _calcola(db, s)["casi"]
    assert [c["data"] for c in casi] == [str(D0 + timedelta(days=200)), str(D0)]
    assert casi[0]["esiti"] == {"1": {"rendimento": -0.02, "eccesso_controllo": -0.01}, "5": None, "21": None, "63": None}
    assert casi[1]["esiti"]["63"] == {"rendimento": 0.10, "eccesso_controllo": 0.05}
    assert casi[1]["ingresso"] == 100.0


def test_in_attesa_conta_solo_i_segnali_che_possono_ancora_maturare(db):
    s = _titolo(db, "AAA")
    _segnale_maturo(db, s, giorno=0)
    oggi_ago = (OGGI - D0).days
    _segnale(db, s, giorno=oggi_ago - 1)                                  # ieri: in attesa
    _segnale(db, s, giorno=oggi_ago - 1, tono="bear")                     # altro verso
    _segnale(db, s, giorno=oggi_ago - 1, detector="candle_reversal")      # altro detector
    _segnale(db, s, giorno=oggi_ago - eo.ETA_MASSIMA_GIORNI - 1)          # la maturazione non lo cerca piu'
    _segnale(db, s, giorno=oggi_ago - 1, tono="undetermined")             # non si misura mai
    db.commit()
    assert _calcola(db, s, tono="bull")["in_attesa"] == 1
    assert _calcola(db, s)["in_attesa"] == 2


def test_l_elenco_si_ferma_a_cinquanta_ma_la_cella_li_conta_tutti(db):
    s = _titolo(db, "AAA")
    for k in range(55):
        _segnale_maturo(db, s, giorno=k, orizzonti=(1,))
    r = _calcola(db, s)
    assert len(r["casi"]) == sseg.MAX_CASI == 50
    assert r["casi"][0]["data"] == str(D0 + timedelta(days=54)) and _celle(r, "titolo")[1]["n"] == 55


def test_nessun_caso_sul_titolo_ma_il_confronto_resta(db):
    vuoto, altro = _titolo(db, "AAA"), _titolo(db, "BBB")
    _segnale_maturo(db, altro, giorno=0)
    r = _calcola(db, vuoto)
    assert r["casi"] == [] and _celle(r, "titolo") == {}
    assert _celle(r, "settore")[1]["n"] == 1
    assert r["dal"] == r["al"] == str(D0)


# ── la rotta ─────────────────────────────────────────────────────────────────


@pytest.fixture
def client(db):
    u = User(username="ds", password_hash="x")
    db.add(u)
    s = _titolo(db, "ENI.MI")
    _segnale_maturo(db, s, giorno=0)
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: u
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_la_rotta_risponde_e_conta_i_tentativi(client, db):
    q = {"simbolo": "eni.mi", "detector": "trend_pullback", "tono": "bull"}
    r = client.get("/api/studio/dopo_segnale", params=q)
    assert r.status_code == 200, r.text
    corpo = r.json()
    assert corpo["simbolo"] == "ENI.MI" and corpo["tono"] == "bull" and len(corpo["casi"]) == 1
    assert client.get("/api/studio/dopo_segnale", params=q).status_code == 200
    assert client.get("/api/studio/dopo_segnale", params={**q, "detector": "sr_flip"}).status_code == 200
    righe = db.execute(select(StudioTentativo.modello, StudioTentativo.simbolo).distinct()).all()
    assert righe == [("dopo_segnale", "ENI.MI")]
    v = client.get("/api/studio/tentativi", params={"simbolo": "ENI.MI", "modello": "dopo_segnale"}).json()
    assert v["varianti"] == 2


@pytest.mark.parametrize(("parametri", "stato"), [
    ({"simbolo": "ENI.MI", "detector": "inventato"}, 422),
    ({"simbolo": "ENI.MI", "detector": "trend_pullback", "tono": "su"}, 422),
    ({"simbolo": "^GSPC", "detector": "trend_pullback"}, 404),
])
def test_la_rotta_rifiuta_i_parametri_sbagliati(client, parametri, stato):
    assert client.get("/api/studio/dopo_segnale", params=parametri).status_code == stato
