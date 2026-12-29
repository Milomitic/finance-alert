"""FA-204 fetta 2: i rilasci macro usciti sopra o sotto il consenso."""
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import MacroReleaseDate, MacroSeries, OhlcvDaily, Stock, StudioTentativo, User
from app.models.macro import MacroConsenso
from app.services import macro_consenso_service as mc

D0 = date(2024, 1, 1)
ADESSO = datetime(2026, 12, 1, tzinfo=UTC)
CPI, HICP = "US CPI release", "Eurozone HICP flash"
#: Sei rilasci dentro la storia dei prezzi, uno per caso.
RILASCI = [D0 + timedelta(days=30 + 20 * i) for i in range(6)]


def _riga(etichetta: str, giorno: date, previsto: float | None, attuale: float | None,
          previsto_annuo: float | None = None, attuale_annuo: float | None = None) -> MacroConsenso:
    return MacroConsenso(etichetta=etichetta, data=giorno, titolo="x", formato="%",
                         previsto=previsto, attuale=attuale, previsto_annuo=previsto_annuo,
                         attuale_annuo=attuale_annuo, aggiornato_il=ADESSO)


def _serie(db, codice: str, etichetta: str) -> None:
    s = MacroSeries(fred_series_id=codice, label=etichetta, region="US", importance="high")
    db.add(s)
    db.flush()
    db.add_all(MacroReleaseDate(series_id=s.id, date=d) for d in RILASCI)


@pytest.fixture
def client(db):
    u = User(username="sm", password_hash="x")
    s = Stock(ticker="STU", exchange="X", name="Stu")
    db.add_all([u, s])
    db.flush()
    db.add_all(OhlcvDaily(stock_id=s.id, date=D0 + timedelta(days=i), open=1, high=1, low=1,
                          close=100.0 + (i % 17), volume=1) for i in range(200))
    _serie(db, "CPIX", CPI)
    # Un rilascio prima della storia dei prezzi: e' un evento, non un caso misurato.
    cpix = db.query(MacroSeries).filter_by(fred_series_id="CPIX").one()
    db.add(MacroReleaseDate(series_id=cpix.id, date=D0 - timedelta(days=30)))
    db.add_all([
        # L'anno dice il contrario del periodo: per il CPI decide il periodo.
        _riga(CPI, RILASCI[0], 0.2, 0.3, 3.0, 2.9),              # sopra
        _riga(CPI, RILASCI[1], 0.2, 0.1),                        # sotto
        _riga(CPI, RILASCI[2], 0.2, 0.2),                        # in linea
        _riga(CPI, RILASCI[3] + timedelta(days=1), 0.2, 0.4),    # sopra, datato un giorno dopo
        _riga(CPI, RILASCI[4] + timedelta(days=2), 0.2, 0.4),    # due giorni: non e' lui
        # RILASCI[5]: nessuna riga
    ])
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: u
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _evento(client, **extra):
    return client.get("/api/studio/evento", params={"simbolo": "STU", "tipo": "macro",
                                                    "serie_macro": "CPIX", "orizzonte": 3, **extra})


def test_i_conteggi_dividono_tutti_i_rilasci(client):
    r = _evento(client).json()
    c = r["consenso"]
    assert (c["sopra"], c["in_linea"], c["sotto"], c["senza_consenso"]) == (2, 1, 1, 3)
    assert c["sopra"] + c["in_linea"] + c["sotto"] + c["senza_consenso"] == r["eventi"] == 7
    assert c["dal"] == RILASCI[0].isoformat()
    assert r["casi_misurati"] == r["a_orizzonte"]["casi"] == 6
    assert r["sorprese"] is None and r["sorpresa"] is None


def test_il_filtro_tiene_solo_i_rilasci_di_quel_verso(client):
    sopra = _evento(client, sorpresa="sopra").json()
    assert sopra["eventi"] == sopra["casi_misurati"] == 2
    assert [c["data"] for c in sorted(sopra["elenco_casi"], key=lambda c: c["data"])] == \
        [RILASCI[0].isoformat(), RILASCI[3].isoformat()]
    assert sopra["sorpresa"] == "sopra"
    assert _evento(client, sorpresa="sotto").json()["eventi"] == 1
    # I conteggi restano quelli di tutta la serie, non del filtro.
    assert sopra["consenso"]["sotto"] == 1


def test_i_valori_delle_trimestrali_su_una_macro_sono_ignorati(client):
    assert _evento(client, sorpresa="battute").json()["eventi"] == 7


def test_sopra_e_sotto_non_valgono_per_le_trimestrali(client):
    r = client.get("/api/studio/evento", params={"simbolo": "STU", "sorpresa": "sopra"})
    assert r.status_code == 422


def test_il_filtro_cambia_l_impronta_e_tutte_no(client, db):
    impronte = []
    for extra in ({}, {"sorpresa": "tutte"}, {"sorpresa": "battute"}, {"sorpresa": "sopra"}, {"sorpresa": "sotto"}):
        assert _evento(client, **extra).status_code == 200
        impronte.append(db.query(StudioTentativo).order_by(StudioTentativo.id.desc()).first().impronta)
    assert impronte[0] == impronte[1] == impronte[2]
    assert len({impronte[0], impronte[3], impronte[4]}) == 3


def test_per_l_hicp_decide_la_misura_annua(db):
    """La misura principale dell'HICP flash e' «anno»: la stima e il dato stanno
    nelle colonne principali, e `esiti` li rende in seconda posizione."""
    _serie(db, "HICPX", HICP)
    db.add_all([_riga(HICP, RILASCI[0], 2.0, 2.2), _riga(HICP, RILASCI[1], 2.0, 1.9)])
    db.commit()
    assert mc.esiti_per_data(db, HICP, RILASCI) == {RILASCI[0]: "sopra", RILASCI[1]: "sotto"}


def test_una_riga_vale_per_un_solo_rilascio_e_la_data_esatta_vince(db):
    g = RILASCI[0]
    db.add(_riga(CPI, g, 0.2, 0.3))
    db.commit()
    assert mc.esiti_per_data(db, CPI, [g - timedelta(days=1), g, g + timedelta(days=1)]) == {g: "sopra"}


def test_vale_anche_la_riga_del_giorno_prima_e_una_riga_non_si_usa_due_volte(db):
    g = RILASCI[0]
    db.add(_riga(CPI, g, 0.2, 0.3))
    db.commit()
    assert mc.esiti_per_data(db, CPI, [g + timedelta(days=1)]) == {g + timedelta(days=1): "sopra"}
    contesa = mc.esiti_per_data(db, CPI, [g - timedelta(days=1), g + timedelta(days=1)])
    assert contesa == {g - timedelta(days=1): "sopra"}


def test_senza_il_dato_uscito_non_c_e_esito(db):
    db.add(_riga(CPI, RILASCI[0], 0.2, None))
    db.commit()
    assert mc.esiti_per_data(db, CPI, RILASCI) == {}
