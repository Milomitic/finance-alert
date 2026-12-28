"""Le date di rilascio macro del PASSATO, da FRED (FA-204, 2026-12-28).

`refresh_fred` tiene una finestra mobile (un anno indietro): attorno a un evento
lo Studio ha una ventina di rilasci. Qui si riempie `macro_release_dates` a
ritroso per le serie che hanno un `fred_release_id`, a pezzi di dieci anni.

A SECCO per difetto: scrive solo con `--apply`. Idempotente. Si lancia nel pod:

    kubectl exec -n finance-alert finance-alert-finance-alert-0 -- \
        python -m app.scripts.backfill_date_rilascio
    (poi lo stesso comando con --apply)

Uscita: 0 tutto letto; 1 qualche pezzo senza date (vuoto o non letto:
`fetch_release_dates` rende [] anche su errore, guarda il log); 2 non si e'
fatto niente (chiave assente, nessuna serie, controllo di data fallito).

Effetto da sapere: il dettaglio macro misura la reazione dello SPY su TUTTI i
rilasci passati, quindi dopo il riempimento il suo campione cresce.
"""
from __future__ import annotations

import argparse
import time
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import SessionLocal
from app.models.macro import MacroReleaseDate, MacroSeries
from app.services import fred_service

INIZIO_PREDEFINITO = date(1990, 1, 1)
ANNI_PER_PEZZO = 10
RELEASE_CPI = 10
#: Tre comunicati del CPI di cui il giorno e' certo (BLS). La fonte di Nasdaq
#: datava tutto un giorno dopo: prima di scrivere si controlla questa.
RILASCI_NOTI_CPI = (date(2021, 11, 10), date(2022, 7, 13), date(2024, 1, 11))


@dataclass
class Esito:
    lette: dict[str, list[date]] = field(default_factory=dict)
    nuove: dict[str, int] = field(default_factory=dict)
    mancanti: list[str] = field(default_factory=list)


def pezzi(dal: date, al: date) -> list[tuple[date, date]]:
    """Il periodo in finestre contigue di dieci anni."""
    out, inizio = [], dal
    while inizio <= al:
        # Il 29 febbraio non esiste dieci anni dopo.
        giorno = 28 if (inizio.month, inizio.day) == (2, 29) else inizio.day
        dopo = inizio.replace(year=inizio.year + ANNI_PER_PEZZO, day=giorno)
        out.append((inizio, min(dopo - timedelta(days=1), al)))
        inizio = dopo
    return out


def _leggi(fetch: Callable, release_id: int, da: date, a: date) -> list[date]:
    # Per il passato solo le date con un dato: quelle senza sono annunci.
    righe = fetch(release_id, realtime_start=da, realtime_end=a,
                  include_release_dates_with_no_data=False)
    return [r.date for r in righe]


def controllo_di_data(fetch: Callable) -> list[str]:
    """I rilasci noti che la fonte non mette nel giorno giusto. Vuoto = passa."""
    problemi = []
    for noto in RILASCI_NOTI_CPI:
        resi = _leggi(fetch, RELEASE_CPI, noto - timedelta(days=7), noto + timedelta(days=7))
        if noto in resi:
            continue
        nota = " (la fonte lo data un giorno dopo)" if noto + timedelta(days=1) in resi else ""
        problemi.append(f"CPI del {noto} assente{nota}; resi: {[str(d) for d in resi]}")
    return problemi


def riempi(
    db: Session, *, dal: date, oggi: date, serie: str | None = None, apply: bool = False,
    fetch: Callable | None = None, pausa: float = 1.0,
) -> Esito:
    fetch = fetch or fred_service.fetch_release_dates
    query = select(MacroSeries).where(MacroSeries.fred_release_id.is_not(None))
    if serie:
        query = query.where(MacroSeries.fred_series_id == serie)
    esito = Esito()
    # NFP e disoccupazione escono insieme: un rilascio si chiede una volta.
    letti: dict[tuple[int, date], list[date]] = {}
    for s in db.execute(query.order_by(MacroSeries.fred_series_id)).scalars().all():
        date_lette: set[date] = set()
        for da, a in pezzi(dal, oggi):
            chiave = (s.fred_release_id, da)
            if chiave not in letti:
                letti[chiave] = _leggi(fetch, s.fred_release_id, da, a)
                if pausa:
                    time.sleep(pausa)
            if not letti[chiave]:
                esito.mancanti.append(f"{s.fred_series_id} {da}..{a}")
            date_lette.update(d for d in letti[chiave] if d <= oggi)
        presenti = set(db.execute(
            select(MacroReleaseDate.date).where(MacroReleaseDate.series_id == s.id)).scalars())
        nuove = sorted(date_lette - presenti)
        esito.lette[s.fred_series_id] = sorted(date_lette)
        esito.nuove[s.fred_series_id] = len(nuove)
        if apply:
            db.add_all(MacroReleaseDate(series_id=s.id, date=d) for d in nuove)
            db.commit()
    return esito


def main(argv: list[str] | None = None, *, oggi: date | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--serie", help="una sola serie, es. CPIAUCSL")
    ap.add_argument("--dal", type=date.fromisoformat, default=INIZIO_PREDEFINITO)
    ap.add_argument("--apply", action="store_true", help="scrive (senza, e' a secco)")
    ap.add_argument("--pausa", type=float, default=1.0)
    a = ap.parse_args(argv)
    oggi = oggi or datetime.now(UTC).date()
    if a.dal > oggi:
        print(f"--dal {a.dal} e' nel futuro: niente da leggere.")
        return 2
    if not fred_service._is_enabled():
        print("FRED_API_KEY assente: niente da leggere.")
        return 2
    problemi = controllo_di_data(fred_service.fetch_release_dates)
    if problemi:
        print("Controllo di data FALLITO, non scrivo niente:\n  " + "\n  ".join(problemi))
        return 2
    with SessionLocal() as db:
        esito = riempi(db, dal=a.dal, oggi=oggi, serie=a.serie,
                       apply=a.apply, pausa=a.pausa)
    if not esito.nuove:
        print("Nessuna serie con un rilascio FRED" + (f" di nome {a.serie}" if a.serie else "") + ".")
        return 2
    for codice, date_lette in esito.lette.items():
        per_anno = Counter(d.year for d in date_lette)
        # Il conteggio per anno mostra gli anni con troppe date (revisioni).
        print(f"{codice}: {len(date_lette)} date lette, {esito.nuove[codice]} nuove; per anno: "
              + ", ".join(f"{anno}={n}" for anno, n in sorted(per_anno.items())))
    print("Scritto." if a.apply else "A SECCO: niente scritto (--apply per scrivere).")
    if esito.mancanti:
        print(f"{len(esito.mancanti)} pezzi SENZA date (vuoti o non letti): " + "; ".join(esito.mancanti))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
