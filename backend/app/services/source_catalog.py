"""Static catalog of known data sources for the platform-health UI.

The `data_source_metrics` module only tracks (source, op) pairs that have
actually been called. The UI needs to show ALL known sources — including
those that haven't been exercised yet (idle) — so the operator knows the
inventory at a glance. This module supplies the metadata (friendly name,
free-tier rate limit, fallback role) and merges it with the live counters.

Rate-limit semantics:
- `per_minute`: free tier allows N calls per rolling minute (Finnhub, FRED).
- `per_day`: free tier allows N calls per rolling day (Marketaux).
- Both None: no documented limit (yfinance, SEC EDGAR — they just
  start failing when overused).
"""
import time
from dataclasses import dataclass

from app.services import data_source_metrics
from app.services.data_source_metrics import SourceMetric


@dataclass(frozen=True)
class SourceSpec:
    """Catalog entry — what we know about a data source statically."""
    source: str
    op: str
    label: str             # human-readable friendly name
    role: str              # "primary" | "fallback" | "scheduled"
    per_minute: int | None
    per_day: int | None
    notes: str = ""
    # Expected refresh cadence (seconds). A source whose LAST success is
    # older than cadence × _STALE_GRACE is downgraded healthy → "stale":
    # the counters say ok but nothing has confirmed the source within its
    # own rhythm (probe stopped, cron dead, no organic traffic). None =
    # on-demand source (fallbacks) — never stale by age.
    expected_cadence_s: float | None = None


# Grace multiplier on expected_cadence_s before "stale" fires — a cron that
# lands a few minutes late (long previous job, scheduler tick) must not flap.
_STALE_GRACE = 1.5

# Cadence shorthands for the catalog below.
_H6 = 6 * 3600.0        # primary yfinance ops: probes every 5-30 min + organic
                        # traffic — 6h without ANY success means something died
_H2 = 2 * 3600.0        # FRED: 5 weekday refreshes after the releases; the 15-min probe confirms it in between
_WEEK = 7 * 86400.0     # SEC 13F / Dataroma: weekly crons


