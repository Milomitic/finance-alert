# Lezioni — Motore dei segnali: storia completa

> **Storia, non regole operative.** Qui sono spostate parola per parola le
> sezioni che il `CLAUDE.md` della radice conteneva fino al 2026-12-21, prima
> della divisione per area. Il file **non si carica in automatico**.
> Le regole condensate stanno in: backend/app/signals/CLAUDE.md; rimandano qui per titolo
> di sezione. Si legge quando serve il perche' per intero: misure, incidenti,
> controprove. **Dove questa storia e un file condensato divergono, vale il file
> condensato**: i dati superati sono corretti la', non qui.
> Mappa sezione per sezione: `docs/lezioni/MAPPA.md`.

---

## Indicator periods are FIXED, not adaptive (reversed — read this)

**This section used to say the opposite, and the code that made it look true
was dead.** Corrected 2026-09-02.

Periods do NOT adapt to the range. They are fixed across every timeframe:

| EMA fast/mid/slow | RSI | BB | MACD |
|---|---|---|---|
| 20/50/200 | 14 | 20 (k=2.0) | 12/26/9 |

Single source of truth: `FIXED_*` in **`app/indicators/periods.py`** (era in
`services/timeframe_service.py` fino al 2026-09-14, che ora le ri-esporta). Il
modulo porta la ragione accanto alle costanti — *"Don't adapt these per
timeframe"* — perche' **l'utente l'ha chiesto esplicitamente**: una definizione
di indicatore ovunque, cosi' i valori cambiano con la DURATA DELLA BARRA e non
con una tabella. RSI(14) su barre da 30m copre 7 ore; su barre giornaliere, 14
sedute. (Maggio 2026 ha portato le linee di tendenza da SMA a EMA tenendo
20/50/200.)

### ⚠️ La fonte unica c'era da mesi e NESSUNO la importava (2026-09-14)

Un censimento ha trovato **quattordici** chiamate col periodo scritto a mano su
cinque file — EMA 20/50/200 e RSI 14 riscritti in `market_detail_service`,
`market_stats_service`, `signals/context.py`, `technical_score_service`,
`signal_outcome_service` (`_REGIME_EMA = 200`) e `entry_ic_report`.

**E la causa non era disattenzione: era la COLLOCAZIONE.** Le costanti stavano
dentro `timeframe_service`, che importa SQLAlchemy, i modelli e loguru.
`app/signals/context.py` e' calcolo puro (numpy, pandas, `app.indicators`): per
leggere il numero 200 avrebbe dovuto tirarsi dentro mezzo stack. La costante
NON ERA IMPORTABILE da chi ne aveva bisogno, quindi nessuno la importava,
quindi ognuno la riscriveva.

⚠️ **Una fonte unica che nessuno puo' consumare e' una fonte unica solo nel
commento**, ed e' la stessa forma del `_RANGE_PERIODS` morto: qualcosa di
inerte che corrobora una nota sbagliata. Quando si dichiara un proprietario
unico, la domanda da farsi non e' «dove sta bene» ma **«chi deve poterlo
importare, e cosa si porta dietro se lo fa»**.

Ora vivono in un modulo FOGLIA senza una sola dipendenza.
`tests/test_periodi_indicatori.py` tiene chiuso il difetto con quattro
asserzioni, e due meritano una nota:

- ⚠️ Il censimento guarda la SORGENTE, non il comportamento, e non e' pigrizia:
  `from ... import FIXED_EMA_SLOW` lega il VALORE al momento dell'import, quindi
  sostituire la costante a runtime non cambia niente in chi l'ha gia' importata
  e **nessun test di comportamento puo' distinguere `ema(close, FIXED_EMA_SLOW)`
  da `ema(close, 200)`**. Stessa forma del censimento delle classi mobile.
- Un test pretende che `periods.py` resti senza dipendenze. E' la proprieta' da
  cui dipende tutto il resto: se qualcuno gli aggiunge un import di
  `app.services`, la costante torna non-importabile e il difetto si riapre da
  solo **col censimento ancora verde**, perche' i consumatori attuali
  continuerebbero a funzionare.

⚠️ Due cose deliberatamente NON convertite. I periodi ADATTIVI di
`technical_score._trend` (`ema(close, min(50, max(10, n // 4)))`) sono un'altra
cosa e devono restare; e il `20` in `context.py` (`max(20, len // 2)`) e' un
PAVIMENTO sul ripiego a storia corta, non la EMA veloce — due numeri uguali che
significano cose diverse restano separati.

The bundle keys in the API response (`sma20`/`sma50`/`sma200`, `rsi14`) are
still SLOT NAMES rather than literal periods, and `indicators.periods` is still
the field to read in the UI — that part of the old advice survives. What is
gone is the reason: the periods it reports are now constant.

### Why this note exists at all

The stale version carried a full table of per-range periods (1m → 5/10/20,
3m → 10/20/50, …) and the instruction *"don't hard-code SMA 200 / RSI(14) in
new code"*. Anyone checking would have found `_RANGE_PERIODS` in
`stock_detail_service.py` holding exactly that table, and believed it.

It was dead. `_compute_indicator_series`, its only consumer, had **zero
callers** in `app/` or `tests/` — and it was the sole reason that file imported
pandas, `bollinger`, `ema`, `macd` and `rsi` at all. Both are now deleted (64
lines plus 5 imports), with a note in their place pointing at
`timeframe_service`.

**The general lesson, since this file is read before anything else:** dead code
does not just sit there. It corroborates stale documentation, which is how a
wrong instruction survives a spot-check. When a note here disagrees with the
code, suspect BOTH — and delete the loser rather than leaving it to mislead the
next reader.

## Alert dual-timestamp model

Every alert has two dates (since commit `e22bec5`):
- `signal_date` (Date): bar where the rule's condition matched
- `triggered_at` (DateTime): ⚠️ **l'ultima REVISIONE, non la creazione.** Leggi
  la sezione qui sotto prima di usarlo per datare qualunque cosa.

The two diverge meaningfully on backfill / weekend / skipped scans. UI
distinguishes them via `lib/alertDates.ts` (≥ 4 calendar days delta → orange
clock chip + "in ritardo" label; threshold raised from 1 in 2026-07 because
~93% of alerts wore the chip — alarm fatigue). The exact +Ng delta always
stays in the tooltip.

Legacy alerts predate the column → `signal_date = null`. UI falls back to
`triggered_at` and shows "—" or "n/d · legacy" for the signal slot.

### ⚠️ Un alert è una riga VIVA: `triggered_at` e `trigger_price` DERIVANO (2026-09-18)

Finché il segnale persiste, ogni scansione lo rivede e **riscrive entrambi**
(`signal_scan_service`, ~riga 287). Sono due campi che sembrano «quando e a
quanto è scattato» e non lo sono. Misurato su 8.736 alert in produzione:

    con almeno una revisione                   7.010  (80%)
    first_emitted_at anteriore a triggered_at  6.345  (73%)
    prezzo oltre il 2% dalla chiusura del segnale 1.607 (18%)
    revisioni su un singolo alert FICO           103

⚠️ **Il difetto è SISTEMATICO PER DETECTOR, e per questo è credibile.** Colpisce
quelli la cui ancora è un evento FISSO nel passato e risparmia quelli la cui
ancora avanza a ogni scansione:

    squeeze_expansion  91% di pastiglie «in ritardo» contro 25% di ritardi VERI
    gap_and_go         80% contro 26%       candle_reversal 40% contro 17%
    trend_pullback      4% contro  1%       sr_flip          4% contro  1%

Il motore lo dichiarava impossibile in un commento — *«signal_date +
triggered_at advance together (the anchor moves forward) without faking a
delayed-detection gap»*. Per un'ancora fissa **non avanzano insieme**, e il
commento non lo diceva: un'assunzione scritta che i dati contraddicono.

In totale 1.409 pastiglie su 2.625 erano false. E la soglia era stata ALZATA da
1 a 4 giorni nel 2026-07 perché il 93% degli alert la portava: una cura del
sintomo, mentre la causa era il campo. ⚠️ La soglia resta a 4, ma ora la ragione
scritta allora («weekend + una scansione saltata valgono 1-3 giorni») è vera
proprio di questa misura invece che tirata.

⚠️ **Le tre divergenze leggono 100% di ritardo VERO, e va lasciato suonare**: un
pivot si conferma solo alcune barre dopo essersi formato, quindi quel segnale
NON PUÒ esistere il giorno della candela.

