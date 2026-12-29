"""La pagina Studio: statistica storica di un simbolo (FA-157).

Una rotta per modello, tutte GET e quindi leggibili anche dal server MCP. La
risposta e' un dizionario libero (`dict`) perche' i tre modelli hanno forme
diverse; il proprietario della forma e' `studio_service`, e il frontend la
tipizza per modello. Fa eccezione `dopo_segnale` (FA-202): riusa la cella del
pannello delle prestazioni, quindi ha uno schema (`app/schemas/studio.py`).
"""
from __future__ import annotations

from datetime import UTC, datetime
from functools import partial
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, require_json
from app.core.config import settings
from app.models import Stock, StudioSalvato, User
from app.models.studio import NOME_MAX, SIMBOLO_MAX
from app.schemas.studio import DopoSegnaleOut, MultipliOut, StoriaSegnaliOut
from app.services import legame_service as lg
from app.services import replay_segnali_service as replay
from app.services import studio_multipli_service as sm
from app.services import studio_segnali_service as sseg
from app.services import studio_service as ss
from app.services import studio_tentativi_service as sts
from app.signals.detectors.registry import DETECTORS
from app.signals.signal_scan_service import BARRE_FINESTRA, NON_EMESSI

router = APIRouter(prefix="/api/studio", tags=["studio"])


def _serie(db: Session, simbolo: str) -> ss.Serie:
    s = ss.serie_di(db, simbolo)
    if s is None or len(s.chiusure) < 30:
        raise HTTPException(status_code=404, detail=f"Nessuna storia per {simbolo}")
    return s


def _riferimento(db: Session, netto: str) -> ss.Serie:
    rif = ss.serie_di(db, netto)
    if rif is None:
        raise HTTPException(status_code=404, detail=f"Nessuna storia per {netto}")
    return rif


def _abbastanza_in_comune(s: ss.Serie, netto: str) -> None:
    if len(s.chiusure) < 30:
        raise HTTPException(status_code=404, detail=f"Troppe poche date in comune con {netto}")


def _al_netto(db: Session, s: ss.Serie, netto: str | None) -> tuple[ss.Serie, list[float] | None]:
    """FA-197: la serie ristretta alle date comuni e il rapporto col
    riferimento, o la serie com'e' se non si chiede il netto."""
    if not netto:
        return s, None
    sub, rapporto = ss.allinea_al_netto(s, _riferimento(db, netto))
    _abbastanza_in_comune(sub, netto)
    return sub, rapporto


def _rapporto(db: Session, s: ss.Serie, netto: str) -> ss.Serie:
    r = ss.rapporto_di(s, _riferimento(db, netto))
    _abbastanza_in_comune(r, netto)
    return r


_SU_PATTERN = "^(prezzo|rapporto)$"


def _serie_di_studio(db: Session, simbolo: str, netto: str | None,
                     su: str) -> tuple[ss.Serie, list[float] | None]:
    """FA-203: la serie su cui sta la condizione e, se diversa, quella su cui
    si misura l'esito. `su=prezzo`: condizione su A (esito sul rapporto se c'e'
    `netto`, FA-197). `su=rapporto`: condizione ed esito sul rapporto."""
    if su != "rapporto":
        return _al_netto(db, _serie(db, simbolo), netto)
    if not netto:
        raise HTTPException(status_code=422, detail="su=rapporto richiede netto")
    if netto.strip().upper() == simbolo.strip().upper():
        raise HTTPException(status_code=422,
                            detail="scegli un simbolo diverso: il rapporto con se stesso e' costante")
    return _rapporto(db, _serie(db, simbolo), netto), None


def _intestazione(simbolo: str, netto: str | None, su: str, s: ss.Serie) -> dict[str, Any]:
    """Di che cosa parla la risposta, e su quante sedute e' stata calcolata."""
    return {"simbolo": simbolo.upper(), "netto": netto.upper() if netto else None, "su": su,
            "dal": s.date[0].isoformat(), "al": s.date[-1].isoformat(), "sedute_comuni": len(s.date)}


_CONTESTO_PATTERN = "^(vix_alto|vix_basso|curva_invertita|curva_positiva)$"

