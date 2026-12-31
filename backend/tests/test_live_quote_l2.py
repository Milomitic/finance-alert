"""L2 quote snapshots + the batch deadline / warm-fallback ladder.

Both exist because of the 2026-07-23 incident: under Yahoo rate-limiting,
live-quote requests took 43-50 SECONDS, saturated the sync threadpool and got
the pod liveness-killed. An unbounded wait is not a slow response — it is an
outage. These tests pin the two properties that prevent a repeat: a request
never blocks indefinitely, and there is always something to serve.
"""
import importlib
import time
from datetime import date, timedelta

import pytest
from sqlalchemy import event

from app.models import OhlcvDaily, Stock
from app.services import live_quote_l2, live_quote_service, yfinance_health
from app.services.live_quote_service import LiveQuote


def setup_function() -> None:
    live_quote_service.clear_cache()
    live_quote_l2.reset()
    yfinance_health.reset()


def test_l2_roundtrip_persists_and_reloads(db) -> None:
    """mark_dirty → flush → load_all survives the process boundary."""
    q = LiveQuote(
        ticker="AAPL", price=200.0, prev_close=190.0, currency="USD",
        market_state="OPEN", fetched_at=time.time(), as_of_date="2026-07-23",
    )
    live_quote_l2.mark_dirty("AAPL", live_quote_service._quote_to_l2_payload(q))
    assert live_quote_l2.pending() == 1

    assert live_quote_l2.flush(db) == 1
    assert live_quote_l2.pending() == 0        # drained

    loaded = live_quote_l2.load_all(db)
    assert loaded["AAPL"]["price"] == 200.0
    assert loaded["AAPL"]["prev_close"] == 190.0


def test_l2_flush_is_idempotent_upsert(db) -> None:
    """Re-flushing the same ticker updates the row, never duplicates it."""
    for price in (100.0, 111.0):
        live_quote_l2.mark_dirty("MSFT", {"price": price, "prev_close": 99.0})
        live_quote_l2.flush(db)
    loaded = live_quote_l2.load_all(db)
    assert loaded["MSFT"]["price"] == 111.0    # last write wins, single row


def test_restored_snapshot_is_flagged_stale_not_open() -> None:
    """A restored price must NEVER claim to be live — that is the only way
    this cache could actually mislead someone."""
    q = live_quote_service._quote_from_l2_payload(
        "AAPL", {"price": 210.0, "prev_close": 200.0, "fetched_at": 1.0}
    )
    assert q.market_state == "STALE"
    assert q.price == 210.0
    assert q.change_abs == pytest.approx(10.0)
    assert q.change_pct == pytest.approx(5.0)


def test_open_breaker_serves_warm_without_fanning_out(monkeypatch) -> None:
    """With the quotes lane open we must not spin up workers just to have each
    one bail — and we must still return a usable price."""
    live_quote_service._LAST_LIVE["AAPL"] = LiveQuote(
        ticker="AAPL", price=123.0, market_state="OPEN", fetched_at=time.time()
    )
    for _ in range(yfinance_health.N_FAILURES):
        yfinance_health.record_failure("429", lane=yfinance_health.LANE_QUOTES)

    def boom(*_a, **_k):
        raise AssertionError("no fetch may be attempted while the breaker is open")
    monkeypatch.setattr(live_quote_service, "get_quote", boom)

    out = live_quote_service.get_quotes_batch(["AAPL"])
    assert out["AAPL"].price == 123.0


def test_batch_deadline_serves_warm_instead_of_blocking(monkeypatch) -> None:
    """THE regression test for the 50-second request. A straggler must not
    hold the batch: past the deadline we serve what we have."""
    live_quote_service._LAST_LIVE["SLOW"] = LiveQuote(
        ticker="SLOW", price=50.0, market_state="OPEN", fetched_at=time.time()
    )

    def slow(_t, **_k):
        time.sleep(1.5)
        return LiveQuote(ticker="SLOW", price=999.0, market_state="OPEN")
    monkeypatch.setattr(live_quote_service, "get_quote", slow)

    t0 = time.perf_counter()
    out = live_quote_service.get_quotes_batch(["SLOW"], deadline_seconds=0.05)
    elapsed = time.perf_counter() - t0

    assert elapsed < 1.0                 # did NOT wait for the slow fetch
    assert out["SLOW"].price == 50.0     # served the last good quote instead


def test_warm_ladder_falls_through_to_l2_snapshot() -> None:
    """With no live cache at all — the state right after a restart — the
    persisted snapshot is what makes the first page load instant."""
    live_quote_service._L2_SNAPSHOT["NVDA"] = {"price": 777.0, "prev_close": 700.0}
    q = live_quote_service._warm_or_eod("NVDA")
    assert q.price == 777.0
    assert q.market_state == "STALE"


# ─── Single-flight ──────────────────────────────────────────────────────────
# N concurrent callers missing the 10s TTL for the SAME symbol used to start N
# upstream requests each. The dashboard polls several cards, the batch path
# fans out 8 workers, and a cold cache after a restart makes them all miss at
# once — duplicate load that is also what pushes Yahoo into the 429s that open
# the quotes breaker.

