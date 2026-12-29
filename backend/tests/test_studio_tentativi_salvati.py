"""FA-200: il contatore delle varianti e gli studi salvati.

Il contatore e' il presidio contro la ricerca del rumore: chi prova sette
soglie diverse sulla stessa domanda deve sapere che una su tre uscirebbe
«diversa dalla base» per puro caso."""
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.api.deps import get_current_user, get_db
from app.api.studio import MODELLI
from app.main import app
from app.models import MacroReleaseDate, MacroSeries, OhlcvDaily, Stock, StudioTentativo, User
from app.services import studio_tentativi_service as sts

D0 = date(2024, 1, 1)
ADESSO = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)


# ── il servizio ──────────────────────────────────────────────────────────────


def test_la_stessa_domanda_ripetuta_non_e_una_variante(db):
    for _ in range(3):
        sts.registra(db, "AAPL", "dopo_movimento", {"sedute": 5, "soglia_pct": -10.0}, adesso=ADESSO)
    assert db.scalar(select(func.count()).select_from(StudioTentativo)) == 3
    assert sts.varianti(db, "AAPL", "dopo_movimento", adesso=ADESSO) == 1
    sts.registra(db, "AAPL", "dopo_movimento", {"sedute": 5, "soglia_pct": -8.0}, adesso=ADESSO)
    assert sts.varianti(db, "AAPL", "dopo_movimento", adesso=ADESSO) == 2


def test_l_impronta_non_dipende_dall_ordine_dei_parametri():
    assert sts.impronta({"a": 1, "b": "x"}) == sts.impronta({"b": "x", "a": 1})
    assert sts.impronta({"a": 1}) != sts.impronta({"a": 2})


def test_le_varianti_contano_solo_gli_ultimi_trenta_giorni_e_la_stessa_domanda(db):
    sts.registra(db, "AAPL", "cono", {"orizzonte": 5}, adesso=ADESSO - timedelta(days=31))
    sts.registra(db, "AAPL", "cono", {"orizzonte": 10}, adesso=ADESSO - timedelta(days=29))
    sts.registra(db, "MSFT", "cono", {"orizzonte": 21}, adesso=ADESSO)
    sts.registra(db, "AAPL", "cali", {"soglia_pct": 10.0}, adesso=ADESSO)
    assert sts.varianti(db, "AAPL", "cono", adesso=ADESSO) == 1
    assert sts.varianti(db, "aapl", "cono", adesso=ADESSO) == 1


def test_la_probabilita_di_almeno_un_falso_positivo():
    assert sts.probabilita_falso(1) == pytest.approx(0.05)
    assert sts.probabilita_falso(7) == pytest.approx(1 - 0.95 ** 7)
    assert round(sts.probabilita_falso(7), 2) == 0.30
    assert sts.probabilita_falso(0) == 0.0


def test_una_scrittura_fallita_non_solleva_e_lascia_la_sessione_usabile(db):
    StudioTentativo.__table__.drop(db.get_bind())
    sts.registra(db, "AAPL", "cono", {"orizzonte": 5}, adesso=ADESSO)  # non deve sollevare
    # La sessione e' tornata sana: una lettura qualunque passa.
    assert db.scalar(select(func.count()).select_from(Stock)) == 0


# ── le rotte ─────────────────────────────────────────────────────────────────


@pytest.fixture
def client(db):
    u = User(username="st", password_hash="x")
    s = Stock(ticker="STU", exchange="X", name="Stu")
    rif = Stock(ticker="STU2", exchange="X", name="Stu2")
    db.add_all([u, s, rif])
    db.flush()
    for i in range(200):
        db.add(OhlcvDaily(stock_id=s.id, date=D0 + timedelta(days=i), open=1, high=1, low=1,
                          close=100.0 + (i % 17), volume=1))
        db.add(OhlcvDaily(stock_id=rif.id, date=D0 + timedelta(days=i), open=1, high=1, low=1,
                          close=200.0 + (i % 13), volume=1))
    serie = MacroSeries(fred_series_id="CPIX", label="CPI", region="US", importance="high")
    db.add(serie)
    db.flush()
    db.add_all([MacroReleaseDate(series_id=serie.id, date=D0 + timedelta(days=d)) for d in (60, 100, 140)])
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: u
    yield TestClient(app)
    app.dependency_overrides.clear()


