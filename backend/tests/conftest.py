"""Pytest fixtures: isolated in-memory DB per test + setup ambiente test.

Quattro cose succedono globalmente prima di ogni test (le prime due storiche,
le ultime due dal fix B4-2 sui test flaky):

1. `_ensure_secret_key` (autouse) garantisce che `settings.secret_key` sia
   non-vuoto. Il `.env` di sviluppo non lo definisce; senza questa fixture
   `app.core.security._serializer()` lancia `RuntimeError("SECRET_KEY is
   not configured")` rompendo i test di auth/security che girano
   `create_session_token`.

2. La fixture `db` non solo crea un engine SQLite in-memory isolato per
   ogni test (come prima), ma _monkeypatcha_ `app.core.db.SessionLocal`
   per puntare allo stesso engine. Questo serve quando un test fa girare
   il lifespan di FastAPI (`with TestClient(app) as c:`): il lifespan
   chiama `_cleanup_orphan_scans()` che apre `SessionLocal()` direttamente
   (non via `Depends(get_db)`). Senza il monkeypatch, `SessionLocal` punta
   al DB di produzione (`./data/app.db`) che nel cwd di test non esiste,
   producendo `OperationalError: no such table: scan_runs`.

3. `_reset_yfinance_breaker` (autouse) azzera lo stato del circuit breaker
   yfinance PRIMA e DOPO ogni test. Il breaker è process-global: un test che
   registrava 5 failure (reali o simulate) lo apriva per tutti i test
   successivi — `fetch_and_upsert` / `_fetch_fresh` vedevano `is_open()` e
   saltavano il lavoro, facendo fallire test che in isolamento passavano.
   Questa era la radice dei 6 flaky storici (test_ohlcv_service ×5 +
   test_nasdaq_analyst_fallback).

4. `_no_real_network` (autouse) rende IMPOSSIBILE l'I/O di rete reale nei
   test: patcha i punti d'ingresso upstream (yfinance.download / yfinance.
   Ticker, l'HTTPAdapter di requests, i transport HTTP di httpx, urllib.
   request.urlopen) con una funzione che alza AssertionError. I test che
   mockano più in alto (seam di servizio, `yfinance.Ticker` custom, ecc.)
   non arrivano mai alla guardia; un test che dimentica il mock fallisce
   subito con un messaggio chiaro invece di dipendere dalla rete (lento,
   flaky, e avvelenava il breaker condiviso). NB: il TestClient di
   starlette usa un transport in-process proprio, NON httpx.HTTPTransport,
   quindi i test API non sono toccati.

5. Il motore GLOBALE nasce su un database vuoto in memoria (2026-09-28).
   Il punto 2 copre solo i test che chiedono la fixture `db`; un test che non
   la chiede e passa per `SessionLocal` — `stock_news_service.clear_cache()`,
   ogni scrittura in cache L2 — usava `./data/app.db`, cioe' in locale IL
   DATABASE DI SVILUPPO: la suite ne cancellava la cache delle notizie e ci
   lasciava titoli finti («From marketaux fallback» su AAPL). E con `-n auto`
   i worker condividevano quel file, quindi un test leggeva cio' che un altro
   aveva appena scritto: e' il rosso sporadico di
   `test_falls_back_to_finnhub_when_yfinance_empty`. In CI il file non esiste
   e nasce vuoto, quindi il difetto era solo locale — e invisibile li'.
   ⚠️ Non basta sostituire `db_module.SessionLocal`: quaranta moduli lo
   importano per nome al caricamento. Va cambiato l'URL PRIMA di importare
   `app`, e per questo sta qui in cima e non in una fixture.
"""
import os

os.environ["DATABASE_URL"] = "sqlite:///:memory:"

from collections.abc import Iterator  # noqa: E402

import pytest  # noqa: E402
from sqlalchemy import String, create_engine, event  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

import app.models  # noqa: E402, F401
from app.core import db as db_module  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.db import Base  # noqa: E402


@pytest.fixture(autouse=True)
def _ensure_secret_key() -> Iterator[None]:
    """Garantisce un SECRET_KEY valido per tutta la durata del test.

    `_serializer()` rilegge `settings.secret_key` ad ogni chiamata, quindi
    riassegnare l'attributo qui è sufficiente — non serve toccare l'env
    var prima dell'import di `app.core.config`.
    """
    original = settings.secret_key
    if not original:
        settings.secret_key = "test-only-secret-key-do-not-use-in-prod-32+chars"
    try:
        yield
    finally:
        settings.secret_key = original


