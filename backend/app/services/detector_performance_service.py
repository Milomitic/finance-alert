"""Detector performance explorer — read-only aggregation over `signal_outcomes`.

The outcome warehouse (`app/models/signal_outcome.py`) supports slices the UI
never exposed: hit-rate per detector × regime-at-signal × tone × strength band.
This service computes that whole cube in one pass:

  • per detector, an OVERALL total plus three orthogonal breakdowns:
      - regime_at_signal  (bull / bear / n-d — old rows predate the column)
      - tone              (bull / bear)
      - strength band     (<60 / 60-74 / >=75 / n-d for null strength)
  • per cell: n, absolute hit-rate, market-neutral hit-rate (over rows where
    `mkt_neutral_hit` is not null — the universe benchmark can be missing),
    and the mean forward return.

HONESTY GUARDRAIL: every cell carries `low_confidence: effective_n < min_n`
(default 30, counted in INDEPENDENT WINDOWS rather than rows —
the same basis the Wilson interval is sized on, so the badge and the interval
cannot answer differently) — the UI must render thin cells as suggestive, not
conclusive.
The `meta` envelope states the warehouse's actual coverage (total rows,
detectors present vs the 17-detector universe, date range) because the
warehouse is young: long-horizon (63d) outcomes mature months after their
signals, so entire detectors are still absent. Saying so beats implying
completeness.

Read-only, no caching: the warehouse is small (~4.9k rows today, one row per
matured signal alert ever) and grows by a handful per scan, so a single column
SELECT + in-Python bucketing is microseconds — far below caching territory.

ARCHIVED ALERTS ARE INCLUDED, and that reverses the original design. This
excluded them until 2026-09-05, reading archival as "user flagged it
irrelevant". Measured against production, the filter left this cube able to
see 19 of the warehouse's 4,880 matured outcomes. Archival tracks AGE rather
than quality — 99% of May's alerts were archived, 68% of June's, 36% of
August's, 0% of September's — and maturation tracks age as well, so the two
conditions select opposite ends of one axis. Beyond the sample loss it is the
wrong variable in principle: efficacy is a property of the engine, and a
number that moves when someone clears their inbox is not measuring it.

All rates are PERCENTAGES (0..100) to match the calibration artifact and the
rest of the platform UI; `avg_fwd_return` is likewise a percentage (the stored
`fwd_return` is a ratio).

REPLAY SEGMENT (B4-5): the four most-fired 63d detectors have ZERO live
warehouse rows (first maturations ~mid-August 2026). The historical-replay
backfill (`app.scripts.backfill_replay_outcomes`) fills that gap — but since
`signal_outcomes.alert_id` is a non-nullable FK, its output lives in an
artifact (`app/data/replay_outcomes_summary.json`) instead of table rows.
This service merges it as a SEPARATE `replay` block in the response: same
cell shape as the live cube, `low_confidence` stamped at read time against
the caller's min_n, and NEVER mixed into the live hit rates (the replay has
no emission-gate survivorship of the live path). Missing artifact → the
block is None and `meta.replay_available` is False.
"""
from __future__ import annotations

import json
from collections import Counter, defaultdict
from collections.abc import Callable, Sequence
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import SignalOutcome
from app.signals.horizon import _PRIOR
from app.stats.sizing import (
    blocco_di_ogni_data,
    independent_blocks,
    sized_interval,
    tasso_per_giorno,
)

# Replay artifact written by `app.scripts.backfill_replay_outcomes`.
# Module-level so tests can monkeypatch it to a tmp path.
_REPLAY_ARTIFACT = Path(__file__).resolve().parent.parent / "data" / "replay_outcomes_summary.json"

# Honesty floor: cells with fewer matured outcomes than this are flagged
# `low_confidence` (mirrors signal_drift_service._DEFAULT_MIN_N = 30).
_DEFAULT_MIN_N = 30

# Fixed bucket orders so the UI renders stable columns. "n/d" (non disponibile)
# collects rows where the dimension is null: legacy alerts without a stored
# strength, and outcome rows whose regime couldn't be computed (no EMA200).
_REGIME_ORDER: tuple[str, ...] = ("bull", "bear", "flat", "n/d")
_TONE_ORDER: tuple[str, ...] = ("bull", "bear")
_STRENGTH_ORDER: tuple[str, ...] = ("<60", "60-74", ">=75", "n/d")


