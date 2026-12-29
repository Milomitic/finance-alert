"""La migrazione `a9d4e7b2c581`: tre titoli di Londra non quotano in sterline (FA-220).

Si esegue la catena Alembic VERA: cambia l'etichetta di tre righe e nient'altro.
"""
import pytest
from alembic.config import Config
from sqlalchemy import create_engine, text

from alembic import command
from app.core.config import settings

_PRIMA = "f3b8d1a6c024"
_QUESTA = "a9d4e7b2c581"
_RIGHE = {"CPG.L": "GBP", "IHG.L": "GBP", "MTLN.L": "GBP", "BARC.L": "GBP", "RACE.MI": "EUR"}


@pytest.fixture
def catena(tmp_path, monkeypatch):
    url = f"sqlite:///{(tmp_path / 'm.db').as_posix()}"
    # env.py legge SEMPRE settings.database_url (CLAUDE.md, «env.py IGNORA l'url»).
    monkeypatch.setattr(settings, "database_url", url)
    cfg, eng = Config("alembic.ini"), create_engine(url)
    command.upgrade(cfg, _PRIMA)
    with eng.begin() as c:
        for i, (t, v) in enumerate(_RIGHE.items(), 1):
            c.execute(text("INSERT INTO stocks (id, ticker, exchange, name, currency, market_cap) "
                           "VALUES (:i, :t, 'X', :t, :v, 1000)"), {"i": i, "t": t, "v": v})
    yield cfg, eng
    eng.dispose()


def _valute(eng) -> dict[str, str]:
    with eng.connect() as c:
        assert set(c.execute(text("SELECT market_cap FROM stocks")).scalars()) == {1000}
        return dict(c.execute(text("SELECT ticker, currency FROM stocks")).all())


def test_cambia_solo_i_tre_titoli_e_torna_indietro(catena) -> None:
    cfg, eng = catena
    command.upgrade(cfg, _QUESTA)
    assert _valute(eng) == {**_RIGHE, "CPG.L": "USD", "IHG.L": "USD", "MTLN.L": "EUR"}
    command.downgrade(cfg, _PRIMA)
    assert _valute(eng) == _RIGHE


def test_una_riga_gia_corretta_resta_com_e(catena) -> None:
    cfg, eng = catena
    with eng.begin() as c:
        c.execute(text("UPDATE stocks SET currency = 'CHF' WHERE ticker = 'CPG.L'"))
    command.upgrade(cfg, _QUESTA)
    assert _valute(eng)["CPG.L"] == "CHF"
