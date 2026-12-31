"""`_fill_growth_fallbacks` derives EPS YoY/QoQ + Rev YoY from the
historical series when yfinance's `info` left them null."""
import numpy as np
import pandas as pd
import pytest

from app.services.stock_fundamentals_service import (
    AnnualPoint,
    EarningsPoint,
    Fundamentals,
    MicroData,
    QuarterlyPoint,
    _cagr_5y,
    _fill_growth_fallbacks,
    _fy_growth_estimates,
    _fy_growth_from_estimate_df,
    _growth,
    _ricalcola_crescite,
)


def _estimate_df(growth_by_period: dict[str, float | None]) -> pd.DataFrame:
    """Build a yfinance-shaped estimate DataFrame: indexed by period
    (0q/+1q/0y/+1y) with a `growth` column (plus a noise column to prove
    we read the right one)."""
    periods = list(growth_by_period.keys())
    return pd.DataFrame(
        {
            "avg": [1.0] * len(periods),
            "growth": [growth_by_period[p] for p in periods],
        },
        index=periods,
    )


def _eps(date: str, reported: float | None) -> EarningsPoint:
    return EarningsPoint(
        date=date, eps_estimate=None, eps_reported=reported,
        surprise_pct=None,
    )


def test_growth_formula():
    assert _growth(110, 100) == 0.10
    assert _growth(90, 100) == -0.10
    # loss → profit flip: sign tracks direction via abs(prior)
    assert _growth(2, -1) == 3.0
    assert _growth(5, 0) is None      # div-by-zero guard
    assert _growth(None, 100) is None
    assert _growth(100, None) is None


def test_qoq_filled_from_two_quarters():
    f = Fundamentals(ticker="X")
    f.micro = MicroData()  # all None
    f.earnings = [_eps("2026-01-31", 1.0), _eps("2026-04-30", 1.2)]
    _fill_growth_fallbacks(f)
    assert f.micro.earnings_quarterly_growth == (1.2 - 1.0) / 1.0


def test_yoy_eps_filled_from_five_quarters():
    f = Fundamentals(ticker="X")
    f.micro = MicroData()
    # 5 quarters: latest (idx -1) vs same quarter LY (idx -5)
    f.earnings = [
        _eps("2025-04-30", 2.0),  # -5 → prior-year same quarter
        _eps("2025-07-31", 2.1),
        _eps("2025-10-31", 2.2),
        _eps("2026-01-31", 2.3),
        _eps("2026-04-30", 2.6),  # -1 → latest
    ]
    _fill_growth_fallbacks(f)
    assert f.micro.earnings_growth == (2.6 - 2.0) / 2.0  # +30%
    # QoQ also gets filled (latest vs immediately prior)
    assert f.micro.earnings_quarterly_growth == (2.6 - 2.3) / 2.3


def test_keeps_sane_yfinance_values():
    """When yfinance's value is within normal noise of the value we'd
    derive from the reported-EPS series, yfinance is authoritative and
    must NOT be overridden."""
    f = Fundamentals(ticker="X")
    # Clean smooth series: YoY ≈ (0.67-0.59)/0.59 = +13.6%,
    # QoQ ≈ (0.67-0.64)/0.64 = +4.7%.
    f.earnings = [
        _eps("2025-04-30", 0.59),
        _eps("2025-07-31", 0.62),
        _eps("2025-10-31", 0.63),
        _eps("2026-01-31", 0.64),
        _eps("2026-05-07", 0.67),
    ]
    # yfinance gives values CLOSE to derived → kept verbatim.
    f.micro = MicroData(earnings_growth=0.14, earnings_quarterly_growth=0.05)
    _fill_growth_fallbacks(f)
    assert f.micro.earnings_growth == 0.14            # within noise → kept
    assert f.micro.earnings_quarterly_growth == 0.05  # within noise → kept


