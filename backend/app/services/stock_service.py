"""Stock search and filter options."""
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from sqlalchemy import and_, case, distinct, exists, func, nullslast, or_, select
from sqlalchemy.orm import Session

from app.core.visibility import negli_elenchi_clause, visible_country_clause
from app.models import (
    Alert,
    Index,
    ScoreHistory,
    Stock,
    StockIndex,
    StockMetrics,
    StockScore,
    TechnicalScore,
)

# Distanza % dal massimo 52w come espressione SQL: (last_close/high_252 − 1)·100.
# Valore tipicamente ≤ 0 (0 = sul massimo). Con high_252 NULL o 0 SQLite
# produce NULL, che i filtri escludono e il sort spinge in fondo (NULLS LAST).
# Stessa formula del client-side `pctFromHigh` nel FE — qui serve server-side
# per ordinare/filtrare l'intero universo, non solo la pagina corrente.
PCT_OFF_HIGH_EXPR = ((StockMetrics.last_close / StockMetrics.high_252) - 1.0) * 100.0

# Divario fra le due lenti ortogonali: Tecnico meno Qualita.
#
# Il segno segue la convenzione gia in uso per i settori (`lensGap` nel
# frontend, `avg_technical - avg_score`): positivo = il prezzo corre davanti ai
# fondamentali. Due Divari con segno opposto su due pagine sarebbero la stessa
# classe di difetto che questo progetto ha gia pagato con le unita.
#
# ⚠️ E ordinabile perche serve a TROVARE le code, e ordinare 50 righe di una
# lista paginata lato client le presenterebbe come una classifica
# dell'universo — lo stesso difetto della colonna market cap. Qui l'espressione
# vive nel SORT, quindi ordina tutte le 925 righe che hanno entrambe le lenti.
# Stesso schema di PCT_OFF_HIGH_EXPR sopra.
#
# ⚠️ NON e un segnale. Lo studio score-IC dice che il composito Qualita non
# prevede i rendimenti, quindi un Divario grande e una discrepanza da guardare,
# non un'occasione — ed e una differenza fra due indicatori su scale distinte,
# non uno sconto economico.
DIVARIO_EXPR = TechnicalScore.composite - StockScore.composite

def market_cap_usd_expr():
    """`Stock.market_cap` convertito in dollari, come ESPRESSIONE SQL.

    FA-026, opzione C del piano: ordinare in USD, mostrare in valuta nativa.

    ⚠️ Vive nel SORT, come `DIVARIO_EXPR` e `pct_off_high`, e per la stessa
    ragione: ordinare lato client le 50 righe della pagina le presenterebbe
    come una classifica dell'UNIVERSO. Qui l'espressione vede tutte le righe.

    ⚠️ Perche non e una rietichettatura. Misurato in produzione l'11 settembre
    2026 su 984 titoli con capitalizzazione: la top 10 in valuta nativa e la
    top 10 convertita **non hanno un titolo in comune** — la prima e fatta di
    dieci nomi coreani, perche una cifra in KRW e circa 1300 volte piu grande.
    `risk.py` aveva gia pagato lo stesso difetto classificando 75 titoli come
    mega-cap stabili senza esserlo.

    I tassi arrivano da `fx_service.cached_rates()`, che non tocca la rete: su
    cache fredda `_get_rate` farebbe una chiamata yfinance per valuta, e qui
    sarebbero fino a nove round-trip dentro una query di lista.

    Una valuta che la mappa non conosce da NULL, non parita: l'ordinamento la
    manda in fondo in entrambi i versi (`nullslast`), perche sconosciuto non e
    zero — e zero, per una capitalizzazione, sarebbe per giunta un valore vero.
    """
    from app.services import fx_service

    tassi = fx_service.cached_rates()
    return case(
        *[(Stock.currency == codice, Stock.market_cap * tasso)
          for codice, tasso in sorted(tassi.items())],
        else_=None,
    )


