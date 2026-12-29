"""FA-208 fetta 2: «sulla storia del titolo», il calcolo in un processo a parte,
la sua cache e la rotta coi suoi cinque stati."""
from __future__ import annotations

import json
import subprocess
import threading
import time
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.core.config import settings
from app.core.db import Base
from app.main import app
from app.models import FetchCache, OhlcvDaily, Stock, User
from app.models.studio import StudioTentativo
from app.scripts import replay_segnali_titolo as script
from app.services import fetch_cache_store
from app.services import replay_segnali_service as rs
from app.services import studio_tentativi_service as sts
from app.services.replay_segnali_service import Emissione
from app.signals import signal_scan_service as scan

N0 = scan.BARRE_FINESTRA
N = N0 + 140
ROTTA = "/api/studio/storia_segnali"
Q = {"simbolo": "eni.mi", "detector": "trend_pullback", "tono": "bull"}


def _giorni(n: int) -> list[date]:
    out, g = [], date(2020, 1, 6)
    while len(out) < n:
        if g.weekday() < 5:
            out.append(g)
        g += timedelta(days=1)
    return out


GIORNI = _giorni(N)


def _titolo(db, ticker: str = "ENI.MI", barre: int = N) -> Stock:
    s = Stock(ticker=ticker, exchange="MIL", name=ticker, country="IT")
    db.add(s)
    db.flush()
    for i, g in enumerate(GIORNI[:barre]):
        c = 100.0 + i + (3.0 if i % 7 == 0 else 0.0)
        db.add(OhlcvDaily(stock_id=s.id, date=g, open=c, high=c + 1, low=c - 1, close=c, volume=1000))
    db.commit()
    return s


class Finto:
    """Il processo figlio, fermo dove lo mette il test."""

    def __init__(self) -> None:
        self.codice: int | None = None
        self.ucciso = False

    def poll(self):
        return self.codice

    def kill(self):
        self.ucciso, self.codice = True, -9

    def wait(self, timeout=None):
        return self.codice


@pytest.fixture(autouse=True)
def _pulito():
    rs.azzera()
    yield
    rs.azzera()


@pytest.fixture
def lanci(monkeypatch) -> list[tuple[str, Finto]]:
    fatti: list[tuple[str, Finto]] = []

    def lancia(ticker: str) -> Finto:
        fatti.append((ticker, Finto()))
        return fatti[-1][1]

    monkeypatch.setattr(rs, "_lancia", lancia)
    return fatti


@pytest.fixture
def client(db):
    u = User(username="ss", password_hash="x")
    db.add(u)
    db.commit()
    _titolo(db)
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: u
    yield TestClient(app)
    app.dependency_overrides.clear()


def _scrivi(db, emissioni: list[tuple[str, str, int]], *, ticker: str = "ENI.MI",
            al: int = N - 1, **cambi) -> None:
    dati = {"emissioni": [[d, t, GIORNI[i].isoformat()] for d, t, i in emissioni],
            "dal": GIORNI[N0 - 1].isoformat(), "al": GIORNI[al].isoformat(),
            "versione": rs.EMISSION_RULES_VERSION, "impronta": rs.impronta(), **cambi}
    fetch_cache_store.write_replay_segnali(db, ticker, dati)


def _chiedi(client, **altri) -> dict:
    r = client.get(ROTTA, params={**Q, **altri})
    assert r.status_code == 200, r.text
    return r.json()


def _tentativi(db) -> int:
    return db.execute(select(func.count()).select_from(StudioTentativo)).scalar_one()


# ── Stati ───────────────────────────────────────────────────────────────────

def test_la_prima_richiesta_lancia_e_le_successive_aspettano(client, lanci):
    r = _chiedi(client)
    assert r["stato"] == "in_preparazione" and r["celle"] == [] and r["dal"] is None
    assert _chiedi(client)["stato"] == "in_preparazione"
    assert [t for t, _p in lanci] == ["ENI.MI"]


def test_un_solo_processo_alla_volta(client, db, lanci):
    _titolo(db, "ENEL.MI")
    _chiedi(client)
    assert _chiedi(client, simbolo="ENEL.MI")["stato"] == "occupato"
    assert len(lanci) == 1
    # Finito il primo (con il suo risultato), tocca all'altro.
    _scrivi(db, [])
    lanci[0][1].codice = 0
    assert _chiedi(client, simbolo="ENEL.MI")["stato"] == "in_preparazione"
    assert [t for t, _p in lanci] == ["ENI.MI", "ENEL.MI"]


