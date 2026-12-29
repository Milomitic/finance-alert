"""Rilegge i conti economici delle schede a cui mancano ricavi ed EPS (FA-214) o
la valuta dichiarata delle loro cifre (FA-217).

A dicembre 2026 Yahoo ha svuotato quelle righe per tutti i titoli, e la cache le
avrebbe tenute vuote fino alla scadenza dei sette giorni. Alzare la versione dello
schema avrebbe tolto i fondamentali alla scansione e riscaricato l'universo in un
colpo: qui un lotto ogni mezz'ora, tre richieste a titolo.

⚠️ Si INNESTA solo cio' che manca, non si riscarica la scheda: yfinance nasconde
gli errori e rende tabelle vuote, quindi una scheda intera riletta a meta' sembra
riuscita e cancellerebbe profilo, trimestrali o analisti. Per lo stesso motivo chi
ha gia' i ricavi riceve le sole valute, e i suoi conti non si toccano.
"""
from __future__ import annotations

import time
from dataclasses import replace
from typing import Any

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


def _utili(f: sfs.Fundamentals) -> int:
    return sum(a.net_income is not None for a in f.annual)


def _ha_ricavi(f: sfs.Fundamentals) -> bool:
    return any(a.revenue is not None or a.eps is not None for a in f.annual)


def da_completare(f: sfs.Fundamentals) -> bool:
    """L'utile netto c'e', ma nessun anno porta un ricavo o un EPS, oppure non
    si sa in che valuta sono i conti."""
    return not f.error and _utili(f) > 0 and (f.valuta_conti is None or not _ha_ricavi(f))


def _leggi(ticker: str) -> tuple[dict[str, Any], bool]:
    """I campi da innestare nella scheda, e se le tabelle delle stime sono
    arrivate: SMSN.IL ha le stime e Yahoo non ne dichiara la valuta, che non e'
    una lettura a meta'."""
    import yfinance as yf

    sfs._throttle_upstream_fetch()
    t = yf.Ticker(ticker)
    valute = sfs._ascolta_valuta_conti(t)
    annual = sfs._extract_annual(t.income_stmt)
    quarterly = sfs._extract_quarterly(t.quarterly_income_stmt)
    eps, ricavi = t.earnings_estimate, t.revenue_estimate
    letti = {
        "annual": annual,
        "quarterly": quarterly,
        "valuta_conti": sfs._valuta_conti(valute),
        "valuta_eps": sfs._valuta_dichiarata(eps),
        "valuta_stima_ricavi": sfs._valuta_dichiarata(ricavi),
    }
    return letti, any(s is not None and not s.empty for s in (eps, ricavi))


def _da_innestare(prima: sfs.Fundamentals, letti: dict[str, Any]) -> dict[str, Any]:
    conti = ("annual", "quarterly") if _ha_ricavi(prima) else ()
    return {campo: v for campo, v in letti.items() if campo not in conti}


def _riuscita(prima: sfs.Fundamentals, innesto: dict[str, Any], stime_lette: bool) -> bool:
    """Tutto cio' che la scheda aveva e' tornato: un utile, un trimestrale o le
    stime che spariscono sono una lettura a meta'."""
    dopo = replace(prima, **innesto)
    aveva_stime = prima.curr_fy_eps_estimate or prima.curr_fy_revenue_estimate
    return (
        _utili(dopo) >= _utili(prima) and not da_completare(dopo)
        and bool(dopo.quarterly or not prima.quarterly)
        and bool(stime_lette or not aveva_stime)
    )


def run_completa_bilanci() -> None:
    with sfs._CACHE_LOCK:
        schede = list(sfs._CACHE.values())
    monche = [f for f in schede if da_completare(f)]
    limite = time.time() - RIPROVA_DOPO_S
    da_fare = [f for f in monche if _TENTATE.get(f.ticker, 0.0) <= limite]
    if not da_fare:
        return
    logger.warning(
        f"[completa_bilanci] {len(monche)} schede su {len(schede)} senza ricavi, EPS o valuta di bilancio"
    )
    completate = a_vuoto = 0
    for f in da_fare[:LOTTO]:
        try:
            letto = yfinance_health.call_protected(
                f"completa_bilanci {f.ticker}", lambda t=f.ticker: _leggi(t))
        except Exception as exc:  # noqa: BLE001 — un titolo guasto non ferma il lotto
            logger.debug(f"[completa_bilanci] {f.ticker}: {exc}")
            letto = {}, False
        if letto is None:   # breaker aperto, o Yahoo limita le richieste
            break
        _TENTATE[f.ticker] = time.time()
        letti, stime_lette = letto
        innesto = _da_innestare(f, letti)
        if innesto and _riuscita(f, innesto, stime_lette):
            yfinance_health.record_success()
            sfs.innesta_bilanci(f.ticker, innesto)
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