# Allowed sort columns; whitelist guards against SQL injection / typos.
# Columns from JOINed tables (`composite`, `risk_tier`) are sortable too —
# the search query LEFT JOINs stock_scores / technical_scores / stock_metrics
# so screener users can rank by score, technical posture, or EOD price metrics
# (price/change%/RSI/volume) directly server-side.
SORTABLE_COLUMNS: dict[str, object] = {
    "ticker": Stock.ticker,
    "name": Stock.name,
    # ⚠️ NON `Stock.market_cap`: quella cifra e nella valuta di QUOTAZIONE, e
    # ordinarci sopra mette dieci titoli coreani in cima all'universo — la top
    # 10 nativa e quella in dollari non hanno un titolo in comune. Il valore e
    # una FUNZIONE e non una colonna perche i tassi si muovono: va risolta a
    # ogni query, non congelata all'import.
    "market_cap": market_cap_usd_expr,
    "sector": Stock.sector,
    "industry": Stock.industry,
    "exchange": Stock.exchange,
    "composite": StockScore.composite,
    "profitability": StockScore.profitability,
    "sustainability": StockScore.sustainability,
    "growth": StockScore.growth,
    "value": StockScore.value,
    # NOTE: no "momentum" here — the fundamental Momentum pillar was removed
    # (StockScore.momentum is always NULL; price-action momentum lives on the
    # Tecnico lens as "tech_momentum"). Sorting by an always-NULL column was
    # dead API surface.
    "sentiment": StockScore.sentiment,
    "tech_composite": TechnicalScore.composite,
    "tech_trend": TechnicalScore.trend,
    "tech_momentum": TechnicalScore.momentum,
    "tech_structure": TechnicalScore.structure,
    "tech_volume": TechnicalScore.volume,
    "tech_rel_strength": TechnicalScore.rel_strength,
    # EOD price/volume metrics (from stock_metrics). `change_pct` is now a real
    # server-side column, retiring the old client-only re-sort hack.
    "price": StockMetrics.last_close,
    "change_pct": StockMetrics.change_pct,
    "rsi14": StockMetrics.rsi14,
    "vol_ratio": StockMetrics.vol_ratio,
    "vol_today": StockMetrics.vol_today,
    # SQL expression (not a plain column): % dal massimo 52w. DESC = più
    # vicini al massimo per primi; ASC = drawdown più profondi per primi.
    "pct_off_high": PCT_OFF_HIGH_EXPR,
    # Divario Tecnico − Qualità. DESC = il prezzo corre più avanti dei
    # fondamentali; ASC = i fondamentali sono più avanti del prezzo. Le righe
    # con una sola lente hanno Divario NULL e finiscono in fondo in entrambi i
    # versi (`nullslast` più sotto): sconosciuto non è zero.
    "divario": DIVARIO_EXPR,
}