def test_un_fallito_non_riparte_da_solo(client, db, lanci):
    _chiedi(client)
    lanci[0][1].codice = 1
    assert _chiedi(client)["stato"] == "fallito"
    assert _chiedi(client)["stato"] == "fallito"
    assert len(lanci) == 1
    assert db.execute(select(FetchCache)).first() is None, "un fallimento non va in fetch_cache"
    assert _chiedi(client, riprova=1)["stato"] == "in_preparazione"
    assert len(lanci) == 2


def test_uscito_bene_senza_risultato_e_un_fallimento(client, lanci):
    _chiedi(client)
    lanci[0][1].codice = 0
    assert _chiedi(client)["stato"] == "fallito"
    assert len(lanci) == 1


def test_un_processo_appeso_viene_fermato_senza_che_nessuno_chieda(client, lanci, monkeypatch):
    monkeypatch.setattr(rs, "TEMPO_MASSIMO_S", 0.05)
    _chiedi(client)
    limite = time.monotonic() + 5
    while not lanci[0][1].ucciso and time.monotonic() < limite:
        time.sleep(0.01)
    assert lanci[0][1].ucciso
    assert _chiedi(client)["stato"] == "fallito"


def test_una_riprova_trovata_occupata_non_si_perde(client, db, lanci):
    _titolo(db, "ENEL.MI")
    _chiedi(client)
    lanci[0][1].codice = 1
    assert _chiedi(client)["stato"] == "fallito"
    assert _chiedi(client, simbolo="ENEL.MI")["stato"] == "in_preparazione"
    assert _chiedi(client, riprova=1)["stato"] == "occupato"
    _scrivi(db, [], ticker="ENEL.MI")
    lanci[1][1].codice = 0
    assert _chiedi(client)["stato"] == "in_preparazione"


def test_due_richieste_insieme_lanciano_un_solo_processo(monkeypatch):
    fatti: list[str] = []

    def lento(ticker: str) -> Finto:
        time.sleep(0.2)
        fatti.append(ticker)
        return Finto()

    monkeypatch.setattr(rs, "_lancia", lento)
    monkeypatch.setattr(rs, "leggi", lambda db, ticker: None)
    via = threading.Barrier(2)
    stati: list[str] = []

    def chiedi(ticker: str) -> None:
        via.wait()
        stati.append(rs._stato(None, ticker, puo_avviare=True, riprova=False)[0])

    fili = [threading.Thread(target=chiedi, args=(t,)) for t in ("AAA", "BBB")]
    for f in fili:
        f.start()
    for f in fili:
        f.join(timeout=10)
    assert len(fatti) == 1 and sorted(stati) == ["in_preparazione", "occupato"]


def test_il_processo_si_lancia_a_priorita_bassa(monkeypatch):
    chiamate: list[tuple] = []
    monkeypatch.setattr(rs.subprocess, "Popen", lambda args, **kw: chiamate.append((args, kw)))
    monkeypatch.setattr(rs.subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0x4000, raising=False)
    rs._lancia("ENI.MI")
    args, kw = chiamate[0]
    assert args[1:] == ["-m", "app.scripts.replay_segnali_titolo", "ENI.MI"]
    assert kw["creationflags"] == 0x4000 and str(rs._APP.parent) in kw["env"]["PYTHONPATH"]
    # Su Linux la priorita' la abbassa il figlio, quando e' eseguito come modulo.
    principale = Path(script.__file__).read_text(encoding="utf-8").split('if __name__ == "__main__":')[1]
    assert "_abbassa_priorita()" in principale


def test_il_picco_di_memoria_e_quello_del_processo(tmp_path):
    stato = tmp_path / "status"
    stato.write_text("Name:\tpython\nVmPeak:\t999999 kB\nVmHWM:\t204800 kB\n")
    assert script._picco_mib(stato) == 200.0
    assert script._picco_mib(tmp_path / "non_esiste") is None


def test_un_parametro_dei_segnali_cambia_l_impronta(monkeypatch):
    prima = rs.impronta()
    monkeypatch.setattr(settings, "signal_trend_maturity_weight", settings.signal_trend_maturity_weight + 1)
    assert rs.impronta() != prima


def test_un_lancio_che_non_parte_e_un_fallimento(client, monkeypatch):
    def rotto(ticker):
        raise OSError("niente memoria")

    monkeypatch.setattr(rs, "_lancia", rotto)
    assert _chiedi(client)["stato"] == "fallito"


