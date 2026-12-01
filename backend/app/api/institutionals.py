"""Institutional / superinvestor portfolio endpoints.

Five routes:
- GET /api/institutionals                          (list + summaries)
- GET /api/institutionals/aggregate                (cross-portfolio rollups)
- GET /api/institutionals/holder-counts            (batch smart-money badge)
- GET /api/institutionals/{slug}                   (one portfolio detail)
- GET /api/stocks/{ticker}/institutional-holders   (sidebar card on stock page)

The 4th lives under `/api/stocks/...` for URL hygiene (it's logically a
sub-resource of the stock). It's wired here in the institutionals
router because the underlying query lives in `institutional_service`
and we want all institutional-domain code grouped.
"""
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.core.cache_fresca import CachePerChiave
from app.models import User
from app.schemas.institutional import (
    AggregateStatsOut,
    HoldingDetailOut,
    InstitutionalDetailOut,
    InstitutionalSummaryOut,
    OperazioniTrimestreOut,
    TickerHolderOut,
    TickerHoldersOut,
)
from app.services import institutional_service, operazioni_fondi_service

router = APIRouter(prefix="/api", tags=["institutionals"])


@router.get(
    "/institutionals",
    response_model=list[InstitutionalSummaryOut],
)
def list_institutionals(
    type: Annotated[str | None, Query()] = None,
    source: Annotated[str | None, Query()] = None,
    limit: int = 200,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[InstitutionalSummaryOut]:
    rows = institutional_service.list_institutionals(
        db, type_=type, source=source, limit=limit
    )
    return [InstitutionalSummaryOut.model_validate(r) for r in rows]


#: La raffica della home (2026-12-01): i 13F cambiano una volta al trimestre,
#: dieci minuti di eta' non si vedono.
CACHE_AGGREGATO: CachePerChiave = CachePerChiave("fondi-aggregato", 600)
CACHE_OPERAZIONI: CachePerChiave = CachePerChiave("fondi-operazioni", 600)


@router.get(
    "/institutionals/aggregate",
    response_model=AggregateStatsOut,
)
def aggregate(
    type: Annotated[str | None, Query()] = None,
    most_picked_limit: int = 25,
    recent_actions_limit: int = 20,
    action_quarters: Annotated[int | None, Query(ge=1, le=4)] = None,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> AggregateStatsOut:
    """Cross-portfolio overview: most-picked tickers, recent buys/sells,
    sector tilt. action_quarters scopes only the buys and sells.

    Note: `/aggregate` is declared BEFORE `/{slug}` so FastAPI's path
    routing doesn't capture "aggregate" as a slug.
    """
    return CACHE_AGGREGATO.leggi(
        (type, most_picked_limit, recent_actions_limit, action_quarters),
        lambda: AggregateStatsOut.model_validate(institutional_service.get_aggregate_stats(
            db,
            type_=type,
            most_picked_limit=most_picked_limit,
            recent_actions_limit=recent_actions_limit,
            action_quarters=action_quarters,
        )),
    )


@router.get(
    "/institutionals/operazioni",
    response_model=OperazioniTrimestreOut,
)
def operazioni_trimestre(
    type: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 30,
    azione: Annotated[
        Literal["new", "add", "reduce", "sold_out"] | None,
        Query(description="Un solo tipo di operazione; assente = tutti"),
    ] = None,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> OperazioniTrimestreOut:
    """Le operazioni dei fondi nell'ultimo trimestre, dalla piu' grande in
    dollari. Dichiarata PRIMA di `/{slug}`."""
    return CACHE_OPERAZIONI.leggi(
        (type, limit, azione),
        lambda: OperazioniTrimestreOut.model_validate(operazioni_fondi_service.operazioni_ultimo_trimestre(
            db, type_=type, limit=limit,
            azioni=(azione,) if azione else operazioni_fondi_service.AZIONI,
        )),
    )


@router.get(
    "/institutionals/holder-counts",
    response_model=dict[str, int],
)
def holder_counts(
    tickers: Annotated[
        str,
        Query(description="Comma-separated tickers (max 100), e.g. AAPL,MSFT"),
    ],
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> dict[str, int]:
    """Smart-money badge: {ticker: n_funds} counting how many tracked
    funds hold each ticker in their latest (non-stale) filing. One
    batch call per screener page instead of a request per row.

    Tickers with zero holders are OMITTED from the response — the FE
    treats missing keys as 0 and hides the badge.

    Note: declared BEFORE `/{slug}` (like `/aggregate`) so FastAPI's
    path routing doesn't capture "holder-counts" as a slug.
    """
    wanted = [t.strip() for t in tickers.split(",") if t.strip()]
    if len(wanted) > 100:
        raise HTTPException(
            status_code=422, detail="Too many tickers (max 100 per call)"
        )
    return institutional_service.holder_counts_for_tickers(db, wanted)


@router.get(
    "/institutionals/{slug}",
    response_model=InstitutionalDetailOut,
)
def get_detail(
    slug: str,
    period_end: Annotated[date | None, Query()] = None,
    # ⚠️ Il valore di riposo e una PAGINA, non «tutte». Il difetto di FA-034 era
    # l'assenza di un limite: lasciarlo aperto per difetto rimetterebbe il caso
    # di partenza per ogni chiamante che non passa nulla. La dichiarazione piu
    # grande in produzione porta 7.530 righe.
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> InstitutionalDetailOut:
    detail = institutional_service.get_institutional_detail(
        db, slug, period_end=period_end, limit=limit, offset=offset
    )
    if detail is None:
        raise HTTPException(status_code=404, detail="Institutional not found")
    return InstitutionalDetailOut(
        institutional=InstitutionalSummaryOut.model_validate(detail.institutional),
        holdings=[HoldingDetailOut.model_validate(h) for h in detail.holdings],
        holdings_total=detail.holdings_total,
        composition=[HoldingDetailOut.model_validate(h) for h in detail.composition],
        filed_date=detail.filed_date,
        available_periods=detail.available_periods,
    )


@router.get(
    "/stocks/{ticker}/institutional-holders",
    response_model=TickerHoldersOut,
    tags=["stocks"],
)
def get_ticker_holders(
    ticker: str,
    limit: int = 25,
    include_historical: bool = False,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> TickerHoldersOut:
    """Used by the stock detail card. Returns the list of
    institutionals/superinvestors holding `ticker` in their latest
    filing. Empty list = no tracked fund holds it (still a 200,
    not a 404).

    With `include_historical=true` the response also carries a
    `historical` list: funds that held the ticker in the past but are
    no longer current holders (sold out or stale), each with their
    most recent holding — used by the dual-encoded infographic to show
    past conviction alongside live positions."""
    holders = institutional_service.holders_for_ticker(db, ticker, limit=limit)
    historical: list[TickerHolderOut] = []
    if include_historical:
        current_ids = {h.institutional_id for h in holders}
        hist = institutional_service.historical_holders_for_ticker(
            db, ticker, limit=limit, exclude_ids=current_ids
        )
        historical = [TickerHolderOut.model_validate(h) for h in hist]
    return TickerHoldersOut(
        ticker=ticker,
        holders=[TickerHolderOut.model_validate(h) for h in holders],
        historical=historical,
    )
