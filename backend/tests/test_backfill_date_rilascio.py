"""FA-204 fetta 1: le date di rilascio macro del passato, da FRED."""
from contextlib import nullcontext
from datetime import date, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.macro import MacroReleaseDate, MacroSeries
from app.scripts import backfill_date_rilascio as bf
from app.services.fred_service import FredReleaseDate

OGGI = date(2026, 12, 28)


class Fonte:
    """FRED finto: rende le date che ha, dentro la finestra chiesta."""

    def __init__(self, per_release: dict[int, list[date]]):
        self.per_release = per_release
        self.chiamate: list[tuple[int, date, date, bool]] = []

    def __call__(self, release_id, *, realtime_start, realtime_end,
                 include_release_dates_with_no_data=True):
        self.chiamate.append((release_id, realtime_start, realtime_end,
                              include_release_dates_with_no_data))
        return [FredReleaseDate(release_id=release_id, date=d)
                for d in self.per_release.get(release_id, [])
                if realtime_start <= d <= realtime_end]


# Un rilascio per decennio piu' i tre noti; il 2027 e' futuro.
DATE_CPI = [date(1995, 3, 15), date(2005, 3, 23), date(2015, 3, 24),
            *bf.RILASCI_NOTI_CPI, date(2027, 1, 13)]


def _serie(db: Session, codice: str, release: int | None) -> MacroSeries:
    s = MacroSeries(fred_series_id=codice, fred_release_id=release, label=codice,
                    region="US", importance="high")
    db.add(s)
    db.commit()
    return s


def _date(db: Session, serie: MacroSeries) -> list[date]:
    return list(db.execute(select(MacroReleaseDate.date)
                           .where(MacroReleaseDate.series_id == serie.id)
                           .order_by(MacroReleaseDate.date)).scalars())


def test_i_pezzi_coprono_il_periodo_senza_buchi_ne_doppioni() -> None:
    pezzi = bf.pezzi(date(1990, 1, 1), OGGI)
    assert len(pezzi) == 4
    assert pezzi[0][0] == date(1990, 1, 1)
    assert pezzi[-1][1] == OGGI
    for (_, fine), (inizio, _) in zip(pezzi, pezzi[1:], strict=False):
        assert inizio == fine + timedelta(days=1)
    assert bf.pezzi(date(2024, 2, 29), OGGI) == [(date(2024, 2, 29), OGGI)]


def test_a_secco_conta_ma_non_scrive(db: Session) -> None:
    s = _serie(db, "CPIAUCSL", 10)
    esito = bf.riempi(db, dal=date(1990, 1, 1), oggi=OGGI, fetch=Fonte({10: DATE_CPI}), pausa=0)
    assert esito.nuove == {"CPIAUCSL": 6}        # il 2027 non e' passato
    assert _date(db, s) == []


def test_una_data_futura_resa_dalla_fonte_non_si_scrive(db: Session) -> None:
    """Il futuro e' di `refresh_fred`: anche se la fonte sfora la finestra."""
    s = _serie(db, "CPIAUCSL", 10)
    def sfora(release_id, **_):
        return [FredReleaseDate(release_id=release_id, date=d)
                for d in (date(2025, 1, 15), date(2027, 1, 13))]
    bf.riempi(db, dal=date(2020, 1, 1), oggi=OGGI, fetch=sfora, apply=True, pausa=0)
    assert _date(db, s) == [date(2025, 1, 15)]


def test_con_apply_scrive_il_passato_e_rilanciato_non_raddoppia(db: Session) -> None:
    s = _serie(db, "CPIAUCSL", 10)
    db.add(MacroReleaseDate(series_id=s.id, date=date(2024, 1, 11)))  # gia' nota
    db.commit()
    fonte = Fonte({10: DATE_CPI})
    primo = bf.riempi(db, dal=date(1990, 1, 1), oggi=OGGI, fetch=fonte, apply=True, pausa=0)
    assert primo.nuove == {"CPIAUCSL": 5}
    assert _date(db, s) == sorted(DATE_CPI[:-1])
    secondo = bf.riempi(db, dal=date(1990, 1, 1), oggi=OGGI, fetch=fonte, apply=True, pausa=0)
    assert secondo.nuove == {"CPIAUCSL": 0}
    assert len(_date(db, s)) == 6
    # Per il passato si chiedono solo le date con un dato.
    assert fonte.chiamate and all(c[3] is False for c in fonte.chiamate)


