"""Gli studi salvati e i tentativi della pagina Studio (FA-200)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base

#: Lunghezze delle colonne, condivise con la validazione dell'API: un valore
#: piu' lungo va rifiutato con 422 prima di arrivare a Postgres, che lo
#: rifiuterebbe con un 500 (SQLite non lo farebbe affatto).
NOME_MAX = 120
SIMBOLO_MAX = 32
MODELLO_MAX = 32


class StudioSalvato(Base):
    """Uno studio che l'utente ha deciso di tenere: un nome e i parametri
    dell'URL che lo riaprono."""

    __tablename__ = "studi_salvati"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    nome: Mapped[str] = mapped_column(String(NOME_MAX), nullable=False)
    simbolo: Mapped[str] = mapped_column(String(SIMBOLO_MAX), nullable=False)
    modello: Mapped[str] = mapped_column(String(MODELLO_MAX), nullable=False)
    parametri: Mapped[dict] = mapped_column(JSON, nullable=False)
    creato_il: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class StudioTentativo(Base):
    """Un calcolo eseguito. `impronta` identifica i parametri, cosi' la stessa
    domanda ripetuta resta UNA variante."""

    __tablename__ = "studi_tentativi"
    __table_args__ = (Index("ix_studi_tentativi_domanda", "simbolo", "modello", "quando"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    simbolo: Mapped[str] = mapped_column(String(SIMBOLO_MAX), nullable=False)
    modello: Mapped[str] = mapped_column(String(MODELLO_MAX), nullable=False)
    impronta: Mapped[str] = mapped_column(String(64), nullable=False)
    quando: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
