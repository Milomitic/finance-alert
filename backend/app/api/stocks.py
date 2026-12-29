"""Stock router."""
import datetime as dt
import json
import threading
from datetime import UTC
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from loguru import logger
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.api.indicatori_compatti import Formato, serie_compatte
from app.core.cache_fresca import CacheFresca
from app.core.errors import UpstreamError
from app.core.visibility import visible_country_clause
from app.models import Index, OhlcvDaily, Stock, StockIndex, User
from app.schemas.alert import AlertOut
from app.schemas.stock import (
    FilterOptionsOut,
    IndexOptionOut,
    StockMetricsRefOut,
    StockOut,
    StockScoreRefOut,
    StockSearchItemOut,
    StockSearchOut,
    TechnicalScoreRefOut,
)
from app.schemas.stock_detail import (
    AnalystActionOut,
    AnalystPriceTargetOut,
    AnalystRatingOut,
    CompanyProfileOut,
    EffectiveRuleOut,
    EtfHoldingOut,
    EtfHoldingsOut,
    FundamentalsAnnualOut,
    FundamentalsEarningsOut,
    FundamentalsOut,
    FundamentalsQuarterlyOut,
    IndicatorPeriodsOut,
    IndicatorPointOut,
    IndicatorSeriesOut,
    InsiderTransactionOut,
    LiveQuoteOut,
    LiveQuotesBatchOut,
    MicroDataOut,
    OhlcvBarOut,
    StockDetailOut,
    StockKpisOut,
    StockNewsItemOut,
    StockNewsOut,
)
from app.services import (
    etf_holdings_service,
    etoro_catalogo_service,
    fetch_cache_store,
    institutional_service,
    live_quote_service,
    news_analyst_extractor,
    price_base,
    stock_detail_service,
    stock_fundamentals_service,
    stock_news_service,
)
from app.services.earnings_session_timing import classify_session_timing
from app.services.stock_service import (
    SORTABLE_COLUMNS,
    StockFilter,
    get_filter_options,
    search_stocks,
)

router = APIRouter(prefix="/api/stocks", tags=["stocks"])


def _validate_score_param(value: float | None, name: str) -> None:
    """Raise 422 if a score param is outside [0, 100]."""
    if value is not None and not (0.0 <= value <= 100.0):
        raise HTTPException(status_code=422, detail=f"{name} must be in [0, 100]")


