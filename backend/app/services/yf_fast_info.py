"""`Ticker.fast_info`, da un posto solo (FA-214).

Da yfinance 1.9 e' deprecato e lo avverte a OGNI Ticker: l'import della libreria
accende il filtro «default» sui propri avvisi, e ogni quotazione scriveva due
righe nei log. Il sostituto che suggerisce, `Ticker.info`, e' lento e soggetto a
limiti: qui si resta su `fast_info`. Se un giorno sparisce, si cambia qui.
"""
from __future__ import annotations

import warnings
from typing import Any

_AVVISO = r"'Ticker\.fast_info' is deprecated"


def fast_info(ticker: Any) -> Any:
    """`ticker.fast_info` di un `yfinance.Ticker`, senza l'avviso.

    Il filtro si ricontrolla a ogni chiamata: `warnings.catch_warnings`, che
    pandas apre in altri thread, all'uscita rimette la lista che aveva trovato e
    puo' portarselo via. Rimetterlo SEMPRE azzererebbe i registri degli avvisi.
    """
    if not any(f[0] == "ignore" and f[1] and f[1].pattern == _AVVISO for f in warnings.filters):
        warnings.filterwarnings("ignore", message=_AVVISO, category=DeprecationWarning)
    return ticker.fast_info
