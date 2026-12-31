"""Il ramo `deploy`: codice verificato + tag dell'immagine (scripts/ci/ramo-deploy.sh).

Lo script si ESEGUE davvero, contro un repository remoto finto su disco: quello che
conta e' che cosa finisce sul ramo, ed e' da li' che ArgoCD legge la produzione.
"""
import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "ci" / "ramo-deploy.sh"
VALORI = "charts/finance-alert/values-oci.yaml"

_STRUMENTI = shutil.which("sh") and shutil.which("git")
if not _STRUMENTI and os.environ.get("CI"):
    raise RuntimeError("sh e git servono a test_ramo_deploy e in CI mancano")
pytestmark = pytest.mark.skipif(not _STRUMENTI, reason="servono sh e git")

AMBIENTE = {
    **{k: v for k, v in os.environ.items() if not k.startswith("GIT_")},
    "GIT_AUTHOR_NAME": "prova", "GIT_AUTHOR_EMAIL": "prova@example.invalid",
    "GIT_COMMITTER_NAME": "prova", "GIT_COMMITTER_EMAIL": "prova@example.invalid",
    "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "ATTESA": "0",
}


class Repo:
    def __init__(self, base: Path) -> None:
        self.remoto, self.copia = base / "remoto.git", base / "copia"
        subprocess.run(["git", "init", "-q", "--bare", str(self.remoto)], check=True, env=AMBIENTE)
        subprocess.run(["git", "init", "-q", "-b", "cloud", str(self.copia)], check=True, env=AMBIENTE)
        self.git("remote", "add", "origin", str(self.remoto))

    def git(self, *a: str) -> str:
        return subprocess.run(["git", *a], cwd=self.copia, env=AMBIENTE, check=True,
                              capture_output=True, text=True, encoding="utf-8").stdout.strip()

    def commit(self, nome: str, valori: str | None = None) -> str:
        f = self.copia / VALORI
        f.parent.mkdir(parents=True, exist_ok=True)
        if valori is not None or not f.exists():
            f.write_text(valori or 'image:\n  tag: "vecchio"\n  pullPolicy: X\n', encoding="utf-8", newline="\n")
        (self.copia / "codice.txt").write_text(nome, encoding="utf-8", newline="\n")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", nome)
        return self.git("rev-parse", "HEAD")

    def pubblica(self, sha: str) -> subprocess.CompletedProcess:
        return subprocess.run(["sh", str(SCRIPT), sha], cwd=self.copia, env=AMBIENTE,
                              capture_output=True, text=True, encoding="utf-8", timeout=60)

    def deploy(self) -> str:
        self.git("fetch", "-q", "origin", "+refs/heads/deploy:refs/remotes/origin/deploy")
        return self.git("rev-parse", "origin/deploy")


@pytest.fixture
def repo(tmp_path: Path) -> Repo:
    return Repo(tmp_path)


def test_il_ramo_porta_il_codice_e_solo_il_tag_cambia(repo: Repo) -> None:
    a = repo.commit("uno")
    assert repo.pubblica(a).returncode == 0
    d = repo.deploy()
    assert repo.git("diff", "--name-only", a, d) == VALORI
    assert repo.git("show", f"{d}:{VALORI}") == f'image:\n  tag: "{a}"\n  pullPolicy: X'
    # la copia di lavoro e l'indice non si accorgono di niente
    assert repo.git("status", "--porcelain") == ""
    assert repo.git("rev-parse", "HEAD") == a


def test_ogni_rilascio_segue_il_precedente(repo: Repo) -> None:
    a = repo.commit("uno")
    repo.pubblica(a)
    prima = repo.deploy()
    b = repo.commit("due")
    assert repo.pubblica(b).returncode == 0
    d = repo.deploy()
    assert repo.git("rev-parse", f"{d}^1", f"{d}^2").split() == [prima, b]
    assert repo.git("show", f"{d}:codice.txt") == "due"
    assert repo.git("log", "-1", "--format=%s", d) == f"chore(cd): image {b} [skip ci]"


def test_una_run_vecchia_non_riporta_indietro_la_produzione(repo: Repo) -> None:
    a, b = repo.commit("uno"), repo.commit("due")
    repo.pubblica(b)
    prima = repo.deploy()
    esito = repo.pubblica(a)
    assert esito.returncode == 0 and "gia' uscito" in esito.stdout
    assert repo.deploy() == prima


@pytest.mark.parametrize("valori", ["image:\n  repository: x\n", 'a:\n  tag: "x"\nb:\n  tag: "y"\n'])
def test_senza_una_riga_tag_sola_si_ferma(repo: Repo, valori: str) -> None:
    esito = repo.pubblica(repo.commit("uno", valori))
    assert esito.returncode != 0 and "attesa una riga" in esito.stderr
    assert repo.git("ls-remote", "origin") == ""


def test_se_origin_non_risponde_non_ricomincia_la_storia(repo: Repo) -> None:
    a = repo.commit("uno")
    repo.git("remote", "set-url", "origin", str(repo.remoto) + "-che-non-esiste")
    esito = repo.pubblica(a)
    assert esito.returncode == 1 and "non risponde" in esito.stderr
    assert "ramo deploy non aggiornato" in esito.stdout


def test_uno_sha_corto_si_rifiuta(repo: Repo) -> None:
    assert repo.pubblica(repo.commit("uno")[:8]).returncode == 1
