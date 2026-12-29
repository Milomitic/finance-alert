"""FX conversion service.

The catalog stores `Stock.market_cap` in the listing currency (yfinance
returns marketCap denominated in the trading currency: KRW for .KS,
JPY for .T, HKD for .HK, CNY for .SS, EUR for .DE/.PA/.AS/.MC, GBP
for .L, etc.). When the dashboard's breadth row sums market caps per
index, mixing currencies produces nonsense ("KOSPI 20 has $3.7
quadrillion in market cap").

This service converts an amount in any supported currency to USD so
comparisons across markets are meaningful. Two-stage lookup:

  1. **Live cache** — yfinance fetched once per currency with a 6h
     TTL. FX moves slowly enough that a few hours of staleness is
     irrelevant for an aggregate breadth display.
  2. **Hardcoded fallback** — when the live fetch fails (offline,
     rate-limited, breaker open) or returns no data, we fall back
     to approximate USD-per-unit rates committed below. They drift
     over time (±5% over a year is typical) but always produce a
     reasonable order-of-magnitude conversion.

Public API:
    to_usd(amount: float | None, currency: str | None) -> float | None
        Convert `amount` from `currency` to USD. None → None. Unknown
        currency → assume USD (no conversion).
"""
from __future__ import annotations

import time
from threading import Lock

from loguru import logger

# 6 hours: FX intraday volatility is typically <1%, well below the
# precision the breadth display needs. Rates only matter to the
# nearest few percent for "which index is biggest" comparisons.
_TTL_SECONDS = 6 * 60 * 60

# USD per 1 unit of currency. Hardcoded mid-2026 reference rates;
# used as a last-resort fallback when the live fetch fails. Update
# every few months to track major drift.
FX_RATES_FALLBACK: dict[str, float] = {
    "USD": 1.0,
    "EUR": 1.10,
    "GBP": 1.27,
    "JPY": 1 / 150.0,      # ~0.0067
    "KRW": 1 / 1300.0,     # ~0.00077
    "HKD": 1 / 7.8,        # ~0.128
    "CNY": 1 / 7.0,        # ~0.143
    "TWD": 1 / 31.0,       # ~0.032
    "INR": 1 / 84.0,       # ~0.012
    "CHF": 1.13,
    "CAD": 0.74,
    "AUD": 0.66,
    "NZD": 0.61,
    "DKK": 0.145,
    "SEK": 0.094,
    "NOK": 0.094,
    "PLN": 0.25,
    "CZK": 0.044,
    "HUF": 1 / 360.0,      # ~0.0028
    "BRL": 0.20,
    "MXN": 0.058,
    "SGD": 0.74,
    "ZAR": 0.054,
    "THB": 1 / 36.0,
    "IDR": 1 / 16000.0,
    "MYR": 0.21,
    "PHP": 1 / 58.0,
    "TRY": 0.029,
    "ILS": 0.27,
    "AED": 0.272,
    "SAR": 0.267,
}

# Live cache: currency → (timestamp, USD-per-unit rate)
_CACHE: dict[str, tuple[float, float]] = {}
_CACHE_LOCK = Lock()


def _now() -> float:
    return time.time()


def _fetch_live_rate(currency: str) -> float | None:
    """Fetch USD per 1 unit of `currency` from yfinance history.

    Convention: yfinance symbol `EURUSD=X` quotes USD per 1 EUR (price
    of 1 EUR in USD), which is the rate we want. Returns None on any
    error so the caller can fall back to the hardcoded value.
    """
    if currency.upper() == "USD":
        return 1.0
    try:
        import yfinance as yf

        symbol = f"{currency.upper()}USD=X"
        ticker = yf.Ticker(symbol)
        hist = ticker.history(period="5d")
        if hist is None or hist.empty:
            return None
        # Use the most-recent close — even if it's a few days stale,
        # FX moves slowly enough that this is fine for our purposes.
        last_close = float(hist["Close"].iloc[-1])
        if last_close <= 0:
            return None
        return last_close
    except Exception as e:  # noqa: BLE001
        logger.debug(f"FX fetch failed for {currency}: {e}")
        return None


def _get_rate(currency: str) -> float | None:
    """USD per 1 unit of `currency`. Cache → live → table → None.

    It ended `FX_RATES_FALLBACK.get(cur, 1.0)`, so a currency absent from the
    table converted 1:1 and 100 units of anything became 100 USD — a missing
    rate wearing the most plausible possible value. Now an unresolvable
    currency is UNKNOWN and the caller shows nothing.

    The distinction this must not destroy: a KNOWN currency whose live fetch
    fails still falls back to the hardcoded approximation. That is a
    deliberate, documented degradation, and every currency in the live
    catalogue (USD, GBP, EUR, HKD, JPY, KRW, GBp, NOK, AUD, DKK) lands there.
    Nothing in production reaches the None branch today; it is a trap for the
    next listing the catalogue picks up.
    """
    cur = currency.upper()
    if cur == "USD":
        return 1.0
    now = _now()
    with _CACHE_LOCK:
        entry = _CACHE.get(cur)
        if entry is not None and (now - entry[0]) < _TTL_SECONDS:
            return entry[1]
    live = _fetch_live_rate(cur)
    # Una lettura fallita tiene l'ultimo cambio vero: la tabella ne dista anche
    # il 10%, e sovrascriverlo cambiava segno a un rialzo del 5% (FA-218).
    ultimo = entry[1] if entry is not None else FX_RATES_FALLBACK.get(cur)
    rate = live if live is not None else ultimo
    if rate is None:
        # Not cached: an unknown code is cheap to re-check and a new listing
        # should start converting as soon as the table or the feed knows it.
        logger.debug(f"[fx] no rate for {cur} — reporting unknown, not parity")
        return None
    with _CACHE_LOCK:
        _CACHE[cur] = (now, rate)
    return rate


