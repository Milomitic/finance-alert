"""Le domande di partenza dello Studio che riguardano OGGI (2026-12-03).

Le domande d'esempio erano fisse («AAPL dopo un calo del 10%»), quindi quasi
sempre descrivevano una situazione che non c'era. Qui si propone solo cio' la
cui condizione e' vera sull'ultima seduta: un movimento fuori dal normale per
quel simbolo, un RSI oltre le soglie, un nuovo massimo o minimo a 52
settimane, un attraversamento della media a 200 sedute, un calo dal massimo
storico di un mercato. Sono le domande che hanno senso fare adesso.

Si guardano, in quest'ordine di precedenza, le posizioni aperte su eToro, i
mercati della pagina Mercati e il catalogo. Un simbolo compare una volta sola
(la sua condizione piu' insolita) e un tipo di domanda al massimo tre volte,
perche' in una giornata di vendite generalizzate venti «nuovo minimo» uguali
non dicono niente.

⚠️ L'insolito si misura contro il SIMBOLO: un −5% in cinque sedute e' tanto
per l'S&P 500 e poco per il Bitcoin. Il punteggio di un movimento e' la sua
distanza dallo zero in deviazioni standard dei movimenti della stessa
lunghezza nell'ultimo anno, e la soglia proposta e' quella tonda piu' vicina
sotto il movimento di oggi — cosi' il caso di oggi e' DENTRO lo studio.

Le condizioni si calcolano con le stesse funzioni dello Studio
(`studio_service._stato_livello`), quindi «vera oggi» qui e lo stato di oggi
nel risultato non possono divergere.
"""
from __future__ import annotations

import os
import statistics
import threading
import time
from dataclasses import dataclass
from datetime import date, timedelta

from loguru import logger
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.services import studio_service as ss

#: Quante domande al massimo, e quante dello stesso tipo.
MAX_DOMANDE = 9
MAX_PER_TIPO = 3
#: Sotto queste deviazioni standard un movimento non e' insolito.
Z_MINIMO = 2.0
#: Le soglie tonde proposte, in percento.
SOGLIE_5 = (3, 5, 7, 10, 15, 20, 30)
SOGLIE_21 = (5, 10, 15, 20, 30, 50)
#: Bastano per RSI, EMA(200) a regime e la finestra a 52 settimane.
BARRE_TITOLI = 320
#: Precedenza di chi guarda: le proprie posizioni, poi i mercati, poi il resto.
BONUS = {"posizione": 1.5, "mercato": 1.0, "titolo": 0.0}
#: Un'ora: le condizioni cambiano a fine seduta.
DURATA_CACHE_S = 3600


@dataclass
class Candidata:
    simbolo: str
    nome: str
    origine: str
    tipo: str
    punteggio: float
    domanda: str
    oggi: str
    parametri: dict[str, str]


def _pct(v: float, cifre: int = 1) -> str:
    """«−12,3%» / «+4,0%», come i numeri a schermo."""
    s = f"{abs(v) * 100:.{cifre}f}".replace(".", ",")
    return f"{'−' if v < 0 else '+'}{s}%"


def _soglia(mossa: float, soglie: tuple[int, ...]) -> int | None:
    """La soglia tonda piu' alta che il movimento di oggi supera."""
    dentro = [x for x in soglie if abs(mossa) * 100 >= x]
    return max(dentro) if dentro else None


