"""Il legame col mercato (FA-215): beta e correlazione di un simbolo contro un
riferimento, oggi e in tutte le finestre passate.

Descrive: non prevede il beta di domani e non sceglie il riferimento. I
rendimenti si calcolano fra date COMUNI consecutive, cosi' un giorno di festa in
una sola borsa non sfasa le due serie.

`regressione` e' il proprietario del calcolo: la usa anche il beta del rischio
posizioni, che tiene i suoi rendimenti e il suo minimo di coppie. Il beta del
motore (`app/signals`) e' un'altra misura e non passa di qui.
"""
from __future__ import annotations

from collections.abc import Sequence
from typing import TYPE_CHECKING

import numpy as np

if TYPE_CHECKING:
    from app.services.studio_service import Serie

FINESTRE = (60, 120, 252)
#: Punti al massimo nel grafico nel tempo.
MAX_PUNTI = 600
#: Sotto, i percentili delle finestre passate sarebbero tre numeri su pochi casi.
MIN_FINESTRE_PERCENTILI = 20
#: Sotto, il beta di un solo verso non si scrive.
MIN_SEDUTE_VERSO = 120


def regressione(x: Sequence[float], y: Sequence[float]) -> dict | None:
    """Beta di `y` su `x` (covarianza su varianza), il suo errore standard e la
    correlazione. None se `x` non si muove o ci sono meno di tre coppie;
    correlazione None se non si muove `y`."""
    a, b = np.asarray(x, dtype=float), np.asarray(y, dtype=float)
    if len(a) < 3:
        return None
    var_x = float(np.var(a, ddof=1))
    if not var_x > 0:  # anche NaN
        return None
    cov = float(np.cov(a, b, ddof=1)[0, 1])
    var_y = float(np.var(b, ddof=1))
    pendenza = cov / var_x
    # Varianza dei residui sulla somma dei quadrati di x: (var_y − β²·var_x) / var_x, su n − 2.
    residua = max(var_y - pendenza * cov, 0.0)
    return {"beta": pendenza,
            "errore_standard": float(np.sqrt(residua / var_x / (len(a) - 2))),
            "correlazione": float(np.clip(cov / np.sqrt(var_x * var_y), -1.0, 1.0)) if var_y > 0 else None}


def _finestre_passate(x: np.ndarray, y: np.ndarray, finestra: int, oggi: float | None) -> dict:
    """Le finestre DISGIUNTE che finiscono dove comincia la successiva, a ritroso
    da quella di oggi (esclusa): quelle mobili si sovrappongono e gonfierebbero
    il conteggio."""
    betas = []
    for fine in range(len(x) - finestra, finestra - 1, -finestra):
        m = regressione(x[fine - finestra:fine], y[fine - finestra:fine])
        if m is not None:
            betas.append(m["beta"])
    abbastanza = len(betas) >= MIN_FINESTRE_PERCENTILI
    p10, p50, p90 = (float(v) for v in np.percentile(betas, [10, 50, 90])) if abbastanza else (None, None, None)
    return {"numero": len(betas),
            "piu_basse": sum(1 for b in betas if b < oggi) if oggi is not None else None,
            "p10": p10, "p50": p50, "p90": p90}


def _verso(x: np.ndarray, y: np.ndarray, scelti: np.ndarray) -> dict:
    n = int(scelti.sum())
    m = regressione(x[scelti], y[scelti]) if n >= MIN_SEDUTE_VERSO else None
    return {"sedute": n, "beta": m["beta"] if m else None}


def legame(s: Serie, rif: Serie, *, finestra: int) -> dict | None:
    """La risposta di `GET /api/studio/legame`. None se le date in comune non
    bastano per una finestra."""
    r = {g: c for g, c in zip(rif.date, rif.chiusure, strict=True) if c > 0}
    comuni = [(g, c, r[g]) for g, c in zip(s.date, s.chiusure, strict=True) if g in r and c > 0]
    if len(comuni) < finestra + 1:
        return None
    date_ = [g for g, _c, _m in comuni]
    titolo = np.array([c for _g, c, _m in comuni], dtype=float)
    mercato = np.array([m for _g, _c, m in comuni], dtype=float)
    y, x = titolo[1:] / titolo[:-1] - 1.0, mercato[1:] / mercato[:-1] - 1.0
    n = len(x)

    def fino_a(fine: int) -> dict:
        m = regressione(x[fine - finestra:fine], y[fine - finestra:fine])
        return m or {"beta": None, "errore_standard": None, "correlazione": None}

    # Il passo e' contato a ritroso: l'ultimo punto e' sempre quello di oggi.
    passo = -(-(n - finestra + 1) // MAX_PUNTI)
    storia = []
    for fine in reversed(range(n, finestra - 1, -passo)):
        m = fino_a(fine)
        # Il rendimento i-esimo finisce nella data i+1.
        storia.append({"data": date_[fine].isoformat(), "beta": m["beta"], "correlazione": m["correlazione"]})
    oggi = fino_a(n)
    return {
        "dal": date_[0].isoformat(), "al": date_[-1].isoformat(), "sedute_comuni": len(date_),
        "oggi": {**oggi, "rendimenti": finestra, "dal": date_[n - finestra + 1].isoformat(),
                 "al": date_[-1].isoformat()},
        "storia": storia,
        "finestre": _finestre_passate(x, y, finestra, oggi["beta"]),
        "versi": {"giu": _verso(x, y, x < 0), "su": _verso(x, y, x > 0)},
    }
