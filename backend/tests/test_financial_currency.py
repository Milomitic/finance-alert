"""Le valute della scheda Fondamentali, distinte da quella di quotazione.

Ricavi, utile ed EPS del conto economico arrivano da yfinance nella valuta in
cui l'azienda rendiconta (`info["financialCurrency"]`), che per un titolo su
molti non e' quella in cui quota: SHEL.L quota in pence e rendiconta in
dollari, TSM quota in dollari e rendiconta in dollari taiwanesi. La scheda
Fondamentali stampava un `$` fisso davanti a tutte queste cifre.

`financialCurrency` vale pero' per i totali a dodici mesi. I conti, gli EPS delle
trimestrali e le stime di ricavo hanno ciascuno la valuta che Yahoo dichiara
accanto alla cifra (FA-217).
"""
import json
from dataclasses import asdict
from types import SimpleNamespace
from unittest.mock import patch

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from yfinance.ticker import Ticker as TickerVero

from app.api.deps import get_current_user, get_db
from app.main import app
from app.models import Stock, User
from app.services import fetch_cache_store
from app.services import stock_fundamentals_service as sfs
from app.services.stock_fundamentals_service import (
    Fundamentals,
    ValuteScheda,
    _financial_currency,
    valute_scheda,
)

# ─── la normalizzazione ─────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("grezza", "attesa"),
    [
        ("USD", "USD"),
        ("TWD", "TWD"),
        ("eur", "EUR"),
        (" DKK ", "DKK"),
        # Pence: si normalizza l'ETICHETTA, come per i prezzi.
        ("GBp", "GBP"),
        ("GBX", "GBP"),
    ],
)
def test_un_codice_valido_diventa_l_etichetta(grezza, attesa):
    assert _financial_currency({"financialCurrency": grezza}) == attesa


@pytest.mark.parametrize(
    "info",
    [
        None,
        "USD",                                  # non un dict
        {},                                     # chiave assente
        {"financialCurrency": None},
        {"financialCurrency": ""},
        {"financialCurrency": "US Dollar"},     # non un codice
        {"financialCurrency": "US$"},
        {"financialCurrency": 840},             # numerico ISO, non il codice
    ],
)
def test_cio_che_non_e_un_codice_e_ignoto_non_dollari(info):
    """⚠️ Ignota resta ignota: un ripiego su USD sarebbe un'ipotesi
    presentata come un fatto."""
    assert _financial_currency(info) is None


def test_la_valuta_di_quotazione_non_c_entra():
    """Il caso per cui il campo esiste: quota in pence, rendiconta in
    dollari. Il controllo negativo sta nell'asserzione stessa — leggere
    `currency` darebbe GBP."""
    assert _financial_currency({"currency": "GBp", "financialCurrency": "USD"}) == "USD"


# ─── dentro il fetch ────────────────────────────────────────────────────


def test_fetch_fresh_la_legge_da_info(monkeypatch):
    raw = {
        "info": {
            "currency": "GBp",
            "financialCurrency": "USD",
            "trailingPE": 12.0,
            "website": "https://www.shell.com",
        },
    }
    monkeypatch.setattr(sfs, "_yf_fetch_with_retry", lambda t: raw)
    monkeypatch.setattr(sfs, "_throttle_upstream_fetch", lambda: None)

    f = sfs._fetch_fresh("SHEL.L")

    assert f.financial_currency == "USD"


def test_fetch_fresh_senza_info_resta_ignota(monkeypatch):
    monkeypatch.setattr(sfs, "_yf_fetch_with_retry", lambda t: {})
    monkeypatch.setattr(sfs, "_throttle_upstream_fetch", lambda: None)

    assert sfs._fetch_fresh("AAPL").financial_currency is None


# ─── le valute dichiarate cifra per cifra ───────────────────────────────


def _conti(prefisso: str, punti: list[tuple[str, str | None]]):
    """La risposta di Yahoo ai conti: ogni cifra dichiara la sua valuta."""
    def risposta(url=None, **_):
        esito = []
        for tipo in url.split("&type=")[1].split("&")[0].split(","):
            voce = {"meta": {"symbol": ["X"], "type": [tipo]}}
            if tipo in (f"{prefisso}NetIncome", f"{prefisso}TotalRevenue"):
                voce["timestamp"] = [int(pd.Timestamp(d).timestamp()) for d, _v in punti]
                voce[tipo] = [{"asOfDate": d, "currencyCode": v, "reportedValue": {"raw": 5.0}} for d, v in punti]
            esito.append(voce)
        return SimpleNamespace(text=json.dumps({"timeseries": {"result": esito}}))
    return risposta