def _movimenti(simbolo: str, nome: str, origine: str, c: list[float]) -> list[Candidata]:
    out: list[Candidata] = []
    for sedute, orizzonte, soglie, durata in ((5, 21, SOGLIE_5, "5 sedute"), (21, 21, SOGLIE_21, "un mese")):
        if len(c) < 252 + sedute + 1 or c[-1] <= 0 or c[-1 - sedute] <= 0:
            continue
        mossa = c[-1] / c[-1 - sedute] - 1.0
        storiche = [c[i] / c[i - sedute] - 1.0 for i in range(len(c) - 252, len(c)) if c[i - sedute] > 0]
        if len(storiche) < 100:
            continue
        sd = statistics.pstdev(storiche)
        if sd <= 0:
            continue
        z = abs(mossa) / sd
        soglia = _soglia(mossa, soglie)
        if z < Z_MINIMO or soglia is None:
            continue
        verso = "calo" if mossa < 0 else "rialzo"
        segno = "-" if mossa < 0 else ""
        out.append(Candidata(
            simbolo, nome, origine, f"movimento_{sedute}", z,
            f"Cosa ha fatto {nome} nelle {orizzonte} sedute dopo un {verso} del {soglia}% in {durata}?",
            f"Oggi {_pct(mossa)} in {durata}",
            {"simbolo": simbolo, "modello": "dopo_movimento", "soglia": f"{segno}{soglia}",
             "sedute": str(sedute), "orizzonte": str(orizzonte)},
        ))
    return out


_FRASI_LIVELLO = {
    "rsi_sotto_30": ("dopo essere sceso sotto 30 di RSI", lambda v: f"RSI oggi {v:.0f}".replace(".", ",")),
    "rsi_sopra_70": ("dopo essere salito sopra 70 di RSI", lambda v: f"RSI oggi {v:.0f}".replace(".", ",")),
    "minimo_52s": ("dopo un nuovo minimo a 52 settimane", lambda _v: "Nuovo minimo a 52 settimane oggi"),
    "massimo_52s": ("dopo un nuovo massimo a 52 settimane", lambda _v: "Nuovo massimo a 52 settimane oggi"),
    "sotto_ema200": ("dopo essere sceso sotto la media a 200 sedute", lambda v: f"Oggi {_pct(v)} dalla media"),
    "sopra_ema200": ("dopo essere salito sopra la media a 200 sedute", lambda v: f"Oggi {_pct(v)} dalla media"),
}


def _punteggio_livello(condizione: str, valore: float | None, entrato_oggi: bool) -> float:
    if condizione == "rsi_sotto_30":
        return 2.0 + (30.0 - (valore or 30.0)) / 10.0
    if condizione == "rsi_sopra_70":
        return 1.8 + ((valore or 70.0) - 70.0) / 10.0
    if condizione == "minimo_52s":
        return 2.4
    if condizione == "massimo_52s":
        return 1.6
    # La media a 200: solo il giorno dell'ATTRAVERSAMENTO, perche' «sopra la
    # media» e' vero per meta' del catalogo e non e' una notizia.
    return 2.2 if entrato_oggi else 0.0


def _livelli(simbolo: str, nome: str, origine: str, c: list[float]) -> list[Candidata]:
    out: list[Candidata] = []
    if len(c) <= ss._SCALDO + 2:
        return out
    for condizione, (frase, perche) in _FRASI_LIVELLO.items():
        stato, valori = ss._stato_livello(c, condizione)
        if not stato[-1]:
            continue
        entrato_oggi = stato[-2] is False
        p = _punteggio_livello(condizione, valori[-1], entrato_oggi)
        if p <= 0:
            continue
        out.append(Candidata(
            simbolo, nome, origine, condizione, p,
            f"Cosa ha fatto {nome} nelle 21 sedute {frase}?",
            perche(valori[-1] if valori[-1] is not None else 0.0),
            {"simbolo": simbolo, "modello": "dopo_livello", "condizione": condizione, "orizzonte": "21"},
        ))
    return out


#: Il massimo storico deve stare in quest'ultimo anno di sedute.
SEDUTE_CALO_RECENTE = 252
#: Categorie di mercato per cui «il calo dal massimo» non ha senso: il VIX non
#: e' un prezzo che si possiede, il suo massimo e' un picco di paura.
NIENTE_CALI = frozenset({"^VIX"})


