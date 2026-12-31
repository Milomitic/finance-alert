"""Live quote service — near-real-time price + day stats for one ticker.

Includes a market-hours heuristic per exchange: the price returned during
trading hours is "LIVE", otherwise it's the EOD close. We compute this
server-side from the ticker suffix (`.L` → London, `.HK` → Hong Kong,
bare → US, etc.) + current UTC weekday/time. This is approximate (no
holiday calendar) but accurate enough to drive the UI's LIVE indicator.


Why polling and not WebSockets:
- yfinance has no WebSocket. A real-time provider (Finnhub, Polygon, Alpaca)
  would, but adds an external API key + rate limit per plan.
- For a single-user local-first app, 10-15s polling against `Ticker.fast_info`
  is plenty: the call returns last_price + day_high/low/open + volume in
  ~100-300ms, no rate-limit hit.

Server-side cache (10s TTL) is critical: if the user opens 5 tabs of the same
stock, the frontend polls every 15s × 5 → without cache that's ~33 calls/min
per ticker. With cache TTL 10s, max ~6 calls/min per ticker regardless of tab
count.

Honors the existing yfinance circuit breaker — if it's open we return a
quote with `error` set instead of hitting Yahoo.
"""
import math
import time
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime
from datetime import time as dtime
from threading import Event, Lock
from typing import Any
from zoneinfo import ZoneInfo

from loguru import logger

from app.core import chiusure_borsa
from app.services import live_quote_l2
from app.services.currency_units import is_minor_unit, scale_minor_to_major
from app.services.yf_fast_info import fast_info


@dataclass
class LiveQuote:
    ticker: str
    price: float | None = None
    prev_close: float | None = None
    change_abs: float | None = None
    change_pct: float | None = None
    day_open: float | None = None
    day_high: float | None = None
    day_low: float | None = None
    volume: int | None = None
    market_state: str | None = None     # "OPEN" | "CLOSED" | "PRE" | "UNKNOWN"
    currency: str | None = None
    fetched_at: float = 0.0
    error: str | None = None
    # ISO date (YYYY-MM-DD) the `price` refers to. Lets the chart overlay
    # a "today" candle even when CLOSED (provisional/official today close
    # before the EOD scan persists it). None when unknown.
    as_of_date: str | None = None
    #: Da dove viene il prezzo quando non e' Yahoo: «finnhub» col breaker
    #: aperto (FA-158). None = il percorso normale.
    source: str | None = None


# Market hours per region, expressed in the exchange's LOCAL timezone +
# its IANA tz name. We convert "now" into that tz (DST-aware via
# `zoneinfo`) and compare against the local open/close — correct
# year-round.
#
# This replaces a previous fixed-UTC table that hardcoded the US window
# as 13:30-21:00 UTC (the UNION of EDT 13:30-20:00 and EST 14:30-21:00).
# That union didn't prevent any real false-CLOSED — on any given day the
# US is in exactly one of EDT/EST — it just flagged the market OPEN for a
# full hour AFTER the real close in summer (and an hour early in winter),
# so a stock stayed "LIVE" ~1h past the actual 16:00 ET bell.
#
# Tuple is (iana_tz_name, (open_h, open_m), (close_h, close_m)) — local.
_MARKET_HOURS_LOCAL: dict[str, tuple[str, tuple[int, int], tuple[int, int]]] = {
    "US": ("America/New_York", (9, 30), (16, 0)),    # NYSE / Nasdaq
    "UK": ("Europe/London",    (8, 0), (16, 30)),    # LSE (.L / .IL)
    "EU": ("Europe/Berlin",    (9, 0), (17, 30)),    # Xetra / EuroNext (.MI/.DE/...)
    "HK": ("Asia/Hong_Kong",   (9, 30), (16, 0)),    # HKEX (.HK), lunch break ignored
    "CN": ("Asia/Shanghai",    (9, 30), (15, 0)),    # SSE/SZSE (.SS/.SZ), lunch ignored
    "JP": ("Asia/Tokyo",       (9, 0), (15, 0)),     # TSE (.T), lunch ignored
    "KR": ("Asia/Seoul",       (9, 0), (15, 30)),    # KRX (.KS)
    "NO": ("Europe/Oslo",      (9, 0), (16, 30)),    # Oslo Børs (.OL)
    "AU": ("Australia/Sydney", (10, 0), (16, 0)),    # ASX (.AX)
}

# ZoneInfo objects are cheap but not free to construct; cache per name.
_TZ_CACHE: dict[str, ZoneInfo] = {}


def _tz(name: str) -> ZoneInfo:
    tz = _TZ_CACHE.get(name)
    if tz is None:
        tz = _TZ_CACHE[name] = ZoneInfo(name)
    return tz


def _exchange_region(ticker: str) -> str:
    """Map a ticker to one of the regions in _MARKET_HOURS_LOCAL.

    An unmapped suffix falling through to "US" is not cosmetic: the daily-bar
    ingest's unsettled-today-bar guard keys off _is_market_open, so a Tokyo
    stock judged on New York hours could persist an in-flight session as a
    settled close. Keep this map covering every exchange in the catalog.
    """
    suffix = ticker.split(".")[-1].upper() if "." in ticker else ""
    if suffix in ("L", "IL"):     # LSE + London IOB
        return "UK"
    if suffix in ("MI", "DE", "PA", "AS", "MC", "SW", "BR", "HE", "CO", "IR"):
        return "EU"
    if suffix == "HK":
        return "HK"
    if suffix in ("SS", "SZ"):
        return "CN"
    if suffix == "T":
        return "JP"
    if suffix == "KS":
        return "KR"
    if suffix == "OL":
        return "NO"
    if suffix == "AX":
        return "AU"
    return "US"


def exchange_timezone(ticker: str) -> str:
    """IANA timezone name of the ticker's exchange (public wrapper over the
    region→tz map). Single source of truth: the frontend reads this off the
    stock-detail response to render intraday chart axes in the exchange's local
    time, instead of hand-mirroring this map."""
    return _MARKET_HOURS_LOCAL[_exchange_region(ticker)][0]


def _is_market_open(ticker: str, now_utc: datetime | None = None) -> bool:
    """True iff the exchange of `ticker` is currently in regular trading hours.
    DST-aware: we convert `now` into the exchange's local timezone and compare
    against its local open/close, so the LIVE flag flips exactly at the local
    bell year-round. FA-205: festivita' e chiusure anticipate dove il
    calendario le conosce (oggi NYSE); altrove solo giorno e ora."""
    now = now_utc or datetime.now(UTC)
    region = _exchange_region(ticker)
    tzname, (oh, om), (ch, cm) = _MARKET_HOURS_LOCAL[region]
    local = now.astimezone(_tz(tzname))
    if local.weekday() >= 5:   # Sat/Sun in the exchange's local time
        return False
    if chiusure_borsa.chiusa(region, local.date()):
        return False
    chiusura = chiusure_borsa.chiusura_anticipata(region, local.date()) or dtime(ch, cm)
    cur = local.time()
    return dtime(oh, om) <= cur <= chiusura


# US pre-market session: 4:00–9:30 ET (local). Pre/post-market data is
# reliable on yfinance only for US listings, so this is US-only by design.
_US_PREMARKET_START_LOCAL = dtime(4, 0)


