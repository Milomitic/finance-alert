"""Riempie `trimestrali_storiche` coi titoli del catalogo, da yfinance (FA-204).

A SECCO per difetto: legge e dice che cosa scriverebbe; scrive solo con
`--apply`. Idempotente. Una richiesta per titolo, con una pausa: l'intero
catalogo sono una ventina di minuti. Si lancia nel pod:

    kubectl exec -n finance-alert finance-alert-finance-alert-0 -- \
        python -m app.scripts.backfill_trimestrali_storiche
    (poi lo stesso comando con --apply)

Uscita: 0 tutti letti; 1 qualche titolo non letto, o nessuna trimestrale in
tutta la corsa (si rilancia lo stesso comando); 2 nessun titolo da leggere.
Al primo 429 si ferma. «Senza dati» non e' un errore (ETF), ma
yfinance a volte rende vuoto anche su guasto: se sono troppi, rilanciare.
"""
from __future__ import annotations

import argparse
import time
from dataclasses import dataclass, field
from datetime import date
from statistics import median

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import SessionLocal
from app.core.errors import RateLimitError, UpstreamError
from app.models import Stock
from app.services import trimestrali_storiche_service as ts


@dataclass
class Esito:
    per_titolo: list[int] = field(default_factory=list)
    nuove: int = 0
    corrette: int = 0
    piu_vecchia: date | None = None
    senza_dati: list[str] = field(default_factory=list)
    falliti: list[str] = field(default_factory=list)


def riempi(db: Session, simboli: list[str], *, apply: bool, pausa: float = 1.0) -> Esito:
    esito = Esito()
    for i, simbolo in enumerate(simboli):
        if i and pausa:
            time.sleep(pausa)
        try:
            righe = ts.leggi(simbolo)
        except RateLimitError:
            # Yahoo sta limitando: il resto del catalogo si rilancia dopo.
            esito.falliti.extend(simboli[i:])
            break
        except UpstreamError:
            esito.falliti.append(simbolo)
            continue
        if not righe:
            esito.senza_dati.append(simbolo)
            continue
        nuove, corrette = ts.salva(db, simbolo, righe, apply=apply)
        esito.nuove += nuove
        esito.corrette += corrette
        esito.per_titolo.append(len(righe))
        esito.piu_vecchia = min(righe[0].data, esito.piu_vecchia or righe[0].data)
    return esito


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--ticker", help="un titolo solo")
    ap.add_argument("--apply", action="store_true", help="scrive (senza, e' a secco)")
    ap.add_argument("--pausa", type=float, default=1.0)
    a = ap.parse_args(argv)
    with SessionLocal() as db:
        query = select(Stock.ticker).order_by(Stock.ticker).distinct()
        if a.ticker:
            query = query.where(Stock.ticker == a.ticker.strip().upper())
        simboli = list(db.execute(query).scalars())
        db.rollback()
        if not simboli:
            print("Nessun titolo del catalogo da leggere.")
            return 2
        e = riempi(db, simboli, apply=a.apply, pausa=a.pausa)
    print(f"{len(simboli)} titoli: {sum(e.per_titolo)} trimestrali lette, {e.nuove} nuove, {e.corrette} corrette.")
    if e.per_titolo:
        print(f"Per titolo: mediana {median(e.per_titolo):g}, massimo {max(e.per_titolo)}; "
              f"la piu' vecchia dal {e.piu_vecchia.year}.")
    if e.senza_dati:
        print(f"{len(e.senza_dati)} senza dati: {' '.join(e.senza_dati[:30])}")
    print("Scritto." if a.apply else "A SECCO: niente scritto (--apply per scrivere).")
    if e.falliti:
        print(f"{len(e.falliti)} NON letti: {' '.join(e.falliti[:30])}")
        return 1
    # Niente di niente: una pagina di blocco sembra «senza dati».
    return 0 if e.per_titolo else 1


if __name__ == "__main__":
    raise SystemExit(main())
