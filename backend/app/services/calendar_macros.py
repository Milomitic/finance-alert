"""Le decisioni sui tassi, scritte a mano: cio' che FRED non data.

Solo FOMC, BCE, BoE e BoJ (FA-216, 2026-12-29). Le uscite di CPI, occupazione,
PIL e vendite arrivano da FRED (`refresh_fred`); le indagini e i dati non
statunitensi che stavano qui fino ad agosto 2026 non sono stati rimessi,
perche' scadevano senza che nessuno se ne accorgesse. Quando questo elenco sta
per finire lo dice `orizzonte_macro_service`.

Le date sono quelle dell'ANNUNCIO: il secondo giorno per le riunioni di due.
Si copiano dalle pagine ufficiali, mai si calcolano con una regola.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from typing import Literal
from zoneinfo import ZoneInfo

Importance = Literal["high", "medium", "low"]
# Expanded from {US/EU/UK/JP} to cover every market in the catalog.
# Frontend `lib/calendarMeta.ts::REGION_LABEL` + `REGION_FLAG_ASSET`
# need to grow with this set or unmapped codes render with the raw
# 2-letter code as label and the generic 📅 emoji.
Region = Literal[
    "US", "EU", "EZ", "UK", "GB", "JP", "KR", "CN", "HK", "CH",
    "DE", "FR", "IT", "ES", "NL", "BE", "IE",
]


@dataclass(frozen=True)
class MacroEvent:
    date: date
    label: str
    importance: Importance
    region: Region
    # ISO time-of-day in UTC, e.g. "12:30" for 8:30 ET. Optional - left
    # None for events without a precisely scheduled release window.
    release_time: str | None = None


_MACRO_EVENTS: tuple[MacroEvent, ...] = (
    # Ogni blocco porta la pagina da cui e' stato copiato e il giorno di lettura.
    # https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm — 29/12/2026.
    # La Fed le dice provvisorie finche' la riunione prima non le conferma.
    MacroEvent(date(2027, 1, 27),  "FOMC rate decision", "high", "US"),
    MacroEvent(date(2027, 3, 17),  "FOMC rate decision", "high", "US"),
    MacroEvent(date(2027, 4, 28),  "FOMC rate decision", "high", "US"),
    MacroEvent(date(2027, 6, 9),   "FOMC rate decision", "high", "US"),
    MacroEvent(date(2027, 7, 28),  "FOMC rate decision", "high", "US"),
    MacroEvent(date(2027, 9, 15),  "FOMC rate decision", "high", "US"),
    MacroEvent(date(2027, 10, 27), "FOMC rate decision", "high", "US"),
    MacroEvent(date(2027, 11, 17), "FOMC rate decision", "high", "US"),
    # https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html — 29/12/2026.
    MacroEvent(date(2027, 2, 4),   "ECB rate decision",  "high", "EU"),
    MacroEvent(date(2027, 3, 18),  "ECB rate decision",  "high", "EU"),
    MacroEvent(date(2027, 4, 29),  "ECB rate decision",  "high", "EU"),
    MacroEvent(date(2027, 6, 10),  "ECB rate decision",  "high", "EU"),
    MacroEvent(date(2027, 7, 22),  "ECB rate decision",  "high", "EU"),
    MacroEvent(date(2027, 9, 9),   "ECB rate decision",  "high", "EU"),
    MacroEvent(date(2027, 10, 28), "ECB rate decision",  "high", "EU"),
    MacroEvent(date(2027, 12, 16), "ECB rate decision",  "high", "EU"),
    # https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates — 29/12/2026.
    MacroEvent(date(2027, 2, 4),   "BoE rate decision",  "high", "UK"),
    MacroEvent(date(2027, 3, 18),  "BoE rate decision",  "high", "UK"),
    MacroEvent(date(2027, 4, 29),  "BoE rate decision",  "high", "UK"),
    MacroEvent(date(2027, 6, 17),  "BoE rate decision",  "high", "UK"),
    MacroEvent(date(2027, 7, 29),  "BoE rate decision",  "high", "UK"),
    MacroEvent(date(2027, 9, 16),  "BoE rate decision",  "high", "UK"),
    MacroEvent(date(2027, 11, 4),  "BoE rate decision",  "high", "UK"),
    MacroEvent(date(2027, 12, 16), "BoE rate decision",  "high", "UK"),
    # https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm — 29/12/2026.
    MacroEvent(date(2027, 1, 22),  "BoJ rate decision",  "high", "JP"),
    MacroEvent(date(2027, 3, 18),  "BoJ rate decision",  "high", "JP"),
    MacroEvent(date(2027, 4, 28),  "BoJ rate decision",  "high", "JP"),
    MacroEvent(date(2027, 6, 11),  "BoJ rate decision",  "high", "JP"),
    MacroEvent(date(2027, 7, 22),  "BoJ rate decision",  "high", "JP"),
    MacroEvent(date(2027, 9, 22),  "BoJ rate decision",  "high", "JP"),
    MacroEvent(date(2027, 10, 29), "BoJ rate decision",  "high", "JP"),
    MacroEvent(date(2027, 12, 17), "BoJ rate decision",  "high", "JP"),
)

def get_macro_events(
    date_from: date,
    date_to: date,
    importance_filter: set[Importance] | None = None,
) -> list[MacroEvent]:
    """Return events in [date_from, date_to] (inclusive on both ends).

    `importance_filter`: if provided, only events whose importance is in the
    set are returned. None means no importance filtering (all returned).

    Output is sorted by (date asc, importance desc) — within a single day,
    high-importance events come first. The aggregator may re-sort relative
    to earnings; this is just the macro-only baseline ordering.
    """
    # Importance ordering for stable sort — high first
    importance_rank = {"high": 0, "medium": 1, "low": 2}

    out = [
        e for e in _MACRO_EVENTS
        if date_from <= e.date <= date_to
        and (importance_filter is None or e.importance in importance_filter)
    ]
    out.sort(key=lambda e: (e.date, importance_rank.get(e.importance, 99)))
    return out



# ---------------------------------------------------------------------------
# A che ora esce
# ---------------------------------------------------------------------------
# Ogni annuncio ha un'ora fissa nel fuso di chi annuncia: in UTC si sposta con
# l'ora legale, che negli Stati Uniti e in Europa non cambia lo stesso giorno.
# Per la BoJ non c'e' un'ora annunciata.
_ORARI_LOCALI: dict[str, tuple[time, str]] = {
    "US NFP / Non-Farm Payrolls": (time(8, 30), "America/New_York"),
    "US CPI release":             (time(8, 30), "America/New_York"),
    "US PPI release":             (time(8, 30), "America/New_York"),
    "US Retail Sales":            (time(8, 30), "America/New_York"),
    "ISM Manufacturing PMI":      (time(10, 0), "America/New_York"),
    "ISM Services PMI":           (time(10, 0), "America/New_York"),
    "FOMC rate decision":         (time(14, 0), "America/New_York"),
    "ECB rate decision":          (time(14, 15), "Europe/Berlin"),
    "BoE rate decision":          (time(12, 0), "Europe/London"),
}


def release_time_for(label: str, giorno: date) -> str | None:
    """UTC HH:MM dell'annuncio di `label` nel giorno dato, o None."""
    voce = _ORARI_LOCALI.get(label)
    if voce is None:
        return None
    ora, fuso = voce
    locale = datetime.combine(giorno, ora, tzinfo=ZoneInfo(fuso))
    return locale.astimezone(UTC).strftime("%H:%M")
