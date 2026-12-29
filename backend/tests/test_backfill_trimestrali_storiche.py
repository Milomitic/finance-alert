"""FA-204 fetta 5: il riempimento delle trimestrali storiche da yfinance."""
from contextlib import nullcontext
from datetime import date

import pandas as pd
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import RateLimitError, UpstreamUnavailable
from app.models import Stock, TrimestraleStorica
from app.scheduler.jobs import refresh_imminent_earnings as job
from app.scripts import backfill_trimestrali_storiche as bf
from app.services import trimestrali_storiche_service as ts
from app.services import yfinance_health

NAN = float("nan")
#: L'interruttore vero, per il test che non lo vuole finto.
_IS_OPEN = yfinance_health.is_open


def _tabella(*righe: tuple[str, float, float]) -> pd.DataFrame:
    """La forma di `get_earnings_dates`: indice di istanti, tre colonne."""
    return pd.DataFrame(
        {"EPS Estimate": [r[1] for r in righe], "Reported EPS": [r[2] for r in righe],
         "Surprise(%)": [NAN] * len(righe)},
        index=pd.DatetimeIndex([pd.Timestamp(r[0], tz="America/New_York") for r in righe]))


DATI = {
    "AAPL": _tabella(("2027-01-28 16:00", 2.5, NAN),        # futura: senza dato
                     ("2020-04-30 16:00", 0.6, 0.64), ("2020-01-28 16:00", 1.1, 1.25),
                     ("2020-01-28 16:00", 1.1, 1.25),       # la fonte la ripete
                     ("2004-01-14 16:00", NAN, 0.02)),
    "MSFT": _tabella(("2020-01-29 16:00", 1.3, 1.5)),
    "SPY": None,                                            # un ETF non ne ha
}


