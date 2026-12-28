"""Alert query and mutation service."""
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

import sqlalchemy
from loguru import logger
from sqlalchemy import Float, and_, asc, desc, func, or_, select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db_json import json_text
from app.core.provenance import OUTCOME_METHOD_VERSION
from app.models import (
    Alert,
    OhlcvDaily,
    PlanOutcome,
    Position,
    SignalOutcome,
    Stock,
    StockSetup,
)
from app.models.stock_setup import STATUS_CONVERTED
from app.services import rilevanza_service, signal_breadth_service

# ⚠️ Il predicato ha un proprietario unico in `ohlcv_service`, accanto a
# `not_quarantined_clause` da cui va tenuto distinto: quella porta anche il
# termine su REPROBE_DAYS e risponde a «vale la pena ritentare il download
# adesso?», quindi un alert oscillerebbe fra «bloccato» e «in maturazione»
# ogni sette giorni a dati fermi.
from app.services.ohlcv_service import (
    QUARANTINE_STREAK,
    series_is_stalled,
)
from app.services.ohlcv_service import (
    series_stalled_clause as _series_stalled_clause,
)

# Columns that the caller may request sorting on.
# confidence/tone live inside Alert.snapshot (JSON text column); extracted at
# query time via the dialect-portable json_text() (json_extract on SQLite,
# ->>'key' on Postgres) so they sort correctly across all rows and backends.
_SORTABLE: dict[str, Any] = {
    # ⚠️ L'istante in cui l'alert e' COMPARSO, cioe' quello su cui poggiano il
    # prezzo d'ingresso e il piano. E' la data che la lista mostra, quindi e'
    # anche quella su cui si ordina: `triggered_at` descrive l'ultima
    # revisione, e ordinandoci sopra tutti i segnali che PERSISTONO finiscono
    # in cima ogni giorno a prescindere da quando sono nati.
    #
    # Fino a FA-100 era il GIORNO del testo di `coalesce(first_emitted_at,
    # triggered_at)`, estratto dal JSON a ogni richiesta: i due campi avevano
    # forme testuali diverse e oltre il decimo carattere non si confrontavano.
    # `emitted_at` e' quella stessa regola in una colonna tipata e indicizzata,
    # quindi si ordina sull'istante; il pareggio lo rompe `Alert.id`.
    "emissione": Alert.emitted_at,
    "triggered_at": Alert.triggered_at,
    "signal_date": Alert.signal_date,
    "ticker": Stock.ticker,
    "trigger_price": Alert.trigger_price,
    "kind": Alert.signal_name,
    "confidence": sqlalchemy.cast(
        json_text(Alert.snapshot, "confidence"), Float
    ),
    # Two-score model. "strength" (Forza) = COALESCE($.strength, $.confidence) so
    # legacy alerts (confidence-only) still sort. "probability" (Probabilita).
    "strength": func.coalesce(
        sqlalchemy.cast(json_text(Alert.snapshot, "strength"), Float),
        sqlalchemy.cast(json_text(Alert.snapshot, "confidence"), Float),
    ),
    "probability": sqlalchemy.cast(
        json_text(Alert.snapshot, "probability"), Float
    ),
    "tone": json_text(Alert.snapshot, "tone"),
    # FA-113: prima i titoli in posizione, poi i preferiti, poi il resto; dentro
    # ogni gruppo dal piu' recente (vedi l'ORDER BY in `list_alerts`).
    "rilevanza": rilevanza_service.peso_sql(Alert.stock_id),
}
_SORTABLE_KEYS = frozenset(_SORTABLE)


def derive_rule_kind(rule_kind: str | None, signal_name: str | None) -> str | None:
    """The UI 'kind' for an alert. Signal-engine alerts use f'signal:{signal_name}'.
    Returns None only for the (currently impossible) case of neither — the frontend
    already tolerates a null kind."""
    if rule_kind is not None:
        return rule_kind
    if signal_name:
        return f"signal:{signal_name}"
    return None


# Signal "nature": continuation (trend-following) vs reversal (mean-reversion).
# chart_pattern is mixed (triangle=continuation, double-top/bottom=reversal) and
# is intentionally excluded from both sets; the UI badge classifies it precisely
# from the chain, but the coarse server-side filter leaves it out.
_CONTINUATION_SIGNALS = {
    "volume_breakout", "high52_momentum", "trend_pullback", "squeeze_expansion",
    "gap_and_go", "adx_confirmation", "sr_flip", "structure_break",
    "hidden_divergence", "pead", "analyst_momentum",
}
_REVERSAL_SIGNALS = {
    "rsi_divergence", "macd_divergence", "oversold_reversal", "candle_reversal",
    "insider_buy",
}