def _calo_dal_massimo(simbolo: str, nome: str, origine: str, c: list[float]) -> list[Candidata]:
    """Solo con la storia intera (i mercati): su 320 barre il «massimo» non e'
    quello storico. E solo un calo RECENTE: col massimo storico di piu' di un
    anno fa (il gas naturale nel 2005, Ethereum nel 2021) il calo non e' una
    cosa che succede oggi, e' lo stato del mercato da anni."""
    if len(c) < 500:
        return []
    picco = max(c)
    # L'ULTIMA volta al massimo, non la prima: un massimo toccato di nuovo
    # quest'anno e' un massimo di quest'anno.
    if len(c) - 1 - c[::-1].index(picco) < len(c) - SEDUTE_CALO_RECENTE:
        return []
    dd = c[-1] / picco - 1.0 if picco > 0 else 0.0
    soglia = _soglia(dd, (10, 20, 30, 50))
    if dd > -0.10 or soglia is None:
        return []
    return [Candidata(
        simbolo, nome, origine, "cali", 1.5 + abs(dd) * 5,
        f"Quanto sono durati i cali oltre il {soglia}% di {nome}, e quanto ci hanno messo a recuperare?",
        f"Oggi {_pct(dd)} dal massimo storico",
        {"simbolo": simbolo, "modello": "cali", "soglia_cali": str(soglia)},
    )]


#: Un giorno che sale o scende oltre questa frazione, nelle ultime sedute, e'
#: quasi sempre un dato rotto (uno split non rettificato, una barra sbagliata):
#: SOXX il 3/12/2026 aveva +188% e poi −70% in due sedute. Una domanda costruita
#: su quella serie proporrebbe un «calo del 50% in un mese» che non e' successo.
SALTO_SOSPETTO = 0.5
SEDUTE_CONTROLLO_SALTI = 30


def serie_sospetta(c: list[float]) -> bool:
    coda = c[-SEDUTE_CONTROLLO_SALTI - 1:]
    return any(a > 0 and abs(b / a - 1.0) > SALTO_SOSPETTO for a, b in zip(coda, coda[1:], strict=False))


def candidate_di(simbolo: str, nome: str, origine: str, c: list[float], *, storia_intera: bool) -> list[Candidata]:
    if serie_sospetta(c):
        return []
    out = _movimenti(simbolo, nome, origine, c) + _livelli(simbolo, nome, origine, c)
    if storia_intera and simbolo not in NIENTE_CALI:
        out += _calo_dal_massimo(simbolo, nome, origine, c)
    for x in out:
        x.punteggio += BONUS[origine]
    return out


def scegli(candidate: list[Candidata], massimo: int = MAX_DOMANDE) -> list[Candidata]:
    """Una per simbolo (la piu' insolita), al massimo MAX_PER_TIPO per tipo."""
    migliori: dict[str, Candidata] = {}
    for x in sorted(candidate, key=lambda x: -x.punteggio):
        migliori.setdefault(x.simbolo, x)
    out: list[Candidata] = []
    per_tipo: dict[str, int] = {}
    for x in sorted(migliori.values(), key=lambda x: -x.punteggio):
        if per_tipo.get(x.tipo, 0) >= MAX_PER_TIPO:
            continue
        per_tipo[x.tipo] = per_tipo.get(x.tipo, 0) + 1
        out.append(x)
        if len(out) >= massimo:
            break
    return out


# ─── Le fonti ──────────────────────────────────────────────────────────────

def _posizioni(db: Session) -> list[tuple[str, str]]:
    from app.models import Stock  # noqa: PLC0415
    from app.models.etoro import EtoroPosizione, EtoroStrumento  # noqa: PLC0415

    righe = db.execute(
        select(Stock.ticker, Stock.name)
        .join(EtoroStrumento, EtoroStrumento.stock_id == Stock.id)
        .join(EtoroPosizione, EtoroPosizione.instrument_id == EtoroStrumento.instrument_id)
        .where(EtoroPosizione.chiusa_il.is_(None)).distinct()
    ).all()
    return [(t, n or t) for t, n in righe]


