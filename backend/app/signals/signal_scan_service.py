"""Turn detected signals into deduped Alert rows during the scan."""
from __future__ import annotations

import json
from dataclasses import replace
from datetime import UTC, date, datetime
from typing import TYPE_CHECKING

import pandas as pd
from loguru import logger
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.provenance import emission_stamp
from app.ml import ombra
from app.models import Alert, SignalCandidate, Stock
from app.signals.contesto_emissione import VARIABILI_ALL_EMISSIONE, contesto
from app.signals.context import build_context
from app.signals.detectors.registry import DETECTORS, NON_EMESSI
from app.signals.horizon import classify_horizon
from app.signals.negoziazione import motivo_non_negoziato
from app.signals.runner import detect_signals_and_setups
from app.signals.trade_plan import INGRESSI_CONGELATI

if TYPE_CHECKING:
    from app.services.contesto_mercato_service import Mercato

# --- Quality gates (reduce false positives) --------------------------------
# Trend-following signals: their direction should agree with the prevailing
# trend. The regime gate (settings.signal_require_trend_alignment) drops these
# when they contradict it. Reversal / mean-reversion / fundamental-driven
# detectors are intentionally excluded -- going against (or being independent
# of) the trend is their purpose.
_TREND_FOLLOWING_SIGNALS = {
    "volume_breakout",
    "high52_momentum",
    "trend_pullback",
    "squeeze_expansion",
    "gap_and_go",
    "adx_confirmation",
    "sr_flip",
    "structure_break",
}


def _to_date(iso: str) -> date | None:
    try:
        return date.fromisoformat(iso[:10])
    except (ValueError, TypeError):
        # A NULL signal_date collapses dedup (all null-dated signals for a
        # stock/name share one slot), so make a parse failure visible rather
        # than silently suppressing real signals. Never fires in practice -
        # signal_date comes from an extractor-produced ISO string.
        logger.warning(f"[signals] could not parse signal_date {iso!r}; storing NULL")
        return None


def _follow_through_ok(m, ohlcv: pd.DataFrame, idx_by_date: dict[str, int]) -> bool:
    # Drop only a CONFIRMED fakeout: the bar AFTER the trigger exists and closed
    # back through the invalidation level. A trigger on the last available bar
    # passes -- it cannot be a confirmed fakeout yet, and many detectors stamp
    # signal_date on the latest bar, so "holding" it would suppress them
    # permanently (the date moves with each scan) instead of by one bar.
    inv = m.invalidation or {}
    level = inv.get("level") if isinstance(inv, dict) else None
    if not isinstance(level, (int, float)):
        return True
    si = idx_by_date.get(str(m.signal_date)[:10]) if m.signal_date else None
    if si is None or si >= len(ohlcv) - 1:
        return True
    next_close = float(ohlcv["close"].iloc[si + 1])
    if m.tone == "bull":
        return next_close >= float(level)
    if m.tone == "bear":
        return next_close <= float(level)
    return True


_MAX_AGE_RELAX_CAP = 14  # never relax the recency window beyond this many days

#: Quota dell'orizzonte che puo' essere gia' trascorsa quando un segnale nasce
#: (2026-11-03). La finestra di recenza (7 giorni di calendario, fino a 14 dopo
#: una scansione saltata) e' la stessa per tutti i detector, quindi un segnale
#: a 5 sedute poteva nascere al quinto giorno: con l'orizzonte gia' consumato.
#: Misurato su 2.206 candle_reversal vivi: comparsi 4+ giorni dopo la candela
#: rendevano -1,46% a 5 sedute al netto del mercato (t -4,1 su 16 finestre),
#: quelli tempestivi -0,24%. Il meccanismo e' nel detector: prende l'ULTIMA
#: candela della finestra e scatta quando il prezzo di OGGI torna al livello,
#: cioe' quando la candela non ha prodotto l'inversione.
#: Al 40% vale 2 sedute per i detector a 5, 8 per quelli a 21 e 25 per quelli a
#: 63. Con la finestra normale (7 giorni) morde sui brevi; dopo una scansione
#: saltata la finestra si allarga fino a 14 giorni, e li' ferma anche un segnale
#: a 21 sedute recuperato con piu' di 8 sedute di ritardo — di proposito.
QUOTA_ORIZZONTE_TRASCORSA = 0.4