@pytest.mark.parametrize("cambio", [{"versione": "vecchia"}, {"impronta": "altra"}])
def test_si_ricalcola_se_cambiano_le_regole_o_i_sorgenti(client, db, lanci, cambio):
    _scrivi(db, [], **cambio)
    assert _chiedi(client)["stato"] == "in_preparazione"
    assert len(lanci) == 1


def test_si_ricalcola_dopo_trenta_giorni(client, db, lanci):
    _scrivi(db, [])
    assert _chiedi(client)["stato"] == "pronto"
    riga = db.execute(select(FetchCache)).scalar_one()
    riga.fetched_at = datetime.now(UTC) - timedelta(days=31)
    db.commit()
    assert _chiedi(client)["stato"] == "in_preparazione"


def test_l_impronta_cambia_coi_sorgenti(tmp_path):
    (tmp_path / "a.py").write_bytes(b"x = 1\n")
    prima = rs._impronta_di([tmp_path / "a.py"], tmp_path)
    assert prima == rs._impronta_di([tmp_path / "a.py"], tmp_path)
    (tmp_path / "a.py").write_bytes(b"x = 2\n")
    assert rs._impronta_di([tmp_path / "a.py"], tmp_path) != prima


def test_l_impronta_guarda_i_detector_e_il_replay():
    nomi = {p.name for p in rs._sorgenti()}
    assert {"trend_pullback.py", "signal_scan_service.py", "replay_segnali_service.py",
            "rsi.py", "signal_calibration.json"} <= nomi


# ── Numeri ──────────────────────────────────────────────────────────────────

def test_base_dai_soli_giorni_rigiocati_e_casi_del_verso_chiesto(client, db, lanci):
    al = N - 11
    _scrivi(db, [("trend_pullback", "bull", N0), ("trend_pullback", "bull", N0 + 40),
                 ("trend_pullback", "bear", N0 + 50), ("sr_flip", "bull", N0 + 60),
                 ("trend_pullback", "bull", al)], al=al)
    r = _chiedi(client)
    assert r["stato"] == "pronto" and lanci == []
    assert (r["dal"], r["al"]) == (GIORNI[N0 - 1].isoformat(), GIORNI[al].isoformat())
    assert r["calcolato_il"]
    celle = {c["orizzonte"]: c for c in r["celle"]}
    assert sorted(celle) == [1, 5, 21, 63]
    rigiocati = al - (N0 - 1) + 1
    for h, c in celle.items():
        # Partenze da `dal` ad `al`, con l'uscita dentro la serie.
        assert c["base"]["casi"] == min(rigiocati, N - h - (N0 - 1)), h
    # La chiusura di ogni giorno sale: l'esito del caso e' quello del suo giorno.
    chiusure = [100.0 + i + (3.0 if i % 7 == 0 else 0.0) for i in range(N)]
    attesi = [chiusure[i + 1] / chiusure[i] - 1 for i in (N0, N0 + 40, al)]
    assert celle[1]["condizione"]["casi"] == 3
    assert celle[1]["condizione"]["media"] == pytest.approx(sum(attesi) / 3)
    assert celle[1]["differenza"] == pytest.approx(sum(attesi) / 3 - celle[1]["base"]["media"])
    # A 63 sedute l'ultimo caso non ha ancora un esito.
    assert celle[63]["condizione"]["casi"] == 2


def test_il_verdetto_sta_solo_sull_orizzonte_proprio(client, db, lanci):
    _scrivi(db, [("trend_pullback", "bull", N0 + k) for k in range(0, 60, 6)])
    r = _chiedi(client)
    proprio = r["orizzonte_proprio"]
    con = [c["orizzonte"] for c in r["celle"] if c["verdetto"] is not None]
    assert proprio in (5, 21, 63) and con == [proprio]


def test_una_emissione_su_una_barra_tolta_non_sposta_le_altre(client, db, lanci):
    _scrivi(db, [("trend_pullback", "bull", N0 + 10), ("trend_pullback", "bull", N0 + 20)])
    barra = db.execute(select(OhlcvDaily).where(OhlcvDaily.date == GIORNI[N0 + 10])).scalar_one()
    db.delete(barra)
    db.commit()
    c = next(c for c in _chiedi(client)["celle"] if c["orizzonte"] == 1)
    assert c["condizione"]["casi"] == 1


# ── Rifiuti, token di sola lettura, tentativi ───────────────────────────────

def test_un_simbolo_che_non_e_un_titolo_e_404(client, lanci):
    assert client.get(ROTTA, params={**Q, "simbolo": "^GSPC"}).status_code == 404
    assert lanci == []


