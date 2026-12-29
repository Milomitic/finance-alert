"""I ricavi e gli EPS di bilancio tornano, e l'aggiornamento non rompe altro (FA-214).

La libreria e' quella VERA, solo la rete e' finta: le due regressioni che
l'aggiornamento portava con se' (pence, storico degli EPS) stavano nel suo
comportamento, e un `Ticker` finto le avrebbe nascoste.
"""
import ast
import json
import math
import re
import time
import warnings
from copy import deepcopy
from dataclasses import asdict, replace
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest
from yfinance.scrapers.quote import FastInfo
from yfinance.ticker import Ticker as TickerVero

from app.scheduler.jobs import completa_bilanci as job
from app.services import (
    data_source_metrics,
    fetch_cache_store,
    market_cap_service,
    probes,
    source_catalog,
    yf_fast_info,
    yfinance_health,
)
from app.services import stock_fundamentals_service as sfs
from app.services.stock_fundamentals_service import (
    AnnualPoint,
    CompanyProfile,
    EarningsPoint,
    Fundamentals,
    MicroData,
    QuarterlyPoint,
)

APP = Path(__file__).resolve().parents[1] / "app"


# ─── cio' che manda Yahoo oggi ──────────────────────────────────────────────

def _yahoo_di_oggi(prefisso: str, suffisso: str):
    """JPMorgan: i nomi vecchi vuoti, i valori sotto i codici, e un
    `OperatingRevenue` che per una banca NON e' il ricavo totale."""
    valori = {
        f"{prefisso}OperatingRevenue": 169.4e9, f"{prefisso}NetIncome": 58.5e9,
        f"EQ2CG_{suffisso}": 177.556e9, f"EQ4P8_{suffisso}": 19.75,
    }

    def risposta(url=None, **_):
        esito = []
        for tipo in url.split("&type=")[1].split("&")[0].split(","):
            voce = {"meta": {"symbol": ["JPM"], "type": [tipo]}}
            if tipo in valori:
                voce["timestamp"] = [1735603200]
                voce[tipo] = [{"asOfDate": "2024-12-31",
                               "reportedValue" if tipo.startswith(prefisso) else "restatedValue":
                               {"raw": valori[tipo]}}]
            esito.append(voce)
        return SimpleNamespace(text=json.dumps({"timeseries": {"result": esito}}))
    return risposta


def test_ricavi_ed_eps_arrivano_dai_codici_nuovi(monkeypatch) -> None:
    """⚠️ La rete finta va sulla CLASSE: `YfData` e' un oggetto solo per tutto il
    processo, e il ripristino di un metodo sostituito sull'oggetto ce ne lascia una
    copia, che copre le sostituzioni dei test venuti dopo."""
    def cache_get(risposta):
        monkeypatch.setattr("yfinance.data.YfData.cache_get", lambda _self, url=None, **k: risposta(url))

    t = TickerVero("JPM")
    monkeypatch.setattr(t._data, "fundamentals_use_chunked", False)
    cache_get(_yahoo_di_oggi("annual", "12M"))
    assert sfs._extract_annual(t.income_stmt) == [
        AnnualPoint(fiscal_year_end="2024-12-31", revenue=177.556e9, net_income=58.5e9, eps=19.75)
    ]
    cache_get(_yahoo_di_oggi("quarterly", "3M"))
    assert sfs._extract_quarterly(t.quarterly_income_stmt) == [
        QuarterlyPoint(fiscal_quarter_end="2024-12-31", revenue=177.556e9, eps=19.75)
    ]


