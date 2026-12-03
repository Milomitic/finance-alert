"""Fetch OHLCV from yfinance and upsert into ohlcv_daily."""
import math
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

import pandas as pd
from loguru import logger
from sqlalchemy import func, or_, select, text
from sqlalchemy.orm import Session

from app.models import Alert, OhlcvDaily, Stock
from app.services import currency_units


def _is_bad_price(v: float | None) -> bool:
    # yfinance occasionally returns bars (notably for LSE / some EU tickers
    # in narrow time windows) where Close is the real closing print but
    # Open/High/Low are all 0. Storing those produces a fake candle that
    # plunges from price→0→price on every chart. Reject the row entirely.
    if v is None:
        return True
    try:
        f = float(v)
    except (TypeError, ValueError):
        return True
    return math.isnan(f) or math.isinf(f) or f <= 0


@dataclass
class FetchResult:
    rows_inserted: int = 0
    rows_updated: int = 0
    stocks_succeeded: int = 0
    stocks_failed: int = 0
    failed_tickers: list[str] | None = None
    # Stocks whose stored history was wiped + refetched at 10y because the
    # incoming bars were on a different price basis (stock split — see
    # PriceBasisMismatch).
    stocks_rebased: int = 0


class PriceBasisMismatch(Exception):
    """The freshly-downloaded bar for a date we already hold differs from the
    stored close by a split-like factor.

    Yahoo back-adjusts its RAW prices for splits (auto_adjust=False only skips
    dividend adjustment), so after a split every historical bar it serves is
    divided by the split ratio — while our stored, never-re-downloaded history
    still carries the old basis. Upserting the incremental frame would splice
    two incompatible price scales into one series and wreck every indicator.
    The overlap-by-one-session fetch (start = min(latest)) guarantees each
    incremental frame re-requests a bar we already hold, so the mismatch is
    detected on the very first post-split fetch and the caller re-downloads
    the stock's full history on the new basis instead.
    """

    def __init__(self, ticker: str, on_date: date, stored: float, incoming: float):
        self.ticker = ticker
        self.on_date = on_date
        self.stored = stored
        self.incoming = incoming
        ratio = stored / incoming if incoming else float("inf")
        super().__init__(
            f"{ticker} {on_date}: stored close {stored} vs downloaded {incoming} "
            f"(ratio {ratio:.3f}) — price basis changed (split?)"
        )


class CurrencyGateSkipped(RuntimeError):
    """The GBp/GBP decision could not be made, so nothing was written.

    Distinct from a plain no-op, and that distinction is the whole point. The
    gate fails CLOSED — correctly — by writing nothing, but it used to signal
    that with `return 0, 0`, which the caller could not tell apart from "this
    stock is already up to date". The consequence: the fetch loop reset
    `ohlcv_nodata_streak` to zero and incremented `stocks_succeeded`, so a
    persistent lookup failure on the ~100 LSE names would have frozen their
    prices indefinitely while the Salute dashboard reported a clean batch and
    the quarantine never engaged.

    Same failure family as the stale-frame bug fixed on 2026-08-27, reached by
    a different door: there a stale frame proved liveness it should not have,
    here a skipped write claimed success it had not earned.
    """


# A same-date close may legitimately differ a little (self-heal of a bar that
# slipped past the market-open guard: an in-flight close is rarely >25% off the
# settled one). Beyond these bounds the difference is a basis change: the
# smallest real split is 3:2 (ratio 1.5 / 0.667), safely outside the band.
_BASIS_RATIO_LOW = 0.75
_BASIS_RATIO_HIGH = 1.33


def _check_price_basis(db: Session, stock: Stock, rows: list[dict]) -> None:
    """Raise PriceBasisMismatch if the earliest incoming bar overlaps a stored
    bar on a different price basis. No-op when there is no overlap (fresh
    backfill of an empty stock) or the stored close matches within the band."""
    if not rows:
        return
    first = rows[0]
    stored = db.execute(
        text("SELECT close FROM ohlcv_daily WHERE stock_id = :sid AND date = :d"),
        {"sid": stock.id, "d": first["date"]},
    ).scalar()
    if stored is None:
        return
    stored_f = float(stored)
    incoming = float(first["close"])
    if incoming <= 0 or stored_f <= 0:
        return
    ratio = stored_f / incoming
    if ratio < _BASIS_RATIO_LOW or ratio > _BASIS_RATIO_HIGH:
        raise PriceBasisMismatch(stock.ticker, first["date"], stored_f, incoming)


# Ratios a real corporate action actually uses, forward and reverse. Anything
# not near one of these is a price move, however violent.
# CALIBRATED AGAINST THE LIVE CATALOGUE, not chosen by taste. The first
# version of this list started at 1.5 and returned 239 "splits" — dozens of
# them dated 9-18 March 2020, i.e. the COVID crash. A 1.5 ratio means any
# single-day fall of ~30%, which is a market event, not a corporate action.
#
# Sweeping min-ratio x tolerance over the whole stored history:
#
#   min  tol   hits  COVID  real found (of 5 known)
#     2  0.08    47      5   5
#     3  0.08    14      0   5      <- chosen
#     4  0.08    10      0   4      (loses CRWD)
#     3  0.05     9      0   3      (loses CRWD, SOXS)
#
# KNOWN BLIND SPOT, stated rather than hidden: a 2:1 split is NOT detected.
# Real splits land 3-6% off their exact ratio because the price also moves
# that day, so the tolerance cannot be tightened below ~0.08 without losing
# true positives — and at 0.08 a minimum of 2.0 readmits the crash crowd.
# Constraining the 2-3 band by conserved dollar volume was tried and rejected:
# it let 3 COVID rows back in and found nothing the >=3 rule had not.
_SPLIT_MIN_RATIO = 3.0
_SPLIT_RATIOS = (3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 10.0, 15.0, 20.0, 25.0, 30.0)
_SPLIT_TOLERANCE = 0.08


