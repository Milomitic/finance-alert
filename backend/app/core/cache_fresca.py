"""Una risposta sempre pronta: serve l'ultima e la rinfresca dietro (FA-179, fase B).

Il riepilogo della home a freddo impiegava 6,3 s e il paniere dei mercati
1,7 s, e «a freddo» capitava dopo ogni rilascio e dopo un periodo senza
traffico. Con questa cache:

- entro l'eta' massima la risposta esce dalla memoria;
- oltre, esce comunque SUBITO quella che c'e' e un solo thread la ricalcola;
- la prima richiesta in assoluto calcola sul posto (non c'e' niente da
  servire), ma il riscaldamento all'avvio e il job periodico la anticipano.

⚠️ Mai un thread durante i test: un thread lanciato da una richiesta
sopravvive al test e usa la sessione del test successivo (il segfault di
SQLite annotato in CLAUDE.md). Sotto pytest la cache calcola sempre sul
posto e non conserva niente fra una chiamata e l'altra, a meno che il test
non la accenda esplicitamente.
"""
from __future__ import annotations

import os
import threading
import time
from collections.abc import Callable
from typing import Generic, TypeVar

from loguru import logger

T = TypeVar("T")


def _in_test() -> bool:
    return bool(os.environ.get("PYTEST_CURRENT_TEST"))


class CacheFresca(Generic[T]):
    def __init__(
        self, nome: str, eta_massima_s: float, calcola: Callable[[], T], *,
        attiva: bool | None = None, eta_limite_s: float | None = None,
    ):
        self.nome = nome
        self.eta_massima_s = eta_massima_s
        # Oltre questa eta' il vecchio NON si serve: si ricalcola sul posto.
        # Senza, una voce rimasta in memoria per ore uscirebbe una volta come
        # se fosse fresca (FA-181).
        self.eta_limite_s = eta_limite_s
        self._calcola = calcola
        self._attiva = attiva
        self._valore: T | None = None
        self._quando = 0.0
        self._lock = threading.Lock()
        self._in_corso = False

    def accesa(self) -> bool:
        return self._attiva if self._attiva is not None else not _in_test()

    def eta_s(self) -> float | None:
        return None if self._valore is None else time.monotonic() - self._quando

    def rinfresca(self) -> T:
        """Ricalcola sul posto e conserva. Per il job e il riscaldamento."""
        valore = self._calcola()
        with self._lock:
            self._valore, self._quando = valore, time.monotonic()
        return valore

    def _rinfresca_dietro(self) -> None:
        try:
            self.rinfresca()
        except Exception as e:  # noqa: BLE001
            # Resta servito il valore di prima: meglio vecchio di un errore.
            logger.warning(f"[cache {self.nome}] ricalcolo fallito: {e}")
        finally:
            with self._lock:
                self._in_corso = False

    def leggi(self) -> T:
        if not self.accesa():
            return self._calcola()
        with self._lock:
            valore, quando = self._valore, self._quando
            if (
                valore is not None and self.eta_limite_s is not None
                and time.monotonic() - quando > self.eta_limite_s
            ):
                valore = None
            scaduta = valore is not None and time.monotonic() - quando > self.eta_massima_s
            parti = scaduta and not self._in_corso
            if parti:
                self._in_corso = True
        if valore is None:
            return self.rinfresca()
        if parti:
            threading.Thread(target=self._rinfresca_dietro, name=f"cache-{self.nome}", daemon=True).start()
        return valore

    def svuota(self) -> None:
        with self._lock:
            self._valore, self._quando = None, 0.0


class CachePerChiave(Generic[T]):
    """Una risposta per chiave (i parametri della richiesta), tenuta per
    `eta_s` secondi (2026-12-01).

    Perche': dopo il login la home manda una trentina di richieste insieme, e
    Python ne esegue una per volta. Misurato nel pod a cache calde, otto
    richieste pesanti costavano 2,3 dei 2,9 s di CPU della raffica; le quattro
    critiche, da 8-21 ms da sole, ne impiegavano 700-1.400 in coda dietro di
    loro. Dati che cambiano una volta al trimestre (13F) o ogni qualche
    minuto (calendario) non hanno bisogno di essere ricalcolati a ogni
    apertura.

    Senza thread: oltre l'eta' si ricalcola sul posto, e un lock per chiave fa
    si' che richieste uguali in contemporanea calcolino una volta sola. Come
    `CacheFresca`, spenta sotto pytest salvo `attiva=True`.
    """

    def __init__(self, nome: str, eta_s: float, *, max_voci: int = 64, attiva: bool | None = None):
        self.nome = nome
        self.eta_s = eta_s
        self.max_voci = max_voci
        self._attiva = attiva
        self._voci: dict[object, tuple[float, T]] = {}
        self._lock = threading.Lock()
        self._lock_chiave: dict[object, threading.Lock] = {}

    def accesa(self) -> bool:
        return self._attiva if self._attiva is not None else not _in_test()

    def _fresca(self, chiave: object) -> tuple[bool, T | None]:
        voce = self._voci.get(chiave)
        if voce is not None and time.monotonic() - voce[0] <= self.eta_s:
            return True, voce[1]
        return False, None

    def leggi(self, chiave: object, calcola: Callable[[], T]) -> T:
        if not self.accesa():
            return calcola()
        with self._lock:
            ok, valore = self._fresca(chiave)
            if ok:
                return valore  # type: ignore[return-value]
            lock = self._lock_chiave.setdefault(chiave, threading.Lock())
        with lock:
            with self._lock:
                ok, valore = self._fresca(chiave)
            if ok:
                return valore  # type: ignore[return-value]
            valore = calcola()
            with self._lock:
                if len(self._voci) >= self.max_voci and chiave not in self._voci:
                    # Via la piu' vecchia: i parametri vengono dal client.
                    self._voci.pop(min(self._voci, key=lambda k: self._voci[k][0]), None)
                self._voci[chiave] = (time.monotonic(), valore)
            return valore

    def svuota(self) -> None:
        with self._lock:
            self._voci.clear()