@pytest.mark.parametrize(("totale", "operativi", "attesi"), [
    ([177.6, 158.1], [169.4, 155.0], [158.1, 177.6]),   # JPMorgan: tutti e due, vince il totale
    (None, [29.1, 26.2], [26.2, 29.1]),                 # Barclays: il totale non arriva
    ([4.2, None], [4.1, 2.2], [2.2, 4.1]),              # Argenx: un anno solo; non si mescola
    ([5.0, 4.0], None, [4.0, 5.0]),
    (None, None, [None, None]),
])
def test_la_serie_dei_ricavi_e_una_sola_e_la_piu_completa(totale, operativi, attesi) -> None:
    righe = {"Net Income": [1.0, 1.0], "Total Revenue": totale, "Operating Revenue": operativi}
    df = pd.DataFrame.from_dict(
        {k: v for k, v in righe.items() if v is not None}, orient="index",
        columns=pd.to_datetime(["2025-12-31", "2024-12-31"]), dtype=float)
    assert [a.revenue for a in sfs._extract_annual(df)] == attesi
    assert [q.revenue for q in sfs._extract_quarterly(df)] == attesi


# ─── le due regressioni dell'aggiornamento ──────────────────────────────────

def _fast_info_vero(valuta: str, prezzo: float, azioni: int) -> FastInfo:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        fi = FastInfo(SimpleNamespace())
    fi._currency, fi._last_price, fi._shares = valuta, prezzo, azioni
    return fi


def test_la_capitalizzazione_di_londra_e_in_sterline_una_volta_sola(monkeypatch) -> None:
    """Barclays a 409,75 pence: 53 miliardi, non 5.300 e non 0,53."""
    fi = _fast_info_vero("GBp", 409.75, 13_000_000_000)
    monkeypatch.setattr("yfinance.Ticker", lambda _t: SimpleNamespace(fast_info=fi))
    assert market_cap_service._fetch_market_cap("BARC.L") == pytest.approx(53.2675e9)


def test_lo_storico_degli_eps_chiede_venticinque_righe(monkeypatch) -> None:
    """La libreria vera, fino all'indirizzo che chiama: 12 righe sarebbero due anni."""
    chieste: list[str] = []

    class Fermati(Exception):
        pass

    def cache_get(_self, url, *a, **k):
        if "earnings" in url:
            chieste.append(url)
        raise Fermati

    monkeypatch.setattr("yfinance.Ticker", TickerVero)
    monkeypatch.setattr("yfinance.data.YfData.cache_get", cache_get)
    for metodo in ("get", "post", "get_raw_json"):
        monkeypatch.setattr(f"yfinance.data.YfData.{metodo}", cache_get)
    sfs._do_yf_call("AAPL")
    assert any("size=25" in u for u in chieste), chieste


# ─── fast_info da un posto solo, in silenzio ────────────────────────────────

class _TickerConAvviso:
    @property
    def fast_info(self):
        return FastInfo(SimpleNamespace())


def _avvisi(leggi) -> list[str]:
    with warnings.catch_warnings(record=True) as presi:
        warnings.simplefilter("always")
        leggi(_TickerConAvviso())
    return [str(a.message) for a in presi if "fast_info" in str(a.message)]


def test_fast_info_non_scrive_un_avviso_a_ogni_quotazione() -> None:
    assert _avvisi(lambda t: t.fast_info)          # controllo: la libreria avverte davvero
    assert _avvisi(yf_fast_info.fast_info) == []
    # Il filtro e' nato dentro un `catch_warnings`, che uscendo se l'e' portato
    # via: e' cio' che fa pandas da un altro thread. Va rimesso.
    assert _avvisi(yf_fast_info.fast_info) == []


def test_leggere_fast_info_non_fa_ripetere_gli_altri_avvisi() -> None:
    """Rimettere il filtro a ogni quotazione azzererebbe i registri: un avviso
    da mostrare una volta sola tornerebbe a ogni giro."""
    with warnings.catch_warnings(record=True) as presi:
        warnings.simplefilter("default")
        for _ in range(4):
            yf_fast_info.fast_info(SimpleNamespace(fast_info=1))
            warnings.warn("un altro avviso", UserWarning, stacklevel=1)
    assert len(presi) == 1