#: Rotture gia' VERIFICATE a mano come movimenti reali, per (ticker, data), con
#: la ragione. ⚠️ Per data e non per titolo: una rottura NUOVA sullo stesso
#: titolo conta di nuovo. Senza questo elenco una rottura verificata resta nel
#: contatore della Salute per sempre e avvisa due volte al giorno, che e' il
#: modo in cui un allarme impara a farsi ignorare.
ROTTURE_VERIFICATE: dict[tuple[str, str], str] = {
    ("EYPT", "2026-08-17"): (
        "movimento reale, non uno split: 254 M$ scambiati contro 20,7 M$ di "
        "mediana a sei mesi, e la sorgente fresca la riproduce (CLAUDE.md, «EYPT: RESOLVED»)"
    ),
}


def rotture_da_guardare(ticker: str, breaks: list) -> list:
    """Le rotture di `ticker` che NON sono gia' state verificate a mano."""
    return [b for b in breaks if (ticker, str(b.date)[:10]) not in ROTTURE_VERIFICATE]


@dataclass(frozen=True)
class BasisBreak:
    """A suspected unrepaired split inside a stock's STORED history."""

    date: date
    prev_close: float
    close: float
    price_ratio: float
    volume_ratio: float | None
    matched_ratio: float


def as_date(value: object) -> date:
    """Normalise a stored date to a `date`.

    Postgres hands the column back as a `date` and SQLite as a STRING, so code
    that reads it as whatever it is works in production and breaks only on the
    dev DB — the reverse of the usual trap, and how a `TypeError` first reached
    a user-facing message dressed up as "source unreachable" (2026-09-08).
    """
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


@dataclass(frozen=True)
class AlertOffBasis:
    """An alert whose `trigger_price` no longer matches its own stored bars."""

    alert_id: int
    ticker: str
    signal_date: date
    trigger_price: float
    #: The stored close in the alert's window nearest to its trigger, in log
    #: terms — so the ratio shown is the factor, not an arbitrary bar's move.
    nearest_close: float
    #: Not archived. Reported beside the finding, never used to filter it.
    visible: bool

    @property
    def ratio(self) -> float:
        return self.trigger_price / self.nearest_close


@dataclass(frozen=True)
class AlertBasisCheck:
    compared: int
    #: Alerts with a signal_date and no stored bar in their window — truncated
    #: away or never fetched. Counted, not guessed about.
    not_comparable: int
    off: list[AlertOffBasis]


def find_alerts_off_basis(
    db: Session, stock_ids: Iterable[int] | None = None,
) -> AlertBasisCheck:
    """Alerts left on a price basis their stock's series no longer uses (FA-069).

    Both repairs rewrite the SERIES and neither touches `alerts.trigger_price`:
    the automatic rebase in `fetch_and_upsert` and `repair_price_basis --apply`.
    Measured on production 2026-09-15: 39 alerts on 8 tickers, 11 visible — 20
    from the automatic path (APH and MNST at exactly x2.000, AVB at the 2.793
    Yahoo declares on 2026-08-17), 19 from the manual one (KLAC, TIT.MI, SOXS,
    CRWD, TZA). `find_basis_breaks` cannot see any of it, by construction: the
    repaired series is clean. Two independent records of the same bar disagree,
    and only comparing them shows it.

    THE WINDOW, NOT THE SIGNAL BAR. `evaluate_signals` stores the last close the
    scan held, i.e. a bar from `signal_date` up to the day the row was written
    (an amendment rewrites both). Against the signal bar alone a late detection
    after a real move reads as a split: MRNA shows x2.29 there and matches a
    later close to the cent. One day of slack past `triggered_at`'s UTC date,
    because an Asian bar is dated ahead of UTC.

    THE BAND IS THE INGEST'S. An alert is off basis when no close in its window
    sits inside `_BASIS_RATIO_LOW.._BASIS_RATIO_HIGH`, the band
    `_check_price_basis` uses to declare a basis change — a test pins the two
    to agree at the edges. Measured, the populations do not touch: p99 of the
    nearest-close gap is 0.34%, and every alert above 25% is also above 50%.
    Between 1% and 22% sit Hong Kong closes that settled differently from the
    in-flight one and spin-off adjustments (FDX x1.22), which no rebase produces.

    ARCHIVED ALERTS ARE CHECKED. Archival is written by the user and tracks age
    (CLAUDE.md, the warehouse that showed 19 of its 4,880 rows).
    """
    ids = None if stock_ids is None else list(stock_ids)
    q = (
        select(
            Alert.id, Alert.stock_id, Stock.ticker, Alert.signal_date,
            Alert.triggered_at, Alert.trigger_price, Alert.archived_at,
        )
        .join(Stock, Stock.id == Alert.stock_id)
        .where(Alert.signal_date.is_not(None), Alert.trigger_price > 0)
    )
    if ids is not None:
        q = q.where(Alert.stock_id.in_(ids))
    alerts = db.execute(q).all()
    if not alerts:
        return AlertBasisCheck(compared=0, not_comparable=0, off=[])

    start = min(as_date(a.signal_date) for a in alerts)
    bq = select(OhlcvDaily.stock_id, OhlcvDaily.date, OhlcvDaily.close).where(
        OhlcvDaily.date >= start, OhlcvDaily.close > 0,
    )
    if ids is not None:
        bq = bq.where(OhlcvDaily.stock_id.in_(ids))
    bars: dict[int, list[tuple[date, float]]] = defaultdict(list)
    for sid, day, close in db.execute(bq).all():
        bars[sid].append((as_date(day), float(close)))

    compared = not_comparable = 0
    off: list[AlertOffBasis] = []
    for a in alerts:
        first = as_date(a.signal_date)
        last = (as_date(a.triggered_at) if a.triggered_at else first) + timedelta(days=1)
        trigger = float(a.trigger_price)
        window = [c for d, c in bars.get(a.stock_id, ()) if first <= d <= last]
        if not window:
            not_comparable += 1
            continue
        compared += 1
        if any(_BASIS_RATIO_LOW <= trigger / c <= _BASIS_RATIO_HIGH for c in window):
            continue
        off.append(AlertOffBasis(
            alert_id=a.id, ticker=a.ticker, signal_date=first, trigger_price=trigger,
            nearest_close=min(window, key=lambda c: abs(math.log(trigger / c))),
            visible=a.archived_at is None,
        ))
    off.sort(key=lambda o: (o.ticker, o.signal_date, o.alert_id))
    return AlertBasisCheck(compared=compared, not_comparable=not_comparable, off=off)