# The full inventory. Adding a new source should land here so the UI
# surfaces it even before its first call.
KNOWN_SOURCES: list[SourceSpec] = [
    # ── yfinance (primary for most ops) ──
    SourceSpec("yfinance", "ohlcv", "Yahoo Finance — OHLCV", "primary",
               per_minute=None, per_day=None,
               notes="Batch downloader. Probe ogni 30 min (heavy).",
               expected_cadence_s=_H6),
    SourceSpec("yfinance", "fundamentals", "Yahoo Finance — Fundamentals", "primary",
               per_minute=None, per_day=None,
               notes="Ticker.info — slow. Probe ogni 30 min.",
               expected_cadence_s=_H6),
    SourceSpec("yfinance", "income_stmt", "Yahoo Finance — Conto economico", "primary",
               per_minute=None, per_day=None,
               notes=("Ticker.income_stmt — ricavi, utile netto ed EPS di bilancio. "
                      "Rossa se una delle tre righe sparisce. Probe ogni 30 min."),
               expected_cadence_s=_H6),
    SourceSpec("yfinance", "market_cap", "Yahoo Finance — Market Cap", "primary",
               per_minute=None, per_day=None,
               notes="fast_info.market_cap. Probe ogni 5 min.",
               expected_cadence_s=_H6),
    SourceSpec("yfinance", "live_quote", "Yahoo Finance — Live Quote", "primary",
               per_minute=None, per_day=None,
               notes="fast_info polling (10s cache). Probe ogni 5 min.",
               expected_cadence_s=_H6),
    SourceSpec("yfinance", "news", "Yahoo Finance — News", "primary",
               per_minute=None, per_day=None,
               notes="Ticker.news. Probe ogni 5 min.",
               expected_cadence_s=_H6),
    SourceSpec("yfinance", "recommendation", "Yahoo Finance — Analyst consensus", "primary",
               per_minute=None, per_day=None,
               notes=("Ticker.recommendations (buy/hold/sell) + upgrades_downgrades "
                      "+ price target — PRIMARIO per il consensus analisti. Finnhub "
                      "(recommendation trends) e Nasdaq (consensus) sono i fallback "
                      "dietro di esso, attivati solo se yfinance torna vuoto/stale. "
                      "Probe ogni 30 min."),
               expected_cadence_s=_H6),
    SourceSpec("yfinance", "earnings", "Yahoo Finance — Earnings", "primary",
               per_minute=None, per_day=None,
               notes=("Ticker.earnings_dates — date + EPS attesi/effettivi. PRIMARIO "
                      "per gli earnings; Finnhub e Twelve Data sono i fallback dietro "
                      "di esso. Probe ogni 30 min."),
               expected_cadence_s=_H6),

    # ── Fallbacks ──
    # NOTE: no fallback for OHLCV. Stooq required an API key (May 2026)
    # and no free tier (Polygon 5/min, Tiingo 1000/day, Finnhub
    # /stock/candle paywalled) can service ~1100 tickers per scan. When
    # the yfinance breaker opens, scans skip and retry the next cycle.
    SourceSpec("finnhub", "earnings", "Finnhub — Earnings", "fallback",
               per_minute=60, per_day=None,
               notes="Earnings actuals ~30min vs yfinance ~1-3h. Probe ogni 5 min."),
    SourceSpec("twelvedata", "earnings", "Twelve Data — Earnings", "fallback",
               per_minute=8, per_day=800,
               notes=("Tier-3 EPS actuals (solo EPS, no revenue) dietro "
                      "yfinance+Finnhub. Provider separato da Finnhub → "
                      "regge quando il breaker Finnhub è aperto. Rate "
                      "client 6/min + breaker su 429.")),
    SourceSpec("finnhub", "news", "Finnhub — Company news", "fallback",
               per_minute=60, per_day=None,
               notes=("Fallback news quando yfinance restituisce 0 articoli. "
                      "Cache 1h per ticker → quota usata trascurabile. "
                      "Probe ogni 30 min (slow set).")),
    SourceSpec("finnhub", "upgrades", "Finnhub — Analyst upgrade/downgrade", "fallback",
               per_minute=60, per_day=None,
               notes=("Eventi rating analisti strutturati — sostituto del "
                      "feed yfinance upgrades_downgrades ormai stale. "
                      "Cache 24h per ticker. Probe ogni 30 min.")),
    SourceSpec("finnhub", "recommendation", "Finnhub — Recommendation trends", "fallback",
               per_minute=60, per_day=None,
               notes=("Aggregati buy/hold/sell per ticker — sostituto del "
                      "feed yfinance recommendations quando torna stale. "
                      "Cache 24h. Triggerato solo se yfinance vuoto. ")),
    SourceSpec("marketaux", "news", "Marketaux — News", "fallback",
               per_minute=None, per_day=100,
               notes=("Free tier 100/day. Cache 12h per ticker + circuit "
                      "breaker su 429/quota → ~6-10 unità/day in uso reale. "
                      "Probe smart-elision: salta se Finnhub copre il caso "
                      "o se ultima call < 4h.")),
    SourceSpec("nasdaq", "calendar", "Nasdaq — Calendario economico", "scheduled",
               per_minute=None, per_day=None,
               notes=("Endpoint non ufficiale api.nasdaq.com (no key): i consensi macro "
                      "passati. Letto dal job del consenso ogni 6 ore, senza sonda.")),
    SourceSpec("nasdaq", "analyst", "Nasdaq — Analyst consensus", "fallback",
               per_minute=None, per_day=None,
               notes=("Endpoint non ufficiale api.nasdaq.com (no key): "
                      "consensus buy/hold/sell + target price. Tier-3 dietro "
                      "yfinance+Finnhub per recommendation e price target. "
                      "Cache 24h + breaker su 403/429. Gray-area, fail-closed. "
                      "Probe ogni 30 min (AAPL).")),

    # ── eToro: il conto dell'utente, sola lettura (FA-123) ──
    # Spenta senza le due chiavi (`etoro_client.configurato()`): in quel caso
    # le voci restano «idle», che e' la verita'.
    SourceSpec("etoro", "portafoglio", "eToro — Portafoglio", "scheduled",
               per_minute=60, per_day=None,
               notes=("Posizioni aperte con P/L, margine ed esposizione calcolati "
                      "da eToro. Ogni 10 minuti; limitatore client a 50/min."),
               expected_cadence_s=1800.0),
    SourceSpec("etoro", "strumenti", "eToro — Strumenti", "scheduled",
               per_minute=60, per_day=None,
               notes="Simbolo e nome degli strumenti in portafoglio, per l'abbinamento al catalogo."),
    SourceSpec("etoro", "storico", "eToro — Operazioni chiuse", "scheduled",
               per_minute=60, per_day=None,
               notes="Prezzo e profitto veri delle posizioni chiuse, finestre di al massimo un anno."),

    # ── Scheduled / macro ──
    SourceSpec("fred", "macro", "FRED — Macro series", "scheduled",
               per_minute=120, per_day=None,
               notes="FRED. Job 5 volte nei feriali, dopo i rilasci + probe ogni 15 min.",
               expected_cadence_s=_H2),
    SourceSpec("forexfactory", "consensus", "ForexFactory — Macro consensus", "scheduled",
               per_minute=None, per_day=None,
               notes="XML weekly calendar. Probe HEAD ogni 30 min (reachability)."),
    SourceSpec("sec_13f", "filings", "SEC EDGAR — 13F filings", "scheduled",
               per_minute=None, per_day=None,
               notes="EDGAR submissions endpoint. Probe ogni 30 min (CIK Berkshire).",
               expected_cadence_s=_WEEK),
    SourceSpec("dataroma", "holdings", "Dataroma — Superinvestors", "scheduled",
               per_minute=None, per_day=None,
               notes=("Scrape HTML dei portafogli superinvestor (indice + "
                      "holdings). Cron sabato 04:00 + catch-up al boot; "
                      "nessun probe dedicato — solo traffico organico, "
                      "quindi può restare 'inattiva' per giorni tra un "
                      "refresh e l'altro."),
               expected_cadence_s=_WEEK),
    SourceSpec("nasdaq", "premarket", "Nasdaq — Pre-market volume", "scheduled",
               per_minute=None, per_day=None,
               notes=("Endpoint non ufficiale api.nasdaq.com (no key). "
                      "Arricchimento volume pre-market sui ~20 nomi "
                      "mostrati. Probe ogni 30 min (AAPL, reachability).")),
]