def _is_premarket(ticker: str, now_utc: datetime | None = None) -> bool:
    """True iff `ticker` is a US listing currently in the pre-market
    window (04:00 ET → regular open). Used to swap the displayed day-change
    for the live pre-market move vs the prior session close. DST-aware via
    the exchange-local conversion (same as `_is_market_open`)."""
    if _exchange_region(ticker) != "US":
        return False
    now = now_utc or datetime.now(UTC)
    tzname, (oh, om), _close = _MARKET_HOURS_LOCAL["US"]
    local = now.astimezone(_tz(tzname))
    if local.weekday() >= 5 or chiusure_borsa.chiusa("US", local.date()):
        return False
    return _US_PREMARKET_START_LOCAL <= local.time() < dtime(oh, om)


# A pre-market price within this fraction of the prior close is treated
# as "no real pre-market trade yet" (yfinance returns the stale prior
# close as lastPrice when nothing has traded), so we fall back to the
# EOD close-to-close change rather than report a misleading ~0%.
_PREMARKET_EPS = 0.0005  # 0.05%


_CACHE: dict[str, LiveQuote] = {}
_CACHE_LOCK = Lock()
_TTL_SECONDS = 10.0


def _safe_float(v: Any) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if math.isnan(f) or math.isinf(f):
        return None
    return f


def _safe_int(v: Any) -> int | None:
    f = _safe_float(v)
    return int(f) if f is not None else None


# LSE quotes come back as pence + currency='GBp'. The /100 pence→pounds fix
# (so HSBA.L doesn't show £1359 when it's £13.59) is shared with every other
# price path via currency_units.scale_minor_to_major — single owner.


def _eod_pair_from_ohlcv(ticker: str) -> tuple[float, float] | None:
    """Return (most_recent_close, prior_close) from our OHLCV daily bars.

    Used when the market is CLOSED: the displayed price + prev_close
    should both be the actual EOD close-to-close pair, not yfinance's
    fast_info `lastPrice` + `previousClose`. yfinance during off-hours
    returns post-market drift quotes for `lastPrice` (a trade that
    happened after the close), which is misleading under the UI label
    "ULTIMA CHIUSURA" — the user expects to see the actual closing
    price, and the day-over-day variation should reflect the close-to-
    close move (the move the market actually delivered today), not the
    extra few basis points of after-hours noise.

    Concrete case that motivated this: MU on 2026-05-09 (Saturday).
    Bars: 5/8 close=$743.82, 5/7 close=$646.63 → real D/D move
    +15.03%. yfinance returned lastPrice=$746.81 (post-market) +
    previousClose=$743.82 → reported variation +0.40%, hiding the
    real move from the user.

    Returns None if the stock isn't in our catalog or we have fewer
    than 2 bars (in which case the caller falls back to the yfinance
    pair + the existing `_override_prev_close_from_ohlcv` heuristic).
    """
    res = _latest_two_bars(ticker)
    return (res[1], res[2]) if res is not None else None


def _latest_two_bars(ticker: str) -> tuple[date, float, float] | None:
    """(most_recent_date, most_recent_close, prior_close) from the OHLCV
    daily table. The DATE is what lets callers tell whether the EOD scan
    has already written today's bar (most_recent_date == market-today) or
    we're still in the post-close gap (most_recent_date == yesterday)."""
    try:
        from sqlalchemy import desc, select

        from app.core.db import SessionLocal
        from app.models import OhlcvDaily, Stock

        with SessionLocal() as db:
            stock = db.execute(
                select(Stock).where(Stock.ticker == ticker).limit(1)
            ).scalars().first()
            if stock is None:
                return None
            bars = db.execute(
                select(OhlcvDaily)
                .where(OhlcvDaily.stock_id == stock.id)
                .order_by(desc(OhlcvDaily.date))
                .limit(2)
            ).scalars().all()
            if len(bars) < 2:
                return None
            return bars[0].date, float(bars[0].close), float(bars[1].close)
    except Exception as e:  # noqa: BLE001
        logger.debug(f"[live_quote] _latest_two_bars failed for {ticker}: {e}")
        return None


def _market_today(ticker: str) -> date:
    """Today's calendar date in the exchange's local timezone — the key
    we compare OHLCV bar dates against to know if 'today' is filled yet."""
    region = _exchange_region(ticker)
    tzname = _MARKET_HOURS_LOCAL[region][0]
    return datetime.now(UTC).astimezone(_tz(tzname)).date()


# ─── "Today" close in the post-close gap (close → EOD scan) ──────────
# When the market just closed, the DB has no bar for today yet (the EOD
# scan runs at 23:30) and the daily-bar fallback would show yesterday.
# To keep showing TODAY we use, in order:
#   1. the official daily bar from yfinance (real close, no post-market
#      drift) — fetched on-demand and cached for the day; and
#   2. the last intraday tick we saw while the market was open — a
#      provisional close, replaced by the scan later.

# Last intraday tick per ticker (only updated while OPEN). Provisional
# fallback when the official daily bar isn't published yet.
_LAST_INTRADAY: dict[str, dict[str, Any]] = {}
_LAST_INTRADAY_LOCK = Lock()


def _remember_intraday(
    ticker: str, today: date, price: float | None, prev_close: float | None,
) -> None:
    if price is None or prev_close is None:
        return
    with _LAST_INTRADAY_LOCK:
        _LAST_INTRADAY[ticker] = {"date": today, "price": price, "prev_close": prev_close}


# Official today's daily bar, fetched on-demand from yfinance and cached.
# Value: (today, close|None, prev_close|None, fetched_at). A None close is
# a cached MISS (yfinance hasn't published today yet) re-checked every
# _TODAY_BAR_MISS_TTL seconds; a real close is cached for the whole day.
_TODAY_BAR_CACHE: dict[str, tuple[date, float | None, float | None, float]] = {}
_TODAY_BAR_LOCK = Lock()
_TODAY_BAR_MISS_TTL = 300.0


def _today_official_bar(
    ticker: str, today: date, currency: str | None,
) -> tuple[float, float] | None:
    """(today_close, prior_close) from yfinance's daily history IF it has
    already published today's bar; else None. Cached per (ticker, today)."""
    now = time.time()
    with _TODAY_BAR_LOCK:
        cached = _TODAY_BAR_CACHE.get(ticker)
        if cached and cached[0] == today:
            if cached[1] is not None:
                return cached[1], cached[2]  # real close — good for the day
            if (now - cached[3]) < _TODAY_BAR_MISS_TTL:
                return None  # recent MISS — don't hammer yfinance
    try:
        import yfinance as yf
        df = yf.Ticker(ticker).history(period="5d", interval="1d", auto_adjust=False)
        if df is None or df.empty or len(df) < 2:
            return None
        idx_last = df.index[-1]
        last_date = idx_last.date() if hasattr(idx_last, "date") else None
        if last_date != today:
            # Today not published yet → cache a MISS so the next polls
            # (≤5min) skip the fetch.
            with _TODAY_BAR_LOCK:
                _TODAY_BAR_CACHE[ticker] = (today, None, None, now)
            return None
        close = scale_minor_to_major(currency, float(df["Close"].iloc[-1]))
        prev = scale_minor_to_major(currency, float(df["Close"].iloc[-2]))
        with _TODAY_BAR_LOCK:
            _TODAY_BAR_CACHE[ticker] = (today, close, prev, now)
        return (close, prev) if close is not None and prev is not None else None
    except Exception as e:  # noqa: BLE001
        logger.debug(f"[live_quote] _today_official_bar failed for {ticker}: {e}")
        return None


# Token bucket for the BATCH path's official today-bar fetches in the
# post-close gap. The batch path historically passed allow_fetch=False to
# avoid ~120 history() calls at once after the bell — but that meant a
# backend restart (which wipes the in-memory intraday tick) left the movers
# stuck on YESTERDAY's close until the next scan (the SANDISK report,
# 2026-06-10). A small budget (refilled per minute) lets the pool converge
# to today's official close within minutes, without the thundering herd;
# _TODAY_BAR_CACHE day-caches hits and 5-min-caches misses.
_TODAY_FETCH_BUDGET = {"window_ts": 0.0, "tokens": 0}
_TODAY_FETCH_BUDGET_PER_MIN = 10


