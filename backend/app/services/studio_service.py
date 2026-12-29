"""Statistica storica a schermo (FA-157): tre domande sul passato di un simbolo.

    dopo_movimento   che cosa e' successo nelle H sedute dopo una variazione
                     di almeno X% in N sedute
    stagionalita     il rendimento per mese dell'anno e per giorno della
                     settimana
    evento           il percorso medio attorno alle trimestrali del titolo o
                     ai rilasci di una serie macro

⚠️ Ogni risposta porta le stesse quattro cose, ed e' la regola di onesta' di
tutto il progetto applicata a una domanda libera:

1. i CASI e le FINESTRE INDIPENDENTI (`independent_blocks`): dieci giorni di
   fila che soddisfano la condizione sono un episodio, non dieci;
2. l'INTERVALLO della media, largo quanto le finestre indipendenti giustificano
   (`mean_interval`), o None quando sono meno di due;
3. il CASO BASE: la stessa misura su tutte le finestre della stessa lunghezza.
   «Dopo un calo del 10% il titolo ha fatto +3% in un mese» non dice niente se
   in un mese qualunque ha fatto +2,5%;
4. nessun verdetto di previsione. Lo studio descrive.

Una serie costante rende zero casi e non una media (FA-157, test).
"""
from __future__ import annotations

from bisect import bisect_left, insort
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from statistics import mean, median

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.indicators.periods import FIXED_EMA_SLOW, FIXED_RSI_PERIOD
from app.stats import calendario as cal
from app.stats.media import mean_interval, t_cdf
from app.stats.sizing import blocco_di_ogni_data, independent_blocks

MODELLI = ("dopo_movimento", "stagionalita", "evento", "dopo_livello", "cono")
MESI = ("gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic")
GIORNI = ("lun", "mar", "mer", "gio", "ven")


@dataclass(frozen=True)
class Serie:
    date: list[date]
    chiusure: list[float]
    #: FA-196: massimi e minimi, per «toccare prima». None se la fonte non li ha.
    alti: list[float] | None = None
    bassi: list[float] | None = None


def _percentile(ordinati: list[float], q: float) -> float:
    """Interpolazione lineare fra i due ranghi vicini (la definizione di numpy)."""
    pos = q * (len(ordinati) - 1)
    lo = int(pos)
    hi = min(lo + 1, len(ordinati) - 1)
    return ordinati[lo] + (ordinati[hi] - ordinati[lo]) * (pos - lo)


def _misura(valori: list[float], date_: list[date], orizzonte: int) -> dict:
    """Media, mediana, quota positiva, finestre indipendenti, intervallo e la
    FORMA della distribuzione (ondata 1, F1): con venti casi la media da sola
    inganna — NVDA attorno alle trimestrali, media +0,6% e mediana −3,6%."""
    if not valori:
        return {"casi": 0, "finestre": 0, "media": None, "mediana": None,
                "quota_positivi": None, "intervallo": None,
                "p10": None, "p90": None, "peggiore": None, "migliore": None}
    finestre = independent_blocks(date_, orizzonte)
    iv = mean_interval(valori, effective_n=finestre)
    ordinati = sorted(valori)
    return {
        "casi": len(valori), "finestre": finestre,
        "media": mean(valori), "mediana": median(valori),
        "quota_positivi": sum(1 for v in valori if v > 0) / len(valori),
        "intervallo": list(iv) if iv else None,
        "p10": _percentile(ordinati, 0.10), "p90": _percentile(ordinati, 0.90),
        "peggiore": ordinati[0], "migliore": ordinati[-1],
    }


#: Quanti casi al massimo nell'elenco (FA-193): i piu' recenti. Il conteggio e
#: il verdetto usano sempre tutti.
MAX_CASI = 500


def elenco_casi(date_: list[date], valori: list[float], orizzonte: int,
                mosse: list[float] | None = None, per_caso: list[dict] | None = None) -> list[dict]:
    """I casi uno per uno, dal piu' recente (FA-193): data, esito, episodio
    (la finestra indipendente a cui appartiene, numerata in ordine di tempo
    da 1) e se e' il primo giorno del suo episodio. `mosse`, se c'e', e' la
    variazione che ha fatto scattare la condizione. `per_caso`, se c'e', porta
    per ogni caso (allineato a `valori`) le escursioni `mae`, `mfe` e
    `calo_prima_del_massimo` (vedi `escursioni_per_caso`)."""
    if not valori:
        return []
    blocchi = blocco_di_ogni_data(date_, orizzonte)
    visti: set[int] = set()
    righe = []
    for i in sorted(range(len(date_)), key=lambda k: date_[k]):
        b = blocchi[i]
        righe.append({"data": date_[i].isoformat(), "esito": valori[i], "episodio": b + 1,
                      "primo": b not in visti, **({"mossa": mosse[i]} if mosse is not None else {}),
                      **(per_caso[i] if per_caso is not None else {})})
        visti.add(b)
    return list(reversed(righe))[:MAX_CASI]


def _quantili(valori: list[float]) -> dict:
    o = sorted(valori)
    return {"media": mean(o), "mediana": median(o), "p10": _percentile(o, 0.10), "p90": _percentile(o, 0.90)}


def percorso_cumulato(chiusure: list[float], partenze: list[int], orizzonte: int,
                      base: list[int] | None = None) -> list[dict]:
    """FA-194: il rendimento cumulato seduta per seduta, da 0 a `orizzonte`,
    per i casi che partono dagli indici `partenze`: media, mediana, 10° e 90°
    percentile; e la media della base sugli indici `base`."""
    if not partenze:
        return []
    out = []
    for k in range(orizzonte + 1):
        v = [chiusure[t + k] / chiusure[t] - 1.0 for t in partenze]
        riga = {"seduta": k, **_quantili(v)}
        if base:
            vb = [chiusure[t + k] / chiusure[t] - 1.0 for t in base]
            riga["base"] = mean(vb)
        out.append(riga)
    return out