#: I modelli che contano i tentativi (FA-200). La sensibilita' no: la griglia
#: accompagna «dopo un movimento» da sola, non e' una domanda scelta.
MODELLI = ("dopo_movimento", "dopo_livello", "cono", "stagionalita", "evento", "primo_passaggio", "cali",
           "dopo_segnale", "legame")
_MODELLO_PATTERN = "^(" + "|".join(MODELLI) + ")$"
#: FA-202: tutti i detector, anche quelli non piu' emessi: la loro storia e' nel magazzino.
_DETECTOR_PATTERN = "^(" + "|".join(d.name for d in DETECTORS) + ")$"


def _sola_lettura(request: Request) -> bool:
    """La richiesta porta il solo token del server MCP, che non fa scritture ne'
    avvia calcoli."""
    bearer = request.headers.get("authorization", "").lower().startswith("bearer ")
    return bearer and not request.cookies.get(settings.session_cookie_name)


def _tentativo(request: Request, db: Session, modello: str, simbolo: str, **parametri: Any) -> None:
    """FA-200: un calcolo riuscito lascia un tentativo, DOPO il calcolo e senza
    poterlo far fallire (`registra` non solleva).

    I parametri sono quelli RISOLTI dalla rotta, non la query grezza: «-5» e
    «-5.0», o un orizzonte omesso e lo stesso scritto per esteso, sono la
    stessa domanda. Una richiesta del server MCP (token Bearer, nessun cookie
    di sessione) non scrive: quel token e' di sola lettura per costruzione."""
    if _sola_lettura(request):
        return
    sts.registra(db, simbolo, modello, parametri)


def _parametro_su(su: str) -> dict[str, str]:
    """`su` entra nell'impronta SOLO quando vale `rapporto`: con `su=prezzo`
    le domande gia' registrate devono restare la stessa variante."""
    return {"su": su} if su == "rapporto" else {}


def _maiuscolo(v: str | None) -> str | None:
    return v.upper() if v else None


def _contesto(db: Session, nome: str | None) -> ss.ContestoMacro | None:
    """F5: il filtro di contesto macro, o 404 se la serie di stato non c'e'
    (si riempie con `app.scripts.backfill_macro_history`)."""
    if not nome:
        return None
    c = ss.contesto_macro(db, nome)
    if c is None:
        serie = ss.CONTESTI[nome][0]
        raise HTTPException(status_code=404, detail=f"Serie macro {serie} non disponibile per il contesto {nome}")
    return c


def _dopo_livello(db: Session, simbolo: str, *, condizione: str, orizzonte: int, netto: str | None,
                  su: str, contesto: str | None,
                  macro: ss.ContestoMacro | None = None) -> tuple[dict[str, Any], dict[str, Any]]:
    """La risposta di «dopo un livello» per un simbolo e i parametri della sua
    variante (FA-200). Proprietario unico: lo usano la rotta del modello e i
    multipli, che cosi' non possono divergere. `macro` e' il contesto gia'
    letto, per non rileggerlo a ogni simbolo."""
    s, esiti = _serie_di_studio(db, simbolo, netto, su)
    out = {**_intestazione(simbolo, netto, su, s), **ss.dopo_livello(
        s, condizione=condizione, orizzonte=orizzonte, esiti=esiti,
        contesto=macro or _contesto(db, contesto))}
    return out, {"condizione": condizione, "orizzonte": orizzonte, "netto": _maiuscolo(netto),
                 "contesto": contesto, **_parametro_su(su)}


def _dopo_movimento(db: Session, simbolo: str, *, sedute: int, soglia_pct: float, orizzonte: int,
                    netto: str | None, su: str, contesto: str | None,
                    macro: ss.ContestoMacro | None = None) -> tuple[dict[str, Any], dict[str, Any]]:
    """Come `_dopo_livello`, per «dopo un movimento»."""
    s, esiti = _serie_di_studio(db, simbolo, netto, su)
    out = {**_intestazione(simbolo, netto, su, s), **ss.dopo_movimento(
        s, sedute=sedute, soglia_pct=soglia_pct, orizzonte=orizzonte, esiti=esiti,
        contesto=macro or _contesto(db, contesto))}
    return out, {"sedute": sedute, "soglia_pct": soglia_pct, "orizzonte": orizzonte,
                 "netto": _maiuscolo(netto), "contesto": contesto, **_parametro_su(su)}


