"""Institutional portfolios persistence + aggregate queries.

Two layers in this module:

1. **Upsert layer** (`upsert_*` functions) — translate the dataclass DTOs
   from `institutional_scraper` into rows in the `institutionals`,
   `institutional_filings`, `institutional_holdings` tables. Idempotent
   by design: re-running the scraper for the same period replaces the
   holdings (cascade-delete via the FK) and updates aggregate metadata.

2. **Query layer** (`list_institutionals`, `get_institutional_detail`,
   `get_aggregate_stats`, `holders_for_ticker`) — read-only helpers
   consumed by `app/api/institutionals.py`. All return plain dicts /
   dataclasses, no ORM objects, so the API layer can serialize them
   directly without N+1 lazy-loads.

Design notes
------------
- Holdings store `ticker` as a plain string with no FK to `stocks.id`.
  This is intentional: Dataroma exposes positions in tickers we may not
  carry in our catalog (small caps, ADRs, OTC). The query layer
  LEFT-JOINs to `Stock` by ticker only when a row exists.

- "Latest filing" semantics: for each institutional we always read the
  most recent `period_end_date`. Older filings are kept for history but
  are not surfaced in aggregate stats.

- "Most-picked" aggregation: counts how many superinvestors hold a
  given ticker in their LATEST filing. Sums portfolio_pct as a
  secondary "conviction" metric. Sorted by holder_count DESC.
"""
from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta

from loguru import logger
from sqlalchemy import case, delete, func, select
from sqlalchemy.orm import Session, aliased

from app.models import (
    Institutional,
    InstitutionalFiling,
    InstitutionalHolding,
    Stock,
)
from app.services.institutional_scraper import (
    ScrapedFiling,
    ScrapedManager,
)

# Freshness cutoff shared by every latest-filing read path (aggregate stats +
# per-ticker holders). A fund whose most recent filing is older than this is
# a dead/dormant snapshot, not current positioning — mixing a 2014 filing
# into 2026 aggregates was one of the audit-2026-07-07 findings.
MAX_FILING_AGE_MONTHS = 18

# Dual-class share consolidation for cross-portfolio aggregates. 13F data
# reports every share class as its own ticker, so e.g. Alphabet conviction
# splits across GOOG/GOOGL and each half under-counts in most-picked. The
# map folds secondary classes onto the PRIMARY (most liquid / catalog)
# ticker before grouping. Dot variants kept defensively even though the
# repair migration normalized them to dashes.
_SHARE_CLASS_PRIMARY: dict[str, str] = {
    "GOOGL": "GOOG",
    "BRK.A": "BRK-B",
    "BRK-A": "BRK-B",
    "BRK.B": "BRK-B",
    "BF.A": "BF-B",
    "BF-A": "BF-B",
    "BF.B": "BF-B",
    "HEI.A": "HEI",
    "HEI-A": "HEI",
    "LEN.B": "LEN",
    "LEN-B": "LEN",
}


#: Una riga e' una POSIZIONE solo se porta azioni. Il salvataggio scrive di
#: proposito righe a zero azioni con `action="sold_out"`, perche' la pagina
#: titolo mostri chi e' uscito; ma chi e' uscito non detiene. NULL conta:
#: alcune righe di Dataroma portano il valore senza il numero di azioni.
#:
#: ⚠️ Proprietario unico (FA-107). Il badge smart-money applicava gia' questa
#: regola e «I piu' scelti» no: misurato in produzione il 2026-09-28, 7.468
#: righe fantasma negli ultimi depositi, 5.091 titoli con il conteggio
#: gonfiato, e nella top 25 Visa a 51 detentori invece di 49 e ADI dentro
#: con 31 invece di 29.
_DETIENE = func.coalesce(InstitutionalHolding.shares, 1) > 0


def _freshness_cutoff(months: int = MAX_FILING_AGE_MONTHS) -> date:
    """Oldest period_end_date still considered 'current'."""
    return date.today() - timedelta(days=int(30.4 * months))


#: Il marcatore del refresh RIUSCITO, una riga per fonte in `fetch_cache`
#: (`kind = "refresh:<fonte>"`). ⚠️ Nel database e non in un file JSON: un file
#: sul disco di sviluppo renderebbe «freschi» i test di chi ha fatto girare un
#: refresh in locale, mentre la tabella di test nasce vuota a ogni corsa.
REFRESH_MARKER_TICKER = "__institutional__"
#: Le fonti che il recupero all'avvio lancia. Il refresh e' fresco solo se lo
#: sono TUTTE: il recupero le rilancia insieme, quindi una fallita va rifatta.
REFRESH_SOURCES = ("dataroma", "sec_13f")


def record_refresh_success(db: Session, source: str) -> None:
    """Segna che il refresh di `source` e' finito bene, ANCHE senza filing nuovi.

    ⚠️ Il caso a zero filing e' la ragione per cui esiste: i 13F escono una
    volta a trimestre, quindi tre refresh su quattro non creano righe e
    `MAX(created_at)` da solo non si muove.
    """
    from app.models.fetch_cache import FetchCache

    kind = f"refresh:{source}"
    row = db.execute(
        select(FetchCache).where(
            FetchCache.ticker == REFRESH_MARKER_TICKER, FetchCache.kind == kind
        )
    ).scalar_one_or_none()
    adesso = datetime.now(UTC)
    if row is None:
        db.add(FetchCache(ticker=REFRESH_MARKER_TICKER, kind=kind, payload="{}", fetched_at=adesso))
    else:
        row.fetched_at = adesso
    db.commit()


def filings_refresh_is_stale(db: Session, *, max_age_days: int = 8) -> bool:
    """True when neither a NEW filing nor a SUCCESSFUL refresh of every source
    happened in the last `max_age_days` (or nothing exists at all).

    Used by the boot catch-up in `app.main`: the weekly refresh crons
    (sat 04:00/04:30) only fire while the backend is running, so on a
    desktop that's off on Saturday mornings the 13F snapshot silently
    ages. 8 days = one weekly cadence + 1 day of slack, so a healthy
    Saturday run never re-triggers on Monday's boot.

    ⚠️ Fino al 2026-09-15 guardava SOLO `MAX(created_at)` dei filing, cioe'
    quando e' arrivato l'ultimo filing NUOVO — e i 13F escono una volta a
    trimestre. Misurato in produzione: 87 avvii del pod in 7 giorni, 87 recuperi
    lanciati, zero «fresh»; ultimo filing nuovo il 22 agosto. Ogni rilascio
    rilanciava Dataroma e SEC 13F (~3 minuti di scraping esterno) anche con il
    refresh del sabato riuscito.
    """
    from app.models.fetch_cache import FetchCache

    adesso = datetime.now(UTC)
    soglia = timedelta(days=max_age_days)

    def _recente(t: datetime | None) -> bool:
        if t is None:
            return False
        # SQLite server_default=now() stores naive datetimes — normalize.
        if t.tzinfo is None:
            t = t.replace(tzinfo=UTC)
        return (adesso - t) <= soglia

    last = db.execute(
        select(func.max(InstitutionalFiling.created_at))
    ).scalar_one()
    if _recente(last):
        return False

    marcatori = dict(db.execute(
        select(FetchCache.kind, FetchCache.fetched_at).where(
            FetchCache.ticker == REFRESH_MARKER_TICKER,
            FetchCache.kind.in_([f"refresh:{s}" for s in REFRESH_SOURCES]),
        )
    ).all())
    return not all(_recente(marcatori.get(f"refresh:{s}")) for s in REFRESH_SOURCES)


# ---------------------------------------------------------------------------
# Upsert layer (used by the cron job + the seed script)
# ---------------------------------------------------------------------------

@dataclass
class UpsertResult:
    institutionals_added: int
    institutionals_updated: int
    filings_added: int
    filings_replaced: int
    holdings_inserted: int
    # Scrapes whose page header didn't yield a quarter-end date. These are
    # SKIPPED (not persisted under a synthetic "today") — see
    # `persist_scrape_results`.
    filings_skipped_no_period: int = 0
    # Depositi che dichiarano una frazione minima del precedente: vedi
    # `deposito_incompleto`. SALTATI, non letti come una liquidazione.
    filings_skipped_incompleti: int = 0


