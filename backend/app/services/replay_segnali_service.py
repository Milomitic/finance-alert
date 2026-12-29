"""I detector di OGGI applicati alla storia di un titolo (FA-208).

Giorno per giorno, sulla stessa finestra della scansione, con le SUE regole
(`signal_scan_service`): qui si emula solo lo stato che la scansione tiene sugli
alert salvati, cioe' quale alert precede, la sua barra e la sua prima emissione.
`tests/test_replay_segnali.py` lo tiene allineato a `evaluate_signals`.

Non entra in nessuna misura del motore: l'unica scrittura e' la sua riga di
`fetch_cache`. ⚠️ Nessuno ha visto
questi segnali allora, e le regole sono state scelte guardando anche questa
storia: chi li mostra lo deve dire.

Differenze volute dalla scansione viva: niente rilevatori sui fondamentali (senza
`db` non hanno ingressi), e la finestra di recenza e' quella di una scansione al
giorno (`signal_max_age_days`, mai allargata da un'interruzione).
"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import threading
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from functools import lru_cache
from pathlib import Path

import pandas as pd
from loguru import logger
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.provenance import EMISSION_RULES_VERSION
from app.models import Stock
from app.services import fetch_cache_store
from app.services import studio_service as ss
from app.services.esiti_orizzonti_service import ORIZZONTI
from app.services.scan_service import _load_ohlcv
from app.services.signal_drift_service import _horizon_days
from app.signals import signal_scan_service as scan
from app.signals.context import build_context
from app.signals.negoziazione import motivo_non_negoziato

#: Vogliono `db` e `stock`, e i loro ingressi non hanno storia puntuale.
SU_FONDAMENTALI = frozenset({"pead", "analyst_momentum", "insider_buy"})
#: Dopo questa eta' si ricalcola, anche a regole e sorgenti invariati.
DURATA_S = 30 * 86_400
#: Un processo appeso terrebbe occupato l'unico posto per sempre.
TEMPO_MASSIMO_S = 30 * 60
#: Ben oltre i dieci anni che il catalogo tiene.
_BARRE_MASSIME = 20_000


@dataclass(frozen=True)
class Emissione:
    detector: str
    tono: str
    #: Il giorno in cui il segnale sarebbe comparso, non la barra del segnale.
    giorno: date


@dataclass
class _Alert:
    """Di un alert, solo cio' che decide i successivi."""

    tono: str
    barra: date | None
    nato: date
    rivisto: int  # l'ordine dell'ultima revisione (`triggered_at`)


def _precedente(alerts: list[_Alert]) -> _Alert | None:
    """Quello che la scansione rilegge: barra piu' recente (senza barra per
    ultimi), poi l'ultimo rivisto."""
    return max(alerts, key=lambda a: (a.barra is not None, a.barra or date.min, a.rivisto),
               default=None)


def replay(ohlcv: pd.DataFrame) -> list[Emissione]:
    """Le emissioni, dalla `BARRE_FINESTRA`-esima barra in poi. `ohlcv` ha le
    colonne della scansione, in ordine di data."""
    alerts: dict[str, list[_Alert]] = {}
    out: list[Emissione] = []
    ordine = 0
    for fine in range(scan.BARRE_FINESTRA, len(ohlcv) + 1):
        finestra = ohlcv.iloc[fine - scan.BARRE_FINESTRA:fine].reset_index(drop=True)
        oggi = date.fromisoformat(str(finestra["date"].iloc[-1])[:10])
        ctx = build_context(finestra)
        atr = float(ctx.atr) if (ctx.atr is not None and ctx.atr == ctx.atr) else None
        if motivo_non_negoziato(atr=atr, prezzo=float(finestra["close"].iloc[-1]),
                                volumi=finestra["volume"].tolist()) is not None:
            continue
        idx = {str(d)[:10]: i for i, d in enumerate(finestra["date"])}
        for m in scan.detect_signals_and_setups(finestra, ctx=ctx)[0]:
            if m.name in scan.NON_EMESSI:
                continue
            barra = scan._to_date(m.signal_date)
            if not (scan.passa_forza(m) and scan.passa_trend(m, ctx.trend_sign)
                    and scan.passa_follow(m, finestra, idx)
                    and scan.e_recente(m.name, barra, oggi, idx, len(finestra),
                                       settings.signal_max_age_days)):
                continue
            ordine += 1
            stessi = alerts.setdefault(m.name, [])
            prima = _precedente(stessi)
            if (prima is not None and prima.tono == m.tone
                    and scan._within_cooldown(prima.barra, barra)):
                if not scan._orizzonte_concluso(m.name, prima.barra, idx):
                    # Stesso episodio: si aggiorna, o la catena e' finita.
                    if not scan.catena_scaduta(prima.nato, barra):
                        prima.barra, prima.rivisto = barra, ordine
                    continue
                if prima.barra == barra:
                    continue  # evento concluso, riletto
            stessi.append(_Alert(tono=m.tone, barra=barra, nato=oggi, rivisto=ordine))
            out.append(Emissione(m.name, m.tone, oggi))
    return out