def _apply_filters(
    stmt,
    *,
    stock_id: int | None = None,
    ticker: str | None = None,
    q: str | None = None,
    rule_kind: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    archived: bool | None = None,
    tone: str | None = None,
    confidence_min: float | None = None,
    strength_min: float | None = None,
    probability_min: float | None = None,
    nature: str | None = None,
    outcome: str | None = None,
    horizon: str | None = None,
):
    # ⚠️ `stock_id` prima di `ticker`: il dettaglio titolo conosce l'ID, e due
    # borse possono condividere un simbolo — filtrare per ticker prenderebbe
    # anche gli alert dell'altra quotazione. Il catalogo e' deduplicato su
    # (ticker, exchange), non su ticker.
    if stock_id is not None:
        stmt = stmt.where(Alert.stock_id == stock_id)
    if ticker:
        stmt = stmt.where(func.lower(Stock.ticker) == ticker.lower())
    # `q` is the new column-header search field — substring match on
    # either ticker or name. Replaces the standalone Ticker filter
    # input that the AlertFilters card used to host.
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(Stock.ticker).like(like),
                func.lower(Stock.name).like(like),
            )
        )
    if rule_kind:
        name = rule_kind[len("signal:"):] if rule_kind.startswith("signal:") else rule_kind
        stmt = stmt.where(Alert.signal_name == name)
    # Il periodo filtra sulla NASCITA, cioe' sul giorno che la lista mostra e su
    # cui si ordina (FA-100): sull'ultima revisione «Oggi» mostrava ogni segnale
    # ancora vivo, nato anche settimane prima.
    if date_from:
        stmt = stmt.where(Alert.emitted_at >= date_from)
    if date_to:
        stmt = stmt.where(Alert.emitted_at < date_to)
    if archived is True:
        stmt = stmt.where(Alert.archived_at.isnot(None))
    elif archived is False:
        stmt = stmt.where(Alert.archived_at.is_(None))
    if tone is not None:
        stmt = stmt.where(json_text(Alert.snapshot, "tone") == tone)
    if confidence_min is not None:
        stmt = stmt.where(
            sqlalchemy.cast(json_text(Alert.snapshot, "confidence"), Float)
            >= confidence_min
        )
    if strength_min is not None:
        stmt = stmt.where(
            func.coalesce(
                sqlalchemy.cast(json_text(Alert.snapshot, "strength"), Float),
                sqlalchemy.cast(json_text(Alert.snapshot, "confidence"), Float),
            ) >= strength_min
        )
    if probability_min is not None:
        stmt = stmt.where(
            sqlalchemy.cast(json_text(Alert.snapshot, "probability"), Float)
            >= probability_min
        )
    if nature == "continuazione":
        stmt = stmt.where(Alert.signal_name.in_(_CONTINUATION_SIGNALS))
    elif nature == "inversione":
        stmt = stmt.where(Alert.signal_name.in_(_REVERSAL_SIGNALS))
    # Realised-outcome filter. Rides the LEFT OUTER JOIN on signal_outcomes the
    # list query already carries (at most one row per alert — unique index on
    # alert_id), so no extra join is introduced here. "pending" mirrors the UI's
    # "in maturazione" cell: a SIGNAL alert (name + date present) whose outcome
    # row doesn't exist yet — legacy/price alerts are excluded because they will
    # never mature.
    if outcome == "hit":
        stmt = stmt.where(SignalOutcome.abs_hit == 1)
    elif outcome == "miss":
        stmt = stmt.where(SignalOutcome.abs_hit == 0)
    elif outcome == "pending":
        # ⚠️ Esclude i bloccati. Prima del 2026-09-14 «pending» li comprendeva,
        # cioe' 3.734 alert dei quali 48 non stavano aspettando niente. I due
        # insiemi sono ora DISGIUNTI e la loro somma e' il vecchio totale: se
        # si sovrapponessero, i conteggi dei due stati non tornerebbero e
        # nessuno se ne accorgerebbe leggendo una schermata sola.
        stmt = stmt.where(
            SignalOutcome.alert_id.is_(None),
            Alert.signal_name.is_not(None),
            Alert.signal_date.is_not(None),
            sqlalchemy.not_(_series_stalled_clause()),
        )
    elif outcome == "stalled":
        stmt = stmt.where(
            SignalOutcome.alert_id.is_(None),
            Alert.signal_name.is_not(None),
            Alert.signal_date.is_not(None),
            _series_stalled_clause(),
        )
    # Horizon filter: short | medium | long, from snapshot.horizon — same
    # json_extract shape as the tone filter above.
    if horizon is not None:
        stmt = stmt.where(json_text(Alert.snapshot, "horizon") == horizon)
    return stmt


