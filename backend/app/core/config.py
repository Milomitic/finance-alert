"""Application configuration loaded from environment / .env."""
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_db_url(url: str) -> str:
    """Point a bare ``postgresql://`` URL at psycopg3 (M7).

    CloudNativePG's generated ``pg-app`` Secret hands out a plain
    ``postgresql://…`` URI. SQLAlchemy maps that scheme to **psycopg2**, which
    this project does not install — ``psycopg[binary]`` (psycopg3) is the pinned
    driver. Rewriting the scheme here lets the CNPG Secret be consumed verbatim
    (via secretKeyRef) instead of duplicating credentials into a hand-built URL.
    Non-Postgres URLs (the SQLite default) pass through untouched.
    """
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+psycopg://", 1)
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: str = "development"
    database_url: str = "sqlite:///./data/app.db"
    # Connection pool (Postgres only — SQLite keeps SQLAlchemy's defaults).
    #
    # SQLAlchemy's own defaults are 5 + 10 overflow = 15, and production ran on
    # them until a QueuePool timeout surfaced in the logs as a 500. Fifteen is
    # not enough here for a reason that is not about database load: every
    # endpoint is a sync `def`, so it runs in AnyIO's threadpool and holds its
    # connection for the WHOLE request — including the seconds spent waiting on
    # yfinance, measured at 43-50s while rate-limited. The connection is idle
    # for that entire wait and still reserved.
    #
    # Sized against the real ceiling rather than guessed: Postgres allows 50,
    # so 35 for the app leaves ~15 for CloudNativePG's own management
    # connections, backups, monitoring and a psql session. Tunable by env so a
    # future change needs no redeploy of code.
    db_pool_size: int = 20
    db_max_overflow: int = 15
    db_pool_timeout_seconds: int = 30
    secret_key: str = Field(default="")
    session_cookie_name: str = "finance_alert_session"
    session_max_age_days: int = 7
    log_level: str = "INFO"
    # Comma-separated Host values TrustedHostMiddleware accepts (M4). "*" =
    # accept anything, which is right for localhost/LAN dev but NOT for the
    # public deployment: without this, an attacker-chosen Host header reaches
    # the app and poisons anything derived from it. The OCI overlay pins it to
    # the real hostname.
    allowed_hosts: str = "*"
    admin_username: str = "admin"
    # Token di SOLA LETTURA per il server MCP locale (2026-11-06): l'impronta
    # SHA-256 esadecimale del token, mai il token. Vuota = spento. Il token in
    # chiaro sta solo sul PC dell'utente; vedi `api/deps._utente_da_token`.
    mcp_token_sha256: str = ""
    admin_password_hash: str = ""
    # Throttling login (B4-11, light): dopo N fallimenti consecutivi per uno
    # username il login risponde 429 + Retry-After finché non passano
    # `login_lockout_seconds` dall'ultimo fallimento (finestra sliding).
    # Stato in-memory: si azzera al riavvio del backend, by design
    # (local-first, processo singolo). Vedi services/login_throttle.py.
    login_max_failed_attempts: int = 5
    login_lockout_seconds: int = 60
    public_base_url: str = "http://localhost:8000"

    # In-cluster Prometheus, read by the Salute page's infrastructure card.
    # Empty here on purpose: the service falls back to the k8s service DNS
    # name, which resolves inside the cluster and simply does not on a laptop
    # — where the card then says "non raggiungibile" rather than inventing a
    # healthy-looking row of zeros.
    prometheus_url: str = ""
    loki_url: str = ""
    telegram_bot_token: str = ""
    telegram_chat_id: str = ""
    telegram_delivery_mode: str = "digest"  # only "digest" implemented in Fase 2
    # Push Telegram istantaneo per-segnale (oltre al digest giornaliero).
    # OFF di default: quando ON, a fine scan viene inviato UN messaggio
    # compatto coi segnali NUOVI sui titoli in posizione aperta o fra i
    # preferiti (FA-113). Filtrava su Forza >= 75, una soglia tolta perche' la
    # Forza non ordina gli esiti. Vedi notifier_service.notify_signal_alerts.
    telegram_push_per_signal: bool = False
    # Notifiche Telegram di SALUTE piattaforma (audit 2026-07-08: i cron 13F
    # sono rimasti morti per mesi senza che nulla lo segnalasse). ON di
    # default: (a) push quando uno scan termina 'failed' (crash, non cancel
    # utente), (b) push quando il rollup di salute TRANSITA verso
    # degraded/outage (solo al cambio di stato, max 1 ogni 6h per stato —
    # vedi health_rollup.maybe_notify_transition). Richiede comunque
    # telegram_bot_token + telegram_chat_id configurati.
    telegram_notify_health: bool = True
    # Ogni sera alle 18:00 di Roma, le trimestrali di DOMANI sulle posizioni
    # aperte e sui preferiti (promemoria_trimestrali_service). ON di default,
    # come le notifiche di prezzo e di posizione: i titoli li ha scelti
    # l'utente. Nessun messaggio se domani non c'e' niente.
    telegram_promemoria_trimestrali: bool = True
    # Avvisi sulle posizioni eToro aperte (FA-146): stop vicino e mossa
    # anomala, in ATR, una volta per posizione, tipo e giorno. Spenti di
    # default; il chart li accende in produzione.
    telegram_posizioni: bool = False
    telegram_posizioni_stop_atr: float = 0.5
    telegram_posizioni_mossa_atr: float = 2.0
    digest_hour: int = 8
    digest_minute: int = 0
    scan_hour: int = 23
    scan_minute: int = 30
    # Extra weekday scan tick (besides the nightly one) so a pattern that
    # completes at a market close is detected the same evening WHILE the app
    # is open — not only at the 23:30 tick. After the EU close (~17:30 CET).
    scan_hour_2: int = 18
    scan_minute_2: int = 30
    # Local-first catch-up: this is a desktop app, so the in-process cron only
    # fires while the backend is actually running — overnight/off-hours ticks
    # are silently missed, and signals then surface days late (only on the
    # user's next manual scan). On boot, if the last successful scan is older
    # than this many hours, auto-run a scan so opening the app detects the
    # signals from the days the machine was off. 0 disables.
    scan_startup_stale_hours: int = 16
    # Live universe-wide top-movers sweep (dashboard 1G). The board's live
    # re-rank only polls a bounded candidate pool, so a genuine intraday mover
    # that wasn't an EOD mover is invisible. A ROTATING sweep stages live
    # change% for the whole universe a chunk at a time — gentle on yfinance:
    # only open-market tickers are fetched, `chunk` names per `seconds` tick,
    # full coverage in ~(universe/chunk × seconds). Entries expire after
    # `stale_seconds`. 0 seconds disables the sweep.
    live_movers_sweep_seconds: int = 75
    live_movers_chunk: int = 200
    live_movers_stale_seconds: int = 900   # 15 min
    # Il giro dell'universo serve SOLO alla classifica dei movers in home: se
    # nessuno ha fatto una richiesta autenticata negli ultimi N minuti, il
    # passo che scarica i blocchi si salta (prezzi-obiettivo e posizioni
    # continuano a essere controllati). 0 = gira sempre. Vedi `app.core.presence`.
    live_movers_idle_minutes: int = 10
    # Top-N gainers + N losers surfaced from the sweep. 30+30=60 leaves room
    # under the FE's 120-ticker candidate cap for the EOD lists too (so the
    # board mixes the true live universe movers with the familiar EOD names).
    live_movers_top_n: int = 30
    # Signal engine: minimum Forza (0-100) for a detected signal to become an
    # alert. Below this the signal is computed but not surfaced.
    # ⚠️ E' un regolatore di VOLUME, non di qualita' (studio 2026-09-23): nel
    # replay decennale i quintili di Forza non ordinano gli esiti dentro nessun
    # detector (IC medio 0,008), e ne' un'altra soglia ne' nessuna soglia
    # battono 60 fuori campione. Alzarla vuol dire vedere meno segnali, non
    # segnali migliori. Il registro degli scartati (`signal_candidates`) e' la
    # conferma dal vivo. Il nome resta per compatibilita' con l'ambiente.
    signal_min_confidence: int = 60
    # Setup emission gate. Signals have had `signal_min_confidence` since the
    # start; setups shipped with NO bar at all, and the first production scan
    # showed why that was wrong: 1214 setups over a ~1000-name universe — more
    # than one per stock, i.e. the whole market rather than a watchlist.
    #
    # GARBAGE FILTER ONLY — the per-detector cap below does the selecting.
    #
    # This was briefly 75, and that was wrong in a way the data caught within
    # the hour: `oversold_reversal bull` peaked at 74.9, so the user's primary
    # use case (panic sell bouncing off support) was silently wiped out — 136
    # matches, zero survivors.
    #
    # The cause is that convenience is NOT comparable across detectors. Each
    # feeds differently-scaled factors into it: squeeze_expansion runs
    # concave() over raw magnitudes, while oversold_reversal pre-compresses
    # through clamp01((30-rsi)/25) first. A single absolute bar therefore
    # ranks CALIBRATION SCALE, not merit. Ranking is only meaningful WITHIN a
    # detector, which is exactly what the cap does.
    setup_min_convenience: float = 55.0
    # Per (detector, tone) cap applied after each scan. A floor alone is not
    # enough: `squeeze_expansion` matched 291 names because ~30% of any
    # universe has compressed bands at any time, so one detector could still
    # drown out the rest. The cap keeps the list DIVERSE, which matters more
    # than keeping the single highest-scoring family.
    setup_max_per_detector: int = 10
    # Signal engine recency guard: a detected signal is only surfaced if its
    # signal_date is within this many calendar days of the latest OHLCV bar.
    # Stops the first scan after a deploy/backfill from flooding the feed with
    # months-old setups (the ~260-bar window contains a year of history).
    signal_max_age_days: int = 7
    # Dedup cooldown: a "state" detector (trend_pullback, sr_flip, oversold,
    # high52, structure_break, chart_pattern, adx_confirmation, volume_breakout)
    # stamps signal_date on the LATEST bar, so the same ongoing setup would mint
    # a new (stock, name, signal_date) every day the condition holds -> a stream
    # of near-duplicate alerts differing only in price. Within this many days of
    # an existing same-(stock, signal, direction) alert we treat the detection
    # as the SAME setup: refresh the live alert in place (or respect an archive)
    # instead of inserting a duplicate. The anchor moves forward on each refresh,
    # so an indefinitely-persistent setup stays a single living alert.
    signal_dedup_cooldown_days: int = 14
    # Chain lifetime cap: a PERSISTENT condition re-arms the dedup cooldown on
    # every scan, so a living alert could refresh forever and never leave the
    # confluence window. Once (signal_date - first_emitted_at) exceeds this many
    # days the chain dies: the refresh stops (no amend, no new row) and a fresh
    # alert is only inserted when the detector re-fires OUTSIDE the cooldown of
    # the now-frozen anchor. 28d = two cooldown windows — long enough for a real
    # multi-week setup, short enough that "always on" conditions stop looping.
    signal_chain_max_age_days: int = 28
    # Auto-archive concluded signals at scan end: alerts whose outcome row has
    # matured AND whose signal_date has left the confluence window
    # (signal_max_age_days) AND whose horizon is over from that signal_date
    # (`barre_per_concludere`, the dedup's own clock), so the active feed only
    # shows setups that are still actionable. The rows stay queryable via the
    # "Solo archiviati" filter; flip to False to keep concluded alerts active.
    auto_archive_concluded: bool = True
    # Quality gates to cut false positives (both default ON; override in .env).
    # Regime gate: drop trend-following signals whose direction contradicts the
    # prevailing EMA200-slope trend (reversal/fundamental detectors are exempt).
    signal_require_trend_alignment: bool = True
    # Follow-through: require the bar after the trigger to hold the invalidation
    # level; a fresh last-bar trigger is held until a later scan can confirm it.
    signal_require_follow_through: bool = True
    # Weight of the (non-monotonic) trend-maturity factor in trend-following
    # detectors. 0 disables it. Backtest-tuned; see technical-evaluation docs.
    signal_trend_maturity_weight: float = 0.6
    # FRED (Federal Reserve Economic Data) API key for the macro
    # calendar. Free, gettable from https://fred.stlouisfed.org —
    # rate-limited at 120 req/min. Empty string disables FRED-driven
    # macro events; the calendar then renders only the hardcoded
    # fallback list in `services/calendar_macros.py`.
    fred_api_key: str = ""
    # Finnhub API key — used as a low-latency fallback source for
    # earnings actuals (epsActual / revenueActual) when yfinance hasn't
    # yet scraped the press release. Free tier from https://finnhub.io
    # gives 60 req/min, ample for our ~1100-stock catalog when we only
    # poll the "imminent earnings" subset (~5-20 stocks per refresh).
    # Empty string disables the Finnhub fallback; yfinance remains the
    # sole source for earnings.
    finnhub_api_key: str = ""
    # Marketaux API key — used as a fallback news source when yfinance returns
    # 0 headlines for a ticker. Free tier from https://www.marketaux.com gives
    # 100 req/day, sufficient for a single-user local-first context.
    # Empty string disables the fallback; yfinance remains the sole source.
    marketaux_api_key: str = ""
    # Twelve Data API key — TIER-3 fallback for EPS actuals, behind
    # yfinance (primary) and Finnhub (fallback #1). A SEPARATE provider
    # from Finnhub, so a Finnhub rate-limit/outage no longer leaves a
    # freshly-released EPS actual unfilled. Free tier from
    # https://twelvedata.com gives 800 req/day, 8 req/min — ample since
    # only the narrow "actual just lagging" subset hits it. Note: the
    # free /earnings endpoint is EPS-only (no revenue). Empty string
    # disables this tier; yfinance + Finnhub remain the sources.
    twelvedata_api_key: str = ""
    # eToro Public API (FA-123): la coppia di chiavi generata dall'utente in
    # Impostazioni -> Trading -> API Key Management, ambiente Real, permesso
    # SOLO LETTURA, con l'IP del nodo fra quelli ammessi. Vuote = integrazione
    # spenta: portafoglio, watchlist e costi eToro semplicemente non compaiono.
    # Il client (`etoro_client`) rifiuta comunque ogni scrittura.
    etoro_api_key: str = ""
    etoro_user_key: str = ""

    @field_validator("database_url")
    @classmethod
    def _normalize_database_url(cls, v: str) -> str:
        """Accept CloudNativePG's `postgresql://` URI verbatim — see
        normalize_db_url. Runs on the env/.env value, so the chart can wire
        DATABASE_URL straight from the CNPG-managed `pg-app` Secret."""
        return normalize_db_url(v)

    @property
    def is_dev(self) -> bool:
        return self.app_env == "development"


settings = Settings()


def ensure_data_dir() -> None:
    """Make sure ./data and ./data/logs exist."""
    Path("./data").mkdir(parents=True, exist_ok=True)
    Path("./data/logs").mkdir(parents=True, exist_ok=True)
