"""FA-203: la stessa domanda su 2-4 simboli, uno accanto all'altro.

Qui non si calcola nessuna statistica: ogni voce e' la risposta del modello
singolo, costruita dalle stesse funzioni della rotta (`app.api.studio`). Questo
modulo possiede solo cio' che esiste perche' i simboli sono piu' di uno:
quali sono, e l'asse comune su cui disegnarli.
"""
from __future__ import annotations

from typing import Any

#: Il confronto e' fra almeno due simboli, e il tetto e' quello della scheda.
SIMBOLI_MIN = 2
SIMBOLI_MAX = 4


def elenco_simboli(simbolo: str, altri: str) -> list[str]:
    """`simbolo` piu' gli `altri` separati da virgole: maiuscoli, senza vuoti
    ne' doppioni, nell'ordine in cui sono stati scritti."""
    puliti = (t.strip().upper() for t in [simbolo, *altri.split(",")])
    return list(dict.fromkeys(t for t in puliti if t))


def scala_comune(voci: list[dict[str, Any]]) -> list[float] | None:
    """Minimo e massimo degli intervalli della media di tutte le voci, per
    disegnarle sullo stesso asse; None se nessuna voce ha una media. Una media
    senza intervallo (troppo poche finestre) entra da sola, altrimenti
    finirebbe fuori dall'asse."""
    estremi: list[float] = []
    for voce in voci:
        cella = (voce.get("risultato") or {}).get("condizione") or {}
        media = cella.get("media")
        if media is not None:
            estremi.extend(cella.get("intervallo") or [media])
    return [min(estremi), max(estremi)] if estremi else None
