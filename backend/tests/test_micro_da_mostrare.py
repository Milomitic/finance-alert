"""I dati chiave della scheda in UNA valuta (FA-218).

Yahoo combina senza convertire: per un titolo con i conti in una valuta e la
quotazione in un'altra somma la capitalizzazione in dollari al debito in reais.
Misurato in produzione il 29 dicembre 2026 su 111 titoli con due valute: il P/S
e' la divisione grezza in 106 casi su 107, e a Londra il P/EPS dell'anno mette i
pence sopra un EPS in sterline (97 titoli).

I numeri qui sotto sono tondi, le proporzioni quelle dei titoli veri.
"""
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import Stock, User
from app.scheduler.jobs import riscalda_dettagli
from app.services import fx_service
from app.services import stock_fundamentals_service as servizio
from app.services.stock_fundamentals_service import (
    Fundamentals,
    MicroData,
    micro_da_mostrare,
    valute_scheda,
)

TASSI = {"USD": 1.0, "BRL": 0.2, "GBP": 1.25, "KRW": 0.001}


@pytest.fixture(autouse=True)
def tassi(monkeypatch):
    def rete(valuta):
        raise AssertionError(f"la scheda aspetta Yahoo per il cambio {valuta}")

    monkeypatch.setattr(fx_service, "_CACHE", {v: (0.0, t) for v, t in TASSI.items()})
    monkeypatch.setattr(fx_service, "_fetch_live_rate", rete)


def _pbr(**altro) -> Fundamentals:
    """Quotata in dollari, conti in reais: 100 miliardi di dollari di
    capitalizzazione, 300 miliardi di reais di debito netto."""
    micro = {
        "enterprise_value": 400e9, "enterprise_to_ebitda": 1.6, "enterprise_to_revenue": 0.8,
        "price_to_sales": 0.2, "total_debt": 350e9, "total_cash": 50e9,
        "total_revenue": 500e9, "ebitda": 250e9, "free_cashflow": 90e9,
        "forward_pe": 4.0, "eps_forward": 4.0, "eps_current_year": 5.0, "price_eps_current_year": 3.2,
    } | altro
    return Fundamentals(ticker="PBR", financial_currency="BRL", valuta_eps="USD", micro=MicroData(**micro))


def _mostra(f: Fundamentals, cap: float | None = 100e9, quotazione: str | None = "USD") -> MicroData:
    return micro_da_mostrare(f, capitalizzazione=cap, valuta_catalogo=quotazione)


def test_con_due_valute_i_rapporti_si_rifanno_in_una_sola():
    m = _mostra(_pbr())
    # 500 miliardi di reais di capitalizzazione + 300 di debito netto = 800,
    # cioe' 160 miliardi di dollari: non 400 di niente.
    assert m.enterprise_value == pytest.approx(160e9)
    assert m.enterprise_to_ebitda == pytest.approx(800 / 250)
    assert m.enterprise_to_revenue == pytest.approx(800 / 500)
    assert m.price_to_sales == pytest.approx(500 / 500)


def test_le_cifre_gia_in_una_valuta_non_si_toccano():
    f = _pbr()
    m = _mostra(f)
    for campo in ("total_revenue", "ebitda", "total_debt", "total_cash", "free_cashflow", "eps_forward", "forward_pe"):
        assert getattr(m, campo) == getattr(f.micro, campo), campo


def test_il_punteggio_legge_ancora_i_rapporti_di_yahoo():
    """I voti si spostano solo per scelta: la scheda originale resta com'e'."""
    f = _pbr()
    _mostra(f)
    assert (f.micro.price_to_sales, f.micro.enterprise_to_ebitda) == (0.2, 1.6)


def test_con_una_valuta_sola_restano_le_cifre_di_yahoo():
    f = _pbr()
    f.financial_currency = "USD"
    m = _mostra(f)
    assert (m.enterprise_value, m.price_to_sales) == (400e9, 0.2)


@pytest.mark.parametrize(("cap", "quotazione", "conti", "debito"), [
    (None, "USD", "BRL", 350e9),    # capitalizzazione mancante
    (100e9, None, "BRL", 350e9),    # quotazione ignota
    (100e9, "USD", "XXX", 350e9),   # cambio che non esiste
    (100e9, "USD", "BRL", None),    # debito mancante
])
def test_un_ev_che_non_si_puo_rifare_manca(cap, quotazione, conti, debito):
    """Mai quello di Yahoo: e' la somma di due valute."""
    f = _pbr(total_debt=debito)
    f.financial_currency = conti
    m = _mostra(f, cap, quotazione)
    assert (m.enterprise_value, m.enterprise_to_ebitda, m.enterprise_to_revenue) == (None, None, None)


def test_a_londra_il_prezzo_non_e_in_pence():
    """BARC.L: 4 sterline su un EPS di 0,50 fa 8, Yahoo scrive 800."""
    f = Fundamentals(ticker="BARC.L", financial_currency="GBP", micro=MicroData(
        forward_pe=8.0, eps_forward=0.5, eps_current_year=0.5, price_eps_current_year=800.0))
    assert _mostra(f, quotazione="GBP").price_eps_current_year == pytest.approx(8.0)
    assert _mostra(f, quotazione="GBp").price_eps_current_year == pytest.approx(8.0)


@pytest.mark.parametrize("dichiarata", ["GBP", None])
def test_a_londra_senza_altri_multipli_il_p_eps_manca(dichiarata):
    f = Fundamentals(ticker="X.L", financial_currency="GBP", valuta_quotazione=dichiarata, micro=MicroData(
        eps_current_year=0.5, price_eps_current_year=800.0))
    assert _mostra(f, quotazione="GBP").price_eps_current_year is None