def _last_bar_dates(db: Session, stock_ids: set[int]) -> dict[int, date]:
    """{stock_id: ultima barra} per i titoli chiesti, in UNA query raggruppata.

    Serve solo ai titoli fermi, ed e' il motivo per cui il chiamante passa un
    insieme ristretto invece dell'intera pagina: in produzione sono 12 su
    1.010, quindi quasi sempre l'insieme e' vuoto e la query non parte.

    ⚠️ La data va MOSTRATA, non solo usata. «Questo segnale non maturera'» e'
    una conclusione; «l'ultima barra e' del 10 luglio» e' un fatto, e chi legge
    puo' verificarlo. E' la stessa distinzione che questo progetto applica ai
    tassi senza campione.
    """
    if not stock_ids:
        return {}
    rows = db.execute(
        select(OhlcvDaily.stock_id, func.max(OhlcvDaily.date))
        .where(OhlcvDaily.stock_id.in_(stock_ids))
        .group_by(OhlcvDaily.stock_id)
    ).all()
    return {int(sid): d for sid, d in rows if d is not None}


def _next_earnings_dates_cached(tickers: set[str]) -> dict[str, date]:
    """{ticker: next_earnings_date} for the given tickers, CACHE-ONLY.

    Delega: il corpo vive in `stock_fundamentals_service`, che possiede la
    cache. Questa lettura aveva un secondo consumatore dal 2026-09-11 — la
    lista setup, che chiede la stessa cosa per una finestra diversa — e due
    copie della stessa regola divergono in silenzio: basta che una smetta di
    tagliare la data a dieci caratteri perche le due pagine mostrino
    trimestrali diverse per lo stesso titolo senza che nessuna delle due lo
    dica. Stessa forma di `lib/money.ts` e di `currency_units`.

    Il nome resta qui perche i due chiamanti interni lo usano; l'import e
    pigro per non appesantire il modulo alert.
    """
    from app.services import stock_fundamentals_service

    return stock_fundamentals_service.next_earnings_dates_cached(tickers)


