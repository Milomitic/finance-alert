"""La storia lunga delle trimestrali (FA-204): lettura da yfinance e tabella.

Proprietario unico, usato dallo script di riempimento e dal job delle
trimestrali imminenti. La cache dei fondamentali ne tiene ~20; qui ci stanno
quelle che la fonte conserva, con la stima CHE CONSERVA.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from loguru import logger
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import RateLimitError, UpstreamError, UpstreamTimeout
from app.models import TrimestraleStorica
from app.services import yfinance_health
from app.services._retry import with_backoff
from app.services.stock_fundamentals_service import (
    _normalize_yf_error,
    _safe_float,
    _throttle_upstream_fetch,
)

#: Il massimo che yfinance serve in una richiesta.
_LIMITE = 100


@dataclass(frozen=True)
class Riga:
    data: date
    stima: float | None
    riportato: float | None
    sorpresa_pct: float | None


@with_backoff(retries=3, base_delay=2.0, max_delay=30.0, on=(UpstreamTimeout, RateLimitError))
def _scarica(simbolo: str):
    import yfinance as yf  # noqa: PLC0415
    from yfinance.data import YfData  # noqa: PLC0415

    _throttle_upstream_fetch()
    # ⚠️ Questa pagina yfinance la tiene in una lru_cache di processo, SENZA
    # scadenza: il job rileggerebbe per ore quella di prima dell'uscita.
    YfData.cache_get.cache_clear()
    try:
        tabella = yf.Ticker(simbolo).get_earnings_dates(limit=_LIMITE)
    except Exception as exc:  # noqa: BLE001
        if yfinance_health.is_rate_limit_error(exc):
            yfinance_health.record_failure(f"trimestrali storiche {simbolo}: {exc}")
        raise _normalize_yf_error(exc) from exc
    # La fonte ha risposto: chi ha avuto la prova dopo la pausa deve dirlo.
    yfinance_health.record_success()
    return tabella


def leggi(simbolo: str) -> list[Riga]:
    """Le trimestrali USCITE (con un EPS riportato), dalla piu' vecchia, una per
    giorno. Vuota se la fonte non ne ha (un ETF, un indice)."""
    # L'interruttore e' quello delle quote: aperto, non si insiste.
    if yfinance_health.is_open():
        raise RateLimitError("interruttore yfinance aperto", source="yfinance", op="trimestrali")
    tabella = _scarica(simbolo)
    if tabella is None or tabella.empty:
        return []
    per_giorno: dict[date, Riga] = {}
    for istante, r in tabella.sort_index().iterrows():
        riportato = _safe_float(r.get("Reported EPS"))
        if riportato is None:
            continue
        g = istante.date()
        stima, sorpresa = _safe_float(r.get("EPS Estimate")), _safe_float(r.get("Surprise(%)"))
        # La fonte a volte ripete un giorno con una riga piu' povera.
        prima = per_giorno.get(g)
        if prima is not None:
            stima = prima.stima if stima is None else stima
            sorpresa = prima.sorpresa_pct if sorpresa is None else sorpresa
        per_giorno[g] = Riga(g, stima, riportato, sorpresa)
    return [per_giorno[g] for g in sorted(per_giorno)]


def salva(db: Session, simbolo: str, righe: list[Riga], *, apply: bool) -> tuple[int, int]:
    """(nuove, corrette). Con `apply=False` conta e non scrive. Una riga che la
    fonte non serve piu' resta: non si cancella storia."""
    presenti = {r.data: r for r in db.execute(
        select(TrimestraleStorica).where(TrimestraleStorica.simbolo == simbolo)).scalars()}
    nuove = corrette = 0
    for r in righe:
        vecchia = presenti.get(r.data)
        if vecchia is None:
            nuove += 1
            if apply:
                db.add(TrimestraleStorica(simbolo=simbolo, data=r.data, stima=r.stima,
                                          riportato=r.riportato, sorpresa_pct=r.sorpresa_pct))
            continue
        # Un vuoto della fonte non cancella un valore gia' noto.
        cambi = {campo: v for campo in ("stima", "riportato", "sorpresa_pct")
                 if (v := getattr(r, campo)) is not None and v != getattr(vecchia, campo)}
        if cambi:
            corrette += 1
            if apply:
                for campo, v in cambi.items():
                    setattr(vecchia, campo, v)
    # A secco si chiude comunque: la transazione non resta aperta durante la rete.
    if apply:
        db.commit()
    else:
        db.rollback()
    return nuove, corrette


def aggiorna_presenti(db: Session, simboli: list[str]) -> int:
    """Aggiorna SOLO i titoli che hanno gia' righe: aggiungerne uno qui gli
    darebbe poche trimestrali dove la cache ne ha venti. Rende quanti ha letto."""
    con_righe = sorted(db.execute(
        select(TrimestraleStorica.simbolo).where(TrimestraleStorica.simbolo.in_(simboli)).distinct()
    ).scalars())
    db.rollback()
    fatti = 0
    for simbolo in con_righe:
        try:
            salva(db, simbolo, leggi(simbolo), apply=True)
            fatti += 1
        except RateLimitError as e:
            logger.warning(f"upstream {e.source}.{e.op} failed: trimestrali storiche {simbolo}: {e}; mi fermo")
            break
        except UpstreamError as e:
            logger.warning(f"upstream {e.source}.{e.op} failed: trimestrali storiche {simbolo}: {e}")
    return fatti
