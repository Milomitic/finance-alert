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
from pathlib import Path

from loguru import logger

from app.core.db import SessionLocal
from app.services import replay_segnali_service as rs


def _abbassa_priorita() -> None:
    """Il nodo ha poca CPU e il sito viene prima. Su Windows la priorita' la da'
    chi lancia."""
    if hasattr(os, "nice"):
        os.nice(10)


def _picco_mib(stato: Path = Path("/proc/self/status")) -> float | None:
    """Il massimo di memoria residente del processo; None dove non si misura.

    ⚠️ Non `getrusage().ru_maxrss`: su Linux sopravvive a `exec`, quindi
    riporterebbe il picco del processo web che ha lanciato questo."""
    try:
        righe = stato.read_text().splitlines()
    except OSError:
        return None
    return next((int(r.split()[1]) / 1024 for r in righe if r.startswith("VmHWM:")), None)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("ticker")
    ticker = ap.parse_args(argv).ticker.strip().upper()
    inizio = time.monotonic()
    try:
        with SessionLocal() as db:
            quante = rs.calcola_e_salva(db, ticker)
    except rs.NonRigiocabile as e:
        logger.warning(f"[replay_segnali] {ticker}: {e}")
        return 1
    picco = _picco_mib()
    logger.info(f"[replay_segnali] {ticker}: {quante} emissioni in {time.monotonic() - inizio:.0f} s"
                + (f", picco {picco:.0f} MiB" if picco is not None else ""))
    return 0


if __name__ == "__main__":
    _abbassa_priorita()
    sys.exit(main())
