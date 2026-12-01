"""La misura del database nella scheda Cache & Database (2026-12-01).

Prima si leggeva `./data/app.db`: in produzione il file SQLite rimasto dal
passaggio a Postgres, fermo a luglio, mostrato come il database vivo.
"""
from __future__ import annotations

from pathlib import Path

import pytest
import yaml

from app.services import cache_metrics


@pytest.fixture(autouse=True)
def _senza_memo():
    cache_metrics.reset_db_cache()
    yield
    cache_metrics.reset_db_cache()


def test_la_capacita_e_quella_dichiarata_dal_cluster_postgres():
    cluster = yaml.safe_load((Path(__file__).parents[2] / "infra/gitops/postgres/cluster.yaml").read_text(encoding="utf-8"))
    dichiarata = cluster["spec"]["storage"]["size"]
    assert dichiarata.endswith("Gi")
    assert int(dichiarata[:-2]) * 1024**3 == cache_metrics.CAPACITA_POSTGRES_BYTE


def test_misura_il_database_vero_e_il_disco():
    m = cache_metrics._misura_db()
    assert m["motore"] in ("sqlite", "postgresql")
    assert m["disco"]["totale_byte"] >= m["disco"]["usato_byte"] > 0
    if m["motore"] == "postgresql":
        assert m["byte"] > 0 and m["capacita_byte"] == cache_metrics.CAPACITA_POSTGRES_BYTE
        assert m["tabelle"] and all(t["byte"] >= 0 for t in m["tabelle"])
    else:
        # SQLite: nessuna capacita' dichiarata da inventare.
        assert m["capacita_byte"] is None and m["tabelle"] == []


def test_lo_snapshot_ricorda_la_misura_e_regge_un_guasto(monkeypatch):
    chiamate = []

    def finta():
        chiamate.append(1)
        return {"motore": "sqlite", "byte": 1, "capacita_byte": None, "tabelle": [], "disco": None, "size_mb": 0.0}

    monkeypatch.setattr(cache_metrics, "_misura_db", finta)
    assert cache_metrics._db_snapshot()["byte"] == 1
    assert cache_metrics._db_snapshot()["byte"] == 1
    assert len(chiamate) == 1                         # 60 s di memoria

    cache_metrics.reset_db_cache()

    def rotta():
        raise RuntimeError("db giu'")

    monkeypatch.setattr(cache_metrics, "_misura_db", rotta)
    assert cache_metrics._db_snapshot() == {"motore": None, "byte": None, "capacita_byte": None,
                                            "tabelle": [], "disco": None, "size_mb": 0.0}