def _sedute_trascorse(sig_date: date | None, idx_by_date: dict[str, int], n_barre: int) -> int | None:
    """Quante barre separano la barra del segnale dall'ultima. None se la barra
    non e' nella serie (una data senza barra non e' misurabile, e non si scarta
    per questo)."""
    if sig_date is None:
        return None
    i = idx_by_date.get(sig_date.isoformat())
    return None if i is None else n_barre - 1 - i


def troppo_tardi(detector: str, sedute: int | None) -> bool:
    """True quando dalla barra del segnale e' gia' trascorsa piu' del
    `QUOTA_ORIZZONTE_TRASCORSA` del suo orizzonte, contato in sedute."""
    if sedute is None:
        return False
    from app.services.signal_drift_service import _horizon_days
    return sedute > int(_horizon_days(detector) * QUOTA_ORIZZONTE_TRASCORSA)


def barre_per_concludere(detector: str) -> int:
    """Quante barre DOPO quella che mostra servono perche' un alert sia
    concluso: il suo orizzonte, piu' una.

    Proprietario unico dell'orologio. Lo usano la deduplica (sotto) e
    l'archiviazione automatica (`alert_service.archive_concluded_alerts`): se i
    due non concordano, un alert ancora vivo si archivia, e la rilevazione dopo
    trova un archiviato e sparisce. Successo dal 2026-12-23 al 28."""
    from app.services.signal_drift_service import _horizon_days
    return _horizon_days(detector) + 1


def _orizzonte_concluso(detector: str, barra: date | None, idx_by_date: dict[str, int]) -> bool:
    """True quando dalla barra che un alert MOSTRA e' gia' trascorso il suo
    orizzonte, nelle barre che esistevano gia' prima dell'ultima.

    ⚠️ Fino al 2026-12-23 questa domanda si faceva a `signal_outcomes`: «esiste
    gia' un esito?». Valeva solo perche' l'esito partiva dalla stessa barra. Ora
    si misura dal giorno in cui l'alert e' comparso: uno rivisto a lungo matura
    prima, e la rilevazione dopo diventerebbe un doppione.

    L'ultima barra non conta perche' l'esito veniva scritto a FINE scansione: la
    prima che vedeva la barra d'arrivo aggiornava ancora l'alert. Con una barra
    nuova a ogni sera la regola e' quella di prima. Differisce in due casi:

    - dopo un'interruzione delle scansioni di piu' barre l'orizzonte risulta
      finito subito, e nasce un alert nuovo dove prima si aggiornava il vecchio;
    - su un alert archiviato A MANO a orizzonte aperto, la rilevazione che arriva
      con la barra d'arrivo aspetta la barra dopo."""
    if barra is None:
        return False
    prima = barra.isoformat()
    trascorse = sum(1 for giorno in idx_by_date if giorno >= prima) - 1
    return trascorse >= barre_per_concludere(detector)


# --- Le regole d'emissione che non dipendono dal database -------------------
# Un proprietario solo: le usano `evaluate_signals` e il replay dello Studio
# (`replay_segnali_service`, FA-208).

#: La finestra di barre su cui la scansione cerca i segnali.
BARRE_FINESTRA = 260


def passa_forza(m) -> bool:
    """Emission gate on Forza (strength). `signal_min_confidence` is the
    min-Forza bar. ⚠️ It controls HOW MANY signals are emitted, not WHICH:
    the 2026-09-23 study found Forza does not rank outcomes within any
    detector, so this gate is a volume knob. See the note in config.py."""
    return m.strength >= settings.signal_min_confidence


def passa_trend(m, trend_sign: int) -> bool:
    """Step 1 -- regime gate: a trend-following signal must agree with the
    prevailing trend; contradicting it is the dominant false-positive source.
    Reversal/fundamental detectors are exempt (see the set above)."""
    return not (
        settings.signal_require_trend_alignment
        and m.name in _TREND_FOLLOWING_SIGNALS
        and ((m.tone == "bull" and trend_sign < 0) or (m.tone == "bear" and trend_sign > 0))
    )


def passa_follow(m, ohlcv: pd.DataFrame, idx_by_date: dict[str, int]) -> bool:
    """Step 2 -- follow-through: the bar after the trigger must hold the
    invalidation level. A fresh last-bar trigger is held for a later scan
    (None); a fakeout is dropped (False)."""
    return (not settings.signal_require_follow_through
            or _follow_through_ok(m, ohlcv, idx_by_date))


