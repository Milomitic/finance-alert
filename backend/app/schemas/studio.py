"""Le risposte tipizzate della pagina Studio (FA-202).

Gli altri modelli dello Studio rendono un dizionario libero di proposito (vedi
`app.api.studio`). Questo no: riusa la cella del pannello delle prestazioni,
che il frontend tipizza gia' dallo schema generato.
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from app.schemas.platform import OrizzonteCellOut


class EsitoCasoOut(BaseModel):
    """L'esito di un segnale a un orizzonte. `rendimento` e' quello del prezzo,
    senza segno invertito; `eccesso_controllo` e' gia' nel verso del segnale."""
    rendimento: float
    eccesso_controllo: float | None = None


class CasoSegnaleOut(BaseModel):
    """Un segnale passato sul titolo, dal giorno in cui e' comparso."""
    data: str
    tono: str
    ingresso: float
    #: Chiavi "1", "5", "21", "63"; None = orizzonte non ancora maturato.
    esiti: dict[str, EsitoCasoOut | None]


class AmbitoSegnaleOut(BaseModel):
    """Lo stesso detector misurato su un titolo, un settore o l'universo."""
    ambito: Literal["titolo", "settore", "universo"]
    celle: list[OrizzonteCellOut]


class DopoSegnaleOut(BaseModel):
    """«Dopo un segnale»: i casi sul titolo e il confronto per ambito."""
    simbolo: str
    detector: str
    #: None = i due versi insieme.
    tono: str | None = None
    settore: str | None = None
    orizzonte_proprio: int
    #: Il primo e l'ultimo giorno coperti dal magazzino per questo detector.
    dal: str | None = None
    al: str | None = None
    ambiti: list[AmbitoSegnaleOut]
    casi: list[CasoSegnaleOut]
    #: Segnali di questo tipo sul titolo ancora senza nessun esito.
    in_attesa: int