def _soglia_valida(soglia_pct: float) -> None:
    if soglia_pct == 0:
        raise HTTPException(status_code=422, detail="soglia_pct non puo' essere zero")


@router.get("/domande_di_oggi")
def domande_di_oggi(_user: User = Depends(get_current_user)) -> dict[str, Any]:
    """Le domande di partenza la cui condizione e' vera oggi: posizioni aperte,
    mercati, catalogo. Ognuna con i parametri dello studio e il perche'.
    Calcolate dietro: alla prima richiesta `in_preparazione` e' vero."""
    from app.services import studio_domande_oggi  # noqa: PLC0415

    return studio_domande_oggi.domande_di_oggi()


@router.get("/dopo_livello")
def dopo_livello(
    request: Request,
    simbolo: str,
    condizione: str = Query(..., pattern="^(" + "|".join(ss.CONDIZIONI_LIVELLO) + ")$"),
    orizzonte: int = Query(21, ge=1, le=252),
    netto: str | None = None,
    su: str = Query("prezzo", pattern=_SU_PATTERN),
    contesto: str | None = Query(None, pattern=_CONTESTO_PATTERN),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """F4: le `orizzonte` sedute dopo che il prezzo ENTRA in uno stato tecnico
    (primo giorno in cui la condizione diventa vera, non ogni giorno dentro)."""
    out, variante = _dopo_livello(db, simbolo, condizione=condizione, orizzonte=orizzonte,
                                  netto=netto, su=su, contesto=contesto)
    _tentativo(request, db, "dopo_livello", simbolo, **variante)
    return out


@router.get("/cono")
def cono(
    request: Request,
    simbolo: str,
    orizzonte: int = Query(21, ge=1, le=252),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """F7: la distribuzione passata dei rendimenti a 1..orizzonte sedute.
    Descrittiva, non una previsione."""
    out = {"simbolo": simbolo.upper(), **ss.cono(_serie(db, simbolo), orizzonte=orizzonte)}
    _tentativo(request, db, "cono", simbolo, orizzonte=orizzonte)
    return out


@router.get("/dopo_movimento")
def dopo_movimento(
    request: Request,
    simbolo: str,
    sedute: int = Query(5, ge=1, le=63),
    soglia_pct: float = Query(-10.0, ge=-90, le=500),
    orizzonte: int = Query(21, ge=1, le=252),
    netto: str | None = None,
    su: str = Query("prezzo", pattern=_SU_PATTERN),
    contesto: str | None = Query(None, pattern=_CONTESTO_PATTERN),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    _soglia_valida(soglia_pct)
    out, variante = _dopo_movimento(db, simbolo, sedute=sedute, soglia_pct=soglia_pct,
                                    orizzonte=orizzonte, netto=netto, su=su, contesto=contesto)
    _tentativo(request, db, "dopo_movimento", simbolo, **variante)
    return out


@router.get("/multipli", response_model=MultipliOut)
def multipli(
    request: Request,
    simbolo: str,
    altri: str = Query(..., max_length=120),
    modello: str = Query(..., pattern="^(dopo_movimento|dopo_livello)$"),
    condizione: str | None = Query(None, pattern="^(" + "|".join(ss.CONDIZIONI_LIVELLO) + ")$"),
    sedute: int = Query(5, ge=1, le=63),
    soglia_pct: float = Query(-10.0, ge=-90, le=500),
    orizzonte: int = Query(21, ge=1, le=252),
    netto: str | None = None,
    su: str = Query("prezzo", pattern=_SU_PATTERN),
    contesto: str | None = Query(None, pattern=_CONTESTO_PATTERN),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """FA-203: la stessa domanda su 2-4 simboli (`simbolo` piu' `altri`,
    separati da virgole). Ogni voce e' la risposta del modello singolo e conta
    come una variante; un simbolo senza storia porta `errore` e non ne conta
    nessuna."""
    simboli = sm.elenco_simboli(simbolo, altri)
    if not sm.SIMBOLI_MIN <= len(simboli) <= sm.SIMBOLI_MAX:
        raise HTTPException(status_code=422,
                            detail=f"servono da {sm.SIMBOLI_MIN} a {sm.SIMBOLI_MAX} simboli diversi")
    # Gli errori della DOMANDA valgono per tutta la richiesta e si controllano
    # qui; dentro il ciclo restano solo quelli di un singolo simbolo.
    if su == "rapporto" and not netto:
        raise HTTPException(status_code=422, detail="su=rapporto richiede netto")
    if netto and len(_riferimento(db, netto).chiusure) < 30:
        raise HTTPException(status_code=404, detail=f"Troppe poche date in comune con {netto}")
    macro = _contesto(db, contesto)
    if modello == "dopo_movimento":
        _soglia_valida(soglia_pct)
        calcola = partial(_dopo_movimento, sedute=sedute, soglia_pct=soglia_pct)
    else:
        if condizione is None:
            raise HTTPException(status_code=422, detail="dopo_livello richiede condizione")
        calcola = partial(_dopo_livello, condizione=condizione)

    voci: list[dict[str, Any]] = []
    varianti_da_registrare: list[tuple[str, dict[str, Any]]] = []
    for t in simboli:
        # Al netto di se stesso ogni esito e' zero per costruzione, anche con
        # la condizione sul prezzo: non e' una cella da mettere accanto alle altre.
        if netto and t == netto.strip().upper():
            voci.append({"simbolo": t, "errore": "è il riferimento: scegli un simbolo diverso",
                         "risultato": None})
            continue
        try:
            out, variante = calcola(db, t, orizzonte=orizzonte, netto=netto, su=su,
                                    contesto=contesto, macro=macro)
        except HTTPException as e:
            voci.append({"simbolo": t, "errore": str(e.detail), "risultato": None})
            continue
        voci.append({"simbolo": t, "errore": None, "risultato": out})
        varianti_da_registrare.append((t, variante))
    for t, variante in varianti_da_registrare:
        _tentativo(request, db, modello, t, **variante)
    riusciti = [t for t, _v in varianti_da_registrare]
    return {"modello": modello, "voci": voci, "scala": sm.scala_comune(voci),
            "simboli_guardati": len(riusciti),
            "tentativi": sum(sts.varianti(db, t, modello) for t in riusciti), "giorni": sts.GIORNI}


@router.get("/sensibilita")
def sensibilita(
    simbolo: str,
    sedute: int = Query(5, ge=1, le=63),
    soglia_pct: float = Query(-10.0, ge=-90, le=500),
    netto: str | None = None,
    su: str = Query("prezzo", pattern=_SU_PATTERN),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """La stessa domanda di `dopo_movimento` su soglie e orizzonti vicini, con
    la correzione per famiglia su tutte le celle."""
    _soglia_valida(soglia_pct)
    s, esiti = _serie_di_studio(db, simbolo, netto, su)
    return {**_intestazione(simbolo, netto, su, s),
            "sedute": sedute, **ss.sensibilita(s, sedute=sedute, soglia_pct=soglia_pct, esiti=esiti)}


@router.get("/stagionalita")
def stagionalita(
    request: Request,
    simbolo: str,
    netto: str | None = None,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    s = _serie(db, simbolo)
    # Al netto, la stagionalita' e' quella del rapporto: i mesi in cui il
    # simbolo ha fatto meglio o peggio del riferimento.
    if netto:
        s = _rapporto(db, s, netto)
    out = {"simbolo": simbolo.upper(), "netto": netto.upper() if netto else None, **ss.stagionalita(s)}
    _tentativo(request, db, "stagionalita", simbolo, netto=_maiuscolo(netto))
    return out


@router.get("/evento")
def evento(
    request: Request,
    simbolo: str,
    tipo: str = Query("trimestrali", pattern="^(trimestrali|macro)$"),
    serie_macro: str | None = None,
    sorpresa: str = Query("tutte", pattern="^(tutte|battute|mancate|sopra|sotto)$"),
    orizzonte: int = Query(5, ge=1, le=ss.DOPO),
    netto: str | None = None,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """`tipo=trimestrali`: le trimestrali passate del titolo. `tipo=macro` con
    `serie_macro` (id FRED, es. CPIAUCSL): i rilasci di quella serie.
    `sorpresa`: per le trimestrali «battute» o «mancate» rispetto alla stima
    dell'EPS; per le macro «sopra» o «sotto» il consenso. Un valore delle
    trimestrali su una macro e' ignorato."""
    sorprese = consenso = None
    if tipo == "macro":
        if not serie_macro:
            raise HTTPException(status_code=422, detail="serve serie_macro")
        filtro = sorpresa if sorpresa in ("sopra", "sotto") else "tutte"
        date_, consenso = ss.date_macro_e_sorprese(db, serie_macro, filtro)
        applicata = None if filtro == "tutte" else filtro
    else:
        if sorpresa in ("sopra", "sotto"):
            raise HTTPException(status_code=422, detail="per le trimestrali la sorpresa è battute o mancate")
        date_, sorprese = ss.date_trimestrali_e_sorprese(db, simbolo, sorpresa)
        applicata = sorpresa
    s, esiti = _al_netto(db, _serie(db, simbolo), netto)
    out = {"simbolo": simbolo.upper(), "tipo": tipo, "serie_macro": serie_macro,
           "sorpresa": applicata, "sorprese": sorprese, "consenso": consenso,
           "netto": netto.upper() if netto else None,
           "eventi": len(date_), **ss.evento(s, date_, orizzonte=orizzonte, esiti=esiti)}
    # `eventi` conta le date note, anche future o senza prezzi.
    out["casi_misurati"] = out["a_orizzonte"]["casi"]
    _tentativo(request, db, "evento", simbolo, tipo=tipo,
               serie_macro=_maiuscolo(serie_macro) if tipo == "macro" else None,
               sorpresa=applicata, orizzonte=orizzonte, netto=_maiuscolo(netto))
    return out


@router.get("/primo_passaggio")
def primo_passaggio(
    request: Request,
    simbolo: str,
    lato: str = Query("long", pattern="^(long|short)$"),
    target_pct: float = Query(8.0, gt=0, le=200),
    stop_pct: float = Query(5.0, gt=0, le=90),
    orizzonte: int = Query(21, ge=1, le=252),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """FA-196: entro `orizzonte` sedute, prima il target o prima lo stop?"""
    out = {"simbolo": simbolo.upper(), **ss.primo_passaggio(
        _serie(db, simbolo), lato=lato, target_pct=target_pct, stop_pct=stop_pct, orizzonte=orizzonte)}
    _tentativo(request, db, "primo_passaggio", simbolo, lato=lato, target_pct=target_pct,
               stop_pct=stop_pct, orizzonte=orizzonte)
    return out


@router.get("/cali")
def cali(
    request: Request,
    simbolo: str,
    soglia_pct: float = Query(10.0, ge=2, le=90),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """FA-198: i cali oltre la soglia, i tempi di recupero, il calo di oggi."""
    out = {"simbolo": simbolo.upper(), **ss.cali_e_recuperi(_serie(db, simbolo), soglia_pct=soglia_pct)}
    _tentativo(request, db, "cali", simbolo, soglia_pct=soglia_pct)
    return out


@router.get("/legame")
def legame(
    request: Request,
    simbolo: str,
    contro: str = "^GSPC",
    finestra: int = 60,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """FA-215: quanto si muove `simbolo` col riferimento `contro`: beta e
    correlazione dell'ultima finestra, accanto a quelle passate. Descrive."""
    simbolo, contro = simbolo.strip().upper(), contro.strip().upper()
    if finestra not in lg.FINESTRE:
        raise HTTPException(status_code=422, detail=f"finestra ammessa: {', '.join(map(str, lg.FINESTRE))}")
    if simbolo == contro:
        raise HTTPException(status_code=422, detail="scegli un riferimento diverso dal simbolo")
    out = lg.legame(_serie(db, simbolo), _riferimento(db, contro), finestra=finestra)
    if out is None:
        raise HTTPException(status_code=404, detail=f"Troppe poche date in comune con {contro}")
    _tentativo(request, db, "legame", simbolo, contro=contro, finestra=finestra)
    return {"simbolo": simbolo, "contro": contro, "finestra": finestra, **out}


@router.get("/dopo_segnale", response_model=DopoSegnaleOut)
def dopo_segnale(
    request: Request,
    simbolo: str,
    detector: str = Query(..., pattern=_DETECTOR_PATTERN),
    tono: str | None = Query(None, pattern="^(bull|bear)$"),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """FA-202: che cosa e' successo dopo i segnali passati di un detector, sul
    titolo (caso per caso), nel suo settore e in tutto l'universo, contro il
    controllo abbinato. Segnali emessi davvero, non una simulazione; il
    verdetto sta solo sull'universo all'orizzonte proprio."""
    s = db.scalars(select(Stock).where(Stock.ticker == simbolo.strip().upper()).limit(1)).first()
    if s is None:
        raise HTTPException(status_code=404, detail=f"{simbolo} non e' un titolo del catalogo: solo i titoli hanno segnali")
    out = sseg.dopo_segnale(db, s, detector=detector, tono=tono)
    _tentativo(request, db, "dopo_segnale", s.ticker, detector=detector, tono=tono)
    return out


@router.get("/storia_segnali", response_model=StoriaSegnaliOut)
def storia_segnali(
    request: Request,
    simbolo: str,
    detector: str = Query(..., pattern=_DETECTOR_PATTERN),
    tono: str = Query(..., pattern="^(bull|bear)$"),
    riprova: bool = False,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """FA-208: i detector di OGGI applicati alla storia lunga del titolo, contro
    la storia dello stesso titolo. Il calcolo dura alcuni minuti, gira in un
    processo a parte e si segue da `stato`; `riprova=1` rilancia un fallito.
    Il verso e' obbligatorio: sommare i due contro la stessa base non ha senso."""
    s = db.scalars(select(Stock).where(Stock.ticker == simbolo.strip().upper()).limit(1)).first()
    if s is None:
        raise HTTPException(status_code=404, detail=f"{simbolo} non e' un titolo del catalogo: solo i titoli hanno segnali")
    if detector in replay.SU_FONDAMENTALI:
        raise HTTPException(status_code=422, detail="questo segnale nasce dai fondamentali, che non hanno storia puntuale")
    if detector in NON_EMESSI:
        raise HTTPException(status_code=422, detail="il motore non emette più questo segnale")
    serie = ss.serie_di(db, s.ticker)
    if serie is None or len(serie.date) < BARRE_FINESTRA:
        raise HTTPException(status_code=422, detail=f"servono almeno {BARRE_FINESTRA} sedute di storia")
    out = replay.storia_segnali(db, s.ticker, serie, detector=detector, tono=tono,
                                puo_avviare=not _sola_lettura(request), riprova=riprova)
    if out["stato"] == "pronto":
        _tentativo(request, db, "dopo_segnale", s.ticker, detector=detector, tono=tono)
    return out


@router.get("/serie_macro")
def serie_macro(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[dict[str, Any]]:
    """FA-199 (D-83): le serie macro con almeno un rilascio, per nome. Prima il
    modulo chiedeva l'ID FRED a memoria («CPIAUCSL»)."""
    from sqlalchemy import func, select  # noqa: PLC0415

    from app.models import MacroReleaseDate, MacroSeries  # noqa: PLC0415

    righe = db.execute(
        select(MacroSeries.fred_series_id, MacroSeries.label, func.count(MacroReleaseDate.id))
        .join(MacroReleaseDate, MacroReleaseDate.series_id == MacroSeries.id)
        .group_by(MacroSeries.fred_series_id, MacroSeries.label)
        .order_by(MacroSeries.label)
    ).all()
    return [{"id": i, "nome": n, "rilasci": c} for i, n, c in righe]



# ── FA-200: il contatore delle varianti e gli studi salvati ─────────────────


@router.get("/tentativi")
def tentativi(
    simbolo: str,
    modello: str = Query(..., pattern=_MODELLO_PATTERN),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Le varianti distinte della domanda (simbolo, modello) negli ultimi 30
    giorni, e la probabilita' che almeno una esca «diversa dalla base» per
    caso (1 - 0,95^n, approssimazione per prove indipendenti)."""
    n = sts.varianti(db, simbolo, modello)
    return {"simbolo": simbolo.upper(), "modello": modello, "giorni": sts.GIORNI,
            "varianti": n, "probabilita_falso": sts.probabilita_falso(n)}


#: Tetti sui parametri di uno studio salvato: sono quelli di un URL dello
#: Studio (una decina di chiavi brevi), non un deposito di JSON libero.
PARAMETRI_MAX = 20
CHIAVE_MAX = 32
VALORE_MAX = 64


class StudioSalvatoIn(BaseModel):
    nome: str = Field(..., max_length=NOME_MAX)
    simbolo: str = Field(..., max_length=SIMBOLO_MAX)
    modello: str = Field(..., pattern=_MODELLO_PATTERN)
    #: I parametri dell'URL che riaprono lo studio.
    parametri: dict[str, str] = Field(..., max_length=PARAMETRI_MAX)

    @field_validator("nome", "simbolo")
    @classmethod
    def _non_vuoto(cls, v: str) -> str:
        # Il controllo va DOPO la pulizia: «   » passerebbe un min_length=1.
        v = v.strip()
        if not v:
            raise ValueError("non puo' essere vuoto")
        return v

    @model_validator(mode="after")
    def _parametri_coerenti(self) -> StudioSalvatoIn:
        """L'elenco mostra il nome e il link apre i parametri: se dicessero un
        simbolo o un modello diverso dalle colonne, la riga riaprirebbe uno
        studio diverso da quello che dichiara."""
        self.simbolo = self.simbolo.upper()
        for k, v in self.parametri.items():
            if len(k) > CHIAVE_MAX or len(v) > VALORE_MAX:
                raise ValueError(f"parametro troppo lungo: {k[:CHIAVE_MAX]}")
        if self.parametri.get("simbolo", self.simbolo).strip().upper() != self.simbolo:
            raise ValueError("il simbolo dei parametri non coincide con quello dello studio")
        if self.parametri.get("modello", self.modello) != self.modello:
            raise ValueError("il modello dei parametri non coincide con quello dello studio")
        return self


class StudioSalvatoOut(BaseModel):
    id: int
    nome: str
    simbolo: str
    modello: str
    parametri: dict[str, str]
    creato_il: datetime


def _out(s: StudioSalvato) -> StudioSalvatoOut:
    return StudioSalvatoOut(id=s.id, nome=s.nome, simbolo=s.simbolo, modello=s.modello,
                            parametri=s.parametri, creato_il=s.creato_il)


@router.get("/salvati", response_model=list[StudioSalvatoOut])
def elenco_salvati(
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[StudioSalvatoOut]:
    righe = db.scalars(select(StudioSalvato).order_by(StudioSalvato.creato_il.desc(), StudioSalvato.id.desc()))
    return [_out(s) for s in righe]


@router.post("/salvati", response_model=StudioSalvatoOut, status_code=201,
             dependencies=[Depends(require_json)])
def salva(
    corpo: StudioSalvatoIn,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> StudioSalvatoOut:
    s = StudioSalvato(nome=corpo.nome, simbolo=corpo.simbolo, modello=corpo.modello,
                      parametri=corpo.parametri, creato_il=datetime.now(UTC))
    db.add(s)
    db.commit()
    db.refresh(s)
    return _out(s)


@router.delete("/salvati/{studio_id}", status_code=204, dependencies=[Depends(require_json)])
def cancella_salvato(
    studio_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> Response:
    s = db.get(StudioSalvato, studio_id)
    if s is None:
        raise HTTPException(status_code=404, detail="Studio salvato non trovato")
    db.delete(s)
    db.commit()
    return Response(status_code=204)
