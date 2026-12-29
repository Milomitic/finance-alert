"""FA-208 fetta 1: il replay di un titolo da' le stesse emissioni della scansione.

La parita' si prova facendo girare la scansione VERA giorno per giorno (barre
inserite un giorno alla volta, orologio del giorno, poi maturazione e
archiviazione), e confrontando gli alert nati con le emissioni del replay.
"""
import json
import random
from datetime import UTC, date, datetime, timedelta

import pandas as pd
import pytest
from sqlalchemy import select

from app.core.config import settings
from app.models import Alert, OhlcvDaily, Stock
from app.services import alert_service, signal_outcome_service
from app.services.replay_segnali_service import replay
from app.services.scan_service import _load_ohlcv
from app.signals import signal_scan_service as scan
from app.signals.detectors.base import SignalMatch

N0 = scan.BARRE_FINESTRA


def _giorni(n: int) -> list[date]:
    out, g = [], date(2020, 1, 6)
    while len(out) < n:
        if g.weekday() < 5:
            out.append(g)
        g += timedelta(days=1)
    return out


def _serie(n: int, *, seme: int | None = None) -> pd.DataFrame:
    """In salita regolare, oppure (col seme) una passeggiata casuale."""
    caso = random.Random(seme)
    righe, c = [], 100.0
    for i, g in enumerate(_giorni(n)):
        if seme is None:
            c, escursione, volume = 100.0 + 0.1 * i, 1.0, 1000
        else:
            c = max(5.0, c * (1 + caso.gauss(0.0005, 0.022)))
            escursione, volume = c * 0.015, int(1000 * caso.choice([1, 1, 1, 4]))
        apertura = c if seme is None else c * (1 + caso.gauss(0, 0.012))
        righe.append({"date": g, "open": apertura, "high": max(apertura, c) + escursione,
                      "low": min(apertura, c) - escursione, "close": c, "volume": volume})
    return pd.DataFrame(righe)


def _scansione_vera(db, monkeypatch, serie: pd.DataFrame) -> list[tuple[str, str, date]]:
    """Gli alert nati scandendo la serie un giorno alla volta."""
    titolo = Stock(ticker="REP", exchange="NASDAQ", name="Replay", country="US")
    db.add(titolo)
    db.flush()

    def barra(r) -> OhlcvDaily:
        return OhlcvDaily(stock_id=titolo.id, date=r.date, open=r.open, high=r.high,
                          low=r.low, close=r.close, volume=r.volume)

    righe = list(serie.itertuples())
    db.add_all(barra(r) for r in righe[:N0 - 1])
    for r in righe[N0 - 1:]:
        db.add(barra(r))
        db.commit()
        adesso = datetime(r.date.year, r.date.month, r.date.day, 22, tzinfo=UTC)

        class Orologio(datetime):
            @classmethod
            def now(cls, tz=None, _a=adesso):
                return _a

        monkeypatch.setattr(scan, "datetime", Orologio)
        scan.evaluate_signals(db, titolo, _load_ohlcv(db, titolo.id))
        db.commit()
        signal_outcome_service.mature_outcomes(db)
        alert_service.archive_concluded_alerts(db, now=adesso)
    monkeypatch.setattr(scan, "datetime", datetime)
    out = [(a.signal_name, json.loads(a.snapshot)["tone"],
            date.fromisoformat(json.loads(a.snapshot)["first_emitted_at"][:10]))
           for a in db.execute(select(Alert)).scalars()]
    return sorted(out, key=lambda x: (x[2], x[0]))


def _replay(serie: pd.DataFrame) -> list[tuple[str, str, date]]:
    return sorted(((e.detector, e.tono, e.giorno) for e in replay(serie)), key=lambda x: (x[2], x[0]))


# ── Un rilevatore a copione: ogni regola ha il suo caso ──────────────────────