# Explicit log-match tokens per source (lowercase substrings matched against a
# log record's module OR message). The UI's "click a source → filter the live
# log" feature uses these instead of just the raw source key, because the
# source name alone under-matches: yfinance logs come from the `yfinance_health`
# breaker, `stock_fundamentals_service`/`stock_news_service` ("[fund]"/"[news]"),
# and carry "yahoo 503" / "upstream yfinance.*" messages. Tokens are kept
# SPECIFIC to avoid cross-source bleed (e.g. never a bare "sec" — it matches
# "second"/"section"). Sources not listed default to [source].
_LOG_MATCH_TOKENS: dict[str, list[str]] = {
    "yfinance": ["yfinance", "yahoo"],
    "finnhub": ["finnhub"],
    "twelvedata": ["twelvedata", "twelve data"],
    "marketaux": ["marketaux"],
    "nasdaq": ["nasdaq"],
    "fred": ["fred"],
    "forexfactory": ["forexfactory", "forex"],
    "sec_13f": ["sec_13f", "edgar", "13f", "institutional"],
    "dataroma": ["dataroma", "institutional_scraper"],
}


def log_match_tokens(source: str) -> list[str]:
    """Substrings (lowercase) that identify a source's log lines by module or
    message. Defaults to the source key itself."""
    return _LOG_MATCH_TOKENS.get(source, [source])


@dataclass
class SourceWithUsage:
    """Catalog entry + live metrics + rate-limit usage snapshot."""
    source: str
    op: str
    label: str
    role: str
    per_minute_limit: int | None
    per_day_limit: int | None
    notes: str
    # Lowercase substrings that match this source's log lines (module|message).
    log_match: list[str]
    # Live counters (None when the source has never been called)
    success: int
    failure: int
    success_rate: float       # -1 when no calls yet
    last_success_at: float | None
    last_failure_at: float | None
    last_failure_reason: str | None
    # "healthy" | "degraded" | "failing" | "unavailable" | "idle" | "stale"
    # ("stale" is applied HERE, not in data_source_metrics: it needs the
    # per-source expected cadence, which is catalog knowledge).
    health: str
    # Sliding-window usage. Only computed for sources with a declared limit;
    # None for unrestricted sources so the UI can render "—".
    calls_last_minute: int | None
    calls_last_day: int | None


