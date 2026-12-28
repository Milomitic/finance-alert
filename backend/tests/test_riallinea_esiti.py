"""FA-164: gli esiti gia' maturati si riallineano ai dati di oggi.

Le barre salvate vengono riscritte dopo la maturazione (riscaricamento
dell'ultimo mese, buchi riparati, split): un esito fissato una volta
fotografa uno stato poi corretto. Misurato in produzione il 2026-11-14: il
90% delle mediane non si riproduceva piu'."""
from __future__ import annotations

import json
from datetime import date, timedelta

from sqlalchemy import select, update

from app.core.provenance import OUTCOME_METHOD_VERSION
from app.models import (
    Alert,
    EsitoOrizzonte,
    OhlcvDaily,
    SignalCandidate,
    SignalOutcome,
    Stock,
    StockSetup,
)
from app.services import esiti_orizzonti_service as eo
from app.services import signal_outcome_service as sos
from tests.nascite import sera

D0 = date(2026, 1, 5)


def _seme(db, n=40):
    titoli = []
    for k in range(n):
        s = Stock(ticker=f"R{k:02d}", exchange="NASDAQ", name=f"R {k}", country="US")
        db.add(s)
        db.flush()
        for i in range(60):
            c = 50.0 + k + i * (0.1 + k / 100)
            db.add(OhlcvDaily(stock_id=s.id, date=D0 + timedelta(days=i), open=c, high=c,
                              low=c, close=c, volume=1e6))
        titoli.append(s)
    a = Alert(stock_id=titoli[0].id, trigger_price=1.0, signal_name="trend_pullback",
              signal_date=D0 + timedelta(days=30),
              snapshot=json.dumps({"tone": "bull",
                                   "first_emitted_at": f"{D0 + timedelta(days=30)}T23:30:00+00:00"}))
    db.add(a)
    db.add(SignalCandidate(stock_id=titoli[1].id, detector="trend_pullback", tone="bear",
                           signal_date=D0 + timedelta(days=30), bar_date=D0 + timedelta(days=30),
                           created_at=sera(D0 + timedelta(days=30)),
                           close=1.0, strength=55, passa_forza=False, passa_trend=True,
                           passa_follow=True))
    db.commit()
    return titoli, a


def _correggi(db, stock_id: int, giorno: int, fattore: float) -> None:
    db.execute(update(OhlcvDaily).where(
        OhlcvDaily.stock_id == stock_id, OhlcvDaily.date == D0 + timedelta(days=giorno),
    ).values(close=OhlcvDaily.close * fattore))
    db.commit()


def test_una_barra_corretta_dopo_la_maturazione_cambia_l_esito(db, monkeypatch):
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    titoli, a = _seme(db)
    sos.mature_outcomes(db)
    sos.mature_candidate_outcomes(db)
    o = db.execute(select(SignalOutcome)).scalars().one()
    c = db.execute(select(SignalCandidate)).scalars().one()
    prima_alert, prima_scartato = o.fwd_return, c.fwd_return
    # Nessun cambiamento nei dati: niente da riallineare.
    assert sos.riallinea_esiti(db)["alert_cambiati"] == 0

    # La barra d'uscita di entrambi viene corretta, come farebbe un riscaricamento.
    _correggi(db, titoli[0].id, 35, 0.9)
    _correggi(db, titoli[1].id, 35, 1.1)
    out = sos.riallinea_esiti(db)
    assert (out["alert_cambiati"], out["scartati_cambiati"]) == (1, 1)
    db.refresh(o)
    db.refresh(c)
    assert o.fwd_return < prima_alert and c.fwd_return > prima_scartato
    assert o.method_version == OUTCOME_METHOD_VERSION
    # Il secondo passaggio non trova piu' niente: tocca solo cio' che cambia.
    assert sos.riallinea_esiti(db)["alert_cambiati"] == 0


def test_le_righe_del_replay_non_si_toccano(db, monkeypatch):
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    titoli, a = _seme(db)
    sos.mature_outcomes(db)
    db.execute(update(SignalOutcome).values(source="replay"))
    db.commit()
    _correggi(db, titoli[0].id, 35, 0.9)
    assert sos.riallinea_esiti(db)["alert_esaminati"] == 0


def test_gli_orizzonti_si_riallineano_con_lo_stesso_calcolo(db):
    titoli, a = _seme(db)
    eo.matura(db, eta_massima_giorni=None)
    righe = {r.orizzonte: r.rendimento for r in db.execute(select(EsitoOrizzonte)).scalars()}
    assert eo.riallinea(db) == (len(righe), 0)
    _correggi(db, titoli[0].id, 35, 0.9)     # uscita a 5 sedute
    esaminate, cambiate = eo.riallinea(db)
    assert esaminate == len(righe) and cambiate >= 1
    dopo = {r.orizzonte: r.rendimento for r in db.execute(select(EsitoOrizzonte)).scalars()}
    assert dopo[5] < righe[5] and dopo[1] == righe[1]
    assert eo.riallinea(db)[1] == 0