def _take_today_fetch_token() -> bool:
    now = time.time()
    with _TODAY_BAR_LOCK:
        if now - _TODAY_FETCH_BUDGET["window_ts"] > 60.0:
            _TODAY_FETCH_BUDGET["window_ts"] = now
            _TODAY_FETCH_BUDGET["tokens"] = _TODAY_FETCH_BUDGET_PER_MIN
        if _TODAY_FETCH_BUDGET["tokens"] > 0:
            _TODAY_FETCH_BUDGET["tokens"] -= 1
            return True
    return False


def _reset_today_fetch_budget(*, tokens: int) -> None:
    """For tests: pin the bucket to an exact token count (fresh window)."""
    with _TODAY_BAR_LOCK:
        _TODAY_FETCH_BUDGET["window_ts"] = time.time()
        _TODAY_FETCH_BUDGET["tokens"] = tokens


def _session_ended_today(ticker: str) -> bool:
    """True iff TODAY (exchange-local) is a weekday whose regular session has
    already ENDED — i.e. we are in the post-close gap of a real trading day.
    False on weekends and before/at the close, so fast_info's lastPrice can
    never be mislabeled as a fresh "today" when no session happened (its
    after-hours drift on a Friday would otherwise leak into Saturday).
    Holidays degrade safely: lastPrice then equals the prior close and the
    caller's echo guard rejects it."""
    region = _exchange_region(ticker)
    hours = _MARKET_HOURS_LOCAL.get(region)
    if hours is None:
        return False
    tzname, _open_hm, (ch, cm) = hours
    tz = _TZ_CACHE.get(tzname)
    if tz is None:
        tz = _TZ_CACHE[tzname] = ZoneInfo(tzname)
    local_now = datetime.now(tz)
    if local_now.weekday() >= 5:
        return False
    close_dt = local_now.replace(hour=ch, minute=cm, second=0, microsecond=0)
    return local_now >= close_dt


def _provisional_today(
    ticker: str, currency: str | None, today: date, allow_fetch: bool,
) -> tuple[float, float] | None:
    """(today_close, prior_close) for the post-close gap.

    Single-quote path (`allow_fetch=True`): official daily bar first (most
    accurate), else the last intraday tick seen while OPEN today.
    Batch path (`allow_fetch=False`): the FREE in-memory tick first, else a
    BUDGETED official-bar fetch (token bucket above) — covers the
    restart/never-polled cases without hammering yfinance. None when neither
    source can say anything about today."""
    if allow_fetch:
        official = _today_official_bar(ticker, today, currency)
        if official is not None:
            return official
    with _LAST_INTRADAY_LOCK:
        snap = _LAST_INTRADAY.get(ticker)
    if snap and snap.get("date") == today:
        return snap["price"], snap["prev_close"]
    if not allow_fetch and _take_today_fetch_token():
        official = _today_official_bar(ticker, today, currency)
        if official is not None:
            return official
    return None


def _override_prev_close_from_ohlcv(ticker: str, live_price: float | None) -> float | None:
    """Compute the correct day-over-day reference close from our OHLCV
    table, overriding yfinance's `previousClose` when it disagrees.

    Why this exists: yfinance's `fast_info["previousClose"]` is sometimes
    wrong, especially after a sharp move or near market open/close —
    observed case for ARM 2026-05-08 returned `previousClose=222.12`
    when the actual prior trading day's close was 237.30 (a -10.11%
    move misread as -3.97%). Our daily OHLCV scan stores the truth;
    rely on it.

    Logic (revised May 2026 after the SOXS bug — user reported
    prev_close=$9.56 when the actual prior-session close was $8.20):

    yfinance's intraday `history()` call sometimes returns a bar dated
    TODAY with `close=<current intraday price>`. When `fetch_and_upsert`
    persists that row, the OhlcvDaily table ends up with a "today" bar
    whose close is an intraday snapshot, NOT a session close. If we
    treated that as "prev_close", we'd report a wildly wrong day-over-
    day move (SOXS: real prev=$8.20, intraday-stored "close"=$9.56 →
    misreported change=−2.7% when reality was +13.4%).

    The fix is to recognise when bars[0] is TODAY's still-open snapshot:
    if `bars[0].date == today (server UTC)` and live_price differs
    meaningfully from `bars[0].close` (>0.5% delta), then bars[0] is an
    intraday snapshot — skip it and use `bars[1].close` as the proper
    prev_close. Caveat: server-UTC-date is an approximation of
    "today in the market's tz"; for the major listings (US, EU, UK)
    the UTC date is within a few hours of the local market date for
    most of the trading session, which is enough for this heuristic.

    Returns None when we can't infer (no Stock row, no bars, only one
    bar, or live_price unknown). Caller falls back to yfinance's value.
    """
    if live_price is None:
        return None
    try:
        from datetime import UTC as _UTC
        from datetime import date as _date
        from datetime import datetime as _dt

        from sqlalchemy import desc, select

        from app.core.db import SessionLocal
        from app.models import OhlcvDaily, Stock

        with SessionLocal() as db:
            stock = db.execute(
                select(Stock).where(Stock.ticker == ticker).limit(1)
            ).scalars().first()
            if stock is None:
                return None
            bars = db.execute(
                select(OhlcvDaily)
                .where(OhlcvDaily.stock_id == stock.id)
                .order_by(desc(OhlcvDaily.date))
                .limit(3)
            ).scalars().all()
            if len(bars) < 2:
                return None
            most_recent_close = float(bars[0].close)
            prior_close = float(bars[1].close)

            today_utc: _date = _dt.now(_UTC).date()
            # Heuristic: if the most-recent bar is dated today AND the
            # live price disagrees materially with its stored close,
            # the bar is an intraday snapshot. Use the prior bar's
            # close as the legitimate prev_close. Threshold: >0.5%
            # delta. Below that we accept the stored close as the
            # session value (markets routinely close within tenths of
            # their last intraday tick, especially during quiet
            # sessions, so a tighter threshold would over-correct).
            if bars[0].date >= today_utc:
                delta_pct = abs(live_price - most_recent_close) / max(
                    abs(most_recent_close), 1e-6
                )
                if delta_pct > 0.005:
                    return prior_close
                # bars[0] is today AND live ≈ stored → looks like a
                # quiet day or post-close write; either way bars[1]
                # is the true prev-session close.
                return prior_close

            # bars[0].date < today: that bar IS a finalised session
            # close. Use the existing "close-of-day vs intraday"
            # disambiguation against the live price.
            if abs(live_price - most_recent_close) < 0.01:
                return prior_close
            return most_recent_close
    except Exception as e:  # noqa: BLE001
        logger.debug(f"[live_quote] _override_prev_close failed for {ticker}: {e}")
        return None