def test_nessuno_legge_fast_info_per_conto_suo() -> None:
    letture = {
        f.name for f in APP.rglob("*.py")
        for n in ast.walk(ast.parse(f.read_text(encoding="utf-8")))
        if isinstance(n, ast.Attribute) and n.attr == "fast_info"
    }
    assert letture == {"yf_fast_info.py"}


# ─── la sonda ───────────────────────────────────────────────────────────────

@pytest.mark.parametrize(("righe", "assenti"), [
    ({"Total Revenue": [1.0], "Net Income": [1.0], "Diluted EPS": [1.0]}, None),
    ({"Operating Revenue": [1.0], "Net Income": [1.0]}, "Total Revenue, Diluted EPS"),
    ({"Total Revenue": [float("nan")], "Net Income": [1.0], "Diluted EPS": [1.0]}, "Total Revenue"),
    (None, "Total Revenue, Net Income, Diluted EPS"),
])
def test_la_sonda_guarda_le_righe_che_leggiamo(monkeypatch, righe, assenti) -> None:
    df = None if righe is None else pd.DataFrame(righe).T
    monkeypatch.setattr("yfinance.Ticker", lambda _t: SimpleNamespace(
        income_stmt=df, _data=SimpleNamespace(cache_get=SimpleNamespace(cache_clear=lambda: None))))
    data_source_metrics.reset()
    probes.probe_yfinance_income_stmt()
    m = next(m for m in data_source_metrics.snapshot() if (m.source, m.op) == ("yfinance", "income_stmt"))
    assert (m.success, m.failure) == ((0, 1) if assenti else (1, 0))
    if assenti:
        assert m.last_failure_reason == f"righe assenti: {assenti}"
    assert probes.probe_yfinance_income_stmt in probes.SLOW_PROBES


def test_la_sonda_interroga_yahoo_e_non_la_copia_in_memoria(monkeypatch) -> None:
    """Con la libreria vera: tiene in memoria la risposta di oggi, buona o no."""
    sana = _yahoo_di_oggi("annual", "12M")
    adesso = {"risposta": sana}

    def vuota(url=None, **_):
        d = json.loads(sana(url).text)
        return SimpleNamespace(text=json.dumps({"timeseries": {"result": [
            {"meta": v["meta"]} for v in d["timeseries"]["result"] if "NetIncome" not in v["meta"]["type"][0]
        ] + [v for v in d["timeseries"]["result"] if "NetIncome" in v["meta"]["type"][0]]}}))

    monkeypatch.setattr("yfinance.Ticker", TickerVero)
    monkeypatch.setattr("yfinance.data.YfData.get", lambda _self, url, *a, **k: adesso["risposta"](url))
    data_source_metrics.reset()

    def sonda() -> tuple[int, int]:
        probes.probe_yfinance_income_stmt()
        m = next(m for m in data_source_metrics.snapshot() if (m.source, m.op) == ("yfinance", "income_stmt"))
        return m.success, m.failure

    assert sonda() == (1, 0)
    adesso["risposta"] = vuota
    assert sonda() == (1, 1)
    adesso["risposta"] = sana
    assert sonda() == (2, 1)
    TickerVero("AAPL")._data.cache_get.cache_clear()


def test_ogni_dato_di_yahoo_ha_un_gruppo_nella_pagina_salute() -> None:
    """Una sonda rossa fra le «operazioni non ancora classificate» lascia verde
    il gruppo a cui appartiene."""
    sorgente = (APP.parents[1] / "frontend/src/components/health/DataSourcesCard.tsx").read_text(encoding="utf-8")
    classificate = {op for riga in re.findall(r"ops: \[([^\]]*)\]", sorgente) for op in re.findall(r'"(\w+)"', riga)}
    assert len(classificate) > 10
    assert {s.op for s in source_catalog.KNOWN_SOURCES if s.source == "yfinance"} - classificate == set()