def test_il_prezzo_passa_nella_valuta_dell_eps():
    """BABA: 80 dollari sopra 40 yuan non fa 2. Qui 16 dollari sono 80 reais."""
    f = _pbr(eps_current_year=20.0)
    f.valuta_eps = "BRL"
    assert _mostra(f).price_eps_current_year == pytest.approx(4.0)


def test_se_la_valuta_dell_eps_e_ignota_il_p_eps_manca():
    f = _pbr()
    f.valuta_eps = None
    assert _mostra(f).price_eps_current_year is None


def test_un_coreano_ha_solo_il_p_eps_dell_anno_e_lo_tiene():
    f = Fundamentals(ticker="005930.KS", financial_currency="KRW", micro=MicroData(
        eps_current_year=50_000.0, price_eps_current_year=3.8))
    assert _mostra(f, quotazione="KRW").price_eps_current_year == pytest.approx(3.8)


def test_l_endpoint_serve_i_rapporti_rifatti(db: Session):
    user = User(username="admin", password_hash="x")
    db.add_all([user, Stock(ticker="PBR_TEST", exchange="NYSE", name="P", country="BR",
                            currency="USD", market_cap=100_000_000_000)])
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        with patch("app.api.stocks.stock_fundamentals_service.get_fundamentals", return_value=_pbr()):
            r = TestClient(app).get("/api/stocks/PBR_TEST/fundamentals")
    finally:
        app.dependency_overrides.clear()
    assert r.status_code == 200, r.text
    # Le due valute viaggiano con le cifre: l'EV e' in quella di quotazione, i
    # totali accanto in quella dei conti (chi legge il JSON senza la pagina).
    assert (r.json()["currency"], r.json()["financial_currency"]) == ("USD", "BRL")
    micro = r.json()["micro"]
    assert micro["enterprise_value"] == pytest.approx(160e9)
    assert micro["price_to_sales"] == pytest.approx(1.0)
    assert micro["total_revenue"] == 500e9


def test_le_quote_di_terzi_restano_nell_ev():
    """CITIC: le minoranze valgono il doppio della capitalizzazione, e senza
    l'EV/EBITDA si dimezza. Qui 200 miliardi di reais sopra i 400 di Yahoo."""
    m = _mostra(_pbr(enterprise_value=600e9))
    assert m.enterprise_value == pytest.approx((500 + 300 + 200) * 0.2 * 1e9)
    assert m.enterprise_to_ebitda == pytest.approx(1000 / 250)


@pytest.mark.parametrize("ev", [28_600e9, None])
def test_un_resto_assurdo_non_e_una_quota_di_terzi(ev):
    """ASML: 28.600 miliardi, 14.000 volte il debito. Si torna alla formula."""
    assert _mostra(_pbr(enterprise_value=ev)).enterprise_value == pytest.approx(160e9)


def _ihg(**altro) -> Fundamentals:
    """Quota a Londra in dollari, e a catalogo e' in sterline: 170 dollari."""
    return Fundamentals(ticker="IHG.L", financial_currency="USD", valuta_eps="USD", micro=MicroData(
        enterprise_value=28e9, price_to_sales=4.0, enterprise_to_ebitda=20.0, total_revenue=6e9, ebitda=1.4e9,
        total_debt=5e9, total_cash=1e9, forward_pe=25.0, eps_forward=6.8,
        price_eps_current_year=34.0, eps_current_year=5.0), **altro)


def test_la_valuta_di_quotazione_e_quella_che_dichiara_yahoo():
    f = _ihg(valuta_quotazione="USD")
    m = _mostra(f, 24e9, "GBP")
    assert valute_scheda(f, "GBP").quotazione == "USD"
    assert (m.enterprise_value, m.price_to_sales, m.enterprise_to_ebitda) == (28e9, 4.0, 20.0)
    assert m.price_eps_current_year == pytest.approx(34.0)


def test_una_scheda_vecchia_con_la_valuta_sbagliata_non_converte():
    """Senza la dichiarazione basta il prezzo: non e' in pence, quindi non e' in
    sterline. Meglio niente che un rapporto spostato del cambio."""
    f = _ihg()
    m = _mostra(f, 24e9, "GBP")
    assert valute_scheda(f, "GBP").quotazione is None
    assert (m.enterprise_value, m.price_to_sales, m.price_eps_current_year) == (None, None, None)


def test_un_titolo_in_pence_resta_in_sterline():
    f = _ihg()
    f.micro.price_eps_current_year = 3400.0
    assert valute_scheda(f, "GBp").quotazione == "GBP"


def test_il_job_tiene_caldi_i_cambi_delle_schede(monkeypatch):
    """Reais e dollari taiwanesi non sono valute di quotazione: nessun altro li legge."""
    letti: list[str] = []
    monkeypatch.setattr(servizio, "_CACHE", {"PBR": _pbr(), "IHG.L": _ihg(valuta_quotazione="GBP")})
    monkeypatch.setattr(fx_service, "rate_for", letti.append)
    monkeypatch.setattr(riscalda_dettagli, "titoli_da_riscaldare", lambda: [])
    monkeypatch.setattr("app.api.market.TUTTI_I_MERCATI", [])
    monkeypatch.setattr("app.services.mercati_service.CACHE_PANORAMICA.rinfresca", lambda: None)
    riscalda_dettagli.run_riscalda_dettagli()
    assert letti == ["BRL", "GBP", "USD"]