def _eod_fallback_quote(ticker: str) -> LiveQuote:
    """Popola un LiveQuote dall'ultima OhlcvDaily disponibile. Usato quando
    il breaker yfinance è aperto: EOD-stale-but-correct beats blank '—'.

    Returns LiveQuote with error="not_found" if the ticker isn't in the DB,
    error="no_ohlcv" if there are no OHLCV bars, otherwise a fully-populated
    LiveQuote with market_state="CLOSED" and fetched_at=now."""
    from sqlalchemy import desc, select

    from app.core.db import SessionLocal
    from app.models import OhlcvDaily, Stock

    with SessionLocal() as db:
        # .limit(1).scalars().first() tolerates legacy duplicate ticker rows
        # (see CLAUDE.md). All duplicates are equivalent for this read.
        stock = db.execute(
            select(Stock).where(Stock.ticker == ticker).limit(1)
        ).scalars().first()
        if stock is None:
            return LiveQuote(ticker=ticker, error="not_found")
        bars = db.execute(
            select(OhlcvDaily)
            .where(OhlcvDaily.stock_id == stock.id)
            .order_by(desc(OhlcvDaily.date))
            .limit(2)
        ).scalars().all()
        if not bars:
            return LiveQuote(ticker=ticker, error="no_ohlcv")
        last = bars[0]
        prev = bars[1] if len(bars) > 1 else None
        price = float(last.close) if last.close is not None else None
        prev_close = float(prev.close) if (prev and prev.close is not None) else None
        change_abs = None
        change_pct = None
        if price is not None and prev_close not in (None, 0):
            change_abs = price - prev_close
            change_pct = change_abs / prev_close * 100.0
        return LiveQuote(
            ticker=ticker,
            price=price,
            prev_close=prev_close,
            change_abs=change_abs,
            change_pct=change_pct,
            day_open=float(last.open) if last.open is not None else None,
            day_high=float(last.high) if last.high is not None else None,
            day_low=float(last.low) if last.low is not None else None,
            volume=int(last.volume) if last.volume is not None else None,
            market_state="CLOSED",
            fetched_at=time.time(),
            error=None,
            as_of_date=last.date.isoformat() if last.date is not None else None,
        )


# ─── Quarantena dei ticker morti, letta UNA volta ogni dieci minuti ─────────
#
# ⚠️ La regola esiste gia' e ha un proprietario: `ohlcv_service`. Qui si LEGGE,
# non si ri-implementa — due copie di una regola in due posti sono esattamente
# la forma che diverge, e quel modulo lo dice gia' di se' ("kept next to
# split_quarantined and covered by a test that asserts the two agree").
#
# ⚠️ E il guardiano sta QUI, nel servizio, non nei chiamanti. Il 26 agosto 2026
# la stessa diagnosi era gia' stata fatta — il docstring di
# `not_quarantined_clause` nomina BK, CTRA, APLS, TERN, VSCO e «circa 2.200
# righe di log in 48 ore» — e la clausola fu aggiunta al solo
# `live_universe_sweep_service`. I warning sono tornati perche' il difetto non
# era del chiamante: e' che ogni chiamante doveva ricordarsene. Screener,
# dettaglio titolo e pagina mercati chiedono le stesse quotazioni per conto
# proprio, e nessuno dei tre filtrava.
_QUARANTENA: set[str] = set()
_QUARANTENA_LETTA_A: float = 0.0
#: Dieci minuti: la quarantena cambia al ritmo di una scansione, non di un tick,
#: e una lettura per ticker per sweep sarebbe una query ogni quindici secondi.
_QUARANTENA_TTL = 10 * 60.0


def _ticker_in_quarantena() -> set[str]:
    """I ticker che l'OHLCV ha gia' dichiarato morti. Mai solleva."""
    global _QUARANTENA, _QUARANTENA_LETTA_A
    adesso = time.time()
    if _QUARANTENA_LETTA_A and (adesso - _QUARANTENA_LETTA_A) < _QUARANTENA_TTL:
        return _QUARANTENA
    try:
        from sqlalchemy import select

        from app.core.db import SessionLocal
        from app.models import Stock
        from app.services import ohlcv_service

        with SessionLocal() as db:
            righe = db.execute(
                select(Stock.ticker).where(~ohlcv_service.not_quarantined_clause())
            ).scalars().all()
        _QUARANTENA = {t for t in righe if t}
        _QUARANTENA_LETTA_A = adesso
    except Exception as e:  # noqa: BLE001
        # Un errore qui non deve impedire le quotazioni: al peggio si torna a
        # interrogare yfinance per qualche ticker morto, che e' lo stato di
        # prima e non un peggioramento.
        logger.debug(f"[live_quote] lettura quarantena fallita: {e}")
    return _QUARANTENA


def reset_quarantena_cache() -> None:
    """Per i test e per chi cambia la quarantena e vuole vederla subito."""
    global _QUARANTENA, _QUARANTENA_LETTA_A
    _QUARANTENA = set()
    _QUARANTENA_LETTA_A = 0.0


