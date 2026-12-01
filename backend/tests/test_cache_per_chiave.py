"""La cache per chiave delle richieste pesanti della home (2026-12-01)."""
from __future__ import annotations

import threading
import time

from app.core.cache_fresca import CachePerChiave


def test_dentro_l_eta_serve_la_stessa_risposta_per_chiave():
    c: CachePerChiave[int] = CachePerChiave("t", 60, attiva=True)
    chiamate: list[str] = []

    def calcola(k):
        def f():
            chiamate.append(k)
            return len(chiamate)
        return f

    assert c.leggi("a", calcola("a")) == 1
    assert c.leggi("a", calcola("a")) == 1          # dalla memoria
    assert c.leggi("b", calcola("b")) == 2          # chiave diversa, calcolo nuovo
    assert chiamate == ["a", "b"]
    c.svuota()
    assert c.leggi("a", calcola("a")) == 3


def test_oltre_l_eta_ricalcola(monkeypatch):
    c: CachePerChiave[int] = CachePerChiave("t", 10, attiva=True)
    adesso = [1000.0]
    monkeypatch.setattr(time, "monotonic", lambda: adesso[0])
    n = iter(range(100))
    assert c.leggi("a", lambda: next(n)) == 0
    adesso[0] += 9
    assert c.leggi("a", lambda: next(n)) == 0
    adesso[0] += 2
    assert c.leggi("a", lambda: next(n)) == 1


def test_spenta_calcola_sempre():
    c: CachePerChiave[int] = CachePerChiave("t", 60, attiva=False)
    n = iter(range(100))
    assert [c.leggi("a", lambda: next(n)) for _ in range(3)] == [0, 1, 2]
    # E sotto pytest, senza `attiva`, e' spenta: nessun valore fra un test e l'altro.
    assert CachePerChiave("t", 60).accesa() is False


def test_richieste_uguali_in_contemporanea_calcolano_una_volta():
    c: CachePerChiave[int] = CachePerChiave("t", 60, attiva=True)
    via = threading.Event()
    calcoli = []

    def lento():
        calcoli.append(1)
        via.wait(2)
        return 42

    risultati: list[int] = []
    fili = [threading.Thread(target=lambda: risultati.append(c.leggi("k", lento))) for _ in range(5)]
    for f in fili:
        f.start()
    time.sleep(0.05)
    via.set()
    for f in fili:
        f.join(3)
    assert risultati == [42] * 5 and len(calcoli) == 1


def test_il_tetto_toglie_la_voce_piu_vecchia(monkeypatch):
    c: CachePerChiave[str] = CachePerChiave("t", 60, max_voci=2, attiva=True)
    adesso = [0.0]
    monkeypatch.setattr(time, "monotonic", lambda: adesso[0])
    for k in ("a", "b", "c"):
        adesso[0] += 1
        c.leggi(k, lambda k=k: k)
    assert set(c._voci) == {"b", "c"}