**Le regole operative.** Non leggere mai `triggered_at` per datare una
rilevazione né `trigger_price` per prezzarla. I proprietari unici sono
`lib/alertDates.detectionInstant` e `lib/alertEntry.entryPrice`, che leggono
`snapshot.first_emitted_at` e `snapshot.first_price` (fissati alla creazione,
preservati a ogni revisione, con ripiego dichiarato sui campi vecchi per i 116
alert che li precedono). Gli storici sono stati riempiti da
`app.scripts.backfill_first_price`. ⚠️ Quel riempimento portava un marcatore
`first_price_ricostruito`, **tolto il 2026-09-22 da tutti gli 8.141 snapshot che
lo avevano** insieme a `plan_outcomes.source` e alle sue pastiglie a schermo:
finché la base è in costruzione un valore o è giusto o si corregge, e una
distinzione fra popolazioni che nessuno usa è solo rumore. Misurato prima di
toglierlo: il prezzo ricalcolato combacia al centesimo con quello mostrato in
8.892 casi su 8.910.

⚠️ **E non è un difetto cosmetico: ribalta gli esiti.** Il magazzino
`plan_outcomes` ancorato ai campi che derivano dava risultati dipendenti da
QUANDO girava la maturazione. Sul caso FLNC (alert 18987) l'ingresso corretto è
10,86 del 24 agosto, non 11,43 del 27: con quello il trade va a **stop il 25
agosto (−1R)** invece di colpire il target il 14 settembre (+3,98R). Stesso
alert, stesso codice, due conti opposti.

---

### ⚠️ E il piano leggeva DUE istanti: il prezzo di allora, l'ATR di adesso (2026-09-22)

Seguito diretto della regola qui sopra, e la metà che mancava. Fissare il solo
PREZZO lasciava `atr`, `invalidation` e `horizon` a farsi sostituire a ogni
revisione insieme al resto dello snapshot — quindi il piano mostrava un
ingresso di un giorno e una geometria di un altro.

Il caso che l'ha aperto, MRNA (alert 18192, rottura di struttura del 12 agosto
a 63,67). Il 19 agosto il titolo fa **+177% in una seduta** (62,96 → 174,38),
l'alert resta vivo fino al 21 perché la condizione «chiusura sopra 59,49» resta
vera, e l'ATR passa da 3,96 a 14,89:

    a schermo   stop 26,46 (il 58% sotto l'ingresso)   target 124,16 e 124,16   +1,6R
    coerente    stop 53,76                             target 83,48 e 93,39     +2,0R

I due target IDENTICI sono il sintomo da riconoscere: con un ATR gonfiato
entrambi finiscono sul tetto del +95%. Su 7.296 alert rivisti, 296 hanno uno
scarto di ATR oltre il 25% e 37 oltre il doppio; il magazzino misurava la
stessa geometria mescolata (5.540 righe rimisurate alla versione "3": 20
target in più, 7 stop in meno).

**La regola: tutti gli ingressi del piano vengono dallo stesso istante di
quello d'ingresso.** Non «​l'ATR non deve muoversi​» — il resto dello snapshot
(Forza, catena, regime) continua e deve continuare a descrivere l'analisi di
ADESSO. Quello che mancava era la separazione fra le due letture.

`first_atr`, `first_invalidation`, `first_horizon` si fissano alla creazione e
si conservano a ogni revisione; i due gemelli del piano li leggono da un
proprietario solo (`trade_plan.ingressi_del_piano` /
`tradePlaybook.ingressiDelPiano`), campo per campo, coi correnti come ripiego
per gli alert che li precedono. Due vettori d'oro nuovi li tengono d'accordo.

⚠️ **Invalidazione e orizzonte non si ricavano dalle barre all'indietro**: il
livello è un fatto del detector e l'orizzonte si calcola dalla catena
ORIGINALE, che la revisione ha sovrascritto. L'ATR sì, perché è la stessa
funzione sugli stessi dati — e `backfill_plan_inputs` MISURA il proprio
ricalcolo sugli alert mai rivisti, dove la verità si conosce: scarto mediano
0,93%, 138 su 1.839 oltre il 5%.

### La data UNICA a schermo, e quali restano dietro (2026-09-23)

Chiusura dello stesso caso dal lato di chi guarda. Un alert porta TRE date e
il riquadro ne mostrava la peggiore:

    1. la BARRA del match (`signal_date`)   ririmessa sull'ultima barra a ogni
                                            revisione: 4.775 su 7.296 rivisti
                                            ce l'hanno diversa dalla nascita
    2. il GIORNO in cui e' comparso         qui stanno prezzo d'ingresso e piano
    3. l'ultima osservazione                avanza finche' il segnale persiste

In evidenza va la (2), e la prova che e' quella giusta e' una misura: il
prezzo d'ingresso coincide al centesimo con la chiusura di quella barra in
**8.892 casi su 8.910**. Su MRNA il riquadro diceva «21 ago» a un centimetro
dal prezzo del 12 — ed e' cio' che ha fatto credere che il segnale fosse
scattato a 145.

⚠️ **Si prende la DATA DEL TESTO, non il giorno locale dell'istante.** Le
scansioni girano alle 23:32 UTC: convertito in ora italiana quel momento cade
il giorno DOPO, cioe' un giorno dopo la barra su cui il piano e' costruito. Il
test lo fissa forzando `process.env.TZ` e asserendo dentro anche la forma
sbagliata — senza, in CI (che gira in UTC) sarebbe vero di niente.

⚠️ **Una candela PRECEDENTE e una barra SUCCESSIVA non si dicono con la
stessa frase.** La prima e' una rilevazione tardiva («la candela e' del 4,
rilevato 6 giorni dopo»), la seconda e' il segnale che persiste («poi rivisto
27 volte, con la condizione ancora valida sulla barra del 21»). Fonderle
rimette in testa al lettore la confusione che la data unica chiude.

**L'ordinamento della lista e' passato a `emissione`**, il giorno di nascita
(`substr(coalesce($.first_emitted_at, testo di triggered_at), 1, 10)`, col
pareggio rotto da `Alert.id` gia' in coda all'ORDER BY). Su `triggered_at` i
segnali che PERSISTONO tornavano in cima ogni giorno a prescindere da quando
erano nati. Il giorno e non l'istante perche' i due campi coalescati hanno
forme testuali diverse: oltre il decimo carattere il confronto non sarebbe
piu' confrontabile.

**`signal_date` nel database NON e' stato toccato**, e non va toccato alla
leggera: ha cinque consumatori — raffreddamento dei duplicati, finestra di
recenza, finestra di confluenza, magazzino a orizzonte fisso, monitor di
deriva — e gli ultimi due producono ogni numero d'efficacia a schermo.

⚠️ Ordine delle operazioni, se si rifa: **prima il riempimento, poi la
maturazione.** Una maturazione che gira fra il rilascio e il riempimento
scrive righe alla versione nuova con la geometria vecchia, e non verrebbero
più riesaminate. Qui è stato verificato leggendo `method_version` prima
(5.521 a "2", una a "1", nessuna a "3") e rimettendo comunque tutte le righe
in discussione prima di rimisurarle.

---

## Scoring architecture: 3 orthogonal lenses (2026-05 redesign)