def _fetch_fresh(ticker: str, *, allow_remote_today_fetch: bool = True) -> LiveQuote:
    """Hit yfinance fast_info for one ticker. Wrapped for monkeypatching.

    `allow_remote_today_fetch`: when True (single-quote path) we may pull
    today's official daily bar from yfinance in the post-close gap. The
    batch path passes False to avoid firing ~100 history() calls at once
    right after the close — it relies on the in-memory intraday tick."""
    import yfinance as yf

    from app.services import yfinance_health

    if yfinance_health.is_open(yfinance_health.LANE_QUOTES):
        return _riserva(ticker) or _eod_fallback_quote(ticker)

    # ⚠️ Un ticker in quarantena non si chiede: yfinance risponde con un
    # `AttributeError` sul proprio stato interno ('PriceHistory' object has no
    # attribute '_dividends'), che non dice niente a chi legge i log e non
    # viene riconosciuto come guasto dal contatore di salute — quindi produceva
    # un WARNING ogni quindici secondi, per sempre, senza che nessun cruscotto
    # lo contasse.
    if ticker in _ticker_in_quarantena():
        q = _eod_fallback_quote(ticker)
        # ⚠️ STALE e non CLOSED. L'ultima barra puo' avere MESI (misurato:
        # APLS ferma al 2026-05-15, BK al 2026-07-10) e presentarla come «mercato
        # chiuso» la fa sembrare la chiusura di ieri. CLAUDE.md lo dice senza
        # margini: un prezzo ripristinato non deve mai presentarsi come vivo.
        if q.error is None:
            q.market_state = "STALE"
        logger.debug(
            f"[live_quote] {ticker}: in quarantena OHLCV, servita l'ultima barra "
            f"({q.as_of_date}) invece di interrogare yfinance"
        )
        return q

    quote = LiveQuote(ticker=ticker, fetched_at=time.time())

    try:
        t = yf.Ticker(ticker)
        fi: Any = fast_info(t)
        # last_price / lastPrice — key spelling differs across versions
        last = _safe_float(fi.get("lastPrice")) if hasattr(fi, "get") else None
        if last is None:
            last = _safe_float(fi.get("last_price")) if hasattr(fi, "get") else None
        prev = _safe_float(fi.get("previousClose"))
        currency = None
        try:
            currency = fi.get("currency")
        except Exception:  # noqa: BLE001
            currency = None

        # Apply pence→pounds for LSE (.L tickers come back as GBp)
        last = scale_minor_to_major(currency, last)
        prev = scale_minor_to_major(currency, prev)
        day_open = scale_minor_to_major(currency, _safe_float(fi.get("open")))
        day_high = scale_minor_to_major(currency, _safe_float(fi.get("dayHigh")))
        day_low = scale_minor_to_major(currency, _safe_float(fi.get("dayLow")))

        # When the market is CLOSED the price under "ULTIMA CHIUSURA"
        # MUST be the actual EOD close (not a post-market drift quote
        # from fast_info.lastPrice), and the variation MUST be the true
        # day-over-day close-to-close move. Source both from OHLCV when
        # we have at least 2 bars. See `_eod_pair_from_ohlcv` for the
        # full rationale + concrete MU case study.
        # When the market is OPEN we keep the existing behavior: live
        # yfinance lastPrice + DB-derived prev_close (which fixes the
        # "yfinance returned wrong previousClose during sharp moves"
        # case observed for ARM on 2026-05-08 → see
        # `_override_prev_close_from_ohlcv` docstring).
        market_open = _is_market_open(ticker)
        today = _market_today(ticker)
        last_eff: float | None = last
        state = "OPEN" if market_open else "CLOSED"
        as_of: date | None = None
        if market_open:
            prev_overridden = _override_prev_close_from_ohlcv(ticker, last_eff)
            prev_effective = prev_overridden if prev_overridden is not None else prev
            as_of = today
            # Remember this live tick so we can keep showing "today" after
            # the close (provisional fallback until the EOD scan / official
            # bar lands). See `_provisional_today`.
            _remember_intraday(ticker, today, last_eff, prev_effective)
        else:
            # Market CLOSED. During the US pre-market window, if yfinance
            # has a live pre-market quote, show that move vs yesterday's
            # close INSTEAD of the previous day's close-to-close change —
            # that's the variation the user cares about pre-open.
            #
            # Use yfinance's OWN pair (lastPrice + previousClose) for the
            # pre-market change, NOT the OHLCV prior close. Two reasons:
            #  1. Same-source consistency — mixing a yfinance pre-market
            #     price with an OHLCV close skews the ratio (different
            #     adjustment basis / timestamp).
            #  2. Our daily bar for "yesterday" can be a stale intraday
            #     snapshot (observed: NVDA OHLCV 2026-05-21=219.51 while
            #     the real settled close was 220.12); yfinance's
            #     previousClose is the official prior-session close and is
            #     reliable pre-open (the `_override` machinery exists for
            #     the DIFFERENT problem of wrong previousClose during
            #     sharp INTRADAY moves, which doesn't apply pre-market).
            # Phantom pre-market candle guard. yfinance fast_info during the
            # pre-market window frequently ECHOES the prior session's close as
            # `lastPrice` (no real pre-market trade yet), while its
            # `previousClose` can lag a day — so the old `abs(last-prev)/prev`
            # test read *yesterday's daily move* as a "pre-market move", lit the
            # PRE badge, and reported a price that merely duplicates the last
            # charted close → two identical candles + a "live" price that never
            # moves. Anchor the decision on OUR latest charted close instead:
            # only treat this as a live pre-market quote when `last` actually
            # DIFFERS from that close (> EPS). Reused below for the closed path.
            two = _latest_two_bars(ticker)
            db_last_close = two[1] if two is not None else None

            # fast_info.lastPrice does NOT expose extended-hours — during the
            # pre-market window it echoes the prior regular close. So pull the
            # REAL pre-market price from the same 5m-prepost source the homepage
            # movers use (header + movers then agree). Gated on
            # allow_remote_today_fetch so the batch path never fires one
            # download per ticker.
            pre_price: float | None = None
            pre_prev: float | None = None
            if allow_remote_today_fetch and _is_premarket(ticker):
                from app.services import premarket_service
                pm = premarket_service.premarket_quote(ticker)
                if pm is not None:
                    pre_price, pre_prev = pm

            # Pre-market candidate: the dedicated prepost price when available,
            # else fast_info.lastPrice. Only declare PRE when it genuinely
            # DIFFERS from our last charted close (> EPS) — kills the phantom
            # duplicate candle when fast_info just echoes that close.
            cand_pre = pre_price if pre_price is not None else last
            if (
                _is_premarket(ticker)
                and cand_pre is not None
                and db_last_close is not None and db_last_close > 0
                and abs(cand_pre - db_last_close) / db_last_close > _PREMARKET_EPS
            ):
                last_eff = cand_pre
                # Denominator: the prepost source's own prior close (so the %
                # matches the movers card) when we used it; else the last close.
                prev_effective = (
                    pre_prev if (pre_price is not None and pre_prev) else db_last_close
                )
                state = "PRE"
                as_of = today
            else:
                # Closed (post-market / weekend / pre-open echo). Prefer
                # the most-recent OHLCV bar; but if the DB doesn't have
                # TODAY yet (post-close gap before the EOD scan), fill it
                # with today's close — official daily bar if published,
                # else the last intraday tick — so the chart/header keep
                # showing today instead of snapping back to yesterday.
                db_has_today = two is not None and two[0] == today
                if two is not None and db_has_today:
                    last_eff, prev_effective = two[1], two[2]
                    as_of = two[0]
                else:
                    prov = _provisional_today(
                        ticker, currency, today, allow_remote_today_fetch
                    )
                    if prov is not None:
                        last_eff, prev_effective = prov
                        as_of = today
                    elif (
                        two is not None
                        and _session_ended_today(ticker)
                        and last is not None
                        and two[1] is not None and two[1] > 0
                        and abs(last - two[1]) / two[1] > _PREMARKET_EPS
                    ):
                        # Post-close gap, no tick/official bar yet: fast_info's
                        # lastPrice IS today's session price after the bell —
                        # free + instant for the whole movers pool (the budgeted
                        # official fetch alone converged too slowly; user report
                        # 2026-06-10). Guards: a real trading day whose session
                        # ended (_session_ended_today) + the price must DIFFER
                        # from the prior close (echo guard). The official bar /
                        # next scan refine it later.
                        last_eff, prev_effective = last, two[1]
                        as_of = today
                    elif two is not None:
                        # No "today" available → genuine last close (yesterday).
                        last_eff, prev_effective = two[1], two[2]
                        as_of = two[0]
                    else:
                        prev_overridden = _override_prev_close_from_ohlcv(ticker, last_eff)
                        prev_effective = prev_overridden if prev_overridden is not None else prev

        change_abs = (last_eff - prev_effective) if (last_eff is not None and prev_effective is not None) else None
        change_pct = ((change_abs / prev_effective * 100.0) if (change_abs is not None and prev_effective) else None)

        quote.price = last_eff
        quote.prev_close = prev_effective
        quote.change_abs = change_abs
        quote.change_pct = change_pct
        quote.day_open = day_open
        quote.day_high = day_high
        quote.day_low = day_low
        quote.as_of_date = as_of.isoformat() if as_of is not None else None
        quote.volume = _safe_int(fi.get("lastVolume"))
        # Market state computed locally from ticker suffix + UTC time
        # (yfinance fast_info doesn't expose it; t.info is rate-limited).
        # "OPEN" during regular hours, "PRE" when a live US pre-market
        # quote is driving change_pct, "CLOSED" otherwise. The frontend
        # renders the LIVE badge on "OPEN".
        quote.market_state = state
        quote.currency = "GBP" if is_minor_unit(currency) else currency

        if last is not None:
            yfinance_health.record_success(yfinance_health.LANE_QUOTES)
        elif yfinance_health.is_rate_limit_error(Exception("empty fast_info")):
            # Defensive: shouldn't reach here normally
            yfinance_health.record_failure("live_quote: empty payload", lane=yfinance_health.LANE_QUOTES)
    except Exception as e:  # noqa: BLE001
        logger.warning(f"[live_quote] {ticker}: {e}")
        quote.error = str(e)
        if yfinance_health.is_rate_limit_error(e):
            yfinance_health.record_failure(f"live_quote {ticker}: {e}", lane=yfinance_health.LANE_QUOTES)

    # Per-source metrics
    from app.services import data_source_metrics
    if quote.price is not None and quote.error is None:
        data_source_metrics.record_success("yfinance", "live_quote")
    else:
        data_source_metrics.record_failure(
            "yfinance", "live_quote",
            reason=quote.error or "empty payload",
        )

    return quote


