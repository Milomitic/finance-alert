"""trimestrali_storiche: le trimestrali passate oltre la cache

Revision ID: f3b8d1a6c024
Revises: e7a1c3d5f9b2
Create Date: 2026-12-28

Una tabella nuova, solo additiva (FA-204). Il ritorno la toglie: le righe si
ricostruiscono con `app.scripts.backfill_trimestrali_storiche`.
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f3b8d1a6c024"
down_revision: str | None = "e7a1c3d5f9b2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "trimestrali_storiche",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("simbolo", sa.String(32), nullable=False),
        sa.Column("data", sa.Date(), nullable=False),
        sa.Column("stima", sa.Float(), nullable=True),
        sa.Column("riportato", sa.Float(), nullable=True),
        sa.Column("sorpresa_pct", sa.Float(), nullable=True),
        sa.UniqueConstraint("simbolo", "data", name="uq_trimestrali_storiche"),
    )


def downgrade() -> None:
    op.drop_table("trimestrali_storiche")