def e_recente(
    detector: str, sig_date: date | None, ultima_barra: date | None,
    idx_by_date: dict[str, int], n_barre: int, eta_massima: int,
) -> bool:
    """Recency guard: skip setups that completed long before the latest bar
    (the ~260-bar window holds a year of history; without this the first scan
    would surface months-old signals as if fresh) ...e non oltre la quota del
    SUO orizzonte: un segnale a 5 sedute che nasce alla quarta non lascia niente
    da seguire. Vedi `QUOTA_ORIZZONTE_TRASCORSA`."""
    if (sig_date is not None and ultima_barra is not None
            and (ultima_barra - sig_date).days > eta_massima):
        return False
    return not troppo_tardi(detector, _sedute_trascorse(sig_date, idx_by_date, n_barre))


def catena_scaduta(prima_emissione: date | None, sig_date: date | None) -> bool:
    """Chain lifetime cap: a persistent condition re-arms the cooldown on every
    scan, so without a cap the chain would refresh forever and never leave the
    7-day confluence window. Once the anchor has moved more than
    `signal_chain_max_age_days` past the ORIGINAL emission, the chain dies."""
    return (prima_emissione is not None and sig_date is not None
            and (sig_date - prima_emissione).days > settings.signal_chain_max_age_days)


def _ultimi_scartati(db: Session, stock_id: int) -> dict[tuple[str, str], date]:
    """L'ultima data di segnale registrata fra gli scartati, per (detector, verso)."""
    righe = db.execute(
        select(SignalCandidate.detector, SignalCandidate.tone,
               func.max(SignalCandidate.signal_date))
        .where(SignalCandidate.stock_id == stock_id)
        .group_by(SignalCandidate.detector, SignalCandidate.tone)
    ).all()
    out: dict[tuple[str, str], date] = {}
    for detector, tono, giorno in righe:
        d = _to_date(str(giorno)) if giorno is not None else None
        if d is not None:
            out[(detector, tono)] = d
    return out


def _registra_scartato(
    db: Session, stock_id: int, m, sig_date: date, bar_date: date, close: float,
    passa_forza: bool, passa_trend: bool, passa_follow: bool,
    scartati: dict[tuple[str, str], date],
    *, contesto_titolo: dict | None = None, calcola_ombra=None,
) -> None:
    """Registra un match scartato da almeno un cancello (`SignalCandidate`).

    ⚠️ Lo stesso cooldown degli alert: una condizione che persiste viene vista
    a OGNI scansione, e una riga al giorno per lo stesso episodio gonfierebbe
    il campione — il difetto che questo progetto sorveglia piu' di ogni altro.
    Si registra solo se l'ultimo scartato dello stesso (detector, verso) e'
    piu' vecchio del cooldown, e mai un segnale non PIU' NUOVO dell'ultimo.

    ⚠️ E l'inserimento non puo' fallire su un doppione: `ON CONFLICT DO
    NOTHING`. Non e' pignoleria — lo scan cattura l'eccezione di un titolo
    senza rollback, e su Postgres una scrittura fallita lascia la sessione
    abortita: TUTTI i titoli successivi fallirebbero, che e' la forma del
    fermo di diciannove ore gia' registrato in CLAUDE.md.
    """
    chiave = (m.name, m.tone)
    ultimo = scartati.get(chiave)
    if ultimo is not None and (sig_date - ultimo).days <= settings.signal_dedup_cooldown_days:
        return
    # I punteggi in ombra si calcolano solo per chi viene davvero registrato:
    # un match che persiste e' scartato a ogni scansione, e il cooldown sopra
    # ne tiene una riga sola — pagarli ogni volta sarebbero ~8 ms a match.
    punteggi_ombra = calcola_ombra() if calcola_ombra is not None else None
    valori = dict(
        stock_id=stock_id, detector=m.name, tone=m.tone, signal_date=sig_date,
        bar_date=bar_date, close=float(close), strength=int(m.strength),
        passa_forza=passa_forza, passa_trend=passa_trend, passa_follow=passa_follow,
        factors=json.dumps(m.factors or {}), created_at=datetime.now(UTC),
        contesto=json.dumps(contesto_titolo) if contesto_titolo else None,
        ombra=json.dumps(punteggi_ombra) if punteggi_ombra else None,
    )
    if db.get_bind().dialect.name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    else:
        from sqlalchemy.dialects.sqlite import insert
    db.execute(insert(SignalCandidate).values(**valori).on_conflict_do_nothing(
        index_elements=["stock_id", "detector", "tone", "signal_date"]))
    scartati[chiave] = sig_date