# ── Il calcolo per intero, la cache ─────────────────────────────────────────

_APP = Path(__file__).resolve().parents[1]


def _sorgenti() -> list[Path]:
    """Cio' che puo' cambiare il risultato: detector e cancelli, indicatori,
    calibrazione (entra nella Forza) e il replay stesso."""
    return sorted([*(_APP / "signals").rglob("*.py"), *(_APP / "indicators").rglob("*.py"),
                   _APP / "data" / "signal_calibration.json", Path(__file__).resolve()])


def _impronta_di(file: Iterable[Path], radice: Path) -> str:
    h = hashlib.sha256()
    for f in file:
        h.update(f.relative_to(radice).as_posix().encode())
        h.update(f.read_bytes())
    return h.hexdigest()[:16]


@lru_cache(maxsize=1)
def _impronta_dei_sorgenti() -> str:
    return _impronta_di(_sorgenti(), _APP)


def _parametri() -> str:
    """I parametri `signal_*` entrano nella Forza e nei cancelli, e si cambiano
    anche da variabile d'ambiente."""
    return json.dumps({k: getattr(settings, k) for k in sorted(type(settings).model_fields)
                       if k.startswith("signal_")}, default=str)


def impronta() -> str:
    """`EMISSION_RULES_VERSION` si cambia a mano e nomina solo i cancelli: una
    correzione a un detector non la tocca."""
    return hashlib.sha256(f"{_impronta_dei_sorgenti()}{_parametri()}".encode()).hexdigest()[:16]


class NonRigiocabile(ValueError):
    """Il titolo non c'e' o la sua storia e' troppo corta."""


def calcola_e_salva(db: Session, ticker: str) -> int:
    """Rigioca tutta la storia del titolo e la mette in `fetch_cache`. Rende
    quante emissioni ha trovato; `NonRigiocabile` se non c'e' niente da rigiocare."""
    stock = db.scalars(select(Stock).where(Stock.ticker == ticker).limit(1)).first()
    if stock is None:
        raise NonRigiocabile(f"{ticker} non e' un titolo del catalogo")
    ohlcv = _load_ohlcv(db, stock.id, limit=_BARRE_MASSIME)
    # La transazione di lettura non resta aperta per i minuti del calcolo.
    db.rollback()
    if ohlcv is None or len(ohlcv) < scan.BARRE_FINESTRA:
        raise NonRigiocabile(f"{ticker} ha meno di {scan.BARRE_FINESTRA} barre")
    emissioni = replay(ohlcv)
    fetch_cache_store.write_replay_segnali(db, ticker, {
        "emissioni": [[e.detector, e.tono, e.giorno.isoformat()] for e in emissioni],
        "dal": str(ohlcv["date"].iloc[scan.BARRE_FINESTRA - 1])[:10],
        "al": str(ohlcv["date"].iloc[-1])[:10],
        "versione": EMISSION_RULES_VERSION,
        "impronta": impronta(),
    })
    return len(emissioni)


def leggi(db: Session, ticker: str) -> tuple[dict, float] | None:
    """Il risultato salvato, se vale ancora: recente, stesse regole, stessi
    sorgenti."""
    riga = fetch_cache_store.read_replay_segnali(db, ticker, DURATA_S)
    if riga is None:
        return None
    dati, quando = riga
    if dati.get("versione") != EMISSION_RULES_VERSION or dati.get("impronta") != impronta():
        return None
    return dati, quando


# ── Un processo a parte, uno alla volta ─────────────────────────────────────


@dataclass
class _InCorso:
    ticker: str
    processo: subprocess.Popen
    #: Lo ferma allo scadere del tempo anche se nessuno chiede piu' niente.
    guardiano: threading.Timer


_blocco = threading.Lock()
_in_corso: _InCorso | None = None
#: Un fallimento resta qui e non in `fetch_cache`: riparte solo se richiesto.
_falliti: set[str] = set()


def azzera() -> None:
    """Dimentica il processo in corso e i falliti (per i test)."""
    global _in_corso
    with _blocco:
        if _in_corso is not None:
            _in_corso.guardiano.cancel()
        _in_corso = None
        _falliti.clear()