def test_reconciles_gross_yfinance_divergence_gen_case():
    """The GEN bug: yfinance's GAAP-net-income earningsGrowth explodes
    to +265% off a depressed prior-year base, while the smooth
    adjusted-EPS series (0.59→0.67) implies ~+14%. The metric shown
    next to that series must agree with it → override the absurd value
    with the history-derived one."""
    f = Fundamentals(ticker="GEN")
    f.earnings = [
        _eps("2025-04-30", 0.59),
        _eps("2025-07-31", 0.64),
        _eps("2025-11-06", 0.62),
        _eps("2026-02-05", 0.64),
        _eps("2026-05-07", 0.67),
    ]
    f.micro = MicroData(
        earnings_growth=2.652,            # yfinance GAAP artifact
        earnings_quarterly_growth=2.606,  # ditto
    )
    _fill_growth_fallbacks(f)
    # Derived YoY = (0.67-0.59)/0.59 ≈ 0.1356; QoQ = (0.67-0.64)/0.64 ≈ 0.0469
    assert abs(f.micro.earnings_growth - (0.67 - 0.59) / 0.59) < 1e-9
    assert abs(
        f.micro.earnings_quarterly_growth - (0.67 - 0.64) / 0.64
    ) < 1e-9


def test_opposite_sign_is_reconciled():
    """yfinance says contraction, our series says growth (or vice
    versa) → trust our series (it matches the displayed EPS trend)."""
    f = Fundamentals(ticker="X")
    f.earnings = [
        _eps("2025-04-30", 1.0),
        _eps("2025-07-31", 1.1),
        _eps("2025-10-31", 1.2),
        _eps("2026-01-31", 1.3),
        _eps("2026-05-07", 1.4),  # clearly growing
    ]
    f.micro = MicroData(earnings_growth=-0.30)  # source says -30% (wrong)
    _fill_growth_fallbacks(f)
    assert f.micro.earnings_growth == (1.4 - 1.0) / 1.0  # +40% derived


def test_revenue_yoy_prefers_quarterly_statement():
    f = Fundamentals(ticker="X")
    f.micro = MicroData()
    f.quarterly = [
        QuarterlyPoint("2025-04-30", revenue=100.0, eps=1.0),
        QuarterlyPoint("2025-07-31", revenue=105.0, eps=1.1),
        QuarterlyPoint("2025-10-31", revenue=110.0, eps=1.2),
        QuarterlyPoint("2026-01-31", revenue=115.0, eps=1.3),
        QuarterlyPoint("2026-04-30", revenue=130.0, eps=1.4),
    ]
    _fill_growth_fallbacks(f)
    assert f.micro.revenue_growth == (130.0 - 100.0) / 100.0  # +30%


def test_revenue_yoy_falls_back_to_earnings_revenue_reported():
    f = Fundamentals(ticker="X")
    f.micro = MicroData()
    f.quarterly = []  # no clean statement → use earnings.revenue_reported
    eps = []
    for i, rev in enumerate([200.0, 210.0, 220.0, 230.0, 260.0]):
        e = _eps(f"2025-{i+1:02d}-01", 1.0)
        e.revenue_reported = rev
        eps.append(e)
    f.earnings = eps
    _fill_growth_fallbacks(f)
    assert f.micro.revenue_growth == (260.0 - 200.0) / 200.0  # +30%


def test_noop_when_insufficient_history():
    f = Fundamentals(ticker="X")
    f.micro = MicroData()
    f.earnings = [_eps("2026-04-30", 1.5)]  # only 1 point
    _fill_growth_fallbacks(f)
    assert f.micro.earnings_quarterly_growth is None
    assert f.micro.earnings_growth is None
    assert f.micro.revenue_growth is None


def test_cagr_5y_basic():
    # 100 → 200 over exactly 5 years = 2^(1/5)-1 ≈ 0.1487
    series = [("2021-05-01", 100.0), ("2026-05-01", 200.0)]
    c = _cagr_5y(series)
    assert c is not None
    assert abs(c - (2.0 ** (1 / 5.0) - 1.0)) < 1e-4


