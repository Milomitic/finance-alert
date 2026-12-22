"""I confini dei setup, che nessun test percorreva.

⚠️ `setup_service` uccideva 49 dei suoi 90 mutanti. E' il modulo dei segnali
«in formazione»: decide chi entra nella lista, chi ne esce, e quanto anticipo
il prodotto dichiara di aver dato — cioe' il numero che giustifica l'esistenza
della funzione.

Due cose emerse dal triage, e nessuna delle due era «scrivere il test
mancante»:

1. Il file conteneva DUE mediane, e non erano duplicati: quella annidata in
   `conversion_stats` NON ordinava. Funzionava perche' il chiamante passava
   l'elenco gia' ordinato venti righe sopra — la sua correttezza dipendeva da
   qualcun altro e niente lo diceva. Su un elenco non ordinato rispondevano 30
   contro 7. Ora ce n'e' una sola, e ordina.
2. `_median_of` dichiarava `-> float | None` e nel caso DISPARI restituiva
   l'int ricevuto. Un'annotazione vera meta' delle volte e' peggio di nessuna,
   perche' chi legge smette di controllare.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace

import pytest

from app.models import Stock
from app.models.scan_run import KIND_ALERTS_SCAN, ScanRun
from app.models.stock_setup import REASON_AGED, STATUS_ACTIVE, StockSetup
from app.services import setup_service as ss
from app.signals.setups.base import SetupMatch, convenience

# ─── 1. La mediana ────────────────────────────────────────────────────────


def test_la_mediana_ORDINA_da_sola() -> None:
    """⚠️ Il test che la seconda mediana non aveva.

    Gli anticipi arrivano dalla query in un ordine qualsiasi; la mediana non
    puo' dipendere da chi la chiama. Su questo elenco la versione che non
    ordinava rispondeva 30 — il massimo — invece di 7."""
    assert ss._median_of([14, 2, 30, 1, 7]) == 7.0


def test_la_mediana_pari_e_la_MEDIA_dei_due_centrali() -> None:
    """`(ys[mid - 1] + ys[mid]) / 2.0`: i mutanti spostano l'indice a `mid - 2`
    e il divisore a 3, e in entrambi i casi il numero resta plausibile."""
    assert ss._median_of([1, 2, 3, 4]) == 2.5


def test_la_mediana_dispari_e_l_elemento_CENTRALE() -> None:
    """`mid = len(ys) // 2`: col mutante `// 3` l'indice scivola verso il basso
    e la «mediana» diventa un quantile qualsiasi — su cinque elementi il
    secondo invece del terzo."""
    assert ss._median_of([10, 20, 30, 40, 50]) == 30.0


def test_la_mediana_e_SEMPRE_un_float() -> None:
    """L'annotazione dice `float | None` e ora e' vera anche nel caso dispari.
    ⚠️ Non e' pignoleria: `median_lead_days` finisce in JSON, e un 7 e un 7.0
    si leggono diversamente a schermo."""
    assert isinstance(ss._median_of([1, 2, 3]), float)
    assert isinstance(ss._median_of([1, 2, 3, 4]), float)


def test_la_mediana_di_NIENTE_e_None_non_zero() -> None:
    """Un elenco vuoto non ha mediana. Zero sarebbe un valore, e a schermo
    «anticipo mediano 0 giorni» direbbe che il prodotto non anticipa niente —
    la stessa regola di onesta' per cui il tasso di conversione e' None e non
    0% finche' nulla si e' risolto."""
    assert ss._median_of([]) is None


# ─── 2. Il sommario dei rendimenti ────────────────────────────────────────


def _esito(giorno: date, *, colpo: int | None, eccesso: float | None = 0.01,
           rendimento: float = 0.02, orizzonte: int = 1):
    return SimpleNamespace(
        signal_date=giorno, horizon_days=orizzonte, mkt_neutral_hit=colpo,
        mkt_neutral_excess=eccesso, fwd_return=rendimento,
    )


def _distanziati(n: int, colpi: int):
    d0 = date(2026, 1, 1)
    return [_esito(d0 + timedelta(days=10 * i), colpo=1 if i < colpi else 0)
            for i in range(n)]


def test_il_tasso_conta_i_COLPI_non_il_complemento() -> None:
    """`sum(1 for o in judged if o.mkt_neutral_hit == 1)` -> `!=`.

    Col mutante il conteggio passa ai NON colpi e il tasso si specchia: 30%
    diventa 70% e viceversa. Nessun errore, nessun pannello vuoto — solo il
    numero che decide se un setup «funziona», con il segno rovesciato."""
    s = ss._return_summary(_distanziati(10, 3))
    assert s["converted_hit_rate"] == pytest.approx(30.0)


def test_gli_esiti_senza_giudizio_non_entrano_nel_tasso() -> None:
    """`judged = [o for o in outcomes if o.mkt_neutral_hit is not None]`.

    ⚠️ Un esito senza riferimento di mercato non e' un fallimento: e' assente.
    Contarlo come zero abbasserebbe il tasso in proporzione a quanti giorni non
    hanno un riferimento — cioe' misurerebbe la copertura dei dati e la
    chiamerebbe efficacia."""
    righe = _distanziati(4, 2) + [_esito(date(2026, 6, 1), colpo=None)]
    s = ss._return_summary(righe)
    assert s["converted_judged"] == 4
    assert s["converted_hit_rate"] == pytest.approx(50.0)


def test_il_campione_e_scarso_SOTTO_la_soglia_non_SU() -> None:
    """`"converted_low_confidence": eff_n < _DEFAULT_MIN_N`, bordo escluso.

    Con esattamente `_DEFAULT_MIN_N` finestre indipendenti il campione NON e'
    scarso. ⚠️ Come nel cubo dei detector, la pastiglia oggi e' accesa quasi
    sempre: proprio per questo il bordo va fissato, perche' un flag sempre
    acceso non si distingue da un flag rotto."""
    from app.services.detector_performance_service import _DEFAULT_MIN_N

    n = _DEFAULT_MIN_N
    al_bordo = ss._return_summary(_distanziati(n, n // 2))
    assert al_bordo["converted_effective_n"] == n
    assert al_bordo["converted_low_confidence"] is False
    sotto = ss._return_summary(_distanziati(n - 1, (n - 1) // 2))
    assert sotto["converted_low_confidence"] is True


def test_gli_estremi_dell_intervallo_non_sono_SCAMBIATI() -> None:
    """`"converted_ci_low": ci[0]` -> `ci[1]`.

    Col mutante l'estremo alto viene presentato come quello basso, quindi
    l'intervallo si legge rovesciato — e un intervallo il cui «minimo» supera
    il suo «massimo» e' proprio la forma che un lettore attento userebbe per
    accorgersene, se solo qualcuno gliela mostrasse coerente."""
    s = ss._return_summary(_distanziati(20, 14))
    assert s["converted_ci_low"] is not None
    assert s["converted_ci_low"] < s["converted_hit_rate"] < s["converted_ci_high"]


def test_senza_esiti_giudicati_non_c_e_un_intervallo() -> None:
    """`if rate is not None and eff_n` -> `or`: col mutante basta uno dei due,
    quindi `sized_interval(rate_pct=None, ...)` riceve un tasso inesistente.
    Un intervallo attorno a niente."""
    s = ss._return_summary([_esito(date(2026, 1, 1), colpo=None)])
    assert s["converted_hit_rate"] is None
    assert s["converted_ci_low"] is None
    assert s["converted_ci_high"] is None
    assert s["converted_effective_n"] == 0


# ─── 3. Le righe per detector ─────────────────────────────────────────────


def _convertiti(n: int, colpi: int):
    """`n` setup convertiti di uno stesso detector, coi loro esiti."""
    conv = [SimpleNamespace(id=i, detector="sr_flip", tone="bull") for i in range(n)]
    return conv, dict(enumerate(_distanziati(n, colpi)))


def test_la_riga_del_detector_conta_colpi_e_mancati() -> None:
    """`hits = sum(1 for o in judged if o.mkt_neutral_hit == 1)`: nessun test
    guardava i conteggi PER DETECTOR, che sono quelli con cui si sceglie di quale
    setup fidarsi. Col verso rovesciato «3 su 10» diventa «7 su 10»."""
    conv, esiti = _convertiti(10, 3)
    (riga,) = ss._per_detector(conv, [], esiti)
    assert (riga["judged"], riga["positive"], riga["negative"]) == (10, 3, 7)
    assert riga["hit_rate"] == 30.0


def test_i_tassi_del_detector_hanno_una_cifra_decimale() -> None:
    """Un convertito a segno su tre, piu' tre scaduti: 33,3 e 50, non 33,33."""
    conv, esiti = _convertiti(3, 1)
    scaduti = [SimpleNamespace(id=100 + i, detector="sr_flip", tone="bull") for i in range(3)]
    (riga,) = ss._per_detector(conv, scaduti, esiti)
    assert riga["hit_rate"] == 33.3
    assert riga["conversion_rate"] == 50.0
    conv, esiti = _convertiti(1, 0)
    (riga,) = ss._per_detector(conv, scaduti[:2], esiti)
    assert riga["conversion_rate"] == 33.3