def _lancia(ticker: str) -> subprocess.Popen:
    """Un processo e non un thread: il calcolo e' tutto CPU e nel processo web
    terrebbe il GIL per minuti. La cartella di lavoro e' ereditata (l'indirizzo
    SQLite e' relativo); l'uscita anche, quindi il log finisce con quello del pod."""
    ambiente = os.environ.copy()
    percorsi = [str(_APP.parent), ambiente.get("PYTHONPATH")]
    ambiente["PYTHONPATH"] = os.pathsep.join(p for p in percorsi if p)
    return subprocess.Popen(
        [sys.executable, "-m", "app.scripts.replay_segnali_titolo", ticker], env=ambiente,
        creationflags=getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0),
    )


def _raccogli(db: Session) -> None:
    """Libera il posto se il processo e' finito (o lo ha fermato il guardiano)."""
    global _in_corso
    if _in_corso is None:
        return
    codice = _in_corso.processo.poll()
    if codice is None:
        return
    finito, _in_corso = _in_corso, None
    finito.guardiano.cancel()
    if codice != 0 or leggi(db, finito.ticker) is None:
        _falliti.add(finito.ticker)
        logger.warning(f"[replay_segnali] {finito.ticker}: calcolo fallito (uscita {codice})")


def _stato(db: Session, ticker: str, *, puo_avviare: bool,
           riprova: bool) -> tuple[str, tuple[dict, float] | None]:
    global _in_corso
    with _blocco:
        _raccogli(db)
        salvato = leggi(db, ticker)
        if salvato is not None:
            _falliti.discard(ticker)
            return "pronto", salvato
        if _in_corso is not None and _in_corso.ticker == ticker:
            return "in_preparazione", None
        if ticker in _falliti and not (riprova and puo_avviare):
            return "fallito", None
        if not puo_avviare:
            return "non_calcolato", None
        if _in_corso is not None:
            # La riprova resta chiesta: partira' appena il posto si libera.
            _falliti.discard(ticker)
            return "occupato", None
        try:
            processo = _lancia(ticker)
        except OSError as e:
            _falliti.add(ticker)
            logger.warning(f"[replay_segnali] {ticker}: il processo non parte: {e}")
            return "fallito", None
        _falliti.discard(ticker)
        guardiano = threading.Timer(TEMPO_MASSIMO_S, processo.kill)
        guardiano.daemon = True
        guardiano.start()
        _in_corso = _InCorso(ticker, processo, guardiano)
        return "in_preparazione", None


# ── La risposta ─────────────────────────────────────────────────────────────


def _celle(serie: ss.Serie, dati: dict, detector: str, tono: str, proprio: int) -> list[dict]:
    dal, al = date.fromisoformat(dati["dal"]), date.fromisoformat(dati["al"])
    # La base sono i soli giorni rigiocati: con tutta la storia entrerebbero
    # giorni che non possono avere casi.
    partenze = [i for i, g in enumerate(serie.date) if dal <= g <= al]
    # Per data e non per indice: una riparazione puo' togliere o aggiungere barre.
    posto = {g.isoformat(): i for i, g in enumerate(serie.date)}
    casi = sorted(posto[g] for d, t, g in dati["emissioni"]
                  if d == detector and t == tono and g in posto)
    n = len(serie.date)
    out = []
    for h in ORIZZONTI:
        m = ss.confronto_casi(serie.chiusure, serie.date, h,
                              [t for t in partenze if t + h < n], [t for t in casi if t + h < n])
        out.append({"orizzonte": h, "condizione": m["condizione"], "base": m["base"],
                    "differenza": m["differenza"],
                    "intervallo_differenza": m["intervallo_differenza"],
                    "verdetto": m["verdetto"] if h == proprio else None})
    return out


def storia_segnali(db: Session, ticker: str, serie: ss.Serie, *, detector: str, tono: str,
                   puo_avviare: bool, riprova: bool = False) -> dict:
    """La risposta di `StoriaSegnaliOut`. Puo' avviare il calcolo, mai se
    `puo_avviare` e' falso."""
    stato, salvato = _stato(db, ticker, puo_avviare=puo_avviare, riprova=riprova)
    proprio = _horizon_days(detector)
    out = {"simbolo": ticker, "detector": detector, "tono": tono, "stato": stato,
           "orizzonte_proprio": proprio, "dal": None, "al": None, "calcolato_il": None, "celle": []}
    if salvato is not None:
        dati, quando = salvato
        out.update(dal=dati["dal"], al=dati["al"],
                   calcolato_il=datetime.fromtimestamp(quando, UTC).isoformat(),
                   celle=_celle(serie, dati, detector, tono, proprio))
    return out
