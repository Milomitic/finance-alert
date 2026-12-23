"""Quando nasce un alert di prova.

Gli esiti si misurano dal giorno in cui un alert e' COMPARSO: senza dirlo, un
alert creato in un test nasce adesso, e nelle barre del test non matura mai.
"""
from datetime import UTC, date, datetime, time


def sera(giorno: date) -> datetime:
    """La scansione della sera di `giorno` (23:30 UTC, dopo la chiusura USA)."""
    return datetime.combine(giorno, time(23, 30), UTC)