def list_alerts(
    db: Session,
    *,
    stock_id: int | None = None,
    ticker: str | None = None,
    q: str | None = None,
    rule_kind: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    archived: bool | None = False,
    tone: str | None = None,
    confidence_min: float | None = None,
    strength_min: float | None = None,
    probability_min: float | None = None,
    nature: str | None = None,
    outcome: str | None = None,
    horizon: str | None = None,
    limit: int = 50,
    offset: int = 0,
    sort_by: str = "emissione",
    sort_dir: str = "desc",
    solo_rilevanti: bool = False,
    solo_etoro: bool = False,
    comprimi_giornate: bool = False,
) -> tuple[list[dict[str, Any]], int, bool]:
    """List alerts with stock.ticker. Returns (items, total, has_more).

    `solo_rilevanti` tiene i soli titoli in posizione aperta o fra i preferiti
    (FA-113)."""
    limit = max(1, min(limit, 500))
    # LEFT OUTER JOIN on the outcome warehouse: at most ONE row per alert
    # (unique index on signal_outcomes.alert_id), so the join can't fan out
    # the count or the pagination. Matured signal alerts carry their realised
    # forward outcome; pending/legacy/price alerts get NULLs.
    base = (
        select(
            Alert,
            Stock.ticker.label("ticker"),
            Stock.name.label("name"),
            Stock.currency.label("currency"),
            # Il catalogo SA gia' quali titoli hanno smesso di dare barre — lo
            # scopri' il 2026-08-26 e se ne servi' per smettere di scaricarli.
            # Quella conoscenza non usciva pero' dall'ingestione, quindi il
            # percorso di lettura degli alert continuava a dire «in
            # maturazione» di segnali su titoli morti. Nessuna join in piu':
            # Stock e' gia' unita per il ticker.
            Stock.ohlcv_nodata_streak.label("nodata_streak"),
            SignalOutcome.abs_hit.label("outcome_abs_hit"),
            SignalOutcome.fwd_return.label("outcome_fwd_return"),
            SignalOutcome.horizon_days.label("outcome_horizon_days"),
            SignalOutcome.mkt_neutral_excess.label("outcome_mkt_excess"),
            SignalOutcome.entry_close.label("outcome_entry_close"),
            # ⚠️ L'ENTITA' intera, non dieci colonne sciolte: sono tutte di
            # una riga sola e sfilarle una per una moltiplicherebbe per dieci
            # i punti in cui le due select possono divergere. Un solo `outerjoin`
            # in piu', e l'unicita' su `alert_id` e' imposta dall'indice, quindi
            # non puo' moltiplicare le righe ne' falsare conteggio e pagine.
            PlanOutcome,
        )
        .join(Stock, Stock.id == Alert.stock_id)
        .outerjoin(SignalOutcome, SignalOutcome.alert_id == Alert.id)
        .outerjoin(PlanOutcome, PlanOutcome.alert_id == Alert.id)
    )
    base = _apply_filters(
        base,
        stock_id=stock_id,
        ticker=ticker,
        q=q,
        rule_kind=rule_kind,
        date_from=date_from,
        date_to=date_to,
        archived=archived,
        tone=tone,
        confidence_min=confidence_min,
        strength_min=strength_min,
        probability_min=probability_min,
        nature=nature,
        outcome=outcome,
        horizon=horizon,
    )
    if solo_rilevanti:
        base = base.where(rilevanza_service.filtro_rilevanti(Alert.stock_id))
    if solo_etoro:
        # Solo i titoli che si negoziano su eToro (FA-126).
        from app.services.etoro_catalogo_service import filtro_su_etoro

        base = base.where(filtro_su_etoro(Alert.stock_id))
    if comprimi_giornate:
        # FA-152: le giornate di mercato escono dalla lista nel loro verso,
        # tranne sui titoli in posizione o fra i preferiti.
        from app.services import giornate_mercato_service as gm

        fuori = gm.clausola_esclusione(gm.recenti(db))
        if fuori is not None:
            base = base.where(or_(fuori, rilevanza_service.filtro_rilevanti(Alert.stock_id)))
    count_stmt = select(func.count()).select_from(base.subquery())
    total = int(db.execute(count_stmt).scalar_one())
    # Build ORDER BY: requested column (with NULLS LAST) + stable id tiebreaker.
    sort_col = _SORTABLE.get(sort_by, Alert.emitted_at)
    direction = asc if sort_dir == "asc" else desc
    # Per la rilevanza il peso e' un gruppo, non un ordine: dentro il gruppo
    # vale la data di nascita, piu' recente prima, in entrambi i versi.
    dentro_il_gruppo = [Alert.emitted_at.desc()] if sort_by == "rilevanza" else []
    rows = db.execute(
        base.order_by(direction(sort_col).nullslast(), *dentro_il_gruppo, Alert.id.desc())
        .limit(limit + 1).offset(offset)
    ).all()
    has_more = len(rows) > limit
    page = rows[:limit]
    # Earnings-proximity substrate: one cache-only dict pass over the page's
    # distinct tickers (≤ `limit` lookups, no DB, no network).
    earnings_by_ticker = _next_earnings_dates_cached(
        {ticker_val for _, ticker_val, *_ in page if ticker_val}
    )
    last_bars = _last_bar_dates(
        db,
        {
            row[0].stock_id
            for row in page
            if (row[4] or 0) >= QUARANTINE_STREAK
        },
    )
    origins = _setup_origins(db, [row[0].id for row in page])
    rilevanti = rilevanza_service.titoli_rilevanti(db) if page else {}
    conflitti = _conflitti(db, [row[0] for row in page])
    items = [
        _row_to_item(
            row, earnings_by_ticker.get(row[1]), last_bars.get(row[0].stock_id),
            origins.get(row[0].id),
        )
        | {"rilevanza": rilevanti.get(row[0].stock_id),
           "in_conflitto_con": conflitti.get(row[0].id)}
        for row in page
    ]
    return items, total, has_more


