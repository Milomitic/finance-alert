"""Le trimestrali passate oltre le ~20 della cache dei fondamentali (FA-204)."""
from __future__ import annotations

from datetime import date

from sqlalchemy import Date, Float, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class TrimestraleStorica(Base):
    """Una trimestrale di un titolo: il giorno, l'EPS stimato e quello riportato.

    La stima e' quella che la fonte CONSERVA, non per forza il consenso del
    giorno prima. La tabella completa la cache, non la sostituisce.
    """

    __tablename__ = "trimestrali_storiche"
    __table_args__ = (UniqueConstraint("simbolo", "data", name="uq_trimestrali_storiche"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    simbolo: Mapped[str] = mapped_column(String(32), nullable=False)
    data: Mapped[date] = mapped_column(Date, nullable=False)
    stima: Mapped[float | None] = mapped_column(Float, nullable=True)
    riportato: Mapped[float | None] = mapped_column(Float, nullable=True)
    sorpresa_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
