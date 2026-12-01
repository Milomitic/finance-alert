"""L'ultima corsa della CI per il flusso della scheda Infrastruttura."""
from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_current_user
from app.main import app
from app.models import User
from app.services import ci_service

CORSA = {"workflow_runs": [{
    "id": 7, "head_sha": "abc123", "status": "completed", "conclusion": "failure",
    "created_at": "2026-12-01T11:00:00Z", "updated_at": "2026-12-01T11:08:00Z",
    "html_url": "https://github.com/x/y/actions/runs/7",
    "head_commit": {"message": "feat: cosa\n\ncorpo lungo"},
}]}
JOBS = {"jobs": [
    {"name": "backend — ruff + pytest", "status": "completed", "conclusion": "success"},
    {"name": "arm64 image → GHCR", "status": "completed", "conclusion": "success"},
    {"name": "trivy image scan", "status": "completed", "conclusion": "failure"},
    {"name": "gitops — bump image tag", "status": "completed", "conclusion": "skipped"},
]}


def _finto(url: str, **_k) -> str:
    return json.dumps(JOBS if "/jobs" in url else CORSA)


def test_corsa_e_job_divisi_per_tratto(monkeypatch):
    chieste: list[str] = []
    monkeypatch.setattr(ci_service, "_scarica", lambda u, **k: (chieste.append(u), _finto(u))[1])
    d = ci_service.ultima_corsa()
    assert d["disponibile"] and d["sha"] == "abc123" and d["esito"] == "failure"
    assert d["titolo"] == "feat: cosa"
    assert [j["fase"] for j in d["jobs"]] == ["test", "immagine", "immagine", "rilascio"]
    assert "branch=cloud" in chieste[0] and "/runs/7/jobs" in chieste[1]


def test_senza_github_non_inventa_niente(monkeypatch):
    def rotto(*_a, **_k):
        raise TimeoutError("timeout")

    monkeypatch.setattr(ci_service, "_scarica", rotto)
    d = ci_service.ultima_corsa()
    assert d == {"disponibile": False, "errore": "timeout"}


def test_nessuna_corsa(monkeypatch):
    monkeypatch.setattr(ci_service, "_scarica", lambda u, **k: json.dumps({"workflow_runs": []}))
    assert ci_service.ultima_corsa()["disponibile"] is False


@pytest.mark.parametrize("nome,fase", [
    ("gitops — bump image tag", "rilascio"), ("ghcr — latest sull'immagine rilasciata", "rilascio"),
    ("arm64 image → GHCR", "immagine"), ("frontend — vitest 1/2", "test"),
])
def test_fase(nome, fase):
    assert ci_service._fase(nome) == fase


def test_rotta(monkeypatch):
    monkeypatch.setattr(ci_service, "_scarica", lambda u, **k: _finto(u))
    app.dependency_overrides[get_current_user] = lambda: User(username="admin", password_hash="x")
    try:
        r = TestClient(app).get("/api/platform/ci")
    finally:
        app.dependency_overrides.clear()
    assert r.status_code == 200 and len(r.json()["jobs"]) == 4


def test_chiede_json_a_github(monkeypatch):
    """Il primo rilascio usava lo scaricatore di articoli, che chiede HTML."""
    viste = []

    class Risposta:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self, n):
            return b"{}"

    def finto(req, timeout):
        viste.append((req.get_header("Accept"), timeout))
        return Risposta()

    monkeypatch.setattr(ci_service.urllib.request, "urlopen", finto)
    assert ci_service._leggi("https://api.github.com/x") == {}
    assert viste == [("application/vnd.github+json", 8.0)]