@dataclass(frozen=True)
class BarQuality:
    """How much of a stored series is real market data, and from when."""

    total: int
    untraded: int
    flat: int
    clean_from: date | None
    clean_bars: int


def assess_bar_quality(
    dates: list[date],
    opens: list[float | None],
    highs: list[float | None],
    lows: list[float | None],
    closes: list[float],
    volumes: list[float | None],
) -> BarQuality:
    """Separate bars that were TRADED from bars that merely have a price.

    `find_basis_breaks` above answers "did the basis change". This answers a
    prior question it cannot: "was there a market here at all". A zero-volume
    bar means no trade occurred, so whatever sits in `close` was carried over
    from the last session that had one — a number, but not a price anyone paid.

    WHY VOLUME AND NOT FLATNESS. A real illiquid session can print
    o==h==l==c and still be honest: one price, but trades behind it. In INDV's
    history all 562 zero-volume bars are also flat, while 524 flat bars carry
    genuine volume; using flatness as the marker would condemn those 524 on
    suspicion. `flat` is reported because it is informative, and it is not what
    the cut is made on.

    `clean_from` is the start of the TRAILING run with no untraded bars, not
    the longest run anywhere. A long clean stretch in 2017 is worth nothing if
    2023 is broken: what a repair keeps is the tail.

    Reading the two numbers together is the whole point, and INDV is the worked
    example. 562 untraded bars out of 2,583 could mean scattered damage; it
    does not, because `clean_bars` is 672 — every one of them sits in a prefix
    that ends when Indivior moved its primary listing to Nasdaq in 2024. A
    short `clean_bars` beside a small `untraded` says the opposite: damage is
    spread thin, and dropping those bars beats cutting the series.
    """
    total = len(dates)
    untraded_idx = [i for i, v in enumerate(volumes) if not v]
    flat = sum(
        1
        for o, h, low, c in zip(opens, highs, lows, closes, strict=True)
        if o is not None and h is not None and low is not None and o == h == low == c
    )

    if total == 0:
        return BarQuality(0, 0, 0, None, 0)
    if not untraded_idx:
        return BarQuality(total, 0, flat, dates[0], total)

    start = untraded_idx[-1] + 1
    if start >= total:
        return BarQuality(total, len(untraded_idx), flat, None, 0)
    return BarQuality(
        total, len(untraded_idx), flat, dates[start], total - start
    )


def _near_split_ratio(ratio: float) -> float | None:
    """The corporate-action ratio `ratio` looks like, or None."""
    if ratio <= 0:
        return None
    candidate = ratio if ratio >= 1.0 else 1.0 / ratio
    # The tolerance applies to the floor too: a 3:1 on a day that moved
    # against the split lands BELOW 3 (SOXX, 2026-11-02: x2.886, unseen until
    # this). 3 x 0.92 = 2.76 stays far from 2:1, so the blind spot is unchanged.
    if candidate < _SPLIT_MIN_RATIO * (1.0 - _SPLIT_TOLERANCE):
        return None
    for r in _SPLIT_RATIOS:
        if abs(candidate - r) / r <= _SPLIT_TOLERANCE:
            return r
    return None


