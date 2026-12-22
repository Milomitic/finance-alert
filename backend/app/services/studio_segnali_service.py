"""Lo Studio su un segnale del motore (FA-202): che cosa e' successo dopo i
segnali passati dello stesso detector, sul titolo, nel suo settore e in tutto
l'universo.

Legge `esiti_orizzonti`, cioe' i segnali EMESSI dal motore, nato il 23/05/2026:
non e' una simulazione. `dal` e `al` sono ancore: per i pochi alert senza data
di emissione l'ancora e' la barra del segnale, che puo' precedere quel giorno.

La cella e' quella del pannello delle prestazioni
(`esiti_orizzonti_service.cella`), un proprietario solo: la riga dell'universo
qui e «per orizzonte» la' devono dire lo stesso numero, e un test lo pretende.

⚠️ Il verdetto sta solo sull'universo, all'orizzonte proprio del detector. Su un
titolo i casi sono due o tre in sette mesi, e un settore ha al massimo le
finestre dell'universo: undici settori per quattro orizzonti sarebbero
quarantaquattro occasioni di trovare rumore. Titolo e settore DESCRIVONO.

⚠️ Nessun filtro sull'archiviazione: segue l'eta' e l'utente, non la qualita',
e filtrare una misura d'efficacia su un campo cosi' la falsa
(`app/signals/CLAUDE.md`).
"""
from __future__ import annotations

from collections import defaultdict
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.models import Alert, EsitoOrizzonte, Stock
from app.services import esiti_orizzonti_service as eo
from app.services.detector_performance_service import _DEFAULT_MIN_N
from app.services.signal_drift_service import _horizon_days

#: Quanti segnali al massimo nell'elenco del titolo. Le celle li contano tutti.
MAX_CASI = 50


def _celle(righe: list, proprio: int, *, con_verdetto: bool) -> list[dict]:
    """Una cella per orizzonte presente, dal piu' corto, come `celle_per_detector`."""
    per_orizzonte: dict[int, list] = defaultdict(list)
    for r in righe:
        per_orizzonte[r.orizzonte].append(r)
    return [eo.cella(per_orizzonte[h], h, h == proprio, _DEFAULT_MIN_N, con_verdetto=con_verdetto)
            for h in eo.ORIZZONTI if h in per_orizzonte]


def _casi(righe: list) -> list[dict]:
    """I segnali del titolo, dal piu' recente, con un esito per orizzonte o None
    se non e' ancora maturato."""
    per_alert: dict[int, list] = defaultdict(list)
    for r in righe:
        per_alert[r.alert_id].append(r)
    ordinati = sorted(per_alert.items(), key=lambda kv: (kv[1][0].ancora, kv[0]), reverse=True)
    out = []
    for _aid, gruppo in ordinati[:MAX_CASI]:
        per_h = {r.orizzonte: r for r in gruppo}
        primo = gruppo[0]
        out.append({
            "data": primo.ancora.isoformat(), "tono": primo.tono, "ingresso": primo.ingresso,
            "esiti": {str(h): ({"rendimento": per_h[h].rendimento, "eccesso_controllo": per_h[h].eccesso_controllo}
                               if h in per_h else None) for h in eo.ORIZZONTI},
        })
    return out


def _in_attesa(db: Session, stock_id: int, detector: str, tono: str | None, oggi: date) -> int:
    """I segnali del titolo ancora senza nessun esito, che la maturazione cerca
    ancora: oltre `ETA_MASSIMA_GIORNI` la serie e' ferma, e un verso non
    determinato non si misura mai."""
    alert = db.execute(
        select(Alert).where(
            Alert.stock_id == stock_id, Alert.signal_name == detector,
            Alert.signal_date >= oggi - timedelta(days=eo.ETA_MASSIMA_GIORNI),
            ~exists(select(EsitoOrizzonte.id).where(EsitoOrizzonte.alert_id == Alert.id)),
        )
    ).scalars()
    toni = [eo._tono(a) for a in alert]
    return sum(1 for t in toni if t is not None and (tono is None or t == tono))


def dopo_segnale(db: Session, stock: Stock, *, detector: str, tono: str | None = None,
                 oggi: date | None = None) -> dict:
    """La risposta di `DopoSegnaleOut`. `tono` None = i due versi insieme."""
    # Una lettura per detector (indice su `detector`), poi divisa in memoria. Il
    # verso si filtra DOPO: `dal` e `al` dicono quanta storia ha il detector, e
    # per uno solo rialzista un verso ribassista li farebbe sparire. La giunzione
    # e' esterna: una riga senza titolo mancherebbe dall'universo e la parita'
    # col pannello delle prestazioni si romperebbe in silenzio.
    tutte = db.execute(
        select(EsitoOrizzonte.alert_id, EsitoOrizzonte.stock_id, EsitoOrizzonte.orizzonte, EsitoOrizzonte.tono,
               EsitoOrizzonte.ancora, EsitoOrizzonte.ingresso, EsitoOrizzonte.rendimento,
               EsitoOrizzonte.colpo_mediana, EsitoOrizzonte.colpo_controllo, EsitoOrizzonte.eccesso_controllo,
               Stock.sector)
        .outerjoin(Stock, Stock.id == EsitoOrizzonte.stock_id)
        .where(EsitoOrizzonte.detector == detector)
    ).all()
    righe = [r for r in tutte if tono is None or r.tono == tono]
    del_titolo = [r for r in righe if r.stock_id == stock.id]
    gruppi = [("titolo", del_titolo)]
    if stock.sector:
        gruppi.append(("settore", [r for r in righe if r.sector == stock.sector]))
    gruppi.append(("universo", righe))
    proprio = _horizon_days(detector)
    ancore = [r.ancora for r in tutte]
    return {
        "simbolo": stock.ticker, "detector": detector, "tono": tono, "settore": stock.sector or None,
        "orizzonte_proprio": proprio,
        "dal": min(ancore).isoformat() if ancore else None,
        "al": max(ancore).isoformat() if ancore else None,
        "ambiti": [{"ambito": nome, "celle": _celle(rr, proprio, con_verdetto=nome == "universo")}
                   for nome, rr in gruppi],
        "casi": _casi(del_titolo),
        "in_attesa": _in_attesa(db, stock.id, detector, tono, oggi or datetime.now(UTC).date()),
    }
