"""La pagina Studio (FA-157): statistica storica con casi, finestre e base."""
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


def test_una_serie_costante_rende_zero_casi_e_non_una_media():
    out = ss.dopo_movimento(_serie([100.0] * 300), sedute=5, soglia_pct=-10, orizzonte=21)
    assert out["condizione"]["casi"] == 0 and out["condizione"]["media"] is None
    assert out["base"]["media"] == 0.0 and out["differenza"] is None


def test_dopo_un_calo_contro_la_base():
    # Ogni 50 sedute un calo del 20% in 5 sedute, poi un recupero.
    c = []
    for _ in range(8):
        c += [100.0] * 40 + [96, 92, 88, 84, 80] + [85, 90, 95, 100, 100]
    out = ss.dopo_movimento(_serie(c), sedute=5, soglia_pct=-15, orizzonte=5)
    cond = out["condizione"]
    assert cond["casi"] > 0 and cond["finestre"] <= cond["casi"]
    assert cond["media"] > out["base"]["media"]
    assert cond["quota_positivi"] == 1.0


def test_la_stagionalita_conta_mesi_e_giorni():
    c = [100.0 * (1.001 ** i) for i in range(800)]
    out = ss.stagionalita(_serie(c))
    assert len(out["mesi"]) == 12 and len(out["giorni"]) == 5
    assert all(m["media"] > 0 for m in out["mesi"] if m["casi"])
    assert out["base_mesi"]["casi"] == sum(m["casi"] for m in out["mesi"])


def test_la_stagionalita_ha_la_mediana_di_ogni_gruppo():
    """FA-192: la colonna Mediana era vuota su tutte le diciassette righe."""
    c = [100.0 * (1.001 ** i) * (1.02 if i % 7 == 0 else 1) for i in range(800)]
    out = ss.stagionalita(_serie(c))
    for g in [*out["mesi"], *out["giorni"], out["base_mesi"], out["base_giorni"]]:
        if g["casi"]:
            assert g["mediana"] is not None


def test_il_percorso_attorno_all_evento():
    c = [100.0] * 60 + [110.0] * 60
    evento = D0 + timedelta(days=60)
    out = ss.evento(_serie(c), [evento, evento, D0], orizzonte=3)
    assert out["a_orizzonte"]["casi"] == 1                 # doppioni e bordi fuori
    assert out["a_orizzonte"]["media"] == pytest.approx(0.10)
    medie = {p["seduta"]: p["media"] for p in out["percorso"]}
    assert medie[-1] == 0.0 and medie[0] == pytest.approx(0.10)


@pytest.fixture
def client(db):
    u = User(username="st", password_hash="x")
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


def test_gli_endpoint(client, monkeypatch):
    assert client.get("/api/studio/dopo_movimento", params={"simbolo": "stu", "soglia_pct": 1,
                                                             "sedute": 5, "orizzonte": 5}).status_code == 200
    assert client.get("/api/studio/dopo_movimento", params={"simbolo": "STU", "soglia_pct": 0}).status_code == 422
    assert client.get("/api/studio/stagionalita", params={"simbolo": "STU"}).json()["simbolo"] == "STU"
    monkeypatch.setitem(sfs._CACHE, "STU", sfs.Fundamentals(ticker="STU", earnings=[
        sfs.EarningsPoint(date=(D0 + timedelta(days=50)).isoformat(), eps_estimate=1,
                          eps_reported=1, surprise_pct=0),
        sfs.EarningsPoint(date="2030-01-01", eps_estimate=1, eps_reported=None, surprise_pct=None)]))
    r = client.get("/api/studio/evento", params={"simbolo": "STU"}).json()
    assert r["eventi"] == 1 and r["a_orizzonte"]["casi"] == 1
    r = client.get("/api/studio/evento", params={"simbolo": "STU", "tipo": "macro", "serie_macro": "CPIX"}).json()
    assert r["eventi"] == 1
    assert client.get("/api/studio/evento", params={"simbolo": "STU", "tipo": "macro"}).status_code == 422
    assert client.get("/api/studio/stagionalita", params={"simbolo": "NESSUNO"}).status_code == 404


def test_il_confronto_ha_intervallo_e_verdetto():
    """D-84: la differenza in grassetto non aveva un intervallo suo."""
    base = {"media": 0.02, "finestre": 120, "intervallo": [0.01, 0.03]}
    poche = {"media": 0.05, "finestre": 9, "intervallo": [-0.03, 0.13]}
    r = ss.confronto(poche, base)
    assert r["differenza"] == pytest.approx(0.03)
    assert r["verdetto"] == "non_concludente"           # 9 finestre su 20
    lo, hi = r["intervallo_differenza"]
    assert lo == pytest.approx(0.03 - (0.08**2 + 0.01**2) ** 0.5)
    assert hi == pytest.approx(0.03 + (0.08**2 + 0.01**2) ** 0.5)

    larga = {"media": 0.025, "finestre": 40, "intervallo": [0.0, 0.05]}
    assert ss.confronto(larga, base)["verdetto"] == "compatibile_con_zero"
    netta = {"media": 0.08, "finestre": 40, "intervallo": [0.06, 0.10]}
    assert ss.confronto(netta, base)["verdetto"] == "diversa_dalla_base"
    assert ss.confronto({"media": None}, base)["verdetto"] == "non_concludente"