def _strength_band(strength: int | None) -> str:
    """Bucket a Forza value: <60 / 60-74 / >=75, null → 'n/d'."""
    if strength is None:
        return "n/d"
    if strength < 60:
        return "<60"
    if strength < 75:
        return "60-74"
    return ">=75"


# Signals are stamped with CALENDAR dates; horizons are counted in TRADING
# bars. 21 trading days is 30 calendar days at the 7/5 weekday factor.
# `independent_blocks` e `sized_interval` vivevano qui e sono passate a
# `app.stats.sizing` (FA-053): il monitor di drift ne aveva bisogno e non
# poteva importarle da qui, perche' questo modulo importava `wilson_interval`
# dal monitor. Restano importate sopra, quindi i chiamanti non cambiano.


def _cell(key: str, rows: Sequence, min_n: int) -> dict:
    """Aggregate one bucket of outcome rows into a display cell.

    `mkt_neutral_hit_rate` is computed ONLY over rows that carry a market-
    neutral label (the universe benchmark can be missing for a trigger date);
    when none do, it is None rather than a misleading 0.
    """
    n = len(rows)
    abs_rate = sum(r.abs_hit for r in rows) / n * 100.0
    labeled = [r for r in rows if r.mkt_neutral_hit is not None]
    mkt_rate = (
        sum(r.mkt_neutral_hit for r in labeled) / len(labeled) * 100.0
        if labeled
        else None
    )
    avg_fwd = sum(r.fwd_return for r in rows) / n * 100.0  # ratio → percent

    # Conservative: the widest horizon in the bucket sets the overlap window.
    horizon = max((r.horizon_days for r in rows), default=21)
    eff_n = independent_blocks([r.signal_date for r in rows], horizon)

    # The interval is sized on the independence of the LABELED rows only —
    # they are the sample the market-neutral rate is drawn from, and an
    # unlabeled row lends it no evidence. Usually the two counts coincide;
    # when they don't, using the larger one would overstate the precision of
    # a rate it did not contribute to.
    if mkt_rate is None:
        ci_low = ci_high = verdict = None
    else:
        ci_low, ci_high = sized_interval(
            rate_pct=mkt_rate,
            effective_n=independent_blocks([r.signal_date for r in labeled], horizon),
        )
        # A verdict only where the interval clears the coin flip outright.
        # Everything else is "inconclusive" — deliberately NOT the
        # coinflip/negative/edge vocabulary of `calibration_map.quality_tag`,
        # which keys on a point estimate above 52 with no sample behind it.
        # Same word, different bar, same screen would be worse than no word.
        verdict = (
            "above" if ci_low > 50.0 else "below" if ci_high < 50.0 else "inconclusive"
        )

    # Lo stesso tasso con ogni GIORNO a peso uguale (FA-140): un giorno con
    # trecento segnali e' il mercato di quel giorno visto trecento volte, e
    # nella media per riga pesa quanto un mese tranquillo.
    per_giorno, giorni = tasso_per_giorno(
        [(r.signal_date, r.mkt_neutral_hit) for r in labeled]
    )

    return {
        "key": key,
        "n": n,
        "giorni": giorni,
        "mkt_neutral_hit_rate_per_giorno": per_giorno,
        "effective_n": eff_n,
        # Travels with the count because it EXPLAINS it: over one identical
        # span, a 5-day detector yields ~16 independent windows and a 63-day
        # one yields 1. Without the horizon the column reads as arbitrary.
        "horizon_days": horizon,
        "abs_hit_rate": round(abs_rate, 1),
        "mkt_neutral_hit_rate": round(mkt_rate, 1) if mkt_rate is not None else None,
        "skill_ci_low": ci_low,
        "skill_ci_high": ci_high,
        "skill_verdict": verdict,
        "avg_fwd_return": round(avg_fwd, 2),
        # Counted in INDEPENDENT WINDOWS, not rows — the same basis the
        # Wilson interval above is sized on. It keyed on the raw row count
        # until 2026-09-08, so candle_reversal rendered "1884 esiti · 16
        # finestre · 23.6-67.4" with no low-n badge: "sample is fine" printed
        # beside an interval 44 points wide. Two honesty guardrails in one
        # cell, disagreeing, and the weaker one wore the badge.
        #
        # It is now true for every live cell, and that is the FINDING rather
        # than a regression — CLAUDE.md already states all 16 detectors are
        # inconclusive on this warehouse. What had to change with it is the
        # UI's greying: a flag that is always on cannot also dim every cell.
        "low_confidence": eff_n < min_n,
    }