@dataclass
class StockFilter:
    q: str | None = None
    exchanges: list[str] = field(default_factory=list)
    sectors: list[str] = field(default_factory=list)
    industries: list[str] = field(default_factory=list)
    countries: list[str] = field(default_factory=list)
    index_codes: list[str] = field(default_factory=list)
    # Risk tiers from the score table. Empty list = don't filter on risk.
    risk_tiers: list[str] = field(default_factory=list)
    # Minimum composite score (0-100). None = no threshold. Stocks without a
    # computed score are excluded when this is set (LEFT JOIN nullability).
    min_score: float | None = None
    # Maximum composite score (0-100). Stocks above this cap are excluded.
    score_max: float | None = None
    # Per-pillar minimum thresholds (0-100). Stocks without a score row (or
    # with a NULL pillar) are excluded when any of these are set.
    profitability_min: float | None = None
    sustainability_min: float | None = None
    growth_min: float | None = None
    value_min: float | None = None
    sentiment_min: float | None = None
    # Per-pillar MAXIMUM thresholds (0-100) — symmetric with the mins, so a
    # screen like "value ≤ 40" (expensive names) is expressible. Same NULL
    # semantics: a stock without the pillar is excluded when the cap is set.
    profitability_max: float | None = None
    sustainability_max: float | None = None
    growth_max: float | None = None
    value_max: float | None = None
    sentiment_max: float | None = None
    # Technical score (continuous) filters.
    tech_min: float | None = None
    tech_max: float | None = None
    postures: list[str] = field(default_factory=list)
    # EOD price/volume metric filters (from stock_metrics; require a metrics row,
    # i.e. a stock with a close + enough bars for the given indicator).
    price_min: float | None = None
    price_max: float | None = None
    change_min: float | None = None   # daily % change lower bound
    change_max: float | None = None
    rsi_min: float | None = None
    rsi_max: float | None = None
    above_ema50: bool = False         # last_close > ema50
    above_ema200: bool = False
    near_52w_high: bool = False       # last_close >= 0.95 * high_252
    near_52w_low: bool = False        # last_close <= 1.05 * low_252
    vol_spike: bool = False           # vol_ratio > 2.0
    # Continuous vol_ratio lower bound (vol_spike is the fixed >2.0 preset;
    # this is the tunable version — e.g. 1.5× for "sopra la media").
    vol_ratio_min: float | None = None
    volume_min: float | None = None   # today's share volume lower bound
    # % dal massimo 52w (PCT_OFF_HIGH_EXPR, tipicamente ≤ 0): range numerico.
    # Es. min=-15, max=-5 = titoli in pullback tra il 5% e il 15% dal massimo.
    pct_off_high_min: float | None = None
    pct_off_high_max: float | None = None
    market_cap_min: float | None = None
    market_cap_max: float | None = None
    has_signals: bool = False         # has >=1 active (non-archived) RECENT alert
    # Recency window for has_signals, in calendar days (validated 1..90 at the
    # API; clamped defensively here too). The unbounded EXISTS used to match
    # ~99% of the universe — useless as a screen.
    signals_within_days: int = 7
    exclude_etf: bool = False         # drop instrument_type='etf' rows
    #: Solo i titoli con la completezza dei fondamentali sopra la soglia della
    #: scheda (90%, `completezza_service`). FA-156.
    solo_dati_completi: bool = False
    solo_miei: bool = False
    sort_by: str = "ticker"
    sort_dir: str = "asc"
    limit: int = 50
    offset: int = 0


@dataclass
class StockScoreRef:
    """Minimal score fields surfaced on the screener row. Optional — None
    when the stock hasn't been scored yet."""
    composite: float | None = None
    risk_tier: str | None = None
    profitability: float | None = None
    sustainability: float | None = None
    growth: float | None = None
    value: float | None = None
    # No momentum field: the fundamental Momentum pillar was removed from the
    # composite (see CLAUDE.md) — the column is always NULL, so surfacing it
    # on the screener row was dead payload.
    sentiment: float | None = None
    # Trend del composite: delta vs lo snapshot `score_history` (lens
    # qualita) più recente di ALMENO 7 giorni fa. None quando la storia è
    # troppo corta (< 7 giorni di snapshot) o lo stock non è ancora scorato.
    composite_delta_7d: float | None = None


@dataclass
class StockTechRef:
    """Continuous technical score fields surfaced on the screener row.
    All None when the stock has no technical score yet."""
    composite: float | None = None
    trend: float | None = None
    momentum: float | None = None
    structure: float | None = None
    volume: float | None = None
    rel_strength: float | None = None
    signals: float | None = None
    posture: str | None = None


@dataclass
class StockMetricsRef:
    """EOD price/volume metrics surfaced on the screener row (from stock_metrics).
    All None when the stock has no metrics row yet (no close / too few bars)."""
    last_close: float | None = None
    change_pct: float | None = None
    ema50: float | None = None
    ema200: float | None = None
    rsi14: float | None = None
    high_252: float | None = None
    low_252: float | None = None
    vol_ratio: float | None = None
    # Raw volume pair behind vol_ratio — today's share count + the 20-bar
    # average. Filterable via volume_min since Phase A; surfaced so the
    # screener can render/sort an absolute Volume column too.
    vol_today: float | None = None
    vol_avg_20: float | None = None


@dataclass
class StockSearchItem:
    """Stock + optional fundamental + technical score + EOD metrics for the screener."""
    stock: Stock
    score: StockScoreRef
    technical: StockTechRef = field(default_factory=StockTechRef)
    metrics: StockMetricsRef = field(default_factory=StockMetricsRef)


@dataclass
class StockPage:
    items: list[StockSearchItem]
    total: int
    has_more: bool
    # As-of timestamp of the stock_metrics refresh (all rows share one
    # computed_at per scan; we surface MAX as the single meta value). None
    # when the table is empty (no scan has persisted metrics yet).
    metrics_computed_at: datetime | None = None