def cached_rates() -> dict[str, float]:
    """{codice: USD per unita}, SOLO da cache piu la tabella di riserva.

    Gemello di `_get_rate` per i path che non possono permettersi la rete:
    quello, su cache fredda, fa una chiamata yfinance per valuta, e su una
    lista dello screener sarebbero fino a nove round-trip dentro una query.
    E la stessa regola che `calendar_service` dichiara nel proprio docstring e
    che `next_earnings_dates_cached` applica alle trimestrali.

    ⚠️ Il degrado e DICHIARATO, non silenzioso: senza cache si usa
    `FX_RATES_FALLBACK`, che deriva di circa il 5% l'anno. Per ORDINARE
    capitalizzazioni e irrilevante — fra una mega-cap e la successiva ci sono
    ordini di grandezza, non punti percentuali. Da FA-218 il tasso tocca anche
    cifre a schermo (EV e rapporti a due valute, rialzo implicito nella home):
    la tabella le sposta di qualche punto nel minuto fra un riavvio e la prima
    passata di `riscalda_dettagli`, che poi tiene i cambi veri.

    Le unita minori sono incluse come ALIAS: `GBp` porta il tasso della
    sterlina e non quello diviso cento, perche il valore memorizzato e gia
    nell'unita maggiore — dividere di nuovo sarebbe il bug x100 al contrario.
    Il proprietario della regola resta `currency_units.major_unit_currency`.
    """
    from app.services.currency_units import major_unit_currency

    out: dict[str, float] = dict(FX_RATES_FALLBACK)
    with _CACHE_LOCK:
        for cur, (_, rate) in _CACHE.items():
            if rate is not None:
                out[cur] = rate
    out["USD"] = 1.0
    for alias in ("GBp", "GBX", "gbp", "gbx"):
        # ⚠️ `major_unit_currency` NON normalizza il caso: per "gbp" restituisce
        # "gbp", che non e' una chiave di `out`. Prima di questa riga il ciclo
        # elencava quattro alias e ne consegnava DUE — cioe' il codice
        # dichiarava una gestione che non avveniva, la stessa forma del
        # commento che mente.
        #
        # Si normalizza QUI e non in `major_unit_currency`: quella funzione e'
        # proprietaria unica della regola dell'etichetta e gira anche al
        # momento dell'ingest, dove cambiare il comportamento sul caso avrebbe
        # conseguenze che questa correzione non ha misurato.
        #
        # Oggi nessuna riga in produzione usa una valuta minuscola (misurato:
        # 9 valute distinte, tutte maiuscole), quindi era latente — ma il
        # prossimo feed che minuscolizza troverebbe il ciclo pronto.
        maggiore = major_unit_currency(alias) or ""
        chiave = maggiore if maggiore in out else maggiore.upper()
        if chiave in out:
            out[alias] = out[chiave]
    return out


def to_usd_cached(amount: float | None, currency: str | None) -> float | None:
    """`to_usd` senza rete. None quando l'importo o il tasso mancano.

    ⚠️ Una valuta ignota resta ignota: assumere USD perche il campo e vuoto e
    un'ipotesi presentata come un fatto, e convertire 1:1 perche il codice non
    si riconosce e la stessa ipotesi che indossa un numero.
    """
    if amount is None or currency is None or not currency.strip():
        return None
    rate = cached_rates().get(currency.strip())
    if rate is None:
        rate = cached_rates().get(currency.strip().upper())
    return None if rate is None else amount * rate


def rate_for(currency: str | None) -> float | None:
    """The rate a caller should STORE alongside an amount, or None.

    Positions stamp this at open and at close so a realised result stops
    moving once the trade is history — see position_service.
    """
    if currency is None or not currency.strip():
        return None
    return _get_rate(currency)


def to_usd(amount: float | None, currency: str | None) -> float | None:
    """Convert `amount` from `currency` to USD.

    None amount → None. Missing or unresolvable currency → None as well:
    assuming USD because the field is empty is a guess presented as a fact,
    and converting 1:1 because the code is unknown is the same guess wearing a
    number. No stock in the live catalogue has either, so refusing costs
    nothing and prevents the next one from being silently mispriced.
    """
    if amount is None:
        return None
    if currency is None or not currency.strip():
        return None
    rate = _get_rate(currency)
    return None if rate is None else amount * rate


def clear_cache() -> None:
    """Test helper / admin hook."""
    with _CACHE_LOCK:
        _CACHE.clear()