def find_basis_breaks(
    dates: list[date], closes: list[float], volumes: list[float | None]
) -> list[BasisBreak]:
    """Suspected splits ALREADY INSIDE the stored series.

    WHY THIS EXISTS, separately from `_check_price_basis` above. That guard
    compares the incoming overlap bar against the stored one, so it only ever
    sees a discontinuity at the EDGE of a fetch window. A break already inside
    the stored history is invisible to it by construction: from the next day
    on, stored and incoming are both on the new basis, the ratio is 1.0, and
    the guard reports "basis OK" forever. It was added on 2026-07-04, so every
    split spliced before that date was never repaired and never would be.

    Measured on the live catalogue on 2026-09-01, five names carried one:
    KLAC x0.097, CRWD x0.265, SOXS x0.054, 8053.T x0.246, TIT.MI x10.00. The
    damage is not cosmetic — TIT.MI held `rel_strength = 100.0`, the highest
    in the entire universe, purely as an artifact of an unrepaired reverse
    split, while three real companies sat at the bottom for the same reason.

    THE DISCRIMINATOR IS VOLUME, and it is what separates a split from a
    crash. A split does not change the money traded, only how many shares it
    is divided into: a 10:1 forward split puts price at x0.1 and share volume
    at ~x10. A crash also moves volume, but UPWARD alongside a falling price,
    never inversely. Requiring the two to move in opposite directions is what
    stops this from firing on every violent session.

    Deliberately does NOT repair anything. The remedy is `_rebase_full_history`
    (wipe + refetch on the authoritative basis), which is a destructive
    operation that belongs behind an explicit decision, not inside a scan.
    """
    out: list[BasisBreak] = []
    n = min(len(dates), len(closes), len(volumes))
    for i in range(1, n):
        p0, p1 = closes[i - 1], closes[i]
        if p0 is None or p1 is None or p0 <= 0 or p1 <= 0:
            continue
        ratio = p1 / p0
        if _BASIS_RATIO_LOW <= ratio <= _BASIS_RATIO_HIGH:
            continue  # an ordinary session, however large
        matched = _near_split_ratio(ratio)
        if matched is None:
            continue  # a violent move that is not a corporate-action ratio

        v0, v1 = volumes[i - 1], volumes[i]
        vol_ratio = (v1 / v0) if (v0 and v1 and v0 > 0) else None
        if vol_ratio is not None:
            # Opposite directions, or it is a price move and not a split.
            if (ratio < 1.0) != (vol_ratio > 1.0):
                continue
        out.append(BasisBreak(
            date=dates[i], prev_close=float(p0), close=float(p1),
            price_ratio=ratio, volume_ratio=vol_ratio, matched_ratio=matched,
        ))
    return out


def _yf_download(tickers: list[str], **kwargs: Any) -> pd.DataFrame:
    """Wrap yfinance.download for monkeypatching in tests."""
    import yfinance as yf

    return yf.download(
        tickers=tickers,
        group_by="ticker",
        progress=False,
        auto_adjust=False,
        **kwargs,
    )


# How recent the newest bar must be for a fetch to count as proof of life.
# Generous on purpose: two days of weekend plus the longest exchange closures
# (a four- or five-day national holiday) have to pass through without a single
# healthy stock starting a streak. At 10 days a real gap still needs three
# consecutive scans to reach QUARANTINE_STREAK, and the weekly re-probe undoes
# a mistake on its own. The gaps this exists to catch were 16 to 40 days.
_FRESH_WITHIN_DAYS = 10


def _frame_is_fresh(frame: pd.DataFrame, today: date | None = None) -> bool:
    """True when the frame's newest bar is recent enough to prove the symbol
    is still trading. Never raises: this sits in the per-stock fetch loop, and
    an exception here would cost the rest of the chunk."""
    try:
        newest = pd.to_datetime(frame.index.max()).date()
        return ((today or date.today()) - newest).days <= _FRESH_WITHIN_DAYS
    except Exception:  # noqa: BLE001 - unusable index is "not fresh", not a crash
        # The subtraction has to be INSIDE the guard: an empty index yields
        # NaT, whose .date() returns NaT rather than raising, and it is the
        # arithmetic that blows up one line later.
        return False


def _extract_ticker_frame(df: pd.DataFrame, ticker: str) -> pd.DataFrame | None:
    """Pull the per-ticker subframe out of yfinance's multi-index column response.

    Returns None if the ticker has no data.
    """
    if df is None or df.empty:
        return None
    # yfinance returns a multi-index DataFrame when multiple tickers are requested.
    if isinstance(df.columns, pd.MultiIndex):
        if ticker not in df.columns.get_level_values(0):
            return None
        frame = df[ticker].dropna(how="all")
    else:
        # Single-ticker response: columns are flat
        frame = df.dropna(how="all")
    if frame.empty:
        return None
    return frame


# SQLite upsert via INSERT ... ON CONFLICT. Module-level so the statement is
# compiled once, and executed as ONE executemany per stock (see _upsert_one_stock).
_UPSERT_STMT = text(
    """
    INSERT INTO ohlcv_daily (stock_id, date, open, high, low, close, volume)
    VALUES (:stock_id, :date, :open, :high, :low, :close, :volume)
    ON CONFLICT(stock_id, date) DO UPDATE SET
        open = excluded.open,
        high = excluded.high,
        low = excluded.low,
        close = excluded.close,
        volume = excluded.volume
    """
)