def test_cagr_5y_picks_anchor_closest_to_5y():
    # Many points; anchor must be the one ~5y before the latest.
    series = [
        ("2020-05-01", 50.0),   # ~6y back (too old)
        ("2021-05-01", 100.0),  # ~5y back → anchor
        ("2023-05-01", 150.0),
        ("2026-05-01", 200.0),  # latest
    ]
    c = _cagr_5y(series)
    # 100 → 200 over ~5y
    assert abs(c - (2.0 ** (1 / 5.0) - 1.0)) < 1e-3


def test_cagr_5y_none_when_span_too_short():
    # Only ~1y of data → can't call it a multi-year rate.
    series = [("2025-05-01", 100.0), ("2026-05-01", 130.0)]
    assert _cagr_5y(series) is None


def test_cagr_5y_none_on_nonpositive_endpoint():
    # A negative/zero base makes annualized CAGR undefined.
    series = [("2021-05-01", -10.0), ("2026-05-01", 50.0)]
    assert _cagr_5y(series) is None
    series2 = [("2021-05-01", 10.0), ("2026-05-01", 0.0)]
    assert _cagr_5y(series2) is None


def test_fill_computes_qoq_revenue_and_5y_cagrs():
    f = Fundamentals(ticker="X")
    f.micro = MicroData()
    # 6 quarters of revenue, growing
    f.quarterly = [
        QuarterlyPoint("2025-01-31", revenue=100.0, eps=1.0),
        QuarterlyPoint("2025-04-30", revenue=105.0, eps=1.1),
        QuarterlyPoint("2025-07-31", revenue=110.0, eps=1.2),
        QuarterlyPoint("2025-10-31", revenue=115.0, eps=1.3),
        QuarterlyPoint("2026-01-31", revenue=120.0, eps=1.4),
        QuarterlyPoint("2026-04-30", revenue=126.0, eps=1.5),
    ]
    # 6 years of annual revenue for the 5y CAGR
    f.annual = [
        AnnualPoint("2020-12-31", revenue=300.0, net_income=30.0, eps=2.0),
        AnnualPoint("2021-12-31", revenue=340.0, net_income=34.0, eps=2.2),
        AnnualPoint("2022-12-31", revenue=380.0, net_income=38.0, eps=2.5),
        AnnualPoint("2023-12-31", revenue=420.0, net_income=42.0, eps=2.8),
        AnnualPoint("2024-12-31", revenue=470.0, net_income=47.0, eps=3.1),
        AnnualPoint("2026-04-30", revenue=560.0, net_income=56.0, eps=3.6),
    ]
    f.earnings = [
        _eps("2021-05-01", 1.0),
        _eps("2022-05-01", 1.2),
        _eps("2023-05-01", 1.35),
        _eps("2024-05-01", 1.5),
        _eps("2026-04-30", 2.0),
    ]
    _fill_growth_fallbacks(f)
    # Rev QoQ = (126-120)/120 = 0.05
    assert abs(f.micro.revenue_quarterly_growth - 0.05) < 1e-9
    # 5y CAGRs present and positive (both series grow)
    assert f.micro.revenue_growth_5y is not None
    assert f.micro.revenue_growth_5y > 0
    assert f.micro.earnings_growth_5y is not None
    assert f.micro.earnings_growth_5y > 0


# ── Current-FY projected-growth extraction (_fy_growth_estimates) ──────────

def test_fy_growth_reads_0y_row_growth():
    """The `0y` row's `growth` column is the current-FY consensus growth."""
    df = _estimate_df({"0q": 0.05, "+1q": 0.06, "0y": 0.1734, "+1y": 0.21})
    assert _fy_growth_from_estimate_df(df) == 0.1734


def test_fy_growth_estimates_pairs_eps_and_revenue():
    eps_df = _estimate_df({"0y": 0.173})
    rev_df = _estimate_df({"0y": 0.149})
    eps_fy, rev_fy = _fy_growth_estimates(eps_df, rev_df)
    assert eps_fy == 0.173
    assert rev_fy == 0.149


def test_fy_growth_none_on_missing_table():
    assert _fy_growth_from_estimate_df(None) is None
    eps_fy, rev_fy = _fy_growth_estimates(None, None)
    assert eps_fy is None and rev_fy is None