def test_la_distribuzione_accompagna_la_media():
    """F1: percentili, peggiore e migliore accanto alla media."""
    d = [date(2020, 1, 1) + timedelta(days=30 * i) for i in range(11)]
    m = ss._misura([float(i) for i in range(11)], d, 1)
    assert (m["p10"], m["mediana"], m["p90"]) == (1.0, 5.0, 9.0)
    assert (m["peggiore"], m["migliore"]) == (0.0, 10.0)


def test_l_istogramma_usa_la_stessa_griglia_per_le_due_forme():
    h = ss.istogramma([0.1, 0.2, 0.3], [0.0, 0.1, 0.2, 0.3, 0.4], fasce=4)
    assert len(h) == 4
    assert sum(r["condizione"] for r in h) == pytest.approx(1.0)
    assert sum(r["base"] for r in h) == pytest.approx(1.0)
    assert ss.istogramma([], [1.0]) == []


def test_un_effetto_che_cambia_segno_fra_le_meta_e_instabile():
    """F4: escludere lo zero nel complesso non basta se le due meta' non concordano."""
    g = [date(2010, 1, 1) + timedelta(days=i) for i in range(10)]
    base = [0.0] * 10
    cond = [0.10, 0.10, 0.10, 0.10, 0.10, -0.01, -0.01, -0.01, -0.01, -0.01]
    st = ss.stabilita(cond, g, base, g)
    assert st["concordi"] is False
    netta = {"media": 0.05, "finestre": 40, "intervallo": [0.03, 0.07]}
    zero = {"media": 0.0, "finestre": 100, "intervallo": [-0.001, 0.001]}
    assert ss.confronto(netta, zero, st)["verdetto"] == "instabile"
    assert ss.confronto(netta, zero, {"concordi": True})["verdetto"] == "diversa_dalla_base"


def test_la_correzione_per_famiglia_toglie_i_falsi_positivi():
    """F5: Benjamini-Hochberg su diciassette confronti."""
    p = [0.001, 0.04, 0.2, None] + [0.5] * 13
    passa = ss.benjamini_hochberg(p)
    assert passa[0] is True
    assert passa[1] is False   # 0,04 da solo passerebbe, nella famiglia no
    assert passa[3] is False   # non stimabile non passa mai
    assert ss.p_valore([1.0, 1.0], 2) is None   # dispersione nulla


def test_la_stagionalita_dichiara_quanti_confronti_sopravvivono():
    g = [date(2000, 1, 3) + timedelta(days=i) for i in range(800)]
    serie = ss.Serie(g, [100.0 + (i % 7) * 0.5 for i in range(800)])
    r = ss.stagionalita(serie)
    assert r["confronti"] == 17
    assert all("significativo" in m for m in r["mesi"] + r["giorni"])
    assert r["sopravvissuti"] == sum(m["significativo"] for m in r["mesi"] + r["giorni"])


def test_la_serie_di_un_mercato_si_tiene_per_il_giorno(monkeypatch):
    chiamate = []

    from app.services import rischio_posizioni_service as rp

    # La Barra vera (data, alto, basso, chiusura): un finto con meno campi
    # si sarebbe staccato dal vero appena la serie ha preso i massimi (FA-196).
    def finte(simbolo):
        chiamate.append(simbolo)
        return [rp.Barra("2026-01-02", 1.1, 0.9, 1.0), rp.Barra("2026-01-05", 2.1, 1.9, 2.0)]

    monkeypatch.setattr(rp, "_barre_indice", finte)
    ss._SERIE_MERCATI.clear()

    class Db:
        def execute(self, *_a, **_k):
            class R:
                def scalars(self):
                    class S:
                        def first(self):
                            return None
                    return S()
            return R()

    a = ss.serie_di(Db(), "^XYZ")
    b = ss.serie_di(Db(), "^xyz")
    assert a is b and chiamate == ["^XYZ"]
    ss._SERIE_MERCATI.clear()


# ── FA-193: i casi uno per uno ──────────────────────────────────────────────

