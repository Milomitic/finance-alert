"""Nessun importo del conto dell'utente nei documenti: il repository e' pubblico.

Quando si scrive nel backlog la prova di una verifica viene naturale copiarci le
cifre lette. Per provare che due numeri coincidono basta scrivere che coincidono.

La regola: un importo in dollari o euro vicino a una parola di conto non entra in
un documento. Restano ammessi lo zero e i segnaposto (`$1,234.56`), che servono a
parlare di formati.

⚠️ Un push di soli `**/*.md` non avvia la CI (`paths-ignore`): il controllo gira
alla prima modifica che tocca anche il codice, o su una pull request.
"""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

import pytest

RADICE = Path(__file__).resolve().parents[2]

CONTO = re.compile(
    r"etoro|\bconto\b|posizion|patrimonio|esposizion|margine|realizzat|P/L|versament|liquidit",
    re.IGNORECASE,
)
IMPORTO = re.compile(r"[$€] ?\d[\d.,]*|\d[\d.,]* ?(?:USD|EUR|€|\$)(?!\w)")
#: Cifre di un esempio, qualunque sia il separatore.
SEGNAPOSTO = re.compile(r"^(?:0+|1234?(?:56)?)$")


def importi_del_conto(testo: str) -> list[int]:
    """Le righe (da 1) con un importo vicino a una parola di conto."""
    righe = []
    for n, riga in enumerate(testo.splitlines(), 1):
        for m in IMPORTO.finditer(riga):
            if SEGNAPOSTO.match(re.sub(r"\D", "", m.group())):
                continue
            if CONTO.search(riga[max(0, m.start() - 110):m.end() + 60]):
                righe.append(n)
                break
    return righe


def _documenti() -> list[Path]:
    # Anche i file nuovi non ancora aggiunti, mai quelli ignorati.
    out = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "*.md"],
        cwd=RADICE, capture_output=True, check=True,
    ).stdout.decode("utf-8")
    return [p for r in out.splitlines() if (p := RADICE / r).exists()]


def test_nessun_documento_riporta_importi_del_conto():
    documenti = _documenti()
    assert len(documenti) > 40, "l'elenco dei documenti e' quasi vuoto: il controllo non prova niente"
    # Il messaggio dice DOVE, mai la cifra: finisce nei log pubblici della CI.
    trovati = [
        f"{p.relative_to(RADICE).as_posix()}:{n}"
        for p in documenti for n in importi_del_conto(p.read_text(encoding="utf-8"))
    ]
    assert not trovati, f"importi vicini a una parola di conto: {trovati}"


@pytest.mark.parametrize("riga", [
    "esposizione 7.777 USD sulle posizioni aperte",
    "realizzato −7.777,77 USD identico alla lettura diretta da eToro",
    "un conto che valeva 777 USD l'8 luglio",
    "conto eToro «$7,777.77»",
    "«+$777.77» (P/L aperto)",
    "patrimonio di 7.777 €",
])
def test_il_controllo_SA_riconoscere_un_importo(riga):
    assert importi_del_conto(f"testo\n{riga}\n") == [2]


@pytest.mark.parametrize("riga", [
    "conto eToro «$1,234.56», «-$1.23» (formato USA)",
    "le posizioni mostrano «$0.00» e una barra vuota",
    "MRNA Moderna $223.37 +55.37%",
    "il conto espone la leva effettiva e 12 mesi di storia",
])
def test_formati_zero_e_prezzi_di_mercato_restano_ammessi(riga):
    assert importi_del_conto(riga) == []
