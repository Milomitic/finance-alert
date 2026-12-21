"""I CLAUDE.md restano piccoli, e ogni rimando alla storia punta a qualcosa che c'e'.

Il CLAUDE.md della radice si carica in OGNI sessione di Claude Code, quindi ogni
byte si paga in ogni conversazione. Fino al 2026-12-21 era un file unico da
234.170 byte (~89.000 token). Ora la radice tiene solo cio' che serve sempre,
ogni area ha il suo CLAUDE.md — che Claude Code carica solo quando LEGGE un file
di quella cartella — e la storia completa sta in `docs/lezioni/`, che non si
carica da sola. Mappa delle sezioni originali: `docs/lezioni/MAPPA.md`.

Questi test tengono in piedi quella struttura:

- tetti di dimensione, sulla radice e su ogni file di area;
- nella radice restano le regole che fanno danni anche in una sessione che lancia
  solo comandi, e che quindi non leggera' mai il CLAUDE.md di un'area;
- ogni CLAUDE.md di area e' nella tabella della radice, che fa da indice;
- ogni rimando `docs/lezioni/<file>.md § «frammento»` punta a un file che esiste
  e a un'intestazione che contiene quel frammento;
- nessun import `@percorso` fuori dal codice: Claude Code lo espande al caricamento,
  quindi la radice crescerebbe di un file intero senza cambiare di un byte, e il
  tetto di dimensione non lo vedrebbe mai.

⚠️ Un push di soli `**/*.md` non avvia la CI (`paths-ignore`): questi test girano
alla prima modifica che tocca anche il codice, o su una pull request.
"""

from __future__ import annotations

import os
import re
from pathlib import Path

import pytest

RADICE = Path(__file__).resolve().parents[2]
CLAUDE_RADICE = RADICE / "CLAUDE.md"
LEZIONI = RADICE / "docs" / "lezioni"

TETTO_RADICE = 32_000
TETTO_AREA = 40_000

#: Cartelle da non visitare: dipendenze installate, build, cache, e i worktree degli
#: agenti sotto `.claude/`, che portano i CLAUDE.md di altri rami.
_SALTA = {
    ".git",
    ".claude",
    "node_modules",
    ".venv",
    "venv",
    "dist",
    "__pycache__",
    ".pytest_cache",
    ".ruff_cache",
    ".mypy_cache",
}

#: Regole che stanno nella radice perche' fanno danni anche senza leggere un file di
#: un'area. Il confronto ignora maiuscole, enfasi markdown e a-capo.
_REGOLE_CRITICHE = [
    ("lockfile: il controllo delle rimozioni", "controllo delle rimozioni"),
    ("lockfile: quale file", "frontend/package-lock.json"),
    ("niente force-push", "mai force-push"),
    ("niente hook saltati", "--no-verify"),
    ("ramo rilasciato", "origin/cloud"),
    ("rebase prima del push", "git fetch && git rebase origin/cloud"),
    ("SHA non nello stesso push", "non citare mai uno sha nello stesso push"),
    ("API della CI con lo SHA intero", "sha intero"),
    ("verde non e' rilasciato", "verde non è rilasciato"),
    ("workflow_dispatch non rilascia", "workflow_dispatch verifica ma non rilascia"),
    ("checkout non e' un ripristino", "git checkout -- <file> non è un ripristino"),
    ("linee di base dove si applicano", "le linee di base si generano dove si applicano"),
    ("niente segreti", "niente segreti"),
    ("lint backend", "ruff.exe check app tests"),
    ("il vero typecheck", "npm run build"),
    ("leggere il file dell'area", "prima di modificare file di un'area, leggi il suo claude.md"),
]

_CLAUDE_MD_CITATO = re.compile(r"`((?:[\w.-]+/)+CLAUDE\.md)`")
_RIMANDO = re.compile(r"docs/lezioni/([\w.-]+\.md)")
_GRUPPO = re.compile(r"docs/lezioni/([\w.-]+\.md)((?:\s*,?\s*§\s*«[^»]+»)+)")
_FRAMMENTO = re.compile(r"«([^»]+)»")
#: `@` all'inizio di una parola: un import di Claude Code. Un indirizzo email non
#: ha uno spazio prima della chiocciola, quindi resta fuori.
_IMPORT = re.compile(r"(?:^|[\s(\[])(@[^\s`)\]]+)", re.MULTILINE)


def _rel(percorso: Path) -> str:
    return percorso.relative_to(RADICE).as_posix()


def _testo(percorso: Path) -> str:
    return percorso.read_text(encoding="utf-8")


def _byte(percorso: Path) -> int:
    # Contati come in git (LF): un checkout CRLF non deve far scattare il tetto.
    return len(percorso.read_bytes().replace(b"\r\n", b"\n"))


def _senza_rimandi(testo: str) -> str:
    # Le righe «Storia:» citano titoli della storia: una frase sopravvissuta solo li'
    # non e' piu' una regola (trovato col controllo negativo, che toglieva la regola e
    # restava verde grazie al titolo citato).
    return "\n".join(r for r in testo.splitlines() if not r.startswith("Storia:"))


def _normalizza(testo: str) -> str:
    return re.sub(r"\s+", " ", testo.replace("*", "").replace("`", "")).lower()


def _compatta(testo: str) -> str:
    return re.sub(r"\s+", " ", testo).strip()


def _claude_md_di_area() -> list[Path]:
    trovati = []
    for cartella, sottocartelle, file in os.walk(RADICE):
        sottocartelle[:] = sorted(d for d in sottocartelle if d not in _SALTA)
        if "CLAUDE.md" in file and Path(cartella) != RADICE:
            trovati.append(Path(cartella) / "CLAUDE.md")
    return trovati