def _upsert_one_stock(db: Session, stock: Stock, frame: pd.DataFrame) -> tuple[int, int]:
    """Upsert OHLCV rows for one stock. Returns (inserted, updated).

    For LSE-listed stocks where yfinance reports currency='GBp' (or 'GBX'),
    O/H/L/C are scaled pence->pounds before INSERT so the table is uniformly
    in pounds. The scaling decision + fail-closed contract live in
    `app.services.currency_units` (single owner of the pence/pounds logic).
    """
    inserted = 0
    updated = 0
    # Resolve the pence/pounds scaling decision. Non-LSE tickers skip the
    # metadata HTTP call entirely; a failed lookup on a .L ticker aborts this
    # stock's upsert (fail CLOSED — see currency_units.native_currency_for_scaling).
    native_currency, currency_ok = currency_units.native_currency_for_scaling(stock.ticker)
    if not currency_ok:
        # Raised, not returned: see CurrencyGateSkipped. The caller must be
        # able to tell "wrote nothing because it could not" apart from "wrote
        # nothing because there was nothing to write".
        raise CurrencyGateSkipped(
            f"{stock.ticker}: currency lookup failed (pence/pounds ambiguity) — "
            "nothing written this cycle, will retry next fetch"
        )
    # The latest date in the frame. yfinance routinely returns the most
    # recent bar with O/H/L populated but Close=NaN — the session hasn't
    # "settled" yet at the data provider (very common for Asian markets
    # like TSE `.T` when we fetch in European evening hours = next-day
    # JST). That specific shape is EXPECTED, not data corruption: we
    # still skip the row (a NaN close would wreck the chart) but log it
    # at DEBUG so it doesn't flood the WARNING-level platform-health
    # stream. A corrupt bar anywhere ELSE in the history, or one with
    # multiple bad fields, stays a WARNING because it's actionable.
    try:
        _latest_date = max(
            (ts.date() if isinstance(ts, pd.Timestamp) else ts)
            for ts in frame.index
        )
    except (ValueError, TypeError):
        _latest_date = None
    # Skip writing a bar dated TODAY while the market is still open:
    # yfinance returns the in-progress session as a "today" bar whose
    # close is the CURRENT intraday price, not a settled session close.
    # Persisting it pollutes every close-to-close consumer — the EOD
    # movers snapshot reported SOXS/SOXL/OKLO day-changes off an
    # intraday value instead of yesterday's real close. The daily table
    # must hold SETTLED closes only; intraday display is the live-quote
    # service's job. After the close the EOD scan writes the real bar.
    # Computed once (market-open state doesn't change mid-loop).
    _skip_today = False
    try:
        from datetime import UTC as _UTC
        from datetime import datetime as _dt

        from app.services.live_quote_service import _is_market_open
        if _is_market_open(stock.ticker):
            _skip_today = True
            _today_utc = _dt.now(_UTC).date()
    except Exception:  # noqa: BLE001 — never block ingestion on this guard
        _skip_today = False

    rows: list[dict] = []
    for ts, row in frame.iterrows():
        d = ts.date() if isinstance(ts, pd.Timestamp) else ts
        # Intraday "today" bar while market open → skip (see above).
        if _skip_today and d >= _today_utc:
            logger.debug(
                f"[ohlcv] skip today's unsettled bar {stock.ticker} {d} "
                f"(market open — intraday snapshot, not a session close)"
            )
            continue
        # Scale pence->pounds for LSE before INSERT. Pass-through for everything else.
        open_v = currency_units.scale_minor_to_major(native_currency, float(row["Open"]))
        high_v = currency_units.scale_minor_to_major(native_currency, float(row["High"]))
        low_v = currency_units.scale_minor_to_major(native_currency, float(row["Low"]))
        close_v = currency_units.scale_minor_to_major(native_currency, float(row["Close"]))
        bad_open = _is_bad_price(open_v)
        bad_high = _is_bad_price(high_v)
        bad_low = _is_bad_price(low_v)
        bad_close = _is_bad_price(close_v)
        if bad_open or bad_high or bad_low or bad_close:
            # Expected, benign shape: the LATEST bar, where ONLY the
            # close is bad (O/H/L are valid). This is yfinance's
            # unsettled-last-bar artifact — skip quietly at DEBUG.
            is_unsettled_last_bar = (
                d == _latest_date
                and bad_close
                and not (bad_open or bad_high or bad_low)
            )
            msg = (
                f"[ohlcv] skip corrupt bar {stock.ticker} {d}: "
                f"O={open_v} H={high_v} L={low_v} C={close_v}"
            )
            if is_unsettled_last_bar:
                logger.debug(f"{msg} (last bar, close not settled)")
            else:
                logger.warning(msg)
            continue
        rows.append(
            {
                "stock_id": stock.id,
                "date": d,
                "open": open_v,
                "high": high_v,
                "low": low_v,
                "close": close_v,
                "volume": int(row["Volume"]) if not pd.isna(row["Volume"]) else 0,
            },
        )
    # Split guard: if the earliest incoming bar overlaps a stored bar on a
    # different price basis, abort BEFORE writing anything — the caller
    # re-downloads the full history instead of splicing two scales.
    rows.sort(key=lambda r: r["date"])
    _check_price_basis(db, stock, rows)
    # One executemany per stock instead of one execute per bar: a 10y backfill
    # is ~2520 bars/stock — the per-row roundtrips dominated backfill wall-time.
    if rows:
        db.execute(_UPSERT_STMT, rows)
        # Approximation: count as "inserted" — for analytics not strictly accurate.
        inserted = len(rows)
    return inserted, updated