@pytest.mark.parametrize("detector,parola", [
    ("pead", "fondamentali"), ("analyst_momentum", "fondamentali"),
    ("insider_buy", "fondamentali"), ("adx_confirmation", "non emette"),
])
def test_i_detector_che_non_si_possono_rigiocare_sono_422(client, lanci, detector, parola):
    r = client.get(ROTTA, params={**Q, "detector": detector})
    assert r.status_code == 422 and parola in r.json()["detail"]
    assert lanci == []


def test_una_storia_troppo_corta_e_422(client, db, lanci):
    _titolo(db, "NUOVO", barre=N0 - 1)
    r = client.get(ROTTA, params={**Q, "simbolo": "NUOVO"})
    assert r.status_code == 422 and str(N0) in r.json()["detail"]
    assert lanci == []


def test_il_verso_e_obbligatorio(client, lanci):
    assert client.get(ROTTA, params={k: v for k, v in Q.items() if k != "tono"}).status_code == 422


def test_il_token_di_sola_lettura_non_avvia_calcoli(client, db, lanci):
    bearer = {"Authorization": "Bearer qualunque"}
    r = client.get(ROTTA, params={**Q, "riprova": 1}, headers=bearer)
    assert r.json()["stato"] == "non_calcolato" and lanci == []
    _scrivi(db, [])
    assert client.get(ROTTA, params=Q, headers=bearer).json()["stato"] == "pronto"
    assert _tentativi(db) == 0


def test_il_tentativo_si_registra_solo_a_pronto(client, db, lanci):
    _chiedi(client)
    assert _tentativi(db) == 0
    _scrivi(db, [])
    lanci[0][1].codice = 0
    assert _chiedi(client)["stato"] == "pronto"
    assert _tentativi(db) == 1
    # La stessa domanda sui segnali emessi (FA-202) non e' una seconda variante.
    assert client.get("/api/studio/dopo_segnale", params=Q).status_code == 200
    assert sts.varianti(db, "ENI.MI", "dopo_segnale") == 1


# ── Il processo vero ────────────────────────────────────────────────────────

def test_lo_script_calcola_e_scrive(db, monkeypatch):
    _titolo(db, barre=N0 + 2)
    monkeypatch.setattr(script, "SessionLocal", lambda: Session(db.get_bind()))
    monkeypatch.setattr(rs, "replay", lambda ohlcv: [Emissione("sr_flip", "bull", GIORNI[N0])])
    assert script.main(["eni.mi"]) == 0
    dati, _quando = rs.leggi(db, "ENI.MI")
    assert dati["emissioni"] == [["sr_flip", "bull", GIORNI[N0].isoformat()]]
    assert (dati["dal"], dati["al"]) == (GIORNI[N0 - 1].isoformat(), GIORNI[N0 + 1].isoformat())


def test_lo_script_esce_con_1_se_non_si_puo_calcolare(db, monkeypatch):
    _titolo(db, barre=10)
    monkeypatch.setattr(script, "SessionLocal", lambda: Session(db.get_bind()))
    assert script.main(["ENI.MI"]) == 1
    assert script.main(["IGNOTO"]) == 1
    assert rs.leggi(db, "ENI.MI") is None


def test_la_priorita_si_abbassa(monkeypatch):
    chiesti: list[int] = []
    monkeypatch.setattr(script.os, "nice", chiesti.append, raising=False)
    script._abbassa_priorita()
    assert chiesti == [10]


def test_il_processo_lanciato_davvero_arriva_in_fondo(tmp_path, monkeypatch):
    """Senza finti: `python -m` trova il modulo, apre il database dell'ambiente
    e lascia il risultato dove lo legge la rotta."""
    url = f"sqlite:///{(tmp_path / 'figlio.db').as_posix()}"
    motore = create_engine(url)
    Base.metadata.create_all(motore)
    with Session(motore) as db:
        _titolo(db, barre=N0 + 3)
    monkeypatch.setenv("DATABASE_URL", url)
    figlio = rs._lancia("ENI.MI")
    try:
        assert isinstance(figlio, subprocess.Popen)
        assert figlio.wait(timeout=180) == 0
    finally:
        figlio.kill()
    with Session(motore) as db:
        dati, _quando = rs.leggi(db, "ENI.MI")
    assert dati["al"] == GIORNI[N0 + 2].isoformat()
    json.dumps(dati)
    assert settings.database_url != url, "il database dei test non si tocca"
    motore.dispose()
