"""I detector di OGGI applicati alla storia di un titolo (FA-208).

Giorno per giorno, sulla stessa finestra della scansione, con le SUE regole
(`signal_scan_service`): qui si emula solo lo stato che la scansione tiene sugli
alert salvati, cioe' quale alert precede, la sua barra e la sua prima emissione.
`tests/test_replay_segnali.py` lo tiene allineato a `evaluate_signals`.

Non scrive niente e non entra in nessuna misura del motore. ⚠️ Nessuno ha visto
questi segnali allora, e le regole sono state scelte guardando anche questa
storia: chi li mostra lo deve dire.

Differenze volute dalla scansione viva: niente rilevatori sui fondamentali (senza
`db` non hanno ingressi), e la finestra di recenza e' quella di una scansione al
giorno (`signal_max_age_days`, mai allargata da un'interruzione).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import pandas as pd

from app.core.config import settings
from app.signals import signal_scan_service as scan
from app.signals.context import build_context
from app.signals.negoziazione import motivo_non_negoziato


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