@pytest.fixture(autouse=True)
def _guardia_yfdata_singleton() -> Iterator[None]:
    """`yfinance.data.YfData` e' un singleton: un `monkeypatch.setattr` su un suo
    metodo fatto sull'ISTANZA lascia li' un attributo che copre le patch sulla
    classe di tutti i test successivi. Fallisce il test che lo lascia, non chi
    lo subisce (guasto della CI del 2026-12-29).

    ⚠️ Il nome conta: pytest istanzia le fixture automatiche in ordine di nome, e
    questa deve nascere prima di `monkeypatch` per smontare DOPO il suo
    annullamento (e quelle che la precedono per nome non devono chiedere
    `monkeypatch`)."""
    yield
    from yfinance.data import SingletonMeta, YfData

    istanza = SingletonMeta._instances.get(YfData)
    if istanza is None:
        return
    lasciati = [n for n in vars(istanza) if callable(getattr(YfData, n, None))]
    for nome in lasciati:
        delattr(istanza, nome)
    assert not lasciati, f"metodi sostituiti sull'istanza di YfData invece che sulla classe: {lasciati}"


@pytest.fixture(autouse=True)
def _clear_process_memos() -> Iterator[None]:
    """Reset process-global in-memory caches between tests. Each test gets a
    fresh in-memory engine, so a module-level memo (e.g. rule_performance's
    forward-return cache) must not leak a prior test's result into the next."""
    from app.ml import ombra
    from app.services import market_stats_service, rule_performance_service, setup_base_rate
    ombra.dimentica()
    rule_performance_service._MEMO.clear()
    market_stats_service._PAYLOAD_MEMO.clear()
    setup_base_rate._MEMO.clear()
    yield
    ombra.dimentica()
    rule_performance_service._MEMO.clear()
    market_stats_service._PAYLOAD_MEMO.clear()
    setup_base_rate._MEMO.clear()


@pytest.fixture(autouse=True)
def _reset_yfinance_breaker() -> Iterator[None]:
    """Stato pulito del breaker yfinance per ogni test (vedi docstring modulo,
    punto 3). `reset()` è l'API dedicata ai test; non tocca il disco (la
    persistenza è già no-op sotto PYTEST_CURRENT_TEST)."""
    from app.services import yfinance_health

    yfinance_health.reset()
    yield
    yfinance_health.reset()


@pytest.fixture(autouse=True)
def _reset_scheduler_metrics() -> Iterator[None]:
    """Stato pulito del singleton scheduler_metrics per ogni test.

    `_INSTANCE._stats` è process-global. `health_rollup.scheduler_jobs_payload`
    lo legge come "stats-only leftovers" (job con storico ma non più
    registrati), SEPARATAMENTE dallo scheduler mockabile via `get_scheduler`.
    Quindi un job `missed`/`error` lasciato da un test precedente fa risultare
    il rollup `degraded` anche in un test che mocka lo scheduler a vuoto —
    esattamente il flaky ordine-dipendente che passava in locale (NTFS) e
    falliva su CI (ext4, ordine di collection diverso). Stessa classe del
    breaker: un global va azzerato per ogni test."""
    from app.services.scheduler_metrics import _INSTANCE

    _INSTANCE._stats.clear()
    _INSTANCE._started.clear()
    yield
    _INSTANCE._stats.clear()
    _INSTANCE._started.clear()


