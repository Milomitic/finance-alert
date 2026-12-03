"""APScheduler job: ogni notte, le serie macro di STATO (VIX, curva, Baa).

Lo Studio filtra i casi per contesto (VIX alto o basso, curva invertita o
positiva) leggendo `VIXCLS` e `T10Y2Y`, che `refresh_fred` non tocca di
proposito: non sono rilasci da calendario. Fino al 2026-12-03 si caricavano
solo a mano con `app.scripts.backfill_macro_history`, e in produzione non
c'erano: il filtro rispondeva 404. Lo script e' idempotente e costa pochi
secondi, quindi lo si ripete ogni notte invece di aggiungere un secondo
aggiornatore con le sue regole.
"""
from loguru import logger

from app.scripts import backfill_macro_history


def run_aggiorna_macro_stato() -> None:
    try:
        backfill_macro_history.run()
    except Exception as e:  # noqa: BLE001 — FRED giu' non deve fermare lo scheduler
        logger.warning(f"[macro-stato] serie di stato non aggiornate: {e}")
