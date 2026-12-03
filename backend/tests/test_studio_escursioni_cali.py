"""Escursioni caso per caso e calo di oggi contro i cali passati (studio)."""
from __future__ import annotations

from datetime import date, timedelta

import pytest

from app.services import studio_service as ss

D0 = date(2020, 1, 1)


def _serie(c: list[float]) -> ss.Serie:
    return ss.Serie([D0 + timedelta(days=i) for i in range(len(c))], list(c))


def test_escursioni_per_caso_calcolate_a_mano():
    # ingresso 100; finestra 3: 90, 120, 110 -> mae -0,10, mfe +0,20,
    # massimo al giorno 2, calo prima del massimo = -0,10.
    c = [100.0, 90.0, 120.0, 110.0, 100.0]
    r = ss.escursioni_per_caso(c, [0], 3)[0]
    assert r["mae"] == pytest.approx(-0.10)
    assert r["mfe"] == pytest.approx(0.20)
    assert r["calo_prima_del_massimo"] == pytest.approx(-0.10)


def test_il_massimo_prima_della_discesa_non_ha_calo_prima():
    # Controllo distintivo: sale subito a 120 e poi scende a 80.
    c = [100.0, 120.0, 90.0, 80.0, 100.0]
    r = ss.escursioni_per_caso(c, [0], 3)[0]
    assert r["mae"] == pytest.approx(-0.20)
    assert r["calo_prima_del_massimo"] == 0.0
    assert r["mfe"] == pytest.approx(0.20)


def test_finestra_tutta_in_discesa_il_massimo_e_il_primo_giorno():
    c = [100.0, 98.0, 95.0, 90.0]
    r = ss.escursioni_per_caso(c, [0], 3)[0]
    assert r["mfe"] == 0.0 and r["mae"] == pytest.approx(-0.10)
    assert r["calo_prima_del_massimo"] == pytest.approx(-0.02)


def test_il_riassunto_ha_calo_prima_e_la_base():
    c = [100.0, 90.0, 120.0, 110.0, 100.0, 100.0, 100.0]
    e = ss.escursioni(c, [0], 3)
    assert e["calo_prima_mediana"] == pytest.approx(-0.10) and e["calo_prima_p10"] == pytest.approx(-0.10)
    b = ss.escursioni_base(c, [0, 1, 2, 3], 3)
    assert set(b) == {"mae_mediana", "mfe_mediana", "calo_prima_mediana", "casi"} and b["casi"] == 4
    assert ss.escursioni_base(c, [], 3) is None


def test_i_casi_dei_modelli_portano_le_tre_escursioni_e_la_base():
    c: list[float] = []
    for _ in range(8):
        c += [100.0] * 40 + [96, 92, 88, 84, 80] + [85, 90, 95, 100, 100]
    m = ss.dopo_movimento(_serie(c), sedute=5, soglia_pct=-15, orizzonte=5)
    assert m["escursioni_base"]["casi"] > m["escursioni"]["casi"]
    assert m["elenco_casi"]
    assert all({"mae", "mfe", "calo_prima_del_massimo"} <= set(x) for x in m["elenco_casi"])
    assert "calo_prima_mediana" in m["escursioni"]
    lv = ss.dopo_livello(_serie([100.0 + (i % 7) for i in range(700)]), condizione="sopra_ema200", orizzonte=5)
    assert lv["elenco_casi"] and "escursioni_base" in lv and "escursioni" in lv
    assert all("mae" in x for x in lv["elenco_casi"])


def test_evento_ha_escursioni_dal_prezzo_prima_dell_evento():
    c = [100.0] * 30 + [100.0, 90.0, 120.0, 110.0] + [100.0] * 30
    ev = ss.evento(_serie(c), [D0 + timedelta(days=31)], orizzonte=3)
    # ingresso = chiusura della seduta precedente all'evento (indice 30): 90, 120, 110.
    x = ev["elenco_casi"][0]
    assert x["mae"] == pytest.approx(-0.10) and x["mfe"] == pytest.approx(0.20)
    assert x["calo_prima_del_massimo"] == pytest.approx(-0.10)
    assert ev["escursioni"]["casi"] == 1 and ev["escursioni_base"]["casi"] > 1


