import asyncio

import httpx
import pytest

import finance_alert_mcp as srv


def _client(gestore) -> httpx.Client:
    return httpx.Client(base_url="https://app.test", transport=httpx.MockTransport(gestore))


def test_chiama_manda_solo_get_e_toglie_i_parametri_vuoti() -> None:
    viste = []

    def gestore(req: httpx.Request) -> httpx.Response:
        viste.append(req)
        return httpx.Response(200, json={"ok": True})

    assert srv.chiama("/api/x", {"a": 1, "b": None}, client=_client(gestore)) == {"ok": True}
    assert viste[0].method == "GET"
    assert dict(viste[0].url.params) == {"a": "1"}


@pytest.mark.parametrize(("codice", "frase"), [(401, "Token rifiutato"), (404, "Non trovato"), (500, "ha risposto 500")])
def test_gli_errori_diventano_frasi(codice: int, frase: str) -> None:
    with pytest.raises(srv.ErroreApp, match=frase):
        srv.chiama("/api/x", client=_client(lambda r: httpx.Response(codice, text="no")))


def test_un_tempo_scaduto_nomina_l_allowlist() -> None:
    def gestore(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("lento", request=req)

    with pytest.raises(srv.ErroreApp, match="allowlist"):
        srv.chiama("/api/x", client=_client(gestore))


def test_il_token_mancante_lo_dice(tmp_path) -> None:
    with pytest.raises(srv.ErroreApp, match="Token non trovato"):
        srv.leggi_token(tmp_path / "manca")
    (tmp_path / "vuoto").write_text("  \n", encoding="utf-8")
    with pytest.raises(srv.ErroreApp, match="vuoto"):
        srv.leggi_token(tmp_path / "vuoto")


def test_sfoltisci_toglie_le_serie_e_dichiara_i_tagli() -> None:
    x = srv.sfoltisci({"ohlcv": [1, 2], "nome": "A", "lista": list(range(30))})
    assert "ohlcv" not in x
    assert x["lista"][:3] == [0, 1, 2]
    assert x["lista"][-1] == "... altri 5 elementi non mostrati"


def test_il_segnale_si_legge_all_emissione_non_all_ultima_revisione() -> None:
    a = {"id": 7, "rule_kind": "signal:candle_reversal", "ticker": "AAPL", "trigger_price": 120.0,
         "triggered_at": "2026-11-05T23:30:00", "signal_date": "2026-11-05", "currency": "USD",
         "archived_at": None,
         "snapshot": {"tone": "bull", "strength": 90, "first_strength": 71, "first_price": 100.0,
                      "first_emitted_at": "2026-11-02T23:30:00", "horizon": "short"}}
    r = srv.riassumi_segnale(a)
    assert r["detector"] == "candle_reversal"
    assert (r["prezzo_ingresso"], r["forza"], r["comparso_il"]) == (100.0, 71, "2026-11-02")


def test_ogni_strumento_e_dichiarato_di_sola_lettura() -> None:
    strumenti = asyncio.run(srv.mcp.list_tools())
    assert len(strumenti) >= 10
    for s in strumenti:
        assert s.annotations is not None and s.annotations.read_only_hint, s.name
        # E in rete esce col nome del protocollo, che e' quello che il client legge.
        assert s.annotations.model_dump(by_alias=True, exclude_none=True)["readOnlyHint"] is True
        assert s.annotations.destructive_hint is False


def _barra(d: str, c: float) -> dict:
    return {"date": d, "open": c, "high": c + 1, "low": c - 1, "close": c, "volume": 10}


def test_storico_di_un_titolo_viene_dal_catalogo_con_l_intervallo(monkeypatch) -> None:
    chiamate = []

    def finto(percorso, parametri=None, **kw):
        chiamate.append((percorso, parametri))
        return [_barra("2020-01-02", 10.123456), _barra("2020-01-03", 11)]

    monkeypatch.setattr(srv, "chiama", finto)
    r = srv.leggi_storico("aapl", dal="2020-01-01", al="2020-12-31")
    assert chiamate == [("/api/stocks/AAPL/ohlcv", {"dal": "2020-01-01", "al": "2020-12-31"})]
    assert r["fonte"].startswith("catalogo")
    assert (r["barre"], r["dal"], r["al"]) == (2, "2020-01-02", "2020-01-03")
    assert r["colonne"] == ["data", "apertura", "massimo", "minimo", "chiusura", "volume"]
    assert r["righe"][0] == ["2020-01-02", 10.1235, 11.1235, 9.1235, 10.1235, 10]


def test_storico_di_un_indice_ripiega_sui_mercati_e_taglia_alle_date(monkeypatch) -> None:
    """Il catalogo risponde vuoto per ^IXIC; i mercati rendono TUTTA la
    storia, quindi l'intervallo si applica nel server MCP."""
    def finto(percorso, parametri=None, **kw):
        if percorso.startswith("/api/stocks/"):
            return []
        assert (percorso, parametri) == ("/api/markets/^IXIC/detail",
                                         {"range": "1d", "storia": "completa"})
        return {"bars": [_barra("1999-12-31", 1), _barra("2016-01-04", 2),
                         _barra("2016-01-05", 3), _barra("2026-01-02", 4)]}

    monkeypatch.setattr(srv, "chiama", finto)
    r = srv.leggi_storico("^ixic", dal="2016-01-01", al="2025-12-31", solo_chiusure=True)
    assert r["fonte"].startswith("mercati")
    assert r["colonne"] == ["data", "chiusura"]
    assert r["righe"] == [["2016-01-04", 2.0], ["2016-01-05", 3.0]]


def test_storico_senza_dal_copre_dieci_anni_piu_il_riscaldamento(monkeypatch) -> None:
    visti = {}

    def finto(percorso, parametri=None, **kw):
        visti.update(parametri or {})
        return [_barra("2020-01-02", 1)]

    monkeypatch.setattr(srv, "chiama", finto)
    srv.leggi_storico("AAPL")
    oggi = srv.date.today()
    dieci_anni_fa = srv.date(oggi.year - 10, oggi.month, 1).isoformat()
    assert visti["dal"] < dieci_anni_fa


def test_storico_di_un_simbolo_sconosciuto_elenca_i_mercati(monkeypatch) -> None:
    def finto(percorso, parametri=None, **kw):
        if percorso.startswith("/api/stocks/"):
            return []
        raise srv.ErroreApp("Non trovato")

    monkeypatch.setattr(srv, "chiama", finto)
    with pytest.raises(srv.ErroreApp, match=r"\^IXIC"):
        srv.leggi_storico("XYZ")


# ─── FA-159 ────────────────────────────────────────────────────────────────

def test_prestazioni_riassunte_e_dettaglio_su_richiesta(monkeypatch) -> None:
    cella = {"n": 100, "effective_n": 4, "horizon_days": 21, "mkt_neutral_hit_rate": 52.0,
             "skill_ci_low": 30.0, "skill_ci_high": 70.0, "skill_verdict": "inconclusive",
             "abs_hit_rate": 55.0, "avg_fwd_return": 0.4, "rumore": "x" * 1000}
    risposta = {"meta": {"total_rows": 100}, "overall": cella,
                "detectors": [{"detector": "sr_flip", "total": cella, "by_regime": [cella] * 5}]}
    monkeypatch.setattr(srv, "chiama", lambda p, q=None: risposta)
    r = srv.prestazioni_detector()
    assert r["detector"] == [{"detector": "sr_flip", **srv.riassumi_cella(cella)}]
    assert r["detector"][0]["effective_n"] == 4 and r["detector"][0]["giorni"] is None
    assert "rumore" not in str(r)
    assert srv.prestazioni_detector("sr_flip")["by_regime"]
    assert srv.prestazioni_detector("nessuno")["disponibili"] == ["sr_flip"]


def test_lo_screener_rifiuta_filtri_sconosciuti_e_riassume_le_righe(monkeypatch) -> None:
    chiamate = []

    def finto(p, q=None):
        chiamate.append((p, q))
        return {"total": 1, "items": [{"stock": {"ticker": "AAPL", "name": "Apple", "sector": "Tech"},
                                       "score": {"composite": 70}, "technical": {"composite": 60, "posture": "Forte"},
                                       "metrics": {"last_close": 200.0, "change_pct": 1.2, "rsi14": 55}}]}
    monkeypatch.setattr(srv, "chiama", finto)
    assert "accettati" in srv.screener({"settore": "x"})
    r = srv.screener({"min_score": 60, "sector": ["Technology"]}, limite=500)
    assert r["titoli"][0] == {"ticker": "AAPL", "nome": "Apple", "settore": "Tech", "qualita": 70,
                              "tecnico": 60, "postura": "Forte", "prezzo": 200.0,
                              "variazione_pct": 1.2, "rsi": 55}
    assert chiamate[-1] == ("/api/stocks/search", {"min_score": 60, "sector": ["Technology"], "limit": 100})


def test_primo_passaggio_rischio_e_confronti_chiamano_le_rotte_giuste(monkeypatch) -> None:
    chiamate = []

    def finto(p, q=None):
        chiamate.append((p, q))
        if p.endswith("variazione-punteggio"):
            raise srv.ErroreApp("404")
        return {"ok": True}
    monkeypatch.setattr(srv, "chiama", finto)
    srv.primo_passaggio(" soxl ", 0.05, 0.1, lato="short", sedute=10)
    assert chiamate[-1] == ("/api/etoro/primo-passaggio", {"simbolo": "SOXL", "stop_pct": 0.05,
                                                           "target_pct": 0.1, "lato": "short", "sedute": 10})
    srv.rischio_posizioni()
    assert chiamate[-1][0] == "/api/etoro/rischio"
    c = srv.confronti("aapl")
    assert c["pari"] == {"ok": True} and "404" in c["variazione_punteggio"]


def test_studio_sceglie_la_rotta_e_limita_l_orizzonte_dell_evento(monkeypatch) -> None:
    chiamate = []
    monkeypatch.setattr(srv, "chiama", lambda p, q=None: chiamate.append((p, q)) or {})
    srv.studio("evento", " aapl ", orizzonte=30)
    assert chiamate[-1] == ("/api/studio/evento", {"simbolo": "AAPL", "tipo": "trimestrali",
                                                   "serie_macro": None, "sorpresa": "tutte", "orizzonte": 10})
    srv.studio("evento", "AAPL", sorpresa="mancate")
    assert chiamate[-1][1]["sorpresa"] == "mancate"
    srv.studio("evento", "AAPL", tipo="macro", serie_macro="CPIAUCSL", sorpresa="sopra")
    assert chiamate[-1][1]["sorpresa"] == "sopra" and chiamate[-1][1]["tipo"] == "macro"
    srv.studio("sensibilita", "SOXL", soglia_pct=-20)
    assert chiamate[-1] == ("/api/studio/sensibilita", {"simbolo": "SOXL", "sedute": 5, "soglia_pct": -20})
    srv.studio("stagionalita", "^GSPC")
    assert chiamate[-1][0] == "/api/studio/stagionalita"
    srv.studio("dopo_movimento", "SOXL", soglia_pct=-20)
    assert chiamate[-1][1]["soglia_pct"] == -20
    assert "modelli" in srv.studio("boh", "X")
    srv.studio("dopo_livello", "aapl", condizione="rsi_sotto_30", orizzonte=10, contesto="vix_alto")
    assert chiamate[-1] == ("/api/studio/dopo_livello", {"simbolo": "AAPL", "condizione": "rsi_sotto_30",
                                                         "orizzonte": 10, "contesto": "vix_alto"})
    assert "condizioni" in srv.studio("dopo_livello", "AAPL")  # senza condizione non chiama l'API
    srv.studio("cono", "^GSPC", orizzonte=63)
    assert chiamate[-1] == ("/api/studio/cono", {"simbolo": "^GSPC", "orizzonte": 63})
    srv.studio("dopo_movimento", "SOXL", contesto="curva_invertita")
    assert chiamate[-1][1]["contesto"] == "curva_invertita"
    srv.studio("dopo_segnale", " eni.mi ", detector="trend_pullback", tono="bull")
    assert chiamate[-1] == ("/api/studio/dopo_segnale", {"simbolo": "ENI.MI", "detector": "trend_pullback",
                                                         "tono": "bull"})
    srv.studio("dopo_segnale", "ENI.MI", detector="candle_reversal")
    assert chiamate[-1][1]["tono"] is None  # i due versi insieme
    fatte = len(chiamate)
    assert "errore" in srv.studio("dopo_segnale", "ENI.MI")  # senza detector non chiama l'API
    assert len(chiamate) == fatte
    assert "dopo_segnale" in srv.studio("boh", "X")["modelli"]


def test_studio_contro_un_riferimento_e_sul_rapporto(monkeypatch) -> None:
    chiamate = []
    monkeypatch.setattr(srv, "chiama", lambda p, q=None: chiamate.append((p, q)) or {})
    for modello in ("dopo_movimento", "sensibilita", "dopo_livello"):
        srv.studio(modello, "aapl", condizione="rsi_sotto_30", contro=" tsm ", su="rapporto")
        assert (chiamate[-1][1]["netto"], chiamate[-1][1]["su"]) == ("TSM", "rapporto"), modello
    for modello in ("stagionalita", "evento"):
        srv.studio(modello, "AAPL", contro="^GSPC")
        assert chiamate[-1][1]["netto"] == "^GSPC", modello
    # Senza «contro» e senza rapporto la domanda resta quella di prima.
    srv.studio("dopo_movimento", "AAPL")
    assert "netto" not in chiamate[-1][1] and "su" not in chiamate[-1][1]
    fatte = len(chiamate)
    # Dove il rapporto non esiste si dice, invece di rispondere sul prezzo.
    assert "errore" in srv.studio("stagionalita", "AAPL", contro="TSM", su="rapporto")
    assert "errore" in srv.studio("dopo_movimento", "AAPL", su="rapporto")
    assert "errore" in srv.studio("cono", "AAPL", contro="TSM")
    assert len(chiamate) == fatte


def test_studio_legame_chiede_la_sua_rotta_e_toglie_la_storia(monkeypatch) -> None:
    chiamate: list = []

    def finta(path, params=None):
        chiamate.append((path, params))
        return {"oggi": {"beta": 2.0}, "storia": [{"data": "2026-01-02"}]}

    monkeypatch.setattr(srv, "chiama", finta)
    assert srv.studio("legame", " aapl ", contro=" tsm ", finestra=120) == {"oggi": {"beta": 2.0}}
    assert chiamate[-1] == ("/api/studio/legame", {"simbolo": "AAPL", "contro": "TSM", "finestra": 120})
    srv.studio("legame", "AAPL")
    assert chiamate[-1][1] == {"simbolo": "AAPL", "contro": None, "finestra": 60}
    assert "errore" in srv.studio("legame", "AAPL", su="rapporto")
    assert len(chiamate) == 2


def test_studio_multipli_chiede_il_confronto_e_sfoltisce_le_voci(monkeypatch) -> None:
    chiamate = []
    pesante = {"condizione": {"casi": 12}, "base": {"casi": 90}, "elenco_casi": [{}] * 3,
               "istogramma": [{}], "percorso": [{}]}
    risposta = {"voci": [{"simbolo": "AAPL", "errore": None, "risultato": dict(pesante)},
                         {"simbolo": "NOPE", "errore": "Nessuna storia per NOPE", "risultato": None}],
                "simboli_guardati": 1}
    monkeypatch.setattr(srv, "chiama", lambda p, q=None: chiamate.append((p, q)) or risposta)
    out = srv.studio_multipli("dopo_movimento", " aapl ", ["nope"], soglia_pct=-7)
    assert chiamate[-1] == ("/api/studio/multipli", {
        "modello": "dopo_movimento", "simbolo": "AAPL", "altri": "NOPE", "orizzonte": 21,
        "sedute": 5, "soglia_pct": -7, "netto": None, "su": None, "contesto": None})
    assert [v["simbolo"] for v in out["voci"]] == ["AAPL", "NOPE"]
    assert out["voci"][0]["risultato"] == {"condizione": {"casi": 12}, "base": {"casi": 90}}
    assert out["voci"][1]["errore"] == "Nessuna storia per NOPE"
    srv.studio_multipli("dopo_livello", "AAPL", ["TSM", "MSFT"], condizione="sopra_ema200", contro="^GSPC",
                        su="rapporto", orizzonte=10)
    assert chiamate[-1][1] == {"modello": "dopo_livello", "simbolo": "AAPL", "altri": "TSM,MSFT", "orizzonte": 10,
                               "condizione": "sopra_ema200", "netto": "^GSPC", "su": "rapporto", "contesto": None}
    fatte = len(chiamate)
    assert "errore" in srv.studio_multipli("cono", "AAPL", ["TSM"])
    assert "errore" in srv.studio_multipli("dopo_livello", "AAPL", ["TSM"])
    assert "errore" in srv.studio_multipli("dopo_movimento", "AAPL", [])
    assert len(chiamate) == fatte


def test_studio_un_su_scritto_male_non_diventa_il_prezzo(monkeypatch) -> None:
    chiamate = []
    monkeypatch.setattr(srv, "chiama", lambda p, q=None: chiamate.append((p, q)) or {})
    assert "errore" in srv.studio("dopo_movimento", "AAPL", contro="TSM", su="ratio")
    assert "errore" in srv.studio_multipli("dopo_movimento", "AAPL", ["TSM"], contro="TSM", su="Rapporto")
    assert "errore" in srv.studio_multipli("dopo_movimento", "AAPL", ["MSFT"], su="rapporto")
    assert chiamate == []


def test_il_motivo_di_un_errore_arriva_a_chi_chiama(monkeypatch) -> None:
    """`mcp` 2.x inoltra il testo delle sole `ToolError`: di ogni altra eccezione
    il modello vede «Error executing tool <nome>» e basta, e le frasi scritte per
    spiegare (allowlist, token, non trovato) si perdono."""
    def finto(percorso, parametri=None, **kw):
        raise srv.ErroreApp("Token rifiutato (401)")

    monkeypatch.setattr(srv, "chiama", finto)
    with pytest.raises(Exception, match="Token rifiutato"):
        asyncio.run(srv.mcp.call_tool("titolo", {"ticker": "AAPL"}))


@pytest.mark.parametrize("contenuto", ["FINTO123\nseconda", "FINTO123 seconda", "FINTO123\x00x"])
def test_un_token_malformato_non_finisce_nel_messaggio(tmp_path, contenuto: str) -> None:
    """httpx cita l'intestazione intera nell'errore di un valore illecito, e
    quell'errore ora arriva a chi chiama: il token si rifiuta prima, senza citarlo."""
    percorso = tmp_path / "token"
    percorso.write_text(contenuto, encoding="utf-8")
    with pytest.raises(srv.ErroreApp) as e:
        srv.leggi_token(percorso)
    assert "FINTO123" not in str(e.value)