def _varianti(client, modello="dopo_movimento"):
    r = client.get("/api/studio/tentativi", params={"simbolo": "stu", "modello": modello})
    assert r.status_code == 200
    return r.json()


def test_ogni_calcolo_registra_un_tentativo_e_la_ripetizione_non_conta(client):
    q = {"simbolo": "STU", "sedute": 5, "soglia_pct": -5, "orizzonte": 5}
    assert _varianti(client)["varianti"] == 0
    assert client.get("/api/studio/dopo_movimento", params=q).status_code == 200
    assert client.get("/api/studio/dopo_movimento", params=q).status_code == 200
    # Lo stesso valore scritto in un altro modo e' la stessa domanda.
    assert client.get("/api/studio/dopo_movimento", params={**q, "simbolo": "stu", "soglia_pct": -5.0}).status_code == 200
    assert _varianti(client)["varianti"] == 1
    assert client.get("/api/studio/dopo_movimento", params={**q, "soglia_pct": -3}).status_code == 200
    out = _varianti(client)
    assert out["varianti"] == 2 and out["simbolo"] == "STU" and out["giorni"] == 30
    assert out["probabilita_falso"] == pytest.approx(1 - 0.95 ** 2)


def test_tutti_i_modelli_registrano_e_la_sensibilita_no(client, db):
    chiamate = [
        ("dopo_movimento", {"soglia_pct": -5, "orizzonte": 5}),
        ("dopo_livello", {"condizione": "rsi_sotto_30", "orizzonte": 5}),
        ("cono", {"orizzonte": 5}),
        ("stagionalita", {}),
        ("primo_passaggio", {"orizzonte": 5}),
        ("cali", {}),
        ("evento", {"tipo": "macro", "serie_macro": "CPIX", "orizzonte": 3}),
        ("dopo_segnale", {"detector": "trend_pullback"}),
        ("legame", {"contro": "STU2"}),
    ]
    # Un modello nuovo senza la sua riga qui sopra non conterebbe i tentativi in silenzio.
    assert {m for m, _ in chiamate} == set(MODELLI)
    for modello, extra in chiamate:
        assert client.get(f"/api/studio/{modello}", params={"simbolo": "STU", **extra}).status_code == 200, modello
        assert _varianti(client, modello)["varianti"] == 1, modello
    prima = db.scalar(select(func.count()).select_from(StudioTentativo))
    assert prima == len(chiamate)
    # La griglia di sensibilita' accompagna «dopo un movimento» da sola: non
    # e' una domanda che l'utente ha scelto, quindi non e' un tentativo.
    assert client.get("/api/studio/sensibilita", params={"simbolo": "STU", "soglia_pct": -5}).status_code == 200
    assert db.scalar(select(func.count()).select_from(StudioTentativo)) == prima


def test_l_evento_macro_normalizza_la_serie_e_ignora_la_sorpresa(client):
    """L'impronta piu' delicata: `serie_macro` passa in maiuscolo, e un valore
    delle trimestrali («battute») su una macro non distingue due domande.
    «sopra» e «sotto» invece si': `test_studio_sorpresa_macro.py` (FA-204)."""
    for extra in ({"serie_macro": "cpix"}, {"serie_macro": "CPIX"}, {"serie_macro": "CPIX", "sorpresa": "battute"}):
        r = client.get("/api/studio/evento", params={"simbolo": "STU", "tipo": "macro", "orizzonte": 3, **extra})
        assert r.status_code == 200, extra
    assert _varianti(client, "evento")["varianti"] == 1
    client.get("/api/studio/evento", params={"simbolo": "STU", "tipo": "macro", "serie_macro": "CPIX", "orizzonte": 4})
    assert _varianti(client, "evento")["varianti"] == 2