# Last GOOD live quote per ticker (market_state OPEN/PRE + real price), kept
# beyond the 10s TTL. Courtesy fallback: a transient yfinance failure (or the
# breaker's EOD fallback) DURING the session must not degrade a row to
# market_state="CLOSED" — that hid the live dot and silently swapped the live
# price for EOD numbers (the top-movers "missing dot" report, 2026-06-10).
_LAST_LIVE: dict[str, LiveQuote] = {}

# ─── Single-flight ──────────────────────────────────────────────────────────
# One upstream fetch per ticker at a time. Without this, N concurrent callers
# that all miss the 10s TTL for the same symbol each start their own request —
# the dashboard polls several cards, the batch path fans out 8 workers, and a
# cold cache after a restart makes every one of them miss at once. The
# duplicates are pure waste AND they are what pushes Yahoo into the 429s that
# opened the quotes breaker in the first place.
#
# Followers wait on the leader's event and then read the cache the leader
# filled, so they pay the latency once between them instead of once each.
_INFLIGHT: dict[str, Event] = {}
_INFLIGHT_LOCK = Lock()
# A follower must not wait forever if the leader dies. Slightly above the
# user-facing batch deadline so the deadline stays the thing that bounds a
# request, not this.
_INFLIGHT_WAIT_SECONDS = 8.0

# Persisted snapshots hydrated from L2 at boot (ticker → payload dict). This is
# what makes the FIRST page load after a restart instant instead of a cold
# fan-out to Yahoo. Only ever read as a last resort, below _CACHE/_LAST_LIVE.
_L2_SNAPSHOT: dict[str, dict[str, Any]] = {}


def _today_session_open_epoch(ticker: str) -> float | None:
    """Epoch of TODAY's session open in the ticker's exchange-local tz.
    None when the region is unknown. Used to gate the courtesy fallback to
    quotes fetched in the CURRENT session ("dallo stesso giorno da quando
    apre la borsa")."""
    region = _exchange_region(ticker)
    hours = _MARKET_HOURS_LOCAL.get(region)
    if hours is None:
        return None
    tzname, (oh, om), _close = hours
    tz = _TZ_CACHE.get(tzname)
    if tz is None:
        tz = _TZ_CACHE[tzname] = ZoneInfo(tzname)
    local_now = datetime.now(tz)
    open_dt = local_now.replace(hour=oh, minute=om, second=0, microsecond=0)
    return open_dt.timestamp()


def _is_live_quote(q: LiveQuote) -> bool:
    return q.error is None and q.price is not None and q.market_state in ("OPEN", "PRE")


def get_quote(
    ticker: str, *, force_refresh: bool = False, allow_remote_today_fetch: bool = True,
    wait_budget: float | None = None,
) -> LiveQuote:
    """Cached single-ticker quote (TTL 10s). Force-refresh bypasses cache.
    `allow_remote_today_fetch=False` (used by the batch path) skips the
    on-demand official-today-bar fetch.

    Degraded-fetch courtesy: when the fresh fetch is NOT a live quote (error,
    empty payload, or the breaker's EOD fallback labeled CLOSED) while the
    exchange is OPEN right now, serve the last GOOD live quote from the SAME
    session instead — still marked OPEN. The degraded quote is not cached in
    that case, so the next poll retries immediately."""
    now = time.time()
    if not force_refresh:
        with _CACHE_LOCK:
            cached = _CACHE.get(ticker)
            if cached is not None and (now - cached.fetched_at) < _TTL_SECONDS:
                return cached

    # Single-flight: become the leader for this ticker, or follow an existing
    # one. `force_refresh` still coalesces — a caller asking for fresh data is
    # served by the in-flight fetch, which IS fresh; starting a second request
    # for the same symbol would only add load.
    with _INFLIGHT_LOCK:
        waiter = _INFLIGHT.get(ticker)
        leader = waiter is None
        if leader:
            waiter = _INFLIGHT[ticker] = Event()

    if not leader:
        # Wait for the leader, then read what it stored. On timeout fall
        # through to the warm ladder rather than starting a duplicate fetch:
        # if the leader is that slow, a second request will not be faster.
        #
        # The wait is capped by the CALLER's budget, never only by the module
        # constant. Shipping this with a fixed 8s while the batch path gives up
        # at 6 meant a follower could never contribute: the batch abandoned it
        # two seconds before it would have stopped waiting, so every overlapping
        # poll produced nothing. Whenever the fetch is slower than the poll
        # interval — measured at 43-50s under Yahoo rate-limiting against a 15s
        # dashboard poll — that state is self-sustaining.
        assert waiter is not None
        budget = _INFLIGHT_WAIT_SECONDS
        if wait_budget is not None:
            budget = max(0.0, min(budget, wait_budget))
        waiter.wait(budget)
        with _CACHE_LOCK:
            cached = _CACHE.get(ticker)
        if cached is not None and (time.time() - cached.fetched_at) < _TTL_SECONDS:
            return cached
        return _warm_or_eod(ticker)

    try:
        fresh = _fetch_fresh(ticker, allow_remote_today_fetch=allow_remote_today_fetch)
    finally:
        # Release followers even if the fetch raised — otherwise one exception
        # wedges every later caller for this ticker until the wait times out.
        with _INFLIGHT_LOCK:
            _INFLIGHT.pop(ticker, None)
        waiter.set()
    if _is_live_quote(fresh):
        with _CACHE_LOCK:
            _CACHE[ticker] = fresh
            _LAST_LIVE[ticker] = fresh
        # Queue for the next L2 flush (in-memory, no DB write on this path).
        live_quote_l2.mark_dirty(ticker, _quote_to_l2_payload(fresh))
        return fresh
    # Degraded (or legitimately-closed) quote. Courtesy only while the
    # exchange is open: after the close the EOD fallback IS the truth.
    if _is_market_open(ticker):
        with _CACHE_LOCK:
            last_live = _LAST_LIVE.get(ticker)
        open_epoch = _today_session_open_epoch(ticker)
        if (last_live is not None and open_epoch is not None
                and last_live.fetched_at >= open_epoch):
            return _invecchiata(last_live)
    with _CACHE_LOCK:
        _CACHE[ticker] = fresh
    return fresh


# ─── L2 snapshot bridge ─────────────────────────────────────────────────────
def _quote_to_l2_payload(q: LiveQuote) -> dict[str, Any]:
    return {f: getattr(q, f) for f in live_quote_l2.FIELDS}


def _quote_from_l2_payload(ticker: str, d: dict[str, Any]) -> LiveQuote:
    """Rebuild a quote from its persisted snapshot, FLAGGED STALE.

    market_state is forced to "STALE" — never "OPEN" — because this price was
    not just fetched. Presenting a restored snapshot as live would be the one
    way this cache could actually mislead someone.
    """
    price = d.get("price")
    prev = d.get("prev_close")
    change_abs = change_pct = None
    if price is not None and prev:
        change_abs = price - prev
        change_pct = (change_abs / prev) * 100.0
    return LiveQuote(
        ticker=ticker,
        price=price,
        prev_close=prev,
        change_abs=change_abs,
        change_pct=change_pct,
        day_open=d.get("day_open"),
        day_high=d.get("day_high"),
        day_low=d.get("day_low"),
        volume=d.get("volume"),
        market_state="STALE",
        currency=d.get("currency"),
        fetched_at=d.get("fetched_at") or 0.0,
        as_of_date=d.get("as_of_date"),
    )


#: Quanto vale una quotazione di riserva prima di richiederla (FA-158).
RISERVA_TTL = 60.0