def test_l_intervallo_del_detector_non_e_SCAMBIATO() -> None:
    """`"ci_low": ci[0]` -> `ci[1]`: il limite alto presentato come basso."""
    conv, esiti = _convertiti(20, 14)
    (riga,) = ss._per_detector(conv, [], esiti)
    assert riga["ci_low"] < riga["hit_rate"] < riga["ci_high"]


def test_un_detector_senza_esiti_non_ha_finestre() -> None:
    """Zero finestre, non una: e' il campione che accompagna il tasso."""
    conv, _ = _convertiti(2, 0)
    (riga,) = ss._per_detector(conv, [], {})
    assert riga["effective_n"] == 0
    assert riga["hit_rate"] is None and riga["ci_low"] is None and riga["ci_high"] is None


def test_la_riga_del_detector_e_scarsa_SOTTO_la_soglia_non_SU() -> None:
    from app.services.detector_performance_service import _DEFAULT_MIN_N

    conv, esiti = _convertiti(_DEFAULT_MIN_N, _DEFAULT_MIN_N // 2)
    (al_bordo,) = ss._per_detector(conv, [], esiti)
    assert al_bordo["effective_n"] == _DEFAULT_MIN_N
    assert al_bordo["low_confidence"] is False
    (sotto,) = ss._per_detector(conv[:-1], [], esiti)
    assert sotto["low_confidence"] is True


def test_le_percentuali_dei_rendimenti_hanno_due_decimali() -> None:
    assert ss._pct(0.123456) == 12.35
    assert ss._pct(None) is None


# ─── 4. I bordi delle scadenze e i conteggi restituiti ────────────────────
#
# Si fissa da che parte sta il bordo, non quanto valgono 10 e 28 giorni: quelli
# sono tarature e restano libere (le soglie si leggono dal modulo).

_OGGI = date(2026, 8, 26)


def _mezzanotte(giorni_fa: int) -> datetime:
    return datetime.combine(_OGGI - timedelta(days=giorni_fa), datetime.min.time(), tzinfo=UTC)


def _scansioni(db, quando: datetime) -> None:
    for _ in range(ss._MIN_SCANS_BEFORE_EXPIRY):
        db.add(ScanRun(
            kind=KIND_ALERTS_SCAN, trigger="cron", status="success",
            started_at=quando, completed_at=quando, progress_done=0, progress_total=0,
        ))
    db.commit()


def _setup(db, ticker: str, *, visto: datetime, aperto: datetime, convenienza: float = 70.0):
    titolo = Stock(ticker=ticker, exchange="NASDAQ", name=ticker, country="US")
    db.add(titolo)
    db.flush()
    riga = StockSetup(
        stock_id=titolo.id, detector="sr_flip", tone="bull", proximity=0.8,
        convenience=convenienza, missing="la barra deve girare", factors_json="{}",
        annotations_json="{}", status=STATUS_ACTIVE, first_seen_at=aperto, last_seen_at=visto,
    )
    db.add(riga)
    db.commit()
    return riga


def test_il_bordo_del_decadimento_e_del_tetto_e_ancora_vivo(db) -> None:
    """Visto l'ultima volta ESATTAMENTE alla soglia, o aperto esattamente al
    tetto: il setup resta. Sul tetto e' la stessa promessa di `pending_until`,
    che dice «oggi» come ultimo giorno in cui puo' essere pendente."""
    _scansioni(db, _mezzanotte(1))
    soglia = _mezzanotte(ss._EXPIRE_AFTER_DAYS)
    visto_al_bordo = _setup(db, "AAA", visto=soglia, aperto=soglia)
    aperto_al_bordo = _setup(db, "BBB", visto=_mezzanotte(0), aperto=_mezzanotte(ss._MAX_AGE_DAYS))
    assert ss.pending_until(aperto_al_bordo.first_seen_at) == _OGGI

    assert ss.expire_stale_setups(db, today=_OGGI) == 0
    assert visto_al_bordo.status == STATUS_ACTIVE
    assert aperto_al_bordo.status == STATUS_ACTIVE


def test_le_scansioni_finite_ALLA_soglia_contano(db) -> None:
    """`completed_at >= cutoff`: col bordo escluso un'app che ha scansionato
    proprio allora sembrerebbe ferma, e niente scadrebbe."""
    _scansioni(db, _mezzanotte(ss._EXPIRE_AFTER_DAYS))
    _setup(db, "CCC", visto=_mezzanotte(ss._EXPIRE_AFTER_DAYS + 1), aperto=_mezzanotte(12))
    assert ss.expire_stale_setups(db, today=_OGGI) == 1


def test_un_setup_invecchiato_si_conta_UNA_volta(db) -> None:
    """`n_aged += 1`: il conteggio restituito e' quello che il log dichiara."""
    _scansioni(db, _mezzanotte(1))
    riga = _setup(db, "DDD", visto=_mezzanotte(0), aperto=_mezzanotte(ss._MAX_AGE_DAYS + 1))
    assert ss.expire_stale_setups(db, today=_OGGI) == 1
    assert riga.closed_reason == REASON_AGED


def test_il_taglio_dice_QUANTI_sono_usciti_dalla_lista(db, monkeypatch) -> None:
    monkeypatch.setattr(ss.settings, "setup_max_per_detector", 1)
    righe = [_setup(db, t, visto=_mezzanotte(0), aperto=_mezzanotte(1), convenienza=c)
             for t, c in (("EEE", 90.0), ("FFF", 80.0), ("GGG", 70.0))]
    for r in righe:
        r.shortlisted = True
    db.commit()
    assert ss.prune_to_top_per_detector(db) == 2
    assert [r.shortlisted for r in righe] == [True, False, False]


def test_un_setup_ESATTAMENTE_sulla_soglia_di_emissione_entra(db, monkeypatch) -> None:
    """`score < setup_min_convenience`: la soglia e' il minimo ammesso."""
    match = SetupMatch(detector="sr_flip", tone="bull", proximity=0.8,
                       missing="la barra deve girare", factors={"livello": 0.6})
    monkeypatch.setattr(ss.settings, "setup_min_convenience", convenience(match))
    titolo = Stock(ticker="HHH", exchange="NASDAQ", name="HHH", country="US")
    db.add(titolo)
    db.commit()
    assert ss.upsert_setup(db, stock_id=titolo.id, match=match) is not None