def effective_max_age_days(db: Session) -> int:
    """Scan-gap-aware recency window. The base `signal_max_age_days` (7) drops
    setups older than a week so the first scan after a deploy doesn't flood the
    feed. But on a local-first app scans can be days apart — so a legitimately
    recent setup that completed DURING a scan outage would be silently dropped
    when the next scan finally runs (the "signals disappear" half of the
    rilevato-in-ritardo problem). Relax the window to cover the gap since the
    previous successful scan (+2 days margin), capped so we still don't flood
    with month-old setups. On a normal daily cadence the gap is ~1 day → no
    change from the base 7."""
    from app.models.scan_run import last_successful_completed_at

    base = settings.signal_max_age_days
    # ⚠️ Non un ORDER BY completed_at DESC: su Postgres i NULL vengono primi,
    # `last` tornava None e la finestra non si allargava MAI in produzione.
    last = last_successful_completed_at(db)
    if last is None:
        return base
    last_d = last.date() if hasattr(last, "date") else None
    if last_d is None:
        return base
    # Same clock on both sides: completed_at is UTC, so "today" must be the
    # UTC date too. date.today() is LOCAL — between local and UTC midnight
    # (00:00–02:00 CEST) it ran one day ahead and inflated the gap by 1.
    gap_days = max(0, (datetime.now(UTC).date() - last_d).days)
    return min(max(base, gap_days + 2), _MAX_AGE_RELAX_CAP)


def _persist_setups(db, stock, setups, bar_date: date | None = None, bar_close: float | None = None) -> None:
    """Persist the pre-trigger setups for one stock.

    The two lens scores are looked up so `convenience` can express the
    cross-lens part of the idea (a panic sell on a strong company ranks above
    the same pattern on a weak one). Both are OPTIONAL — a stock without them
    must not be pushed down for data it never had.
    """
    from app.models import StockScore, TechnicalScore
    from app.services import setup_service

    tech = db.execute(
        select(TechnicalScore.composite).where(TechnicalScore.stock_id == stock.id)
    ).scalars().first()
    qual = db.execute(
        select(StockScore.composite).where(StockScore.stock_id == stock.id)
    ).scalars().first()
    for sm in setups:
        # Record the input alongside its levels, never substitute a newer bar
        # at API read time. Existing episodes gain this at their next evaluation.
        if bar_date is not None and bar_close is not None:
            sm = replace(sm, annotations={**sm.annotations, "evaluation": {
                "bar_date": bar_date.isoformat(), "close": bar_close,
                "currency": stock.currency,
            }})
        setup_service.upsert_setup(
            db, stock_id=stock.id, match=sm,
            technical_composite=float(tech) if tech is not None else None,
            quality_composite=float(qual) if qual is not None else None,
            bar_date=bar_date,
        )


def _contesto_titolo(ohlcv: pd.DataFrame, stock: Stock, mercato: Mercato | None) -> dict:
    """Il contesto d'emissione con le fonti esterne che ci sono. Un guasto
    nelle fonti esterne costa le loro chiavi, mai il contesto o il segnale."""
    try:
        if mercato is not None:
            esterne = mercato.per_titolo(stock)
        else:
            from app.services import stock_fundamentals_service
            esterne = {"trimestrali": stock_fundamentals_service.trimestrali_cached(stock.ticker)}
        return contesto(ohlcv, **esterne)
    except Exception as e:  # noqa: BLE001
        logger.warning(f"[signals] {stock.ticker}: contesto esterno non disponibile ({e})")
        return contesto(ohlcv)