@router.get("/search", response_model=StockSearchOut)
def search(
    q: str | None = None,
    exchange: Annotated[list[str] | None, Query()] = None,
    sector: Annotated[list[str] | None, Query()] = None,
    industry: Annotated[list[str] | None, Query()] = None,
    country: Annotated[list[str] | None, Query()] = None,
    index: Annotated[list[str] | None, Query()] = None,
    risk: Annotated[list[str] | None, Query()] = None,
    min_score: float | None = None,
    score_max: float | None = None,
    profitability_min: float | None = None,
    sustainability_min: float | None = None,
    growth_min: float | None = None,
    value_min: float | None = None,
    sentiment_min: float | None = None,
    # Pillar maxes — symmetric caps (0-100, same validation as the mins).
    profitability_max: float | None = None,
    sustainability_max: float | None = None,
    growth_max: float | None = None,
    value_max: float | None = None,
    sentiment_max: float | None = None,
    tech_min: float | None = None,
    tech_max: float | None = None,
    posture: Annotated[list[str] | None, Query()] = None,
    price_min: float | None = None,
    price_max: float | None = None,
    change_min: float | None = None,
    change_max: float | None = None,
    rsi_min: float | None = None,
    rsi_max: float | None = None,
    above_ema50: bool = False,
    above_ema200: bool = False,
    near_52w_high: bool = False,
    near_52w_low: bool = False,
    vol_spike: bool = False,
    # Continuous vol_ratio lower bound (≥ 0) — the tunable sibling of the
    # fixed vol_spike (>2×) preset.
    vol_ratio_min: Annotated[float | None, Query(ge=0)] = None,
    volume_min: float | None = None,
    # % dal massimo 52w range: valori tipicamente ≤ 0 (0 = sul massimo).
    # Nessun clamp — il drawdown può superare -100 solo per dati corrotti,
    # e un filtro che non matcha nulla è innocuo.
    pct_off_high_min: float | None = None,
    pct_off_high_max: float | None = None,
    market_cap_min: float | None = None,
    market_cap_max: float | None = None,
    has_signals: bool = False,
    # Recency window (calendar days) for has_signals — the EXISTS is bounded
    # on signal_date (triggered_at date for legacy rows). 1..90, default 7;
    # ignored when has_signals is false.
    signals_within_days: Annotated[int, Query(ge=1, le=90)] = 7,
    exclude_etf: bool = False,
    solo_dati_completi: bool = False,
    # C-33: solo i titoli in posizione o fra i preferiti, la stessa regola
    # del filtro «I miei titoli» dei segnali.
    solo_miei: bool = False,
    sort_by: str = "ticker",
    sort_dir: str = "asc",
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> StockSearchOut:
    if sort_by not in SORTABLE_COLUMNS:
        raise HTTPException(
            status_code=422,
            detail=f"sort_by must be one of {sorted(SORTABLE_COLUMNS.keys())}",
        )
    if sort_dir not in ("asc", "desc"):
        raise HTTPException(status_code=422, detail="sort_dir must be 'asc' or 'desc'")
    if risk:
        valid_risk = {"conservative", "moderate", "aggressive"}
        bad = [r for r in risk if r not in valid_risk]
        if bad:
            raise HTTPException(
                status_code=422,
                detail=f"risk must be one of {sorted(valid_risk)}; got {bad}",
            )
    _validate_score_param(min_score, "min_score")
    _validate_score_param(score_max, "score_max")
    _validate_score_param(profitability_min, "profitability_min")
    _validate_score_param(sustainability_min, "sustainability_min")
    _validate_score_param(growth_min, "growth_min")
    _validate_score_param(value_min, "value_min")
    _validate_score_param(sentiment_min, "sentiment_min")
    _validate_score_param(profitability_max, "profitability_max")
    _validate_score_param(sustainability_max, "sustainability_max")
    _validate_score_param(growth_max, "growth_max")
    _validate_score_param(value_max, "value_max")
    _validate_score_param(sentiment_max, "sentiment_max")
    _validate_score_param(tech_min, "tech_min")
    _validate_score_param(tech_max, "tech_max")
    _validate_score_param(rsi_min, "rsi_min")
    _validate_score_param(rsi_max, "rsi_max")
    if posture:
        valid_post = {"Forte", "Neutro", "Debole"}
        badp = [x for x in posture if x not in valid_post]
        if badp:
            raise HTTPException(
                status_code=422,
                detail=f"posture must be one of {sorted(valid_post)}; got {badp}",
            )
    page = search_stocks(
        db,
        StockFilter(
            q=q,
            exchanges=exchange or [],
            sectors=sector or [],
            industries=industry or [],
            countries=country or [],
            index_codes=index or [],
            risk_tiers=risk or [],
            min_score=min_score,
            score_max=score_max,
            profitability_min=profitability_min,
            sustainability_min=sustainability_min,
            growth_min=growth_min,
            value_min=value_min,
            sentiment_min=sentiment_min,
            profitability_max=profitability_max,
            sustainability_max=sustainability_max,
            growth_max=growth_max,
            value_max=value_max,
            sentiment_max=sentiment_max,
            tech_min=tech_min,
            tech_max=tech_max,
            postures=posture or [],
            price_min=price_min,
            price_max=price_max,
            change_min=change_min,
            change_max=change_max,
            rsi_min=rsi_min,
            rsi_max=rsi_max,
            above_ema50=above_ema50,
            above_ema200=above_ema200,
            near_52w_high=near_52w_high,
            near_52w_low=near_52w_low,
            vol_spike=vol_spike,
            vol_ratio_min=vol_ratio_min,
            volume_min=volume_min,
            pct_off_high_min=pct_off_high_min,
            pct_off_high_max=pct_off_high_max,
            market_cap_min=market_cap_min,
            market_cap_max=market_cap_max,
            has_signals=has_signals,
            signals_within_days=signals_within_days,
            exclude_etf=exclude_etf,
            solo_dati_completi=solo_dati_completi,
            solo_miei=solo_miei,
            sort_by=sort_by,
            sort_dir=sort_dir,
            limit=limit,
            offset=offset,
        ),
    )
    return StockSearchOut(
        items=[
            StockSearchItemOut(
                stock=StockOut.model_validate(item.stock),
                score=StockScoreRefOut(
                    composite=item.score.composite,
                    risk_tier=item.score.risk_tier,
                    profitability=item.score.profitability,
                    sustainability=item.score.sustainability,
                    growth=item.score.growth,
                    value=item.score.value,
                    sentiment=item.score.sentiment,
                    composite_delta_7d=item.score.composite_delta_7d,
                ),
                technical=TechnicalScoreRefOut(
                    composite=item.technical.composite,
                    trend=item.technical.trend,
                    momentum=item.technical.momentum,
                    structure=item.technical.structure,
                    volume=item.technical.volume,
                    rel_strength=item.technical.rel_strength,
                    signals=item.technical.signals,
                    posture=item.technical.posture,
                ),
                metrics=StockMetricsRefOut(
                    last_close=item.metrics.last_close,
                    change_pct=item.metrics.change_pct,
                    ema50=item.metrics.ema50,
                    ema200=item.metrics.ema200,
                    rsi14=item.metrics.rsi14,
                    high_252=item.metrics.high_252,
                    low_252=item.metrics.low_252,
                    vol_ratio=item.metrics.vol_ratio,
                    vol_today=item.metrics.vol_today,
                    vol_avg_20=item.metrics.vol_avg_20,
                ),
            )
            for item in page.items
        ],
        total=page.total,
        has_more=page.has_more,
        # SQLite hands back naive datetimes; they were written as UTC
        # (market_stats persists datetime.now(UTC)) so re-tag before
        # serializing — the FE staleness math needs the explicit offset.
        metrics_computed_at=(
            page.metrics_computed_at.replace(tzinfo=UTC)
            if page.metrics_computed_at is not None
            and page.metrics_computed_at.tzinfo is None
            else page.metrics_computed_at
        ),
    )


@router.get("/filters", response_model=FilterOptionsOut)
def filters(
    db: Session = Depends(get_db), _user: User = Depends(get_current_user)
) -> FilterOptionsOut:
    opts = get_filter_options(db)
    return FilterOptionsOut(
        exchanges=opts.exchanges,
        sectors=opts.sectors,
        industries=opts.industries,
        countries=opts.countries,
        indices=[IndexOptionOut(code=i.code, name=i.name) for i in opts.indices],
    )


@router.get("/quotes", response_model=LiveQuotesBatchOut)
def get_quotes_batch(
    tickers: str,    # comma-separated
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> LiveQuotesBatchOut:
    """Live (10s-cached) quotes for up to 50 tickers in one request.

    Format: ?tickers=AAPL,MSFT,GOOGL — comma-separated. Order in the
    response matches the request order. Unknown tickers (not in catalog)
    are skipped silently rather than 404'ing the whole batch.

    Route position: MUST stay above `/{ticker}` below — without that,
    FastAPI matches `/quotes` against the path-param handler with
    ticker="quotes" and returns 404 "Stock not found". The dashboard's
    LiveVolumeMoversCard relies on this batch endpoint for live prices
    (see useLiveQuotes FE hook).
    """
    requested = [t.strip().upper() for t in tickers.split(",") if t.strip()]
    if not requested:
        raise HTTPException(status_code=422, detail="tickers query param required")
    if len(requested) > 50:
        raise HTTPException(status_code=422, detail="max 50 tickers per request")
    # Filter to tickers we know about (avoid hitting Yahoo for typos)
    known = set(
        db.execute(select(Stock.ticker).where(Stock.ticker.in_(requested)))
        .scalars().all()
    )
    valid = [t for t in requested if t in known]
    # Catalog reads are complete; release SQL capacity before upstream I/O.
    db.close()
    quotes_map = live_quote_service.get_quotes_batch(valid)
    return LiveQuotesBatchOut(
        quotes=[LiveQuoteOut(**quotes_map[t].__dict__) for t in valid if t in quotes_map],
    )


@router.get("/{ticker}", response_model=StockOut)
def get_one(
    ticker: str, db: Session = Depends(get_db), _user: User = Depends(get_current_user)
) -> StockOut:
    # Duplicate-tolerant read path. The "ticker is unique after
    # dedupe_stocks" assumption was WRONG in practice: ~59 tickers
    # (MPC, AAPL, AMZN, …) still have two catalog rows — CLAUDE.md is
    # explicit that the dedup is a deferred background task and that
    # read paths MUST tolerate duplicates with `.limit(1).scalars()
    # .first()`. `scalar_one_or_none()` here raised MultipleResultsFound
    # → /stocks/<dup> 500'd with "verifica che esista in catalogo" even
    # though the stock IS catalogued. All dup rows are equivalent for
    # this read. Hidden countries (CN/JP/KR) → 404 for deep links.
    stock = db.execute(
        select(Stock).where(
            Stock.ticker == ticker,
            visible_country_clause(),
        ).limit(1)
    ).scalars().first()
    if stock is None:
        raise HTTPException(status_code=404, detail="Stock not found")
    out = StockOut.model_validate(stock)
    _con_appartenenze(db, out, stock)
    return out




def _con_appartenenze(db: Session, out: StockOut, stock: Stock) -> StockOut:
    """Riempie le appartenenze di un titolo: indici e fondi.

    ⚠️ Esiste perche' la rotta del DETTAGLIO non le riempiva. `StockOut` le
    dichiara con un default (`[]`), quindi la pagina riceveva due liste vuote
    invece di un errore, e le pastiglie «S&P 500» e «fra i primi 25 di SOXX»
    semplicemente non comparivano — su ogni titolo, per sempre. E' la stessa
    forma di FA-055: un campo che una rotta non popola si serializza come
    vuoto, e da fuori «non e' in nessun indice» e «questa rotta non lo
    riempie» sono indistinguibili.

    Da qui in avanti le due rotte chiamano questa, quindi non possono piu'
    divergere in silenzio.
    """
    # Lettura da CACHE, quindi una query indicizzata e mai un fan-out di rete
    # su due dozzine di fondi al caricamento di una pagina.
    out.in_etfs = etf_holdings_service.etfs_containing(db, stock.ticker)
    # L'appartenenza a un indice era gia' nel catalogo e la leggeva soltanto
    # l'elenco dei filtri dello screener — 813 titoli su 986 ne hanno una.
    out.in_indices = [
        IndexOptionOut(code=code, name=name)
        for code, name in db.execute(
            select(Index.code, Index.name)
            .join(StockIndex, StockIndex.index_id == Index.id)
            .where(StockIndex.stock_id == stock.id)
            .order_by(Index.code)
        ).all()
    ]
    # I fondi tracciati che lo detengono: una query raggruppata, la stessa del
    # badge «N fondi» dello screener, cosi' i due numeri non possono divergere.
    out.fondi_detentori = institutional_service.holder_counts_for_tickers(db, [stock.ticker]).get(stock.ticker, 0)
    return out


def _safe_volume(v) -> int:
    """Coerce a possibly-None / NaN / float volume into a safe int.

    Intraday yfinance bars (30m/1h) sometimes report volume as None or NaN
    for pre/post-market sessions or in-flight bars. Daily bars from DB are
    always integers. The OhlcvBarOut schema is non-nullable int, so we
    map None/NaN to 0 to keep the schema honest without dropping the bar.
    """
    import math
    if v is None:
        return 0
    try:
        f = float(v)
    except (TypeError, ValueError):
        return 0
    if math.isnan(f) or math.isinf(f):
        return 0
    return int(f) if f > 0 else 0


@router.get("/{ticker}/detail", response_model=StockDetailOut)
def get_stock_detail(
    ticker: str,
    range: str = "1y",
    formato: Formato = "esteso",
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> StockDetailOut:
    # v2 timeframe vocabulary: 5m/30m/1h are intraday (yfinance live),
    # 1d/1w/1m are daily-resolution (DB-backed for catalog stocks).
    # Legacy keys (1y/3m/6m/5y/4h, and the now-removed "all") accepted for
    # backward-compat URLs and mapped to the nearest equivalent — "all"
    # → "1m" (monthly long-term view, its closest surviving meaning). 4h
    # was dropped because yfinance hourly bars don't divide cleanly into
    # 4h boundaries — see `services/timeframe_service.py` for rationale.
    LEGACY_TF_MAP = {
        "1y": "1d", "3m": "1h", "6m": "1h", "5y": "1w", "4h": "1h",
        "all": "1m",
    }
    if range in LEGACY_TF_MAP:
        range = LEGACY_TF_MAP[range]
    if range not in ("5m", "30m", "1h", "1d", "1w", "1m"):
        raise HTTPException(status_code=422, detail="invalid timeframe")
    if range in _GIORNALIERI:
        cache = _cache_dettaglio(ticker, range, formato)
        corpo = cache.leggi() if cache.accesa() else costruisci_dettaglio(db, ticker, range, formato)
    else:
        corpo = costruisci_dettaglio(db, ticker, range, formato)
    if corpo is None:
        raise HTTPException(status_code=404, detail="Ticker not found")
    return Response(content=corpo, media_type="application/json")


# ─── Il dettaglio di un titolo, pronto in memoria (FA-181) ─────────────────
#
# Misurato in produzione il 27/11: 1,27 MB di JSON (l'87% sono dieci serie di
# indicatori su dieci anni), 0,5 s di calcolo, 1,1 s con la compressione, e a
# freddo fino a 3 s. Ricalcolato a ogni apertura sopra barre che cambiano solo
# a fine scansione. Ora i byte gia' serializzati restano in memoria: entro due
# minuti escono subito, poi esce l'ultima risposta e una sola la ricalcola
# dietro; oltre 15 minuti — la stessa eta' della cache delle barre — si
# ricalcola sul posto. Solo i timeframe giornalieri: gli intraday sono dati
# vivi con la loro cache.

_GIORNALIERI = ("1d", "1w", "1m")
_DETTAGLIO_ETA_S = 120
_DETTAGLIO_LIMITE_S = 15 * 60
_DETTAGLIO_MAX_VOCI = 300
_CACHE_DETTAGLI: dict[tuple[str, str, str], CacheFresca[bytes | None]] = {}
_CACHE_DETTAGLI_LOCK = threading.Lock()


def _cache_dettaglio(
    ticker: str, range_key: str, formato: Formato = "esteso",
) -> CacheFresca[bytes | None]:
    chiave = (ticker, range_key, formato)
    with _CACHE_DETTAGLI_LOCK:
        cache = _CACHE_DETTAGLI.get(chiave)
        if cache is None:
            if len(_CACHE_DETTAGLI) >= _DETTAGLIO_MAX_VOCI:
                # La piu' vecchia inserita: i dict conservano l'ordine.
                _CACHE_DETTAGLI.pop(next(iter(_CACHE_DETTAGLI)))
            cache = CacheFresca(
                f"dettaglio-{ticker}-{range_key}-{formato}", _DETTAGLIO_ETA_S,
                lambda: _costruisci_in_sessione(ticker, range_key, formato),
                eta_limite_s=_DETTAGLIO_LIMITE_S,
            )
            _CACHE_DETTAGLI[chiave] = cache
        return cache


def _costruisci_in_sessione(ticker: str, range_key: str, formato: Formato = "esteso") -> bytes | None:
    """La cache ricalcola anche in un thread suo, fuori dalla richiesta:
    serve una sessione propria."""
    from app.core import db as core_db  # noqa: PLC0415

    with core_db.SessionLocal() as db:
        return costruisci_dettaglio(db, ticker, range_key, formato)


def riscalda_dettaglio(ticker: str, range_key: str = "1d") -> None:
    """Per il job: ricalcola e conserva il dettaglio di un titolo, nella
    forma che chiede la pagina (la compatta, FA-182)."""
    _cache_dettaglio(ticker, range_key, "compatto").rinfresca()


def costruisci_dettaglio(
    db: Session, ticker: str, range_key: str, formato: Formato = "esteso",
) -> bytes | None:
    """Il corpo JSON del dettaglio, o None se il titolo non c'e'."""
    range = range_key
    detail = stock_detail_service.get_detail(db, ticker, range_key=range)
    if detail is None:
        return None
    compatto = formato == "compatto"
    # Nella forma compatta le serie si scrivono dopo, come soli valori: qui
    # non si costruiscono le ~26 mila coppie data/valore che si butterebbero.
    sorgente = _SENZA_SERIE if compatto else detail
    uscita = StockDetailOut(
        # ⚠️ `_con_appartenenze`, non una `model_validate` nuda: quella
        # lasciava `in_indices` e `in_etfs` ai loro default vuoti, e la pagina
        # di dettaglio — l'unica che mostra quelle pastiglie — non ne ha mai
        # resa una.
        stock=_con_appartenenze(db, StockOut.model_validate(detail.stock), detail.stock),
        exchange_tz=live_quote_service.exchange_timezone(ticker),
        su_etoro=etoro_catalogo_service.del_titolo(db, detail.stock.ticker) is not None,
        ohlcv=[
            OhlcvBarOut(
                date=b.date, open=float(b.open), high=float(b.high),
                low=float(b.low), close=float(b.close),
                volume=_safe_volume(b.volume),
            )
            for b in detail.ohlcv
        ],
        indicators=IndicatorSeriesOut(
            ema20=[IndicatorPointOut(date=p.date, value=p.value) for p in sorgente.ema20],
            ema50=[IndicatorPointOut(date=p.date, value=p.value) for p in sorgente.ema50],
            ema200=[IndicatorPointOut(date=p.date, value=p.value) for p in sorgente.ema200],
            rsi14=[IndicatorPointOut(date=p.date, value=p.value) for p in sorgente.rsi14],
            bb_upper=[IndicatorPointOut(date=p.date, value=p.value) for p in sorgente.bb_upper],
            bb_middle=[IndicatorPointOut(date=p.date, value=p.value) for p in sorgente.bb_middle],
            bb_lower=[IndicatorPointOut(date=p.date, value=p.value) for p in sorgente.bb_lower],
            macd_line=[IndicatorPointOut(date=p.date, value=p.value) for p in sorgente.macd_line],
            macd_signal=[IndicatorPointOut(date=p.date, value=p.value) for p in sorgente.macd_signal],
            macd_hist=[IndicatorPointOut(date=p.date, value=p.value) for p in sorgente.macd_hist],
            periods=IndicatorPeriodsOut(**detail.indicator_periods.__dict__),
        ),
        kpis=StockKpisOut(
            last_close=detail.kpis.last_close, prev_close=detail.kpis.prev_close,
            change_pct=detail.kpis.change_pct,
            high_52w=detail.kpis.high_52w, low_52w=detail.kpis.low_52w,
            vol_avg_20=detail.kpis.vol_avg_20, vol_today=detail.kpis.vol_today,
            vol_ratio=detail.kpis.vol_ratio,
        ),
        effective_rules=[
            EffectiveRuleOut(
                kind=r.kind, enabled=r.enabled, params=r.params,
                source=r.source,
            )
            for r in detail.effective_rules
        ],
        # Gia' canonici: `stock_detail_service` li prende da
        # `alert_service.list_alerts`, quindi qui non si rimappa niente. La
        # ricostruzione a mano che stava qui ometteva `currency` e l'intero
        # blocco esito.
        alerts_history=[AlertOut(**a) for a in detail.alerts_history],
    )
    if not compatto:
        return uscita.model_dump_json().encode()
    # Da `model_dump_json`, non `model_dump(mode="json")`: il secondo lascia i
    # NaN come NaN, il primo li scrive null come la forma estesa.
    corpo = json.loads(uscita.model_dump_json())
    corpo["indicators"].update(serie_compatte(detail, [b.date for b in detail.ohlcv]))
    corpo["indicators_formato"] = "compatto"
    return json.dumps(corpo, separators=(",", ":"), allow_nan=False).encode()


class _SenzaSerie:
    """Una sorgente con le dieci serie vuote, per la forma compatta."""

    def __getattr__(self, nome: str) -> list:
        return []


_SENZA_SERIE = _SenzaSerie()


#: Tetto di un intervallo di date: ~24 anni di sedute, oltre la storia che il
#: catalogo conserva (10 anni). Esiste solo perche' nessuna risposta sia
#: illimitata.
_MAX_BARRE_INTERVALLO = 6000


@router.get("/{ticker}/ohlcv", response_model=list[OhlcvBarOut])
def get_ohlcv_window(
    ticker: str,
    bars: int = 120,
    dal: dt.date | None = None,
    al: dt.date | None = None,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> list[OhlcvBarOut]:
    """Daily OHLCV for a catalogue stock. Tolerates the catalog's
    duplicate-ticker rows (picks any matching stock); returns an empty list
    when the ticker is unknown or has no bars.

    Two shapes. Without `dal`: the last `bars` bars (10..400) up to `al` or
    today — the annotated signal chart. With `dal`: every bar in
    [`dal`, `al`], both inclusive, up to `_MAX_BARRE_INTERVALLO` — the
    historical questions asked through the MCP server, where ten years are
    ~2,500 bars and the chart's 400 cap would truncate them silently."""
    stock = db.execute(
        select(Stock).where(Stock.ticker == ticker).limit(1)
    ).scalars().first()
    if stock is None:
        return []
    q = select(OhlcvDaily).where(OhlcvDaily.stock_id == stock.id)
    if al is not None:
        q = q.where(OhlcvDaily.date <= al)
    if dal is not None:
        rows = db.execute(
            q.where(OhlcvDaily.date >= dal)
            .order_by(OhlcvDaily.date.asc()).limit(_MAX_BARRE_INTERVALLO)
        ).scalars().all()
    else:
        rows = db.execute(
            q.order_by(OhlcvDaily.date.desc()).limit(max(10, min(bars, 400)))
        ).scalars().all()
        rows = list(reversed(rows))  # ascending for the chart
    return [
        OhlcvBarOut(
            date=str(b.date), open=float(b.open), high=float(b.high),
            low=float(b.low), close=float(b.close), volume=int(b.volume),
        )
        for b in rows
    ]


@router.get("/{ticker}/news", response_model=StockNewsOut)
def get_stock_news(
    ticker: str,
    limit: int = 5,
    force: bool = Query(False),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> StockNewsOut:
    """Fetch up to `limit` news items, most-recent-first.

    yfinance typically returns 10–20 items per ticker. Cap raised from 20 to 50
    so a UI that wants to render a long scrollable list isn't artificially
    truncated; the cache layer means the wider limit doesn't cost extra
    upstream calls.

    `force=true` bypasses both cache layers and re-fetches upstream; an upstream
    failure is surfaced as HTTP 502 so the per-card refresh button can show it.
    """
    if limit < 1 or limit > 50:
        raise HTTPException(status_code=422, detail="limit must be 1..50")
    try:
        items = stock_news_service.get_news(ticker, limit=limit, force_refresh=force)
    except UpstreamError as e:
        raise HTTPException(
            status_code=502, detail=f"Aggiornamento news fallito: {e}"
        ) from e
    # True upstream-fetch time from the L2 row (None when items were never
    # persisted, e.g. an L1-only empty fallback) → "aggiornato …" label.
    fetched_at = fetch_cache_store.read_fetched_at(
        db, ticker, fetch_cache_store.KIND_NEWS
    )
    return StockNewsOut(
        items=[StockNewsItemOut(**n) for n in items], fetched_at=fetched_at
    )


@router.get("/{ticker}/fundamentals", response_model=FundamentalsOut)
def get_stock_fundamentals(
    ticker: str,
    force: bool = Query(False),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> FundamentalsOut:
    """Annual revenue/net income/EPS + earnings history with surprise %.
    Cached 24h; non-fatal on yfinance failure (returns empty payload).

    `force=true` bypasses both cache layers and re-fetches upstream. On a forced
    refresh an upstream error is surfaced as HTTP 502 (so the per-card refresh
    button can show the error text), instead of the normal silent empty payload.
    """
    # Catalog has duplicate ticker rows for ~tens of names (see CLAUDE.md).
    # `.limit(1).scalars().first()` is the safe pattern; `scalar_one_or_none`
    # raises MultipleResultsFound on those duplicates.
    stock = db.execute(
        select(Stock).where(Stock.ticker == ticker).limit(1)
    ).scalars().first()
    if stock is None:
        raise HTTPException(status_code=404, detail=f"Ticker not found: {ticker}")
    f = stock_fundamentals_service.get_fundamentals(ticker, force_refresh=force)
    if force and f.error:
        # Forced refresh that failed upstream → surface the error so the card
        # can render it (the un-forced path keeps returning the empty payload).
        raise HTTPException(status_code=502, detail=f"Aggiornamento dati fallito: {f.error}")
    # Augment yfinance's structured analyst actions with mentions parsed
    # from news headlines — yfinance's upgrades_downgrades feed lags the
    # news cycle for many tickers. The merger dedupes by (firm, ±3-day
    # window), so the same action reported by both sources counts once.
    # Passing `ticker + company_name` activates the ticker-presence gate
    # in the extractor — news items that don't actually mention this
    # company are dropped instead of being mis-attributed (cross-stock
    # contamination via correlated-news feeds was a recurring bug).
    merged_actions = _merge_news_analyst_actions(
        ticker, f.analyst_actions, company_name=stock.name,
    )
    # Sun/moon icon hint: classify the next earnings release timing relative
    # to the listing-country session. Country fed from `Stock.country`.
    next_earnings_when = classify_session_timing(
        f.next_earnings_time_utc, stock.country
    )
    valute = stock_fundamentals_service.valute_scheda(f, stock.currency)
    return FundamentalsOut(
        ticker=f.ticker,
        annual=[FundamentalsAnnualOut(**a.__dict__) for a in f.annual],
        quarterly=[FundamentalsQuarterlyOut(**q.__dict__) for q in f.quarterly],
        earnings=[FundamentalsEarningsOut(**e.__dict__) for e in f.earnings],
        next_earnings_date=f.next_earnings_date,
        next_earnings_when=next_earnings_when,
        next_eps_estimate=f.next_eps_estimate,
        # Yahoo scrive 0 dove la stima manca, come nel calendario.
        next_revenue_estimate=f.next_revenue_estimate or None,
        curr_fy_eps_estimate=f.curr_fy_eps_estimate,
        curr_fy_revenue_estimate=f.curr_fy_revenue_estimate or None,
        currency=valute.quotazione,
        financial_currency=f.financial_currency,
        statement_currency=valute.conti,
        revenue_estimate_currency=valute.ricavi_stimati,
        eps_currency=valute.eps,
        micro=MicroDataOut(**stock_fundamentals_service.micro_da_mostrare(
            f, capitalizzazione=stock.market_cap, valuta_catalogo=stock.currency,
        ).__dict__),
        profile=CompanyProfileOut(**f.profile.__dict__),
        insiders=[InsiderTransactionOut(**i.__dict__) for i in f.insiders],
        analyst_ratings=[AnalystRatingOut(**r.__dict__) for r in f.analyst_ratings],
        analyst_actions=[AnalystActionOut(**a.__dict__) for a in merged_actions],
        price_target=_price_target_on_stored_close(db, stock, f.price_target),
        fetched_at=f.fetched_at or None,
        error=f.error,
    )


def _price_target_on_stored_close(
    db: Session, stock: Stock, pt: object,
) -> AnalystPriceTargetOut:
    """Target analisti con `current` sull'ultima chiusura memorizzata.

    yfinance allega ai target un prezzo vecchio quanto la cache dei
    fondamentali (fino a 7 giorni), e la scheda Analyst ne ricavava un upside
    diverso da quello della scheda Stock Score sullo stesso target. La base e'
    ora la stessa (`price_base.last_close`); quella di yfinance resta solo per
    un titolo senza barre, e senza data perche' non e' una chiusura nostra.
    """
    out = AnalystPriceTargetOut(**pt.__dict__)
    base = price_base.last_close(db, stock.id)
    if base is not None:
        out.current = round(base[0], 6)
        out.current_as_of = base[1].isoformat()
    return out


def _merge_news_analyst_actions(
    ticker: str,
    structured_actions: list,
    *,
    company_name: str | None = None,
) -> list:
    """Build the unified analyst-actions list: structured (yfinance +
    Finnhub) + news-derived (regex on news headlines). Returns a NEW
    list — never mutates the cached `f.analyst_actions` so the L1+L2
    fundamentals payload stays untouched.

    Source priority (highest to lowest confidence):
      1. yfinance `upgrades_downgrades` — historically the structured
         feed of record. Currently stale at the source for many large
         caps (Yahoo deprecated the per-event endpoint), but kept
         first because when it IS fresh, the data shape is richer
         (carries `prior_price_target`).
      2. Finnhub `/stock/upgrade-downgrade` — added because (1) went
         dead. Same structured shape (firm + from/to grade + action +
         date), independent quota (60/min, ample), refreshed weekly+.
         Deduped against (1) by (normalized firm name, date ±3 days).
      3. News-headline regex extraction — last resort, runs against
         the combined news feed (yfinance + Finnhub news + Marketaux
         fallback). Deduped against both (1) and (2).

    Sort order: by date DESC so the freshest action (likely the news
    one) appears at the top of the AnalystTargetCard. Within the same
    date, structured rows go first because they have richer data
    (from_grade, prior_price_target). News-derived rows use the
    AnalystAction dataclass so the API serialization works without
    code changes downstream.
    """
    from app.services.stock_fundamentals_service import AnalystAction

    # ── Augment structured actions with Finnhub's upgrade-downgrade
    #    feed BEFORE running the news extractor. This way the news
    #    extractor's dedup naturally avoids creating duplicates of
    #    Finnhub-sourced events too. ────────────────────────────────
    structured_combined = list(structured_actions)
    try:
        from app.services import finnhub_news_service
        finnhub_events = finnhub_news_service.fetch_upgrade_downgrade(ticker)
    except Exception as exc:  # noqa: BLE001 — fallback failure is non-fatal
        logger.warning(
            f"[stock_detail] finnhub upgrade-downgrade failed for {ticker}: {exc}"
        )
        finnhub_events = []

    if finnhub_events:
        # Dedup Finnhub against yfinance using the same (firm, date±3d)
        # heuristic the news extractor uses internally. Re-uses
        # `_normalize_firm` from the extractor so "Goldman Sachs" and
        # "Goldman" map together.
        from app.services.news_analyst_extractor import (
            _date_within,
            _normalize_firm,
        )
        existing_keys = {
            (_normalize_firm(getattr(ex, "firm", "") or ""), getattr(ex, "date", "") or "")
            for ex in structured_combined
        }

        def _overlaps_yf(fev) -> bool:
            norm_firm = _normalize_firm(fev.firm)
            if not norm_firm:
                return False
            for ex in structured_combined:
                ex_firm_norm = _normalize_firm(getattr(ex, "firm", "") or "")
                if ex_firm_norm != norm_firm:
                    continue
                if _date_within(fev.date, getattr(ex, "date", "") or "", 3):
                    return True
            return False

        added = 0
        for fev in finnhub_events:
            if _overlaps_yf(fev):
                continue
            structured_combined.append(AnalystAction(
                date=fev.date,
                firm=fev.firm,
                to_grade=fev.to_grade,
                from_grade=fev.from_grade,
                action=fev.action,
                # Finnhub's free endpoint doesn't carry target prices
                # — only the rating action. Future paid Finnhub tiers
                # do; until then these stay None.
                current_price_target=None,
                prior_price_target=None,
                price_target_action=None,
                from_news=False,  # structured — not regex-extracted
                source_link=None,
                source_title="",
            ))
            added += 1
        if added > 0:
            logger.debug(
                f"[stock_detail] {ticker}: +{added} Finnhub analyst events "
                f"merged (after yfinance dedup; existing_keys={len(existing_keys)})"
            )

    try:
        news = stock_news_service.get_news(ticker)
    except UpstreamError as e:
        logger.warning(
            f"[stock_detail] upstream {e.source}.{e.op} failed for {ticker}: {e}"
        )
        # News service offline → return what we have (yfinance + Finnhub
        # structured events) without the regex extraction step.
        return structured_combined
    except Exception as e:  # noqa: BLE001 — defensive last-resort
        logger.exception(f"[stock_detail] unexpected error for {ticker}: {e}")
        return structured_combined
    if not news:
        return structured_combined

    # Walk every news item and turn analyst-flavored headlines into
    # AnalystAction dataclasses. Skip duplicates of existing rows.
    extras: list = []
    for item in news:
        title = (item.get("title") if isinstance(item, dict) else None) or ""
        # `summary` is yfinance's plain-text article preview — exposed
        # via `_normalize_yf_item`. The extractor falls back to the
        # body summary when the title alone doesn't carry firm+action+
        # target. Older cached news payloads may lack this field; the
        # extractor handles None gracefully.
        summary = (item.get("summary") if isinstance(item, dict) else None) or None
        published = (item.get("published_at") if isinstance(item, dict) else None) or ""
        link = (item.get("link") if isinstance(item, dict) else None) or None
        mention = news_analyst_extractor.extract_from_news_item(
            title,
            summary=summary,
            published_at_iso=published,
            link=link,
            # Pass the ticker + company name so the extractor's
            # presence gate can reject cross-ticker contamination
            # (news items about peer companies surfacing in this
            # ticker's correlated-news feed) AND the body-fetch
            # last-resort can confirm subject identity.
            ticker=ticker,
            company_name=company_name,
        )
        if mention is None:
            continue
        # Dedup against the COMBINED set (yfinance + Finnhub) — using
        # the original `structured_actions` here would let a news
        # mention duplicate a Finnhub event we just added.
        if news_analyst_extractor.is_duplicate_of_existing(mention, structured_combined):
            continue
        # Internal de-dup across multiple news outlets reporting the same
        # action — merge against the in-progress `extras` list too.
        if news_analyst_extractor.is_duplicate_of_existing(mention, extras):
            continue
        extras.append(AnalystAction(
            date=mention.date,
            firm=mention.firm,
            to_grade=mention.to_grade,
            from_grade=mention.from_grade,
            action=mention.action,
            current_price_target=mention.current_price_target,
            prior_price_target=mention.prior_price_target,
            price_target_action=mention.price_target_action,
            from_news=True,
            source_link=mention.source_link,
            source_title=mention.source_title,
        ))

    if not extras:
        return structured_combined

    merged = structured_combined + extras
    # Sort: most recent first; structured-source ties beat news-derived
    # ties (richer data first). `date` is YYYY-MM-DD so string sort works.
    merged.sort(
        key=lambda a: (a.date or "", 0 if not getattr(a, "from_news", False) else 1),
        reverse=True,
    )
    return merged


@router.get("/{ticker}/quote", response_model=LiveQuoteOut)
def get_stock_quote(
    ticker: str,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> LiveQuoteOut:
    """Live (10s-cached) quote for a single ticker. Honors the yfinance
    circuit breaker — returns the cached quote (with `error` set) when
    Yahoo is rate-limited rather than blocking the request."""
    # Catalog has duplicate ticker rows (see CLAUDE.md). Use `.first()`
    # — `scalar_one_or_none` raises MultipleResultsFound on duplicates.
    exists = db.execute(
        select(Stock.id).where(Stock.ticker == ticker).limit(1)
    ).scalars().first()
    if exists is None:
        raise HTTPException(status_code=404, detail=f"Ticker not found: {ticker}")
    db.close()
    q = live_quote_service.get_quote(ticker)
    return LiveQuoteOut(**q.__dict__)


@router.get("/{ticker}/etf-holdings", response_model=EtfHoldingsOut)
def get_etf_holdings(
    ticker: str,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
) -> EtfHoldingsOut:
    """Top components of an ETF, each enriched with the live price + day
    variation (live-quote batch) and a short OHLCV sparkline (when the
    holding is in our catalog). `is_etf=False` for regular equities — the
    UI hides the view in that case."""
    holdings = etf_holdings_service.get_holdings(db, ticker)
    if not holdings:
        return EtfHoldingsOut(is_etf=False, holdings=[])
    underlying = etf_holdings_service.underlying_of(ticker)

    symbols = [h.symbol for h in holdings]
    # The underlying rides the same batch: one round trip for the header too.
    quotes = live_quote_service.get_quotes_batch(
        symbols + ([underlying] if underlying and underlying not in symbols else [])
    )

    # Map symbols → catalog stock_id (tolerate duplicate ticker rows), then
    # pull each matched symbol's last ~30 closes for the sparkline.
    catalog_rows = db.execute(
        select(Stock.id, Stock.ticker).where(Stock.ticker.in_(symbols))
    ).all()
    underlying_in_catalog = bool(underlying) and db.execute(
        select(Stock.id).where(Stock.ticker == underlying).limit(1)
    ).first() is not None
    uq = quotes.get(underlying) if underlying else None
    underlying_change = uq.change_pct if uq is not None and uq.error is None else None
    stock_id_by_ticker: dict[str, int] = {}
    for sid, tk in catalog_rows:
        stock_id_by_ticker.setdefault(tk, sid)

    spark_by_ticker: dict[str, list[float]] = {}
    for tk, sid in stock_id_by_ticker.items():
        closes = db.execute(
            select(OhlcvDaily.close)
            .where(OhlcvDaily.stock_id == sid)
            .order_by(desc(OhlcvDaily.date))
            .limit(30)
        ).scalars().all()
        if closes:
            spark_by_ticker[tk] = [float(c) for c in reversed(closes)]

    out: list[EtfHoldingOut] = []
    w_change_sum = 0.0
    w_total = 0.0
    for h in holdings:
        q = quotes.get(h.symbol)
        ok = q is not None and q.error is None
        change = q.change_pct if ok else None
        price = q.price if ok else None
        currency = q.currency if q else None
        if change is not None and h.weight > 0:
            w_change_sum += change * h.weight
            w_total += h.weight
        out.append(
            EtfHoldingOut(
                symbol=h.symbol,
                name=h.name,
                weight=h.weight,
                price=price,
                change_pct=change,
                currency=currency,
                sparkline=spark_by_ticker.get(h.symbol, []),
                in_catalog=h.symbol in stock_id_by_ticker,
            )
        )
    weighted = (w_change_sum / w_total) if w_total > 0 else None
    return EtfHoldingsOut(
        is_etf=True, holdings=out, weighted_change_pct=weighted, underlying=underlying,
        underlying_change_pct=underlying_change,
        underlying_in_catalog=underlying_in_catalog,
    )
