"""L'ultima corsa della CI sul ramo rilasciato, per il flusso della scheda
Infrastruttura (2026-12-01).

Il repository e' pubblico: l'API delle Actions risponde senza token, con un
tetto di 60 richieste l'ora per indirizzo. La risposta si tiene 90 s
(`CACHE_CI`), cioe' al piu' 40 richieste l'ora e solo mentre qualcuno guarda
la pagina.

Mai un'eccezione verso la pagina: se GitHub non risponde, `disponibile` e'
falso e `errore` dice perche'. Un flusso tutto grigio e' onesto; uno tutto
verde perche' non si e' potuto chiedere sarebbe il difetto che la scheda
esiste per evitare.
"""
from __future__ import annotations

import json
import urllib.request

from loguru import logger

from app.core.cache_fresca import CachePerChiave

REPOSITORY = "Milomitic/finance-alert"
RAMO = "cloud"
_API = "https://api.github.com/repos"

CACHE_CI: CachePerChiave = CachePerChiave("ci", 90)


_MAX_BYTE = 2_000_000


def _scarica(url: str) -> str:
    """⚠️ Non `fetch_public_text`: quello scarica ARTICOLI, chiede `text/html`
    e rifiuta il JSON («Article HTTP failure» al primo rilascio). Qui l'host e'
    una costante del codice, non un indirizzo arrivato da fuori, quindi la
    difesa anti-SSRF degli articoli non serve; restano il tetto di dimensione
    e il timeout."""
    req = urllib.request.Request(url, headers={
        "Accept": "application/vnd.github+json",
        "User-Agent": "finance-alert-ci-flusso",
        "X-GitHub-Api-Version": "2022-11-28",
    })
    with urllib.request.urlopen(req, timeout=8.0) as r:  # noqa: S310 — host costante
        return r.read(_MAX_BYTE).decode("utf-8")


def _leggi(url: str) -> dict:
    return json.loads(_scarica(url))


def _fase(nome: str) -> str:
    """In quale tratto del flusso cade un job, dal suo nome. ⚠️ L'ordine
    conta: «gitops — bump image tag» contiene «image», ed e' un rilascio."""
    n = nome.lower()
    if "gitops" in n or "bump" in n or "latest" in n:
        return "rilascio"
    if "image" in n or "trivy" in n or "ghcr" in n:
        return "immagine"
    return "test"


def _calcola() -> dict:
    try:
        corse = _leggi(f"{_API}/{REPOSITORY}/actions/runs?branch={RAMO}&event=push&per_page=1")
        corsa = (corse.get("workflow_runs") or [None])[0]
        if corsa is None:
            return {"disponibile": False, "errore": "nessuna corsa sul ramo"}
        jobs = _leggi(f"{_API}/{REPOSITORY}/actions/runs/{corsa['id']}/jobs?per_page=100")
    except Exception as e:  # noqa: BLE001 — la pagina non dipende da GitHub
        logger.warning(f"[ci] GitHub non leggibile: {e}")
        return {"disponibile": False, "errore": str(e)[:200]}
    messaggio = ((corsa.get("head_commit") or {}).get("message") or "").split("\n", 1)[0]
    return {
        "disponibile": True,
        "errore": None,
        "sha": corsa.get("head_sha"),
        "titolo": messaggio[:140],
        "creata": corsa.get("created_at"),
        "aggiornata": corsa.get("updated_at"),
        "stato": corsa.get("status"),
        "esito": corsa.get("conclusion"),
        "url": corsa.get("html_url"),
        "jobs": [
            {
                "nome": j.get("name") or "",
                "fase": _fase(j.get("name") or ""),
                "stato": j.get("status"),
                "esito": j.get("conclusion"),
                "inizio": j.get("started_at"),
                "fine": j.get("completed_at"),
            }
            for j in jobs.get("jobs") or []
        ],
    }


def ultima_corsa() -> dict:
    return CACHE_CI.leggi(RAMO, _calcola)
