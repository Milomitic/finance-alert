"""Studio: dopo un livello (F4), filtro di contesto macro (F5), cono (F7)."""
import math
from datetime import date, timedelta

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import MacroObservation, MacroSeries, OhlcvDaily, Stock, User
from app.services import studio_service as ss

D0 = date(2020, 1, 1)


def _serie(chiusure):
    return ss.Serie([D0 + timedelta(days=i) for i in range(len(chiusure))], chiusure)


def _ingressi(stato):
    """Le transizioni falso -> vero, contate qui e non dal codice in esame."""
    return sum(1 for a, b in zip(stato, stato[1:], strict=False) if a is False and b is True)


# ─── F4: un caso e' un INGRESSO, non ogni giorno dentro lo stato ──────────

def _oscilla(n):
    return [100.0 + math.sin(i / 3.0) for i in range(n)]


def _rsi_sotto():
    return _oscilla(300) + [100.0 * 0.985 ** k for k in range(1, 26)] + [80.0 * 1.02 ** k for k in range(1, 26)] \
        + [100.0] * 60


def _rsi_sopra():
    return _oscilla(300) + [100.0 * 1.015 ** k for k in range(1, 26)] + [140.0 * 0.98 ** k for k in range(1, 40)] \
        + [100.0] * 60


def _sotto_ema():
    base = [100.0 * 1.002 ** i for i in range(300)]
    u = base[-1]
    return base + [u * 0.8] * 12 + [u * 1.3] * 70


def _sopra_ema():
    base = [100.0 * 0.998 ** i for i in range(300)]
    u = base[-1]
    return base + [u * 1.3] * 12 + [u * 0.7] * 70


def _massimo():
    base = [200.0 - 0.15 * i for i in range(300)]
    return base + [205.0 + k for k in range(10)] + [150.0] * 70


def _minimo():
    base = [100.0 + 0.15 * i for i in range(300)]
    return base + [95.0 - k for k in range(10)] + [150.0] * 70


@pytest.mark.parametrize("condizione,costruttore", [
    ("rsi_sotto_30", _rsi_sotto), ("rsi_sopra_70", _rsi_sopra),
    ("sotto_ema200", _sotto_ema), ("sopra_ema200", _sopra_ema),
    ("massimo_52s", _massimo), ("minimo_52s", _minimo),
])
def test_uno_stato_di_dieci_giorni_e_un_solo_caso(condizione, costruttore):
    c = costruttore()
    stato, _valori = ss._stato_livello(c, condizione)
    giorni_dentro = sum(1 for x in stato if x)
    assert giorni_dentro >= 10  # lo stato dura: contare ogni giorno darebbe >= 10 casi
    out = ss.dopo_livello(_serie(c), condizione=condizione, orizzonte=5)
    assert out["condizione"]["casi"] == 1 == _ingressi(stato)
    assert out["base"]["casi"] > 100
    assert len(out["elenco_casi"]) == 1
    assert {"differenza", "intervallo_differenza", "verdetto", "stabilita", "istogramma",
            "percorso", "escursioni"} <= out.keys()


def test_il_riscaldamento_non_produce_casi_ne_base():
    c = _rsi_sotto()
    stato, _ = ss._stato_livello(c, "rsi_sotto_30")
    assert all(x is None for x in stato[:ss._SCALDO])
    out = ss.dopo_livello(_serie(c), condizione="rsi_sotto_30", orizzonte=5)
    assert out["base"]["casi"] == len(c) - 5 - ss._SCALDO


def test_oggi_dice_se_la_condizione_vale_ora_e_il_valore():
    dentro = ss.dopo_livello(_serie(_massimo()[:310]), condizione="massimo_52s", orizzonte=1)["oggi"]
    assert dentro["dentro"] is True and dentro["valore"] == pytest.approx(0.0)
    fuori = ss.dopo_livello(_serie(_massimo()), condizione="massimo_52s", orizzonte=5)["oggi"]
    assert fuori["dentro"] is False and fuori["valore"] < 0 and fuori["data"] == (D0 + timedelta(days=379)).isoformat()
    rsi = ss.dopo_livello(_serie(_rsi_sotto()), condizione="rsi_sotto_30", orizzonte=5)["oggi"]
    assert rsi["valore"] is not None and 0 <= rsi["valore"] <= 100