def escursioni_per_caso(chiusure: list[float], partenze: list[int], orizzonte: int,
                        date_: list[date] | None = None) -> list[dict]:
    """Per ogni partenza t le tre escursioni LUNGO le `orizzonte` sedute
    successive, in frazione dell'ingresso `chiusure[t]`:

    - `mae`: la discesa massima, min(prezzo/ingresso - 1), al piu' 0;
    - `mfe`: la salita massima, max(prezzo/ingresso - 1), almeno 0;
    - `calo_prima_del_massimo`: il calo peggiore subito dall'ingresso FINO al
      giorno (compreso) in cui la finestra tocca il suo massimo, al piu' 0:
      quanto bisognava sopportare per arrivarci. Se il massimo viene prima
      della discesa vale 0 anche quando `mae` e' negativo.

    ⚠️ Misure sul lato LUNGO del prezzo, non di chi vende allo scoperto, e
    sulle CHIUSURE (non su massimi e minimi di giornata): la serie e' la
    stessa su cui si misurano gli esiti, che al netto di un riferimento e' il
    RAPPORTO, per il quale massimi e minimi non esistono. Con piu' sedute
    allo stesso massimo vale la prima.

    Con `date_` (allineate a `chiusure`) ogni caso dice anche il PERIODO a cui
    le tre misure si riferiscono (2026-12-03): `ingresso` (la seduta del
    prezzo d'ingresso), `fine` (l'ultima seduta della finestra),
    `giorno_discesa` e `giorno_salita` (le sedute del minimo e del massimo),
    None quando la misura vale 0 perche' il prezzo non e' mai sceso, o salito,
    sotto l'ingresso."""
    out = []
    for t in partenze:
        tratto = [chiusure[t + k] / chiusure[t] - 1.0 for k in range(1, orizzonte + 1)]
        k_max = max(range(len(tratto)), key=lambda k: (tratto[k], -k))
        k_min = min(range(len(tratto)), key=lambda k: (tratto[k], k))
        riga = {"mae": min(0.0, min(tratto)), "mfe": max(0.0, max(tratto)),
                "calo_prima_del_massimo": min(0.0, min(tratto[:k_max + 1]))}
        if date_ is not None:
            riga.update({
                "ingresso": date_[t].isoformat(), "fine": date_[t + orizzonte].isoformat(),
                "giorno_discesa": date_[t + 1 + k_min].isoformat() if tratto[k_min] < 0 else None,
                "giorno_salita": date_[t + 1 + k_max].isoformat() if tratto[k_max] > 0 else None,
            })
        out.append(riga)
    return out


def escursioni(chiusure: list[float], partenze: list[int], orizzonte: int) -> dict | None:
    """FA-194: per ogni caso la discesa massima (MAE, <= 0) e la salita
    massima (MFE, >= 0) LUNGO il percorso, riassunte, piu' il calo subito
    prima del massimo (`calo_prima_mediana`, `calo_prima_p10`: il 10° e'
    un caso brutto). Dice quanto bisognava sopportare per arrivare
    all'esito, cioe' la geometria di uno stop. Definizioni e avvertenze in
    `escursioni_per_caso`."""
    if not partenze:
        return None
    per_caso = escursioni_per_caso(chiusure, partenze, orizzonte)
    om = sorted(x["mae"] for x in per_caso)
    of = sorted(x["mfe"] for x in per_caso)
    oc = sorted(x["calo_prima_del_massimo"] for x in per_caso)
    return {"mae_mediana": median(om), "mae_p10": _percentile(om, 0.10),
            "mfe_mediana": median(of), "mfe_p90": _percentile(of, 0.90),
            "calo_prima_mediana": median(oc), "calo_prima_p10": _percentile(oc, 0.10),
            "casi": len(partenze)}


def escursioni_base(chiusure: list[float], tutti: list[int], orizzonte: int) -> dict | None:
    """Le stesse mediane su TUTTE le finestre della stessa lunghezza: il caso
    base con cui confrontare `escursioni`, come per ogni altro numero."""
    e = escursioni(chiusure, tutti, orizzonte)
    if e is None:
        return None
    return {k: e[k] for k in ("mae_mediana", "mfe_mediana", "calo_prima_mediana", "casi")}


def istogramma(cond: list[float], base: list[float], fasce: int = 12) -> list[dict]:
    """La quota dei casi per fascia, per la condizione e per la base sulla
    STESSA griglia, cosi' le due forme si confrontano a occhio. La griglia va
    dal 2° al 98° percentile dell'unione: le code estreme finiscono nelle
    fasce di bordo invece di schiacciare tutto il resto."""
    if not cond or not base:
        return []
    tutti = sorted(cond + base)
    lo, hi = _percentile(tutti, 0.02), _percentile(tutti, 0.98)
    if hi <= lo:
        return []
    passo = (hi - lo) / fasce

    def quote(valori: list[float]) -> list[float]:
        n = [0] * fasce
        for v in valori:
            i = min(fasce - 1, max(0, int((v - lo) / passo)))
            n[i] += 1
        return [c / len(valori) for c in n]

    qc, qb = quote(cond), quote(base)
    return [{"da": lo + i * passo, "a": lo + (i + 1) * passo, "condizione": qc[i], "base": qb[i]}
            for i in range(fasce)]


