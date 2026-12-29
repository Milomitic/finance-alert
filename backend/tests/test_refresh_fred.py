"""FA-216 fetta 3: le date di uscita che `refresh_fred` chiede a FRED."""
from datetime import date, timedelta

import pytest
from loguru import logger
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import MacroReleaseDate, MacroSeries
from app.scripts import refresh_fred
from app.services import fred_service

HICP = "CP0000EZ19M086NEST"
CPI = "CPIAUCSL"


def _serie(db: Session, fred_id: str, release: int, *date_note: date) -> MacroSeries:
    serie = MacroSeries(
        fred_series_id=fred_id, fred_release_id=release, label=fred_id,
        region="US", importance="high",
    )
    db.add(serie)
    db.flush()
    db.add_all(MacroReleaseDate(series_id=serie.id, date=d) for d in date_note)
    db.commit()
    return serie


def _date(db: Session, fred_id: str) -> list[date]:
    return list(db.execute(
        select(MacroReleaseDate.date).join(MacroSeries, MacroSeries.id == MacroReleaseDate.series_id)
        .where(MacroSeries.fred_series_id == fred_id).order_by(MacroReleaseDate.date)
    ).scalars())


def test_la_release_dell_hicp_e_quella_dell_hicp():
    """178 era «Mexican Foreign Exchange Intervention»: letto su
    fred.stlouisfed.org/release il 29/12/2026. La serie sta nella 251."""
    curata = next(c for c in refresh_fred.CURATED_SERIES if c.fred_series_id == HICP)
    assert curata.fred_release_id == 251


def test_le_date_di_un_altra_release_spariscono(db: Session):
    """La tabella non dice da quale release viene una data: quando il numero di
    una serie cambia, quelle gia' salvate sono di un altro calendario."""
    _serie(db, HICP, 178, date(2005, 1, 3), date(2011, 7, 1))
    _serie(db, CPI, 10, date(2026, 12, 10))

    refresh_fred._ensure_series(db)
    db.commit()

    assert _date(db, HICP) == []
    assert _date(db, CPI) == [date(2026, 12, 10)]  # release invariata: intatte


def test_una_release_tolta_porta_via_le_sue_date(db: Session):
    _serie(db, "DFEDTARU", 101, date(2026, 3, 2))

    refresh_fred._ensure_series(db)
    db.commit()

    assert _date(db, "DFEDTARU") == []


class _Risposta:
    def __init__(self, giorni: list[date]):
        self.giorni = giorni

    def raise_for_status(self) -> None:
        return None

    def json(self) -> dict:
        return {"release_dates": [{"date": d.isoformat()} for d in self.giorni]}


@pytest.fixture
def fred(monkeypatch):
    """FRED finto sotto `fred_service`: registra i parametri, rende `giorni`."""
    stato: dict = {"giorni": [], "parametri": []}

    class Client:
        def __init__(self, **_kw):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_exc):
            return False

        def get(self, _url, params):
            stato["parametri"].append(params)
            return _Risposta(stato["giorni"])

    monkeypatch.setattr(settings, "fred_api_key", "chiave-finta")
    monkeypatch.setattr(fred_service.httpx, "Client", Client)
    return stato


@pytest.fixture
def righe_di_log():
    righe: list[str] = []
    ident = logger.add(lambda m: righe.append(m.record["message"]), level="WARNING")
    yield righe
    logger.remove(ident)


def test_le_date_future_si_chiedono(db: Session, fred):
    serie = _serie(db, CPI, 10)

    refresh_fred._refresh_release_dates(db, serie)

    [p] = fred["parametri"]
    assert p["release_id"] == 10
    assert p["include_release_dates_with_no_data"] == "true"
    assert date.fromisoformat(p["realtime_end"]) == date.today() + timedelta(days=180)


@pytest.mark.parametrize("giorni", [[], [date.today() - timedelta(days=20)]])
def test_senza_date_future_lo_dice_il_log(db: Session, fred, righe_di_log, giorni):
    fred["giorni"] = giorni

    refresh_fred._refresh_release_dates(db, _serie(db, CPI, 10))

    assert [r for r in righe_di_log if CPI in r and "nessuna data futura" in r]


def test_con_una_data_futura_il_log_tace(db: Session, fred, righe_di_log):
    fred["giorni"] = [date.today() + timedelta(days=12)]

    assert refresh_fred._refresh_release_dates(db, _serie(db, CPI, 10)) == 1
    assert righe_di_log == []