def test_fy_growth_none_on_empty_df():
    assert _fy_growth_from_estimate_df(pd.DataFrame()) is None


def test_fy_growth_none_when_0y_row_absent():
    # Only quarterly rows, no full-year row.
    df = _estimate_df({"0q": 0.05, "+1q": 0.06})
    assert _fy_growth_from_estimate_df(df) is None


def test_fy_growth_none_when_growth_column_absent():
    df = pd.DataFrame({"avg": [1.0]}, index=["0y"])
    assert _fy_growth_from_estimate_df(df) is None


def test_fy_growth_none_on_nan():
    df = _estimate_df({"0y": np.nan})
    assert _fy_growth_from_estimate_df(df) is None


def test_fy_growth_none_on_non_numeric():
    df = _estimate_df({"0y": None})
    assert _fy_growth_from_estimate_df(df) is None


# ── FA-224: la base su cui Yahoo calcola la crescita dei ricavi ─────────────


def _scheda(*, stima: float, crescita: float, ultimo: float | None,
            conti: str = "JPY", stima_in: str = "JPY") -> Fundamentals:
    """Cifre inventate. La base di Yahoo e' `stima / (1 + crescita)`."""
    f = Fundamentals(ticker="X")
    f.micro = MicroData(revenue_growth_curr_fy=crescita)
    f.curr_fy_revenue_estimate = stima
    f.valuta_conti, f.valuta_stima_ricavi = conti, stima_in
    f.annual = [] if ultimo is None else [
        AnnualPoint(fiscal_year_end="2025-03-31", revenue=ultimo, net_income=None, eps=None),
        AnnualPoint(fiscal_year_end="2024-03-31", revenue=ultimo / 2, net_income=None, eps=None),
    ]
    return f


def test_base_sbagliata_si_ricalcola_dall_ultimo_bilancio():
    # base di Yahoo 100 contro un bilancio di 950: la crescita vera e' +5,3%
    f = _scheda(stima=1000.0, crescita=9.0, ultimo=950.0)
    _ricalcola_crescite(f)
    assert f.micro.revenue_growth == pytest.approx(1000 / 950 - 1)
    # il valore grezzo resta com'era: lo legge l'archivio dei dati non-prezzo
    assert f.micro.revenue_growth_curr_fy == 9.0


@pytest.mark.parametrize("caso", [
    # ricavi definiti in un altro modo (assicurazioni): la ricavata e' assurda
    {"stima": 30.0, "crescita": 0.17, "ultimo": 1000.0},
    # crescita enorme ma vera: la base e' vicina al bilancio
    {"stima": 2900.0, "crescita": 28.0, "ultimo": 105.0},
    # base lontana, ma la ricavata supera il +60%: non e' credibile
    {"stima": 2900.0, "crescita": 28.0, "ultimo": 200.0},
    # base appena sopra la soglia di 0,8
    {"stima": 1000.0, "crescita": 0.23, "ultimo": 1000.0},
    # valute diverse o non dichiarate: niente confronto
    {"stima": 1000.0, "crescita": 9.0, "ultimo": 950.0, "stima_in": "USD"},
    {"stima": 1000.0, "crescita": 9.0, "ultimo": 950.0, "conti": None, "stima_in": None},
    # bilancio assente
    {"stima": 1000.0, "crescita": 9.0, "ultimo": None},
])
def test_in_ogni_altro_caso_resta_yahoo(caso):
    f = _scheda(**caso)
    _ricalcola_crescite(f)
    assert f.micro.revenue_growth == caso["crescita"]


def test_la_base_sull_anno_prima_resta_yahoo():
    """Appena chiuso l'anno, i bilanci lo hanno gia' e la stima `0y` e' ancora
    su di esso: la base di Yahoo e' il bilancio PRECEDENTE, ed e' giusta."""
    f = _scheda(stima=150.0, crescita=0.5, ultimo=150.0)
    f.annual[1].revenue = 100.0
    _ricalcola_crescite(f)
    assert f.micro.revenue_growth == 0.5
