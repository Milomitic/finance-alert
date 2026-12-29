"""CPG.L e IHG.L quotano in dollari, MTLN.L in euro: a catalogo erano in sterline

La valuta di una riga nasce dall'indice (FTSE 100 -> GBP), e tre titoli di Londra
non quotano in sterline. Verificato il 2026-12-29 sulla quotazione di Yahoo e
sulla capitalizzazione: prezzi e valori salvati sono gia' nella valuta giusta,
era sbagliata solo l'ETICHETTA. Costava un «£» davanti a dollari ed euro e
conversioni gonfiate del 28% e del 20%.

⚠️ Non tocca `ohlcv_daily` ne' `market_cap`. Il rinnovo settimanale del catalogo
non riscrive la valuta di una riga esistente, quindi la correzione resta.

Revision ID: a9d4e7b2c581
Revises: f3b8d1a6c024
Create Date: 2026-12-29

"""
import sqlalchemy as sa

from alembic import op

revision = "a9d4e7b2c581"
down_revision = "f3b8d1a6c024"
branch_labels = None
depends_on = None

VALUTE = {"CPG.L": "USD", "IHG.L": "USD", "MTLN.L": "EUR"}
_SQL = sa.text("UPDATE stocks SET currency = :a WHERE ticker = :t AND currency = :da")


def upgrade() -> None:
    for ticker, valuta in VALUTE.items():
        op.get_bind().execute(_SQL, {"t": ticker, "da": "GBP", "a": valuta})


def downgrade() -> None:
    for ticker, valuta in VALUTE.items():
        op.get_bind().execute(_SQL, {"t": ticker, "da": valuta, "a": "GBP"})
