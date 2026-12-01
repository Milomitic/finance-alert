"""Un 13F quasi vuoto non e' una liquidazione (2026-12-01).

Norges Bank ha depositato sulla SEC, per il 30/09/2026, una tabella di 627 byte
con UNA posizione, contro 1.602 tre mesi prima. La pipeline la leggeva come
1.602 uscite, e «Operazioni dei fondi» si riempiva di vendite da decine di
miliardi mai avvenute. Il deposito incompleto si salta; il precedente resta
l'ultimo, e nessuna riga «sold_out» nasce dal nulla.
"""

from __future__ import annotations

from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import InstitutionalFiling, InstitutionalHolding
from app.services import institutional_service
from app.services.institutional_scraper import ScrapedFiling, ScrapedHolding, ScrapedManager

MANAGER = ScrapedManager(code="1", slug="sec-fondo-prova", name="Fondo di prova")


def _posizione(ticker: str, valore: int) -> ScrapedHolding:
    return ScrapedHolding(
        ticker=ticker, company_name=ticker, shares=1000, value_usd=valore,
        portfolio_pct=None, qoq_change_pct=None, qoq_change_shares=None, action=None,
    )


def _deposito(giorno: date, posizioni: list[ScrapedHolding]) -> ScrapedFiling:
    return ScrapedFiling(
        code="1", period_end_date=giorno,
        total_value_usd=sum(p.value_usd or 0 for p in posizioni), holdings=posizioni,
    )


def _persisti(db: Session, deposito: ScrapedFiling):
    return institutional_service.persist_scrape_results(
        db, [(MANAGER, deposito)], type_="institutional", source="sec_13f", compute_qoq=True,
    )


PIENO = [_posizione(f"T{i}", 1_000_000_000) for i in range(20)]


def test_un_deposito_quasi_vuoto_si_salta_e_non_produce_uscite(db: Session) -> None:
    _persisti(db, _deposito(date(2026, 6, 30), PIENO))
    esito = _persisti(db, _deposito(date(2026, 9, 30), [_posizione("T0", 5_000_000)]))

    assert esito.filings_skipped_incompleti == 1
    assert esito.filings_added == 0
    depositi = db.execute(select(InstitutionalFiling.period_end_date)).scalars().all()
    assert depositi == [date(2026, 6, 30)]
    uscite = db.execute(
        select(func.count()).select_from(InstitutionalHolding).where(InstitutionalHolding.action == "sold_out")
    ).scalar()
    assert uscite == 0


def test_una_riduzione_vera_resta(db: Session) -> None:
    """Controllo negativo: dimezzare il portafoglio e' un deposito vero."""
    _persisti(db, _deposito(date(2026, 6, 30), PIENO))
    esito = _persisti(db, _deposito(date(2026, 9, 30), PIENO[:10]))

    assert esito.filings_skipped_incompleti == 0
    assert esito.filings_added == 1
    uscite = db.execute(
        select(func.count()).select_from(InstitutionalHolding).where(InstitutionalHolding.action == "sold_out")
    ).scalar()
    assert uscite == 10


def test_il_primo_deposito_non_ha_un_confronto(db: Session) -> None:
    esito = _persisti(db, _deposito(date(2026, 6, 30), [_posizione("T0", 5_000_000)]))
    assert esito.filings_added == 1
