"""FA-208: i detector di oggi sulla storia di UN titolo, in un processo a parte.

Lo lancia la pagina Studio (`replay_segnali_service._lancia`); a mano:

    python -m app.scripts.replay_segnali_titolo ENI.MI

Scrive la sola riga `replay_segnali` di `fetch_cache`. Esce con 1 se non ha
potuto calcolare. Tempo e picco di memoria vanno nel log.
"""
from __future__ import annotations

import argparse
import os
import sys
import time

from loguru import logger

from app.core.db import SessionLocal
from app.services import replay_segnali_service as rs


def _abbassa_priorita() -> None:
    """Il nodo ha poca CPU e il sito viene prima. Su Windows la priorita' la da'
    chi lancia."""
    if hasattr(os, "nice"):
        os.nice(10)


def _picco_mib() -> float | None:
    """Il massimo di memoria residente del processo; None dove non si misura."""
    try:
        import resource  # noqa: PLC0415 - solo Unix
    except ImportError:
        return None
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024  # KiB su Linux


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("ticker")
    ticker = ap.parse_args(argv).ticker.strip().upper()
    inizio = time.monotonic()
    try:
        with SessionLocal() as db:
            quante = rs.calcola_e_salva(db, ticker)
    except ValueError as e:
        logger.warning(f"[replay_segnali] {ticker}: {e}")
        return 1
    picco = _picco_mib()
    logger.info(f"[replay_segnali] {ticker}: {quante} emissioni in {time.monotonic() - inizio:.0f} s"
                + (f", picco {picco:.0f} MiB" if picco is not None else ""))
    return 0


if __name__ == "__main__":
    _abbassa_priorita()
    sys.exit(main())