def evaluate_signals(
    db: Session, stock: Stock, ohlcv: pd.DataFrame, *, max_age_days: int | None = None,
    mercato: Mercato | None = None,
) -> int:
    """Detect signals for `stock` and add Alert rows for new ones above the
    confidence threshold. Returns the count added. Caller commits.

    `max_age_days`: recency window override (default: settings.signal_max_age_days).
    The scan loop passes the scan-gap-aware value from effective_max_age_days()
    so signals that completed during a scan outage aren't hard-dropped.

    `mercato`: le fonti delle variabili di mercato del contesto d'emissione
    (FA-150), costruite una volta per scansione. Senza, quelle chiavi mancano.

    Senza mercato, ma non senza trimestrali: le date vengono dalla cache dei
    fondamentali e non costano niente, quindi le legge anche la rivalutazione
    manuale."""
    age_limit = max_age_days if max_age_days is not None else settings.signal_max_age_days
    last_close = float(ohlcv["close"].iloc[-1])
    last_bar_date = _to_date(str(ohlcv["date"].iloc[-1]))
    # Prevailing trend (EMA200 slope) for the regime gate + a date->row map for
    # the follow-through check. Both computed once per ticker.
    _ctx = build_context(ohlcv)
    trend_sign = _ctx.trend_sign
    # ATR at the signal bar: lets the frontend Trade Playbook anchor the stop
    # floor + target cap to volatility (validated 2026-05-25). NaN-guarded.
    _atr = float(_ctx.atr) if (_ctx.atr is not None and _ctx.atr == _ctx.atr) else None
    # ⚠️ Un titolo che non scambia — sospeso, o ancorato al prezzo di
    # un'offerta — ha comunque una serie, e su una serie si trova sempre una
    # forma. La guardia sta PRIMA del runner, setup compresi: vedi
    # `app.signals.negoziazione` per le misure che l'hanno motivata.
    motivo = motivo_non_negoziato(atr=_atr, prezzo=last_close, volumi=ohlcv["volume"].tolist())
    if motivo is not None:
        logger.info(f"[signals] {stock.ticker}: nessun segnale, titolo non negoziato ({motivo})")
        return 0
    idx_by_date = {str(d)[:10]: i for i, d in enumerate(ohlcv["date"])}
    added = 0
    contesto_titolo: dict | None = None
    #: (detector, verso) -> data dell'ultimo scartato registrato per il titolo,
    #: letto alla prima occorrenza: il cooldown degli scartati.
    scartati: dict[tuple[str, str], date] | None = None
    # UN contesto per titolo (FA-065): il runner riceve quello gia' costruito
    # qui sopra invece di rifarlo dallo stesso DataFrame.
    matches, setups = detect_signals_and_setups(ohlcv, db=db, stock=stock, ctx=_ctx)
    # Setups are the PRE-trigger state of these same detectors: persisted here
    # so the wait starts being counted from the first bar the conditions held.
    # Best-effort — a setup problem must never cost a signal.
    if setups and stock is not None and getattr(stock, "id", None):
        try:
            _persist_setups(db, stock, setups, bar_date=last_bar_date, bar_close=last_close)
        except Exception as e:  # noqa: BLE001
            logger.warning(f"[setups] persist failed for {stock.ticker}: {e}")
    for m in matches:
        # Declassati: girano (studi, catena degli altri) ma non emettono, e non
        # entrano nemmeno fra gli scartati — non li ha fermati un cancello di
        # qualita'. Vedi `registry.NON_EMESSI`.
        if m.name in NON_EMESSI:
            continue
        # I tre cancelli di qualita', valutati TUTTI e tre invece di fermarsi
        # al primo: un match scartato si registra con l'esito di ciascuno,
        # perche' sapere quale dei tre lo avrebbe fermato da solo e' la domanda
        # che il registro degli scartati esiste per fare. Per chi viene emesso
        # non cambia niente: e' la stessa congiunzione.
        ok_forza = passa_forza(m)
        ok_trend = passa_trend(m, trend_sign)
        ok_follow = passa_follow(m, ohlcv, idx_by_date)
        sig_date = _to_date(m.signal_date)
        # Come la recenza, la quota di orizzonte non e' un cancello di qualita':
        # il match non entra fra gli scartati.
        recente = e_recente(m.name, sig_date, last_bar_date, idx_by_date, len(ohlcv), age_limit)
        if not (ok_forza and ok_trend and ok_follow):
            # ⚠️ Solo i RECENTI: un match vecchio non e' la decisione di un
            # cancello di qualita', e' una rilevazione che lo scan non
            # emetterebbe comunque.
            if recente and sig_date is not None and last_bar_date is not None:
                if scartati is None:
                    scartati = _ultimi_scartati(db, stock.id)
                if contesto_titolo is None:
                    contesto_titolo = _contesto_titolo(ohlcv, stock, mercato)
                _registra_scartato(
                    db, stock.id, m, sig_date, last_bar_date, last_close,
                    ok_forza, ok_trend, ok_follow, scartati,
                    contesto_titolo=contesto_titolo,
                    calcola_ombra=lambda m=m, ctx=contesto_titolo: ombra.punteggi_per_match(
                        db, m, ctx=ctx, atr=_atr, close=last_close),
                )
            continue
        if not recente:
            continue
        ann = {"levels": list(m.annotations.get("levels", [])),
               "points": list(m.annotations.get("points", []))}
        inv = m.invalidation or {}
        inv_level = inv.get("level") if isinstance(inv, dict) else None
        if isinstance(inv_level, (int, float)) and not any(lvl.get("kind") == "stop" for lvl in ann["levels"]):
            ann["levels"].append({"label": "Stop / invalidazione", "price": float(inv_level), "kind": "stop"})
        snapshot = {
            "tone": m.tone,
            # Two-score model: Forza (pattern strength) + Probabilita (hit-rate
            # "di accadimento"). Legacy snapshots may still carry a `confidence`
            # alias of strength; readers coalesce $.strength/$.confidence for those.
            "strength": m.strength, "probability": m.probability,
            "chain": m.chain,
            "factors": m.factors, "invalidation": m.invalidation,
            "sources": getattr(_detector_for(m.name), "sources", []),
            "annotations": ann, "atr": _atr,
            "horizon": classify_horizon(m.name, m.chain),
            # Fire-time market regime (close vs EMA200) — audit trail for the
            # regime-conditioned Probabilita (#8); null on <200-bar histories.
            "regime_at_fire": m.regime,
            # Con quali regole e' stata prodotta QUESTA analisi. Rinnovata a ogni
            # aggiornamento, come il resto dello snapshot: descrive l'analisi
            # corrente, non l'emissione originale.
            "provenance": emission_stamp(),
        }
        now_iso = datetime.now(UTC).isoformat()
        # Cooldown + refresh dedup. Several "state" detectors stamp signal_date
        # on the LATEST bar, so the same ongoing setup would otherwise mint a new
        # (stock, name, signal_date) every day the condition holds -> a stream of
        # near-duplicate alerts differing only in price. Instead: find the most
        # recent same-(stock, signal) alert; if it shares the direction and sits
        # within the cooldown window, treat this detection as the SAME setup.
        prior = db.execute(
            select(Alert)
            .where(Alert.stock_id == stock.id, Alert.signal_name == m.name)
            .order_by(Alert.signal_date.desc().nullslast(), Alert.triggered_at.desc())
            .limit(1)
        ).scalars().first()
        # Same ongoing setup? Evaluated once and read twice: "re-reading a
        # frozen event" and "refreshing a live one" are two arms of one fact.
        same_thread = (
            prior is not None
            and _snapshot_tone(prior.snapshot) == m.tone
            and _within_cooldown(prior.signal_date, sig_date)
        )
        concluded = same_thread and _orizzonte_concluso(m.name, prior.signal_date, idx_by_date)
        # Freeze a concluded event, and note what freezing MEANS: the horizon
        # counted from the bar the alert shows is over, so there is nothing
        # left to refresh.
        #
        # ⚠️ But freezing means DO NOTHING, not "insert instead of amend".
        # Until 2026-09-14 this arm fell through to the insert below and minted
        # a row on every scan pass: 668 excess rows across 9,034 alerts, 596
        # identical to the cent, and on exactly two detectors —
        # candle_reversal and gap_and_go, the only two at a 5-day horizon, i.e.
        # the only two that mature INSIDE their own recency window. The rate
        # tracked how often the scan ran, not the market (CPRX: 8 rows in one
        # day). It also fed the drift monitor: candle_reversal read 37.2% with
        # the duplicates and 46.1% without, which is the whole of its "decaying"
        # alarm.
        if concluded and prior.signal_date == sig_date:
            _convert_setup(db, prior, m.tone, sig_date, last_close)
            continue
        # A concluded prior on a DIFFERENT bar is genuinely a later occurrence
        # and earns its own row: fall through to the insert.
        if same_thread and not concluded:
            try:
                _prior_snap = json.loads(prior.snapshot) if prior.snapshot else {}
            except (ValueError, TypeError):
                _prior_snap = {}
            # Vita massima della catena (`catena_scaduta`), contata dalla PRIMA
            # emissione (snapshot.first_emitted_at). Past it, let the chain die:
            # no amend AND no new row — a fresh alert appears only when the
            # detector re-fires outside the cooldown of the now-frozen anchor.
            if catena_scaduta(_iso_to_date(_prior_snap.get("first_emitted_at")), sig_date):
                # La catena muore, la RILEVAZIONE resta vera: un setup che la
                # attendeva converte lo stesso.
                _convert_setup(db, prior, m.tone, sig_date, last_close)
                continue
            if prior.archived_at is None:
                # Same ongoing setup -> refresh the live alert IN PLACE with the
                # latest recomputed snapshot. The whole snapshot is replaced (not
                # appended), so we mark provenance so a later revision is never
                # mistaken for the original-emission analysis: PRESERVE the
                # original `first_emitted_at` and stamp `amended_at` = now.
                # signal_date + triggered_at advance together (the anchor moves
                # forward) without faking a delayed-detection gap.
                snapshot["first_emitted_at"] = (
                    _prior_snap.get("first_emitted_at")
                    or (prior.triggered_at.isoformat() if prior.triggered_at else now_iso)
                )
                # ⚠️ E il PREZZO della prima emissione si conserva accanto
                # all'istante. `trigger_price` avanza — descrive il segnale
                # VIVO, ed e' voluto — ma il prezzo a cui l'alert e' COMPARSO
                # non deve muoversi: e' l'ingresso che il magazzino dei piani
                # misura e quello su cui poggia il piano a schermo.
                #
                # Senza, quel numero non era recuperabile dall'alert una volta
                # sovrascritto. Misurato in produzione: 80% degli alert ha
                # almeno una revisione, uno ne ha 103, e nel 18% dei casi il
                # prezzo mostrato dista oltre il 2% dalla chiusura della barra
                # del segnale. Su FICO il box diceva la chiusura dell'11
                # settembre accanto a una data segnale del 4.
                #
                # Assente sugli alert che precedono il campo: NON si scrive
                # quello di oggi spacciandolo per quello di allora — lo riempie
                # il ricalcolo storico, dalla barra giusta.
                if "first_price" in _prior_snap:
                    snapshot["first_price"] = _prior_snap["first_price"]
                else:
                    snapshot.pop("first_price", None)
                # ⚠️ E con il prezzo si conservano gli ALTRI ingressi del
                # piano — ATR, invalidazione, orizzonte. Fissare il solo
                # prezzo lasciava il piano con un ingresso di un giorno e una
                # volatilita' di un altro: su MRNA lo stop finiva il 58% sotto
                # l'ingresso e i due target collassavano sullo stesso numero.
                # La ragione per esteso, coi numeri, sta in
                # `trade_plan._CONGELATI`.
                for _chiave in INGRESSI_CONGELATI:
                    if _chiave in _prior_snap:
                        snapshot[_chiave] = _prior_snap[_chiave]
                    else:
                        snapshot.pop(_chiave, None)
                # ⚠️ E le VARIABILI dell'ingresso — Forza, fattori, contesto —
                # per la stessa ragione: la Forza del magazzino degli esiti
                # coincideva con quella dell'ULTIMA revisione nel 99,7% dei
                # casi, cioe' era misurata dopo il trade. La lettura viva resta
                # in `strength`/`factors`: descrive il segnale di adesso.
                # Motivo per esteso in `app.signals.contesto_emissione`.
                for _chiave in VARIABILI_ALL_EMISSIONE:
                    if _chiave in _prior_snap:
                        snapshot[_chiave] = _prior_snap[_chiave]
                    else:
                        snapshot.pop(_chiave, None)
                snapshot["amended_at"] = now_iso
                snapshot["amend_count"] = int(_prior_snap.get("amend_count") or 0) + 1
                prior.trigger_price = last_close
                prior.signal_date = sig_date
                prior.snapshot = json.dumps(snapshot)
                prior.triggered_at = datetime.now(UTC)
            # Archived within the window: respect the user's archive, don't
            # resurrect it. Either way, no new row.
            #
            # ⚠️ E in entrambi i casi il setup converte. Fino al 2026-09-16 la
            # conversione stava solo sul ramo dell'inserimento, quindi una
            # condizione che scattava mentre un alert dello stesso detector era
            # ancora vivo lasciava il setup attivo per sempre: 95 in produzione.
            # La conversione dipende dalla rilevazione, non da che cosa succede
            # alla riga dell'alert.
            _convert_setup(db, prior, m.tone, sig_date, last_close)
            continue
        # New alert: pin the original emission timestamp (never overwritten by
        # later refreshes), no amendment yet. The indexed column
        # `Alert.emitted_at` is derived from it at insert (`models.alert.nascita`),
        # so the two cannot disagree — and the revision branch above never
        # names the column, so a revision cannot move it (FA-100).
        snapshot["first_emitted_at"] = now_iso
        # Il prezzo di quel momento, fissato insieme all'istante: `trigger_price`
        # lo perdera' alla prima revisione.
        snapshot["first_price"] = float(last_close)
        # E accanto al prezzo gli altri ingressi della geometria, cosi' che il
        # piano descriva UN SOLO istante invece di due. Si scrivono solo se
        # esistono: un detector o un livello strutturale lo produce o non lo
        # produce, e una chiave assente significa «ripiega sul corrente»,
        # mentre una chiave nulla non si distinguerebbe da un valore.
        if _atr is not None:
            snapshot["first_atr"] = _atr
        if m.invalidation is not None:
            snapshot["first_invalidation"] = m.invalidation
        if snapshot.get("horizon") is not None:
            snapshot["first_horizon"] = snapshot["horizon"]
        # E le variabili di quel momento, che una revisione sovrascriverebbe:
        # senza, nessun modello si puo' validare sugli esiti veri (vedi
        # `app.signals.contesto_emissione`). Il contesto si calcola una volta
        # per titolo, alla prima creazione, sulla stessa finestra dello scan.
        if contesto_titolo is None:
            contesto_titolo = _contesto_titolo(ohlcv, stock, mercato)
        snapshot["first_strength"] = m.strength
        snapshot["first_factors"] = dict(m.factors or {})
        snapshot["first_contesto"] = contesto_titolo
        snapshot["first_provenance"] = snapshot.get("provenance")
        # I modelli in prova silenziosa, accanto ad ATR e Forza e NON usati:
        # vedi `app.ml`. Assenti finche' il primo addestramento non c'e'.
        _ombra = ombra.punteggi_per_match(db, m, ctx=contesto_titolo, atr=_atr, close=last_close)
        if _ombra:
            snapshot["first_ombra"] = _ombra
        alert = Alert(
            stock_id=stock.id, trigger_price=last_close,
            signal_date=sig_date, signal_name=m.name,
            snapshot=json.dumps(snapshot),
        )
        db.add(alert)
        _convert_setup(db, alert, m.tone, sig_date, last_close)
        added += 1
    return added