# ─── il riempimento della cache ─────────────────────────────────────────────

ORA = 1_800_000_000.0
GIORNO = 86_400
ANNI = ["2025-12-31", "2024-12-31", "2023-12-31", "2022-12-31"]
TRIMESTRI = ["2025-12-31", "2025-09-30", "2025-06-30", "2025-03-31", "2024-12-31"]


def _scheda(ticker: str, *, ricavi=None, eps=None, utile=1.0, errore=None, valuta="USD") -> Fundamentals:
    """Una scheda come le ha lasciate dicembre, con tutto il resto al suo posto."""
    return Fundamentals(
        valuta_conti=valuta,
        ticker=ticker, fetched_at=ORA - 3 * GIORNO, error=errore, next_earnings_date="2026-02-01",
        micro=MicroData(trailing_pe=10.0, return_on_equity=0.2, revenue_growth=0.07),
        profile=CompanyProfile(website="https://esempio.test"),
        annual=[AnnualPoint(fiscal_year_end=a, revenue=ricavi, net_income=utile, eps=eps) for a in reversed(ANNI)],
        quarterly=[QuarterlyPoint(fiscal_quarter_end="2025-12-31", revenue=None, eps=None)],
        earnings=[EarningsPoint(date="2025-12-31", eps_estimate=1.0, eps_reported=1.0, surprise_pct=0.0,
                                revenue_reported=5e8)],
    )


def _tabella(date: list[str], ricavi: list[float]) -> pd.DataFrame:
    return pd.DataFrame({"Total Revenue": ricavi, "Net Income": 1.0, "Diluted EPS": 2.0},
                        index=pd.to_datetime(date)).T


PIENA = (_tabella(ANNI, [8e9, 4e9, 2e9, 1e9]), _tabella(TRIMESTRI, [2.2e9, 2e9, 2.1e9, 2.1e9, 2.05e9]))
VUOTA = (pd.DataFrame(), pd.DataFrame())
SENZA_RICAVI = tuple(_tabella(d, [math.nan] * len(d)).drop(index="Diluted EPS") for d in (ANNI, TRIMESTRI))


def _stima(valuta: str | None) -> pd.DataFrame:
    """None = le stime ci sono e Yahoo non ne dice la valuta; "" = niente stime."""
    if valuta == "":
        return pd.DataFrame()
    return pd.DataFrame({"avg": [1.0], **({"currency": [valuta]} if valuta else {})}, index=["0y"])


def _finanziari(valuta: str | None) -> SimpleNamespace:
    """Il lettore interno di yfinance, con la valuta accanto alla cifra."""
    return SimpleNamespace(financials=SimpleNamespace(_fetch_fundamentals_payload=lambda _url: [
        {"annualNetIncome": [{"asOfDate": "2025-12-31", "currencyCode": valuta}]}]))


class Giro:
    """Il lavoro su una cache data; `yahoo` dice cosa rende a ogni titolo:
    annuale, trimestrale e, se conta, le valute di conti, EPS e ricavi stimati."""

    def __init__(self, monkeypatch) -> None:
        self.mp, self.adesso, self.in_l2 = monkeypatch, ORA, {}
        monkeypatch.setattr(job.time, "time", lambda: self.adesso)
        monkeypatch.setattr(job, "_TENTATE", {})
        monkeypatch.setattr(sfs, "_throttle_upstream_fetch", lambda: None)
        monkeypatch.setattr(fetch_cache_store, "write_fundamentals",
                            lambda _db, f, *, fetched_at=None: self.in_l2.update({f.ticker: (f, fetched_at)}))

    def cache(self, *schede: Fundamentals) -> None:
        sfs._CACHE.clear()
        sfs._CACHE.update({f.ticker: f for f in schede})

    def __call__(self, yahoo) -> list[str]:
        chiesti: list[str] = []

        class Ticker:
            def __init__(self, t: str) -> None:
                chiesti.append(t)
                self.annuale, self.quarterly_income_stmt, *valute = yahoo(t)
                conti, eps, ricavi = valute or ("USD", "USD", "USD")
                self._fundamentals = _finanziari(conti)
                self.earnings_estimate, self.revenue_estimate = _stima(eps), _stima(ricavi)

            @property
            def income_stmt(self) -> pd.DataFrame:
                self._fundamentals.financials._fetch_fundamentals_payload("indirizzo")
                return self.annuale

        self.mp.setattr("yfinance.Ticker", Ticker)
        job.run_completa_bilanci()
        return chiesti