#: Sotto questa quota del valore del deposito precedente un deposito non e'
#: una liquidazione: e' incompleto. Misurato il 2026-12-01 su Norges Bank, il
#: cui 13F-HR al 30/09/2026 porta sulla SEC una tabella di 627 byte con UNA
#: posizione contro 1.602 tre mesi prima (e lo stesso al 31/03): le 1.602 righe
#: diventavano «uscita» e riempivano «Operazioni dei fondi» di vendite da
#: decine di miliardi mai avvenute. Un gestore che liquida davvero tutto smette
#: di depositare il 13F; uno che deposita ancora non ha venduto il 90%.
QUOTA_MINIMA_DEPOSITO = 0.10


def deposito_incompleto(db: Session, inst: Institutional, filing: ScrapedFiling) -> bool:
    """Vero se `filing` vale meno del 10% del deposito precedente dello stesso
    fondo. Senza un precedente con un valore noto non si puo' dire: falso."""
    if filing.period_end_date is None:
        return False
    prec = db.execute(
        select(InstitutionalFiling.total_value_usd)
        .where(
            InstitutionalFiling.institutional_id == inst.id,
            InstitutionalFiling.period_end_date < filing.period_end_date,
        )
        .order_by(InstitutionalFiling.period_end_date.desc())
        .limit(1)
    ).scalar()
    if not prec or prec <= 0:
        return False
    return (filing.total_value_usd or 0) < QUOTA_MINIMA_DEPOSITO * prec


def upsert_institutional(
    db: Session,
    manager: ScrapedManager,
    *,
    type_: str = "superinvestor",
    source: str = "dataroma",
) -> tuple[Institutional, bool]:
    """Idempotent upsert by `slug`. Returns (row, created)."""
    row = db.execute(
        select(Institutional).where(Institutional.slug == manager.slug)
    ).scalar_one_or_none()
    if row is None:
        row = Institutional(
            slug=manager.slug,
            name=manager.name,
            manager_name=manager.manager_name,
            type=type_,
            source=source,
            source_url=manager.source_url,
            description=manager.description,
        )
        db.add(row)
        db.flush()
        return row, True
    # Update mutable metadata. AUM stays untouched here: Dataroma's
    # index doesn't expose it; we leave it null until a Phase 2 source
    # supplies the figure.
    row.name = manager.name
    if manager.manager_name:
        row.manager_name = manager.manager_name
    if manager.source_url:
        row.source_url = manager.source_url
    if manager.description:
        row.description = manager.description
    return row, False


def upsert_filing(
    db: Session,
    institutional: Institutional,
    filing: ScrapedFiling,
) -> tuple[InstitutionalFiling, bool]:
    """Upsert one filing snapshot.

    Uniqueness key: (institutional_id, period_end_date). If a filing
    for the same period already exists, we DELETE its holdings and
    re-insert from the scraped data — this is how a "Q1 -> Q1 with
    correction" re-publish (rare but possible) is handled idempotently.

    Returns (filing, created). `period_end_date` is REQUIRED: the old
    behavior of degrading a NULL period to a synthetic "today" minted
    fake quarter-ends (a scrape date is not a filing period) that then
    won as "latest filing" in every aggregate — audit 2026-07-07.
    Callers must skip NULL-period scrapes (see `persist_scrape_results`).
    """
    if filing.period_end_date is None:
        raise ValueError(
            "filing.period_end_date is required — NULL-period scrapes "
            "must be skipped by the caller, not persisted under a "
            "synthetic date"
        )
    period_end = filing.period_end_date
    existing = db.execute(
        select(InstitutionalFiling).where(
            InstitutionalFiling.institutional_id == institutional.id,
            InstitutionalFiling.period_end_date == period_end,
        )
    ).scalar_one_or_none()
    if existing is None:
        row = InstitutionalFiling(
            institutional_id=institutional.id,
            period_end_date=period_end,
            # SEC path threads EDGAR's filingDate; Dataroma doesn't
            # expose one → the DTO default (None) persists as NULL.
            filed_date=filing.filed_date,
            total_value_usd=filing.total_value_usd,
            total_positions=len(filing.holdings) or None,
        )
        db.add(row)
        db.flush()
        return row, True
    # Wipe + re-insert holdings: simpler than a per-row diff, and
    # the table is small (one filing ≈ a few dozen to a few hundred rows).
    db.execute(
        delete(InstitutionalHolding).where(
            InstitutionalHolding.filing_id == existing.id
        )
    )
    existing.total_value_usd = filing.total_value_usd
    existing.total_positions = len(filing.holdings) or None
    # Only overwrite with a KNOWN filed_date — a Dataroma re-scrape of a
    # period must not null out a previously-threaded SEC date.
    if filing.filed_date is not None:
        existing.filed_date = filing.filed_date
    db.flush()
    return existing, False


def insert_holdings(
    db: Session,
    filing: InstitutionalFiling,
    rows: Sequence,
) -> int:
    """Bulk-insert holdings rows. Caller must have wiped any prior
    rows for this filing (see `upsert_filing`)."""
    if not rows:
        return 0
    objs = [
        InstitutionalHolding(
            filing_id=filing.id,
            ticker=h.ticker,
            company_name=h.company_name,
            shares=h.shares,
            value_usd=h.value_usd,
            portfolio_pct=h.portfolio_pct,
            qoq_change_pct=h.qoq_change_pct,
            qoq_change_shares=h.qoq_change_shares,
            action=h.action,
        )
        for h in rows
    ]
    db.add_all(objs)
    db.flush()
    return len(objs)


def persist_scrape_results(
    db: Session,
    results: Iterable[tuple[ScrapedManager, ScrapedFiling | None]],
    *,
    type_: str = "superinvestor",
    source: str = "dataroma",
    compute_qoq: bool = False,
    type_resolver: callable | None = None,
) -> UpsertResult:
    """End-to-end persistence of a full scrape pass.

    Args:
        type_: default `Institutional.type` for newly-upserted rows.
            Phase 1 (Dataroma) uses "superinvestor"; Phase 2 (SEC) uses
            "institutional" or "hedge_fund" (per-fund, via type_resolver);
            Phase 3 (HedgeFollow) uses "hedge_fund".
        source: discriminator for `Institutional.source`. Lets us keep
            Dataroma + SEC + HedgeFollow rows side by side without
            collisions (slugs are unique-prefixed per source).
        compute_qoq: when True, after persisting holdings we look at
            the previous filing for the same fund and compute Q/Q delta
            + action labels. Required for SEC 13F (which doesn't ship
            those values); skipped for Dataroma (which precomputes them).
        type_resolver: optional `(slug) -> str` to override `type_`
            per-fund. SEC's curated list mixes "institutional" and
            "hedge_fund" — the resolver lets the caller assign each.

    Commits at the end. On any partial failure we still commit what
    succeeded so the UI shows the partial set rather than nothing.
    """
    summary = UpsertResult(0, 0, 0, 0, 0)
    for manager, filing in results:
        if filing is None:
            continue
        if filing.period_end_date is None:
            # Header parse failed → no real quarter-end. Persisting under a
            # synthetic "today" would mint a fake filing that then wins as
            # "latest" in every aggregate forever (audit 2026-07-07). Skip;
            # next week's run retries once the page parses again.
            summary.filings_skipped_no_period += 1
            logger.warning(
                f"[institutionals] {manager.slug}: scrape has no "
                "period_end_date — skipping (not persisting a synthetic date)"
            )
            continue
        eff_type = type_resolver(manager.slug) if type_resolver else type_
        inst, created = upsert_institutional(
            db, manager, type_=eff_type, source=source,
        )
        if created:
            summary.institutionals_added += 1
        else:
            summary.institutionals_updated += 1
        if deposito_incompleto(db, inst, filing):
            summary.filings_skipped_incompleti += 1
            logger.warning(
                f"[institutionals] {manager.slug}: deposito {filing.period_end_date} "
                f"incompleto ({len(filing.holdings)} posizioni, valore "
                f"{filing.total_value_usd}) — saltato, non letto come liquidazione"
            )
            continue
        f_row, f_created = upsert_filing(db, inst, filing)
        if f_created:
            summary.filings_added += 1
        else:
            summary.filings_replaced += 1
        summary.holdings_inserted += insert_holdings(db, f_row, filing.holdings)
        if compute_qoq:
            compute_qoq_deltas(db, inst, f_row)
    db.commit()
    return summary