Three INDEPENDENT lenses — keep them decoupled (a mid-2026 cleanup removed the
cross-lens leakage; don't re-introduce it):

1. **Qualità** — `score_service.py` composite, now **PURE fundamental** (5
   pillars: profitability/sustainability/growth/value/sentiment, `PILLAR_WEIGHTS`
   sum 1.0). The **Momentum pillar was REMOVED** (price-action belongs to the
   Tecnico lens). `StockScore.momentum` column kept nullable but always `None`;
   `_momentum()` retained-but-unused. Recomputed by `score_service.recompute_all`
   (called inside `run_tracked_scan`, NOT by `scan_universe`).
2. **Tecnico** — `technical_score_service.py`: continuous price-action posture.
   OWNS all momentum/price-action. Do NOT let signals nudge its composite (the
   old ±5pp nudge was removed; the `signals` field is informational only).
3. **Segnali** — the 17 detectors. Each signal carries **Forza** + **Probabilità**
   — NOT `confidence` (that single score was split; the `confidence` field is a
   TRANSITIONAL alias of `strength`, being retired).

### Signal scoring (`app/signals/detectors/base.py`)
- **Forza** = `score_v2(factors, weights, strength_keys)`: weighted mean capped by
  a soft-min over the STRENGTH factors → `min(arith, min(strengths)+0.12, 0.99)`.
  Kills "mediocrity laundering". EXCLUDE context factors (trend_alignment /
  trend_maturity / gates) from `strength_keys`. Ceiling **0.99** — reachable only
  by exceptional signals; 100 never.
- Per-factor curves: `concave(x, anchors)` (bounded) / `log_saturate(x, ceil)`
  (unbounded ratios, e.g. volume). ⚠️ anchors are per-detector and must be in the
  **UNITS OF THE VALUE PASSED TO THE CURVE** — read the factor formula (e.g. a
  `clamp01((ADX-25)/75)` factor takes 0..1, NOT raw ADX).

  ⚠️⚠️ **This rule was already written here and `chart_pattern` still violated
  it for the whole life of the detector** (found and fixed 2026-09-02,
  `fc3ee7c`). Read it as a checklist item, not a maxim, because the failure is
  SILENT and self-congratulatory:

  - Its anchors were `(0.40, 0.65, 0.80, 0.92)` while the factor — a chart
    figure's height as a fraction of price — actually runs p50=0.094 /
    p95=0.234 / max=0.564 over 1,041 measured patterns. The median pattern
    scored Forza 10.6, and exactly ONE pattern in 1,041 could clear the 60
    emission gate.
  - Three of the seven pattern families hard-coded their magnitude (0.6 / 0.6 /
    0.55) instead of measuring it. Since `pattern_amplitude` is that detector's
    ONLY strength factor, a constant magnitude is a constant Forza.
  - Net effect: **every alert the detector ever produced was a triangle**, at
    two Forza values (63.0 and 69.0 — the two constants), while the four
    families that measured themselves honestly were silent. It looked healthy:
    95 alerts in the warehouse.

  **Two checks that would have caught it, and are cheap:**
  1. For any detector, ask how many DISTINCT Forza values it has produced.
     Two, on 95 alerts, is not a score — it is a constant wearing a number.
     (`SELECT COUNT(DISTINCT ROUND((snapshot->>'strength')::numeric,1))
     FROM alerts GROUP BY signal_name`.)
  2. Before trusting anchors, measure the factor's real distribution over
     stored OHLCV and check the anchors bracket it. If a45 sits above the
     p95 of the real data, the factor is dead and the detector is running on
     whatever else is in the weighted mean — or, if it is the only factor, on
     nothing at all.

  A test that only asserts "the pattern is EMITTED" cannot see any of this;
  that is exactly what the existing tests did. Assert on the NUMBER.
- **Probabilità** = `calibration_map.get_calibration().probability(name, factors)`
  → per-detector base rate (+ bounded factor adjustments) from
  `app/data/signal_calibration.json`. Empirical hit-rate "di accadimento" (~45-55:
  single-name technicals are near coin-flips). Degrades to neutral 50 if the
  artifact is missing.
- Snapshot stores `strength` + `probability`; emission gate is on Forza
  (`settings.signal_min_confidence` = the min-Forza bar).
  ⚠️ **That gate is a VOLUME knob, not a quality one** (study 2026-09-23):
  Forza quintiles do not rank outcomes inside any detector (mean IC 0.008),
  and no other threshold beats 60 out of sample. Screens say so through the
  single owner `FORZA_TOOLTIP` in `lib/alertMeta.ts`. Do not raise the bar
  expecting better signals — expect fewer.
- **`adx_confirmation` does not emit** (`registry.NON_EMESSI`, 2026-09-24):
  anti-skill of direction (q 0.02). It stays in `DETECTORS` so replays still
  measure it, and its `adx_trend` event still confirms other detectors' chains.
- **A signal is not born once 40% of its horizon is gone** (2026-11-03,
  `signal_scan_service.QUOTA_ORIZZONTE_TRASCORSA`, horizon from
  `signal_drift_service._horizon_days`). The 7-day recency window is the same
  for every detector, so a 5-session signal could appear on its fifth day.
  Measured on 2,206 live candle_reversal: born 4+ days after the candle
  -1.46% at 5 sessions market-neutral (t -4.1, 16 windows) vs -0.24% prompt.
  Mechanism: the detector takes the LAST candle in the window and fires when
  TODAY's price is back at the level, i.e. when the candle failed. Limits: 2
  sessions at horizon 5, 8 at 21, 25 at 63 — so with the normal window it bites
  only the short detectors, and after a scan gap (window relaxed up to 14 days)
  also a 21-session signal recovered more than 8 sessions late. Like recency it
  is not a quality gate: late matches do not enter `signal_candidates`.

### Calibration data — read-only studies, regenerate when wanted
- `python -m app.scripts.signal_factor_outcomes` — per-FACTOR forward-outcome study.
- `python -m app.scripts.signal_detector_outcomes --emit-map` — per-DETECTOR base
  rates → writes `app/data/signal_calibration.json`. Both no-look-ahead over 10y
  `ohlcv_daily`; the confidence/Forza was validated against these (current
  `confidence` shown ~flat vs realised outcome — the reason for the split).
- Design spec: `docs/superpowers/specs/2026-05-28-signal-strength-probability-split-design.md`.

### ⚠️ The market-neutral benchmark is the universe MEDIAN, everywhere (2026-09-02)

Invariant #3 in the conditional-screen list below is not local to that study.
Every "market-neutral hit" in this repo is *signal beat the universe benchmark
that day*, sign-flipped for bear tone — which only means something if a
zero-skill signal scores 50%. Measured here, 400 stocks / ~1M stock-days:

          h=5      h=21     h=63
    mean  49.29%   48.37%   47.12%
    med   49.94%   49.94%   49.94%

Cross-sectional forward returns are right-skewed, so the mean sits above the
typical stock and charges every bull-tone detector 1.6pp at h=21 / 2.9pp at
h=63, crediting every bear-tone one the same. The live warehouse
(`signal_outcome_service._universe_fwd_medians`) was already on the median;
**four offline studies were still on the mean until 2026-09-02** —
`signal_detector_outcomes`, `multihorizon_outcomes`, `signal_factor_outcomes`,
`backfill_replay_outcomes`. All four now call `_universe_median_fwd`
(`signal_factor_outcomes`), which has the identical return shape.
`regime_conditioned_outcomes` had implemented the median and documented why,
then defaulted to `--benchmark mean`; the default is flipped.

**REGENERATED 2026-09-02** — `signal_calibration.json` is now median-based
(`2026-09-02-977u-median`, 977 stocks, 249,345 signals). `base_rate` is
byte-identical for all 14 detectors, confirming Probabilità never depended on
the benchmark. Three of fourteen honesty tags changed, in both directions:

    high52_momentum   bull   45.7 -> 50.9   negative -> coinflip
    trend_pullback    bull   49.5 -> 50.2   negative -> coinflip
    structure_break   bear   50.2 -> 47.7   coinflip -> negative

The two big movers are the two most one-sided detectors by tone, each moving
the way a right-skewed benchmark predicts. The external check: an independent
study already on the median (`conditional_screen_shorthz`) had high52_momentum
at 50.5; the new value is 50.9, the old was 45.7.

Artifacts now carry `"benchmark": "universe_median"`. **One with no
`benchmark` key predates this and was built on the mean.** `--map-version`
used to default to `"1"` and silently overwrote the informative July string;
it now stamps `<date>-<N>u-median` on its own.

⚠️ **Budget 7-8 HOURS for a full re-run** (`--sample 999 --emit-map` took
7h27m wall-clock, single-core-bound). Scaling linearly from a small `--sample`
underestimates by ~4x — measured, after a 12-stock run predicted 1h50.

`_universe_mean_fwd` still exists ONLY because `confirmation_outcomes` and
`fit_signal_calibration` import it for its `_date_to_idx` calendar map and
compute no market-neutral label at all. In those two the variable is named
`_cal`, not `umean`, so nobody reaches for its values. **Never use its values
as a benchmark.**

Guarded by `tests/test_universe_benchmark_symmetry.py`, on a deliberately
right-skewed fixture, including a test asserting the MEAN is *not* symmetric on
it — so if the fixture ever stops being skewed, the symmetry test stops
silently passing for the wrong reason.

Two things this does NOT change. `base_rate` (→ Probabilità) is
`close_to_close_abs_hit` — ABSOLUTE, never touches the benchmark. And the six
null results stand: a biased benchmark manufactures apparent effects rather
than hiding them, so nulls measured against a harsher baseline stay null. What
moves are the POINT ESTIMATES on display — `mkt_neutral_hit`,
`mkt_neutral_edge_pct`, and the `coinflip`/`negative`/`edge` quality_tag.

**A search that misses this class of bug:** grepping `umean[` finds `umean[h]`
and silently misses `umean.get(h)`. That is exactly how `backfill_replay_outcomes`
was first cleared as "calendar-map only" and had to be corrected a commit later.
Grep the bare identifier and read every hit.

### Chain enrichment + `confirmation_count` is DISPLAY-ONLY by design (2026-06)
`app/signals/chain_enrichment.py` appends co-temporal, same-tone confirmation
events (EMA reject, MACD cross, candle rejection, RSI rollover, volume,
lower-high/higher-low) to a technical detector's Catena, tagged
`kind="confirmation"`, and stamps a bounded `factors["confirmation_count"]`.
Wired in `runner.detect_signals`; runs for the 14 technical detectors in
`ENRICHABLE`; each detector excludes its OWN trigger event (`_OWN_EVENT_TYPES`)
so it never re-counts the event it fired on.

**`confirmation_count` does NOT move Forza/Probabilità — and that's validated,
not an oversight.** The `confirmation_outcomes` study (14.5k signals,
no-look-ahead) showed forward hit-rate is ~flat across 0/1/2/3 confirmations
(49.9/49.9/49.1%) and *worse* for the divergence family. So: it stays out of
every detector's `strength_keys`, `factor_adjustments` has no
`confirmation_count` entry, and there is no per-alert confluence Forza boost.
**Do NOT re-add a confirmation/confluence → score bonus without a NEW study
showing edge** (mirrors the "read/unread removed, don't re-add" rule). Findings:
`docs/superpowers/specs/2026-06-09-confirmation-outcome-study-findings.md`.
**Re-confirmed independently 2026-08-03**: the conditional screen tested
`concurrence` (count of DISTINCT detectors firing on one name on one day) as a
condition and found it null at h=1/2/3/5 — a different metric, horizon set and
statistical treatment than the 2026-06 study, same answer. Two independent
nulls; treat this as settled.

Confluence aggregation (`confluence_service`) IS de-correlated by detector
FAMILY (`_FAMILY` / `_effective_n`): N correlated same-family signals count
~1.3, not N. `ConfluenceCluster.effective_n` is the de-correlated count (≤
`n_signals`). This only ever *lowers* inflated confluence; it makes no
predictive claim. The one cross-signal feature with a prior backtest edge is
`multi_horizon` (~+0.8%/30d, bull only) — the only thing that may justify a
future target tweak. (It used to read "target/conviction tweak"; there is no
conviction any more — see the trade-playbook note below.)

### Engine Quality v1 (2026-06): outcome warehouse + honest surfacing
Spec: `docs/superpowers/specs/2026-06-09-engine-quality-v1-design.md`. All
SURFACING + SUBSTRATE — none of it changes the composite/Probabilità/targets.

- **`signal_outcomes` warehouse** (`app/models/signal_outcome.py`,
  `signal_outcome_service.mature_outcomes`): append-only labeled forward
  outcomes (abs_hit + market-neutral + causal regime), the SINGLE forward-hit
  source of truth. Matured at scan end (best-effort) once a horizon elapses;
  idempotent on `alert_id`. One-off (re)build: stop uvicorn, run
  `app.scripts.backfill_signal_outcomes` (prints a parity report). This is the
  substrate every later validation (walk-forward CV, regime, ranking, score IC,
  recalibration) should query instead of re-replaying OHLCV.
- **Beta-stripped skill + honesty tags** (`calibration_map.skill/edge_pct/
  quality_tag`, `GET /api/alerts/signal-calibration`): the UI shows market-
  neutral `skill` + a `coinflip`/`negative`/`edge` tag (keyed on SKILL not
  base_rate — a high base that's pure beta reads `coinflip`). Probabilità still
  uses base_rate; skill is display/ranking-only.
- **Qualità score percentile + `quality_extras`** (`scores._composite_
  percentiles`, `score_service.quality_extras`): sector/universe percentile +
  governance/analyst signals are INFORMATIONAL (read-time, cache-only). Do NOT
  weight any of these into the composite without the score-IC backtest
  (roadmap #9) over persisted score_history + point-in-time fundamentals.

### ⚠️ The warehouse was measuring 19 of its 4,880 rows (2026-09-05)

`signal_outcomes` is the single source of truth for whether the engine works.
Three consumers joined `alerts` to exclude archived ones — the cube
(`detector_performance_service`), the equity curve, and the drift monitor
(`signal_drift_service`) — on the reading that archival means "user flagged it
irrelevant". Measured against production:

    esiti maturati nel magazzino          4.880
    visibili dopo il filtro archiviati        19

**Archival tracks AGE, not quality.** By month of signal: 99% of May's alerts
archived, 68% June, 61% July, 36% August, 0% September — a clean monotone
gradient, because archiving is an inbox action and old alerts have had time to
be filed. Maturation tracks age too (an outcome is written only once its
forward window has elapsed). So the two conditions select opposite ends of one
axis and their intersection is nearly empty.

The drift monitor exists to say WHEN to retune a detector on evidence. It was
answering "no drift" when the truth was "I can see nineteen rows". Nothing
errored, every panel rendered.

**The general rule: never filter an efficacy measurement on a field the USER
writes.** A number that moves when someone clears their inbox is not measuring
the engine. If a filter must exist, check what fraction of the sample it
removes before trusting anything downstream of it.

### `n` is not the sample size — overlapping windows are one observation

Every consumer treated one warehouse row as one independent draw. They are not.
A signal labeled 21 trading days forward shares 18/21 of its outcome window
with one fired three days later, and shares ALL of it with the twenty other
stocks that tripped the same detector the same morning.

`detector_performance_service.independent_blocks(dates, horizon)` counts
non-overlapping horizon-length time blocks — the same convention as rule A in
the conditional-screen notes above, and for the same reason. `sized_interval`
then puts a Wilson 95% band around the rate using THAT count. The point
estimate still uses every row (it is the best guess available); only the WIDTH
is charged the overlap.

Measured on the live warehouse, this is not a rounding correction:

    detector            righe   finestre   skill        intervallo 95%
    candle_reversal      1884         16   44.4         23.6 - 67.4
    macd_divergence       227          3   78.9         28.0 - 97.3
    trend_pullback        325          1   46.2          4.7 - 93.7

**All 16 detectors read "non concludente", and that is the correct answer, not
a bug.** The warehouse spans ~3.5 months; a 21-day detector fits in it three
times. Resolving a 5pp edge needs a few hundred independent windows, which at
21-day horizons is measured in decades. More stocks do not help — only time
does. This is the same conclusion the six offline studies reached, now visible
on screen instead of buried in a report.

The cell carries `horizon_days` beside `effective_n` because without it the
count is unreadable: 16 windows for a 5-day detector and 1 for a 63-day one
over the identical span looks arbitrary until you can see why.

### The honesty rules are enforced in the UI too, not just in this file (2026-09-02)

The engine's conclusions kept being stated here and contradicted on screen. Four
places were fixed; the pattern is worth recognising because each one *looked*
fine:

- **Trade playbook no longer sizes on Forza.** `frontend/src/lib/tradePlaybook.ts`
  ran the risk budget 0.5% → 1.5% linearly in `strength`, with leverage
  following — the most capital and the most leverage on the highest-Forza
  signals. The warehouse says the opposite: market-neutral hit by Forza band
  over 2,246 matured live signals is 52.0 / 53.0 / 52.1 and then **42.3% for
  90-99**, and the decline holds inside a single detector. That is NOT evidence
  high Forza is worse (one sample, overlapping windows, no multiple-testing
  correction) — it is evidence there was no basis for the ramp, so the ramp went
  and **nothing replaced it**. Inverting it would repeat the mistake with the
  opposite sign. Budget is now one constant; the LEVEL is the user's
  risk-appetite choice, and what must not come back is making it depend on
  Forza. Size still varies through `riskBudget / stopPct` — stop distance is
  MEASURED and the stop/target geometry is the one part with an OOS backtest
  (+0.01/+0.04/+0.09R). `conviction` ("ingresso" / "osserva") is gone: the plan
  describes a geometry, it does not issue an instruction.
- **The home card cannot wear a trophy.** It was `Trophy` + "Top picks"; the
  score-IC study says the Qualità composite is a descriptor, not a predictor.
  Now "Classifica qualità · non prevede i rendimenti". `SuperinvestorPicksCard`
  KEEPS "Top picks" deliberately — those are positions someone filed with the
  SEC, not a claim the app makes.
- **A rate needs a sample.** The Setups tile showed "100%" on six resolved
  setups. Below 20 it now shows the raw fraction; the unresolved case still
  renders "—", never 0%.
- **`chart_pattern`** — see the anchors warning in the Forza section above.

The rule these share: **a number, an icon or a verb that claims more than the
measurement supports is the same defect as a wrong number.** When a study here
concludes "no edge", check what the screen says before considering it shipped.

### Factor-adjustment fitting RUN (2026-07-08) — verdict: Probabilità stays a per-detector base rate
The B4-4 gate was executed (`app.scripts.fit_signal_calibration --sample 999`,
247k replayed signals, two OOS splits: by-stock and temporal old→recent).
Both candidate models FAILED the adoption bar (≥2% Brier improvement on BOTH
splits + no log-loss regression + monotone reliability): isotonic ΔBrier
−0.71%/−0.44% (worse than baseline, non-monotone), logistic +0.04%/−0.16%
(flat, log-loss regression). **`factor_adjustments` stays `{}` — per-factor
Probabilità adjustments demonstrably do not improve out-of-sample prediction
on this data. The UI tooltip (lib/alertMeta.ts PROBABILITA_TOOLTIP) now states
honestly that Probabilità is the detector's base rate, identical for every
signal of the same detector.

**Measured on 2,246 live signals (2026-08-20), and the UI was changed because
of it.** Probabilità takes ONE OR TWO distinct values per detector and spans
47-52 across the whole engine; Forza, beside it, takes 34-39 values per
detector over 60-98. So the two mechanics built on it were not what they
looked like: sorting by Prob. ordered rows BY DETECTOR, and the "Probabilità
minima" filter selected a set of detectors — returning an empty list forever
for any threshold above 52, and filtering nothing below 47. Both were removed
from the UI (the sortable header in AlertsTable, the control + chip in
AlertFilters); `filtersFromSearch` also drops `probability_min` and a
`sort_by=probability` coming from an old bookmark, because a filter with no
control left to clear it is worse than none. The COLUMN stays — the number is
honest context, with its calibration dot — and the backend still accepts both
parameters. Same rule as read/unread: **do not re-add the filter or the sort
without a genuinely per-signal probability behind them.** Do NOT re-run this gate expecting a different
answer without materially new data (e.g. 6-12 months of live outcomes).**

### Score-IC backtest RUN (2026-07-07) — verdict: NO reweighting is justified
The roadmap-#9 gate was executed (`app.scripts.score_ic_backtest`, point-in-time
SEC facts, 552 US stocks, 39 quarterly cross-sections 2010-2026, 20,217 obs;
report: `app/data/score_ic_report.json`). Result: **no pillar shows a
statistically significant IC** on forward returns (21/63/126 bars). Growth is
the only weak positive (IC ~+0.04, t≈1.7 — below significance); profitability
and sustainability ≈ 0; the equal-weight composite ≈ 0 with a NEGATIVE
market-neutral decile spread at longer horizons. Value/sentiment were excluded
honestly (SEC facts are split-unadjusted vs adjusted OHLCV; no filed history of
analyst estimates). **Operational rule: the Qualità composite is a company-
quality DESCRIPTOR, not a return predictor — do not reweight pillars or add
quality_extras weights on alpha grounds, and don't re-run this gate expecting a
different answer without NEW point-in-time data (e.g. matured score_history
after 6-12 months of accrual).** Mirrors the confirmation-count rule: no
score-affecting change without a study showing edge; this study showed none.

### Conditional screen RUN (2026-08-03) — verdict: NO condition changes detector skill
The 6th study, and the one that widened the search instead of deepening it:
729,830 signals, 300 stocks, 8 candidate market states + concurrence, tested
at 5 horizons. **Zero survivors.** Unlike the earlier nulls this one had
power: 0/243 cells were below a 10pp MDE, so "flat" here means "no effect",
not "no sample". **Do NOT re-run expecting a different answer without
materially new data** (the accruing live `signal_outcomes`, which are OOS by
construction). Reports: `app/data/conditional_screen_report{,_h1,_h2,_h3,_h5}.json`.

**Two hard-won methodology rules came out of this run. Both produced a
convincing false result first, and both are now TDD'd.**

**A. Market-wide conditions are counted in TIME BLOCKS, not stock-episodes.**
The first grid reported **9 survivors** — the first non-null in six studies,
and all false. Collapsing rows into per-stock episodes fixes clustering WITHIN
a name, but on 2015-03-12 there is ONE VIX shared by all 300 stocks: a cell
credited with 12,054 "independent episodes" was 4–13 contiguous occurrences of
that state in 10 years. Re-tested per block, all 9 collapsed;
`trend_pullback/credit=mid` **reversed sign** (row −3.2pp → block +1.8pp, a
textbook Simpson's paradox). `_MARKET_WIDE` in the grid holds the classification;
the block test uses a **Student-t** (5–14 obs — a normal tail is far too
generous there), implemented via the regularized incomplete beta since scipy
is not a dependency. ⚠️ **The negative control PASSED in that broken run** — the
flaw inflated confidence uniformly rather than manufacturing a specific effect.
A control only proves the pipeline isn't lying in the way you thought to check.

**B. FDR is applied WITHIN a grid, so testing N horizons multiplies the budget
by N.** h=3 and h=5 each produced one cell at q≈0.09; with 4 horizon families
both go back above threshold. Neither was claimed.

**Beta vs skill, quantified** (`conditional_screen_shorthz`, absolute and
market-neutral side by side): `high52_momentum` (100% bull) reads **54.0 abs /
50.5 mkt-neutral @5d** — of ~4pp above a coin flip, **3.5 is simply being long**.
Pooled across detectors the gap is −0.1pp only because bear-tone signals are
sign-flipped and cancel it; **read the per-detector table, never the pooled row**.

**Concurrence (several detectors, same name, same day) is NULL at 1/2/3/5
days** — the literal "coincidence of events" hypothesis, tested on tens of
thousands of stock-episodes (it varies cross-sectionally, so it has real n).
Largest raw effects sit at q≥0.36.

**The h=1 grid is VOID** and stays that way: the negative control fired,
returning `trend_pullback` bull **+1.4** / bear **−1.4** — a perfect symmetry,
which is the signature of ONE effect seen from two sides, i.e. tone, not
regime. It had an attractive survivor (`macd_divergence/vix=low`, q=0.077);
it was discarded. **Honour the control rule even when it costs you a finding.**

---

The tooling below is BUILT and RUN. **Don't rebuild it — it exists.**

- `app.scripts.backfill_macro_history` — full-history FRED **state** series,
  deliberately separate from `refresh_fred`'s `CURATED_SERIES` (those are
  calendar events on a 3y rolling window; these are state on 10y+ and must
  stay OFF the calendar). VIXCLS (1990), T10Y2Y (1976), **BAA10Y (1986)**.
  ⚠️ Do NOT reach for the ICE BofA OAS series (`BAMLH0A0HYM2`, `BAMLC0A0CM`):
  ICE restricted the licence and FRED serves only a ~3y rolling window —
  measured, 795 obs even with an explicit 1996 start. Moody's Baa-over-10y is
  the deep-history substitute. Idempotent.
- `app.scripts.conditional_screen_replay` — ONE replay, MANY stamps: one row
  per signal with 8 conditions (vix level/Δ5d, curve, credit, breadth,
  sector RS, ATR regime, + `regime` as a **negative control**) → csv.gz. It
  deliberately does NOT aggregate, so new hypotheses/bucketings are re-analysed
  offline without paying for the replay again (the regime study had to re-run 4x).
- `app.scripts.conditional_screen_grid` — Benjamini-Hochberg FDR over the whole
  grid, effective-n by collapsing overlapping windows into episodes (or time
  blocks for `_MARKET_WIDE` conditions — see rule A), per-cell MDE so "no
  effect" stays distinct from "no power".
- `app.scripts.conditional_screen_shorthz` — re-scores the SAME rows at
  h=1/2/3/5 with absolute vs market-neutral side by side, and adds
  `concurrence`. **No replay needed**: the rows kept `stock_id` + `bar_i`, so
  outcomes are recomputed by rejoining stored OHLCV — ~4 min vs ~3.2 h. This is
  the payoff of the "write raw rows, never aggregate" design; reach for it
  before ever re-running the replay.

**Four invariants, all TDD'd in `tests/test_conditional_screen.py` and verified
to fail when removed — a bug in any of them is INVISIBLE in the output:**
1. Tercile boundaries are EXPANDING-WINDOW. A whole-sample cut encodes the
   future in the label; the test asserts an old date's label cannot change
   when later observations are appended.
2. Macro reads are STRICTLY BEFORE the fire date (FRED revises and posts late).
3. The hit uses the universe **MEDIAN**, never the mean — the tone-asymmetry
   that fabricated the trend_pullback regime artifact.
4. Market-wide conditions are sized on time blocks, not stock-episodes (rule A).
   The regression test builds the exact trap: 4,800 rows / 300 stocks showing a
   100pp difference across 3 months, which must NOT survive.

The `regime` condition is a negative control with a KNOWN null (2026-06-10). If
the grid ever reports it as a survivor, **the pipeline is broken and every
other survivor in that run is void** — the script prints this check first.
(2026-08-03: it fired at h=1 and that grid was discarded. It also PASSED a run
that was broken in a different way — see the ⚠️ in rule A.)

A survivor is a CANDIDATE, not a result: adoption still needs the full cascade
(OOS sign+magnitude, adversarial verification starting with the tone↔condition
correlation, wider-universe confirmation) before any `signal_calibration.json`
block. The regime-conditioned Probabilità mechanism is already shipped and
dormant, waiting for exactly that.

**Where the engine stands after six studies.** Confirmation-count, factor-
adjustments, score-IC, regime, multi-horizon and now the conditional screen are
all null. `factor_adjustments` stays `{}`, pillar weights stay put, no
conditional Probabilità block exists. Read the engine as what the evidence
supports: a **descriptor and an attention filter** with a structured entry/exit
geometry — not a return predictor. Probabilità is a per-detector base rate.
The only thing that can still overturn this is time: matured live outcomes in
`signal_outcomes`, out-of-sample by construction because they did not exist
when the detectors were written.

### Studio di taratura + ML sul replay decennale (2026-09-23) — si toglie un danno, non si trova un vantaggio

Il SETTIMO studio, e il primo che prova le leve del motore una per una contro la
configurazione di oggi, fuori campione. Rapporto completo:
`docs/superpowers/specs/2026-09-23-studio-taratura-e-ml-findings.md`.
Strumenti in `backend/scripts/studio_taratura/` — **esistono, non rifarli**; i
dati (esportazioni di produzione e un replay da ~1 GB) stanno fuori da git in
`backend/data/studio_taratura/`, e `percorsi.py` dice come rigenerarli.

**Il verdetto.** Soglia di Forza, cancelli trend e follow-through, pesi dei
fattori, scelta dei detector sulla storia, geometria di medio e lungo: niente
batte l'attuale in walk-forward. Sopravvivono due cose, entrambe SOTTRAZIONI:
il piano breve ha lo stop troppo stretto (0,5 ATR: ~0,05 R di costi a
operazione e skill sotto il caso; ipotesi pre-registrata e confermata su 274
titoli mai visti), e `adx_confirmation` ha anti-skill di direzione (q 0,02).
L'ML trova la VOLATILITA' (R² +0,17 sull'ATR, 7 anni su 7). Sulla direzione un
solo effetto regge a tutte le prove, ed e' piccolo: un GBM che sceglie il 30%
dei match PRIMA dei cancelli porta la skill da −0,009 a +0,009 R a parita' di
volume (t 4,06; replicato a 2,95 e 3,42 sui gruppi disgiunti e dentro ciascun
detector). Come cancello seleziona un po'; la soglia di Forza non seleziona.

**Cinque cose da sapere prima di rifare uno studio cosi'**, ognuna pagata:

1. **Il magazzino dei piani va letto a finestre CHIUSE.** Il 18% delle righe
   viene da finestre aperte, che contengono per costruzione solo le uscite
   veloci — cioè gli stop. Sul pannello Prestazioni `structure_break` leggeva
   −0,20 R; a finestre chiuse +0,06. **Chiuso il 2026-09-24**: ogni media passa
   da `plan_performance_service._chiusa` (`legs_window_complete is True`, NULL
   conta come aperta), le escluse si dichiarano (`open_excluded`,
   `only_open`), e l'ELENCO resta completo — uno stop colpito e' vero anche a
   finestra aperta, e' la MEDIA che distorce.
2. **Forza e fattori del magazzino NON sono dell'ingresso.** Lo snapshot si
   sostituisce a ogni revisione (80% degli alert): la Forza negli esiti
   coincide con quella dello snapshot attuale nel 99,7% dei casi. Qualunque
   studio Forza→esito sul LIVE e' contaminato da informazione posteriore
   all'ingresso, compreso il «42% per la Forza 90-99» citato sopra.
   **Chiuso in avanti il 2026-09-24**: lo scan fissa alla creazione
   `first_strength`, `first_factors`, `first_provenance` e `first_contesto`
   (`app.signals.contesto_emissione`, ~19 variabili del titolo sulla stessa
   finestra di 260 barre dello scan, SMA e non EMA perche' il numero non
   dipenda dalla lunghezza della serie) e li conserva a ogni revisione; il
   magazzino degli esiti legge `first_strength`. ⚠️ Sugli alert STORICI
   rivisti Forza e fattori NON si ricavano (`backfill_variabili_emissione`
   copia solo sui mai rivisti): per studiarli si filtra su `first_strength`
   presente, non ci si fida del ripiego.
3. **Serve un CONTROLLO casuale, non basta «R > 0».** In un universo di titoli
   sopravvissuti, 2017-2026, qualunque ingresso ha attesa positiva, e uno stop
   stretto la moltiplica in unita' di R. Il controllo — stessa geometria in
   unita' del SUO ATR, stesso giorno, titolo a caso — e' cio' che ha smontato
   la geometria «vincente» a 0,5 ATR con target a 6R.
4. **Il t sui mesi va letto contro i permutati e contro la replica.** In un
   controllo permutato — niente da imparare per costruzione — il t economico e'
   arrivato a **−2,61**: i mesi adiacenti non sono indipendenti, e anche un
   modello addestrato sul rumore sceglie in base a variabili vere, spostando la
   miscela di detector. La banda del caso e' ~±2,6, non ±2. Il risultato ML
   piu' forte, t 3,5, si e' sciolto a 0,26 e 1,60 sui due gruppi di titoli
   disgiunti — che hanno le STESSE date, quindi un tempismo vero avrebbe retto
   in entrambi. **Conta la replica, non il t.**
5. **Etichetta «vince/perde» = trappola.** Premia i target vicini: AUC piu'
   alta di tutte, rendimento no.

⚠️ E una sulle barre: il motore emetteva su titoli SOSPESI (BMPS.MI 2017,
prezzo piatto a volume zero). ATR → 0, stop → 0, e 162 righe su 453mila
spostavano una media da −0,02 a −0,85 R. **Chiuso il 2026-09-24** da
`app.signals.negoziazione` (ATR sotto lo 0,3% del prezzo, o 20 sedute a volume
zero), prima del runner e dei setup. ⚠️ Misurata prima di spedirla, la regola
fermava sei titoli e NESSUNO era sospeso: erano tutti ANCORATI a un'offerta
d'acquisto (Iveco, Beazley, Intertek, Schroders, EA, Catalyst), con 44 alert
emessi su quelle barre. Un titolo sotto OPA scambia, ma non si muove: e' lo
stesso difetto con un'altra causa.

⚠️ E una sugli strumenti: **le serie complete NON si esportano dal container
dell'app.** Una SELECT di 2,5M righe li' dentro e' finita in OOM (exit 137,
limite 3 GiB); l'app e' sopravvissuta perche' il killer ha scelto il processo
giusto. Si legge dal pod di Postgres con `\copy ... to stdout`, che fa
streaming. Il comando esatto e' in `percorsi.py`.

**Non rifarlo aspettando un'altra risposta** senza dati materialmente nuovi:
variabili fissate all'emissione (punto 2) con 12+ mesi di esiti, o fonti
ortogonali ai prezzi archiviate nel tempo.

**Il registro degli scartati (2026-09-24).** `signal_candidates` raccoglie i
match che i tre cancelli dello scan scartano, coi tre esiti (`passa_forza`,
`passa_trend`, `passa_follow`) e non solo il primo che fallisce, lo stesso
cooldown degli alert, e l'esito maturato con la STESSA `_label` del magazzino
(`mature_candidate_outcomes`, a fine scansione). E' la conferma dal vivo di cio'
che lo studio ha visto sulla storia: se un cancello scarta i segnali migliori o
i peggiori. ⚠️ L'inserimento e' `ON CONFLICT DO NOTHING`, e non per pulizia: lo
scan cattura l'eccezione di un titolo SENZA rollback, quindi su Postgres un
doppione avrebbe abortito la sessione per tutti i titoli successivi. ⚠️ E le
serie per la maturazione si caricano in FINESTRA: gli scartati toccano quasi
ogni titolo, e la storia intera sarebbero 2,5 milioni di righe a ogni fine
scansione.

### Modelli in prova silenziosa (fase 3, 2026-09-24) — calcolati, salvati, NON usati

`app/ml/`: un modello di volatilità accanto all'ATR e uno di selezione accanto
alla Forza, gli stessi dello studio (GBM in numpy, `app/ml/gbm.py`). Si
addestrano DENTRO l'app sulle barre del catalogo (job `addestra_modelli_ombra`,
domenica 05:00, solo se un modello manca o ha più di 27 giorni; misurato sul
nodo: 60', picco 731 MiB), si
salvano in `modelli_ombra` con le metriche dell'anno tenuto da parte, e lo scan
fissa i punteggi in `snapshot.first_ombra` (alert) e `signal_candidates.ombra`
(scartati). Lettura: `python -m app.scripts.rapporto_modelli_ombra`.

⚠️ **Nessun consumatore finché il criterio non è soddisfatto**, ed è scritto
prima di vedere i dati in `docs/superpowers/specs/2026-09-24-modelli-in-ombra.md`
(sei mesi minimo; per la selezione la potenza chiede 16+ mesi). Un ordinamento
o un filtro su `first_ombra` prima di allora è la rampa di rischio sulla Forza
con un altro nome. E `ombra.punteggi` non deve mai sollevare: un modello in
prova che ferma uno scan è il danno che la prova silenziosa esiste per evitare.

⚠️ **Il `t_mensile` d'addestramento della selezione non si legge come
«riproduce lo studio».** È misurato su un anno e 80 titoli: con l'effetto dello
studio il t atteso sta sotto 1,5, e la prova nel pod del 2026-09-24 ha dato
0,15 con la catena sana (R² +0,189, AUC 0,604 contro i 0,49-0,51 dei
permutati). La prima versione della spec lo trattava come un cancello a 2,6,
cioè un allarme che sarebbe suonato quasi sempre. Sulla catena si leggono R² e
AUC; sulla selezione decide solo il confronto dal vivo.

### Esiti a piu' orizzonti e controllo abbinato (FA-138/139/140, 2026-11-14)

`esiti_orizzonti` misura ogni alert a 1, 5, 21 e 63 sedute, accanto a
`signal_outcomes` che resta la fonte dell'orizzonte proprio (cinque
consumatori). Proprietario: `app/services/esiti_orizzonti_service.py`,
maturato a fine scansione; riempimento e prova di parita' con
`python -m app.scripts.backfill_esiti_orizzonti` (esce 1 se le due tabelle
divergono all'orizzonte proprio).

- **Ancora = giorno di emissione** (`first_emitted_at`), non `signal_date`:
  e' il giorno del prezzo d'ingresso. Quindi la parita' si controlla solo
  sugli alert mai spostati da una revisione.
- **Il controllo e' la MEDIANA di cinque titoli** dello stesso giorno e dello
  stesso terzile di volatilita' a 20 sedute, esclusi quelli con un alert
  dello stesso detector entro 5 giorni. Con la mediana di un numero dispari
  l'ipotesi nulla vale 50% esatti per qualunque distribuzione; con la media
  no. Meno di cinque candidati = nessun controllo, mai un controllo piu'
  piccolo.
- **Il verdetto solo all'orizzonte proprio.** Gli altri tre descrivono:
  scegliere il migliore dei quattro dopo averli visti e' la regola B dello
  studio condizionale.
- Il cubo porta anche il tasso a pesi uguali per GIORNO (`tasso_per_giorno`
  in `app/stats/sizing.py`): un giorno con 348 segnali e' un giorno.

⚠️ **Gli esiti si riallineano ai dati di oggi (FA-164).** Le barre salvate
vengono riscritte dopo la maturazione (riscaricamento dell'ultimo mese,
buchi riparati, split), e un esito fissato una volta fotografa uno stato poi
corretto: il 2026-11-14 il 90% delle mediane di `signal_outcomes` non si
riproduceva piu' e il 2,6% dei colpi cambiava segno, con l'aritmetica giusta
(ricalcolata adesso, coincideva con la tabella nuova). Il job della domenica
06:30 `riallinea_esiti` ricalcola alert, scartati e orizzonti con le stesse
funzioni della maturazione e aggiorna SOLO le righe cambiate. Non si sa quale
processo abbia riscritto le barre di settembre: le barre non portano un
orario di scrittura.

### ⚠️ Gli esiti partivano da un giorno che nessuno poteva conoscere (2026-12-23)

Il docstring di `signal_outcome_service` diceva: «No-look-ahead is structural». Era
falso. L'esito partiva da `alerts.signal_date`, la barra del match, e per le tre
divergenze quella barra e' un PIVOT: si conferma cinque barre dopo, e si conferma
perche' il prezzo ha girato. L'alert compariva in media sette giorni dopo la sua
data, e il rendimento a cinque sedute comprendeva il rimbalzo gia' avvenuto.

Misurato in produzione, in sola lettura: `macd_divergence` batteva il mercato nel
73% dei casi dalla barra del match e nel 55% dal giorno in cui era comparsa. Fra gli
scartati le divergenze scendevano dal 67-69% al 47-50%: il «risultato» letto a
novembre (docs/analisi-evolutiva-2026-11-13.md, 6.2) era questo. Il difetto valeva
anche al contrario: ogni revisione sposta `signal_date` in avanti, quindi un
`trend_pullback` si misurava quasi dodici giorni DOPO la nascita. Di 11.864 esiti,
7.226 cambiavano giorno di partenza.

Tre cose da ricordare:

- **C'era gia' una tabella con l'ancora giusta** (`esiti_orizzonti`), e la sua prova
  di parita' ESCLUDEVA gli alert con le due date diverse, «perche' spostati da una
  revisione». Un'esclusione spiegata bene ha nascosto il difetto: le divergenze
  erano tutte li' dentro. Quando un controllo di parita' scarta dei casi, si
  guarda chi scarta.
- **La tabella degli esiti faceva anche da orologio alla deduplica**: «esiste un
  esito?» voleva dire «l'orizzonte e' finito?» solo perche' le due partenze
  coincidevano. Correggere la misura e basta avrebbe fatto nascere doppioni. La
  regola ora conta le barre (`_orizzonte_concluso`).
- **Il primo controllo negativo era sbagliato quanto il difetto**: rimettendo
  l'ancora vecchia solo in `_label`, il test sugli scartati passava, perche' le barre
  si caricavano ancora dal giorno giusto. Un difetto si reintroduce per INTERO.

Le righe vecchie si correggono col riallineamento della domenica: sposta il giorno di
partenza, ricalcola valori e regime, aggiorna `method_version`. Quelle il cui orizzonte
dal giorno giusto non e' ancora trascorso restano com'erano fino al giro dopo.

Nella stessa passata: l'esclusione dai controlli abbinati, per una divergenza, finiva
due giorni PRIMA della nascita, e chi aveva lo stesso segnale lo stesso giorno faceva
da controllo. E la curva «quanto avrebbe reso» reinvestiva tutto su ogni segnale in
sequenza: un ribassista su un titolo salito del 129% rendeva negativo il fattore, e da
li' in poi ogni guadagno contava come perdita (ribasso massimo 102%, +951 miliardi per
cento filtrando una divergenza). Ora e' a capitale fisso, per finestre indipendenti.

#### Il secondo lettore dello stesso orologio (2026-12-28)

La correzione del 23 diceva «gli alert che nascono sono gli stessi di prima». Era
falso. `signal_outcomes` faceva da orologio in DUE posti: la deduplica, corretta, e
l'archiviazione di fine scansione, dimenticata. Un alert rivisto a lungo ha l'esito
mentre e' ancora vivo; l'archiviazione lo toglieva dalla lista, e la rilevazione dopo
trovava un archiviato, che la scansione non riapre: niente aggiornamento e niente
alert nuovo. Una rilettura indipendente l'ha trovato leggendo il codice e l'ha dato
per raro. Misurato in produzione: **403 alert su 679 archiviati in cinque giorni
avevano l'orizzonte ancora aperto**, 307 dei quali tolti in un colpo solo dalla prima
scansione dopo il rilascio.

- **Tolto un significato a una tabella, si cercano TUTTI quelli che lo leggevano.**
  Avevo cercato chi usava la data dell'esito, non chi ne usava l'ESISTENZA
  (`exists(...)`). Ora la soglia ha un proprietario solo, `barre_per_concludere`, e un
  test confronta le decisioni dei due lettori alert per alert, anche quando una
  riparazione ha tolto dalla serie la barra dell'alert: contare «dopo la barra» e
  «dalla barra, meno uno» e' lo stesso solo finche' quella barra c'e'.
- **Un caso riprodotto dice che il difetto esiste, non quanto pesa.** Il peso si misura
  in produzione prima di dargli un voto.
- La regola nuova coincide con la vecchia se arriva una barra a sera. Dopo
  un'interruzione delle scansioni nasce un alert nuovo dove prima si aggiornava il
  vecchio (l'orizzonte era davvero finito); su un alert archiviato a mano a orizzonte
  aperto la rilevazione aspetta una barra in piu'.

Nella stessa rilettura: gli esiti delle conversioni dei setup partivano ancora dalla
barra dell'evento, col timbro del metodo nuovo; la Calibrazione teneva in memoria i
numeri di prima del riallineamento, perche' la sua chiave guardava id e conteggio, che
una riscrittura sul posto non cambia; e il simulatore poteva ancora scendere sotto zero
sommando le finestre, o ripartire da un capitale mostrato a 0,0 per un residuo di
virgola mobile.

### Contesto d'emissione versione 2 (FA-150)

Contesto d'emissione versione 2 (FA-150): `giorni_a_trimestrale`,
`giorni_da_trimestrale`, `beta_252` (sul rendimento mediano del catalogo, non
su un indice), `rs_settore_63`. Le fonti di mercato si costruiscono una volta
per scansione (`contesto_mercato_service.costruisci`) e un loro guasto costa
solo le loro chiavi. Le chiavi della versione 1 non cambiano: i modelli in
prova le leggono per nome.

### Rischio delle posizioni e notifiche (FA-143..148, 2026-11-14)

`rischio_posizioni_service` descrive, non consiglia: primo passaggio su
finestre storiche DISGIUNTE (stop e target nella stessa barra = stop, come la
gara dei piani), fondi a leva al loro multiplo sul sottostante (`SOTTOSTANTI`),
scenario lineare dichiarato non lineare per un ETF a leva su piu' giorni.
`GET /api/etoro/rischio` e' in cache fino alla sincronizzazione successiva.
Gli avvisi (`allarmi_posizioni_service`) stanno nel job di sincronizzazione
eToro, col prezzo di eToro. ⚠️ La soglia dello stop vicino e' 0,5 ATR perche'
a 1 ATR le posizioni di novembre 2026 avrebbero suonato ogni giorno: prima di
abbassarla, misurare dove stanno le posizioni vere.

### Archivio puntuale dei dati non-prezzo (fase 4, 2026-09-24)

`archivio_non_prezzo`: una riga per (titolo, fonte, giorno) con cio' che si
sapeva QUEL giorno. Due fonti (`app.services.archivio_non_prezzo_service`):

- `fondamentali` — analisti (consenso, target, rating, azioni degli ultimi 120
  giorni), stime, storia delle sorprese, scoperto, proprieta', insider. Job
  `archivia_fondamentali` ogni notte alle 00:30, **zero chiamate di rete**: legge
  la cache dei fondamentali e scrive solo se e' stata riscaricata dopo l'ultima
  riga (`osservato_il` = istante dello SCARICAMENTO). La cache si rinnova circa
  una volta a settimana per titolo, quindi la cadenza vera e' settimanale.
- `opzioni` — IV at-the-money di call e put, put/call di volume e open interest,
  prima scadenza ad almeno 7 giorni. Job `archivia_opzioni` feriali alle 20:00
  di Roma, DENTRO la seduta USA; solo titoli USA, tetto di 40 minuti, si ferma
  al breaker yfinance o alla prima limitazione.

⚠️ **Le opzioni si leggono in seduta, e la IV solo da strike quotati.** Il job
nacque alle 22:15 di Roma, un quarto d'ora dopo la chiusura USA. Una sonda nel
pod (2026-09-24, prima che girasse una volta) ha trovato fuori seduta bid e ask
a ZERO e la volatilita' implicita ridotta a un residuo del calcolo di Yahoo —
0,00001, 0,0156, 0,031 sugli strike at-the-money di AAPL e JPM. Numeri validi
per tipo e falsi per contenuto: l'archivio li avrebbe raccolti ogni sera senza
un errore. L'orario e' fissato da un test su un anno intero, perche' Roma e
New York cambiano ora in giorni diversi.

⚠️ E in seduta non basta ancora. Alle 13:45 UTC lo strike 88 della put KO
stava a bid 0,01 / ask 2,85 — un prezzo di facciata — e ne usciva una IV del
61% per Coca-Cola. `_atm` pretende bid e ask sopra zero, uno spread entro il
50% del prezzo medio (AAPL 13%, NVDA 5%, la facciata 199%) e uno strike entro
il 5% dal prezzo; altrimenti None. Lo strike usato si archivia accanto alla IV.

⚠️ I nomi dei campi si cercano con `dataclasses.asdict(...).get(nome)`, che su
un nome sbagliato rende None in silenzio: la prima versione cercava quattordici
campi sul `Fundamentals` invece che su `.micro`. Un test pretende che ogni
campo archiviato esista nel dataclass.

⚠️ Nessun consumatore, per ora e per un pezzo: un modello su questi dati ha
senso solo con 12+ mesi di storia accumulata. Il loro valore e' che la serie
COMINCI — un consenso di marzo non si recupera a dicembre.

### ⚠️ `count(x::jsonb->'campo')` conta anche i null JSON (2026-09-25)

Terza voce della famiglia «risposta pulita e falsa», e stavolta lo strumento
ero io. Contando le IV del primo giro dell'archivio opzioni ho letto «699 su
699»; erano 662. Con `->` un `null` JSON resta un VALORE jsonb (`'null'`), non
un NULL SQL, quindi `count()` lo conta e `is null` non lo vede. Si usa `->>`,
che rende testo e trasforma il null JSON in NULL SQL. Nella stessa query
l'ordinamento `desc` metteva in testa proprio quelle righe vuote — i NULL per
primi di Postgres, gia' scritti sopra — e la «IV piu' alta» era un campo vuoto.

### ⚠️ Run scripts from `backend/`, or you silently query an EMPTY database

There is a gitignored `data/app.db` at the REPO ROOT: 4 KB, **zero tables**.
The real one is `backend/data/app.db` — 28 tables, ~616 MB. The SQLite URL is
relative, so a script started from the repo root connects to the empty decoy
instead of failing, and you get zeros, empty lists, or `no such table: stocks`
— none of which read as "wrong working directory". Hit on 2026-09-02 while
spot-checking a catalogue count.

Always `cd backend` first (the `PYTHONPATH=. ./.venv/Scripts/python.exe ...`
form below already does). If a query returns suspiciously empty results, check
`pwd` before you check your SQL.

### One-off scan / recompute outside the API (e.g. after a scoring change)
Stop uvicorn FIRST (sole SQLite writer → avoids "database is locked"), run with
`cd backend && PYTHONPATH=. ./.venv/Scripts/python.exe <script>`, then restart +
verify `/api/health`. `scan_universe` uses STORED OHLCV (fast, no network) and
fires signals only — it does NOT recompute the composite; `recompute_all` does
(reads fundamentals from the L2 cache, ~minutes for the ~1000-stock universe).