@dataclass
class IndexOption:
    code: str
    name: str


@dataclass
class FilterOptions:
    exchanges: list[str]
    sectors: list[str]
    industries: list[str]
    countries: list[str]
    indices: list[IndexOption]


def _apply_filter(stmt, f: StockFilter):
    # Hide catalog-only countries (CN/JP/KR) from every user-facing
    # query. They live in the catalog only to feed dashboard breadth
    # + Asia market-mood; the screener, search, watchlist-add, and
    # alert generation all need to skip them. See
    # `app/core/visibility.py` for the single source of truth.
    # E le serie ferme (delistati): fuori dagli elenchi, non dall'app.
    stmt = stmt.where(negli_elenchi_clause())
    if f.q:
        like = f"{f.q.lower()}%"
        sub = f"%{f.q.lower()}%"
        stmt = stmt.where(
            or_(func.lower(Stock.ticker).like(like), func.lower(Stock.name).like(sub))
        )
    if f.exchanges:
        stmt = stmt.where(Stock.exchange.in_(f.exchanges))
    if f.sectors:
        stmt = stmt.where(Stock.sector.in_(f.sectors))
    if f.industries:
        stmt = stmt.where(Stock.industry.in_(f.industries))
    if f.countries:
        stmt = stmt.where(Stock.country.in_(f.countries))
    if f.index_codes:
        stmt = (
            stmt.join(StockIndex, StockIndex.stock_id == Stock.id)
            .join(Index, Index.id == StockIndex.index_id)
            .where(Index.code.in_(f.index_codes))
            .distinct()
        )
    # Risk-tier and min-score require StockScore JOIN. Both filters drop
    # stocks without a computed score — that's the explicit semantics
    # ("show me only scored stocks above 70" excludes unscored rows).
    if f.risk_tiers:
        stmt = stmt.where(StockScore.risk_tier.in_(f.risk_tiers))
    if f.min_score is not None:
        stmt = stmt.where(StockScore.composite >= f.min_score)
    if f.score_max is not None:
        stmt = stmt.where(StockScore.composite <= f.score_max)
    if f.profitability_min is not None:
        stmt = stmt.where(StockScore.profitability >= f.profitability_min)
    if f.sustainability_min is not None:
        stmt = stmt.where(StockScore.sustainability >= f.sustainability_min)
    if f.growth_min is not None:
        stmt = stmt.where(StockScore.growth >= f.growth_min)
    if f.value_min is not None:
        stmt = stmt.where(StockScore.value >= f.value_min)
    if f.sentiment_min is not None:
        stmt = stmt.where(StockScore.sentiment >= f.sentiment_min)
    # Pillar maxes — symmetric caps (NULL pillar → excluded, same as the mins).
    if f.profitability_max is not None:
        stmt = stmt.where(StockScore.profitability <= f.profitability_max)
    if f.sustainability_max is not None:
        stmt = stmt.where(StockScore.sustainability <= f.sustainability_max)
    if f.growth_max is not None:
        stmt = stmt.where(StockScore.growth <= f.growth_max)
    if f.value_max is not None:
        stmt = stmt.where(StockScore.value <= f.value_max)
    if f.sentiment_max is not None:
        stmt = stmt.where(StockScore.sentiment <= f.sentiment_max)
    if f.tech_min is not None:
        stmt = stmt.where(TechnicalScore.composite >= f.tech_min)
    if f.tech_max is not None:
        stmt = stmt.where(TechnicalScore.composite <= f.tech_max)
    if f.postures:
        stmt = stmt.where(TechnicalScore.posture.in_(f.postures))
    # EOD price/volume metric filters (stock_metrics). A predicate that
    # references a NULL metric (e.g. above_ema200 when ema200 is NULL) excludes
    # the row — correct, since we can't confirm the condition without the value.
    if f.price_min is not None:
        stmt = stmt.where(StockMetrics.last_close >= f.price_min)
    if f.price_max is not None:
        stmt = stmt.where(StockMetrics.last_close <= f.price_max)
    if f.change_min is not None:
        stmt = stmt.where(StockMetrics.change_pct >= f.change_min)
    if f.change_max is not None:
        stmt = stmt.where(StockMetrics.change_pct <= f.change_max)
    if f.rsi_min is not None:
        stmt = stmt.where(StockMetrics.rsi14 >= f.rsi_min)
    if f.rsi_max is not None:
        stmt = stmt.where(StockMetrics.rsi14 <= f.rsi_max)
    if f.above_ema50:
        stmt = stmt.where(StockMetrics.last_close > StockMetrics.ema50)
    if f.above_ema200:
        stmt = stmt.where(StockMetrics.last_close > StockMetrics.ema200)
    if f.near_52w_high:
        stmt = stmt.where(StockMetrics.last_close >= 0.95 * StockMetrics.high_252)
    if f.near_52w_low:
        stmt = stmt.where(StockMetrics.last_close <= 1.05 * StockMetrics.low_252)
    if f.vol_spike:
        stmt = stmt.where(StockMetrics.vol_ratio > 2.0)
    if f.vol_ratio_min is not None:
        stmt = stmt.where(StockMetrics.vol_ratio >= f.vol_ratio_min)
    if f.volume_min is not None:
        stmt = stmt.where(StockMetrics.vol_today >= f.volume_min)
    # % dal massimo 52w: il guard high_252 > 0 evita che una divisione per
    # zero (SQLite → NULL) o un massimo assurdo produca confronti spuri.
    if f.pct_off_high_min is not None:
        stmt = stmt.where(StockMetrics.high_252 > 0, f.pct_off_high_min <= PCT_OFF_HIGH_EXPR)
    if f.pct_off_high_max is not None:
        stmt = stmt.where(StockMetrics.high_252 > 0, f.pct_off_high_max >= PCT_OFF_HIGH_EXPR)
    # In dollari, come dice il filtro: in valuta nativa «≥ 10B$» prendeva ogni
    # titolo giapponese e coreano (FA-218). Una valuta ignota resta fuori.
    if f.market_cap_min is not None:
        stmt = stmt.where(market_cap_usd_expr() >= f.market_cap_min)
    if f.market_cap_max is not None:
        stmt = stmt.where(market_cap_usd_expr() <= f.market_cap_max)
    if f.has_signals:
        # Recency-bound EXISTS: without a time bound this matched 929/938
        # stocks (any alert EVER fired kept the stock flagged), making the
        # toggle useless as a screen. Bound on `signal_date` — the bar date
        # the condition matched — falling back to the `triggered_at` date for
        # legacy rows that predate the column (dual-timestamp model).
        days = max(1, min(int(f.signals_within_days or 7), 90))
        cutoff = date.today() - timedelta(days=days)
        stmt = stmt.where(
            exists().where(
                and_(
                    Alert.stock_id == Stock.id,
                    Alert.archived_at.is_(None),
                    func.coalesce(
                        Alert.signal_date, func.date(Alert.triggered_at)
                    ) >= cutoff,
                )
            )
        )
    if f.exclude_etf:
        # ETFs are equities in every other respect (they have metrics +
        # technical scores) — this is a plain instrument_type predicate.
        stmt = stmt.where(Stock.instrument_type != "etf")
    if f.solo_miei:
        # Posizioni aperte o preferiti: un proprietario solo, lo stesso dei
        # segnali (C-33).
        from app.services import rilevanza_service  # noqa: PLC0415

        stmt = stmt.where(rilevanza_service.filtro_rilevanti(Stock.id))
    if f.solo_dati_completi:
        # Dalla sola cache dei fondamentali: un titolo che la cache non ha
        # non e' «completo», e resta fuori invece di passare per difetto.
        from app.services import completezza_service  # noqa: PLC0415
        from app.services import stock_fundamentals_service as sfs  # noqa: PLC0415

        completi = completezza_service.titoli_completi(set(sfs._CACHE))
        stmt = stmt.where(Stock.ticker.in_(completi or {""}))
    return stmt