@pytest.fixture
def giro(monkeypatch):
    yfinance_health.reset()
    yield Giro(monkeypatch)
    sfs._CACHE.clear()
    yfinance_health.reset()


def test_si_rileggono_solo_le_monche(giro) -> None:
    giro.cache(_scheda("A"), _scheda("PIENA", ricavi=1e9), _scheda("SOLO_EPS", eps=1.2), _scheda("B"),
               _scheda("SENZA_NIENTE", utile=None), _scheda("ERRORE", errore="404"))
    assert giro(lambda _t: PIENA) == ["A", "B"]
    assert set(giro.in_l2) == {"A", "B"}
    assert giro(lambda _t: PIENA) == []


def test_l_innesto_tocca_solo_i_bilanci_e_cio_che_ne_deriva(giro) -> None:
    prima = _scheda("A")
    foto = asdict(prima)
    giro.cache(prima)
    giro(lambda _t: PIENA)
    dopo = asdict(sfs._CACHE["A"])
    micro = {k for k in foto["micro"] if foto["micro"][k] != dopo["micro"][k]}
    assert {k for k in foto if foto[k] != dopo[k]} == {
        "annual", "quarterly", "micro", "valuta_eps", "valuta_stima_ricavi"}
    assert micro == {"revenue_growth_5y", "revenue_quarterly_growth"}
    assert dopo["annual"][-1] == {"fiscal_year_end": "2025-12-31", "revenue": 8e9, "net_income": 1.0, "eps": 2.0}
    assert dopo["micro"]["revenue_growth_5y"] == pytest.approx(1.0, abs=0.01)   # raddoppia ogni anno
    assert asdict(prima) == foto   # chi teneva la scheda di prima non la vede cambiare a meta'
    # Il resto non e' stato riletto: la data resta quella, anche nel database.
    assert giro.in_l2["A"] == (sfs._CACHE["A"], ORA - 3 * GIORNO)


def test_la_crescita_attesa_dell_anno_resta_la_prima_scelta(giro) -> None:
    f = _scheda("A")
    f.micro.revenue_growth_curr_fy = f.micro.revenue_growth = 3.0
    giro.cache(f)
    giro(lambda _t: PIENA)
    assert sfs._CACHE["A"].micro.revenue_growth == 3.0


def test_la_data_di_una_scheda_ritoccata_resta_la_sua_nel_database(db) -> None:
    ieri = time.time() - GIORNO
    fetch_cache_store.write_fundamentals(db, _scheda("A"))
    fetch_cache_store.write_fundamentals(db, _scheda("A"), fetched_at=ieri)
    assert fetch_cache_store.read_fetched_at(db, "A", "fundamentals") == pytest.approx(ieri, abs=1)
    fetch_cache_store.write_fundamentals(db, _scheda("A"))
    assert fetch_cache_store.read_fetched_at(db, "A", "fundamentals") == pytest.approx(time.time(), abs=60)


@pytest.mark.parametrize("letti", [VUOTA, SENZA_RICAVI, (PIENA[0], VUOTA[1])],
                         ids=["tabelle vuote", "ricavi ancora assenti", "trimestrale vuoto"])