def test_il_livello_non_guarda_il_futuro():
    """L'indicatore in t non cambia se si aggiungono barre dopo t."""
    c = _rsi_sotto()
    for cond in ss.CONDIZIONI_LIVELLO:
        corto, _ = ss._stato_livello(c[:340], cond)
        lungo, _ = ss._stato_livello(c, cond)
        assert corto == lungo[:340]


def test_una_condizione_sconosciuta_e_rifiutata():
    with pytest.raises(ValueError):
        ss.dopo_livello(_serie(_oscilla(400)), condizione="boh", orizzonte=5)


# ─── F5: il contesto macro ────────────────────────────────────────────────

def _osservazioni(valori, inizio=D0):
    return [(inizio + timedelta(days=i), v) for i, v in enumerate(valori)]


def test_il_contesto_legge_strettamente_prima_della_data():
    oss = [(D0, -1.0), (D0 + timedelta(days=1), 1.0), (D0 + timedelta(days=2), -1.0)]
    cx = ss.ContestoMacro("curva_invertita", oss)
    assert cx.vale_a(D0) is None  # nessuna osservazione prima
    assert cx.vale_a(D0 + timedelta(days=1)) is True  # legge D0 (-1), NON quella del giorno stesso (+1)
    assert cx.vale_a(D0 + timedelta(days=2)) is False  # legge D0+1 (+1), non quella del giorno (-1)
    assert cx.vale_a(D0 + timedelta(days=30)) is True  # l'ultima disponibile
    assert ss.ContestoMacro("curva_positiva", oss).vale_a(D0 + timedelta(days=2)) is True


def _vix(n):
    return [15.0 + 10.0 * math.sin(i / 17.0) + (i % 7) for i in range(n)]


def test_i_terzili_del_vix_sono_a_finestra_che_si_allarga():
    base = _vix(400)
    a = ss.ContestoMacro("vix_alto", _osservazioni(base))
    # Si accodano osservazioni estreme DOPO: nessuna etichetta precedente cambia.
    estese = ss.ContestoMacro("vix_alto", _osservazioni(base + [200.0 + i for i in range(300)]))
    for i in range(1, 400):
        g = D0 + timedelta(days=i)
        assert a.vale_a(g) == estese.vale_a(g)
    # Controllo negativo: con i terzili sull'INTERO campione (il difetto) le
    # etichette precedenti cambierebbero, quindi il test sopra puo' fallire.
    tutti = base + [200.0 + i for i in range(300)]
    q67_corto = float(np.percentile(base, 66.667))
    q67_lungo = float(np.percentile(tutti, 66.667))
    cambiate = sum(1 for v in base[250:] if (v > q67_corto) != (v > q67_lungo))
    assert cambiate > 0


def test_servono_almeno_250_osservazioni_per_i_terzili():
    cx = ss.ContestoMacro("vix_basso", _osservazioni(_vix(400)))
    assert cx.vale_a(D0 + timedelta(days=250)) in (True, False)  # 250 osservazioni prima: basta
    assert cx.vale_a(D0 + timedelta(days=249)) is None
    assert cx.vale_a(D0 + timedelta(days=100)) is None


def test_alto_e_basso_non_coincidono_mai():
    a = ss.ContestoMacro("vix_alto", _osservazioni(_vix(500)))
    b = ss.ContestoMacro("vix_basso", _osservazioni(_vix(500)))
    visti_alto = visti_basso = 0
    for i in range(260, 500):
        g = D0 + timedelta(days=i)
        assert not (a.vale_a(g) and b.vale_a(g))
        visti_alto += bool(a.vale_a(g))
        visti_basso += bool(b.vale_a(g))
    assert visti_alto > 10 and visti_basso > 10