@pytest.fixture
def fonte(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """yfinance finto: la lettura e il parsing veri restano in esame."""
    chieste: list[str] = []

    class Ticker:
        def __init__(self, simbolo: str) -> None:
            self.simbolo = simbolo

        def get_earnings_dates(self, limit: int = 12):
            chieste.append(self.simbolo)
            assert limit == 100
            if self.simbolo == "ROTTO":
                raise ValueError("corpo malformato")
            if self.simbolo == "PIENO":
                raise RuntimeError("429 Too Many Requests")
            return DATI.get(self.simbolo)

    class Cache:
        """La pagina di yfinance resta in una lru_cache di processo."""

        def cache_clear(self) -> None:
            chieste.append("svuota")

    monkeypatch.setattr("yfinance.Ticker", Ticker)
    monkeypatch.setattr("yfinance.data.YfData.cache_get", Cache())
    # L'interruttore e' di processo: qui chiuso, e i guasti finti non lo aprono.
    monkeypatch.setattr(yfinance_health, "is_open", lambda: False)
    monkeypatch.setattr(yfinance_health, "record_failure", lambda motivo: chieste.append("guasto"))
    monkeypatch.setattr("app.services._retry.time.sleep", lambda _s: None)
    return chieste


def _lette(chieste: list[str]) -> list[str]:
    return [c for c in chieste if c not in ("svuota", "guasto")]


def test_prima_di_leggere_si_svuota_la_cache_di_yfinance(fonte) -> None:
    ts.leggi("AAPL")
    ts.leggi("AAPL")
    assert fonte == ["svuota", "AAPL", "svuota", "AAPL"]


def test_con_l_interruttore_aperto_non_si_chiede_niente(fonte, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(yfinance_health, "is_open", lambda: True)
    with pytest.raises(RateLimitError):
        ts.leggi("AAPL")
    assert fonte == []


def test_al_primo_429_ci_si_ferma(db: Session, fonte, monkeypatch: pytest.MonkeyPatch) -> None:
    db.add_all(TrimestraleStorica(simbolo=s, data=date(2020, 1, 1)) for s in ("PIENO", "ZZZ"))
    db.commit()
    assert ts.aggiorna_presenti(db, ["PIENO", "ZZZ"]) == 0
    assert "ZZZ" not in fonte and fonte.count("guasto") >= 1
    fonte.clear()
    esito = bf.riempi(db, ["PIENO", "ZZZ"], apply=False, pausa=0)
    assert esito.falliti == ["PIENO", "ZZZ"] and "ZZZ" not in fonte


def test_due_righe_nello_stesso_giorno_si_uniscono(fonte, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(DATI, "DUE", _tabella(("2020-07-30 16:00", 2.04, 2.58),
                                             ("2020-07-30 17:00", NAN, 2.58)))
    assert [(r.stima, r.riportato) for r in ts.leggi("DUE")] == [(2.04, 2.58)]


def test_la_sorpresa_percentuale_si_legge_e_si_salva(db: Session, fonte, monkeypatch: pytest.MonkeyPatch) -> None:
    tabella = _tabella(("2020-07-30 16:00", 2.0, 2.5))
    tabella["Surprise(%)"] = [25.0]
    monkeypatch.setitem(DATI, "SOR", tabella)
    ts.salva(db, "SOR", ts.leggi("SOR"), apply=True)
    assert db.execute(select(TrimestraleStorica.sorpresa_pct)).scalars().all() == [25.0]


def test_se_non_si_legge_niente_il_comando_non_rende_zero(
    db: Session, fonte, monkeypatch: pytest.MonkeyPatch,
) -> None:
    _titoli(db, "SPY")
    assert _main(db, monkeypatch) == 1


def _titoli(db: Session, *tickers: str) -> None:
    db.add_all(Stock(ticker=t, exchange="X", name=t) for t in tickers)
    db.commit()


def _righe(db: Session, simbolo: str) -> list[tuple]:
    r = db.execute(select(TrimestraleStorica).where(TrimestraleStorica.simbolo == simbolo)
                   .order_by(TrimestraleStorica.data)).scalars()
    return [(x.data, x.stima, x.riportato) for x in r]


def test_la_lettura_tiene_solo_le_uscite_una_per_giorno(fonte) -> None:
    assert [(r.data, r.stima, r.riportato) for r in ts.leggi("AAPL")] == [
        (date(2004, 1, 14), None, 0.02), (date(2020, 1, 28), 1.1, 1.25), (date(2020, 4, 30), 0.6, 0.64)]
    assert ts.leggi("SPY") == []
    with pytest.raises(UpstreamUnavailable):
        ts.leggi("ROTTO")


def test_salvare_due_volte_non_raddoppia_e_corregge(db: Session, fonte) -> None:
    righe = ts.leggi("AAPL")
    assert ts.salva(db, "AAPL", righe, apply=False) == (3, 0)
    assert _righe(db, "AAPL") == []
    assert ts.salva(db, "AAPL", righe, apply=True) == (3, 0)
    assert ts.salva(db, "AAPL", righe, apply=True) == (0, 0)
    corretta = [ts.Riga(date(2020, 4, 30), 0.6, 0.7, None)]
    assert ts.salva(db, "AAPL", corretta, apply=True) == (0, 1)
    assert _righe(db, "AAPL")[-1] == (date(2020, 4, 30), 0.6, 0.7)
    assert len(_righe(db, "AAPL")) == 3
    # Un vuoto della fonte non cancella quel che si sapeva.
    assert ts.salva(db, "AAPL", [ts.Riga(date(2020, 4, 30), None, None, None)], apply=True) == (0, 0)
    assert _righe(db, "AAPL")[-1] == (date(2020, 4, 30), 0.6, 0.7)


def _main(db: Session, monkeypatch: pytest.MonkeyPatch, *args: str) -> int:
    monkeypatch.setattr(bf, "SessionLocal", lambda: nullcontext(db))
    return bf.main([*args, "--pausa", "0"])


def test_il_comando_a_secco_dice_che_cosa_scriverebbe(
    db: Session, fonte, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str],
) -> None:
    _titoli(db, "AAPL", "MSFT", "SPY")
    assert _main(db, monkeypatch) == 0
    out = capsys.readouterr().out
    assert "4 trimestrali lette" in out and "4 nuove" in out and "A SECCO" in out
    assert "dal 2004" in out and "1 senza dati" in out
    assert db.query(TrimestraleStorica).count() == 0


def test_il_comando_con_apply_scrive_e_un_titolo_rotto_non_ferma_gli_altri(
    db: Session, fonte, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str],
) -> None:
    _titoli(db, "AAPL", "ROTTO", "MSFT")
    assert _main(db, monkeypatch, "--apply") == 1
    assert "ROTTO" in capsys.readouterr().out
    assert len(_righe(db, "AAPL")) == 3 and len(_righe(db, "MSFT")) == 1


def test_un_titolo_solo_e_un_titolo_che_non_c_e(db: Session, fonte, monkeypatch: pytest.MonkeyPatch) -> None:
    _titoli(db, "AAPL", "MSFT")
    assert _main(db, monkeypatch, "--ticker", "msft", "--apply") == 0
    assert _lette(fonte) == ["MSFT"]
    assert _main(db, monkeypatch, "--ticker", "NOPE") == 2


def test_il_job_aggiorna_solo_i_titoli_gia_riempiti(db: Session, fonte, monkeypatch: pytest.MonkeyPatch) -> None:
    db.add(TrimestraleStorica(simbolo="AAPL", data=date(2020, 1, 28), stima=1.1, riportato=1.25))
    # Ha righe ma non e' fra i candidati di quest'ora.
    db.add(TrimestraleStorica(simbolo="NVDA", data=date(2020, 1, 1)))
    db.commit()
    monkeypatch.setattr(job, "SessionLocal", lambda: nullcontext(db))
    monkeypatch.setattr(job, "_finnhub_candidates", lambda: {})
    monkeypatch.setattr(job, "_l1_candidates", lambda _oggi: {"AAPL", "MSFT"})
    monkeypatch.setattr(job.stock_fundamentals_service, "get_fundamentals", lambda t, force_refresh: None)
    job.run_refresh_imminent_earnings()
    assert _lette(fonte) == ["AAPL"]               # MSFT non ha righe: non si tocca
    assert len(_righe(db, "AAPL")) == 3
    assert _righe(db, "MSFT") == []


def test_un_errore_nella_tabella_storica_non_ferma_il_job(
    db: Session, fonte, monkeypatch: pytest.MonkeyPatch,
) -> None:
    db.add(TrimestraleStorica(simbolo="ROTTO", data=date(2020, 1, 1)))
    db.add(TrimestraleStorica(simbolo="MSFT", data=date(2019, 1, 1)))
    db.commit()
    monkeypatch.setattr(job, "SessionLocal", lambda: nullcontext(db))
    assert ts.aggiorna_presenti(db, ["ROTTO", "MSFT"]) == 1
    assert len(_righe(db, "MSFT")) == 2


def test_la_prova_dopo_la_pausa_chiude_l_interruttore(fonte, monkeypatch):
    """`is_open` concede UNA prova: se nessuno riferisce il successo, il titolo
    dopo trova l'interruttore ancora aperto e il giro si ferma."""
    monkeypatch.setattr(yfinance_health, "is_open", _IS_OPEN)
    monkeypatch.setitem(yfinance_health._states, yfinance_health.LANE_DEFAULT,
                        yfinance_health._State(opened_at=0.0))
    assert ts.leggi("AAPL")
    assert ts.leggi("MSFT")