#: I rapporti di split che si riconoscono. Un 13F conta le azioni DOPO lo
#: split, e il confronto con il trimestre prima lo leggeva come un acquisto:
#: CRWD (4:1, giugno 2026) risultava +322% per BlackRock, +412% per Fidelity.
_RAPPORTI_SPLIT = (2.0, 3.0, 4.0, 5.0, 8.0, 10.0, 15.0, 20.0, 25.0, 30.0, 40.0, 50.0)
_TOLLERANZA_SPLIT = 0.04


def _chiusure_prima_di(db: Session, tickers: set[str], giorno: date) -> dict[str, float]:
    """L'ultima chiusura (rettificata) entro `giorno`, per i titoli del catalogo."""
    from app.models import OhlcvDaily  # noqa: PLC0415

    if not tickers:
        return {}
    ultima = (
        select(OhlcvDaily.stock_id, func.max(OhlcvDaily.date).label("d"))
        .where(OhlcvDaily.date <= giorno, OhlcvDaily.date > giorno - timedelta(days=10))
        .group_by(OhlcvDaily.stock_id)
        .subquery()
    )
    righe = db.execute(
        select(Stock.ticker, OhlcvDaily.close)
        .join(OhlcvDaily, OhlcvDaily.stock_id == Stock.id)
        .join(ultima, (ultima.c.stock_id == OhlcvDaily.stock_id) & (ultima.c.d == OhlcvDaily.date))
        .where(Stock.ticker.in_(tickers))
    ).all()
    return {t: float(c) for t, c in righe if c}


def _fattore_split(
    prima: InstitutionalHolding, dopo: InstitutionalHolding,
    chiusura_prima: float | None, chiusura_dopo: float | None,
) -> float:
    """Il fattore per cui moltiplicare le quote di PRIMA per portarle sulla
    base di DOPO; 1.0 se non c'e' uno split riconoscibile.

    Il prezzo implicito nel 13F (valore / quote) cambia fra i due trimestri
    per il mercato e per lo split; le barre rettificate del catalogo dicono
    quanto e' il mercato, il resto e' lo split. Senza barre del titolo non si
    corregge: meglio un difetto noto che uno split inventato da un crollo.
    """
    if not (prima.shares and dopo.shares and prima.value_usd and dopo.value_usd):
        return 1.0
    if not (chiusura_prima and chiusura_dopo):
        return 1.0
    implicito = (prima.value_usd / prima.shares) / (dopo.value_usd / dopo.shares)
    mercato = chiusura_prima / chiusura_dopo
    k = implicito / mercato
    for r in _RAPPORTI_SPLIT:
        for candidato in (r, 1.0 / r):
            if abs(k / candidato - 1.0) <= _TOLLERANZA_SPLIT:
                return candidato
    return 1.0


def compute_qoq_deltas(
    db: Session,
    institutional: Institutional,
    filing: InstitutionalFiling,
) -> int:
    """Backfill `qoq_change_pct` + `action` on the holdings of `filing`
    by joining against the previous quarter's filing for the same
    institutional.

    Used by SEC 13F (which doesn't include Q/Q deltas in the XML).
    Idempotent: re-running on the same filing recomputes from scratch.

    Action mapping:
      - shares went 0 → N        : "new"
      - shares grew (>2% delta)  : "add"
      - shares shrank (>2% delta): "reduce"
      - shares went N → 0        : "sold_out"
      - within ±2% no change     : "hold"

    The 2% noise threshold avoids tagging rebalance dust as "add".
    Returns the number of holdings updated.

    ⚠️ "new" requires a PRIOR filing as evidence. When this is the
    fund's first (and only) filing in our snapshot there is no baseline,
    so we genuinely *cannot tell* whether a position is newly opened or
    has been held for years — we leave `action=None` (unknown) rather
    than asserting "new". Asserting "new" on first filings was the bug
    that made every SEC-13F mega-fund (Vanguard, BlackRock, State
    Street, …) show "Nuovo" on literally every holding — see the
    institutional-holders UI fix.
    """
    prev = db.execute(
        select(InstitutionalFiling)
        .where(
            InstitutionalFiling.institutional_id == institutional.id,
            InstitutionalFiling.period_end_date < filing.period_end_date,
        )
        .order_by(InstitutionalFiling.period_end_date.desc())
        .limit(1)
    ).scalar_one_or_none()

    cur_holdings = db.execute(
        select(InstitutionalHolding)
        .where(InstitutionalHolding.filing_id == filing.id)
    ).scalars().all()

    if prev is None:
        # First filing: no Q/Q baseline to compare against. We CANNOT
        # know whether a position is newly opened or long-held, so we
        # must NOT label it "new" — leave it unknown (None). (Previously
        # this branch stamped every position "new", which made every
        # single-filing SEC-13F fund show "Nuovo" on every holding.)
        for h in cur_holdings:
            h.action = None
            h.qoq_change_pct = None
        db.flush()
        return len(cur_holdings)

    prev_by_ticker = {
        h.ticker: h
        for h in db.execute(
            select(InstitutionalHolding)
            .where(InstitutionalHolding.filing_id == prev.id)
        ).scalars().all()
    }

    comuni = {h.ticker for h in cur_holdings if h.ticker in prev_by_ticker}
    chiusure_prima = _chiusure_prima_di(db, comuni, prev.period_end_date)
    chiusure_dopo = _chiusure_prima_di(db, comuni, filing.period_end_date)

    cur_tickers: set[str] = set()
    for h in cur_holdings:
        cur_tickers.add(h.ticker)
        prev_h = prev_by_ticker.get(h.ticker)
        cur_shares = h.shares or 0
        prev_shares = (prev_h.shares if prev_h else 0) or 0
        if prev_h is not None and prev_shares:
            # Le quote di prima sulla base di dopo, se in mezzo c'e' uno split.
            prev_shares = prev_shares * _fattore_split(
                prev_h, h, chiusure_prima.get(h.ticker), chiusure_dopo.get(h.ticker),
            )

        if prev_h is None or prev_shares == 0:
            h.action = "new" if cur_shares > 0 else "hold"
            h.qoq_change_pct = None
            h.qoq_change_shares = cur_shares if cur_shares else None
            continue

        delta_shares = int(round(cur_shares - prev_shares))
        delta_pct = (delta_shares / prev_shares) * 100 if prev_shares else 0.0
        h.qoq_change_shares = delta_shares
        h.qoq_change_pct = round(delta_pct, 2)
        if abs(delta_pct) < 2.0:
            h.action = "hold"
        elif delta_pct > 0:
            h.action = "add"
        else:
            h.action = "reduce"

    # "Sold out" positions: in prev but not in current. We don't write
    # phantom rows for them — the position is gone from the latest
    # filing — but the editorial signal IS valuable. Re-introduce them
    # as zero-share holdings with action="sold_out" so the UI surfaces
    # the exit. This pattern matches Dataroma's behavior.
    sold_out_count = 0
    for ticker, prev_h in prev_by_ticker.items():
        if ticker in cur_tickers:
            continue
        if (prev_h.shares or 0) <= 0:
            continue
        db.add(
            InstitutionalHolding(
                filing_id=filing.id,
                ticker=ticker,
                company_name=prev_h.company_name,
                shares=0,
                value_usd=0,
                portfolio_pct=0.0,
                qoq_change_pct=-100.0,
                qoq_change_shares=-(prev_h.shares or 0),
                action="sold_out",
            )
        )
        sold_out_count += 1

    db.flush()
    return len(cur_holdings) + sold_out_count


# ---------------------------------------------------------------------------
# Query layer (used by the API)
# ---------------------------------------------------------------------------

@dataclass
class InstitutionalSummary:
    id: int
    slug: str
    name: str
    manager_name: str | None
    type: str
    source: str
    source_url: str | None
    description: str | None
    aum_usd: int | None
    latest_period_end: date | None
    total_value_usd: int | None
    total_positions: int | None


