"""studi_salvati e studi_tentativi: il contatore delle varianti dello Studio

Revision ID: e7a1c3d5f9b2
Revises: b4012fab78ac
Create Date: 2026-12-21

Due tabelle nuove e solo additive (FA-200). ⚠️ Il ritorno le toglie: gli studi
salvati sono scritti a mano e non si ricostruiscono da nessuna fonte, quindi
prima di un downgrade si esportano. I tentativi invece sono un contatore a
trenta giorni e perderli costa solo un mese di memoria.
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e7a1c3d5f9b2"
down_revision: str | None = "b4012fab78ac"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "studi_salvati",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("nome", sa.String(120), nullable=False),
        sa.Column("simbolo", sa.String(32), nullable=False),
        sa.Column("modello", sa.String(32), nullable=False),
        sa.Column("parametri", sa.JSON(), nullable=False),
        sa.Column("creato_il", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "studi_tentativi",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("simbolo", sa.String(32), nullable=False),
        sa.Column("modello", sa.String(32), nullable=False),
        sa.Column("impronta", sa.String(64), nullable=False),
        sa.Column("quando", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_studi_tentativi_domanda", "studi_tentativi", ["simbolo", "modello", "quando"])


def downgrade() -> None:
    op.drop_index("ix_studi_tentativi_domanda", table_name="studi_tentativi")
    op.drop_table("studi_tentativi")
    op.drop_table("studi_salvati")