def test_il_job_salta_durante_una_scansione_e_altrimenti_riallinea(db, monkeypatch):
    import app.core.db as dbm
    from app.scheduler.jobs import riallinea_esiti as job
    from app.services import scan_lock

    chiamate = []
    monkeypatch.setattr(sos, "riallinea_esiti", lambda d: chiamate.append("alert"))
    monkeypatch.setattr(eo, "riallinea", lambda d: chiamate.append("orizzonti"))
    monkeypatch.setattr(dbm, "SessionLocal", lambda: db)
    monkeypatch.setattr(db, "close", lambda: None)

    monkeypatch.setattr(scan_lock, "is_running", lambda: True)
    job.run_riallinea_esiti()
    assert chiamate == []
    monkeypatch.setattr(scan_lock, "is_running", lambda: False)
    job.run_riallinea_esiti()
    assert chiamate == ["alert", "orizzonti"]


# ─── Il contratto del conteggio e del commit ──────────────────────────────
# Trovati dalla sonda di mutazione: senza questi, un contatore sbagliato, un
# ritorno anticipato con una sola delle due liste o un commit mancato
# passavano tutti.

def test_il_conteggio_degli_esaminati_e_esatto(db, monkeypatch):
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    _seme(db)
    sos.mature_outcomes(db)
    sos.mature_candidate_outcomes(db)
    assert sos.riallinea_esiti(db) == {
        "alert_esaminati": 1, "alert_cambiati": 0,
        "scartati_esaminati": 1, "scartati_cambiati": 0,
        "setup_esaminati": 0, "setup_cambiati": 0,
    }


def test_con_i_soli_alert_si_riallinea_e_si_salva(db, monkeypatch):
    """Nessuno scartato: il ritorno anticipato vale solo se mancano ENTRAMBI,
    e il commit parte anche se e' cambiato uno solo dei due."""
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    titoli, _a = _seme(db)
    db.query(SignalCandidate).delete()
    db.commit()
    sos.mature_outcomes(db)
    o = db.execute(select(SignalOutcome)).scalars().one()
    prima = o.fwd_return
    _correggi(db, titoli[0].id, 35, 0.9)
    out = sos.riallinea_esiti(db)
    assert (out["alert_cambiati"], out["scartati_esaminati"]) == (1, 0)
    db.rollback()                  # cio' che non e' stato salvato sparisce qui
    db.refresh(o)
    assert o.fwd_return < prima


def test_senza_commit_non_si_salva(db, monkeypatch):
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    titoli, _a = _seme(db)
    sos.mature_outcomes(db)
    sos.mature_candidate_outcomes(db)
    o = db.execute(select(SignalOutcome)).scalars().one()
    prima = o.fwd_return
    _correggi(db, titoli[0].id, 35, 0.9)
    assert sos.riallinea_esiti(db, commit=False)["alert_cambiati"] == 1
    db.rollback()
    db.refresh(o)
    assert o.fwd_return == prima


def test_un_valore_che_compare_o_sparisce_e_un_cambiamento():
    """Un esito che prima non c'era (o non c'e' piu') e' un cambiamento, e due
    assenze no. Con un solo None il confronto numerico solleverebbe."""
    assert sos._cambiato(None, 0.1) is True
    assert sos._cambiato(0.1, None) is True
    assert sos._cambiato(None, None) is False
    assert sos._cambiato(0.1, 0.1) is False
    assert sos._cambiato(0.1, 0.2) is True


# ─── Le righe maturate col metodo di prima (dalla barra del match) ───────────

def _torna_al_metodo_vecchio(db, o: SignalOutcome, barra: date) -> None:
    """La riga come la scriveva il codice fino al 2026-12-23."""
    o.signal_date, o.method_version = barra, "2026-09-16"
    o.entry_close, o.fwd_return, o.regime_at_signal = 1.0, 0.99, "bear"
    db.commit()


def test_una_riga_del_metodo_vecchio_riparte_dal_giorno_di_comparsa(db, monkeypatch):
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    _titoli, a = _seme(db)
    sos.mature_outcomes(db)
    o = db.execute(select(SignalOutcome)).scalars().one()
    giusti = (o.signal_date, o.entry_close, o.fwd_return, o.regime_at_signal)
    assert giusti[0] == D0 + timedelta(days=30) and giusti[3] == "bull"
    _torna_al_metodo_vecchio(db, o, D0 + timedelta(days=23))

    assert sos.riallinea_esiti(db)["alert_cambiati"] == 1
    db.rollback()                  # cio' che non e' stato salvato sparisce qui
    db.refresh(o)
    assert (o.signal_date, o.entry_close, o.fwd_return, o.regime_at_signal) == giusti
    assert o.method_version == OUTCOME_METHOD_VERSION
    assert a.signal_date == D0 + timedelta(days=30)      # l'alert non si tocca