def test_una_lettura_a_meta_non_tocca_niente_e_si_riprova_domani(giro, letti) -> None:
    prima = _scheda("A")
    giro.cache(prima)
    assert giro(lambda _t: letti) == ["A"]
    assert sfs._CACHE["A"] is prima
    assert giro.in_l2 == {}
    assert giro(lambda _t: PIENA) == []
    giro.adesso += GIORNO
    assert giro(lambda _t: PIENA) == ["A"]
    assert set(giro.in_l2) == {"A"}


def test_chi_ha_i_ricavi_ma_non_la_valuta_la_riceve(giro) -> None:
    """Le schede scritte prima di FA-217: PBR, conti in dollari e stime in reais."""
    giro.cache(_scheda("PBR", ricavi=1e9, eps=1.0, valuta=None), _scheda("GIA", ricavi=1e9, eps=1.0))
    assert giro(lambda _t: (*PIENA, "USD", "USD", "BRL")) == ["PBR"]
    f = sfs._CACHE["PBR"]
    assert (f.valuta_conti, f.valuta_eps, f.valuta_stima_ricavi) == ("USD", "USD", "BRL")
    assert giro.in_l2["PBR"] == (f, ORA - 3 * GIORNO)


def test_chi_ha_i_ricavi_riceve_la_sola_valuta(giro) -> None:
    """Il guasto di dicembre a meta', o un anno solo: i conti buoni restano."""
    f = _scheda("A", ricavi=1e9, eps=1.0, valuta=None)
    f.micro.revenue_growth_5y = 0.5   # calcolata con la scheda: non e' da rifare
    prima = deepcopy(f)
    for letti in (SENZA_RICAVI, (_tabella(ANNI[:1], [8e9]), VUOTA[1]), VUOTA):
        f.valuta_conti = None
        giro.cache(f)
        job._TENTATE.clear()
        giro(lambda _t, letti=letti: letti)
        assert sfs._CACHE["A"] == replace(prima, valuta_conti="USD", valuta_eps="USD", valuta_stima_ricavi="USD")


def test_i_ricavi_non_si_pagano_con_l_utile(giro) -> None:
    """Yahoo manda i ricavi e non l'utile netto, o meno anni di prima."""
    senza_utile = tuple(t.drop(index="Net Income") for t in PIENA)
    for letti in (senza_utile, (_tabella(ANNI[:1], [8e9]), PIENA[1])):
        giro.cache(_scheda("A"))
        job._TENTATE.clear()
        giro(lambda _t, letti=letti: letti)
        assert giro.in_l2 == {}
        assert [a.net_income for a in sfs._CACHE["A"].annual] == [1.0] * 4


@pytest.mark.parametrize(("stima", "letti", "riuscita"), [
    (1.5, (*PIENA, "USD", "", ""), False),         # aveva le stime: non sono state lette
    (1.5, (*PIENA, "KRW", None, None), True),      # SMSN.IL: stime senza valuta, per sempre
    (1.5, (*PIENA, "USD", "", "USD"), True),       # STMMI.MI: solo i ricavi
    (1.5, (*PIENA, "USD", "USD", ""), True),
    (None, (*PIENA, "USD", "", ""), True),         # nessun analista lo segue
    (0.0, (*PIENA, "USD", "", ""), True),          # zero e' «nessuna stima»
    (None, (*PIENA, None, "USD", "USD"), False),   # la valuta dei conti e' cio' che si cerca
])
def test_le_stime_sparite_dove_c_erano_sono_una_lettura_a_meta(giro, stima, letti, riuscita) -> None:
    f = _scheda("A", ricavi=1e9, eps=1.0, valuta=None)
    f.curr_fy_revenue_estimate = stima
    giro.cache(f)
    giro(lambda _t: letti)
    assert set(giro.in_l2) == ({"A"} if riuscita else set())


def test_chi_non_ha_trimestrali_si_completa_lo_stesso(giro) -> None:
    f = _scheda("A")
    f.quarterly = []
    giro.cache(f)
    giro(lambda _t: (PIENA[0], VUOTA[1]))
    assert sfs._CACHE["A"].annual[-1].revenue == 8e9