def test_gli_episodi_sono_le_finestre_del_verdetto():
    c = []
    for _ in range(8):
        c += [100.0] * 40 + [96, 92, 88, 84, 80] + [85, 90, 95, 100, 100]
    out = ss.dopo_movimento(_serie(c), sedute=5, soglia_pct=-15, orizzonte=5)
    casi = out["elenco_casi"]
    assert len(casi) == out["condizione"]["casi"]
    assert max(x["episodio"] for x in casi) == out["condizione"]["finestre"]
    assert sum(1 for x in casi if x["primo"]) == out["condizione"]["finestre"]
    assert casi[0]["data"] > casi[-1]["data"]            # dal piu' recente
    assert all(x["mossa"] <= -0.15 for x in casi)


def test_il_blocco_di_ogni_data_segue_l_ordine_dell_ingresso():
    from app.stats.sizing import blocco_di_ogni_data, independent_blocks

    d = [D0 + timedelta(days=60), D0, D0 + timedelta(days=1)]
    assert blocco_di_ogni_data(d, 5) == [1, 0, 0]
    assert independent_blocks(d, 5) == 2


# ── FA-194: il percorso ─────────────────────────────────────────────────────

def test_il_percorso_e_le_escursioni_su_una_serie_nota():
    c = [100.0, 90.0, 110.0, 120.0, 100.0, 100.0]
    p = ss.percorso_cumulato(c, [0], 3, base=[0, 1])
    assert [round(r["media"], 4) for r in p] == [0.0, -0.1, 0.1, 0.2]
    assert p[1]["base"] == pytest.approx((-0.1 + 110 / 90 - 1) / 2)
    e = ss.escursioni(c, [0], 3)
    assert e["mae_mediana"] == pytest.approx(-0.1) and e["mfe_mediana"] == pytest.approx(0.2)


def test_una_serie_che_sale_soltanto_non_ha_discesa_lungo_il_percorso():
    c = [100.0 + i for i in range(30)]
    assert ss.escursioni(c, [0, 5, 10], 10)["mae_mediana"] == 0.0
    assert ss.escursioni(c, [], 10) is None


def test_dopo_un_movimento_rende_percorso_ed_escursioni():
    c = []
    for _ in range(8):
        c += [100.0] * 40 + [96, 92, 88, 84, 80] + [85, 90, 95, 100, 100]
    out = ss.dopo_movimento(_serie(c), sedute=5, soglia_pct=-15, orizzonte=5)
    assert len(out["percorso"]) == 6 and out["percorso"][0]["media"] == 0.0
    assert "base" in out["percorso"][-1]
    assert out["escursioni"]["casi"] == out["condizione"]["casi"]


def test_l_evento_rende_i_percorsi_singoli_e_quanti_eventi_per_seduta():
    c = [100.0] * 60 + [110.0] * 60
    eventi = [D0 + timedelta(days=60), D0 + timedelta(days=30)]
    out = ss.evento(_serie(c), eventi, orizzonte=3)
    assert {s["data"] for s in out["singoli"]} == {e.isoformat() for e in eventi}
    assert all(r["n"] == 2 for r in out["percorso"])
    assert {"mediana", "p10", "p90"} <= set(out["percorso"][0])
    assert len(out["elenco_casi"]) == 2


# ── FA-195 ──────────────────────────────────────────────────────────────────

def test_la_stagionalita_legge_i_mesi_dal_calendario_condiviso():
    c = [100.0 * (1.001 ** i) for i in range(800)]
    s = _serie(c)
    out = ss.stagionalita(s)
    from app.stats.calendario import rendimenti_mensili

    mensili = rendimenti_mensili(s.date, s.chiusure)
    assert out["base_mesi"]["casi"] == len(mensili)
    assert out["calendario"]["anni"] and len(out["calendario"]["media_mesi"]) == 12


def test_un_mese_senza_sedute_non_entra_nella_stagionalita():
    d = [date(2024, 1, 31), date(2024, 3, 29), date(2024, 4, 30)]   # febbraio assente
    out = ss.stagionalita(ss.Serie(d, [100.0, 120.0, 132.0]))
    mar = next(m for m in out["mesi"] if m["mese"] == "mar")
    apr = next(m for m in out["mesi"] if m["mese"] == "apr")
    assert mar["casi"] == 0 and apr["casi"] == 1


def test_le_serie_macro_per_nome_solo_con_rilasci(client, db):
    """FA-199 (D-83): il modulo sceglie la serie per nome, non per ID FRED."""
    vuota = MacroSeries(fred_series_id="VUOTA", label="Senza rilasci", region="US", importance="low")
    db.add(vuota)
    db.commit()
    assert client.get("/api/studio/serie_macro").json() == [{"id": "CPIX", "nome": "CPI", "rilasci": 1}]


# ── FA-196: toccare prima ───────────────────────────────────────────────────