def _riserva(ticker: str) -> LiveQuote | None:
    """La quotazione da Finnhub col breaker di Yahoo aperto, o None.

    ⚠️ Con un suo tempo di validita': `_warm_or_eod` restituisce la cache a
    qualunque eta', quindi senza questo controllo un prezzo di riserva
    resterebbe a schermo finche' il breaker non si chiude. Solo titoli USA e
    al piu' `finnhub_quote_service.PER_MINUTO` richieste al minuto: oltre, il
    chiamante usa il ripiego di prima."""
    from zoneinfo import ZoneInfo  # noqa: PLC0415

    from app.services import finnhub_quote_service as fq  # noqa: PLC0415

    adesso = time.time()
    with _CACHE_LOCK:
        c = _CACHE.get(ticker)
    if c is not None and c.source == "finnhub" and adesso - c.fetched_at < RISERVA_TTL:
        return c
    if not fq.disponibile(ticker):
        return None
    d = fq.quota(ticker)
    if d is None:
        return None
    quando = d.pop("quote_time")
    q = LiveQuote(
        ticker=ticker, **d, currency="USD", fetched_at=adesso, source="finnhub",
        market_state="OPEN" if _is_market_open(ticker) else "CLOSED",
        as_of_date=(datetime.fromtimestamp(quando, ZoneInfo("America/New_York")).date().isoformat()
                    if quando else None),
    )
    with _CACHE_LOCK:
        _CACHE[ticker] = q
    return q


#: {ticker: data dell'ultima barra}, letto una volta per tutti (FA-225): una
#: lettura per titolo, in serie, avrebbe bloccato proprio il percorso che non
#: deve bloccare.
_ULTIME_BARRE: dict[str, date] = {}
_ULTIME_BARRE_LETTE_A: float = 0.0
_ULTIME_BARRE_TTL = 10 * 60.0


def _ultima_barra(ticker: str) -> date | None:
    """La data dell'ultima barra giornaliera in database, o None. Mai solleva."""
    global _ULTIME_BARRE, _ULTIME_BARRE_LETTE_A
    adesso = time.time()
    if _ULTIME_BARRE_LETTE_A and (adesso - _ULTIME_BARRE_LETTE_A) < _ULTIME_BARRE_TTL:
        return _ULTIME_BARRE.get(ticker)
    # Segnata PRIMA di leggere: se il database non risponde, non si riprova a
    # ogni titolo.
    _ULTIME_BARRE_LETTE_A = adesso
    try:
        from sqlalchemy import func, select

        from app.core.db import SessionLocal
        from app.models import OhlcvDaily, Stock

        # Una sottoquery per titolo usa la chiave (stock_id, date): un GROUP BY
        # leggerebbe tutte le barre.
        ultima = (
            select(func.max(OhlcvDaily.date))
            .where(OhlcvDaily.stock_id == Stock.id)
            .scalar_subquery()
        )
        with SessionLocal() as db:
            righe = db.execute(select(Stock.ticker, ultima)).all()
        _ULTIME_BARRE = {t: d for t, d in righe if d is not None}
    except Exception as e:  # noqa: BLE001
        logger.debug(f"[live_quote] lettura delle ultime barre fallita: {e}")
    return _ULTIME_BARRE.get(ticker)


def _superata(ticker: str, q: LiveQuote) -> bool:
    """Vero se la quotazione e' di una seduta PRECEDENTE all'ultima barra
    (FA-225): prezzi di otto giorni prima uscivano come quelli di adesso. Si
    guarda la data, non lo stato: la chiusura di oggi di Hong Kong o Tokyo
    resta buona. Quella di oggi non costa la lettura del database."""
    if q.as_of_date is None or q.as_of_date >= _market_today(ticker).isoformat():
        return False
    barra = _ultima_barra(ticker)
    return barra is not None and q.as_of_date < barra.isoformat()


#: Oltre, una copia «aperta» non lo e' piu': a schermo sarebbe «LIVE» (FA-225).
_VIVA_AL_PIU_S = 120.0


def _invecchiata(q: LiveQuote) -> LiveQuote:
    """La copia com'e', ma «STALE» se si dichiara dal vivo e non lo e'. L'eta' si
    misura qui, con l'orologio del server: quello del telefono puo' sbagliare."""
    if q.market_state in ("OPEN", "PRE") and time.time() - q.fetched_at > _VIVA_AL_PIU_S:
        return replace(q, market_state="STALE")
    return q


def _warm_or_eod(ticker: str) -> LiveQuote:
    """Best answer obtainable WITHOUT touching yfinance, in descending
    freshness: TTL-expired cache → last good live quote → persisted L2
    snapshot → EOD close from stored bars. A saved quote older than the last
    stored bar is skipped. Used whenever the live path can't answer in time;
    the point is that a request NEVER blocks on Yahoo."""
    with _CACHE_LOCK:
        cached = _CACHE.get(ticker)
        last_live = _LAST_LIVE.get(ticker)
        snap = _L2_SNAPSHOT.get(ticker)
    for q in (cached, last_live, _quote_from_l2_payload(ticker, snap) if snap is not None else None):
        if q is not None and not _superata(ticker, q):
            return _invecchiata(q)
    return _eod_fallback_quote(ticker)


def has_any_value(ticker: str) -> bool:
    """True when SOMETHING could be shown for `ticker` without going upstream.

    Mirrors the rungs `_warm_or_eod` walks, minus the EOD one — stored bars
    exist only for catalog stocks, and the callers that ask this question are
    precisely the ones handling symbols that have none. False therefore means
    "every rung is empty": the UI can render nothing at all for this symbol.
    """
    with _CACHE_LOCK:
        return (
            ticker in _CACHE
            or ticker in _LAST_LIVE
            or ticker in _L2_SNAPSHOT
        )


def hydrate_l2_snapshots() -> int:
    """Load persisted snapshots into memory at boot so the first page load
    after a restart is served instantly instead of cold-fanning out to Yahoo."""
    from app.core import db as core_db
    try:
        with core_db.SessionLocal() as db:
            snaps = live_quote_l2.load_all(db)
    except Exception as e:  # noqa: BLE001
        logger.warning(f"[live_quote] L2 hydration skipped: {e}")
        return 0
    if snaps:
        with _CACHE_LOCK:
            _L2_SNAPSHOT.update(snaps)
        logger.info(f"[live_quote] hydrated {len(snaps)} L2 quote snapshots")
    return len(snaps)


def flush_l2() -> int:
    """Persist everything the sweep queued. Called at the end of a sweep pass."""
    from app.core import db as core_db
    try:
        with core_db.SessionLocal() as db:
            return live_quote_l2.flush(db)
    except Exception as e:  # noqa: BLE001
        logger.warning(f"[live_quote] L2 flush failed: {e}")
        return 0


# How long a USER-facing batch may wait on Yahoo before it stops waiting and
# serves what it already has. On 2026-07-23 quote requests ran 43-50s under
# rate-limiting, saturated the sync threadpool and got the pod liveness-killed:
# an unbounded wait is not a slow response, it is an outage. Background callers
# that genuinely want every quote (the sweep) pass deadline_seconds=None.
_BATCH_DEADLINE_SECONDS = 6.0

# Bounded pools instead of a fresh executor per call. A timed-out future is
# NOT cancelled: it keeps running here and populates _CACHE, so the work still
# lands and the NEXT poll gets it for free.
#
# ⚠️ DUE pool, non uno (FA-006, 2026-09-16). Con un pool solo da 8 lo sweep dei
# movers — 200 titoli ogni 75 s, senza scadenza — riempiva la coda FIFO
# dell'executor, e ogni batch della pagina inviato nel frattempo aspettava
# dietro centinaia di future altrui: 102 richieste su 121 in 24 ore oltre la
# scadenza di 6 s, fino a 0 quotazioni vive su 50. La scadenza proteggeva il
# pod, ma non poteva far arrivare niente. Il totale verso Yahoo resta 8: la
# separazione divide i thread, non ne aggiunge (lo sweep a 3 thread chiude
# comunque 200 titoli ben dentro il suo intervallo).
_POOL_WORKERS = 5
_BACKGROUND_POOL_WORKERS = 3
_POOL: Any = None
_BACKGROUND_POOL: Any = None
_POOL_LOCK = Lock()