def test_concurrent_callers_share_one_upstream_fetch() -> None:
    """THE point of single-flight: ten callers, one fetch."""
    import threading

    calls = []
    barrier = threading.Barrier(10)

    def slow_fetch(t, **_k):
        calls.append(t)
        time.sleep(0.25)          # long enough for the others to pile up
        return LiveQuote(ticker=t, price=42.0, market_state="OPEN",
                         fetched_at=time.time())

    live_quote_service._fetch_fresh = slow_fetch  # type: ignore[assignment]
    try:
        results = []

        def worker():
            barrier.wait()        # all ten arrive together
            results.append(live_quote_service.get_quote("AAPL"))

        threads = [threading.Thread(target=worker) for _ in range(10)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=10)

        assert len(calls) == 1, f"{len(calls)} upstream fetches for one ticker"
        assert len(results) == 10
        assert all(r.price == 42.0 for r in results), "followers got the leader's quote"
    finally:
        importlib.reload(live_quote_service)


def test_a_failing_leader_does_not_wedge_the_followers() -> None:
    """If the leader raises, its in-flight slot must still be released —
    otherwise one exception blocks every later caller for that ticker until
    the wait times out."""
    def boom(_t, **_k):
        raise RuntimeError("upstream exploded")

    live_quote_service._fetch_fresh = boom  # type: ignore[assignment]
    try:
        try:
            live_quote_service.get_quote("AAPL")
        except RuntimeError:
            pass
        assert "AAPL" not in live_quote_service._INFLIGHT, "slot leaked"
    finally:
        importlib.reload(live_quote_service)


def test_different_tickers_are_not_serialised() -> None:
    """Single-flight is PER TICKER. Coalescing across symbols would turn the
    batch path back into a serial loop, which is the thing the thread pool
    exists to avoid."""
    import threading

    started = threading.Semaphore(0)
    release = threading.Event()

    def blocking_fetch(t, **_k):
        started.release()
        release.wait(timeout=5)
        return LiveQuote(ticker=t, price=1.0, market_state="OPEN", fetched_at=time.time())

    live_quote_service._fetch_fresh = blocking_fetch  # type: ignore[assignment]
    try:
        for tk in ("AAPL", "MSFT"):
            threading.Thread(target=live_quote_service.get_quote, args=(tk,)).start()
        # Both must get INTO the fetch; if they were serialised only one would.
        assert started.acquire(timeout=3)
        assert started.acquire(timeout=3), "the second ticker was blocked by the first"
    finally:
        release.set()
        time.sleep(0.1)
        importlib.reload(live_quote_service)


def test_a_follower_never_waits_past_the_callers_deadline():
    """The inversion that made the dashboard's index panel permanently empty.

    Single-flight shipped with a fixed 8s follower wait while the batch path
    gives up at 6s, so a follower could not possibly contribute: the batch
    abandoned it two seconds before it would have stopped waiting. Whenever an
    upstream fetch outlasts the poll interval — 43-50s measured under Yahoo
    rate-limiting against a 15s dashboard poll — every later poll became a
    follower and the panel never filled."""
    import threading
    import time as _time

    live_quote_service.clear_cache()
    # Seed the warm rung the follower will land on. Without it the ladder walks
    # all the way down to the EOD fallback, which queries `stocks` — and this
    # test asks for no `db` fixture, so it only passed locally because a stray
    # database happened to be lying around. In CI it raised "no such table",
    # failed the backend gate, and blocked the image build: the assertion is
    # about the WAIT, so reaching the database at all was never intended.
    live_quote_service._LAST_LIVE["AAPL"] = LiveQuote(
        ticker="AAPL", price=99.0, prev_close=98.0, currency="USD",
        market_state="OPEN", fetched_at=0.0, as_of_date="2026-08-03",
    )
    started = threading.Event()
    release = threading.Event()

    def slow_fetch(ticker, **kw):
        started.set()
        release.wait(10.0)        # held open until the assertion is made
        return LiveQuote(ticker=ticker, price=1.0, prev_close=1.0,
                         currency="USD", market_state="OPEN",
                         fetched_at=_time.time(), as_of_date="2026-08-03")

    original = live_quote_service._fetch_fresh
    live_quote_service._fetch_fresh = slow_fetch
    leader = threading.Thread(
        target=lambda: live_quote_service.get_quote("AAPL"), daemon=True
    )
    try:
        leader.start()
        assert started.wait(2.0), "leader did not start"

        t0 = _time.time()
        served = live_quote_service.get_quote("AAPL", wait_budget=0.3)
        waited = _time.time() - t0
    finally:
        # Let the leader finish and JOIN it before restoring the seam. Leaving
        # it in flight lets it write its price into the cache midway through
        # the next test — the pollution is timing-dependent, so it shows up as
        # a failure that vanishes when the test is run alone.
        release.set()
        leader.join(timeout=5.0)
        live_quote_service._fetch_fresh = original
        live_quote_service.clear_cache()

    assert waited < 2.0, (
        f"follower waited {waited:.1f}s despite a 0.3s budget — it would be "
        "abandoned by its caller before ever returning"
    )
    # And it came back with the warm price rather than nothing: giving up on
    # the leader is only useful if the caller still gets an answer.
    assert served.price == 99.0


