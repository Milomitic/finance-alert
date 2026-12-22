"""FA-202: il modulo dello Studio elenca i detector che il motore emette.

Il frontend non ha un terzo elenco a mano: prende i nomi da `SIGNAL_META`
(`alertMeta.ts`) e toglie `DETECTOR_NON_EMESSI` (`studio.ts`). Questo test
lega i due al registro del server.
"""
from __future__ import annotations

import re
from pathlib import Path

from app.signals.detectors.registry import DETECTORS, NON_EMESSI

_SRC = Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib"


def _nomi_con_etichetta() -> set[str]:
    testo = (_SRC / "alertMeta.ts").read_text(encoding="utf-8")
    blocco = testo.split("const SIGNAL_META", 1)[1].split("\n};", 1)[0]
    return set(re.findall(r"^\s*(\w+): \{ label:", blocco, flags=re.MULTILINE))


def _non_emessi_del_frontend() -> set[str]:
    testo = (_SRC / "studio.ts").read_text(encoding="utf-8")
    m = re.search(r"DETECTOR_NON_EMESSI[^=]*=\s*\[([^\]]*)\]", testo)
    assert m, "DETECTOR_NON_EMESSI non trovato in studio.ts"
    return set(re.findall(r'"(\w+)"', m.group(1)))


def test_l_elenco_del_modulo_e_quello_dei_detector_emessi() -> None:
    etichette = _nomi_con_etichetta()
    assert len(etichette) >= 16, "il parser di SIGNAL_META non legge piu' il file"
    assert _non_emessi_del_frontend() == set(NON_EMESSI)
    assert etichette - _non_emessi_del_frontend() == {d.name for d in DETECTORS} - set(NON_EMESSI)