def test_chi_coincide_gia_prende_solo_la_versione(db, monkeypatch):
    """Ricalcolata col metodo nuovo e uguale: e' verificata, non cambiata."""
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    _seme(db)
    sos.mature_outcomes(db)
    sos.mature_candidate_outcomes(db)
    o = db.execute(select(SignalOutcome)).scalars().one()
    c = db.execute(select(SignalCandidate)).scalars().one()
    o.method_version = c.method_version = None
    db.commit()
    out = sos.riallinea_esiti(db)
    assert (out["alert_cambiati"], out["scartati_cambiati"]) == (0, 0)
    db.rollback()
    db.refresh(o)
    db.refresh(c)
    assert o.method_version == c.method_version == OUTCOME_METHOD_VERSION


def test_orizzonte_non_trascorso_dal_giorno_giusto_resta_com_era(db, monkeypatch):
    """Maturata dal pivot, ma dalla comparsa le barre non bastano ancora: niente
    numeri a meta', e la versione vecchia dice che la riga e' da rifare."""
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    _titoli, a = _seme(db)
    sos.mature_outcomes(db)
    o = db.execute(select(SignalOutcome)).scalars().one()
    _torna_al_metodo_vecchio(db, o, D0 + timedelta(days=50))
    a.emitted_at = sera(D0 + timedelta(days=57))         # ultima barra: giorno 59
    db.commit()
    assert sos.riallinea_esiti(db)["alert_cambiati"] == 0
    db.refresh(o)
    assert (o.signal_date, o.method_version) == (D0 + timedelta(days=50), "2026-09-16")


def test_uno_scartato_si_misura_da_quando_la_scansione_l_ha_visto(db, monkeypatch):
    """Alert e scartati si confrontano fra loro: due giorni di partenza diversi
    misurerebbero i metodi, non i cancelli."""
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    titoli, _a = _seme(db)
    c = db.execute(select(SignalCandidate)).scalars().one()
    c.signal_date = D0 + timedelta(days=23)              # il pivot, sette giorni prima
    db.commit()
    assert sos.mature_candidate_outcomes(db) == 1
    barre = dict(db.execute(select(OhlcvDaily.date, OhlcvDaily.close)
                            .where(OhlcvDaily.stock_id == titoli[1].id)).all())
    atteso = float(barre[D0 + timedelta(days=35)]) / float(barre[D0 + timedelta(days=30)]) - 1
    assert abs(c.fwd_return - atteso) < 1e-9
    assert sos.riallinea_esiti(db)["scartati_cambiati"] == 0


def test_i_regimi_si_ricalcolano_a_lotti_e_per_tutti(db, monkeypatch):
    """Il primo riallineamento sposta righe su quasi mille titoli: le serie
    intere si caricano a lotti, e nessun titolo deve restare fuori."""
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    monkeypatch.setattr(sos, "_LOTTO_SERIE_INTERE", 2)
    titoli, _a = _seme(db)
    for t in titoli[1:5]:
        db.add(Alert(stock_id=t.id, trigger_price=1.0, signal_name="trend_pullback",
                     signal_date=D0 + timedelta(days=30), triggered_at=sera(D0 + timedelta(days=30)),
                     snapshot=json.dumps({"tone": "bull"})))
    db.commit()
    assert sos.mature_outcomes(db) == 5
    for o in db.execute(select(SignalOutcome)).scalars():
        _torna_al_metodo_vecchio(db, o, D0 + timedelta(days=23))
    lotti: list[int] = []
    vero = sos._load_stock_closes
    monkeypatch.setattr(sos, "_load_stock_closes", lambda d, ids: lotti.append(len(ids)) or vero(d, ids))
    assert sos.riallinea_esiti(db)["alert_cambiati"] == 5
    assert lotti == [2, 2, 1]
    assert {o.regime_at_signal for o in db.execute(select(SignalOutcome)).scalars()} == {"bull"}


# ─── Le conversioni dei setup ──────────────────────────────────────────────

def _convertito(db, stock, *, evento: int | None, vista: int, alert=None) -> StockSetup:
    r = StockSetup(stock_id=stock.id, detector="trend_pullback", tone="bull", proximity=0.8,
                   convenience=70.0, missing="-", status="converted", shortlisted=True,
                   first_seen_at=sera(D0 + timedelta(days=10)), last_seen_at=sera(D0 + timedelta(days=vista)),
                   resolved_at=sera(D0 + timedelta(days=vista)),
                   conversion_source="live" if evento is not None else "legacy",
                   converted_signal_date=None if evento is None else D0 + timedelta(days=evento),
                   converted_tone="bull", converted_alert_id=None if alert is None else alert.id)
    db.add(r)
    db.commit()
    return r