def _apply_sort(stmt, f: StockFilter):
    """Apply ORDER BY using the whitelist, with `ticker ASC` as a stable tiebreaker.

    The tiebreaker matters when sorting by a nullable / non-unique column
    (sector, market_cap): without it pagination would walk a non-deterministic
    order and rows could appear/skip across pages.
    """
    col = SORTABLE_COLUMNS.get(f.sort_by, Stock.ticker)
    # Alcune voci sono FUNZIONI, non colonne: dipendono da uno stato che si
    # muove (i tassi di cambio) e congelarle all'import le renderebbe vecchie
    # quanto il processo.
    if callable(col):
        col = col()
    direction = (f.sort_dir or "asc").lower()
    if direction not in ("asc", "desc"):
        direction = "asc"
    # NULLS LAST on both directions. SQLite treats NULL as smaller than
    # everything, so a plain ASC sort put every unscored/metricless row on
    # page 1 of the screener. SQLite has supported the standard `NULLS LAST`
    # clause since 3.30 (2019) — the old comment claiming otherwise was wrong.
    # DESC already ends with NULLs by default, but we make it explicit so the
    # ordering contract is direction-independent.
    primary = nullslast(col.desc()) if direction == "desc" else nullslast(col.asc())
    if f.sort_by == "ticker":
        return stmt.order_by(primary)
    return stmt.order_by(primary, Stock.ticker.asc())