def test_il_calo_in_corso_non_si_confronta_con_se_stesso():
    # Due cali passati (-30%, -20%), uno in corso: minimo -40%, oggi -25%.
    c = [100.0, 70.0, 100.0, 110.0, 88.0, 110.0, 120.0, 72.0, 90.0]
    out = ss.cali_e_recuperi(_serie(c), soglia_pct=10)
    assert out["numero"] == 3 and out["cali_passati"] == 2 and out["corrente_in_corso"] is True
    assert out["corrente"]["profondita"] == pytest.approx(-0.25)
    # Passati: -30% (piu' profondo di oggi), -20% (meno profondo).
    assert out["episodi_piu_profondi_del_corrente"] == 1
    assert out["meno_profondi_del_corrente"] == 1
    # Controllo negativo: la vecchia logica contava anche l'episodio in corso
    # (-40% < -25%) e darebbe 2.
    vecchio = sum(1 for e in out["episodi"] if e["profondita"] < out["corrente"]["profondita"])
    assert vecchio == 2 != out["episodi_piu_profondi_del_corrente"]


def test_oggi_piu_profondo_di_tutti_i_cali_passati():
    c = [100.0, 85.0, 100.0, 110.0, 95.0, 110.0, 120.0, 100.0, 70.0]
    out = ss.cali_e_recuperi(_serie(c), soglia_pct=10)
    assert out["corrente_in_corso"] is True
    assert out["cali_passati"] == 2
    assert out["meno_profondi_del_corrente"] == 2
    assert out["episodi_piu_profondi_del_corrente"] == 0


def test_episodi_per_picco_decrescente_e_senza_calo_in_corso():
    c = [100.0, 80.0, 100.0, 110.0, 90.0, 110.0, 115.0]
    out = ss.cali_e_recuperi(_serie(c), soglia_pct=10)
    picchi = [e["picco"] for e in out["episodi"]]
    assert picchi == sorted(picchi, reverse=True)
    assert out["corrente_in_corso"] is False and out["cali_passati"] == out["numero"] == 2


def test_ogni_caso_dice_il_periodo_delle_sue_escursioni():
    """Ingresso il 1/1, finestra di 3 sedute fino al 4/1: minimo il 2/1 (90),
    massimo il 3/1 (120)."""
    c = [100.0, 90.0, 120.0, 110.0, 100.0]
    d = [D0 + timedelta(days=i) for i in range(len(c))]
    r = ss.escursioni_per_caso(c, [0], 3, d)[0]
    assert (r["ingresso"], r["fine"]) == ("2020-01-01", "2020-01-04")
    assert (r["giorno_discesa"], r["giorno_salita"]) == ("2020-01-02", "2020-01-03")


def test_senza_discesa_il_giorno_della_discesa_non_esiste():
    c = [100.0, 110.0, 105.0, 120.0]
    d = [D0 + timedelta(days=i) for i in range(len(c))]
    r = ss.escursioni_per_caso(c, [0], 3, d)[0]
    assert r["mae"] == 0.0 and r["giorno_discesa"] is None
    assert r["giorno_salita"] == "2020-01-04"


def test_i_modelli_passano_le_date_ai_casi():
    c = [100.0 + (i % 7) - 3 * (i % 11 == 0) * 10 for i in range(300)]
    r = ss.dopo_movimento(_serie(c), sedute=1, soglia_pct=-5, orizzonte=5)
    caso = r["elenco_casi"][0]
    ingresso = date.fromisoformat(caso["ingresso"])
    assert caso["ingresso"] == caso["data"]
    assert date.fromisoformat(caso["fine"]) == ingresso + timedelta(days=5)