def _metodo_vecchio(db, r: StockSetup) -> None:
    r.outcome_signal_date, r.outcome_method_version = D0 + timedelta(days=23), "2026-09-16"
    r.outcome_fwd_return, r.outcome_mkt_neutral_excess, r.outcome_mkt_neutral_hit = 0.99, 0.99, 1
    db.commit()


def _esito(r: StockSetup) -> tuple:
    return (r.outcome_signal_date, r.outcome_fwd_return, r.outcome_mkt_neutral_excess,
            r.outcome_mkt_neutral_hit, r.outcome_horizon_days, r.outcome_method_version)


def test_una_conversione_del_metodo_vecchio_riparte_da_quando_e_vista(db, monkeypatch):
    """Anche senza alert ne' scartati da riallineare."""
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    titoli, a = _seme(db)
    db.delete(a)
    db.query(SignalCandidate).delete()
    r = _convertito(db, titoli[3], evento=23, vista=30)
    assert sos.mature_setup_outcomes(db) == 1
    giusto = _esito(r)
    assert giusto[0] == D0 + timedelta(days=30) and giusto[3] is not None
    _metodo_vecchio(db, r)

    out = sos.riallinea_esiti(db)
    assert (out["setup_esaminati"], out["setup_cambiati"]) == (1, 1)
    db.rollback()
    db.refresh(r)
    assert _esito(r) == giusto
    assert sos.riallinea_esiti(db)["setup_cambiati"] == 0


def test_una_conversione_senza_data_segue_la_riga_del_magazzino(db, monkeypatch):
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    titoli, a = _seme(db)
    sos.mature_outcomes(db)
    r = _convertito(db, titoli[0], evento=None, vista=30, alert=a)
    assert sos.mature_setup_outcomes(db) == 1
    _correggi(db, titoli[0].id, 35, 0.9)
    out = sos.riallinea_esiti(db)
    assert (out["alert_cambiati"], out["setup_cambiati"]) == (1, 1)
    db.rollback()
    db.refresh(r)
    o = db.execute(select(SignalOutcome)).scalars().one()
    assert (r.outcome_fwd_return, r.outcome_signal_date) == (o.fwd_return, o.signal_date)
    # Una riga del magazzino sparita non cancella l'esito gia' preso.
    db.delete(o)
    db.commit()
    assert sos.riallinea_esiti(db)["setup_cambiati"] == 0
    assert r.outcome_fwd_return is not None


def test_una_conversione_non_ancora_misurabile_resta_com_era(db, monkeypatch):
    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    titoli, _a = _seme(db)
    r = _convertito(db, titoli[3], evento=45, vista=50)
    assert sos.mature_setup_outcomes(db) == 1
    _metodo_vecchio(db, r)
    r.resolved_at = sera(D0 + timedelta(days=57))        # ultima barra: giorno 59
    db.commit()
    prima = _esito(r)
    assert sos.riallinea_esiti(db)["setup_cambiati"] == 0
    assert _esito(r) == prima


def test_dopo_il_riallineamento_la_calibrazione_mostra_i_numeri_nuovi(db, monkeypatch):
    """La cache guardava id massimo e conteggio, che una riscrittura sul posto non
    cambia: il pannello restava sui numeri vecchi fino all'esito dopo."""
    from app.services import rule_performance_service as rps

    monkeypatch.setattr(sos, "_horizon_days", lambda _d: 5)
    titoli, _a = _seme(db)
    sos.mature_outcomes(db)
    db.query(SignalOutcome).update({"strength": 75})
    db.commit()
    prima = rps.compute_calibration(db, window=5)
    assert rps.compute_calibration(db, window=5) is prima          # la cache c'e'
    _correggi(db, titoli[0].id, 35, 0.5)
    assert sos.riallinea_esiti(db)["alert_cambiati"] == 1
    dopo = rps.compute_calibration(db, window=5)
    assert [b.mean_pct for b in dopo.by_confidence] != [b.mean_pct for b in prima.by_confidence]
    # Cambia solo il mercato: stesso rendimento, altro eccesso. E' il caso piu'
    # comune, e lo vede solo la seconda somma della chiave.
    for t in titoli[1:]:
        _correggi(db, t.id, 35, 0.1)
    assert sos.riallinea_esiti(db)["alert_cambiati"] == 1
    ultima = rps.compute_calibration(db, window=5)
    assert [b.mean_pct for b in ultima.by_confidence] == [b.mean_pct for b in dopo.by_confidence]
    assert [b.hit_rate for b in ultima.by_confidence] != [b.hit_rate for b in dopo.by_confidence]
