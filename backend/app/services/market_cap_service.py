"""Refresh `Stock.market_cap` from yfinance.

Used to populate the treemap (mkt-cap × performance). Idempotent: re-running
overwrites with fresh values. Tickers that yfinance can't resolve are skipped
and reported in the result.
"""
from dataclasses import dataclass, field
from typing import Any

from loguru import logger
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Stock
from app.services.yf_fast_info import fast_info


@dataclass
class MarketCapRefreshResult:
    stocks_updated: int = 0
    stocks_failed: int = 0
    failed_tickers: list[str] = field(default_factory=list)


def _is_yf_open() -> bool:
    from app.services import yfinance_health
    return yfinance_health.is_open()


def _record_yf_outcome(success: bool, reason: str = "") -> None:
    from app.services import yfinance_health
    if success:
        yfinance_health.record_success()
    else:
        yfinance_health.record_failure(reason)


def _fetch_market_cap(ticker: str) -> int | None:
    """Wrapped for monkeypatching in tests. Returns market cap in the stock's
    base currency (or None on failure).

    ⚠️ Niente conversione dei pence qui (FA-214): fino a yfinance 1.8 la
    capitalizzazione di un titolo `.L` arrivava in pence e la dividevamo noi;
    dalla 1.9 la converte la libreria, e una seconda divisione farebbe valere
    Londra 100 volte meno. Il minimo sta in `pyproject.toml`.
    """
    import yfinance as yf

    fi: Any = fast_info(yf.Ticker(ticker))
    raw: Any = None
    # yfinance 1.x: keys are camelCase ("marketCap"). Older 0.2.x used snake_case
    # ("market_cap"). Try both for forward/backward compat. Use .get() (not [k])
    # because the FastInfo dict raises on unknown keys.
    for key in ("marketCap", "market_cap"):
        try:
            raw = fi.get(key)
            if raw:
                break
        except Exception:  # noqa: BLE001
            continue
    if raw is None:
        return None
    try:
        cap = float(raw)
    except (TypeError, ValueError):
        return None
    if cap <= 0:
        return None
    return int(cap)


def refresh_market_caps(db: Session) -> MarketCapRefreshResult:
    """Fetch and persist market_cap for every Stock.

    Network-bound (~209 calls × ~0.2s ≈ 40s on a warm cache). Safe to run
    concurrently with scans (uses its own session and only writes one column).

    Honors the yfinance circuit breaker: if it opens mid-loop (5+ consecutive
    rate-limit fingerprints), we abort the rest of the batch instead of
    drilling Yahoo deeper.
    """
    from app.services import yfinance_health

    if _is_yf_open():
        logger.warning("[market_cap] yfinance breaker OPEN — skipping refresh")
        return MarketCapRefreshResult()

    result = MarketCapRefreshResult()
    stocks = list(db.execute(select(Stock)).scalars().all())
    consecutive_failures = 0
    for stock in stocks:
        if _is_yf_open():
            logger.warning(
                f"[market_cap] breaker tripped during run; aborting after "
                f"{result.stocks_updated} updates"
            )
            break
        try:
            cap = _fetch_market_cap(stock.ticker)
            consecutive_failures = 0
        except Exception as e:  # noqa: BLE001
            if yfinance_health.is_rate_limit_error(e):
                _record_yf_outcome(False, f"market_cap {stock.ticker}: {e}")
            else:
                logger.warning(f"[market_cap] fetch crashed for {stock.ticker}: {e}")
            result.stocks_failed += 1
            result.failed_tickers.append(stock.ticker)
            continue
        if cap is None:
            result.stocks_failed += 1
            result.failed_tickers.append(stock.ticker)
            consecutive_failures += 1
            # If many tickers in a row return None it usually means yfinance
            # is silently rate-limited. Trip the breaker pre-emptively.
            if consecutive_failures >= 10:
                _record_yf_outcome(False, "10 consecutive None returns")
                consecutive_failures = 0
            continue
        stock.market_cap = cap
        result.stocks_updated += 1
        consecutive_failures = 0
    db.commit()
    if result.stocks_updated > 0:
        _record_yf_outcome(True)
    # Per-source metrics: one per-batch verdict (ok/partial/failed) so the
    # Salute classifier sees the run's real outcome, not the record order.
    from app.services import data_source_metrics
    data_source_metrics.record_batch(
        "yfinance", "market_cap",
        succeeded=result.stocks_updated,
        failed=result.stocks_failed,
        reason=(
            f"{result.stocks_failed} tickers without market_cap"
            if result.stocks_failed > 0 else ""
        ),
    )
    logger.info(
        f"[market_cap] refresh complete: updated={result.stocks_updated} "
        f"failed={result.stocks_failed}"
    )
    return result