def _breakdown(
    rows: Sequence, key_fn: Callable, order: tuple[str, ...], min_n: int
) -> list[dict]:
    """Bucket `rows` by `key_fn` and emit cells in the fixed `order`, skipping
    empty buckets (the UI renders only what exists)."""
    groups: dict[str, list] = defaultdict(list)
    for r in rows:
        groups[key_fn(r)].append(r)
    return [_cell(k, groups[k], min_n) for k in order if k in groups]


def _load_replay_summary() -> dict | None:
    """Read the replay artifact (None on absent/corrupt/empty — the segment
    simply doesn't render, mirroring calibration_map's degrade-gracefully
    convention). Read per call, not cached: the file is a few KB and the
    endpoint is on-demand — consistent with this module's no-caching stance."""
    try:
        if not _REPLAY_ARTIFACT.exists():
            return None
        data = json.loads(_REPLAY_ARTIFACT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or not isinstance(data.get("detectors"), dict):
        return None
    return data if data["detectors"] else None


def _replay_cell(cell: dict, min_n: int) -> dict:
    """Stamp `low_confidence` on an artifact cell at read time (the artifact
    stores only the counts/rates — the honesty floor is the caller's)."""
    return {**cell, "low_confidence": int(cell.get("n", 0)) < min_n}


def _replay_block(summary: dict, min_n: int) -> dict:
    """Shape the artifact into the response's `replay` segment. Detectors
    sorted by descending total n like the live list."""
    detectors: list[dict] = []
    for name, block in sorted(
        summary["detectors"].items(),
        key=lambda kv: (-int(kv[1].get("total", {}).get("n", 0)), kv[0]),
    ):
        detectors.append({
            "detector": name,
            "total": _replay_cell(block.get("total", {"key": "totale", "n": 0}), min_n),
            "by_regime": [_replay_cell(c, min_n) for c in block.get("by_regime", [])],
            "by_tone": [_replay_cell(c, min_n) for c in block.get("by_tone", [])],
            "by_strength": [_replay_cell(c, min_n) for c in block.get("by_strength", [])],
        })
    return {
        "generated_at": summary.get("generated_at"),
        "n_signals": int(summary.get("n_signals", 0)),
        "date_min": summary.get("date_min"),
        "date_max": summary.get("date_max"),
        "params": summary.get("params"),
        "detectors": detectors,
    }


#: L'orizzonte dell'aggregato `overall` (vedi `compute_detector_performance`).
OVERALL_HORIZON_DAYS = 21


def compute_detector_performance(db: Session, *, min_n: int = _DEFAULT_MIN_N) -> dict:
    """The full detector × regime × tone × strength-band performance cube.

    Returns {"meta": {...}, "detectors": [...]} matching
    `app.schemas.platform.DetectorPerformanceOut`. Detectors are sorted by
    descending total n (the best-evidenced first). Read-only.
    """
    rows = db.execute(
        select(
            SignalOutcome.detector,
            SignalOutcome.regime_at_signal,
            SignalOutcome.tone,
            SignalOutcome.strength,
            SignalOutcome.abs_hit,
            SignalOutcome.mkt_neutral_hit,
            SignalOutcome.fwd_return,
            SignalOutcome.signal_date,
            SignalOutcome.horizon_days,
            SignalOutcome.method_version,
        )
    ).all()

    by_detector: dict[str, list] = defaultdict(list)
    for r in rows:
        by_detector[r.detector].append(r)
    # Lo stesso detector a 1, 5, 21 e 63 sedute, col controllo abbinato
    # (FA-138, FA-139). Tabella separata: vedi `app.models.esito_orizzonte`.
    from app.services.esiti_orizzonti_service import celle_per_detector
    per_orizzonte = celle_per_detector(db, min_n=min_n)

    detectors: list[dict] = []
    for name, det_rows in sorted(
        by_detector.items(), key=lambda kv: (-len(kv[1]), kv[0])
    ):
        detectors.append({
            "detector": name,
            "total": _cell("totale", det_rows, min_n),
            "by_regime": _breakdown(
                det_rows, lambda r: r.regime_at_signal or "n/d", _REGIME_ORDER, min_n
            ),
            "by_tone": _breakdown(det_rows, lambda r: r.tone, _TONE_ORDER, min_n),
            "by_strength": _breakdown(
                det_rows, lambda r: _strength_band(r.strength), _STRENGTH_ORDER, min_n
            ),
            "per_orizzonte": per_orizzonte.get(name, []),
        })

    # Replay segment (B4-5): additive, clearly labeled, never blended into
    # the live cells above.
    replay_summary = _load_replay_summary()

    dates = [r.signal_date for r in rows]
    meta = {
        "total_rows": len(rows),
        "n_detectors": len(by_detector),
        # The full detector universe (17) — so the UI can say "9/17 coperti"
        # instead of implying the table is complete.
        "n_detectors_universe": len(_PRIOR),
        "date_min": min(dates).isoformat() if dates else None,
        "date_max": max(dates).isoformat() if dates else None,
        "min_n": min_n,
        "computed_at": datetime.now(UTC).isoformat(),
        "replay_available": replay_summary is not None,
        # Quanti esiti per metodo di etichettatura. «non registrata» = righe
        # maturate prima che il metodo si scrivesse: un'altra popolazione.
        "method_versions": {
            (k or "non registrata"): n
            for k, n in Counter(r.method_version for r in rows).items()
        },
    }
    return {
        "meta": meta,
        # L'aggregato per le metriche in evidenza sopra la tabella dei segnali,
        # su UN orizzonte. ⚠️ Mescolarli e' stato provato in produzione e non
        # regge: `_cell` conta le finestre indipendenti sull'orizzonte piu'
        # lungo presente (63 giorni), quindi 4.830 esiti diventavano 2
        # finestre e l'intervallo 9-90% — vero e inutile. 21 giorni e'
        # l'orizzonte con piu' esiti.
        "overall": _cell("totale", orizzonte, min_n) if (
            orizzonte := [r for r in rows if r.horizon_days == OVERALL_HORIZON_DAYS]
        ) else None,
        "detectors": detectors,
        "replay": _replay_block(replay_summary, min_n) if replay_summary else None,
    }


def _a_seguirlo(r) -> float:
    """`fwd_return` is the UNDERLYING's return: following a bear signal on a
    stock that fell is a gain, so it flips by tone, as `abs_hit` and
    `mkt_neutral_excess` already do at maturation."""
    return r.fwd_return if r.tone == "bull" else -r.fwd_return


def _resa_media(rese: Sequence[float]) -> float:
    """La media a pesi uguali, zero se non c'e' niente. Ogni perdita si ferma
    alla quota investita: un ribassista su un titolo raddoppiato la azzera, non
    toglie anche il resto (il broker chiude prima)."""
    return sum(max(r, -1.0) for r in rese) / len(rese) if rese else 0.0


def _dopo_la_finestra(capitale: float, rese: Sequence[float]) -> float:
    """Il capitale dopo una finestra. Finito, resta finito: la finestra dopo non
    ha piu' niente da investire. «Finito» si legge con le cifre che la curva
    mostra: 1 - 0,7 - 0,3 in virgola mobile lascia un residuo sopra zero."""
    return max(0.0, capitale + _resa_media(rese)) if round(capitale, 4) > 0 else 0.0


def compute_equity_curve(
    db: Session,
    *,
    horizon_days: int = 21,
    detector: str | None = None,
    tone: str | None = None,
    regime: str | None = None,
    strength_min: int | None = None,
) -> dict:
    """Che cosa avrebbe reso seguire i segnali maturati che passano i filtri.

    A capitale FISSO, per finestre indipendenti: in ogni finestra lunga un
    orizzonte il capitale si divide in parti uguali fra i suoi segnali, il
    risultato e' la loro media, e i risultati delle finestre si SOMMANO. Le
    finestre sono quelle che dimensionano i verdetti (`blocco_di_ogni_data`).

    La curva comincia dal capitale, 1,0, e si ferma a zero: sommando le finestre
    andrebbe sotto, cioe' continuerebbe a scommettere soldi finiti. Il ribasso
    massimo e' in % del massimo toccato, quindi non puo' superare il 100%.

    ⚠️ Fino al 2026-12-23 si reinvestiva tutto su ogni segnale in sequenza, come
    se migliaia di operazioni sovrapposte venissero una dopo l'altra. In
    produzione usciva un ribasso massimo del 102% e, filtrando una divergenza,
    un guadagno di 951 miliardi per cento. Bastava un ribassista su un titolo
    salito del 129% a rendere negativo un fattore, e da li' in poi ogni segnale
    contava al contrario.

    Due curve, entrambe col segno del tono: assoluta (il movimento del titolo
    per un rialzista, il suo opposto per un ribassista) e al netto del mercato.
    Senza costi ne' leva: resta un'illustrazione, non un conto replicabile."""
    stmt = (
        select(
            SignalOutcome.signal_date,
            SignalOutcome.fwd_return,
            SignalOutcome.mkt_neutral_excess,
            SignalOutcome.abs_hit,
            # Needed to sign the absolute leg: `fwd_return` is the underlying's
            # return, and following a bear signal on a stock that fell is a
            # gain. Without it the curve contradicted the win rate beside it.
            SignalOutcome.tone,
        )
        .where(SignalOutcome.horizon_days == horizon_days)
        .order_by(SignalOutcome.signal_date.asc(), SignalOutcome.id.asc())
    )
    if detector:
        stmt = stmt.where(SignalOutcome.detector == detector)
    if tone in ("bull", "bear"):
        stmt = stmt.where(SignalOutcome.tone == tone)
    if regime in ("bull", "bear", "flat"):
        stmt = stmt.where(SignalOutcome.regime_at_signal == regime)
    if strength_min is not None:
        stmt = stmt.where(SignalOutcome.strength >= strength_min)

    rows = db.execute(stmt).all()

    finestre: dict[int, list] = {}
    for blocco, r in zip(blocco_di_ogni_data([r.signal_date for r in rows], horizon_days), rows, strict=True):
        finestre.setdefault(blocco, []).append(r)

    eq = eqmn = peak = 1.0
    max_dd = 0.0
    points: list[dict] = []
    if rows:
        points.append({"date": rows[0].signal_date.isoformat(), "equity": eq, "equity_mkt_neutral": eqmn})
    for gruppo in finestre.values():
        eq = _dopo_la_finestra(eq, [_a_seguirlo(r) for r in gruppo])
        eqmn = _dopo_la_finestra(
            eqmn, [r.mkt_neutral_excess for r in gruppo if r.mkt_neutral_excess is not None])
        peak = max(peak, eq)
        max_dd = max(max_dd, 1.0 - eq / peak)
        points.append({
            "date": gruppo[-1].signal_date.isoformat(),
            "equity": round(eq, 4),
            "equity_mkt_neutral": round(eqmn, 4),
        })
    wins = sum(int(r.abs_hit or 0) for r in rows)
    avg = _resa_media([_a_seguirlo(r) for r in rows])

    n = len(rows)
    # Full detector list (unfiltered) so the UI dropdown always offers every one.
    det_names = [
        d
        for (d,) in db.execute(
            select(SignalOutcome.detector).distinct().order_by(SignalOutcome.detector)
        ).all()
    ]
    return {
        "points": points,
        "n_signals": n,
        "n_windows": len(finestre),
        "total_return_pct": round((eq - 1.0) * 100.0, 2),
        "mkt_neutral_return_pct": round((eqmn - 1.0) * 100.0, 2),
        "win_rate_pct": round(wins / n * 100.0, 1) if n else 0.0,
        "avg_return_pct": round(avg * 100.0, 2),
        "max_drawdown_pct": round(max_dd * 100.0, 2),
        "horizon_days": horizon_days,
        "detectors": det_names,
    }
