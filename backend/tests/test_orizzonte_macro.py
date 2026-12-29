"""FA-216: fin dove arriva il calendario macro, voce per voce."""
from datetime import UTC, date, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import MacroReleaseDate, MacroSeries, User
from app.scripts.refresh_fred import CURATED_SERIES
from app.services import calendar_macros, orizzonte_macro_service
from app.services.calendar_macros import MacroEvent

OGGI = date(2026, 12, 29)
DECISIONI = ["FOMC rate decision", "ECB rate decision", "BoE rate decision", "BoJ rate decision"]


def _serie(db: Session, fred_id: str, *date_note: date) -> None:
    curata = next(c for c in CURATED_SERIES if c.fred_series_id == fred_id)
    serie = MacroSeries(
        fred_series_id=fred_id, fred_release_id=curata.fred_release_id,
        label=curata.label, region=curata.region, importance=curata.importance,
    )
    db.add(serie)
    db.flush()
    db.add_all(MacroReleaseDate(series_id=serie.id, date=d) for d in date_note)
    db.commit()


def _elenco(monkeypatch, *eventi: tuple[date, str]) -> None:
    monkeypatch.setattr(
        calendar_macros, "_MACRO_EVENTS",
        tuple(MacroEvent(d, etichetta, "high", "US") for d, etichetta in eventi),
    )


def _per_etichetta(db: Session, oggi: date = OGGI) -> dict:
    return {v.label: v for v in orizzonte_macro_service.copertura(db, oggi)}


def test_le_voci_attese_non_dipendono_da_cio_che_c_e(db: Session, monkeypatch):
    """Database vuoto ed elenco vuoto: ogni voce resta, senza data. Una voce
    che sparisce con i suoi dati non avviserebbe nessuno."""
    _elenco(monkeypatch)
    voci = _per_etichetta(db)
    attese = [c.label for c in CURATED_SERIES if c.fred_release_id is not None]
    assert len(attese) >= 7
    assert sorted(voci) == sorted(attese + DECISIONI)
    assert all(v.ultima_data is None and v.in_scadenza for v in voci.values())


def test_una_voce_coperta_non_nasconde_una_ferma(db: Session, monkeypatch):
    _elenco(monkeypatch, (date(2027, 3, 17), "FOMC rate decision"),
            (date(2027, 1, 27), "FOMC rate decision"))
    _serie(db, "CPIAUCSL", date(2026, 11, 12), date(2026, 12, 10))
    voci = _per_etichetta(db)
    assert voci["FOMC rate decision"].ultima_data == date(2027, 3, 17)
    assert voci["FOMC rate decision"].in_scadenza is False
    assert voci["US CPI release"].ultima_data == date(2026, 12, 10)
    assert voci["US CPI release"].in_scadenza is True
    assert voci["US PPI release"].ultima_data is None


def test_conta_anche_l_elenco_a_mano_per_la_stessa_voce(db: Session, monkeypatch):
    """Il calendario mostra le due fonti insieme: l'ultima data e' la maggiore."""
    _elenco(monkeypatch, (date(2027, 2, 10), "US CPI release"))
    _serie(db, "CPIAUCSL", date(2026, 12, 10))
    assert _per_etichetta(db)["US CPI release"].ultima_data == date(2027, 2, 10)


def test_una_serie_senza_release_id_non_e_una_voce(db: Session):
    """DGS10 non ha un calendario di uscite: non puo' «finire»."""
    assert "US 10y Treasury yield" not in _per_etichetta(db)


def test_ogni_voce_porta_la_sua_importanza(db: Session, monkeypatch):
    """Serve al calendario per non nominare voci che il filtro ha nascosto."""
    _elenco(monkeypatch)
    voci = _per_etichetta(db)
    assert voci["US CPI release"].importance == "high"
    assert voci["US PPI release"].importance == "medium"
    assert voci["BoJ rate decision"].importance == "high"


def test_la_soglia_e_di_trenta_giorni(db: Session, monkeypatch):
    _elenco(monkeypatch, (OGGI + timedelta(days=30), "FOMC rate decision"),
            (OGGI + timedelta(days=29), "ECB rate decision"))
    voci = _per_etichetta(db)
    assert voci["FOMC rate decision"].in_scadenza is False
    assert voci["ECB rate decision"].in_scadenza is True


def test_la_rotta_del_calendario_porta_la_copertura(db: Session, monkeypatch):
    oggi = datetime.now(UTC).date()
    _elenco(monkeypatch, (oggi + timedelta(days=90), "FOMC rate decision"))
    user = User(username="admin", password_hash="x")
    db.add(user)
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        corpo = TestClient(app).get("/api/calendar").json()
    finally:
        app.dependency_overrides.clear()
    voci = {v["label"]: v for v in corpo["macro_copertura"]}
    assert voci["FOMC rate decision"] == {
        "label": "FOMC rate decision",
        "ultima_data": (oggi + timedelta(days=90)).isoformat(),
        "in_scadenza": False,
        "importance": "high",
    }
    assert voci["US CPI release"]["ultima_data"] is None
