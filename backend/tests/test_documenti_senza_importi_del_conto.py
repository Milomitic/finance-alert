"""Nessun importo del conto dell'utente nei documenti e nei commenti del codice:
il repository e' pubblico.

Quando si scrive la prova di una verifica viene naturale copiarci le cifre lette.
Per provare che due numeri coincidono basta scrivere che coincidono, e un caso
limite si racconta con numeri inventati.

La regola: un importo in dollari o euro vicino a una parola di conto non entra in
un documento, in un commento o in un docstring. «Vicino» comprende la riga prima e
quella dopo, perche' una frase va a capo. Restano ammessi lo zero e i segnaposto
(`$1,234.56`), che servono a parlare di formati; nei commenti del codice anche le
cifre tonde, con cui i test spiegano i loro conti.

⚠️ Non e' una garanzia. Un numero nudo in una fixture (`valore: 7777.77`) non si
distingue da un altro: i dati dei test sul conto si INVENTANO, anche quando la forma
della risposta e' letta dal vero.

⚠️ Un push di soli `**/*.md` non avvia la CI (`paths-ignore`): il controllo gira
alla prima modifica che tocca anche il codice, o su una pull request.
"""
from __future__ import annotations

import ast
import io
import re
import subprocess
import tokenize
from pathlib import Path

import pytest

RADICE = Path(__file__).resolve().parents[2]

_PAROLE = (
    r"etoro|\bconto\b|patrimonio|esposizion|margine|realizzat|P/L|versa(?:t[oi]\b|ment)"
    r"|preliev|liquidit|\bsaldo\b|portafoglio|capitale medi|investito"
)
CONTO = re.compile(_PAROLE + "|posizion", re.IGNORECASE)
#: Nel codice «posizione» e' quasi sempre quella di un fondo, o la pagina.
CONTO_CODICE = re.compile(_PAROLE, re.IGNORECASE)
_CIFRA = r"\d(?:[\d.,]*\d)?"
_VALUTA = r"(?:USD|EUR|euro|dollari|€|\$)"
IMPORTO = re.compile(
    rf"[$€] ?{_CIFRA}"                                    # $7,777
    rf"|\b(?:USD|EUR) ?{_CIFRA}"                          # USD 7,777
    rf"|{_CIFRA} ?(?:k|mila)? ?\(?{_VALUTA}(?!\w)",       # 7.777 euro, 7,7k USD, 7.777 (USD)
    re.IGNORECASE,
)
#: Dove si parla di flussi una cifra e' un importo anche senza la valuta.
FLUSSI = re.compile(r"\d ?di versament|\bversati\b|\d (?:generat|di valore)", re.IGNORECASE)
MIGLIAIA = re.compile(r"(?<![\d.,])\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?(?![\d.,]*%)")
#: Cifre di un esempio, qualunque sia il separatore.
SEGNAPOSTO = re.compile(r"^(?:0+|1234?(?:56)?)$")
TONDA = re.compile(r"^[1-9]\d?0*$")
PRIMA, DOPO = 110, 60


def importi_del_conto(testo: str, codice: bool = False) -> list[int]:
    """Le righe (da 1) con un importo vicino a una parola di conto."""
    parole = CONTO_CODICE if codice else CONTO
    righe = testo.splitlines()
    trovate = []
    for i, riga in enumerate(righe):
        prima = (righe[i - 1] if i else "") + " "
        dopo = " " + (righe[i + 1] if i + 1 < len(righe) else "")
        intorno, base = prima + riga + dopo, len(prima)
        cifre = [m for m in IMPORTO.finditer(riga)]
        if FLUSSI.search(riga):
            cifre += MIGLIAIA.finditer(riga)
        for m in cifre:
            cifre_sole = re.sub(r"\D", "", m.group())
            if SEGNAPOSTO.match(cifre_sole) or (codice and TONDA.match(cifre_sole)):
                continue
            if parole.search(intorno[max(0, base + m.start() - PRIMA):base + m.end() + DOPO]):
                trovate.append(i + 1)
                break
    return trovate


def _solo_righe(testo: str, tenute: set[int]) -> str:
    """Il testo con vuote le righe fuori da `tenute`: i numeri di riga restano."""
    return "\n".join(r if i in tenute else "" for i, r in enumerate(testo.splitlines(), 1))


def commenti_python(testo: str) -> str:
    tenute: set[int] = set()
    for t in tokenize.generate_tokens(io.StringIO(testo).readline):
        if t.type == tokenize.COMMENT:
            tenute.add(t.start[0])
    for n in ast.walk(ast.parse(testo)):
        if isinstance(n, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef):
            d = n.body[0] if n.body else None
            if isinstance(d, ast.Expr) and isinstance(d.value, ast.Constant) and isinstance(d.value.value, str):
                tenute.update(range(d.lineno, d.end_lineno + 1))
    return _solo_righe(testo, tenute)