def _setup_origins(db: Session, alert_ids: list[int]) -> dict[int, dict[str, Any]]:
    """Il setup da cui ogni alert e' nato, se ce n'e' uno (FA-066).

    Una query per pagina, non una per riga. Il collegamento esiste da FA-061 —
    `StockSetup.converted_alert_id` — ma usciva solo dalla lista dei setup, che
    e' PAGINATA: cercarlo li' dal dialogo di un alert avrebbe mancato in
    silenzio ogni setup oltre la cinquantesima riga.

    Se due episodi sono confluiti nello stesso alert si tiene quello visto per
    PRIMO: e' il preavviso piu' lungo, cioe' la risposta alla domanda che il
    collegamento pone — «me l'aveva annunciato, e con quanto anticipo?».
    """
    if not alert_ids:
        return {}
    rows = db.execute(
        select(
            StockSetup.converted_alert_id, StockSetup.id, StockSetup.detector,
            StockSetup.first_seen_at, StockSetup.lead_days,
            StockSetup.converted_signal_date,
        )
        # ⚠️ Solo le conversioni VALIDE: un episodio chiuso come `mislinked`
        # conserva il puntatore per verifica, ma quell'alert non ne e' nato.
        .where(
            StockSetup.converted_alert_id.in_(alert_ids),
            StockSetup.status == STATUS_CONVERTED,
        )
        .order_by(StockSetup.first_seen_at.asc(), StockSetup.id.asc())
    ).all()
    out: dict[int, dict[str, Any]] = {}
    for alert_id, setup_id, detector, first_seen, lead, event_date in rows:
        out.setdefault(alert_id, {
            "setup_id": setup_id, "detector": detector,
            "first_seen_at": first_seen, "lead_days": lead,
            # La barra dell'evento che ha convertito il setup: puo' essere
            # precedente alla data che l'alert mostra oggi.
            "converted_signal_date": event_date,
        })
    return out


def _piano_dict(piano: PlanOutcome | None) -> dict[str, Any] | None:
    """L'esito di piano di un alert, o None quando non ne ha uno.

    ⚠️ None e' il caso ORDINARIO e non un dato mancante: un piano nasce solo
    se il detector ha emesso un livello di invalidazione, e si risolve solo
    quando il prezzo tocca una gamba o l'orizzonte passa. Sei detector su
    diciassette non emettevano un livello, quindi i loro alert non hanno un
    piano da misurare e non lo avranno mai.
    """
    if piano is None:
        return None
    return {
        "esito": piano.esito,
        "resolved_date": piano.resolved_date,
        "entry_date": piano.entry_date,
        "entry": piano.entry,
        "stop": piano.stop,
        "tp1": piano.tp1,
        "tp2": piano.tp2,
        "r": piano.r,
        "r_multiple": piano.r_multiple,
        "bars_to_outcome": piano.bars_to_outcome,
        "horizon_days": piano.horizon_days,
        "mae_r": piano.mae_r,
        "mfe_r": piano.mfe_r,
        "peak_fraction": piano.peak_fraction,
        "peak_date": piano.peak_date,
        "close_fraction": piano.close_fraction,
        "tp2_reached": piano.tp2_reached,
        # Il primo tocco di ciascuna gamba NELL'ORIZZONTE, anche dopo la
        # chiusura: e' la sola diagnosi che questo magazzino sa dare.
        "stop_hit_date": piano.stop_hit_date,
        "tp1_hit_date": piano.tp1_hit_date,
        "tp2_hit_date": piano.tp2_hit_date,
    }