def _barre_titoli(db: Session, giorni: int = 480) -> dict[str, tuple[str, list[float]]]:
    """Le ultime chiusure di ogni titolo del catalogo, in una query sola."""
    from app.models import OhlcvDaily, Stock  # noqa: PLC0415

    da = date.today() - timedelta(days=giorni)
    righe = db.execute(
        select(Stock.ticker, Stock.name, OhlcvDaily.close)
        .join(OhlcvDaily, OhlcvDaily.stock_id == Stock.id)
        .where(OhlcvDaily.date >= da).order_by(Stock.ticker, OhlcvDaily.date)
    ).all()
    out: dict[str, tuple[str, list[float]]] = {}
    for t, n, c in righe:
        if c is None:
            continue
        out.setdefault(t, (n or t, []))[1].append(float(c))
    return {t: (n, c[-BARRE_TITOLI:]) for t, (n, c) in out.items()}


def calcola(db: Session) -> list[dict]:
    from app.api.market import TUTTI_I_MERCATI  # noqa: PLC0415

    candidate: list[Candidata] = []
    titoli = _barre_titoli(db)
    try:
        posizioni = {t for t, _n in _posizioni(db)}
    except Exception as e:  # noqa: BLE001 — senza posizioni le domande restano valide
        logger.warning(f"[studio domande] posizioni non lette: {e}")
        db.rollback()
        posizioni = set()
    for t, (nome, c) in titoli.items():
        try:
            candidate += candidate_di(t, nome, "posizione" if t in posizioni else "titolo", c, storia_intera=False)
        except Exception as e:  # noqa: BLE001 — un titolo non ferma gli altri
            logger.warning(f"[studio domande] {t}: {e}")
    for simbolo, nome, *_resto in TUTTI_I_MERCATI:
        try:
            s = ss.serie_di(db, simbolo)
            if s is not None:
                candidate += candidate_di(simbolo, nome, "mercato", s.chiusure, storia_intera=True)
        except Exception as e:  # noqa: BLE001
            logger.warning(f"[studio domande] {simbolo}: {e}")
    return [{"simbolo": x.simbolo, "nome": x.nome, "origine": x.origine, "tipo": x.tipo,
             "domanda": x.domanda, "oggi": x.oggi, "parametri": x.parametri}
            for x in scegli(candidate)]


_CACHE: tuple[float, list[dict]] | None = None
_LOCK = threading.Lock()
_IN_CORSO = False


def ricalcola() -> None:
    """Calcola con una sessione propria e aggiorna la cache. Misurato in
    produzione il 3/12/2026: ~45 s a freddo per le serie dei mercati e ~10 s
    per il catalogo, troppo per una richiesta."""
    global _CACHE, _IN_CORSO  # noqa: PLW0603
    from app.core.db import SessionLocal  # noqa: PLC0415

    try:
        with SessionLocal() as db:
            out = calcola(db)
        _CACHE = (time.monotonic(), out)
        logger.info(f"[studio domande] {len(out)} domande di oggi")
    except Exception as e:  # noqa: BLE001 — la pagina resta con le domande di prima
        logger.warning(f"[studio domande] calcolo fallito: {e}")
    finally:
        with _LOCK:
            _IN_CORSO = False


def avvia_ricalcolo() -> None:
    """Un calcolo alla volta, in un thread. ⚠️ Sotto pytest sul posto: un
    thread sopravviverebbe al test e userebbe la sessione del successivo (la
    nota su `settori-boot-warm` in CLAUDE.md)."""
    global _IN_CORSO  # noqa: PLW0603
    with _LOCK:
        if _IN_CORSO:
            return
        _IN_CORSO = True
    if os.environ.get("PYTEST_CURRENT_TEST"):
        ricalcola()
        return
    threading.Thread(target=ricalcola, name="studio-domande", daemon=True).start()


def domande_di_oggi() -> dict:
    """Le domande in cache, subito. Se mancano si avvia il calcolo e si dice
    che sono in preparazione; se sono vecchie si danno lo stesso e si
    ricalcolano dietro."""
    if _CACHE is None:
        avvia_ricalcolo()
        if _CACHE is None:
            return {"domande": [], "in_preparazione": True}
    elif time.monotonic() - _CACHE[0] >= DURATA_CACHE_S:
        avvia_ricalcolo()
    return {"domande": _CACHE[1], "in_preparazione": False}