def _serie_con_cali():
    c = []
    for _ in range(14):
        c += [100.0] * 40 + [96, 92, 88, 84, 80] + [85, 90, 95, 100, 100]
    return c


def test_il_filtro_di_contesto_restringe_i_casi_e_tiene_base_e_base_contesto():
    c = _serie_con_cali()
    s = _serie(c)
    # Curva invertita nella prima meta' della storia, positiva dopo; la prima
    # osservazione a 30 giorni dal via: i casi prima non hanno il dato.
    meta = len(c) // 2
    oss = [(D0 + timedelta(days=i), -1.0 if i < meta else 1.0) for i in range(30, len(c))]
    libero = ss.dopo_movimento(s, sedute=5, soglia_pct=-15, orizzonte=5)
    filtrato = ss.dopo_movimento(s, sedute=5, soglia_pct=-15, orizzonte=5,
                                 contesto=ss.ContestoMacro("curva_invertita", oss))
    assert 0 < filtrato["condizione"]["casi"] < libero["condizione"]["casi"]
    assert filtrato["base"] == libero["base"]  # la base resta tutte le finestre
    assert filtrato["contesto"]["nome"] == "curva_invertita"
    assert filtrato["contesto"]["casi_esclusi_senza_dato"] == 0  # primi casi dopo il giorno 30
    date_ammesse = {e["data"] for e in filtrato["elenco_casi"]}
    assert date_ammesse < {e["data"] for e in libero["elenco_casi"]}
    assert all(date.fromisoformat(g) <= D0 + timedelta(days=meta) for g in date_ammesse)
    bc = filtrato["base_contesto"]
    assert 0 < bc["casi"] < filtrato["base"]["casi"]
    assert "contesto" not in libero and "base_contesto" not in libero


def test_i_casi_senza_dato_si_contano():
    c = _serie_con_cali()
    oss = [(D0 + timedelta(days=100 + i), 1.0) for i in range(len(c) - 100)]  # dato solo dal giorno 100
    libero = ss.dopo_movimento(_serie(c), sedute=5, soglia_pct=-15, orizzonte=5)
    out = ss.dopo_movimento(_serie(c), sedute=5, soglia_pct=-15, orizzonte=5,
                            contesto=ss.ContestoMacro("curva_positiva", oss))
    prima = sum(1 for e in libero["elenco_casi"] if date.fromisoformat(e["data"]) <= D0 + timedelta(days=100))
    assert out["contesto"]["casi_esclusi_senza_dato"] == prima > 0


def test_il_contesto_vale_anche_per_dopo_livello():
    c = _massimo()
    oss = [(D0 + timedelta(days=i), 1.0) for i in range(len(c))]
    out = ss.dopo_livello(_serie(c), condizione="massimo_52s", orizzonte=5,
                          contesto=ss.ContestoMacro("curva_positiva", oss))
    assert out["condizione"]["casi"] == 1 and out["contesto"]["casi_esclusi_senza_dato"] == 0
    neg = ss.dopo_livello(_serie(c), condizione="massimo_52s", orizzonte=5,
                          contesto=ss.ContestoMacro("curva_invertita", oss))
    assert neg["condizione"]["casi"] == 0 and neg["base_contesto"]["casi"] == 0


# ─── F7: il cono ──────────────────────────────────────────────────────────

def _random_walk(n, seed=7):
    rng = np.random.default_rng(seed)
    return [float(x) for x in 100.0 * np.exp(np.cumsum(rng.normal(0.0003, 0.01, n)))]


def test_il_cono_ha_la_forma_e_i_percentili_in_ordine():
    out = ss.cono(_serie(_random_walk(600)), orizzonte=30)
    assert out["orizzonte"] == 30 and len(out["punti"]) == 30
    for k, p in enumerate(out["punti"], start=1):
        assert p["seduta"] == k and p["n"] == 600 - k
        assert p["p5"] <= p["p25"] <= p["p50"] <= p["p75"] <= p["p95"]
    # Il ventaglio si apre: l'ampiezza a 30 sedute supera quella a 1.
    a1, a30 = out["punti"][0], out["punti"][-1]
    assert (a30["p95"] - a30["p5"]) > (a1["p95"] - a1["p5"])
    assert 5 <= out["finestre_disgiunte"] <= 600 // 30  # mai piu' delle finestre che stanno in fila