def _row_to_item(
    row: Any,
    next_earnings: date | None,
    series_last_bar: date | None = None,
    setup_origin: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Una riga della query joined -> il dict che l'API serializza.

    Estratto da `list_alerts` quando e nato `get_alert_detail`: due percorsi
    che costruiscono a mano la stessa forma divergono, e qui la divergenza
    sarebbe silenziosa — il frontend riceverebbe un alert con meno campi solo
    quando lo apre da una posizione invece che dalla lista.
    """
    (alert, ticker_val, name_val, currency_val, nodata_streak,
     o_hit, o_fwd, o_horizon, o_mkt, o_entry, piano) = row
    return {
        "id": alert.id,
        "rule_kind": derive_rule_kind(None, alert.signal_name),
        "stock_id": alert.stock_id,
        "ticker": ticker_val,
        "name": name_val,
        # La valuta di QUOTAZIONE del titolo, grezza. ⚠️ Senza, ogni prezzo di
        # un segnale veniva reso con `$`: misurato in produzione, 2.669 alert
        # su 8.905 — il 30% — sono su titoli non quotati in dollari.
        #
        # Non normalizzata qui: `GBp` -> `GBP` e la regola dell'ETICHETTA, e la
        # possiede `currency_units.major_unit_currency` sul backend e
        # `displayCurrency` su ogni percorso di resa. Applicarla anche qui
        # darebbe due proprietari alla stessa regola.
        "currency": currency_val,
        "triggered_at": alert.triggered_at,
        "signal_date": alert.signal_date,
        "trigger_price": float(alert.trigger_price),
        "snapshot": alert.snapshot,
        "read_at": alert.read_at,
        "archived_at": alert.archived_at,
        # Realised outcome (signal_outcomes warehouse). All None while
        # the signal is still maturing (or for legacy/price alerts) —
        # the UI shows "in corso" for pending signal alerts.
        "outcome_hit": bool(o_hit) if o_hit is not None else None,
        "outcome_fwd_return": round(float(o_fwd), 4) if o_fwd is not None else None,
        "outcome_horizon_days": int(o_horizon) if o_horizon is not None else None,
        "outcome_mkt_excess": round(float(o_mkt), 4) if o_mkt is not None else None,
        # ⚠️ None quando l'esito non c'e', mai il prezzo dell'alert:
        # riempirlo col trigger_price renderebbe i due campi sempre uguali
        # e il confronto sempre vero, e questo campo esiste per mostrare
        # una DIVERGENZA.
        "outcome_entry_close": float(o_entry) if o_entry is not None else None,
        # ⚠️ L'ALTRA domanda, e non la stessa misurata meglio:
        #
        #   outcome_*   la DIREZIONE ha pagato a orizzonte fisso? (signal_outcomes)
        #   plan        il PIANO si sarebbe chiuso in guadagno?   (plan_outcomes)
        #
        # Un segnale puo' prendere il target in tre sedute e finire
        # l'orizzonte sotto il prezzo d'ingresso: il primo lo chiama
        # «mancato», il secondo «target», e sono entrambi veri. Restano due
        # campi perche' fonderli cambierebbe in silenzio il significato di
        # ogni numero d'efficacia gia' a schermo — calibrazione, monitor di
        # deriva, cubo dei detector e curva di equity sono tutti costruiti
        # sulla chiusura a orizzonte fisso.
        "plan": _piano_dict(piano),
        # La serie prezzi del titolo si e' fermata: l'alert senza esito non
        # sta aspettando l'orizzonte, non lo raggiungera'. Vedi
        # `_series_stalled_clause`. La DATA accompagna sempre la bandiera:
        # senza, e' una conclusione che chi legge non puo' controllare.
        "series_stalled": series_is_stalled(nodata_streak),
        "series_last_bar": series_last_bar,
        # Earnings-proximity risk flag (cache-only; null when the
        # fundamentals cache is cold for the ticker).
        "next_earnings_date": next_earnings,
        # Il setup che si e' convertito in questo segnale (FA-066). None e' il
        # caso comune e non un dato mancante: la maggior parte dei segnali
        # scatta senza essere stata preceduta da un setup.
        "setup_origin": setup_origin,
    }


def get_alert_detail(db: Session, alert_id: int) -> dict[str, Any] | None:
    """Un solo alert, nella STESSA forma della lista.

    Serve a raggiungere un segnale per id — da una posizione, che porta
    `alert_id` nel proprio payload — senza dipendere da quale pagina della
    lista lo contenga.

    ⚠️ Nessun filtro su `archived`. Un segnale archiviato ha comunque generato
    la posizione che si sta guardando, e nasconderlo qui riprodurrebbe in
    piccolo il difetto che il magazzino esiti ha gia pagato in grande: filtrare
    una misura su un campo che scrive l'UTENTE. L'archiviazione traccia l'eta,
    non la rilevanza.
    """
    row = db.execute(
        select(
            Alert,
            Stock.ticker.label("ticker"),
            Stock.name.label("name"),
            Stock.currency.label("currency"),
            # Il catalogo SA gia' quali titoli hanno smesso di dare barre — lo
            # scopri' il 2026-08-26 e se ne servi' per smettere di scaricarli.
            # Quella conoscenza non usciva pero' dall'ingestione, quindi il
            # percorso di lettura degli alert continuava a dire «in
            # maturazione» di segnali su titoli morti. Nessuna join in piu':
            # Stock e' gia' unita per il ticker.
            Stock.ohlcv_nodata_streak.label("nodata_streak"),
            SignalOutcome.abs_hit.label("outcome_abs_hit"),
            SignalOutcome.fwd_return.label("outcome_fwd_return"),
            SignalOutcome.horizon_days.label("outcome_horizon_days"),
            SignalOutcome.mkt_neutral_excess.label("outcome_mkt_excess"),
            # ⚠️ La stessa colonna della lista. `_row_to_item` ha DUE
            # chiamanti, ed e' il motivo per cui esiste: aggiungerla a uno
            # solo qui non diverge in silenzio, esplode — che e' cio' che
            # un serializzatore unico compra.
            SignalOutcome.entry_close.label("outcome_entry_close"),
            PlanOutcome,
        )
        .join(Stock, Stock.id == Alert.stock_id)
        .outerjoin(SignalOutcome, SignalOutcome.alert_id == Alert.id)
        .outerjoin(PlanOutcome, PlanOutcome.alert_id == Alert.id)
        .where(Alert.id == alert_id)
    ).first()
    if row is None:
        return None
    earnings = _next_earnings_dates_cached({row[1]} if row[1] else set())
    last_bars = _last_bar_dates(
        db, {row[0].stock_id} if (row[4] or 0) >= QUARANTINE_STREAK else set()
    )
    return _row_to_item(
        row, earnings.get(row[1]), last_bars.get(row[0].stock_id),
        _setup_origins(db, [row[0].id]).get(row[0].id),
    ) | {"in_conflitto_con": _conflitti(db, [row[0]]).get(row[0].id)}


def _conflitti(db: Session, alerts: list[Alert]) -> dict[int, dict[str, Any]]:
    """L'alert di verso opposto sullo stesso titolo, per ciascuno (FA-151)."""
    trovati = signal_breadth_service.conflitti_per(db, [
        (a.id, a.stock_id, signal_breadth_service.tone_of(a), a.emitted_at) for a in alerts
    ])
    return {
        aid: {"alert_id": c.alert_id, "signal_name": c.signal_name, "tone": c.tone}
        for aid, c in trovati.items()
    }


def get_alert(db: Session, alert_id: int) -> Alert | None:
    return db.execute(select(Alert).where(Alert.id == alert_id)).scalar_one_or_none()


def patch_alert(
    db: Session, alert_id: int, *, archived: bool | None = None
) -> Alert | None:
    a = get_alert(db, alert_id)
    if a is None:
        return None
    now = datetime.now(UTC)
    if archived is True:
        a.archived_at = now
    elif archived is False:
        a.archived_at = None
    db.commit()
    db.refresh(a)
    return a


def archive_concluded_alerts(db: Session, *, now: datetime | None = None) -> int:
    """Auto-archive CONCLUDED alerts at scan end. Returns rows archived.

    Concluded = three things at once:

    - the outcome row exists (its Esito is final);
    - the signal_date has left the confluence active window
      (`settings.signal_max_age_days`, the cutoff compute_confluence uses);
    - the horizon is over FROM THE BAR THE ALERT SHOWS, counted in stored bars
      with the clock the scan's dedup uses (`barre_per_concludere`).

    ⚠️ The third is not implied by the first. An outcome is measured from the day
    the alert appeared, while every amend moves `signal_date` forward: an alert
    amended for weeks has its Esito and is still live. Archiving it took it off
    the feed AND swallowed its next detection, because the scan never revives an
    archived row (2026-12-23 to 28).

    Such rows are pure history: they no longer refresh, can't join a confluence
    cluster, and only clutter the active feed. Gated by
    `settings.auto_archive_concluded`.
    """
    if not settings.auto_archive_concluded:
        return 0
    from app.signals.signal_scan_service import barre_per_concludere

    now = now or datetime.now(UTC)
    cutoff = now.date() - timedelta(days=settings.signal_max_age_days)
    # One aggregate on the (stock_id, date) primary key; the horizon depends on
    # the detector, so the comparison is made here. Counted from the alert's own
    # bar, minus one, exactly like `_orizzonte_concluso`: after a repair that bar
    # may be gone from the series, and `>` alone would run one bar ahead.
    rows = db.execute(
        select(Alert.id, Alert.signal_name, func.count(OhlcvDaily.date))
        .join(SignalOutcome, SignalOutcome.alert_id == Alert.id)
        .join(OhlcvDaily, and_(OhlcvDaily.stock_id == Alert.stock_id,
                               OhlcvDaily.date >= Alert.signal_date))
        .where(Alert.archived_at.is_(None), Alert.signal_date < cutoff)
        .group_by(Alert.id, Alert.signal_name)
    ).all()
    concluded = [aid for aid, name, bars in rows if bars - 1 >= barre_per_concludere(name)]
    if concluded:
        db.execute(update(Alert).where(Alert.id.in_(concluded)).values(archived_at=now))
        logger.info(f"[alerts] auto-archived {len(concluded)} concluded alert(s) older than {cutoff}")
    db.commit()
    return len(concluded)


def bulk_action(db: Session, ids: list[int], action: str) -> int:
    """Apply bulk action (archive, unarchive). Returns affected count."""
    if not ids:
        return 0
    now = datetime.now(UTC)
    if action == "archive":
        stmt = update(Alert).where(Alert.id.in_(ids)).values(archived_at=now)
    elif action == "unarchive":
        stmt = update(Alert).where(Alert.id.in_(ids)).values(archived_at=None)
    else:
        raise ValueError(f"unknown action: {action}")
    res = db.execute(stmt)
    db.commit()
    return res.rowcount or 0


# ---------------------------------------------------------------------------
# Duplicate-alert reconciliation (FA-052)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class DuplicateGroup:
    """One event that the warehouse holds several times.

    `original_id` is the EARLIEST-BORN row (`emitted_at`) — the one that
    recorded the event when it happened. `blockers` is why this group must not be
    reconciled without a person looking: a non-empty list is data, not a
    failure.
    """

    stock_id: int
    ticker: str
    detector: str
    signal_date: date
    tone: str | None
    original_id: int
    excess_ids: list[int]
    blockers: list[str]


def find_duplicate_alert_groups(db: Session) -> list[DuplicateGroup]:
    """Rows that are re-readings of one event: same stock, detector, bar, tone.

    Until 2026-09-14 `evaluate_signals` minted a row on every scan pass once
    the event's outcome had matured — the freeze guard dropped out of the whole
    dedup block, so "don't amend" became "insert". FA-051 closed that; this
    finds the residue.

    ⚠️ A different BAR is a different event and is never grouped here. In
    production 82 pairs of distinct dates sit inside the cooldown against 668
    same-bar rows, and collapsing them would destroy real signals.

    Grouping happens in Python rather than SQL: this is a repair path over a
    table in the thousands, and the key includes a JSON field, so the portable
    version costs far more legibility than the one query saves.
    """
    rows = db.execute(
        select(Alert.id, Alert.stock_id, Alert.signal_name, Alert.signal_date,
               json_text(Alert.snapshot, "tone"), Alert.emitted_at, Stock.ticker)
        .join(Stock, Stock.id == Alert.stock_id)
        .where(Alert.signal_date.is_not(None))
        .order_by(Alert.emitted_at.asc(), Alert.id.asc())
    ).all()

    by_key: dict[tuple, list[tuple]] = {}
    for r in rows:
        by_key.setdefault((r.stock_id, r.signal_name, r.signal_date, r[4]), []).append(r)
    dupes = {k: v for k, v in by_key.items() if len(v) > 1}
    if not dupes:
        return []

    # Rows already ordered by birth, so [0] is the original.
    originals = {v[0].id for v in dupes.values()}
    excess = {r.id for v in dupes.values() for r in v[1:]}

    # The two SET NULL references. They are the dangerous ones precisely
    # because a blind delete would raise nothing: a position would lose its
    # provenance and a setup its conversion, `lead_days` included.
    with_position = set(db.execute(
        select(Position.alert_id).where(Position.alert_id.in_(excess))
    ).scalars().all())
    with_setup = set(db.execute(
        select(StockSetup.converted_alert_id)
        .where(StockSetup.converted_alert_id.in_(excess))
    ).scalars().all())

    # ⚠️ An original whose outcome was labelled by an older method and never
    # realigned. Since 2026-12-23 an outcome is measured from the day its alert
    # APPEARED, which no later refresh can move, so the original's measurement
    # is the right one to keep — once `riallinea_esiti` has re-measured it.
    # Until then it may still start from another bar: refuse and report instead
    # of keeping the wrong number.
    misaligned = set(db.execute(
        select(SignalOutcome.alert_id)
        .where(SignalOutcome.alert_id.in_(originals),
               func.coalesce(SignalOutcome.method_version, "") != OUTCOME_METHOD_VERSION)
    ).scalars().all())

    out: list[DuplicateGroup] = []
    for (stock_id, detector, signal_date, tone), group in dupes.items():
        excess_ids = [r.id for r in group[1:]]
        blockers: list[str] = []
        if any(i in with_position for i in excess_ids):
            blockers.append("posizione")
        if any(i in with_setup for i in excess_ids):
            blockers.append("setup")
        if group[0].id in misaligned:
            blockers.append("esito-disallineato")
        out.append(DuplicateGroup(
            stock_id=stock_id, ticker=group[0].ticker, detector=detector,
            signal_date=signal_date, tone=tone,
            original_id=group[0].id, excess_ids=excess_ids, blockers=blockers,
        ))
    out.sort(key=lambda g: (-len(g.excess_ids), g.ticker, g.signal_date))
    return out
