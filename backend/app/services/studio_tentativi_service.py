"""Il contatore delle varianti dello Studio (FA-200).

Il presidio contro la ricerca del rumore: ogni calcolo lascia una riga, e le
varianti di una domanda sono le impronte DISTINTE dei suoi parametri negli
ultimi trenta giorni. Ripetere la stessa domanda non conta; cambiare una
soglia, un orizzonte o il riferimento si'.

La probabilita' mostrata, 1 - 0,95^n, e' quella che almeno uno di n confronti
indipendenti esca sotto il 5% per caso. Le varianti di una stessa domanda NON
sono indipendenti (soglie vicine guardano quasi gli stessi casi), quindi e'
un'approssimazione per eccesso, e la pagina lo dichiara.
"""
from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from typing import Any

from loguru import logger
from sqlalchemy import distinct, func, select
from sqlalchemy.orm import Session

from app.models.studio import StudioTentativo

#: La finestra in cui si contano le varianti.
GIORNI = 30
#: La soglia di ogni confronto, la stessa dell'intervallo al 95% dei verdetti.
ALFA = 0.05


def impronta(parametri: dict[str, Any]) -> str:
    """Lo SHA-256 dei parametri in forma canonica: chiavi ordinate, quindi
    l'ordine in cui arrivano non cambia la variante."""
    testo = json.dumps(parametri, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(testo.encode("utf-8")).hexdigest()


def registra(db: Session, simbolo: str, modello: str, parametri: dict[str, Any],
             *, adesso: datetime | None = None) -> None:
    """Scrive un tentativo. Non solleva MAI: il calcolo e' gia' fatto, e un
    contatore guasto non deve costare la risposta all'utente.

    ⚠️ Il rollback non e' una cortesia: su Postgres un INSERT fallito lascia la
    transazione abortita, e qualunque lettura successiva sulla stessa sessione
    morirebbe con «current transaction is aborted»."""
    try:
        db.add(StudioTentativo(simbolo=simbolo.upper(), modello=modello,
                               impronta=impronta(parametri), quando=adesso or datetime.now(UTC)))
        db.commit()
    except Exception as e:  # noqa: BLE001 - qualunque guasto del contatore resta nel contatore
        db.rollback()
        logger.warning(f"[studio] tentativo non registrato per {simbolo}/{modello}: {e}")


def varianti(db: Session, simbolo: str, modello: str, *, adesso: datetime | None = None) -> int:
    """Le impronte distinte della domanda (simbolo, modello) negli ultimi
    `GIORNI` giorni."""
    dal = (adesso or datetime.now(UTC)) - timedelta(days=GIORNI)
    return db.scalar(
        select(func.count(distinct(StudioTentativo.impronta))).where(
            StudioTentativo.simbolo == simbolo.upper(),
            StudioTentativo.modello == modello,
            StudioTentativo.quando >= dal,
        )
    ) or 0


def probabilita_falso(n: int, alfa: float = ALFA) -> float:
    """La probabilita' che almeno uno di `n` confronti indipendenti esca
    significativo per caso."""
    return 1 - (1 - alfa) ** n if n > 0 else 0.0