def _pool(*, background: bool = False) -> Any:
    global _POOL, _BACKGROUND_POOL
    from concurrent.futures import ThreadPoolExecutor
    with _POOL_LOCK:
        if background:
            if _BACKGROUND_POOL is None:
                _BACKGROUND_POOL = ThreadPoolExecutor(
                    max_workers=_BACKGROUND_POOL_WORKERS,
                    thread_name_prefix="livequote-bg",
                )
            return _BACKGROUND_POOL
        if _POOL is None:
            _POOL = ThreadPoolExecutor(
                max_workers=_POOL_WORKERS, thread_name_prefix="livequote"
            )
        return _POOL


def get_quotes_batch(
    tickers: list[str], *, deadline_seconds: float | None = _BATCH_DEADLINE_SECONDS,
    background: bool = False,
) -> dict[str, LiveQuote]:
    """Fetch multiple quotes CONCURRENTLY. Cache hits return instantly;
    only cache-miss tickers hit yfinance. Returns {ticker: LiveQuote}.

    Parallelised (May 2026): `fast_info` is a per-Ticker HTTP call, so
    a sequential loop over 50 names on a full cache miss took ~5s —
    too slow for the dashboard's 15s live-poll, and it capped how wide
    the top-movers candidate pool could be (only the ~handful of
    displayed names got polled, so intraday movers outside the EOD set
    never surfaced). A bounded thread pool (I/O-bound work) turns that
    into ~1s. Worker count kept small so concurrent Yahoo load stays
    within tolerance; the yfinance circuit breaker is the backstop.

    No batched yfinance call exists (fast_info is per-Ticker); Stooq
    only exposes EOD, not live.

    Three guarantees added 2026-07-24 after quote requests were measured at
    43-50s under Yahoo rate-limiting (they saturated the sync threadpool and
    got the pod liveness-killed):

    1. The breaker is consulted ONCE up front, not per ticker — when it's
       open we don't spin up N workers just to have each bail immediately.
    2. A DEADLINE bounds the wait. Stragglers past it are served warm
       (`_warm_or_eod`) and left running in the background, so the work still
       lands for the next poll. `deadline_seconds=None` waits for everything
       — for background callers like the sweep, where nobody is watching.
       Those also pass `background=True`, so their work runs on its own pool
       and never queues ahead of a request someone IS waiting on.
    3. Nothing ever returns bare `error` when a usable price exists: the
       fallback ladder is cache → last-good → L2 snapshot → EOD close.
    """
    out: dict[str, LiveQuote] = {}
    if not tickers:
        return out

    # Serve TTL-fresh entries without touching a thread at all.
    now = time.time()
    misses: list[str] = []
    with _CACHE_LOCK:
        for t in tickers:
            cached = _CACHE.get(t)
            if cached is not None and (now - cached.fetched_at) < _TTL_SECONDS:
                out[t] = cached
            else:
                misses.append(t)
    if not misses:
        return out

    from app.services import yfinance_health
    if yfinance_health.is_open(yfinance_health.LANE_QUOTES):
        for t in misses:
            out[t] = _riserva(t) or _warm_or_eod(t)
        return out

    # allow_remote_today_fetch=False: the batch must NOT fire an on-demand
    # history() per ticker (≈100 names would hammer yfinance right after
    # the close). The in-memory intraday tick covers the displayed names
    # (they were polled while OPEN); single-quote views still fetch the
    # official bar.
    # wait_budget: a follower inside this batch must never outlive the batch's
    # own deadline — see the note in get_quote. Passing it here is what keeps
    # the two bounds from inverting when either constant is retuned.
    if background:
        futures = {
            _pool(background=True).submit(
                get_quote, t, allow_remote_today_fetch=False,
                wait_budget=deadline_seconds,
            ): t
            for t in misses
        }
    else:
        # FA-006, seconda misura: il pool interattivo recupera ~8 quotazioni al
        # secondo e una pagina ne chiede ~240 ogni 15 s. Due regole impediscono
        # che il deficit diventi una coda infinita:
        #
        # 1. un titolo gia' in coda non si riaccoda (il single-flight di
        #    `get_quote` lo vede solo quando il recupero PARTE);
        # 2. chi ha gia' un valore noto lo riceve SUBITO e l'aggiornamento
        #    prosegue in coda: prima aspettava 6 s per ricevere lo stesso
        #    valore. Aspetta la scadenza solo chi non ha niente da mostrare.
        futures = {}
        for t in misses:
            fut = _submit_interactive(t, deadline_seconds)
            if has_any_value(t):
                out[t] = _warm_or_eod(t)
            else:
                futures[fut] = t
    deadline = None if deadline_seconds is None else time.time() + deadline_seconds
    timed_out = 0
    for fut, t in futures.items():
        try:
            timeout = None if deadline is None else max(0.0, deadline - time.time())
            out[t] = fut.result(timeout=timeout)
        except Exception:  # noqa: BLE001 — timeout OR a per-ticker fetch error
            # Deliberately NOT cancelled: let it finish and warm the cache.
            out[t] = _warm_or_eod(t)
            timed_out += 1
    if timed_out:
        logger.info(
            f"[live_quote] batch deadline: {timed_out}/{len(futures)} senza valore noto "
            f"serviti dal ripiego ({len(misses)} scaduti nel batch)"
        )
    return out


# Titoli accodati nel pool interattivo e non ancora conclusi, con la loro
# future. Vedi la regola 1 in `get_quotes_batch`.
_QUEUED: dict[str, Any] = {}
_QUEUED_LOCK = Lock()


def _run_queued(ticker: str, wait_budget: float | None) -> LiveQuote:
    try:
        return get_quote(ticker, allow_remote_today_fetch=False, wait_budget=wait_budget)
    finally:
        with _QUEUED_LOCK:
            _QUEUED.pop(ticker, None)


def _submit_interactive(ticker: str, wait_budget: float | None) -> Any:
    """La future del recupero di `ticker` nel pool interattivo, riusando quella
    gia' in coda se c'e'. L'inserimento avviene sotto lo stesso lock con cui il
    task si toglie dall'elenco, quindi un recupero rapidissimo non puo' lasciare
    una voce orfana."""
    with _QUEUED_LOCK:
        fut = _QUEUED.get(ticker)
        if fut is None:
            fut = _pool().submit(_run_queued, ticker, wait_budget)
            _QUEUED[ticker] = fut
        return fut


def clear_cache() -> None:
    """For tests."""
    with _CACHE_LOCK:
        _CACHE.clear()
        _LAST_LIVE.clear()
        _L2_SNAPSHOT.clear()
    with _LAST_INTRADAY_LOCK:
        _LAST_INTRADAY.clear()
    with _TODAY_BAR_LOCK:
        _TODAY_BAR_CACHE.clear()
    global _ULTIME_BARRE, _ULTIME_BARRE_LETTE_A
    _ULTIME_BARRE, _ULTIME_BARRE_LETTE_A = {}, 0.0


def clear_cache_l1_only() -> None:
    """For tests: expire the TTL cache but KEEP the last-live courtesy store
    (simulates the 10s TTL lapsing between polls within the same session)."""
    with _CACHE_LOCK:
        _CACHE.clear()
