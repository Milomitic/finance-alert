"""Rilegge i conti economici delle schede senza ricavi ne' EPS (FA-214).

A dicembre 2026 Yahoo ha svuotato quelle righe per tutti i titoli, e la cache le
avrebbe tenute vuote fino alla scadenza dei sette giorni. Alzare la versione dello
schema avrebbe tolto i fondamentali alla scansione e riscaricato l'universo in un
colpo: qui un lotto ogni mezz'ora, due richieste a titolo.

⚠️ Si INNESTANO i soli conti economici, non si riscarica la scheda: yfinance
nasconde gli errori e rende tabelle vuote, quindi una scheda intera riletta a meta'
sembra riuscita e cancellerebbe profilo, trimestrali o analisti.
"""
from __future__ import annotations

import time

from loguru import logger

from app.services import stock_fundamentals_service as sfs
from app.services import yfinance_health
from app.services.score_service import clear_sector_stats_cache

LOTTO = 120
RIPROVA_DOPO_S = 24 * 60 * 60
A_VUOTO_DI_FILA = 3

#: ticker -> ora dell'ultimo tentativo: chi resta senza ricavi non tiene ferma
#: la coda.
_TENTATE: dict[str, float] = {}


def _con_ricavi(annual: list[sfs.AnnualPoint]) -> bool:
    return any(a.revenue is not None or a.eps is not None for a in annual)


def bilancio_monco(f: sfs.Fundamentals) -> bool:
    """L'utile netto c'e', ma nessun anno porta un ricavo o un EPS."""
    return (
        not f.error
        and any(a.net_income is not None for a in f.annual)
        and not _con_ricavi(f.annual)
    )


def _leggi(ticker: str) -> tuple[list[sfs.AnnualPoint], list[sfs.QuarterlyPoint]]:
    import yfinance as yf

    sfs._throttle_upstream_fetch()
    t = yf.Ticker(ticker)
    return sfs._extract_annual(t.income_stmt), sfs._extract_quarterly(t.quarterly_income_stmt)


def run_completa_bilanci() -> None:
    with sfs._CACHE_LOCK:
        schede = list(sfs._CACHE.values())
    monche = [f for f in schede if bilancio_monco(f)]
    limite = time.time() - RIPROVA_DOPO_S
    da_fare = [f for f in monche if _TENTATE.get(f.ticker, 0.0) <= limite]
    if not da_fare:
        return
    logger.warning(
        f"[completa_bilanci] {len(monche)} schede su {len(schede)} senza ricavi ne' EPS di bilancio"
    )
    completate = a_vuoto = 0
    for f in da_fare[:LOTTO]:
        try:
            letti = yfinance_health.call_protected(
                f"completa_bilanci {f.ticker}", lambda t=f.ticker: _leggi(t))
        except Exception as exc:  # noqa: BLE001 — un titolo guasto non ferma il lotto
            logger.debug(f"[completa_bilanci] {f.ticker}: {exc}")
            letti = [], []
        if letti is None:   # breaker aperto, o Yahoo limita le richieste
            break
        _TENTATE[f.ticker] = time.time()
        annual, quarterly = letti
        # Un trimestrale vuoto dove c'era e' una lettura a meta': si riprova domani.
        if _con_ricavi(annual) and (quarterly or not f.quarterly):
            yfinance_health.record_success()
            sfs.innesta_bilanci(f.ticker, annual, quarterly)
            completate += 1
            a_vuoto = 0
            continue
        a_vuoto += 1
        if a_vuoto == A_VUOTO_DI_FILA:
            break
    if completate:
        # Le mediane di settore si rifanno quando cambia la data di una scheda,
        # e l'innesto la conserva.
        clear_sector_stats_cache()
    logger.info(f"[completa_bilanci] completate {completate}")