def _stime(eps: str | None, ricavi: str | None) -> dict:
    righe = [{"period": p, "earningsEstimate": {"avg": {"raw": 1.5}, "earningsCurrency": eps},
              "revenueEstimate": {"avg": {"raw": 2e11}, "revenueCurrency": ricavi}} for p in ("0q", "0y")]
    return {"quoteSummary": {"result": [{"earningsTrend": {"trend": righe}}]}}


def _yahoo(monkeypatch, *, annuale, trimestrale, eps, ricavi) -> None:
    """yfinance vero, con la sola rete finta."""
    def cache_get(_self, url, *a, **k):
        if "&type=annual" in url:
            return _conti("annual", annuale)(url)
        if "&type=quarterly" in url:
            return _conti("quarterly", trimestrale)(url)
        raise ValueError(url)

    def get_raw_json(_self, url, *a, params=None, **k):
        if "earningsTrend" in (params or {}).get("modules", ""):
            return _stime(eps, ricavi)
        raise ValueError(url)

    def niente(_self, url, *a, **k):
        raise ValueError(url)

    monkeypatch.setattr("yfinance.Ticker", TickerVero)
    monkeypatch.setattr("yfinance.data.YfData.cache_get", cache_get)
    monkeypatch.setattr("yfinance.data.YfData.get_raw_json", get_raw_json)
    for metodo in ("get", "post"):
        monkeypatch.setattr(f"yfinance.data.YfData.{metodo}", niente)
    monkeypatch.setattr(sfs, "_throttle_upstream_fetch", lambda: None)


def test_ogni_cifra_porta_la_valuta_che_yahoo_le_dichiara(monkeypatch):
    """⚠️ Con la libreria VERA: la valuta dei conti si legge da un suo metodo
    interno, e un aggiornamento che lo rinomina deve fermarsi qui."""
    _yahoo(monkeypatch, annuale=[("2024-12-31", "USD")], trimestrale=[("2025-09-30", "USD")],
           eps="USD", ricavi="BRL")
    f = sfs._fetch_fresh("PBR")
    assert [a.net_income for a in f.annual] == [5.0]   # leggere la valuta non tocca i conti
    assert [q.revenue for q in f.quarterly] == [5.0]
    assert (f.valuta_conti, f.valuta_eps, f.valuta_stima_ricavi) == ("USD", "USD", "BRL")


@pytest.mark.parametrize(("annuale", "trimestrale", "attesa"), [
    # Gli anni vecchi possono avere un'altra etichetta: i valori sono gia'
    # convertiti in quella dei recenti (CPG.L).
    ([("2022-09-30", "GBP"), ("2025-09-30", "USD")], [], "USD"),
    ([("2024-12-31", "EUR")], [("2025-09-30", "USD")], "USD"),
    ([("2025-12-31", "USD")], [("2025-09-30", "EUR")], "USD"),
    ([("2024-12-31", "GBp")], [], "GBP"),
    ([("2024-12-31", None)], [], None),
])
def test_la_valuta_dei_conti_e_quella_del_piu_recente(monkeypatch, annuale, trimestrale, attesa):
    _yahoo(monkeypatch, annuale=annuale, trimestrale=trimestrale, eps=None, ricavi=None)
    f = sfs._fetch_fresh("X")
    assert (f.valuta_conti, f.valuta_eps, f.valuta_stima_ricavi) == (attesa, None, None)


def test_senza_il_metodo_interno_i_conti_si_leggono_lo_stesso(monkeypatch):
    conti = pd.DataFrame({"Net Income": [5.0]}, index=pd.to_datetime(["2025-12-31"])).T
    monkeypatch.setattr("yfinance.Ticker", lambda _t: SimpleNamespace(income_stmt=conti))
    monkeypatch.setattr(sfs, "_throttle_upstream_fetch", lambda: None)
    f = sfs._fetch_fresh("X")
    assert ([a.net_income for a in f.annual], f.valuta_conti) == ([5.0], None)


@pytest.mark.parametrize(("quotazione", "dichiarate", "attese"), [
    ("USD", ("TWD", "USD", "TWD"), ("TWD", "CNY", "TWD", "USD")),
    ("USD", ("USD", "USD", "BRL"), ("USD", "CNY", "BRL", "USD")),      # PBR
    ("HKD", ("USD", "USD", "USD"), ("USD", "CNY", "USD", "USD")),      # 0981.HK
    # Niente di dichiarato: due valute, e non si sceglie.
    ("USD", (None, None, None), ("CNY", "CNY", None, None)),
    (None, (None, None, None), ("CNY", "CNY", None, None)),
    ("CNY", (None, None, None), ("CNY", "CNY", "CNY", "CNY")),         # una valuta sola
])
def test_le_valute_della_scheda_sono_quelle_dichiarate(quotazione, dichiarate, attese):
    conti, eps, stima = dichiarate
    f = Fundamentals(ticker="X", financial_currency="CNY", valuta_conti=conti, valuta_eps=eps,
                     valuta_stima_ricavi=stima)
    assert valute_scheda(f, quotazione) == ValuteScheda(*attese, quotazione)