# Stati che una scheda di prodotto deve saper spiegare. Due esclusioni, ed
# entrambe eviterebbero una riga PERMANENTE su una scheda che funziona — cioe'
# rumore che insegna a ignorare l'avviso proprio quando diventa vero.
#
# `idle`: mai chiamata. Una riserva mai servita e sana per omissione.
#
# ⚠️ `unavailable`: plan-gated, cioe TUTTI i fallimenti sono HTTP 403 — il
# piano gratuito non comprende quell'endpoint. E un fatto di configurazione
# permanente, non un incidente, e l'app lo aveva GIA deciso: `DataSourcesCard`
# lo colloca sotto `stale` nella gerarchia e lo dipinge slate con la nota
# «non un incidente». Includerlo qui avrebbe dato due significati allo stesso
# stato su due schermi — la forma esatta del difetto delle due tavolozze.
# Misurato l'11 settembre 2026: `finnhub/upgrades` e `unavailable` con 0
# successi su 1272 chiamate, e sarebbe stato permanente.
#
# `stale` invece C'E: i contatori sono verdi ma niente ha confermato la fonte
# nel suo ritmo, ed e il modo in cui un cron morto resta invisibile.
_DEGRADED_STATES = frozenset({"degraded", "failing", "stale"})


def known_ops() -> set[str]:
    """I tipi di dato che il catalogo conosce.

    Serve a rifiutare un `op` sconosciuto invece di rendere una lista vuota:
    vuota e indistinguibile da «tutto sano», quindi un refuso nel frontend
    renderebbe una scheda muta per sempre e nessuno lo vedrebbe mai.
    """
    return {spec.op for spec in KNOWN_SOURCES}


def degraded_for_op(op: str) -> list[SourceWithUsage]:
    """Le sole fonti NON sane che alimentano questo tipo di dato.

    E la meta consumabile di `full_snapshot()`: la catena che il piano
    autorizza e fonte -> tipo di dato -> scheda, e si ferma li. Quanto un
    degrado costi a UN titolo specifico non lo sa nessuno, e affermarlo
    sarebbe inventare una misura.
    """
    return [s for s in full_snapshot() if s.op == op and s.health in _DEGRADED_STATES]


def _zero_metric(source: str, op: str) -> SourceMetric:
    """A 'never called' synthetic metric to use as base when no counter exists."""
    return SourceMetric(
        source=source, op=op,
        success=0, failure=0,
        success_rate=-1.0,
        last_success_at=None, last_failure_at=None, last_failure_reason=None,
        health="idle",
    )


def full_snapshot() -> list[SourceWithUsage]:
    """Return one entry per KNOWN_SOURCES, enriched with live counters and
    sliding-window rate-limit usage. Idle sources appear with zero counts."""
    live: dict[tuple[str, str], SourceMetric] = {
        (m.source, m.op): m for m in data_source_metrics.snapshot()
    }

    out: list[SourceWithUsage] = []
    now = time.time()
    for spec in KNOWN_SOURCES:
        m = live.get((spec.source, spec.op)) or _zero_metric(spec.source, spec.op)

        # Staleness decay: a source that LOOKS healthy but whose last success
        # is older than its expected cadence (× grace) is downgraded to
        # "stale" — the dead-cron / dead-probe mode where counters freeze
        # green forever. Distinct from "failing" (nothing is erroring, data
        # is just not being confirmed) and from "idle" (never called at all).
        health = m.health
        if (
            spec.expected_cadence_s is not None
            and health == "healthy"
            and m.last_success_at is not None
            and (now - m.last_success_at) > spec.expected_cadence_s * _STALE_GRACE
        ):
            health = "stale"

        # Only compute usage for sources with a known limit (saves the
        # ring-buffer scan when not needed). Compute the appropriate
        # window per limit.
        calls_last_minute = (
            data_source_metrics.calls_in_window(spec.source, spec.op, 60.0)
            if spec.per_minute is not None else None
        )
        calls_last_day = (
            data_source_metrics.calls_in_window(spec.source, spec.op, 86400.0)
            if spec.per_day is not None else None
        )

        out.append(SourceWithUsage(
            source=spec.source, op=spec.op, label=spec.label, role=spec.role,
            per_minute_limit=spec.per_minute,
            per_day_limit=spec.per_day,
            notes=spec.notes,
            log_match=log_match_tokens(spec.source),
            success=m.success, failure=m.failure,
            success_rate=m.success_rate,
            last_success_at=m.last_success_at,
            last_failure_at=m.last_failure_at,
            last_failure_reason=m.last_failure_reason,
            health=health,
            calls_last_minute=calls_last_minute,
            calls_last_day=calls_last_day,
        ))
    return out
