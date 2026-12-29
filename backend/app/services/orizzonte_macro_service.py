"""Fin dove arriva il calendario macro, voce per voce (FA-216).

Quando le date note di una voce finiscono, il calendario mostra giorni vuoti
che sembrano giorni tranquilli. Qui si calcola l'ultima data nota di ogni voce
ATTESA, e l'elenco delle attese sta nel codice: ricavarlo dai dati farebbe
sparire proprio la voce che non ne ha.

Le voci sono le serie FRED con un calendario di uscite (`fred_release_id`) e le
decisioni sui tassi scritte a mano. Una data sola per tutto il calendario non
basta: le decisioni del 2027 coprirebbero un CPI fermo da mesi.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import MacroReleaseDate, MacroSeries
from app.scripts.refresh_fred import CURATED_SERIES
from app.services import calendar_macros

DECISIONI_ATTESE: tuple[str, ...] = (
    "FOMC rate decision",
    "ECB rate decision",
    "BoE rate decision",
    "BoJ rate decision",
)
SOGLIA_GIORNI = 30


@dataclass(frozen=True)
class Copertura:
    label: str
    ultima_data: date | None
    in_scadenza: bool  # mancano meno di SOGLIA_GIORNI, o non c'e' nessuna data


def copertura(db: Session, oggi: date) -> list[Copertura]:
    """L'ultima data nota di ogni voce attesa, da FRED o dall'elenco a mano:
    il calendario mostra le due fonti insieme."""
    curate = {c.fred_series_id: c.label for c in CURATED_SERIES if c.fred_release_id is not None}
    ultime: dict[str, date | None] = dict.fromkeys([*curate.values(), *DECISIONI_ATTESE])

    def nota(etichetta: str, giorno: date) -> None:
        if etichetta in ultime and (ultime[etichetta] is None or giorno > ultime[etichetta]):
            ultime[etichetta] = giorno

    righe = db.execute(
        select(MacroSeries.fred_series_id, func.max(MacroReleaseDate.date))
        .join(MacroReleaseDate, MacroReleaseDate.series_id == MacroSeries.id)
        .where(MacroSeries.fred_series_id.in_(curate))
        .group_by(MacroSeries.fred_series_id)
    ).all()
    for fred_id, giorno in righe:
        nota(curate[fred_id], giorno)
    for evento in calendar_macros.get_macro_events(date.min, date.max):
        nota(evento.label, evento.date)

    return [
        Copertura(
            label=etichetta,
            ultima_data=giorno,
            in_scadenza=giorno is None or (giorno - oggi).days < SOGLIA_GIORNI,
        )
        for etichetta, giorno in ultime.items()
    ]