def list_institutionals(
    db: Session,
    *,
    type_: str | None = None,
    source: str | None = None,
    limit: int = 200,
) -> list[InstitutionalSummary]:
    """All institutionals + their latest filing summary in a single query.

    Uses a correlated subquery to grab MAX(period_end_date) per
    institutional, then joins back to `institutional_filings` to pull
    the metric columns. Ordered by name for stable UI rendering.
    """
    latest_subq = (
        select(
            InstitutionalFiling.institutional_id,
            func.max(InstitutionalFiling.period_end_date).label("max_period"),
        )
        .group_by(InstitutionalFiling.institutional_id)
        .subquery()
    )
    stmt = (
        select(
            Institutional,
            InstitutionalFiling.period_end_date,
            InstitutionalFiling.total_value_usd,
            InstitutionalFiling.total_positions,
        )
        .outerjoin(latest_subq, latest_subq.c.institutional_id == Institutional.id)
        .outerjoin(
            InstitutionalFiling,
            (InstitutionalFiling.institutional_id == Institutional.id)
            & (InstitutionalFiling.period_end_date == latest_subq.c.max_period),
        )
        .order_by(Institutional.name.asc())
        .limit(limit)
    )
    if type_:
        stmt = stmt.where(Institutional.type == type_)
    if source:
        stmt = stmt.where(Institutional.source == source)

    out: list[InstitutionalSummary] = []
    for inst, period_end, total_val, total_pos in db.execute(stmt).all():
        out.append(
            InstitutionalSummary(
                id=inst.id,
                slug=inst.slug,
                name=inst.name,
                manager_name=inst.manager_name,
                type=inst.type,
                source=inst.source,
                source_url=inst.source_url,
                description=inst.description,
                aum_usd=inst.aum_usd,
                latest_period_end=period_end,
                total_value_usd=total_val,
                total_positions=total_pos,
            )
        )
    return out


@dataclass
class HoldingDetail:
    ticker: str
    company_name: str | None
    shares: int | None
    value_usd: int | None
    portfolio_pct: float | None
    qoq_change_pct: float | None
    qoq_change_shares: int | None
    action: str | None
    # Catalog enrichment (None if ticker not in our catalog)
    stock_id: int | None
    stock_country: str | None
    stock_sector: str | None


@dataclass
class InstitutionalDetail:
    institutional: InstitutionalSummary
    holdings: list[HoldingDetail]
    filed_date: date | None
    available_periods: list[date]
    #: Quante righe ha la dichiarazione IN TUTTO, non quante ne porta questa
    #: pagina. Senza, una pagina corta e indistinguibile da «e finito».
    #:
    #: ⚠️ NON e `institutional.total_positions`, e i due differiscono su 145
    #: dichiarazioni su 356 — in entrambe le direzioni. Sui fondi SEC le righe
    #: eccedono le posizioni dichiarate, perche `compute_qoq_deltas` inserisce
    #: righe sintetiche per le uscite e non aggiorna mai `total_positions`; sui
    #: fondi Dataroma MANCANO, con zero uscite, perche lo scrape ne ha prese
    #: meno di quante il fondo ne dichiari. Sono due misure di cose diverse ed
    #: entrambe sono corrette per cio che contano.
    holdings_total: int = 0
    #: Le sole righe che servono agli AGGREGATI di livello-portafoglio — top 10
    #: per peso, infografica di composizione, presenza di posizioni chiuse.
    #:
    #: ⚠️ Viaggia a parte dalla pagina perche un aggregato che cambia quando
    #: scorri non e un aggregato. E le uscite sono il caso che lo dimostra:
    #: hanno `portfolio_pct` a zero o nullo, quindi nell'ordinamento per peso
    #: finiscono ULTIME e nessuna prima pagina ne contiene una, per quanto
    #: grande — in produzione la dichiarazione maggiore ne ha 1.301 su 7.530.
    composition: list[HoldingDetail] = field(default_factory=list)


def get_institutional_detail(
    db: Session,
    slug: str,
    *,
    period_end: date | None = None,
    limit: int = 100,
    offset: int = 0,
) -> InstitutionalDetail | None:
    """Return one institutional + the requested filing's holdings.

    `period_end=None` means "latest available". Holdings sorted by
    `portfolio_pct DESC` so the heaviest convictions appear at top.
    Tickers that match a row in `stocks` are enriched with
    `stock_id` + `country` + `sector` for cross-linking in the UI.
    """
    inst = db.execute(
        select(Institutional).where(Institutional.slug == slug)
    ).scalar_one_or_none()
    if inst is None:
        return None

    # Resolve target filing
    filings_q = (
        select(InstitutionalFiling)
        .where(InstitutionalFiling.institutional_id == inst.id)
        .order_by(InstitutionalFiling.period_end_date.desc())
    )
    filings = list(db.execute(filings_q).scalars().all())
    if not filings:
        # Institutional with no filings yet (just registered, not yet scraped)
        summary = InstitutionalSummary(
            id=inst.id, slug=inst.slug, name=inst.name,
            manager_name=inst.manager_name, type=inst.type, source=inst.source,
            source_url=inst.source_url, description=inst.description,
            aum_usd=inst.aum_usd, latest_period_end=None,
            total_value_usd=None, total_positions=None,
        )
        return InstitutionalDetail(
            institutional=summary, holdings=[],
            filed_date=None, available_periods=[],
        )

    if period_end is None:
        target = filings[0]
    else:
        target = next(
            (f for f in filings if f.period_end_date == period_end),
            filings[0],
        )

    holdings_total = int(db.execute(
        select(func.count())
        .select_from(InstitutionalHolding)
        .where(InstitutionalHolding.filing_id == target.id)
    ).scalar_one())

    # ⚠️ La pagina si prende SENZA il join sul catalogo, e non e un dettaglio
    # di stile. Lo stesso ticker puo stare su piu righe di `stocks` — il
    # vincolo unico e su `(ticker, exchange)` — e un LEFT JOIN che moltiplica
    # una riga, seguito da una deduplicazione in Python, restituirebbe una
    # pagina piu CORTA del limite chiesto, in silenzio. Oggi il fan-out e zero
    # (misurato in produzione su 377.995 righe), ma CLAUDE.md chiede
    # esplicitamente di tenere la difesa perche un bug di ingestione puo farlo
    # riemergere: qui la difesa e strutturale invece che difensiva, perche la
    # pagina non puo proprio moltiplicarsi.
    pagina = db.execute(
        select(InstitutionalHolding)
        .where(InstitutionalHolding.filing_id == target.id)
        .order_by(
            InstitutionalHolding.portfolio_pct.desc().nullslast(),
            InstitutionalHolding.value_usd.desc().nullslast(),
            InstitutionalHolding.id.asc(),
        )
        .limit(limit)
        .offset(offset)
    ).scalars().all()

    # Una sola lettura del catalogo per i ticker di QUESTA pagina. Il primo che
    # arriva vince, che e il pattern difensivo di CLAUDE.md applicato dove non
    # puo influenzare quante righe escono.
    catalogo: dict[str, tuple[int, str | None, str | None]] = {}
    tickers = [h.ticker for h in pagina if h.ticker]
    if tickers:
        for sid, tk, paese, settore in db.execute(
            select(Stock.id, Stock.ticker, Stock.country, Stock.sector)
            .where(Stock.ticker.in_(tickers))
            .order_by(Stock.id.asc())
        ).all():
            catalogo.setdefault(tk, (sid, paese, settore))

    # Le piu pesanti + un pugno di uscite: l'infografica taglia a `max` da sola,
    # ma senza uscite nell'elenco non puo riservare loro alcuno slot.
    _VIVE, _USCITE = 15, 5
    vive = db.execute(
        select(InstitutionalHolding)
        .where(
            InstitutionalHolding.filing_id == target.id,
            (InstitutionalHolding.action.is_(None))
            | (InstitutionalHolding.action != "sold_out"),
        )
        .order_by(InstitutionalHolding.portfolio_pct.desc().nullslast())
        .limit(_VIVE)
    ).scalars().all()
    uscite = db.execute(
        select(InstitutionalHolding)
        .where(
            InstitutionalHolding.filing_id == target.id,
            InstitutionalHolding.action == "sold_out",
        )
        .order_by(InstitutionalHolding.value_usd.desc().nullslast())
        .limit(_USCITE)
    ).scalars().all()

    holdings: list[HoldingDetail] = []
    for h in pagina:
        stock_id, country, sector = catalogo.get(h.ticker, (None, None, None))
        holdings.append(
            HoldingDetail(
                ticker=h.ticker,
                company_name=h.company_name,
                shares=h.shares,
                value_usd=h.value_usd,
                portfolio_pct=h.portfolio_pct,
                qoq_change_pct=h.qoq_change_pct,
                qoq_change_shares=h.qoq_change_shares,
                action=h.action,
                stock_id=stock_id,
                stock_country=country,
                stock_sector=sector,
            )
        )

    summary = InstitutionalSummary(
        id=inst.id, slug=inst.slug, name=inst.name,
        manager_name=inst.manager_name, type=inst.type, source=inst.source,
        source_url=inst.source_url, description=inst.description,
        aum_usd=inst.aum_usd, latest_period_end=target.period_end_date,
        total_value_usd=target.total_value_usd,
        total_positions=target.total_positions,
    )
    def _dettaglio(h: InstitutionalHolding) -> HoldingDetail:
        sid, paese, settore = catalogo_comp.get(h.ticker, (None, None, None))
        return HoldingDetail(
            ticker=h.ticker, company_name=h.company_name, shares=h.shares,
            value_usd=h.value_usd, portfolio_pct=h.portfolio_pct,
            qoq_change_pct=h.qoq_change_pct, qoq_change_shares=h.qoq_change_shares,
            action=h.action, stock_id=sid, stock_country=paese, stock_sector=settore,
        )

    catalogo_comp: dict[str, tuple[int, str | None, str | None]] = {}
    tk_comp = [h.ticker for h in [*vive, *uscite] if h.ticker]
    if tk_comp:
        for sid, tk, paese, settore in db.execute(
            select(Stock.id, Stock.ticker, Stock.country, Stock.sector)
            .where(Stock.ticker.in_(tk_comp))
            .order_by(Stock.id.asc())
        ).all():
            catalogo_comp.setdefault(tk, (sid, paese, settore))

    return InstitutionalDetail(
        institutional=summary,
        holdings=holdings,
        filed_date=target.filed_date,
        available_periods=[f.period_end_date for f in filings],
        holdings_total=holdings_total,
        composition=[_dettaglio(h) for h in [*vive, *uscite]],
    )


