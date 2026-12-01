"""Il motivo di ogni 401 nel log e nel contatore (2026-12-01).

Una sessione caduta dopo venti ore, con un token da sette giorni, non si
poteva spiegare: il log diceva solo «401». Ogni motivo qui sotto ha un rimedio
diverso, quindi ognuno deve uscire col suo nome.
"""
from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient
from itsdangerous.timed import TimestampSigner
from loguru import logger
from sqlalchemy.orm import Session

from app.api.deps import RIFIUTI_SESSIONE, get_db
from app.core.config import settings
from app.core.security import create_session_token, revoke_session_token
from app.main import app
from app.models import User


@pytest.fixture
def client(db: Session):
    db.add(User(username=settings.admin_username, password_hash="x"))
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def righe():
    raccolte: list[str] = []
    ident = logger.add(lambda m: raccolte.append(m.record["message"]), level="INFO")
    yield raccolte
    logger.remove(ident)


def _conta(motivo: str) -> float:
    return RIFIUTI_SESSIONE.labels(motivo=motivo)._value.get()


def _me(client: TestClient, token: str | None):
    client.cookies.clear()
    if token is not None:
        client.cookies.set(settings.session_cookie_name, token)
    return client.get("/api/auth/me")


@pytest.mark.parametrize("motivo", ["assente", "firma", "revocata", "scaduta", "utente"])
def test_ogni_401_porta_il_suo_motivo(client, righe, monkeypatch, motivo):
    if motivo == "assente":
        token = None
    elif motivo == "firma":
        token = "non-un-token"
    elif motivo == "revocata":
        token = create_session_token(settings.admin_username)
        revoke_session_token(token)
    elif motivo == "utente":
        token = create_session_token("nessuno")
    else:
        vecchio = int(time.time()) - (settings.session_max_age_days + 2) * 86400
        monkeypatch.setattr(TimestampSigner, "get_timestamp", lambda self: vecchio)
        token = create_session_token(settings.admin_username)
        monkeypatch.undo()
    prima = _conta(motivo)

    r = _me(client, token)

    assert r.status_code == 401
    assert _conta(motivo) == prima + 1
    riga = next(x for x in righe if x.startswith("[auth] 401"))
    assert riga.startswith(f"[auth] 401 {motivo} su GET /api/auth/me")
    if motivo == "scaduta":
        assert f"firmata {settings.session_max_age_days + 2} giorni fa" in riga
    # Il token non finisce mai nel log.
    if token:
        assert all(token not in x for x in righe)


def test_una_sessione_valida_non_conta_niente(client, righe):
    prima = {m: _conta(m) for m in ("assente", "firma", "revocata", "scaduta", "utente")}
    assert _me(client, create_session_token(settings.admin_username)).status_code == 200
    assert {m: _conta(m) for m in prima} == prima
    assert not any(x.startswith("[auth] 401") for x in righe)