def stabilita(cond: list[float], date_cond: list[date], base: list[float], date_base: list[date]) -> dict:
    """La differenza dalla base nella prima e nella seconda meta' della storia
    (ondata 1, F4). Il progetto si fida di un effetto solo se regge su
    campioni disgiunti: un risultato che cambia segno fra le due meta' e'
    rumore anche quando l'intervallo complessivo esclude lo zero."""
    if not date_base:
        return {"prima": None, "seconda": None, "concordi": False}
    taglio = date_base[len(date_base) // 2]

    def diff(prima: bool) -> float | None:
        c = [v for v, g in zip(cond, date_cond, strict=True) if (g < taglio) == prima]
        b = [v for v, g in zip(base, date_base, strict=True) if (g < taglio) == prima]
        return mean(c) - mean(b) if c and b else None

    a, z = diff(True), diff(False)
    return {"prima": a, "seconda": z, "taglio": taglio.isoformat(),
            "concordi": a is not None and z is not None and (a > 0) == (z > 0)}


def p_valore(valori: list[float], finestre: int) -> float | None:
    """La t della media contro zero, con le finestre indipendenti come gradi
    di liberta' (la stessa convenzione di `mean_interval`)."""
    n = len(valori)
    if n < 2 or finestre < 2:
        return None
    m = mean(valori)
    sd = (sum((v - m) ** 2 for v in valori) / (n - 1)) ** 0.5
    if sd == 0:
        return None
    t = m / (sd / finestre ** 0.5)
    return 2.0 * (1.0 - t_cdf(abs(t), finestre - 1))


def benjamini_hochberg(pvals: list[float | None], q: float = 0.05) -> list[bool]:
    """Quali confronti sopravvivono alla correzione per famiglia (ondata 1, F5).
    I None (non stimabili) contano nella famiglia e non sopravvivono mai."""
    m = len(pvals)
    validi = sorted((p, i) for i, p in enumerate(pvals) if p is not None)
    soglia_k = 0
    for k, (p, _) in enumerate(validi, start=1):
        if p <= q * k / m:
            soglia_k = k
    passano = {i for _, i in validi[:soglia_k]}
    return [i in passano for i in range(m)]


MIN_FINESTRE = 20


def confronto(cond: dict, base: dict, stab: dict | None = None) -> dict:
    """La differenza dalla base col suo intervallo e un verdetto (D-84).

    L'intervallo somma in quadratura le due semi-ampiezze: tratta i due
    campioni come indipendenti, mentre la base contiene anche i casi della
    condizione, quindi e' un'approssimazione (leggermente larga quando la
    condizione e' rara, che e' il caso comune). Il verdetto ha tre stati e
    mai «conviene»: lo Studio descrive.
    """
    m, b = cond.get("media"), base.get("media")
    if m is None or b is None:
        return {"differenza": None, "intervallo_differenza": None, "verdetto": "non_concludente"}
    diff = m - b
    ic, ib = cond.get("intervallo"), base.get("intervallo")
    intervallo = None
    if ic and ib:
        semi = (((ic[1] - ic[0]) / 2) ** 2 + ((ib[1] - ib[0]) / 2) ** 2) ** 0.5
        intervallo = [diff - semi, diff + semi]
    if cond.get("finestre", 0) < MIN_FINESTRE or intervallo is None:
        verdetto = "non_concludente"
    elif intervallo[0] <= 0 <= intervallo[1]:
        verdetto = "compatibile_con_zero"
    elif stab is not None and not stab.get("concordi"):
        # Esclude lo zero nel complesso ma cambia segno fra le due meta'.
        verdetto = "instabile"
    else:
        verdetto = "diversa_dalla_base"
    return {"differenza": diff, "intervallo_differenza": intervallo, "verdetto": verdetto}


def _condizione(mossa: float, soglia: float) -> bool:
    """La condizione dei casi storici: una variazione almeno pari alla soglia,
    nel suo verso (negativa = un calo almeno pari). Proprietario unico, cosi'
    «oggi» e la storia non possono divergere."""
    return (soglia < 0 and mossa <= soglia) or (soglia > 0 and mossa >= soglia)


def confronto_casi(e: list[float], d: list[date], orizzonte: int, tutti: list[int],
                   casi_idx: list[int]) -> dict:
    """Casi contro base a un orizzonte: le due misure, la differenza col suo
    intervallo, il verdetto e la stabilita' fra le due meta' della storia.
    Proprietario unico: lo usa anche il replay dei segnali (FA-208)."""
    casi = [e[t + orizzonte] / e[t] - 1.0 for t in casi_idx]
    base = [e[t + orizzonte] / e[t] - 1.0 for t in tutti]
    date_casi, date_base = [d[t] for t in casi_idx], [d[t] for t in tutti]
    out = {"condizione": _misura(casi, date_casi, orizzonte),
           "base": _misura(base, date_base, orizzonte)}
    stab = stabilita(casi, date_casi, base, date_base)
    out.update(confronto(out["condizione"], out["base"], stab))
    out["stabilita"] = stab
    return out


def _risposta_casi(e: list[float], d: list[date], orizzonte: int, tutti: list[int],
                   casi_idx: list[int], mosse: list[float] | None, parametri: dict) -> dict:
    """Il corpo comune dei modelli a condizione («dopo un movimento», «dopo un
    livello»): dati gli indici di partenza di TUTTE le finestre (`tutti`, il
    caso base) e quelli dei casi, produce misure, verdetto, stabilita',
    istogramma, elenco, percorso ed escursioni. Un proprietario solo, cosi'
    i due modelli non divergono."""
    casi = [e[t + orizzonte] / e[t] - 1.0 for t in casi_idx]
    date_casi = [d[t] for t in casi_idx]
    base = [e[t + orizzonte] / e[t] - 1.0 for t in tutti]
    out = {**confronto_casi(e, d, orizzonte, tutti, casi_idx), "parametri": parametri}
    out["istogramma"] = istogramma(casi, base)
    out["elenco_casi"] = elenco_casi(date_casi, casi, orizzonte, mosse,
                                     escursioni_per_caso(e, casi_idx, orizzonte, d))
    # La base del percorso: un campione regolare delle finestre (al massimo
    # ~400), che per una media basta e tiene il calcolo sotto i millisecondi.
    passo = max(1, len(tutti) // 400)
    out["percorso"] = percorso_cumulato(e, casi_idx, orizzonte, tutti[::passo])
    out["escursioni"] = escursioni(e, casi_idx, orizzonte)
    out["escursioni_base"] = escursioni_base(e, tutti, orizzonte)
    return out


def _filtra_contesto(e: list[float], d: list[date], orizzonte: int, contesto: ContestoMacro,
                     casi_idx: list[int], tutti: list[int],
                     mosse: list[float] | None) -> tuple[list[int], list[float] | None, dict]:
    """F5: restringe i CASI a quelli in cui il contesto vale (la data letta
    STRETTAMENTE prima), conta quelli senza dato e misura `base_contesto`:
    la stessa misura su tutti i giorni in cui il contesto vale. La base
    `base` resta quella di tutte le finestre."""
    etichette = {t: contesto.vale_a(d[t]) for t in tutti}
    tenuti = [k for k, t in enumerate(casi_idx) if etichette.get(t) is True]
    senza_dato = sum(1 for t in casi_idx if etichette.get(t) is None)
    nuovi = [casi_idx[k] for k in tenuti]
    nuove_mosse = [mosse[k] for k in tenuti] if mosse is not None else None
    giorni_ctx = [t for t in tutti if etichette[t] is True]
    bc = [e[t + orizzonte] / e[t] - 1.0 for t in giorni_ctx]
    base_ctx = _misura(bc, [d[t] for t in giorni_ctx], orizzonte)
    return nuovi, nuove_mosse, {"contesto": {"nome": contesto.nome, "casi_esclusi_senza_dato": senza_dato},
                                "base_contesto": base_ctx}


def dopo_movimento(s: Serie, *, sedute: int, soglia_pct: float, orizzonte: int,
                   esiti: list[float] | None = None, contesto: ContestoMacro | None = None) -> dict:
    """Vedi `_dopo_movimento`: la risposta senza i valori grezzi dei casi."""
    return _dopo_movimento(s, sedute=sedute, soglia_pct=soglia_pct, orizzonte=orizzonte,
                           esiti=esiti, contesto=contesto)[0]


def _dopo_movimento(s: Serie, *, sedute: int, soglia_pct: float, orizzonte: int,
                    esiti: list[float] | None = None,
                    contesto: ContestoMacro | None = None) -> tuple[dict, list[float]]:
    """Le H sedute dopo ogni giorno in cui la variazione delle N sedute
    precedenti e' stata almeno `soglia_pct` (negativa = un calo almeno pari).

    FA-197: con `esiti` (una serie allineata a `s`, per esempio il rapporto
    col riferimento) la CONDIZIONE resta sul prezzo e l'ESITO si misura su
    `esiti`: «dopo un calo del 10% di AAPL, quanto ha fatto meglio o peggio
    dell'S&P 500». Mettere la condizione sull'eccesso cambierebbe la domanda.

    F5: con `contesto` i CASI si restringono ai giorni in cui il contesto
    macro vale; il caso base resta tutte le finestre e `base_contesto` e' la
    stessa misura su tutti i giorni col contesto, per vedere se il contesto
    da solo spiega l'esito."""
    c, d = s.chiusure, s.date
    e = esiti if esiti is not None else c
    soglia = soglia_pct / 100.0
    tutti, casi_idx, mosse = [], [], []
    for t in range(sedute, len(c) - orizzonte):
        if c[t] <= 0 or c[t - sedute] <= 0 or e[t] <= 0:
            continue
        tutti.append(t)
        mossa = c[t] / c[t - sedute] - 1.0
        if _condizione(mossa, soglia):
            casi_idx.append(t)
            mosse.append(mossa)
    extra: dict = {}
    mosse_o: list[float] | None = mosse
    if contesto is not None:
        casi_idx, mosse_o, extra = _filtra_contesto(e, d, orizzonte, contesto, casi_idx, tutti, mosse)
    out = _risposta_casi(e, d, orizzonte, tutti, casi_idx, mosse_o,
                         {"sedute": sedute, "soglia_pct": soglia_pct, "orizzonte": orizzonte})
    out.update(extra)
    # La condizione e' vera ADESSO? Stessa variazione, stessa soglia, calcolata
    # sull'ultima seduta: dice se i casi di sopra descrivono la situazione di
    # oggi o una che oggi non c'e'. Resta sul prezzo anche al netto.
    oggi = None
    if len(c) > sedute and c[-1] > 0 and c[-1 - sedute] > 0:
        m_oggi = c[-1] / c[-1 - sedute] - 1.0
        oggi = {"data": d[-1].isoformat(), "mossa": m_oggi, "dentro": _condizione(m_oggi, soglia)}
    out["oggi"] = oggi
    return out, [e[t + orizzonte] / e[t] - 1.0 for t in casi_idx]


# ─── Sensibilita' alla scelta di soglia e orizzonte ────────────────────────

MOLTIPLICATORI_SOGLIA = (0.6, 0.8, 1.0, 1.25, 1.5)
ORIZZONTI_SENSIBILITA = (5, 10, 21, 63)
SOGLIA_MIN, SOGLIA_MAX = -90.0, 500.0   # il campo valido della rotta


def sensibilita(s: Serie, *, sedute: int, soglia_pct: float, esiti: list[float] | None = None) -> dict:
    """Lo stesso studio su una griglia di soglie e orizzonti vicini. Una
    conclusione che regge solo per UNA soglia e' una scelta dei parametri,
    non un fatto: la griglia lo mostra. Le celle sono una famiglia di
    confronti, quindi `significativo` e' cio' che sopravvive a
    Benjamini-Hochberg su TUTTE, e solo se il verdetto della cella e'
    «diversa_dalla_base». Come in `stagionalita` il p-valore e' la t della
    media contro zero con le finestre indipendenti per gradi di liberta',
    qui sugli scarti dei casi dalla media della base."""
    soglie: list[float] = []
    for k in MOLTIPLICATORI_SOGLIA:
        v = round(min(SOGLIA_MAX, max(SOGLIA_MIN, soglia_pct * k)), 1)
        if v != 0 and v not in soglie:
            soglie.append(v)
    celle, pv = [], []
    for sg in soglie:
        for h in ORIZZONTI_SENSIBILITA:
            r, casi = _dopo_movimento(s, sedute=sedute, soglia_pct=sg, orizzonte=h, esiti=esiti)
            cond, base = r["condizione"], r["base"]
            scarti = [v - base["media"] for v in casi] if base["media"] is not None else []
            pv.append(p_valore(scarti, cond["finestre"]))
            celle.append({
                "soglia_pct": sg, "orizzonte": h, "casi": cond["casi"], "finestre": cond["finestre"],
                "differenza": r["differenza"], "intervallo_differenza": r["intervallo_differenza"],
                "mediana": cond["mediana"], "verdetto": r["verdetto"], "p_valore": pv[-1],
            })
    passano = benjamini_hochberg(pv)
    for cella, ok in zip(celle, passano, strict=True):
        cella["significativo"] = bool(ok and cella["verdetto"] == "diversa_dalla_base")
    return {"soglie": soglie, "orizzonti": list(ORIZZONTI_SENSIBILITA), "celle": celle,
            "confronti": len(celle), "sopravvissuti": sum(1 for c in celle if c["significativo"])}


# ─── F4: dopo un livello ───────────────────────────────────────────────────

CONDIZIONI_LIVELLO = ("rsi_sotto_30", "rsi_sopra_70", "sotto_ema200", "sopra_ema200",
                      "massimo_52s", "minimo_52s")
SEDUTE_52S = 252
#: Sedute scartate all'inizio: la EMA a 200 e' inizializzata sul primo valore
#: e la finestra a 52 settimane ne vuole 252. Si scarta il massimo dei due.
_SCALDO = max(FIXED_EMA_SLOW, SEDUTE_52S - 1)


def _stato_livello(chiusure: list[float], condizione: str) -> tuple[list[bool | None], list[float | None]]:
    """Per ogni seduta: la condizione vale? (None = serie ancora in
    riscaldamento) e il valore dell'indicatore. Ogni valore in t usa solo i
    dati fino a t: RSI di Wilder ed EMA sono ricorsive in avanti, i massimi
    e i minimi sono finestre che finiscono in t."""
    import pandas as pd  # noqa: PLC0415

    from app.indicators.ema import ema  # noqa: PLC0415
    from app.indicators.rsi import rsi  # noqa: PLC0415

    n = len(chiusure)
    p = pd.Series(chiusure, dtype=float)
    val: list[float | None]
    if condizione in ("rsi_sotto_30", "rsi_sopra_70"):
        v = rsi(p, FIXED_RSI_PERIOD)
        val = [None if (i < _SCALDO or pd.isna(x)) else float(x) for i, x in enumerate(v)]
        sotto = condizione == "rsi_sotto_30"
        return [None if x is None else (x < 30.0 if sotto else x > 70.0) for x in val], val
    if condizione in ("sotto_ema200", "sopra_ema200"):
        m = ema(p, FIXED_EMA_SLOW)
        val = [None if (i < _SCALDO or m.iloc[i] <= 0) else chiusure[i] / float(m.iloc[i]) - 1.0
               for i in range(n)]
        sotto = condizione == "sotto_ema200"
        return [None if x is None else (x < 0.0 if sotto else x > 0.0) for x in val], val
    alto = condizione == "massimo_52s"
    roll = p.rolling(SEDUTE_52S, min_periods=SEDUTE_52S)
    ext = roll.max() if alto else roll.min()
    val = []
    stato: list[bool | None] = []
    for i in range(n):
        x = ext.iloc[i]
        if i < _SCALDO or pd.isna(x) or x <= 0:
            val.append(None)
            stato.append(None)
        else:
            val.append(chiusure[i] / float(x) - 1.0)
            stato.append(bool(chiusure[i] >= x) if alto else bool(chiusure[i] <= x))
    return stato, val


def dopo_livello(s: Serie, *, condizione: str, orizzonte: int,
                 esiti: list[float] | None = None, contesto: ContestoMacro | None = None) -> dict:
    """Le H sedute dopo che il prezzo ENTRA in uno stato tecnico.

    ⚠️ Un caso e' il PRIMO giorno in cui la condizione diventa vera dopo
    essere stata falsa: l'ingresso, non ogni giorno dentro lo stato. Un RSI
    sotto 30 per dieci sedute e' UN caso, non dieci: contare ogni giorno
    gonfierebbe i casi con osservazioni quasi identiche. La base e' tutte le
    finestre dopo il riscaldamento (la EMA a 200 e la finestra a 52 settimane
    vogliono 200 e 252 sedute).

    Condizioni: RSI(14) sotto 30 / sopra 70; chiusura sotto / sopra la EMA(200);
    chiusura al massimo / minimo delle ultime 252 sedute. Periodi da
    `app.indicators.periods`. Nessun look-ahead: l'indicatore in t usa dati
    fino a t. `oggi`: data dell'ultima barra, se la condizione vale ORA
    (`dentro`) e il valore dell'indicatore (RSI; scarto dalla EMA(200) o dal
    massimo/minimo a 52 settimane, in frazione). Contesto e netto come in
    `dopo_movimento`."""
    if condizione not in CONDIZIONI_LIVELLO:
        raise ValueError(f"condizione sconosciuta: {condizione}")
    c, d = s.chiusure, s.date
    e = esiti if esiti is not None else c
    stato, valori = _stato_livello(c, condizione)
    tutti, casi_idx = [], []
    for t in range(_SCALDO, len(c) - orizzonte):
        if c[t] <= 0 or e[t] <= 0 or stato[t] is None:
            continue
        tutti.append(t)
        if stato[t] and stato[t - 1] is False:
            casi_idx.append(t)
    extra: dict = {}
    if contesto is not None:
        casi_idx, _m, extra = _filtra_contesto(e, d, orizzonte, contesto, casi_idx, tutti, None)
    out = _risposta_casi(e, d, orizzonte, tutti, casi_idx, None,
                         {"condizione": condizione, "orizzonte": orizzonte})
    out.update(extra)
    out["oggi"] = {"data": d[-1].isoformat(), "dentro": bool(stato[-1]), "valore": valori[-1]}
    return out


# ─── F5: il contesto macro ─────────────────────────────────────────────────

CONTESTI = {"vix_alto": ("VIXCLS", "alto"), "vix_basso": ("VIXCLS", "basso"),
            "curva_invertita": ("T10Y2Y", "invertita"), "curva_positiva": ("T10Y2Y", "positiva")}
#: Osservazioni minime per tagliare i terzili: sotto, il caso e' escluso.
MIN_OSSERVAZIONI_TERZILI = 250


class ContestoMacro:
    """Etichetta ogni data con uno stato macro, senza guardare il futuro.

    Due regole, entrambe invarianti TDD'd anche nello screen condizionale:
    il valore e' l'ULTIMA osservazione con data STRETTAMENTE precedente a
    quella del caso (FRED rivede e pubblica in ritardo), e i terzili del VIX
    si tagliano sulle sole osservazioni fino a quel momento (finestra che
    si allarga), con almeno 250 osservazioni. `vale_a(d)` rende True/False,
    o None quando il dato non c'e' (caso escluso, e contato). Alto = sopra
    il terzile superiore, basso = al terzile inferiore o sotto; curva
    invertita = T10Y2Y < 0, positiva = il resto."""

    def __init__(self, nome: str, osservazioni: list[tuple[date, float]]) -> None:
        if nome not in CONTESTI:
            raise ValueError(f"contesto sconosciuto: {nome}")
        self.nome = nome
        tipo = CONTESTI[nome][1]
        oss = sorted(osservazioni)
        self._date = [g for g, _ in oss]
        val = [v for _, v in oss]
        # L'etichetta all'indice i usa solo i primi i+1 valori.
        self._lab: list[bool | None] = []
        if tipo in ("alto", "basso"):
            visti: list[float] = []
            for v in val:
                insort(visti, v)
                if len(visti) < MIN_OSSERVAZIONI_TERZILI:
                    self._lab.append(None)
                    continue
                q33, q67 = _percentile(visti, 1 / 3), _percentile(visti, 2 / 3)
                self._lab.append(v > q67 if tipo == "alto" else v <= q33)
        else:
            self._lab = [(v < 0.0) if tipo == "invertita" else (v >= 0.0) for v in val]

    def vale_a(self, g: date) -> bool | None:
        i = bisect_left(self._date, g) - 1  # ultima osservazione con data < g
        return self._lab[i] if i >= 0 else None


def contesto_macro(db: Session, nome: str) -> ContestoMacro | None:
    """Il contesto dalle serie di stato in `macro_observations` (riempite da
    `app.scripts.backfill_macro_history`), o None se la serie manca."""
    from app.models import MacroObservation, MacroSeries  # noqa: PLC0415

    righe = db.execute(
        select(MacroObservation.date, MacroObservation.value)
        .join(MacroSeries, MacroSeries.id == MacroObservation.series_id)
        .where(MacroSeries.fred_series_id == CONTESTI[nome][0], MacroObservation.value.is_not(None))
        .order_by(MacroObservation.date)
    ).all()
    if not righe:
        return None
    return ContestoMacro(nome, [(g if isinstance(g, date) else date.fromisoformat(str(g)[:10]), float(v))
                                for g, v in righe])


# ─── F7: il cono ───────────────────────────────────────────────────────────

def cono(s: Serie, *, orizzonte: int) -> dict:
    """La distribuzione PASSATA dei rendimenti a k sedute, per k da 1 a
    `orizzonte`, su tutti i giorni di partenza: 5°, 25°, 50°, 75°, 95°
    percentile e quanti casi. Descrive la storia di questo simbolo; non e'
    una previsione e non dice dove andra' il prezzo. `finestre_disgiunte` e'
    quante finestre non sovrapposte da `orizzonte` sedute contiene la
    storia: la misura di quanto poco sia davvero indipendente il campione.
    `oggi` traduce i percentili dell'orizzonte in livelli di prezzo
    sull'ultima chiusura."""
    import numpy as np  # noqa: PLC0415

    c = np.asarray(s.chiusure, dtype=float)
    punti = []
    for k in range(1, orizzonte + 1):
        if len(c) <= k:
            break
        base, fine = c[:-k], c[k:]
        r = (fine / base - 1.0)[base > 0]
        if r.size == 0:
            continue
        p5, p25, p50, p75, p95 = (float(x) for x in np.percentile(r, [5, 25, 50, 75, 95]))
        punti.append({"seduta": k, "n": int(r.size), "p5": p5, "p25": p25, "p50": p50, "p75": p75, "p95": p95})
    ultimo = float(c[-1])
    fin = punti[-1] if punti else None
    return {"orizzonte": orizzonte,
            "finestre_disgiunte": independent_blocks(s.date, orizzonte),
            "punti": punti,
            "oggi": {"data": s.date[-1].isoformat(), "chiusura": ultimo,
                     "livelli": ({"p5": ultimo * (1 + fin["p5"]), "p50": ultimo * (1 + fin["p50"]),
                                  "p95": ultimo * (1 + fin["p95"])} if fin else None)}}


def stagionalita(s: Serie) -> dict:
    """Rendimento per mese (da fine mese a fine mese) e per giorno della
    settimana (seduta su seduta). Mesi e giorni diversi sono finestre
    disgiunte: ogni osservazione e' indipendente dalle altre del suo gruppo."""
    # FA-195: i mesi dal proprietario unico (`app/stats/calendario`), lo
    # stesso numero del calendario della pagina Mercati. Prima si accoppiavano
    # mesi consecutivi NELL'ELENCO: un mese senza sedute dava un rendimento di
    # due mesi attribuito al secondo.
    mensili = cal.rendimenti_mensili(s.date, s.chiusure)
    per_mese: dict[int, list[float]] = defaultdict(list)
    tutti_mesi = []
    for (_a, m), r in sorted(mensili.items()):
        per_mese[m].append(r)
        tutti_mesi.append(r)
    per_giorno: dict[int, list[float]] = defaultdict(list)
    tutti_giorni = []
    for i in range(1, len(s.chiusure)):
        if s.chiusure[i - 1] > 0 and s.date[i].weekday() < 5:
            r = s.chiusure[i] / s.chiusure[i - 1] - 1.0
            per_giorno[s.date[i].weekday()].append(r)
            tutti_giorni.append(r)

    def gruppo(valori: list[float]) -> dict:
        iv = mean_interval(valori, effective_n=len(valori)) if valori else None
        # FA-192: la mediana mancava e la tabella stampava «—» su tutte le
        # diciassette righe, proprio la misura che l'ondata 1 ha messo accanto
        # alla media perche' la media da sola inganna.
        return {"casi": len(valori), "finestre": len(valori),
                "media": mean(valori) if valori else None,
                "mediana": median(valori) if valori else None,
                "quota_positivi": sum(1 for v in valori if v > 0) / len(valori) if valori else None,
                "intervallo": list(iv) if iv else None}

    mesi = [{"mese": MESI[m - 1], **gruppo(per_mese.get(m, []))} for m in range(1, 13)]
    giorni = [{"giorno": GIORNI[g], **gruppo(per_giorno.get(g, []))} for g in range(5)]
    # F5: diciassette confronti contro lo zero sono una famiglia. Senza la
    # correzione su ^GSPC quattro mesi «uscivano», circa uno per pura
    # combinatoria. `significativo` e' cio' che sopravvive a Benjamini-Hochberg.
    pv = [p_valore(per_mese.get(m, []), len(per_mese.get(m, []))) for m in range(1, 13)] + [
        p_valore(per_giorno.get(g, []), len(per_giorno.get(g, []))) for g in range(5)]
    passano = benjamini_hochberg(pv)
    for i, riga in enumerate(mesi + giorni):
        riga["significativo"] = passano[i]
    return {
        "mesi": mesi,
        "base_mesi": gruppo(tutti_mesi),
        "giorni": giorni,
        "base_giorni": gruppo(tutti_giorni),
        "confronti": len(pv),
        "sopravvissuti": sum(passano),
        # FA-195: anni per mesi, per vedere se un mese «forte» lo e' con
        # regolarita' o per tre anni eccezionali.
        "calendario": cal.calendario_mensile(s.date, s.chiusure),
    }


PRIMA, DOPO = 5, 10


def evento(s: Serie, date_eventi: list[date], *, orizzonte: int = 5,
           esiti: list[float] | None = None) -> dict:
    """Il percorso medio da PRIMA sedute prima a DOPO sedute dopo ogni evento,
    in rendimento dalla chiusura della seduta precedente all'evento; e la
    misura a `orizzonte` sedute contro il caso base. FA-197: con `esiti` si
    misura sul rapporto col riferimento (l'eccesso)."""
    c = esiti if esiti is not None else s.chiusure
    percorsi, a_h, date_h, date_ev, partenze = [], [], [], [], []
    for g in sorted(set(date_eventi)):
        # La seduta dell'evento: la prima in data g o dopo (un annuncio di
        # sabato reagisce il lunedi').
        t0 = _primo_da(s.date, g)
        if t0 - 1 - PRIMA < 0 or t0 + DOPO >= len(c) or c[t0 - 1] <= 0:
            continue
        rif = c[t0 - 1]
        percorsi.append([c[t0 + k] / rif - 1.0 for k in range(-PRIMA - 1, DOPO + 1)])
        a_h.append(c[t0 - 1 + orizzonte] / rif - 1.0)
        date_h.append(g)
        date_ev.append(s.date[t0])
        partenze.append(t0 - 1)
    base, date_base, partenze_base = [], [], []
    for t in range(1, len(c) - orizzonte):
        if c[t - 1] > 0:
            base.append(c[t - 1 + orizzonte] / c[t - 1] - 1.0)
            date_base.append(s.date[t])
            partenze_base.append(t - 1)
    # FA-194: per ogni seduta anche mediana, 10° e 90° percentile e quanti
    # eventi contribuiscono (tutti, qui: i bordi sono gia' esclusi sopra).
    percorso = [
        {"seduta": k, "n": len(percorsi), **_quantili([p[k + PRIMA + 1] for p in percorsi])}
        for k in range(-PRIMA - 1, DOPO + 1)
    ] if percorsi else []
    # I percorsi dei singoli eventi, se pochi: con venti eventi la media
    # nasconde proprio cio' che si vuole vedere (due code che la trascinano).
    singoli = [{"data": g.isoformat(), "valori": p} for g, p in zip(date_ev, percorsi, strict=True)] \
        if 0 < len(percorsi) <= 40 else []
    a_orizzonte = _misura(a_h, date_h, orizzonte)
    base_m = _misura(base, date_base, orizzonte)
    stab = stabilita(a_h, date_h, base, date_base)
    return {"percorso": percorso, "singoli": singoli, "a_orizzonte": a_orizzonte, "base": base_m,
            "orizzonte": orizzonte, **confronto(a_orizzonte, base_m, stab), "stabilita": stab,
            "istogramma": istogramma(a_h, base), "elenco_casi": elenco_casi(date_h, a_h, orizzonte, None,
                                       escursioni_per_caso(c, partenze, orizzonte, s.date)),
            # Come in `dopo_movimento`: l'ingresso e' la chiusura prima
            # dell'evento, le sedute successive sono `orizzonte`.
            "escursioni": escursioni(c, partenze, orizzonte),
            "escursioni_base": escursioni_base(c, partenze_base, orizzonte)}


# ─── FA-197: al netto di un riferimento ────────────────────────────────────

def allinea_al_netto(s: Serie, rif: Serie) -> tuple[Serie, list[float]]:
    """`s` ristretta alle date che ha in comune col riferimento, e la serie
    del RAPPORTO s/rif sulle stesse date: un suo rendimento e' il rendimento
    in eccesso sul riferimento (in forma moltiplicativa)."""
    r = {g: c for g, c in zip(rif.date, rif.chiusure, strict=True) if c > 0}
    idx = [i for i, g in enumerate(s.date) if g in r and s.chiusure[i] > 0]
    sub = Serie([s.date[i] for i in idx], [s.chiusure[i] for i in idx],
                [s.alti[i] for i in idx] if s.alti else None, [s.bassi[i] for i in idx] if s.bassi else None)
    rapporto = [s.chiusure[i] / r[s.date[i]] for i in idx]
    return sub, rapporto


def rapporto_di(s: Serie, rif: Serie) -> Serie:
    """FA-203: il rapporto s/rif come serie a se', sulle date in comune: su di
    essa stanno sia la condizione sia l'esito. Senza massimi e minimi, che un
    rapporto di chiusure non ha."""
    sub, rapporto = allinea_al_netto(s, rif)
    return Serie(sub.date, rapporto)


# ─── FA-196: toccare prima il target o lo stop ─────────────────────────────

MIN_FINESTRE = 20


def primo_passaggio(s: Serie, *, lato: str, target_pct: float, stop_pct: float, orizzonte: int) -> dict:
    """Su finestre storiche DISGIUNTE: quante volte, entro `orizzonte`
    sedute, il prezzo ha toccato prima il target, prima lo stop, o nessuno
    dei due. Proprietario del calcolo: `rischio_posizioni_service`."""
    from app.services import rischio_posizioni_service as rp  # noqa: PLC0415
    from app.stats.sizing import wilson_interval  # noqa: PLC0415

    if s.alti is None or s.bassi is None:
        return {"disponibile": False, "motivo": "senza massimi e minimi non si sa cosa e' stato toccato"}
    barre = [rp.Barra(g.isoformat(), a, b, c) for g, a, b, c in zip(s.date, s.alti, s.bassi, s.chiusure, strict=True)]
    r = rp.primo_passaggio(barre, lato, stop_pct / 100.0, target_pct / 100.0, orizzonte)
    if r is None:
        return {"disponibile": False, "motivo": "storia troppo corta"}
    n = r["finestre"]

    def iv(k: int) -> list[float]:
        lo, hi = wilson_interval(k, n)
        return [lo, hi]

    # F8: in multipli di R (R = la distanza dello stop). Le quote sono sulle
    # finestre; chi non ha toccato niente porta il suo rendimento a fine
    # finestra, col segno di chi e' in posizione.
    q_t, q_s, q_n = r["target"] / n, r["stop"] / n, r["nessuno"] / n
    medio_n = r["rendimento_nessuno"]
    r_atteso = (q_t * target_pct - q_s * stop_pct
                + q_n * (medio_n * 100.0 if medio_n is not None else 0.0)) / stop_pct
    return {"disponibile": True, "finestre": n, "target": r["target"], "stop": r["stop"], "nessuno": r["nessuno"],
            "rapporto_r": target_pct / stop_pct, "esito_medio_nessuno": medio_n, "r_atteso": r_atteso,
            # La quota di target che darebbe una passeggiata SENZA deriva
            # (rovina del giocatore): il confronto onesto per `target`/finestre.
            "quota_target_casuale": stop_pct / (target_pct + stop_pct),
            "intervallo_target": iv(r["target"]), "intervallo_stop": iv(r["stop"]),
            "intervallo_nessuno": iv(r["nessuno"]), "dal": r["dal"], "al": r["al"],
            "verdetto": "non_concludente" if n < MIN_FINESTRE else "descritto",
            "parametri": {"lato": lato, "target_pct": target_pct, "stop_pct": stop_pct, "orizzonte": orizzonte}}


# ─── FA-198: cali e recuperi ───────────────────────────────────────────────

MAX_PUNTI_SOTT_ACQUA = 600


def cali_e_recuperi(s: Serie, *, soglia_pct: float) -> dict:
    """I cali oltre `soglia_pct` dal massimo, con i tempi di discesa e di
    recupero; la curva «sott'acqua» (distanza dal massimo nel tempo); e dove
    sta il calo di oggi fra quelli della storia.

    `episodi` e' ordinato per `picco` DECRESCENTE (il piu' recente per primo).
    `cali_passati` conta gli episodi CHIUSI (esclusi quello in corso);
    `episodi_piu_profondi_del_corrente` e `meno_profondi_del_corrente` sono
    quanti di quei cali passati furono piu' profondi / meno profondi di oggi.
    `corrente_in_corso`: c'e' un episodio aperto oltre la soglia."""
    from app.stats import drawdown as dd  # noqa: PLC0415

    c, d = s.chiusure, s.date
    episodi = dd.episodi(d, c, soglia=soglia_pct / 100.0)
    corrente = dd.calo_corrente(d, c)
    picco, sotto = c[0], []
    for g, v in zip(d, c, strict=True):
        picco = max(picco, v)
        sotto.append((g, v / picco - 1.0 if picco > 0 else 0.0))
    passo = max(1, -(-len(sotto) // MAX_PUNTI_SOTT_ACQUA))
    punti = sotto[::passo]
    if punti[-1] != sotto[-1]:
        punti.append(sotto[-1])
    # Piu' recente per primo, per picco (contratto di `episodi`, reso esplicito).
    episodi = sorted(episodi, key=lambda e: e["picco"], reverse=True)
    chiusi = [e for e in episodi if e["recupero"] is not None]
    prof = sorted(e["profondita"] for e in episodi)
    # ⚠️ L'episodio IN CORSO (recupero None) e' il calo di oggi: confrontarlo
    # con se stesso gonfiava il conteggio di uno (il suo minimo e' sempre
    # almeno profondo quanto oggi). Il confronto e' coi soli cali PASSATI.
    passati = [e for e in episodi if e["recupero"] is not None]
    oggi = corrente["profondita"] if corrente else None
    piu_profondi = sum(1 for e in passati if oggi is not None and e["profondita"] < oggi)
    meno_profondi = sum(1 for e in passati if oggi is not None and e["profondita"] > oggi)
    return {
        "soglia_pct": soglia_pct, "dal": d[0].isoformat(), "episodi": episodi,
        "numero": len(episodi), "recuperati": len(chiusi),
        "profondita_mediana": median(prof) if prof else None,
        "sedute_recupero_mediane": median(e["sedute_recupero"] for e in chiusi) if chiusi else None,
        "sedute_discesa_mediane": median(e["sedute_discesa"] for e in episodi) if episodi else None,
        "corrente": corrente, "episodi_piu_profondi_del_corrente": piu_profondi,
        "meno_profondi_del_corrente": meno_profondi, "cali_passati": len(passati),
        "corrente_in_corso": len(passati) < len(episodi),
        "sott_acqua": [{"data": g.isoformat(), "valore": v} for g, v in punti],
    }


def _primo_da(date_: list[date], g: date) -> int:
    lo, hi = 0, len(date_)
    while lo < hi:
        m = (lo + hi) // 2
        if date_[m] < g:
            lo = m + 1
        else:
            hi = m
    return lo


# ─── Le fonti ──────────────────────────────────────────────────────────────

#: simbolo di mercato -> (giorno, serie). Piccolo per costruzione: i mercati
#: sono una ventina.
_SERIE_MERCATI: dict[str, tuple[date, Serie]] = {}


def serie_di(db: Session, simbolo: str) -> Serie | None:
    """Le chiusure del simbolo: dal catalogo per un titolo, dal dettaglio
    mercati per un indice o una materia prima."""
    from app.models import OhlcvDaily, Stock  # noqa: PLC0415

    t = simbolo.strip().upper()
    s = db.execute(select(Stock).where(Stock.ticker == t).limit(1)).scalars().first()
    if s is not None:
        righe = db.execute(select(OhlcvDaily.date, OhlcvDaily.close, OhlcvDaily.high, OhlcvDaily.low)
                           .where(OhlcvDaily.stock_id == s.id).order_by(OhlcvDaily.date)).all()
        d = [g if isinstance(g, date) else date.fromisoformat(str(g)[:10]) for g, *_ in righe]
        return Serie(d, [float(c) for _, c, _h, _l in righe], [float(h) for *_x, h, _l in righe],
                     [float(lo) for *_x, lo in righe]) if righe else None
    # F20: la serie di un mercato passa dal dettaglio completo (indicatori
    # compresi): 3,5 s a freddo per la stagionalita' di ^GSPC. Vale per il
    # giorno, quindi si tiene per il giorno.
    oggi = date.today()
    in_cache = _SERIE_MERCATI.get(t)
    if in_cache is not None and in_cache[0] == oggi:
        return in_cache[1]
    from app.services import rischio_posizioni_service as rp  # noqa: PLC0415

    barre = rp._barre_indice(t)
    if not barre:
        return None
    serie = Serie([date.fromisoformat(b.data[:10]) for b in barre], [b.chiusura for b in barre],
                  [b.alto for b in barre], [b.basso for b in barre])
    _SERIE_MERCATI[t] = (oggi, serie)
    return serie


def date_trimestrali(db: Session, simbolo: str, sorpresa: str = "tutte") -> list[date]:
    """Le date delle trimestrali passate. `sorpresa`: «battute» (EPS reale >=
    stima), «mancate» (< stima); gli eventi senza stima non sono ne' l'una ne'
    l'altra e restano solo in «tutte»."""
    return date_trimestrali_e_sorprese(db, simbolo, sorpresa)[0]


def _trimestrali(db: Session, simbolo: str) -> dict[date, tuple[float | None, float]]:
    """FA-204: {giorno: (stima, riportato)} dalla tabella storica e dalla cache.

    La tabella completa la cache, non la sostituisce: sulla stessa trimestrale
    prevale lei, ma un suo vuoto non cancella la stima che la cache conosce.
    La cache si integra da altre fonti, che possono datare il giorno prima o
    dopo: entro un giorno e' la stessa trimestrale (ne passano ~90 fra due)."""
    from app.models import TrimestraleStorica  # noqa: PLC0415
    from app.services import stock_fundamentals_service as sfs  # noqa: PLC0415

    out: dict[date, tuple[float | None, float]] = {}

    def stessa(g: date) -> date | None:
        return next((s for s in (g, g - timedelta(days=1), g + timedelta(days=1)) if s in out), None)

    # In ordine di scrittura: se la fonte sposta un giorno restano due righe
    # (la storia non si cancella) e prevale l'ultima, coi vuoti dalla prima.
    for r in db.execute(select(TrimestraleStorica).where(TrimestraleStorica.simbolo == simbolo)
                        .order_by(TrimestraleStorica.id)).scalars():
        if r.riportato is None:
            continue
        stima = r.stima
        if (prima := stessa(r.data)) is not None:
            vecchia = out.pop(prima)[0]
            stima = vecchia if stima is None else stima
        out[r.data] = (stima, r.riportato)
    f = sfs._CACHE.get(simbolo)
    for e in (f.earnings if f is not None else []):
        if e.eps_reported is None:
            continue
        try:
            g = date.fromisoformat(str(e.date)[:10])
        except ValueError:
            continue
        nota = stessa(g)
        if nota is None:
            out[g] = (e.eps_estimate, e.eps_reported)
        elif out[nota][0] is None:
            out[nota] = (e.eps_estimate, out[nota][1])
    return out


def date_trimestrali_e_sorprese(db: Session, simbolo: str, sorpresa: str = "tutte") -> tuple[list[date], dict]:
    """Come `date_trimestrali`, piu' i conteggi su TUTTE le trimestrali con un
    EPS reale: {"battute", "mancate", "senza_stima"}."""
    out: list[date] = []
    conti = {"battute": 0, "mancate": 0, "senza_stima": 0}
    for g, (stima, riportato) in sorted(_trimestrali(db, simbolo.strip().upper()).items()):
        if stima is None:
            esito = "senza_stima"
        else:
            esito = "battute" if riportato >= stima else "mancate"
        conti[esito] += 1
        if sorpresa == "tutte" or sorpresa == esito:
            out.append(g)
    return out, conti


def date_macro_e_sorprese(db: Session, serie: str, sorpresa: str = "tutte") -> tuple[list[date], dict]:
    """FA-204: i rilasci di una serie FRED, con `sorpresa` «sopra» o «sotto» il
    consenso solo quelli. I conteggi sono su TUTTI i rilasci e li dividono;
    `dal` e' il primo col consenso (prima non c'e' e non si stima).
    ⚠️ `senza_consenso` comprende i rilasci futuri, che il dato non l'hanno ancora."""
    from app.models import MacroSeries  # noqa: PLC0415
    from app.services import macro_consenso_service as mc  # noqa: PLC0415

    date_ = date_macro(db, serie)
    etichetta = db.execute(
        select(MacroSeries.label).where(MacroSeries.fred_series_id == serie).limit(1)).scalar()
    esiti = mc.esiti_per_data(db, etichetta, date_) if etichetta else {}
    conti: dict = {v: 0 for v in ("sopra", "in_linea", "sotto")}
    for esito in esiti.values():
        conti[esito] += 1
    conti["senza_consenso"] = len(date_) - len(esiti)
    conti["dal"] = min(esiti).isoformat() if esiti else None
    if sorpresa != "tutte":
        date_ = [g for g in date_ if esiti.get(g) == sorpresa]
    return date_, conti


def date_macro(db: Session, serie: str) -> list[date]:
    from app.models import MacroReleaseDate, MacroSeries  # noqa: PLC0415

    return list(db.execute(
        select(MacroReleaseDate.date).join(MacroSeries, MacroSeries.id == MacroReleaseDate.series_id)
        .where(MacroSeries.fred_series_id == serie).order_by(MacroReleaseDate.date)
    ).scalars())