def fetch_and_upsert(
    db: Session, stocks: list[Stock], *,
    period: str | None = "1mo",
    start: date | None = None,
) -> FetchResult:
    """Fetch OHLCV for the given stocks via yfinance and upsert into ohlcv_daily.

    Pass EITHER `period` (e.g. "1mo", "10y") OR `start` (a date) — not both.
    `start=` is the smart-incremental path used by the scan loop: pulls only
    the bars from `start` (inclusive) to today. Drastically cheaper than
    `period="1mo"` when most stocks already have a recent bar (e.g. on
    consecutive scans the same day, `start = today - 1` returns ~1 bar
    per stock instead of ~22).

    `period` is kept for the backfill path (period="10y") and any caller
    that doesn't have a per-stock latest-date map handy (e.g. the cron
    job or one-off scripts).

    Resilience: if the yfinance circuit breaker is OPEN we skip the
    download entirely and return an empty result — the scan will retry
    on the next scheduled tick, by which time the breaker should have
    closed. We previously had a Stooq fallback here, but Stooq
    introduced an API-key requirement (May 2026) that broke the CSV
    endpoint, and no free-tier alternative we evaluated (Polygon 5/min,
    Tiingo 1000/day, Finnhub /stock/candle behind paywall) can service
    a batch of ~1100 tickers in reasonable time. Skipping the run is
    cheaper than serving stale/wrong data via a degraded source.
    """
    from app.services import yfinance_health

    if not stocks:
        return FetchResult()
    tickers = [s.ticker for s in stocks]

    if yfinance_health.is_open(yfinance_health.LANE_OHLCV):
        logger.info(
            f"[ohlcv] yfinance breaker OPEN — skipping batch of {len(tickers)} tickers; "
            "will retry next cycle"
        )
        return FetchResult(stocks_failed=len(stocks), failed_tickers=tickers[:])

    # Build the kwargs for yfinance: prefer `start=` when provided
    # (smart-incremental); otherwise fall back to `period=`.
    yf_kwargs: dict[str, object] = (
        {"start": start.isoformat()} if start is not None else {"period": period or "1mo"}
    )
    label = f"start={start.isoformat()}" if start is not None else f"period={period}"
    logger.info(f"[ohlcv] fetching {len(tickers)} tickers via yfinance, {label}")
    try:
        df = _yf_download(tickers, **yf_kwargs)
    except Exception as e:  # noqa: BLE001
        # Feed the Salute per-source counters on BATCH-wide failures too —
        # previously only per-ticker misses were counted, so the yfinance.ohlcv
        # row froze exactly during real outages. (The breaker-open early-return
        # above stays metrics-silent by design: the breaker has its own card,
        # and counting skipped batches would poison the success rate.)
        from app.services import data_source_metrics
        data_source_metrics.record_failure(
            "yfinance", "ohlcv",
            reason=f"yf.download batch failed: {e}"[:200],
            count=len(stocks),
        )
        if yfinance_health.is_rate_limit_error(e):
            yfinance_health.record_failure(f"yf.download: {e}", lane=yfinance_health.LANE_OHLCV)
            logger.warning(
                "[ohlcv] yfinance.download rate-limited — breaker tripped; "
                "skipping batch (no fallback available)"
            )
            return FetchResult(stocks_failed=len(stocks), failed_tickers=tickers[:])
        logger.error(f"[ohlcv] yfinance.download crashed: {e}")
        return FetchResult(stocks_failed=len(stocks), failed_tickers=tickers[:])

    result = FetchResult(failed_tickers=[])
    for stock in stocks:
        frame = _extract_ticker_frame(df, stock.ticker)
        if frame is None:
            logger.warning(f"[ohlcv] no data for {stock.ticker}")
            # Dead-ticker quarantine bookkeeping: consecutive all-empty fetches.
            # Persisted by the caller's per-chunk commit.
            stock.ohlcv_nodata_streak = (stock.ohlcv_nodata_streak or 0) + 1
            stock.ohlcv_last_nodata_at = date.today()
            result.stocks_failed += 1
            result.failed_tickers.append(stock.ticker)
            continue
        # SAVEPOINT per stock. On POSTGRES a failed statement poisons the whole
        # transaction: every later command returns InFailedSqlTransaction until
        # a rollback. So a single bad ticker used to take down the ENTIRE rest
        # of the chunk while this loop happily logged one error per stock and
        # carried on — which is exactly how ~21 NYSE Arca ETFs (SPY, QQQ, XLF,
        # XLE, XBI, SOXX…) silently stopped updating on 17 July 2026: one
        # price-basis mismatch aborted the transaction and the ~10 tickers
        # behind it in the same batch were never written.
        #
        # SQLite has no such aborted state, so this was invisible until the
        # M7-P4 Postgres cutover. begin_nested() scopes each stock's writes to
        # a savepoint: a failure rolls back only that stock and leaves the
        # transaction usable for the rest of the batch.
        try:
            with db.begin_nested():
                inserted, updated = _upsert_one_stock(db, stock, frame)
            # "Got a frame" is NOT the same as "still trading", and treating
            # the two as equal is how four symbols rotted unnoticed. Measured
            # on 2026-08-26: SATS, NUVL, CPRX and EA had no new bar for 16 to
            # 40 days while sitting at streak 0, so they never reached the
            # quarantine threshold and were re-fetched forever — and nothing
            # anywhere reported that their data had stopped moving. yfinance
            # can answer a request for a halted or delisted symbol with the
            # history it still holds, and that stale frame reset the very
            # counter meant to notice the symbol had died.
            #
            # Aliveness is judged on the frame's NEWEST BAR, not on its
            # existence and not on rows written: a stock that is fully up to
            # date legitimately writes nothing, and using `inserted or updated`
            # would have quarantined the healthy majority.
            if _frame_is_fresh(frame):
                stock.ohlcv_nodata_streak = 0  # recent data → alive
            else:
                stock.ohlcv_nodata_streak = (stock.ohlcv_nodata_streak or 0) + 1
                stock.ohlcv_last_nodata_at = date.today()
            result.rows_inserted += inserted
            result.rows_updated += updated
            result.stocks_succeeded += 1
        except CurrencyGateSkipped as e:
            # Counted as a FAILURE and the streak is deliberately left alone:
            # the raise skips the reset above, so a run of these accumulates
            # toward quarantine instead of masquerading as a healthy no-op.
            # warning, not exception: this is an expected transient, and a
            # traceback per LSE ticker would bury the real errors.
            logger.warning(f"[ohlcv] {e}")
            result.stocks_failed += 1
            result.failed_tickers.append(stock.ticker)
        except PriceBasisMismatch as e:
            logger.warning(f"[ohlcv] price-basis mismatch (split?): {e} — rebasing full history")
            try:
                with db.begin_nested():
                    ins = _rebase_full_history(db, stock)
                result.rows_inserted += ins
                result.stocks_succeeded += 1
                result.stocks_rebased += 1
            except Exception as re_err:  # noqa: BLE001
                logger.exception(f"[ohlcv] rebase failed for {stock.ticker}: {re_err}")
                result.stocks_failed += 1
                result.failed_tickers.append(stock.ticker)
        except Exception as e:  # noqa: BLE001
            logger.exception(f"[ohlcv] upsert failed for {stock.ticker}: {e}")
            result.stocks_failed += 1
            result.failed_tickers.append(stock.ticker)

    if result.stocks_succeeded > 0:
        yfinance_health.record_success(yfinance_health.LANE_OHLCV)

    # Record per-source metrics for the health dashboard. ONE batch verdict
    # (ok / partial / failed) instead of success-then-failure calls, so the
    # Salute classifier reads a partial batch as "degraded" — not whichever
    # of the two records happened to land last.
    from app.services import data_source_metrics
    data_source_metrics.record_batch(
        "yfinance", "ohlcv",
        succeeded=result.stocks_succeeded,
        failed=result.stocks_failed,
        reason=(
            f"{result.stocks_failed} tickers without data (e.g. {(result.failed_tickers or [])[:3]})"
            if result.stocks_failed > 0 else ""
        ),
    )

    logger.info(
        f"[ohlcv] result: succeeded={result.stocks_succeeded} "
        f"failed={result.stocks_failed} rows={result.rows_inserted}"
    )
    return result