def _convert_setup(
    db: Session, alert: Alert, tone: str, sig_date: date | None, price: float,
) -> None:
    """Chiude l'attesa di un setup su QUESTA rilevazione, qualunque ramo abbia
    preso la riga dell'alert. Le regole (verso, barra successiva all'apertura)
    stanno in `setup_service.convert_setups_for_event`.

    Best-effort: la contabilita' dei setup non deve mai costare un segnale. Il
    flush serve all'alert appena creato, che senza non ha ancora un id."""
    try:
        db.flush()
        from app.services import setup_service
        setup_service.convert_setups_for_event(
            db, alert, signal_date=sig_date, tone=tone, price=price,
        )
    except Exception as e:  # noqa: BLE001
        logger.warning(f"[setups] conversion bookkeeping failed: {e}")


def _iso_to_date(v: object) -> date | None:
    """Date part of an ISO datetime string (e.g. snapshot.first_emitted_at).
    None on missing/unparsable input — unlike `_to_date` it never logs, since
    a legacy snapshot without the key is an expected, silent case."""
    if not v:
        return None
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        return None


def _snapshot_tone(snapshot_str: str | None) -> str | None:
    """Read the stored tone from an Alert.snapshot JSON blob (None on any
    parse failure -- never raises, so dedup can't be derailed by a bad row)."""
    try:
        return json.loads(snapshot_str).get("tone") if snapshot_str else None
    except (ValueError, TypeError, AttributeError):
        return None


def _within_cooldown(prior_date: date | None, sig_date: date | None) -> bool:
    """True when `sig_date` falls within the dedup cooldown window AFTER
    `prior_date`. Two NULL-dated signals share one slot (legacy exact-match
    behavior); a NULL on only one side never collapses."""
    if prior_date is None or sig_date is None:
        return prior_date is None and sig_date is None
    return 0 <= (sig_date - prior_date).days <= settings.signal_dedup_cooldown_days


def _detector_for(name: str):
    return next((d for d in DETECTORS if getattr(d, "name", None) == name), None)