def search_stocks(db: Session, f: StockFilter) -> StockPage:
    """LEFT JOIN stock_scores so the screener can show + filter + sort by
    composite score. The JOIN is left-outer so unscored stocks still appear
    (with score=None), unless the user explicitly filters by risk_tiers /
    min_score, which require a non-null score by definition.
    """
    limit = max(1, min(f.limit, 500))
    # ── Score trend (Δ7g): per ogni stock il composite dello snapshot
    # `score_history` (lens qualita) più recente di ALMENO 7 giorni fa.
    # Due livelli di subquery (MAX(captured_on) per stock → self-join sul
    # giorno) COMPILATI dentro la query principale come LEFT JOIN: resta
    # UNA sola query SQL per la pagina, nessun N+1 per riga (verificato
    # da un test che conta gli statement). Null-safe: storia troppo corta
    # → nessuna riga nel join → delta NULL.
    hist_cutoff = date.today() - timedelta(days=7)
    hist_latest_day = (
        select(
            ScoreHistory.stock_id.label("h_stock_id"),
            func.max(ScoreHistory.captured_on).label("h_day"),
        )
        .where(ScoreHistory.lens == "qualita", ScoreHistory.captured_on <= hist_cutoff)
        .group_by(ScoreHistory.stock_id)
        .subquery()
    )
    hist_baseline = (
        select(
            ScoreHistory.stock_id.label("b_stock_id"),
            ScoreHistory.composite.label("b_composite"),
        )
        .join(
            hist_latest_day,
            and_(
                ScoreHistory.stock_id == hist_latest_day.c.h_stock_id,
                ScoreHistory.captured_on == hist_latest_day.c.h_day,
            ),
        )
        .where(ScoreHistory.lens == "qualita")
        .subquery()
    )
    # SELECT Stock + all score columns needed for the screener row
    base = select(
        Stock,
        StockScore.composite,
        StockScore.risk_tier,
        StockScore.profitability,
        StockScore.sustainability,
        StockScore.growth,
        StockScore.value,
        StockScore.sentiment,
        TechnicalScore.composite.label("tech_composite"),
        TechnicalScore.trend.label("tech_trend"),
        TechnicalScore.momentum.label("tech_momentum"),
        TechnicalScore.structure.label("tech_structure"),
        TechnicalScore.volume.label("tech_volume"),
        TechnicalScore.rel_strength.label("tech_rel_strength"),
        TechnicalScore.signals.label("tech_signals"),
        TechnicalScore.posture.label("tech_posture"),
        StockMetrics.last_close.label("m_last_close"),
        StockMetrics.change_pct.label("m_change_pct"),
        StockMetrics.ema50.label("m_ema50"),
        StockMetrics.ema200.label("m_ema200"),
        StockMetrics.rsi14.label("m_rsi14"),
        StockMetrics.high_252.label("m_high_252"),
        StockMetrics.low_252.label("m_low_252"),
        StockMetrics.vol_ratio.label("m_vol_ratio"),
        StockMetrics.vol_today.label("m_vol_today"),
        StockMetrics.vol_avg_20.label("m_vol_avg_20"),
        # Δ composite vs ~7 giorni fa (NULL-propagante: composite o baseline
        # NULL → delta NULL, il FE nasconde la freccia).
        (StockScore.composite - hist_baseline.c.b_composite).label("composite_delta_7d"),
    ).outerjoin(StockScore, StockScore.stock_id == Stock.id).outerjoin(
        TechnicalScore, TechnicalScore.stock_id == Stock.id
    ).outerjoin(StockMetrics, StockMetrics.stock_id == Stock.id).outerjoin(
        hist_baseline, hist_baseline.c.b_stock_id == Stock.id
    )
    base = _apply_filter(base, f)

    # COUNT must be over the same FROM clause (with the JOIN + filters
    # applied) so the total reflects exactly what would be paged through.
    count_stmt = select(func.count()).select_from(base.subquery())
    total = db.execute(count_stmt).scalar_one()

    sorted_stmt = _apply_sort(base, f)
    rows = db.execute(sorted_stmt.limit(limit + 1).offset(f.offset)).all()
    has_more = len(rows) > limit
    items = [
        StockSearchItem(
            stock=row[0],
            score=StockScoreRef(
                composite=row[1],
                risk_tier=row[2],
                profitability=row[3],
                sustainability=row[4],
                growth=row[5],
                value=row[6],
                sentiment=row[7],
                composite_delta_7d=row[26],
            ),
            technical=StockTechRef(
                composite=row[8],
                trend=row[9],
                momentum=row[10],
                structure=row[11],
                volume=row[12],
                rel_strength=row[13],
                signals=row[14],
                posture=row[15],
            ),
            metrics=StockMetricsRef(
                last_close=row[16],
                change_pct=row[17],
                ema50=row[18],
                ema200=row[19],
                rsi14=row[20],
                high_252=row[21],
                low_252=row[22],
                vol_ratio=row[23],
                vol_today=row[24],
                vol_avg_20=row[25],
            ),
        )
        for row in rows[:limit]
    ]
    # Metrics as-of: every stock_metrics row of a refresh shares one
    # computed_at, so MAX over the table IS the last refresh time. One
    # aggregate query (~ms) — lets the screener render "metriche al HH:MM"
    # and flag a stale scan.
    metrics_computed_at = db.execute(
        select(func.max(StockMetrics.computed_at))
    ).scalar()
    return StockPage(
        items=items, total=int(total), has_more=has_more,
        metrics_computed_at=metrics_computed_at,
    )