#: (nome, verso, giorni del replay in cui scatta, barre fa del segnale, Forza, stop)
COPIONE = [
    ("oversold_reversal", "bull", range(3, 4), 0, 40, None),     # Forza
    ("structure_break", "bear", range(3, 4), 0, 90, None),       # contro il trend
    ("rsi_divergence", "bull", range(5, 6), 1, 90, 1e9),         # follow-through
    ("macd_divergence", "bull", range(12, 13), 8, 90, None),     # recenza
    ("candle_reversal", "bull", range(12, 13), 3, 90, None),     # troppo tardi
    ("squeeze_expansion", "bull", range(10, 46), 0, 90, None),   # cooldown e catena
    ("gap_and_go", "bull", range(50, 51), 0, 90, None),          # concluso...
    ("gap_and_go", "bull", range(58, 59), 0, 90, None),          # ...ne nasce un altro
    ("adx_confirmation", "bull", range(20, 21), 0, 90, None),    # non emette
    # Il precedente e' quello con la barra piu' recente, non l'ultimo arrivato:
    # al giorno 33 il rialzista si aggiorna invece di rinascere.
    ("hidden_divergence", "bull", range(30, 31), 0, 90, None),
    ("hidden_divergence", "bear", range(32, 33), 3, 90, None),
    ("hidden_divergence", "bull", range(33, 34), 0, 90, None),
    # Verso opposto dentro il raffreddamento, con la barra piu' recente: nasce.
    ("hidden_divergence", "bear", range(36, 37), 0, 90, None),
    # La vita della catena parte dalla prima emissione, non dalla barra.
    ("chart_pattern", "bull", range(5, 50), 3, 90, None),
]
SERIE_COPIONE = _serie(N0 + 62)


@pytest.fixture
def copione(monkeypatch: pytest.MonkeyPatch) -> None:
    indice = {g: i for i, g in enumerate(SERIE_COPIONE["date"])}

    def finto(ohlcv, *, db=None, stock=None, ctx=None):
        oggi = indice[ohlcv["date"].iloc[-1]] - (N0 - 1)
        return [SignalMatch(name=nome, tone=verso, signal_date=str(ohlcv["date"].iloc[-1 - fa]),
                            chain=[], strength=forza,
                            invalidation=None if stop is None else {"level": stop, "reason": "t"})
                for nome, verso, quando, fa, forza, stop in COPIONE if oggi in quando], []

    monkeypatch.setattr(scan, "detect_signals_and_setups", finto)


def _quanti(emissioni, nome: str) -> int:
    return sum(1 for d, _t, _g in emissioni if d == nome)


def test_il_replay_da_le_stesse_emissioni_della_scansione(db, monkeypatch, copione):
    vera = _scansione_vera(db, monkeypatch, SERIE_COPIONE)
    assert _replay(SERIE_COPIONE) == vera
    assert sorted({d for d, _t, _g in vera}) == [
        "chart_pattern", "gap_and_go", "hidden_divergence", "squeeze_expansion"]
    assert _quanti(vera, "hidden_divergence") == 3 and _quanti(vera, "chart_pattern") == 2
    # 36 giorni di condizione persistente = 2 alert; il concluso ne fa nascere un secondo.
    assert _quanti(vera, "squeeze_expansion") == 2 and _quanti(vera, "gap_and_go") == 2


@pytest.mark.parametrize(("bersaglio", "valore", "nome", "attesi"), [
    ("signal_min_confidence", 0, "oversold_reversal", 1),
    ("signal_require_trend_alignment", False, "structure_break", 1),
    ("signal_require_follow_through", False, "rsi_divergence", 1),
    ("signal_max_age_days", 30, "macd_divergence", 1),
    ("QUOTA_ORIZZONTE_TRASCORSA", 10.0, "candle_reversal", 1),
    ("signal_dedup_cooldown_days", 0, "squeeze_expansion", 36),
    ("signal_chain_max_age_days", 1000, "squeeze_expansion", 1),
    ("_orizzonte_concluso", lambda *a: False, "gap_and_go", 1),
])
def test_ogni_regola_del_copione_morde(monkeypatch, copione, bersaglio, valore, nome, attesi):
    """Allentata la regola, il suo caso cambia: senza questo la parita' potrebbe
    reggere su una serie che non tocca mai la regola."""
    dove = settings if bersaglio.startswith("signal_") else scan
    monkeypatch.setattr(dove, bersaglio, valore)
    assert _quanti(_replay(SERIE_COPIONE), nome) == attesi


# ── Coi detector veri ────────────────────────────────────────────────────────

def test_parita_coi_detector_veri(db, monkeypatch):
    serie = _serie(N0 + 90, seme=7)
    vera = _scansione_vera(db, monkeypatch, serie)
    assert len(vera) >= 5
    assert _replay(serie) == vera


def test_allungando_la_serie_i_casi_gia_emessi_restano():
    serie = _serie(N0 + 90, seme=7)
    corta, lunga = _replay(serie.iloc[:-30]), _replay(serie)
    assert len(corta) >= 3 and len(lunga) > len(corta)
    assert lunga[:len(corta)] == corta


def test_un_titolo_fermo_non_ha_segnali(copione):
    ferma = SERIE_COPIONE.assign(volume=0)
    assert len(_replay(SERIE_COPIONE)) >= 4
    assert _replay(ferma) == []