def test_without_a_budget_the_follower_keeps_the_generous_default():
    """Single-quote callers have no deadline, so coalescing should still buy
    them the leader's result rather than a stale one."""
    live_quote_service.clear_cache()
    original = live_quote_service._fetch_fresh
    live_quote_service._fetch_fresh = lambda ticker, **kw: LiveQuote(
        ticker=ticker, price=42.0, prev_close=40.0, currency="USD",
        market_state="OPEN", fetched_at=time.time(), as_of_date="2026-08-03")
    try:
        assert live_quote_service.get_quote("AAPL").price == 42.0
    finally:
        live_quote_service._fetch_fresh = original


# ── FA-225: una quotazione salvata piu' vecchia della barra non si serve ────


def _titolo_con_barra(db, ticker: str, giorno: date, chiusura: float) -> None:
    s = Stock(ticker=ticker, exchange="NASDAQ", name=ticker)
    db.add(s)
    db.flush()
    for d, c in ((giorno - timedelta(days=1), chiusura - 1), (giorno, chiusura)):
        db.add(OhlcvDaily(stock_id=s.id, date=d, open=c, high=c, low=c, close=c, volume=1000))
    db.commit()


def _salva(ticker: str, giorno: date) -> None:
    live_quote_service._L2_SNAPSHOT[ticker] = {
        "price": 10.0, "prev_close": 9.0, "as_of_date": giorno.isoformat(),
    }


def test_salvata_piu_vecchia_della_barra_cede_alla_barra(db) -> None:
    ieri = date.today() - timedelta(days=1)
    _titolo_con_barra(db, "VECC", ieri, 50.0)
    _salva("VECC", ieri - timedelta(days=8))
    q = live_quote_service._warm_or_eod("VECC")
    assert (q.price, q.as_of_date) == (50.0, ieri.isoformat())


def test_vale_anche_per_le_copie_in_memoria(db) -> None:
    ieri = date.today() - timedelta(days=1)
    _titolo_con_barra(db, "MEMO", ieri, 50.0)
    vecchia = LiveQuote(ticker="MEMO", price=10.0, as_of_date=(ieri - timedelta(days=8)).isoformat())
    live_quote_service._CACHE["MEMO"] = vecchia
    live_quote_service._LAST_LIVE["MEMO"] = vecchia
    assert live_quote_service._warm_or_eod("MEMO").price == 50.0


@pytest.mark.parametrize("scarto", [0, 1], ids=["della stessa seduta", "piu' recente"])
def test_salvata_non_piu_vecchia_resta(db, scarto) -> None:
    barra = date.today() - timedelta(days=2)
    _titolo_con_barra(db, "FRES", barra, 50.0)
    _salva("FRES", barra + timedelta(days=scarto))
    assert live_quote_service._warm_or_eod("FRES").price == 10.0


def test_senza_barre_o_fuori_catalogo_resta_la_salvata(db) -> None:
    db.add(Stock(ticker="NOBR", exchange="NASDAQ", name="NOBR"))
    db.commit()
    for t in ("NOBR", "^FUORI"):
        _salva(t, date.today() - timedelta(days=30))
        assert live_quote_service._warm_or_eod(t).price == 10.0


def test_un_giro_di_quotazioni_legge_le_barre_una_volta_sola(db) -> None:
    """Il percorso e' quello che non deve mai bloccare: con un titolo alla volta
    erano centinaia di letture, in serie e fuori dalla scadenza."""
    # Tre giorni fa: a New York «oggi» puo' essere ancora ieri, e la seduta
    # di oggi non si controlla.
    ieri = date.today() - timedelta(days=3)
    for t in ("AAA", "BBB", "CCC"):
        _titolo_con_barra(db, t, ieri, 50.0)
        _salva(t, ieri)
    lette: list[str] = []

    def annota(conn, cursor, statement, *_a):
        lette.append(statement)

    event.listen(db.get_bind(), "before_cursor_execute", annota)
    try:
        for t in ("AAA", "BBB", "CCC", "NONC", "AAA"):
            if t == "NONC":
                _salva(t, ieri)
            assert live_quote_service._warm_or_eod(t).price == 10.0
    finally:
        event.remove(db.get_bind(), "before_cursor_execute", annota)
    assert len(lette) == 1


@pytest.mark.parametrize(("eta", "stato"), [(30, "OPEN"), (600, "STALE")], ids=["recente", "di dieci minuti fa"])
def test_una_copia_non_resta_dal_vivo_per_sempre(db, eta, stato) -> None:
    """Con Yahoo giu' la copia in memoria restava «OPEN», e a schermo «LIVE»."""
    live_quote_service._CACHE["COPIA"] = LiveQuote(
        ticker="COPIA", price=10.0, market_state="OPEN", fetched_at=time.time() - eta,
        as_of_date=date.today().isoformat(),
    )
    q = live_quote_service._warm_or_eod("COPIA")
    assert (q.price, q.market_state) == (10.0, stato)