def _rebase_full_history(db: Session, stock: Stock) -> int:
    """Wipe + re-download one stock's full history on the NEW price basis.

    Called when a split is detected: every bar Yahoo now serves is adjusted to
    the post-split scale, so the only consistent repair is a clean 10y refetch.
    Delete and re-insert happen in the CALLER's transaction — if the refetch or
    upsert fails, the caller's rollback restores the old bars (never destroys
    data it can't replace). Returns rows inserted.
    """
    df = _yf_download([stock.ticker], period="10y")
    frame = _extract_ticker_frame(df, stock.ticker)
    if frame is None:
        raise RuntimeError(f"rebase fetch returned no data for {stock.ticker}")
    db.execute(
        text("DELETE FROM ohlcv_daily WHERE stock_id = :sid"), {"sid": stock.id}
    )
    # After the delete there is no stored overlap bar, so the basis check
    # inside _upsert_one_stock is a no-op — no recursion risk.
    inserted, _ = _upsert_one_stock(db, stock, frame)
    logger.info(
        f"[ohlcv] rebased {stock.ticker}: full history re-downloaded "
        f"({inserted} bars on the new price basis)"
    )
    # FA-069: the series is on the new basis and this stock's alerts still carry
    # trigger prices from the old one. Nothing corrects them (repair_price_basis,
    # THE ALERTS); saying how many is what stops the next rebase leaving the same
    # residue in silence — APH and MNST were rebased here, and nobody knew their
    # alerts read twice their price.
    residue = find_alerts_off_basis(db, [stock.id]).off
    if residue:
        logger.warning(
            f"[ohlcv] rebased {stock.ticker}: {len(residue)} alert restano sul prezzo "
            f"della base vecchia (FA-069) — li elenca "
            f"`python -m app.scripts.repair_price_basis --ticker {stock.ticker}`"
        )
    return inserted