def test_il_cono_di_una_crescita_costante_collassa_in_una_linea():
    out = ss.cono(_serie([100.0 * 1.001 ** i for i in range(300)]), orizzonte=10)
    for p in out["punti"]:
        atteso = 1.001 ** p["seduta"] - 1.0
        assert p["p5"] == pytest.approx(atteso) and p["p95"] == pytest.approx(atteso)
    o = out["oggi"]
    assert o["chiusura"] == pytest.approx(100.0 * 1.001 ** 299)
    assert o["livelli"]["p50"] == pytest.approx(o["chiusura"] * (1 + out["punti"][-1]["p50"]))
    assert o["livelli"]["p5"] <= o["livelli"]["p50"] <= o["livelli"]["p95"]
    assert o["data"] == (D0 + timedelta(days=299)).isoformat()


# ─── Le rotte ─────────────────────────────────────────────────────────────

@pytest.fixture
def client(db):
    u = User(username="st2", password_hash="x")
    s = Stock(ticker="STV", exchange="X", name="Stv")
    db.add_all([u, s])
    db.flush()
    for i, v in enumerate(_massimo()):
        db.add(OhlcvDaily(stock_id=s.id, date=D0 + timedelta(days=i), open=v, high=v, low=v, close=v, volume=1))
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: u
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_le_rotte_dopo_livello_e_cono(client):
    r = client.get("/api/studio/dopo_livello", params={"simbolo": "stv", "condizione": "massimo_52s", "orizzonte": 5})
    assert r.status_code == 200
    j = r.json()
    assert j["simbolo"] == "STV" and j["condizione"]["casi"] == 1 and "dentro" in j["oggi"]
    assert client.get("/api/studio/dopo_livello", params={"simbolo": "STV", "condizione": "boh"}).status_code == 422
    assert client.get("/api/studio/dopo_livello", params={"simbolo": "STV"}).status_code == 422
    c = client.get("/api/studio/cono", params={"simbolo": "STV", "orizzonte": 10}).json()
    assert len(c["punti"]) == 10 and c["oggi"]["livelli"] is not None
    assert client.get("/api/studio/cono", params={"simbolo": "STV", "orizzonte": 300}).status_code == 422


def test_la_rotta_con_contesto_da_404_se_manca_la_serie_e_funziona_se_c_e(client, db):
    p = {"simbolo": "STV", "condizione": "massimo_52s", "orizzonte": 5, "contesto": "curva_positiva"}
    r = client.get("/api/studio/dopo_livello", params=p)
    assert r.status_code == 404 and "T10Y2Y" in r.json()["detail"]
    assert client.get("/api/studio/dopo_movimento",
                      params={"simbolo": "STV", "contesto": "vix_alto"}).status_code == 404
    assert client.get("/api/studio/dopo_livello", params={**p, "contesto": "boh"}).status_code == 422
    serie = MacroSeries(fred_series_id="T10Y2Y", label="Curva", region="US", importance="low")
    db.add(serie)
    db.flush()
    for i in range(380):
        db.add(MacroObservation(series_id=serie.id, date=D0 + timedelta(days=i), value=0.5))
    db.commit()
    j = client.get("/api/studio/dopo_livello", params=p).json()
    assert j["contesto"] == {"nome": "curva_positiva", "casi_esclusi_senza_dato": 0}
    assert j["condizione"]["casi"] == 1 and j["base_contesto"]["casi"] > 0
    m = client.get("/api/studio/dopo_movimento",
                   params={"simbolo": "STV", "soglia_pct": 1, "sedute": 5, "orizzonte": 5,
                           "contesto": "curva_positiva"})
    assert m.status_code == 200 and m.json()["contesto"]["nome"] == "curva_positiva"