def test_il_calcolo_non_fallisce_se_la_scrittura_del_tentativo_fallisce(client, db):
    StudioTentativo.__table__.drop(db.get_bind())
    r = client.get("/api/studio/cono", params={"simbolo": "STU", "orizzonte": 5})
    assert r.status_code == 200 and r.json()["simbolo"] == "STU"


def test_il_token_di_sola_lettura_non_scrive_tentativi(client, db):
    """Il server MCP legge con un token che e' di sola lettura per costruzione:
    una sua GET non deve lasciare righe."""
    r = client.get("/api/studio/cono", params={"simbolo": "STU", "orizzonte": 5},
                   headers={"Authorization": "Bearer qualcosa"})
    assert r.status_code == 200
    assert db.scalar(select(func.count()).select_from(StudioTentativo)) == 0


def test_le_varianti_rifiutano_un_modello_sconosciuto(client):
    r = client.get("/api/studio/tentativi", params={"simbolo": "STU", "modello": "boh"})
    assert r.status_code == 422


def test_gli_studi_salvati_si_creano_elencano_e_cancellano(client):
    assert client.get("/api/studio/salvati").json() == []
    corpo = {"nome": "STU dopo un calo", "simbolo": "stu", "modello": "dopo_movimento",
             "parametri": {"simbolo": "STU", "modello": "dopo_movimento", "soglia": "-5"}}
    r = client.post("/api/studio/salvati", json=corpo)
    assert r.status_code == 201
    creato = r.json()
    assert creato["simbolo"] == "STU" and creato["parametri"]["soglia"] == "-5" and creato["id"] > 0
    # Il simbolo minuscolo dei parametri e' lo stesso simbolo, non un'incoerenza.
    assert client.post("/api/studio/salvati", json={**corpo, "parametri": {"simbolo": "stu"}}).status_code == 201
    client.post("/api/studio/salvati", json={**corpo, "nome": "secondo"})
    elenco = client.get("/api/studio/salvati").json()
    assert [s["nome"] for s in elenco] == ["secondo", "STU dopo un calo", "STU dopo un calo"]   # dal piu' recente
    assert client.delete(f"/api/studio/salvati/{creato['id']}").status_code == 204
    assert [s["nome"] for s in client.get("/api/studio/salvati").json()] == ["secondo", "STU dopo un calo"]
    assert client.delete(f"/api/studio/salvati/{creato['id']}").status_code == 404


@pytest.mark.parametrize("difetto", [
    {"modello": "boh"},
    {"nome": "   "},
    {"nome": "x" * 121},
    {"simbolo": ""},
    {"simbolo": "X" * 33},
    {"simbolo": "   "},
    {"parametri": {"simbolo": "TJX"}},
    {"parametri": {"modello": "cali"}},
    {"parametri": {f"k{i}": "v" for i in range(21)}},
    {"parametri": {"soglia": "9" * 65}},
])
def test_uno_studio_salvato_non_valido_e_rifiutato(client, difetto):
    corpo = {"nome": "ok", "simbolo": "STU", "modello": "cono", "parametri": {}, **difetto}
    assert client.post("/api/studio/salvati", json=corpo).status_code == 422


def test_i_modelli_e_l_impronta_entrano_nelle_loro_colonne():
    """SQLite ignora VARCHAR(n): le costanti scritte in colonne a lunghezza
    fissa si confrontano con la lunghezza (backend/CLAUDE.md)."""
    from app.models import StudioSalvato

    assert MODELLI  # pavimento: un elenco vuoto renderebbe vero il ciclo
    for col in (StudioTentativo.__table__.c.modello, StudioSalvato.__table__.c.modello):
        assert all(len(m) <= col.type.length for m in MODELLI)
    assert len(sts.impronta({"x": 1})) == StudioTentativo.__table__.c.impronta.type.length