def get_filter_options(db: Session) -> FilterOptions:
    # Ogni distinct() è filtrato su `visible_country_clause()`: senza il
    # guard i dropdown offrivano paesi catalog-only (CN/JP/KR nascosti) ed
    # exchange a zero risultati garantiti (JPX/KRX) — opzioni che, scelte,
    # producevano sempre una tabella vuota perché la search filtra le stesse
    # righe. I titoli CN su exchange "surfaced" (HKEX, ADR US) restano
    # visibili, quindi il loro paese può ancora comparire — coerente con la
    # search.
    exchanges = [
        r[0]
        for r in db.execute(
            select(distinct(Stock.exchange))
            .where(visible_country_clause())
            .order_by(Stock.exchange)
        ).all()
        if r[0]
    ]
    sectors = [
        r[0]
        for r in db.execute(
            select(distinct(Stock.sector))
            .where(visible_country_clause())
            .order_by(Stock.sector)
        ).all()
        if r[0]
    ]
    industries = [
        r[0]
        for r in db.execute(
            select(distinct(Stock.industry))
            .where(visible_country_clause())
            .order_by(Stock.industry)
        ).all()
        if r[0]
    ]
    countries = [
        r[0]
        for r in db.execute(
            select(distinct(Stock.country))
            .where(visible_country_clause())
            .order_by(Stock.country)
        ).all()
        if r[0]
    ]
    indices = [
        IndexOption(code=row.code, name=row.name)
        for row in db.execute(select(Index).order_by(Index.code)).scalars().all()
    ]
    return FilterOptions(
        exchanges=exchanges,
        sectors=sectors,
        industries=industries,
        countries=countries,
        indices=indices,
    )