def test_un_titolo_di_londra_in_pence_ha_una_valuta_sola():
    f = Fundamentals(ticker="X", financial_currency="GBP")
    assert valute_scheda(f, "GBp") == ValuteScheda("GBP", "GBP", "GBP", "GBP", "GBP")


# ─── la cache L2 ────────────────────────────────────────────────────────


def test_il_campo_sopravvive_al_giro_in_l2():
    f = Fundamentals(ticker="TSM", financial_currency="TWD", valuta_conti="TWD", valuta_eps="USD",
                     valuta_stima_ricavi="TWD")
    assert fetch_cache_store._fundamentals_from_dict(asdict(f)) == f


def test_una_riga_l2_scritta_prima_del_campo_legge_ignota():
    """⚠️ Il campo e' entrato SENZA alzare `_FUNDAMENTALS_SCHEMA_VERSION`, di
    proposito: la versione nuova avrebbe reso ogni riga L2 una mancanza, cioe'
    fondamentali assenti per i detector della scansione (che leggono solo la
    cache) e un ri-scaricamento dell'intero universo alla prima ricomposizione
    dei punteggi. Per un'ETICHETTA non vale quel prezzo: una riga vecchia dice
    «ignota» — il frontend mostra il numero nudo — finche' il TTL di sette
    giorni o il pulsante di aggiornamento della scheda non la riscrivono."""
    vecchio = {"ticker": "AAPL", "annual": [], "quarterly": [], "earnings": []}
    f = fetch_cache_store._fundamentals_from_dict(vecchio)
    assert f.financial_currency is None
    assert fetch_cache_store._FUNDAMENTALS_SCHEMA_VERSION == 7


# ─── l'API ──────────────────────────────────────────────────────────────


@pytest.fixture
def client(db: Session):
    user = User(username="admin", password_hash="x")
    db.add(user)
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: user
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_l_endpoint_la_espone(client: TestClient, db: Session):
    db.add(Stock(ticker="SHEL_TEST", exchange="LSE", name="Shell", country="UK", currency="GBP"))
    db.commit()
    with patch(
        "app.api.stocks.stock_fundamentals_service.get_fundamentals",
        return_value=Fundamentals(ticker="SHEL_TEST", financial_currency="USD", valuta_conti="EUR",
                                  valuta_eps="JPY", valuta_stima_ricavi="BRL"),
    ):
        r = client.get("/api/stocks/SHEL_TEST/fundamentals")
    assert r.status_code == 200, r.text
    assert {k: v for k, v in r.json().items() if k.endswith("_currency")} == {
        "financial_currency": "USD", "statement_currency": "EUR", "eps_currency": "JPY",
        "revenue_estimate_currency": "BRL"}


@pytest.mark.parametrize(("scritta", "attesa"), [(0.0, None), (4e9, 4e9)])
def test_una_stima_di_ricavo_a_zero_manca(client: TestClient, db: Session, scritta, attesa):
    """Yahoo scrive 0 per chi fattura miliardi: a schermo era «$0»."""
    db.add(Stock(ticker="ZERO_TEST", exchange="LSE", name="Zero", country="UK", currency="GBP"))
    db.commit()
    with patch(
        "app.api.stocks.stock_fundamentals_service.get_fundamentals",
        return_value=Fundamentals(ticker="ZERO_TEST", next_revenue_estimate=scritta,
                                  curr_fy_revenue_estimate=scritta),
    ):
        d = client.get("/api/stocks/ZERO_TEST/fundamentals").json()
    assert (d["next_revenue_estimate"], d["curr_fy_revenue_estimate"]) == (attesa, attesa)


def test_l_endpoint_la_dice_ignota_quando_lo_e(client: TestClient, db: Session):
    db.add(Stock(ticker="OLD_TEST", exchange="NYSE", name="Old", country="US", currency="USD"))
    db.commit()
    with patch(
        "app.api.stocks.stock_fundamentals_service.get_fundamentals",
        return_value=Fundamentals(ticker="OLD_TEST"),
    ):
        r = client.get("/api/stocks/OLD_TEST/fundamentals")
    assert r.status_code == 200, r.text
    # Presente e nulla, non assente e non «USD» per difetto.
    assert "financial_currency" in r.json()
    assert r.json()["financial_currency"] is None