def commenti_typescript(testo: str) -> str:
    tenute: set[int] = set()
    for m in re.finditer(r"/\*.*?\*/|(?<![:\"'`])//[^\n]*", testo, re.DOTALL):
        inizio = testo.count("\n", 0, m.start()) + 1
        tenute.update(range(inizio, inizio + m.group().count("\n") + 1))
    return _solo_righe(testo, tenute)


LETTORI = {
    ".md": str, ".py": commenti_python, ".ts": commenti_typescript, ".tsx": commenti_typescript,
    ".js": commenti_typescript, ".mjs": commenti_typescript,
}


def _file(suffisso: str) -> list[Path]:
    # Anche i file nuovi non ancora aggiunti, mai quelli ignorati.
    out = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", f"*{suffisso}"],
        cwd=RADICE, capture_output=True, check=True,
    ).stdout.decode("utf-8")
    return [p for r in out.splitlines() if (p := RADICE / r).exists() and p != Path(__file__).resolve()]


@pytest.mark.parametrize(("suffisso", "pavimento"), [(".md", 40), (".py", 400), (".ts", 80), (".tsx", 150), (".js", 3), (".mjs", 1)])
def test_nessun_importo_del_conto(suffisso, pavimento):
    percorsi = _file(suffisso)
    assert len(percorsi) >= pavimento, "l'elenco e' quasi vuoto: il controllo non prova niente"
    # Il messaggio dice DOVE, mai la cifra: finisce nei log pubblici della CI.
    trovati = [
        f"{p.relative_to(RADICE).as_posix()}:{n}"
        for p in percorsi for n in importi_del_conto(LETTORI[suffisso](p.read_text(encoding="utf-8")), codice=suffisso != ".md")
    ]
    assert not trovati, f"importi vicini a una parola di conto: {trovati}"


@pytest.mark.parametrize("riga", [
    "esposizione 7.777 USD sulle posizioni aperte",
    "realizzato −7.777,77 USD identico alla lettura diretta da eToro",
    "un conto che valeva 777 USD l'8 luglio",
    "conto eToro «$7,777.77»",
    "«+$777.77» (P/L aperto)",
    "patrimonio di 7.777 €",
    # Le forme che la prima versione non vedeva (2026-12-28).
    "patrimonio di 7.777 euro",
    "il conto vale 7.777 dollari",
    "conto: USD 7,777",
    "valore del conto 7.777,00 (USD)",
    "investito 7,7k USD",
    "saldo 7.777 USD",
    "valore del portafoglio 7.777 USD",
    "1A = 7.777 + 7.778 di versamenti − 7.779 generati",
    "zero in agosto, poi 7.777 versati",
])
def test_il_controllo_SA_riconoscere_un_importo(riga):
    assert importi_del_conto(f"testo\n{riga}\n") == [2]


def test_una_frase_che_va_a_capo_resta_una_frase():
    assert importi_del_conto("misurato, il conto passa da 7.700\na 7.770 USD in sei mesi") == [2]
    assert importi_del_conto("vale 7.770 USD\nil patrimonio di oggi") == [1]


def test_legge_commenti_e_docstring_e_non_il_codice():
    py = '"""Il conto valeva 777 USD."""\nx = "conto 777 USD"\n# saldo 777 USD\n'
    assert importi_del_conto(commenti_python(py), codice=True) == [1, 3]
    ts = '/* Il conto valeva\n * 777 USD. */\nconst x = "conto 777 USD";\n\nconst y = 1; // saldo 777 USD\n'
    assert importi_del_conto(commenti_typescript(ts), codice=True) == [2, 5]


def test_nel_codice_passano_le_cifre_tonde_e_le_posizioni_dei_fondi():
    assert importi_del_conto("# un conto con 500 USD", codice=True) == []
    assert importi_del_conto("un conto con 500 USD") == [1]
    assert importi_del_conto("# la posizione del fondo vale $1,53B", codice=True) == []


@pytest.mark.parametrize("riga", [
    "conto eToro «$1,234.56», «-$1.23» (formato USA)",
    "le posizioni mostrano «$0.00» e una barra vuota",
    "MRNA Moderna $223.37 +55.37%",
    "il conto espone la leva effettiva e 12 mesi di storia",
    "11.864 esiti maturati, 7.226 spostati",
])
def test_formati_zero_e_prezzi_di_mercato_restano_ammessi(riga):
    assert importi_del_conto(riga) == []