def test_due_serie_dello_stesso_rilascio_lo_chiedono_una_volta_sola(db: Session) -> None:
    nfp = _serie(db, "PAYEMS", 50)
    disoccupati = _serie(db, "UNRATE", 50)
    fomc = _serie(db, "DFEDTARU", None)
    fonte = Fonte({50: [date(2005, 1, 7), date(2025, 1, 10)]})
    esito = bf.riempi(db, dal=date(1990, 1, 1), oggi=OGGI, fetch=fonte, apply=True, pausa=0)
    assert len(fonte.chiamate) == 4              # i quattro pezzi, non otto
    assert len(_date(db, nfp)) == len(_date(db, disoccupati)) == 2
    assert "DFEDTARU" not in esito.nuove and _date(db, fomc) == []


def test_un_pezzo_vuoto_si_elenca_e_non_passa_per_letto(db: Session) -> None:
    _serie(db, "CPIAUCSL", 10)
    fonte = Fonte({10: [d for d in DATE_CPI if d.year != 2005]})
    esito = bf.riempi(db, dal=date(1990, 1, 1), oggi=OGGI, fetch=fonte, apply=True, pausa=0)
    assert esito.mancanti == ["CPIAUCSL 2000-01-01..2009-12-31"]


def test_il_filtro_sulla_serie(db: Session) -> None:
    _serie(db, "CPIAUCSL", 10)
    _serie(db, "PPIACO", 46)
    esito = bf.riempi(db, dal=date(2020, 1, 1), oggi=OGGI, serie="PPIACO",
                      fetch=Fonte({46: [date(2025, 1, 14)]}), pausa=0)
    assert esito.nuove == {"PPIACO": 1}


def test_il_controllo_di_data_passa_solo_col_giorno_giusto() -> None:
    assert bf.controllo_di_data(Fonte({10: list(bf.RILASCI_NOTI_CPI)})) == []
    spostate = [d + timedelta(days=1) for d in bf.RILASCI_NOTI_CPI]
    problemi = bf.controllo_di_data(Fonte({10: spostate}))
    assert len(problemi) == 3
    assert "un giorno dopo" in problemi[0]
    assert len(bf.controllo_di_data(Fonte({}))) == 3


def _main(db: Session, monkeypatch: pytest.MonkeyPatch, fonte: Fonte, *args: str) -> int:
    monkeypatch.setattr(bf.fred_service, "fetch_release_dates", fonte)
    monkeypatch.setattr(bf.fred_service, "_is_enabled", lambda: True)
    monkeypatch.setattr(bf, "SessionLocal", lambda: nullcontext(db))
    # `oggi` fissato: con l'orologio vero la data «futura» di DATE_CPI scadrebbe.
    return bf.main(["--dal", "2020-01-01", *args, "--pausa", "0"], oggi=OGGI)


def test_il_comando_senza_apply_non_scrive(db: Session, monkeypatch: pytest.MonkeyPatch,
                                           capsys: pytest.CaptureFixture[str]) -> None:
    s = _serie(db, "CPIAUCSL", 10)
    assert _main(db, monkeypatch, Fonte({10: DATE_CPI})) == 0
    assert _date(db, s) == []
    assert "A SECCO" in capsys.readouterr().out


def test_il_comando_con_apply_scrive(db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = _serie(db, "CPIAUCSL", 10)
    assert _main(db, monkeypatch, Fonte({10: DATE_CPI}), "--apply") == 0
    assert _date(db, s) == list(bf.RILASCI_NOTI_CPI)


def test_con_le_date_spostate_il_comando_si_ferma_senza_scrivere(
    db: Session, monkeypatch: pytest.MonkeyPatch,
) -> None:
    s = _serie(db, "CPIAUCSL", 10)
    spostate = [d + timedelta(days=1) for d in DATE_CPI]
    assert _main(db, monkeypatch, Fonte({10: spostate}), "--apply") == 2
    assert _date(db, s) == []


def test_con_un_pezzo_mancante_il_comando_non_rende_zero(
    db: Session, monkeypatch: pytest.MonkeyPatch,
) -> None:
    _serie(db, "CPIAUCSL", 10)
    _serie(db, "PPIACO", 46)                     # la fonte non ne rende niente
    assert _main(db, monkeypatch, Fonte({10: DATE_CPI}), "--apply") == 1


def test_senza_chiave_o_senza_serie_non_dice_tutto_a_posto(
    db: Session, monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert _main(db, monkeypatch, Fonte({10: DATE_CPI})) == 2   # nessuna serie
    _serie(db, "CPIAUCSL", 10)
    monkeypatch.setattr(bf.fred_service, "_is_enabled", lambda: False)
    assert bf.main([]) == 2


def test_un_inizio_nel_futuro_non_passa_per_tutto_letto(
    db: Session, monkeypatch: pytest.MonkeyPatch,
) -> None:
    _serie(db, "CPIAUCSL", 10)
    assert _main(db, monkeypatch, Fonte({10: DATE_CPI}), "--dal", "2062-01-01") == 2