@pytest.fixture(autouse=True)
def _senza_chiave_finnhub(monkeypatch: pytest.MonkeyPatch) -> None:
    """Le chiavi delle fonti esterne del `.env` locale non entrano nei test.

    FA-158: col breaker di Yahoo aperto le quotazioni USA passano da Finnhub
    se la chiave c'e'. In CI non c'e', in locale si': senza questa riga i test
    del breaker davano esiti diversi sul portatile e in CI, che e' la forma che
    questo progetto ha gia' pagato col fuso e col dialetto. I test che vogliono
    la chiave la impostano da soli."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "finnhub_api_key", "")


def _blocked_network_call(*_args, **_kwargs):  # noqa: ANN002, ANN003
    raise AssertionError(
        "test attempted real network I/O — mock it "
        "(patch the service seam, e.g. _yf_download / yfinance.Ticker / "
        "requests.get / urllib.request.urlopen, before it hits the wire)"
    )


@pytest.fixture(autouse=True)
def _no_real_network(monkeypatch: pytest.MonkeyPatch) -> None:
    """Guardia anti-rete (vedi docstring modulo, punto 4). Patcha i punti
    d'ingresso più BASSI possibile così i mock di livello superiore nei test
    esistenti restano efficaci e non raggiungono mai la guardia:

    - yfinance.download / yfinance.Ticker: yfinance usa il proprio stack HTTP
      (curl_cffi), quindi va bloccato alla radice, non a livello requests.
    - requests.adapters.HTTPAdapter.send: il choke-point di TUTTE le chiamate
      requests.* (i mock di `requests.get` a livello modulo non ci arrivano).
    - httpx.HTTPTransport / AsyncHTTPTransport: il transport di rete reale di
      httpx (il TestClient starlette usa un transport in-process separato).
    - urllib.request.urlopen: usato da nasdaq_analyst_service e
      premarket_service.
    """
    import urllib.request

    import httpx
    import requests.adapters
    import urllib3.connectionpool
    import yfinance

    monkeypatch.setattr(yfinance, "download", _blocked_network_call)
    monkeypatch.setattr(yfinance, "Ticker", _blocked_network_call)
    monkeypatch.setattr(requests.adapters.HTTPAdapter, "send", _blocked_network_call)
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", _blocked_network_call)
    monkeypatch.setattr(
        httpx.AsyncHTTPTransport, "handle_async_request", _blocked_network_call
    )
    monkeypatch.setattr(urllib.request, "urlopen", _blocked_network_call)
    monkeypatch.setattr(urllib3.connectionpool.HTTPConnectionPool, "urlopen", _blocked_network_call)


def enforce_varchar_lengths(engine) -> int:
    """Fa rispettare a SQLite le lunghezze `String(n)`, come fa Postgres.

    SQLite accetta 12 caratteri in una `VARCHAR(8)` senza fiatare. E' cosi' che
    il tono `undetermined` e' passato per 2.456 test verdi e ha fermato ogni
    scansione in produzione per ~19 ore (`StringDataRightTruncation`, FA-077).
    Un test per colonna protegge solo le colonne a cui qualcuno ha pensato;
    questo protegge TUTTE, per ogni test che scrive nel database.

    Un trigger per colonna e non un listener ORM: copre anche gli `insert()`
    Core e gli upsert, che il flush della sessione non vede. `length()` conta
    caratteri, come `VARCHAR(n)` in Postgres. Rende il numero di trigger creati,
    cosi' il test di guardia puo' pretendere che non sia zero.
    """
    istruzioni = [
        f'CREATE TRIGGER "varchar_{table.name}_{col.name}_{evento.lower()}" '
        f'BEFORE {evento} ON "{table.name}" '
        f'WHEN length(NEW."{col.name}") > {col.type.length} '
        f"BEGIN SELECT RAISE(ABORT, 'value too long for "
        f"{table.name}.{col.name} VARCHAR({col.type.length})'); END;"
        for table in Base.metadata.sorted_tables
        for col in table.columns
        if isinstance(col.type, String) and col.type.length
        for evento in ("INSERT", "UPDATE")
    ]
    # Uno script solo invece di 128 `execute`: gira per OGNI test che usa
    # `db`, e cosi' costa ~3 ms invece di ~8.
    raw = engine.raw_connection()
    try:
        raw.driver_connection.executescript("\n".join(istruzioni))
    finally:
        raw.close()
    return len(istruzioni)


@pytest.fixture
def db(monkeypatch: pytest.MonkeyPatch) -> Iterator[Session]:
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    # In-memory SQLite still benefits from FK enforcement for cascade tests.
    @event.listens_for(engine, "connect")
    def _enable_fks(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(engine)
    enforce_varchar_lengths(engine)
    TestSession = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    # Aggancia anche `SessionLocal` globale all'engine in-memory di questo
    # test: serve quando un test invoca il lifespan FastAPI (TestClient
    # come context manager) o quando codice di app chiama direttamente
    # `SessionLocal()` invece di passare per `Depends(get_db)`.
    # `monkeypatch` ripristina automaticamente il valore originale a fine test.
    monkeypatch.setattr(db_module, "SessionLocal", TestSession)

    session = TestSession()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture
def elenco_macro_finto(monkeypatch):
    """Un elenco a mano FISSO per i test su come il calendario fonde, ordina e
    arricchisce le voci: quello vero cambia a ogni rinnovo (FA-216)."""
    from datetime import date

    from app.services import calendar_macros
    from app.services.calendar_macros import MacroEvent

    voci = (
        MacroEvent(date(2026, 5, 14), "FOMC rate decision", "high", "US"),
        MacroEvent(date(2026, 5, 14), "US PPI release", "medium", "US"),
        MacroEvent(date(2026, 7, 24), "ECB rate decision", "high", "EU"),
    )
    monkeypatch.setattr(calendar_macros, "_MACRO_EVENTS", voci)