def test_un_lotto_per_volta(giro, monkeypatch) -> None:
    monkeypatch.setattr(job, "LOTTO", 2)
    giro.cache(*(_scheda(f"T{i}") for i in range(5)))
    assert [giro(lambda _t: PIENA) for _ in range(3)] == [["T0", "T1"], ["T2", "T3"], ["T4"]]


def test_se_yahoo_non_le_manda_ancora_si_ferma_dopo_tre(giro) -> None:
    giro.cache(*(_scheda(f"T{i}") for i in range(8)))
    assert giro(lambda _t: SENZA_RICAVI) == ["T0", "T1", "T2"]
    assert giro(lambda _t: SENZA_RICAVI) == ["T3", "T4", "T5"]   # i tre provati non fermano la coda


def test_tre_a_vuoto_non_di_fila_non_fermano_il_giro(giro) -> None:
    giro.cache(*(_scheda(f"T{i}") for i in range(8)))
    alterna = iter([False, False, True] * 3)
    assert len(giro(lambda _t: PIENA if next(alterna) else VUOTA)) == 8


def test_un_titolo_guasto_non_ferma_il_lotto(giro) -> None:
    def yahoo(t: str):
        if t == "A":
            raise ValueError("corpo malformato")
        return PIENA

    giro.cache(_scheda("A"), _scheda("B"))
    assert giro(yahoo) == ["A", "B"]
    assert set(giro.in_l2) == {"B"}


def test_un_limite_di_richieste_ferma_il_giro_e_si_segna(giro) -> None:
    def yahoo(_t: str):
        raise RuntimeError("Too Many Requests. Rate limited.")

    giro.cache(_scheda("A"), _scheda("B"))
    assert giro(yahoo) == ["A"]
    assert yfinance_health.status(yfinance_health.LANE_DEFAULT)["failures_in_window"] == 1
    assert job._TENTATE == {}


def test_il_breaker_aperto_ferma_il_giro_e_la_prova_riuscita_lo_richiude(giro) -> None:
    giro.cache(_scheda("A"), _scheda("B"))
    for _ in range(yfinance_health.N_FAILURES):
        yfinance_health.record_failure("429")
    assert giro(lambda _t: PIENA) == []
    stato = yfinance_health._states[yfinance_health.LANE_DEFAULT]
    stato.opened_at = ORA - yfinance_health.COOLDOWN_SECONDS - 1
    assert giro(lambda _t: PIENA) == ["A", "B"]
    assert stato.opened_at is None


def test_un_errore_passeggero_non_finisce_nel_database(giro) -> None:
    """La scheda e' diventata un errore mentre il lavoro la leggeva."""
    errore = Fundamentals(ticker="A", fetched_at=ORA, error="timed out")

    def yahoo(_t: str):
        sfs._CACHE["A"] = errore
        return PIENA

    giro.cache(_scheda("A"))
    assert giro(yahoo) == ["A"]
    assert sfs._CACHE["A"] is errore
    assert giro.in_l2 == {}


def test_le_mediane_di_settore_si_rifanno_dopo_un_lotto(giro, monkeypatch) -> None:
    """La loro cache si accorge delle schede nuove dalla data, che qui non cambia."""
    from app.services.score_service import sector_stats

    def con_cache() -> bool:
        monkeypatch.setattr(sector_stats, "_SECTOR_STATS_CACHE", {"chiave": "mediane"}, raising=True)
        giro(lambda _t: letti)
        return bool(sector_stats._SECTOR_STATS_CACHE)

    letti = PIENA
    giro.cache(_scheda("A"), _scheda("B"))
    assert con_cache() is False
    giro.cache(_scheda("C"))
    letti = VUOTA
    assert con_cache() is True   # niente di cambiato, niente da rifare