def _con_estremi(chiusure, alto=0.02, basso=0.02):
    s = _serie(chiusure)
    return ss.Serie(s.date, s.chiusure, [c * (1 + alto) for c in s.chiusure], [c * (1 - basso) for c in s.chiusure])


def test_una_serie_che_sale_tocca_sempre_prima_il_target():
    out = ss.primo_passaggio(_con_estremi([100.0 * 1.01 ** i for i in range(600)]),
                             lato="long", target_pct=5, stop_pct=5, orizzonte=21)
    assert out["disponibile"] and out["target"] == out["finestre"] and out["stop"] == 0
    assert out["verdetto"] == "descritto"
    assert 0 < out["intervallo_target"][0] <= 1


def test_senza_massimi_e_minimi_lo_dice():
    out = ss.primo_passaggio(_serie([100.0] * 600), lato="long", target_pct=5, stop_pct=5, orizzonte=21)
    assert out == {"disponibile": False, "motivo": "senza massimi e minimi non si sa cosa e' stato toccato"}


def test_poche_finestre_non_concludente():
    out = ss.primo_passaggio(_con_estremi([100.0 * 1.01 ** i for i in range(260)]),
                             lato="long", target_pct=5, stop_pct=5, orizzonte=21)
    assert out["finestre"] < ss.MIN_FINESTRE and out["verdetto"] == "non_concludente"


# ── FA-197: al netto di un riferimento ──────────────────────────────────────

def test_al_netto_di_se_stesso_l_eccesso_e_zero_ma_la_condizione_resta_sul_prezzo():
    c = []
    for _ in range(8):
        c += [100.0] * 40 + [96, 92, 88, 84, 80] + [85, 90, 95, 100, 100]
    s = _serie(c)
    sub, rapporto = ss.allinea_al_netto(s, s)
    assert set(rapporto) == {1.0}
    lordo = ss.dopo_movimento(s, sedute=5, soglia_pct=-15, orizzonte=5)
    netto = ss.dopo_movimento(sub, sedute=5, soglia_pct=-15, orizzonte=5, esiti=rapporto)
    assert netto["condizione"]["casi"] == lordo["condizione"]["casi"] > 0      # stessa condizione
    assert netto["condizione"]["media"] == 0.0 and lordo["condizione"]["media"] > 0


def test_allineamento_sulle_date_comuni():
    a = ss.Serie([D0, D0 + timedelta(days=1), D0 + timedelta(days=2)], [10.0, 11.0, 12.0])
    b = ss.Serie([D0 + timedelta(days=1), D0 + timedelta(days=2)], [5.0, 4.0])
    sub, r = ss.allinea_al_netto(a, b)
    assert sub.date == b.date and r == [11.0 / 5.0, 3.0]


def test_gli_endpoint_al_netto_e_il_riferimento_sconosciuto(client):
    r = client.get("/api/studio/dopo_movimento", params={"simbolo": "STU", "soglia_pct": 1, "sedute": 5,
                                                        "orizzonte": 5, "netto": "STU"}).json()
    assert r["netto"] == "STU" and r["condizione"]["media"] == 0.0
    assert client.get("/api/studio/stagionalita", params={"simbolo": "STU", "netto": "STU"}).json()["netto"] == "STU"
    assert client.get("/api/studio/evento", params={"simbolo": "STU", "netto": "NOPE"}).status_code == 404


# ── FA-198: cali e recuperi ─────────────────────────────────────────────────

def test_cali_e_recuperi_su_una_serie_nota():
    c = [100.0, 80.0, 70.0, 90.0, 100.0, 105.0, 95.0, 84.0, 90.0]
    out = ss.cali_e_recuperi(_serie(c), soglia_pct=10)
    assert out["numero"] == 2 and out["recuperati"] == 1
    assert out["profondita_mediana"] == pytest.approx(((84 / 105 - 1) + (-0.30)) / 2)
    assert out["sedute_recupero_mediane"] == 2
    assert out["corrente"]["profondita"] == pytest.approx(90 / 105 - 1)
    assert out["episodi_piu_profondi_del_corrente"] == 1  # il calo in corso non conta contro se stesso
    assert out["sott_acqua"][0]["valore"] == 0.0 and len(out["sott_acqua"]) == len(c)


def test_gli_endpoint_primo_passaggio_e_cali(client):
    r = client.get("/api/studio/primo_passaggio", params={"simbolo": "STU"}).json()
    assert r["simbolo"] == "STU" and "disponibile" in r
    assert client.get("/api/studio/cali", params={"simbolo": "STU", "soglia_pct": 5}).json()["simbolo"] == "STU"
    assert client.get("/api/studio/primo_passaggio", params={"simbolo": "STU", "lato": "boh"}).status_code == 422
