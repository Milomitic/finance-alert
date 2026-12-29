"""La migrazione di `trimestrali_storiche` (FA-204): solo additiva, sale e scende
senza toccare le altre tabelle.

La salita da un database vuoto su Postgres sta nella corsia `backend-postgres`
(`test_la_catena_INTERA_arriva_in_fondo_da_vuoto_su_POSTGRES`).
"""
import pytest
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from alembic import command
from app.core.config import settings
from app.models import TrimestraleStorica

_PRIMA = "e7a1c3d5f9b2"
_QUESTA = "f3b8d1a6c024"
_TABELLA = "trimestrali_storiche"


@pytest.fixture
def catena(tmp_path, monkeypatch):
    url = f"sqlite:///{(tmp_path / 'm.db').as_posix()}"
    # env.py legge SEMPRE settings.database_url.
    monkeypatch.setattr(settings, "database_url", url)
    cfg = Config("alembic.ini")
    eng = create_engine(url)
    command.upgrade(cfg, _PRIMA)
    yield cfg, eng
    eng.dispose()


def _schema(eng) -> dict[str, tuple]:
    """Colonne (nome, tipo, nullabilita') e indici di ogni tabella."""
    i = inspect(eng)
    return {t: ([(c["name"], str(c["type"]), c["nullable"]) for c in i.get_columns(t)],
                sorted((x["name"], tuple(x["column_names"])) for x in i.get_indexes(t)))
            for t in i.get_table_names() if t != "alembic_version"}


def test_sale_aggiungendo_una_tabella_e_scende_togliendo_solo_quella(catena) -> None:
    cfg, eng = catena
    prima = _schema(eng)
    assert len(prima) > 30 and _TABELLA not in prima
    command.upgrade(cfg, _QUESTA)
    dopo = _schema(eng)
    colonne, _indici = dopo.pop(_TABELLA)
    modello = TrimestraleStorica.__table__.columns
    assert [(n, nullo) for n, _tipo, nullo in colonne] == [(c.name, c.nullable) for c in modello]
    assert [tipo for _n, tipo, _nullo in colonne] == [str(c.type) for c in modello]
    assert dopo == prima
    command.downgrade(cfg, _PRIMA)
    assert _schema(eng) == prima


def test_una_trimestrale_per_titolo_e_giorno(catena) -> None:
    cfg, eng = catena
    command.upgrade(cfg, _QUESTA)
    riga = text(f"INSERT INTO {_TABELLA} (simbolo, data) VALUES (:s, :d)")
    with eng.begin() as c:
        c.execute(riga, {"s": "AAPL", "d": "2020-01-28"})
        c.execute(riga, {"s": "MSFT", "d": "2020-01-28"})
        c.execute(riga, {"s": "AAPL", "d": "2020-04-30"})
    with pytest.raises(IntegrityError), eng.begin() as c:
        c.execute(riga, {"s": "AAPL", "d": "2020-01-28"})