# ---------------------------------------------------------------------------
# Aggregate stats: most-picked, recent buys/sells, sector tilt
# ---------------------------------------------------------------------------

@dataclass
class TickerAggregate:
    ticker: str
    company_name: str | None
    holder_count: int       # how many institutionals hold it (latest filing each)
    total_value_usd: int    # sum of value_usd across those holders
    total_pct_sum: float    # sum of portfolio_pct (rough conviction proxy)
    holders: list[str]      # institutional names holding it (display)
    stock_id: int | None
    stock_country: str | None
    stock_sector: str | None


@dataclass
class ActionAggregate:
    """One row in the "recent buys" / "recent sells" leaderboard."""
    ticker: str
    company_name: str | None
    institutional_slug: str
    institutional_name: str
    period_end_date: date
    action: str
    qoq_change_pct: float | None
    portfolio_pct: float | None
    # Position value at the filing's report date — the absolute $
    # amount the fund holds. Without this the UI can only show "+12%
    # of portfolio" without the dollar context (a 12% buy at a $100M
    # AUM fund is trivial; at Berkshire it's $200B).
    value_usd: int | None
    # Catalog enrichment for the row's ticker — drives the StockLogo
    # CDN lookup in the UI and the Link-vs-text decision (off-catalog
    # tickers render as static text). Same pattern as HoldingDetail.
    stock_id: int | None


@dataclass
class AggregateStats:
    most_picked: list[TickerAggregate]
    recent_buys: list[ActionAggregate]
    recent_sells: list[ActionAggregate]
    sector_tilt: dict[str, int]    # sector -> total $ across all latest filings


def _latest_filings_subq(db: Session):
    """Helper: subquery yielding (institutional_id, latest_filing_id)."""
    rank = (
        select(
            InstitutionalFiling.id.label("filing_id"),
            InstitutionalFiling.institutional_id,
            InstitutionalFiling.period_end_date,
        )
        .subquery()
    )
    latest = (
        select(
            InstitutionalFiling.institutional_id,
            func.max(InstitutionalFiling.period_end_date).label("max_period"),
        )
        .group_by(InstitutionalFiling.institutional_id)
        .subquery()
    )
    return rank, latest