# --- Dead-ticker quarantine -------------------------------------------------
# A delisted/renamed symbol never gets bars, so it lands in the backfill group
# of EVERY scan and re-attempts a full 10y download forever — polluting logs
# and the Salute failure counters (e.g. VSCO "possibly delisted"). After
# QUARANTINE_STREAK consecutive all-empty fetches the stock is skipped by the
# scan fetch plans, with a re-probe every REPROBE_DAYS in case the symbol
# comes back (IPO re-listing, yfinance hiccup, exchange migration).
QUARANTINE_STREAK = 3
REPROBE_DAYS = 7


def split_quarantined(
    stocks: list[Stock], today: date | None = None
) -> tuple[list[Stock], list[Stock]]:
    """Partition `stocks` into (fetchable, quarantined) per the rule above."""
    today = today or date.today()
    fetchable: list[Stock] = []
    quarantined: list[Stock] = []
    for s in stocks:
        streak = s.ohlcv_nodata_streak or 0
        last = s.ohlcv_last_nodata_at
        if (
            streak >= QUARANTINE_STREAK
            and last is not None
            and (today - last).days < REPROBE_DAYS
        ):
            quarantined.append(s)
        else:
            fetchable.append(s)
    return fetchable, quarantined


def not_quarantined_clause(today: date | None = None):
    """SQL form of `split_quarantined`, for callers that select tickers in the
    database instead of filtering Stock objects in Python.

    The quarantine used to be OHLCV-only knowledge, which meant it stopped the
    10y downloads and nothing else. Measured on 2026-08-26, five genuinely dead
    symbols (BK, CTRA, APLS, TERN, VSCO — streaks of 129 to 262) were still
    being asked for by the live-quote universe sweep every half hour, because
    that sweep selects on `visible_country_clause()` alone. Roughly 2,200
    "possibly delisted" log lines in 48 hours came from there, not from the
    fetch plan the quarantine was guarding.

    Kept next to `split_quarantined` and covered by a test that asserts the two
    agree on the same rows: two copies of a rule in two languages is exactly
    the shape that drifts.
    """
    today = today or date.today()
    # quarantined iff streak >= N AND last is not null AND (today-last) < REPROBE
    # so NOT quarantined is the negation, term by term.
    cutoff = today - timedelta(days=REPROBE_DAYS)
    return or_(
        Stock.ohlcv_nodata_streak < QUARANTINE_STREAK,
        Stock.ohlcv_last_nodata_at.is_(None),
        Stock.ohlcv_last_nodata_at <= cutoff,
    )


def series_is_stalled(nodata_streak: int | None) -> bool:
    """La serie prezzi di questo titolo NON avanza piu'.

    ⚠️ NON e' la stessa domanda di `split_quarantined` / `not_quarantined_clause`,
    e confonderle costa. Quelle rispondono a «vale la pena ritentare il download
    adesso?», quindi portano anche il termine su REPROBE_DAYS: un titolo in
    attesa di ri-sondaggio ne esce come NON-in-quarantena pur essendo morto.
    Chi deve sapere se la serie avanza — il percorso di lettura degli alert, la
    scansione — otterrebbe una risposta che si inverte ogni sette giorni a dati
    fermi.

    Qui conta solo lo streak, cioe' quante volte di fila la fonte non ha dato
    barre nuove. Misurato in produzione il 2026-09-14: il predicato seleziona
    ESATTAMENTE i 12 titoli su 1.010 la cui ultima barra ha piu' di dieci
    giorni — zero falsi positivi, zero falsi negativi.
    """
    return (nodata_streak or 0) >= QUARANTINE_STREAK


def series_stalled_clause():
    """La forma SQL di `series_is_stalled`, per chi seleziona nel database.

    Tenuta accanto al suo gemello in Python e coperta da un test che pretende
    che i due concordino sulle stesse righe: due copie della stessa regola in
    due linguaggi sono esattamente la forma che diverge — la nota che
    `not_quarantined_clause` porta gia', per lo stesso motivo.
    """
    return func.coalesce(Stock.ohlcv_nodata_streak, 0) >= QUARANTINE_STREAK


def latest_ohlcv_date(db: Session, stock_id: int) -> Any | None:
    """Return the most recent date for which we have ohlcv_daily data, or None."""
    row = (
        db.query(OhlcvDaily.date)
        .filter(OhlcvDaily.stock_id == stock_id)
        .order_by(OhlcvDaily.date.desc())
        .limit(1)
        .one_or_none()
    )
    return row[0] if row else None


def latest_ohlcv_dates_bulk(
    db: Session, stock_ids: list[int]
) -> dict[int, Any]:
    """Return {stock_id: most_recent_date} for the given stock_ids.

    Bulk variant of `latest_ohlcv_date` — one GROUP BY scan instead of N
    indexed lookups. Stocks with no rows are absent from the result dict
    (the caller should treat that as "needs full backfill").

    Used by the manual-scan endpoint to decide 10y backfill vs 1mo
    incremental for every chunk upfront, replacing the per-chunk loop
    that issued one SELECT per stock × chunk-size.
    """
    if not stock_ids:
        return {}
    from sqlalchemy import func

    rows = (
        db.query(OhlcvDaily.stock_id, func.max(OhlcvDaily.date))
        .filter(OhlcvDaily.stock_id.in_(stock_ids))
        .group_by(OhlcvDaily.stock_id)
        .all()
    )
    return {sid: d for sid, d in rows}
