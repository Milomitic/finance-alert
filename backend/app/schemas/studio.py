"""Le risposte tipizzate della pagina Studio (FA-202).

Gli altri modelli dello Studio rendono un dizionario libero di proposito (vedi
`app.api.studio`). Questo no: riusa la cella del pannello delle prestazioni,
che il frontend tipizza gia' dallo schema generato.
"""
from __future__ import annotations

from typing import Any, Literal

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


class MisuraStoriaOut(BaseModel):
    """I rendimenti di un insieme di giorni a un orizzonte (`studio_service._misura`)."""
    casi: int
    finestre: int
    media: float | None
    mediana: float | None
    quota_positivi: float | None
    intervallo: list[float] | None
    p10: float | None
    p90: float | None
    peggiore: float | None
    migliore: float | None


class CellaStoriaOut(BaseModel):
    """Casi contro la storia dello stesso titolo, a un orizzonte. Il rendimento
    e' quello del prezzo, senza segno invertito."""
    orizzonte: int
    condizione: MisuraStoriaOut
    base: MisuraStoriaOut
    differenza: float | None
    intervallo_differenza: list[float] | None
    #: Solo sull'orizzonte proprio del detector.
    verdetto: Literal["non_concludente", "compatibile_con_zero", "instabile", "diversa_dalla_base"] | None


class StoriaSegnaliOut(BaseModel):
    """I detector di oggi applicati alla storia di un titolo (FA-208): nessuno
    ha visto questi segnali allora."""
    simbolo: str
    detector: str
    tono: Literal["bull", "bear"]
    stato: Literal["pronto", "in_preparazione", "occupato", "fallito", "non_calcolato"]
    orizzonte_proprio: int
    #: Il primo e l'ultimo giorno rigiocato; None finche' non e' pronto.
    dal: str | None
    al: str | None
    calcolato_il: str | None
    celle: list[CellaStoriaOut]


class VoceMultiploOut(BaseModel):
    """Un simbolo del confronto. O `risultato` o `errore`, mai tutti e due."""
    simbolo: str
    errore: str | None = None
    #: La risposta del modello singolo, uguale a quella della sua rotta.
    risultato: dict[str, Any] | None = None


class MultipliOut(BaseModel):
    """La stessa domanda su piu' simboli (FA-203)."""
    modello: Literal["dopo_movimento", "dopo_livello"]
    voci: list[VoceMultiploOut]
    #: [minimo, massimo] degli intervalli della media di tutte le voci.
    scala: list[float] | None = None
    #: I simboli calcolati davvero (senza quelli in errore).
    simboli_guardati: int
    #: Le varianti di questo modello guardate su quei simboli in `giorni`.
    tentativi: int
    giorni: int