def get_aggregate_stats(
    db: Session,
    *,
    type_: str | None = None,
    most_picked_limit: int = 25,
    recent_actions_limit: int = 20,
    action_quarters: int | None = None,
) -> AggregateStats:
    """Cross-portfolio rollups for the InstitutionalsPage overview.

    Holdings and sector weights use the latest filing per fund. Actions can
    span a calendar-quarter window ending at the latest period of the cohort.

    Honesty guards (audit 2026-07-07):
    - latest filings older than `MAX_FILING_AGE_MONTHS` are excluded
      entirely (same cutoff as `holders_for_ticker`) — a fund whose
      newest snapshot is from 2014 must not mix into 2026 aggregates;
    - "new" rows in recent-buys require a prior filing as evidence
      (same rule as `_substantiated_new`) — single-filing funds can't
      claim "Nuovo";
    - dual share classes are folded onto the primary ticker in
      most-picked so GOOG+GOOGL holders count as one name.
    """
    rank, latest = _latest_filings_subq(db)

    # Latest filing IDs per institutional, optionally filtered by type.
    # The freshness cutoff drops funds whose LATEST filing is a fossil —
    # they have nothing current to contribute, so they exit the
    # aggregate entirely rather than falling back to stale data.
    latest_ids_q = (
        select(InstitutionalFiling.id, Institutional.id, InstitutionalFiling.period_end_date)
        .join(Institutional, Institutional.id == InstitutionalFiling.institutional_id)
        .join(
            latest,
            (latest.c.institutional_id == InstitutionalFiling.institutional_id)
            & (latest.c.max_period == InstitutionalFiling.period_end_date),
        )
        .where(InstitutionalFiling.period_end_date >= _freshness_cutoff())
    )
    if type_:
        latest_ids_q = latest_ids_q.where(Institutional.type == type_)
    latest_rows = db.execute(latest_ids_q).all()
    latest_filing_ids = [r[0] for r in latest_rows]

    if not latest_filing_ids:
        return AggregateStats(
            most_picked=[], recent_buys=[], recent_sells=[], sector_tilt={}
        )

    # ---- Most-picked: GROUP BY ticker over the latest filings ----
    # Share classes are folded onto the primary ticker BEFORE grouping, so
    # a GOOG holder and a GOOGL holder count as two holders of ONE name
    # (and a fund holding both classes still counts once — the
    # COUNT(DISTINCT institutional_id) semantics are preserved).
    canon_ticker = case(
        _SHARE_CLASS_PRIMARY,
        value=InstitutionalHolding.ticker,
        else_=InstitutionalHolding.ticker,
    ).label("ticker")
    mp_rows = db.execute(
        select(
            canon_ticker,
            func.max(InstitutionalHolding.company_name).label("company_name"),
            func.count(func.distinct(InstitutionalFiling.institutional_id)).label("holder_count"),
            func.coalesce(func.sum(InstitutionalHolding.value_usd), 0).label("total_value"),
            func.coalesce(func.sum(InstitutionalHolding.portfolio_pct), 0.0).label("total_pct"),
        )
        .join(InstitutionalFiling, InstitutionalFiling.id == InstitutionalHolding.filing_id)
        .where(InstitutionalHolding.filing_id.in_(latest_filing_ids), _DETIENE)
        .group_by(canon_ticker)
        .order_by(
            func.count(func.distinct(InstitutionalFiling.institutional_id)).desc(),
            func.coalesce(func.sum(InstitutionalHolding.value_usd), 0).desc(),
        )
        .limit(most_picked_limit)
    ).all()

    # Per-ticker holder names (top 5 each, for display). Uses the same
    # canonical ticker so GOOGL rows land under GOOG; the dedupe guard
    # keeps a fund holding both classes from appearing twice.
    top_tickers = [r[0] for r in mp_rows]
    holder_names_by_ticker: dict[str, list[str]] = defaultdict(list)
    if top_tickers:
        name_rows = db.execute(
            select(
                canon_ticker,
                Institutional.name,
                InstitutionalHolding.portfolio_pct,
            )
            .join(InstitutionalFiling, InstitutionalFiling.id == InstitutionalHolding.filing_id)
            .join(Institutional, Institutional.id == InstitutionalFiling.institutional_id)
            .where(
                InstitutionalHolding.filing_id.in_(latest_filing_ids),
                canon_ticker.in_(top_tickers),
                _DETIENE,
            )
            .order_by(InstitutionalHolding.portfolio_pct.desc().nullslast())
        ).all()
        for ticker, name, _pct in name_rows:
            names = holder_names_by_ticker[ticker]
            if name not in names and len(names) < 5:
                names.append(name)

    # Catalog enrichment for top tickers
    catalog_by_ticker: dict[str, tuple[int | None, str | None, str | None]] = {}
    if top_tickers:
        cat_rows = db.execute(
            select(Stock.id, Stock.ticker, Stock.country, Stock.sector)
            .where(Stock.ticker.in_(top_tickers))
        ).all()
        for sid, ticker, country, sector in cat_rows:
            if ticker not in catalog_by_ticker:
                catalog_by_ticker[ticker] = (sid, country, sector)

    most_picked = [
        TickerAggregate(
            ticker=ticker,
            company_name=company_name,
            holder_count=int(holder_count),
            total_value_usd=int(total_value or 0),
            total_pct_sum=float(total_pct or 0.0),
            holders=holder_names_by_ticker.get(ticker, []),
            stock_id=catalog_by_ticker.get(ticker, (None, None, None))[0],
            stock_country=catalog_by_ticker.get(ticker, (None, None, None))[1],
            stock_sector=catalog_by_ticker.get(ticker, (None, None, None))[2],
        )
        for ticker, company_name, holder_count, total_value, total_pct in mp_rows
    ]

    # ---- Recent buys / sells: per-row action filter on latest filings ----
    # 13F-HR is long-only — these aren't long-vs-short cards.
    # "buys"  = bullish actions: {"new", "add"}    (open or grow a long)
    # "sells" = bearish actions: {"reduce", "sold_out"}    (trim or exit a long)
    #
    # Per-action allocation: a single ORDER BY can't surface a mix of
    # action types because the data is unbalanced — SEC 13F's first
    # filings produce 60k "new" rows that swamp Dataroma's 1.2k "add"
    # rows by absolute $ value, while Dataroma's reduces dominate sells
    # because SEC funds (first filings) never produce reduce/sold_out.
    # We work around that by splitting the limit across action types
    # and concatenating the results — half "new" + half "add" for buys,
    # similar for sells. Within each action type the same value-DESC
    # ordering applies.
    action_filing_ids = latest_filing_ids
    if action_quarters is not None:
        ultimo = max(r.period_end_date for r in latest_rows)
        indice = ultimo.year * 4 + (ultimo.month - 1) // 3 - action_quarters + 1
        anno, trimestre = divmod(indice, 4)
        dal = date(anno, trimestre * 3 + 1, 1)
        action_filing_ids = select(InstitutionalFiling.id).where(
            InstitutionalFiling.institutional_id.in_([r[1] for r in latest_rows]),
            InstitutionalFiling.period_end_date.between(dal, ultimo),
        )

    def _per_action(action: str, limit: int) -> list[ActionAggregate]:
        stmt = (
            select(
                InstitutionalHolding.ticker,
                InstitutionalHolding.company_name,
                Institutional.slug,
                Institutional.name,
                InstitutionalFiling.period_end_date,
                InstitutionalHolding.action,
                InstitutionalHolding.qoq_change_pct,
                InstitutionalHolding.portfolio_pct,
                InstitutionalHolding.value_usd,
                # LEFT JOIN to Stock so off-catalog tickers (CN ADRs,
                # OTC, ETFs the catalog skips) still surface in the
                # leaderboard with `stock_id=None`. Picking just the
                # min(id) deduplicates the catalog's known double rows
                # (see CLAUDE.md) without affecting visible behavior.
                func.min(Stock.id).label("stock_id"),
            )
            .join(InstitutionalFiling, InstitutionalFiling.id == InstitutionalHolding.filing_id)
            .join(Institutional, Institutional.id == InstitutionalFiling.institutional_id)
            .outerjoin(Stock, Stock.ticker == InstitutionalHolding.ticker)
            .where(
                InstitutionalHolding.filing_id.in_(action_filing_ids),
                InstitutionalHolding.action == action,
            )
            .group_by(
                InstitutionalHolding.id,
                Institutional.slug,
                Institutional.name,
                InstitutionalFiling.period_end_date,
            )
            .order_by(
                # Primary signal: absolute dollar magnitude. A $400B
                # "new" Vanguard NVDA position deserves to outrank a
                # $1B "add" with eye-popping Q/Q% from a smaller fund —
                # otherwise the cards are 100% "add" rows because the
                # latest-filing-by-period sort buried any SEC fund
                # whose latest 13F dropped before the latest Dataroma
                # refresh. value-DESC is what makes the action mix
                # actually appear in the top-N.
                func.coalesce(InstitutionalHolding.value_usd, 0).desc(),
                # Tiebreaker 1: most recent period when values tie —
                # we still prefer "recent" for the editorial label
                # but it's no longer dominant.
                InstitutionalFiling.period_end_date.desc(),
                # Tiebreaker 2: portfolio weight. A $50M position at a
                # $200M fund is more meaningful than the same $50M at
                # a $5T mega-cap mutual fund.
                InstitutionalHolding.portfolio_pct.desc().nullslast(),
                # Tiebreaker 3: |Q/Q| magnitude — last-resort sort.
                func.coalesce(
                    func.abs(InstitutionalHolding.qoq_change_pct), 0.0
                ).desc(),
            )
            .limit(limit)
        )
        if action == "new":
            # Same rule as `_substantiated_new` (SQL form): "new" is only
            # trustworthy when the fund has a filing STRICTLY OLDER than
            # this row's period — otherwise "first appearance" just means
            # "the only filing we have" and the label is unknown, not new.
            # Applied here as a hard WHERE so unsubstantiated first-snapshot
            # rows can never resurface in the buys card even if bad data
            # (pre-repair action='new' stamps) reappears upstream.
            prev_filing = aliased(InstitutionalFiling)
            stmt = stmt.where(
                select(prev_filing.id)
                .where(
                    prev_filing.institutional_id
                    == InstitutionalFiling.institutional_id,
                    prev_filing.period_end_date
                    < InstitutionalFiling.period_end_date,
                )
                .exists()
            )
        rows = db.execute(stmt).all()
        return [
            ActionAggregate(
                ticker=ticker, company_name=company_name,
                institutional_slug=slug, institutional_name=name,
                period_end_date=period_end, action=action,
                qoq_change_pct=qoq, portfolio_pct=pct,
                value_usd=value_usd, stock_id=stock_id,
            )
            for ticker, company_name, slug, name, period_end, action,
                qoq, pct, value_usd, stock_id in rows
        ]

    # Allocate the limit across action types, then merge by value DESC
    # so the visible top-N has a representative mix instead of being
    # dominated by whichever action type happens to have the largest
    # absolute $ values in the dataset.
    def _mixed(actions: list[str], limit: int) -> list[ActionAggregate]:
        # Each action gets a half-share of the limit (rounded up so
        # we don't lose slots on odd numbers). After fetching, we
        # merge-sort by value_usd DESC and trim to limit.
        per = max(1, (limit + len(actions) - 1) // len(actions))
        merged: list[ActionAggregate] = []
        for a in actions:
            merged.extend(_per_action(a, per))
        merged.sort(key=lambda r: r.value_usd or 0, reverse=True)
        return merged[:limit]

    recent_buys = _mixed(["new", "add"], recent_actions_limit)
    recent_sells = _mixed(["reduce", "sold_out"], recent_actions_limit)

    # ---- Sector tilt: sum of value_usd by sector across latest filings ----
    sector_rows = db.execute(
        select(
            Stock.sector,
            func.coalesce(func.sum(InstitutionalHolding.value_usd), 0).label("total"),
        )
        .join(InstitutionalHolding, InstitutionalHolding.ticker == Stock.ticker)
        .where(InstitutionalHolding.filing_id.in_(latest_filing_ids))
        .group_by(Stock.sector)
        .order_by(func.coalesce(func.sum(InstitutionalHolding.value_usd), 0).desc())
    ).all()
    sector_tilt: dict[str, int] = {}
    for sector, total in sector_rows:
        key = sector or "Unknown"
        sector_tilt[key] = sector_tilt.get(key, 0) + int(total or 0)

    return AggregateStats(
        most_picked=most_picked,
        recent_buys=recent_buys,
        recent_sells=recent_sells,
        sector_tilt=sector_tilt,
    )


# ---------------------------------------------------------------------------
# Per-stock card: which superinvestors hold this ticker?
# ---------------------------------------------------------------------------

def _substantiated_new(
    db: Session,
    pairs: Iterable[tuple[int, date]],
) -> set[int]:
    """Return the subset of institutional_ids whose "new" label can be
    TRUSTED — i.e. the fund has at least one filing strictly older than
    the holding's own period, so "first appearance in this filing" is a
    real, observed transition rather than just "the only filing we have".

    Many funds in our snapshot (every SEC-13F mega-fund — Vanguard,
    BlackRock, State Street, Fidelity, …) have exactly ONE filing. On a
    first filing there is no baseline, so a position labelled "new" is
    actually "unknown" — it may have been held for years. Surfacing
    "Nuovo" on all of them is misleading (it was the reported bug:
    "NUOVO appears on almost every row"). This guard lets the read paths
    demote those unsubstantiated "new" labels to None.

    `pairs` is (institutional_id, period_end_date) for the rows we're
    about to return; we only probe those funds, keeping the query cheap.
    """
    pairs = list(pairs)
    if not pairs:
        return set()
    inst_ids = {iid for iid, _ in pairs}
    # Earliest filing period per institutional (single grouped query).
    earliest_by_inst: dict[int, date] = {}
    for iid, earliest in db.execute(
        select(
            InstitutionalFiling.institutional_id,
            func.min(InstitutionalFiling.period_end_date),
        )
        .where(InstitutionalFiling.institutional_id.in_(inst_ids))
        .group_by(InstitutionalFiling.institutional_id)
    ).all():
        earliest_by_inst[iid] = earliest
    # "new" is trustworthy iff the fund filed BEFORE this holding's period.
    return {
        iid
        for iid, period in pairs
        if (earliest := earliest_by_inst.get(iid)) is not None
        and earliest < period
    }


@dataclass
class TickerHolder:
    institutional_id: int
    institutional_slug: str
    institutional_name: str
    institutional_manager: str | None
    institutional_type: str
    period_end_date: date
    shares: int | None
    value_usd: int | None
    portfolio_pct: float | None
    shares_change_pct: float | None
    portfolio_weight_delta_pp: float | None
    action: str | None
    # Il valore della SOLA operazione del trimestre, non della posizione
    # (2026-11-22): le quote comprate o vendute al prezzo della dichiarazione.
    valore_operazione: int | None = None


def _valore_operazione(
    action: str | None,
    value_usd: int | None,
    qoq_change_pct: float | None,
    valore_prima: int | None,
) -> int | None:
    """Quanto vale l'operazione del trimestre, in dollari.

    nuova      il valore della posizione: e' tutta comprata nel trimestre;
    uscita     il valore della posizione PRECEDENTE (quella attuale e' zero);
    aumento /  le quote scambiate al prezzo della dichiarazione:
    riduzione  valore x |q/q| / (100 + q/q), perche' q/q e' sulle quote di
               prima. Senza q/q, la differenza fra i due valori (che contiene
               anche il movimento del prezzo, ed e' quindi solo un ripiego).
    """
    if action == "new":
        return value_usd
    if action == "sold_out":
        return valore_prima if valore_prima else (value_usd or None)
    if action in ("add", "reduce") and value_usd is not None:
        if qoq_change_pct is not None and qoq_change_pct > -100.0:
            return int(round(value_usd * abs(qoq_change_pct) / (100.0 + qoq_change_pct)))
        if valore_prima is not None:
            return abs(value_usd - valore_prima)
    return None


def _previous_portfolio_weights(
    db: Session,
    ticker: str,
    current_period_by_institution: dict[int, date],
) -> dict[int, tuple[float | None, int | None]]:
    """Return the ticker weight AND value in each fund's immediately prior filing.

    The previous *filing* matters here, not merely the previous row containing
    the ticker: skipping a quarter where the position was absent would invent
    a weight delta across non-consecutive snapshots.
    """
    if not current_period_by_institution:
        return {}

    filing_rows = db.execute(
        select(
            InstitutionalFiling.institutional_id,
            InstitutionalFiling.id,
            InstitutionalFiling.period_end_date,
        )
        .where(
            InstitutionalFiling.institutional_id.in_(current_period_by_institution)
        )
        .order_by(
            InstitutionalFiling.institutional_id,
            InstitutionalFiling.period_end_date.desc(),
        )
    ).all()

    previous_filing_by_institution: dict[int, int] = {}
    for institutional_id, filing_id, period_end in filing_rows:
        current_period = current_period_by_institution[institutional_id]
        if (
            period_end < current_period
            and institutional_id not in previous_filing_by_institution
        ):
            previous_filing_by_institution[institutional_id] = filing_id

    if not previous_filing_by_institution:
        return {}

    institution_by_filing = {
        filing_id: institutional_id
        for institutional_id, filing_id in previous_filing_by_institution.items()
    }
    weights: dict[int, tuple[float | None, int | None]] = {
        institutional_id: (None, None)
        for institutional_id in previous_filing_by_institution
    }
    rows = db.execute(
        select(
            InstitutionalHolding.filing_id,
            InstitutionalHolding.portfolio_pct,
            InstitutionalHolding.value_usd,
        ).where(
            InstitutionalHolding.filing_id.in_(institution_by_filing),
            InstitutionalHolding.ticker == ticker,
        )
    ).all()
    for filing_id, portfolio_pct, value_usd in rows:
        weights[institution_by_filing[filing_id]] = (portfolio_pct, value_usd)
    return weights


def _portfolio_weight_delta_pp(
    current_weight: float | None,
    previous_weight: float | None,
) -> float | None:
    if current_weight is None or previous_weight is None:
        return None
    delta = float(current_weight) - float(previous_weight)
    if not math.isfinite(delta) or abs(delta) > 100:
        return None
    return round(delta, 4)


def holders_for_ticker(
    db: Session,
    ticker: str,
    *,
    limit: int = 25,
    max_age_months: int = MAX_FILING_AGE_MONTHS,
) -> list[TickerHolder]:
    """Return the list of institutionals holding `ticker` in their
    latest filing. Used by the InstitutionalHoldersCard above the
    InsidersCard on stock detail pages.

    Stale filings (latest period_end_date older than `max_age_months`)
    are filtered out — see the user-reported case where Olstein's 2014
    filing and Cunniff LP's 2018 filing surfaced as "latest" because
    those funds simply hadn't published since then in our snapshot,
    and showed up in /stocks/AAPL alongside 2025-Q4 and 2026-Q1 rows.
    18 months catches "the latest two quarters of activity" while
    keeping a fund that just missed a deadline visible.

    Ordered by `period_end_date DESC` first (most recent activity on
    top — what the user asked to see), then `portfolio_pct DESC` as
    tiebreaker (conviction wins within the same period). Limit is 25
    by default — beyond that the card would bleed into a full-page
    table; UI shows a "view all" link.
    """
    rank, latest = _latest_filings_subq(db)
    cutoff = _freshness_cutoff(max_age_months)
    rows = db.execute(
        select(
            Institutional.id,
            Institutional.slug,
            Institutional.name,
            Institutional.manager_name,
            Institutional.type,
            InstitutionalFiling.period_end_date,
            InstitutionalHolding.shares,
            InstitutionalHolding.value_usd,
            InstitutionalHolding.portfolio_pct,
            InstitutionalHolding.qoq_change_pct,
            InstitutionalHolding.action,
        )
        .join(
            InstitutionalFiling,
            InstitutionalFiling.id == InstitutionalHolding.filing_id,
        )
        .join(
            Institutional,
            Institutional.id == InstitutionalFiling.institutional_id,
        )
        .join(
            latest,
            (latest.c.institutional_id == Institutional.id)
            & (latest.c.max_period == InstitutionalFiling.period_end_date),
        )
        .where(
            InstitutionalHolding.ticker == ticker,
            InstitutionalFiling.period_end_date >= cutoff,
        )
        .order_by(
            InstitutionalFiling.period_end_date.desc(),
            InstitutionalHolding.portfolio_pct.desc().nullslast(),
            InstitutionalHolding.value_usd.desc().nullslast(),
        )
        .limit(limit)
    ).all()

    # Demote unsubstantiated "new" labels (single-filing funds have no
    # baseline → "Nuovo" is misleading). See `_substantiated_new`.
    trusted_new = _substantiated_new(
        db, ((r[0], r[5]) for r in rows if r[10] == "new")
    )
    previous_weights = _previous_portfolio_weights(
        db,
        ticker,
        {r[0]: r[5] for r in rows},
    )

    out: list[TickerHolder] = []
    for (
        inst_id, slug, name, manager_name, type_, period_end,
        shares, value_usd, portfolio_pct, qoq_change_pct, action,
    ) in rows:
        if action == "new" and inst_id not in trusted_new:
            action = None
        out.append(
            TickerHolder(
                institutional_id=inst_id,
                institutional_slug=slug,
                institutional_name=name,
                institutional_manager=manager_name,
                institutional_type=type_,
                period_end_date=period_end,
                shares=shares,
                value_usd=value_usd,
                portfolio_pct=portfolio_pct,
                shares_change_pct=qoq_change_pct,
                portfolio_weight_delta_pp=_portfolio_weight_delta_pp(
                    portfolio_pct,
                    previous_weights.get(inst_id, (None, None))[0],
                ),
                action=action,
                valore_operazione=_valore_operazione(
                    action, value_usd, qoq_change_pct,
                    previous_weights.get(inst_id, (None, None))[1],
                ),
            )
        )
    return out


def holder_counts_for_tickers(
    db: Session,
    tickers: Sequence[str],
    *,
    max_age_months: int = 18,
) -> dict[str, int]:
    """Batch "smart money" counter for the screener / alert badge: for
    each requested ticker, how many tracked funds hold it in their
    LATEST filing. Same holder semantics as `holders_for_ticker`, but
    ONE grouped query for the whole page of tickers instead of N.

    - Only each fund's latest filing counts (no cross-quarter double
      counting — same rule as `get_aggregate_stats`).
    - Stale funds (latest period older than `max_age_months`) are
      excluded, mirroring `holders_for_ticker`'s freshness cutoff.
    - `sold_out` phantom rows (shares == 0) don't count — an exited
      position isn't a holder. NULL shares still count (some Dataroma
      rows carry value without a share count).

    Returns {ticker: n_funds}. Tickers with zero holders are simply
    ABSENT from the dict — callers treat missing as 0.
    """
    wanted = list(dict.fromkeys(t for t in tickers if t))
    if not wanted:
        return {}
    _rank, latest = _latest_filings_subq(db)
    cutoff = date.today() - timedelta(days=int(30.4 * max_age_months))
    rows = db.execute(
        select(
            InstitutionalHolding.ticker,
            func.count(func.distinct(InstitutionalFiling.institutional_id)),
        )
        .join(
            InstitutionalFiling,
            InstitutionalFiling.id == InstitutionalHolding.filing_id,
        )
        .join(
            latest,
            (latest.c.institutional_id == InstitutionalFiling.institutional_id)
            & (latest.c.max_period == InstitutionalFiling.period_end_date),
        )
        .where(
            InstitutionalHolding.ticker.in_(wanted),
            InstitutionalFiling.period_end_date >= cutoff,
            _DETIENE,
        )
        .group_by(InstitutionalHolding.ticker)
    ).all()
    return {ticker: int(n) for ticker, n in rows}


def historical_holders_for_ticker(
    db: Session,
    ticker: str,
    *,
    limit: int = 25,
    exclude_ids: set[int] | None = None,
) -> list[TickerHolder]:
    """Funds that held `ticker` at some point but are NOT current
    holders (per `holders_for_ticker`): either they sold out (their
    latest filing no longer lists it) or their last filing listing it
    is older than the 18-month freshness cutoff.

    For each such fund we surface their *most recent* holding of the
    ticker — i.e. the last filing in which they still held it — so the
    infographic can show "who used to hold this, and how big it was the
    last time we saw it". The `action` on that row (typically
    `sold_out`) carries the exited signal to the UI.

    Distinct from `holders_for_ticker`, this query does NOT join the
    institution's *latest filing*; it ranks by the latest filing **in
    which the ticker actually appears**. `exclude_ids` removes the
    current holders so the two lists never double-count a fund.
    """
    exclude_ids = set(exclude_ids or [])

    # Latest period in which each institution still held the ticker.
    last_held = (
        select(
            InstitutionalFiling.institutional_id.label("inst_id"),
            func.max(InstitutionalFiling.period_end_date).label("max_period"),
        )
        .join(
            InstitutionalHolding,
            InstitutionalHolding.filing_id == InstitutionalFiling.id,
        )
        .where(InstitutionalHolding.ticker == ticker)
        .group_by(InstitutionalFiling.institutional_id)
        .subquery()
    )
    rows = db.execute(
        select(
            Institutional.id,
            Institutional.slug,
            Institutional.name,
            Institutional.manager_name,
            Institutional.type,
            InstitutionalFiling.period_end_date,
            InstitutionalHolding.shares,
            InstitutionalHolding.value_usd,
            InstitutionalHolding.portfolio_pct,
            InstitutionalHolding.qoq_change_pct,
            InstitutionalHolding.action,
        )
        .join(
            InstitutionalFiling,
            InstitutionalFiling.id == InstitutionalHolding.filing_id,
        )
        .join(
            Institutional,
            Institutional.id == InstitutionalFiling.institutional_id,
        )
        .join(
            last_held,
            (last_held.c.inst_id == Institutional.id)
            & (last_held.c.max_period == InstitutionalFiling.period_end_date),
        )
        .where(InstitutionalHolding.ticker == ticker)
        .order_by(
            InstitutionalFiling.period_end_date.desc(),
            InstitutionalHolding.value_usd.desc().nullslast(),
            InstitutionalHolding.portfolio_pct.desc().nullslast(),
        )
        # over-fetch: excluded current holders are dropped post-query
        .limit(limit + len(exclude_ids))
    ).all()

    # Same "new"-substantiation guard as the current-holder path.
    trusted_new = _substantiated_new(
        db, ((r[0], r[5]) for r in rows if r[10] == "new")
    )
    previous_weights = _previous_portfolio_weights(
        db,
        ticker,
        {r[0]: r[5] for r in rows},
    )

    out: list[TickerHolder] = []
    for (
        inst_id, slug, name, manager_name, type_, period_end,
        shares, value_usd, portfolio_pct, qoq_change_pct, action,
    ) in rows:
        if inst_id in exclude_ids:
            continue
        if action == "new" and inst_id not in trusted_new:
            action = None
        out.append(
            TickerHolder(
                institutional_id=inst_id,
                institutional_slug=slug,
                institutional_name=name,
                institutional_manager=manager_name,
                institutional_type=type_,
                period_end_date=period_end,
                shares=shares,
                value_usd=value_usd,
                portfolio_pct=portfolio_pct,
                shares_change_pct=qoq_change_pct,
                portfolio_weight_delta_pp=_portfolio_weight_delta_pp(
                    portfolio_pct,
                    previous_weights.get(inst_id, (None, None))[0],
                ),
                action=action,
                valore_operazione=_valore_operazione(
                    action, value_usd, qoq_change_pct,
                    previous_weights.get(inst_id, (None, None))[1],
                ),
            )
        )
        if len(out) >= limit:
            break
    return out