def _intestazioni(percorso: Path) -> list[str]:
    righe, nel_codice = [], False
    for riga in _testo(percorso).splitlines():
        if riga.lstrip().startswith("```"):
            nel_codice = not nel_codice
        elif not nel_codice and riga.startswith("#"):
            righe.append(_compatta(riga))
    return righe


def _fuori_dal_codice(testo: str) -> str:
    senza_blocchi = re.sub(r"^[ \t]*```.*?^[ \t]*```", "", testo, flags=re.S | re.M)
    # Solo gli span su UNA riga contano come codice: e' la lettura piu' prudente,
    # e uno span che va a capo si riscrive in un attimo.
    return re.sub(r"`[^`\n]+`", "", senza_blocchi)


_AREA = _claude_md_di_area()
_CON_RIMANDI = [CLAUDE_RADICE, *_AREA]


def test_la_radice_sta_sotto_il_tetto():
    dimensione = _byte(CLAUDE_RADICE)
    assert dimensione <= TETTO_RADICE, (
        f"CLAUDE.md della radice: {dimensione} byte, tetto {TETTO_RADICE}. Si carica "
        "in ogni sessione: la regola va nel CLAUDE.md della sua area e il perche' in "
        "docs/lezioni/ (vedi docs/lezioni/MAPPA.md)."
    )


@pytest.mark.parametrize("percorso", _AREA, ids=_rel)
def test_ogni_claude_md_di_area_sta_sotto_il_tetto(percorso: Path):
    dimensione = _byte(percorso)
    assert dimensione <= TETTO_AREA, (
        f"{_rel(percorso)}: {dimensione} byte, tetto {TETTO_AREA}. Condensa (una regola, "
        "il perche' in una riga, il rimando alla storia) o dividi l'area in due cartelle."
    )


def test_la_tabella_della_radice_nomina_ogni_claude_md_di_area():
    scoperti = {_rel(p) for p in _AREA}
    citati = set(_CLAUDE_MD_CITATO.findall(_testo(CLAUDE_RADICE)))
    # Pavimento: un os.walk che non trova niente renderebbe vacui i test per area.
    assert len(scoperti) >= 3, f"CLAUDE.md di area trovati: {sorted(scoperti)}"
    assert not scoperti - citati, (
        f"CLAUDE.md di area che la radice non nomina: {sorted(scoperti - citati)}. "
        "Aggiungili alla tabella: e' l'unico modo in cui una sessione sa che esistono."
    )
    assert not citati - scoperti, (
        f"la radice nomina CLAUDE.md inesistenti: {sorted(citati - scoperti)}"
    )


@pytest.mark.parametrize(
    "frase", [frase for _, frase in _REGOLE_CRITICHE], ids=[nome for nome, _ in _REGOLE_CRITICHE]
)
def test_la_radice_porta_le_regole_critiche(frase: str):
    assert frase in _normalizza(_senza_rimandi(_testo(CLAUDE_RADICE))), (
        f"Nel CLAUDE.md della radice manca «{frase}». Questa regola fa danni anche in una "
        "sessione che non legge mai il CLAUDE.md di un'area: deve restare nella radice."
    )


def test_i_claude_md_citati_esistono():
    mappa = LEZIONI / "MAPPA.md"
    mancanti = [
        f"{_rel(p)} -> {citato}"
        for p in [*_CON_RIMANDI, mappa]
        for citato in _CLAUDE_MD_CITATO.findall(_testo(p))
        if not (RADICE / citato).is_file()
    ]
    assert not mancanti, mancanti


def test_i_rimandi_alla_storia_esistono():
    rimandi = [(p, nome) for p in _CON_RIMANDI for nome in _RIMANDO.findall(_testo(p))]
    assert len(rimandi) >= 20, f"rimandi trovati: {len(rimandi)}"
    mancanti = [
        f"{_rel(p)} -> docs/lezioni/{nome}" for p, nome in rimandi if not (LEZIONI / nome).is_file()
    ]
    assert not mancanti, mancanti


def test_i_frammenti_citati_sono_intestazioni_della_storia():
    intestazioni: dict[str, list[str]] = {}
    mancanti, contati = [], 0
    for p in _CON_RIMANDI:
        for gruppo in _GRUPPO.finditer(_testo(p)):
            nome = gruppo.group(1)
            if not (LEZIONI / nome).is_file():
                continue  # lo segnala test_i_rimandi_alla_storia_esistono
            righe = intestazioni.setdefault(nome, _intestazioni(LEZIONI / nome))
            for frammento in _FRAMMENTO.findall(gruppo.group(2)):
                contati += 1
                if not any(_compatta(frammento) in riga for riga in righe):
                    mancanti.append(f"{_rel(p)}: docs/lezioni/{nome} § «{frammento}»")
    # Pavimento: un'espressione regolare rotta non trova niente e passerebbe sempre.
    assert contati >= 50, f"frammenti trovati: {contati}"
    assert not mancanti, "frammenti senza un'intestazione corrispondente:\n" + "\n".join(mancanti)


@pytest.mark.parametrize("percorso", _CON_RIMANDI, ids=_rel)
def test_nessun_import_fuori_dal_codice(percorso: Path):
    trovati = _IMPORT.findall(_fuori_dal_codice(_testo(percorso)))
    assert not trovati, (
        f"{_rel(percorso)}: {trovati}. Fuori dal codice `@percorso` e' un import, che "
        "Claude Code espande al caricamento: un file di storia finirebbe in ogni sessione. "
        "Cita il percorso senza chiocciola, o fra backtick su una riga sola."
    )
