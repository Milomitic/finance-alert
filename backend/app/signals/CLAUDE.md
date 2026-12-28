# Motore dei segnali — regole operative

Si carica quando leggi un file sotto `backend/app/signals/`. Vale anche per i
servizi, gli studi e i modelli elencati nell'indice di `backend/CLAUDE.md`, che
vivono fuori da questa cartella: chi li tocca deve leggere questo file. Storia
completa: docs/lezioni/motore.md (più due parti di docs/lezioni/cancelli-verifica.md).

## Che cosa è il motore, e che cosa non è
Storia: docs/lezioni/motore.md § «Conditional screen RUN», § «Studio di taratura».

- Dopo sette studi senza un vantaggio dimostrato è un **descrittore e un filtro
  d'attenzione** con una geometria d'ingresso e uscita strutturata, **non un
  predittore di rendimenti**. Probabilità è una base rate per detector. Solo il
  tempo può rovesciarlo: gli esiti vivi in `signal_outcomes`, fuori campione per
  costruzione.
- **Nessuna modifica che sposta un punteggio senza uno studio NUOVO che mostri un
  vantaggio**: vale per conferme, confluenza, pesi dei pilastri, aggiustamenti per
  fattore, condizioni di mercato, extra di qualità.
- Un numero, un'icona o un verbo che dice più della misura è un difetto quanto un
  numero sbagliato: quando uno studio conclude «nessun vantaggio», controlla che
  cosa dice lo schermo prima di considerare il lavoro finito.

## Tre lenti indipendenti
Storia: docs/lezioni/motore.md § «Scoring architecture».

- **Qualità** — `score_service` (pacchetto `app/services/score_service/`): composito
  PURAMENTE fondamentale, 5 pilastri (profitability, sustainability, growth, value,
  sentiment), `PILLAR_WEIGHTS` somma 1.0. Il pilastro Momentum è stato TOLTO:
  `StockScore.momentum` resta nullable e sempre `None`, `_momentum()` resta inutilizzata.
  Si ricalcola con `score_service.recompute_all`, chiamato dentro `run_tracked_scan`
  (NON da `scan_universe`).
- **Tecnico** — `technical_score_service`: possiede tutto il price action. I segnali
  NON spostano il suo composito (il ritocco ±5pp è stato tolto; il campo `signals` è
  informativo).
- **Segnali** — i 17 detector di `registry.DETECTORS`; ogni segnale porta **Forza** e
  **Probabilità**. `confidence` sopravvive solo negli snapshot vecchi come alias di
  `strength`: non scriverlo; tutti i lettori fanno coalesce di `$.strength`/`$.confidence`
  (anche `kpi_service._active_signal_population`, dal FA-207).
- Non reintrodurre perdite fra le lenti.

## Forza e Probabilità
Storia: docs/lezioni/motore.md § «Signal scoring».

- Forza = `score_v2(factors, weights, strength_keys)` in `app/signals/detectors/base.py`:
  `min(media pesata, min(fattori di forza) + 0.12, 0.99)`, che impedisce di «lavare»
  un fattore mediocre. Fuori da `strength_keys` i fattori di contesto
  (trend_alignment, trend_maturity, cancelli). Tetto 0.99: 100 mai.
- Curve per fattore: `concave(x, anchors)` (limitata) e `log_saturate(x, ceil)`
  (rapporti illimitati, es. volume). ⚠️ **Le ancore sono nelle unità del valore
  passato alla curva**: leggi la formula del fattore (un `clamp01((ADX-25)/75)` vive
  in 0..1, non in ADX grezzo). Il guasto è muto e si auto-celebra (`chart_pattern` ha
  emesso solo triangoli, a due valori di Forza, per tutta la sua vita), quindi è una
  lista di controllo:
  1. quanti valori DISTINTI di Forza ha prodotto ogni detector — due su 95 alert non
     sono un punteggio:
     `SELECT COUNT(DISTINCT ROUND((snapshot->>'strength')::numeric,1)) FROM alerts GROUP BY signal_name`;
  2. prima di fidarti delle ancore, misura la distribuzione reale del fattore sulle
     OHLCV salvate e controlla che la racchiudano (a45 sopra il p95 = fattore morto);
     una grandezza cablata al posto di una misura rende costante la Forza;
  3. un test che asserisce solo «il pattern è EMESSO» non vede niente: asserisci sul NUMERO.
- Probabilità = `calibration_map.get_calibration().probability(name, factors)`: la base
  rate del detector da `app/data/signal_calibration.json` (~45-55; 50 neutro se
  l'artefatto manca), identica per ogni segnale dello stesso detector. Lo snapshot
  salva `strength` e `probability`.
- Cancello d'emissione sulla Forza: `settings.signal_min_confidence` = 60. **È una
  manopola di VOLUME, non di qualità**: dentro ogni detector i quintili di Forza non
  ordinano gli esiti (IC medio 0.008) e nessuna soglia batte 60 fuori campione.
  Alzarla dà meno segnali, non migliori. Lo schermo lo dice con `FORZA_TOOLTIP`
  (`lib/alertMeta.ts`).
- `adx_confirmation` non emette (`registry.NON_EMESSI`: anti-skill di direzione,
  q 0.02). Resta in `DETECTORS` perché i replay lo misurino, e il suo evento
  `adx_trend` conferma ancora le catene degli altri.
- Un segnale non nasce oltre il 40% del suo orizzonte
  (`signal_scan_service.QUOTA_ORIZZONTE_TRASCORSA`, orizzonte da
  `signal_drift_service._horizon_days`): limiti 2 sedute a orizzonte 5, 8 a 21, 25 a
  63. Morde i detector brevi e, dopo un buco di scansioni, il recupero tardivo. Come
  la recenza non è un cancello di qualità: i match tardivi non entrano in
  `signal_candidates`.

## Conferme e confluenza: solo visualizzazione
Storia: docs/lezioni/motore.md § «Chain enrichment».

- `app/signals/chain_enrichment.py` aggiunge alla Catena eventi di conferma
  co-temporali dello stesso tono (`kind="confirmation"`) e
  `factors["confirmation_count"]`, per i detector in `ENRICHABLE`, escludendo
  l'evento che ha fatto scattare il detector (`_OWN_EVENT_TYPES`).
- **`confirmation_count` non sposta né Forza né Probabilità**, per due studi nulli
  indipendenti (2026-06 e 2026-08-03): fuori da ogni `strength_keys`, nessuna voce in
  `factor_adjustments`, nessun bonus di confluenza per alert. Non reintrodurlo senza
  uno studio NUOVO.
- `confluence_service` de-correla per FAMIGLIA (`_FAMILY`, `_effective_n`;
  `ConfluenceCluster.effective_n` ≤ `n_signals`): abbassa soltanto, non promette
  niente. L'unica caratteristica con un vantaggio storico è `multi_horizon`
  (~+0,8%/30 giorni, solo rialzo): può giustificare al più un ritocco del target.

## Misurare l'efficacia
Storia: docs/lezioni/motore.md § «Engine Quality v1», § «The market-neutral benchmark», § «The warehouse was measuring 19», § «`n` is not the sample size», § «Esiti a piu' orizzonti».

- `signal_outcomes` (`app/models/signal_outcome.py`,
  `signal_outcome_service.mature_outcomes`): esiti etichettati append-only, unica fonte
  del colpo in avanti (assoluto + market-neutral + regime causale), maturati a fine
  scansione e idempotenti su `alert_id`. Ricostruzione una tantum:
  `app.scripts.backfill_signal_outcomes` (stampa un rapporto di parità; sul DB locale
  a uvicorn fermo). Ogni validazione interroga il magazzino invece di rigiocare le OHLCV.
- **Un esito si misura dal giorno in cui il segnale è COMPARSO, mai dalla barra del
  match**: `giorno_utc(alerts.emitted_at)` per gli alert, `signal_candidates.created_at`
  per gli scartati. La barra di una divergenza è un pivot che si conferma cinque barre
  dopo, quindi partire da lì incassa il rimbalzo che l'ha confermato (macd_divergence:
  73% a schermo, 55% vero); la barra di un alert rivisto è settimane DOPO la nascita.
  `signal_outcomes.signal_date` è perciò la barra di PARTENZA, non quella dell'alert.
  Cambiare il giorno di partenza vuol dire cambiare `OUTCOME_METHOD_VERSION`: la
  versione dice quali righe sono ancora da riallineare.
  Vale anche per le conversioni dei setup: si parte da `resolved_at`, il giorno in cui
  la scansione le ha viste, non da `converted_signal_date`.
- **«Concluso» si conta in barre dalla barra che l'alert MOSTRA, e lo dice una funzione
  sola**: `signal_scan_service.barre_per_concludere`, usata dalla deduplica
  (`_orizzonte_concluso`) e dall'archiviazione di fine scansione
  (`alert_service.archive_concluded_alerts`). Mai chiederlo a «esiste un esito?»: un
  alert rivisto ha l'esito mentre è ancora vivo, e archiviarlo fa sparire la
  rilevazione dopo, perché la scansione non riapre un archiviato.
- La curva «quanto avrebbe reso» (`compute_equity_curve`) è a capitale FISSO: media
  dei segnali per finestra indipendente, finestre SOMMATE. Mai reinvestire in sequenza
  segnali sovrapposti: usciva un ribasso massimo oltre il 100%. Parte da 1, si ferma a
  zero (il capitale finito non si reinveste) e il ribasso è in % del massimo toccato.
- **Il benchmark market-neutral è la MEDIANA dell'universo, ovunque**: un segnale
  senza abilità deve fare 50%, e con rendimenti asimmetrici a destra la media carica
  1,6-2,9 punti a ogni rialzista. Live: `_universe_fwd_medians`; studi:
  `_universe_median_fwd` (`signal_factor_outcomes`). `_universe_mean_fwd` esiste solo
  per la mappa `_date_to_idx` (variabile `_cal` in `confirmation_outcomes` e
  `fit_signal_calibration`): **mai usarne i valori come benchmark**.
  `regime_conditioned_outcomes` ha la mediana di default (`--benchmark`). Sorveglia
  `tests/test_universe_benchmark_symmetry.py`, con una fixture asimmetrica e un test
  che pretende che la MEDIA NON sia simmetrica (se la fixture smette di essere
  asimmetrica, il test non passa più per la ragione sbagliata). Per cercare questo
  errore si greppa l'identificatore nudo (`umean`): `umean[` manca `umean.get(h)`.
- **Mai filtrare una misura d'efficacia su un campo che scrive l'UTENTE**:
  l'archiviazione segue l'età, non la qualità, e il filtro «non archiviati» lasciava
  19 righe su 4.880. Prima di fidarti di un filtro, misura quanta parte del campione toglie.
- **`n` non è la dimensione del campione**: finestre sovrapposte sono
  un'osservazione. `detector_performance_service.independent_blocks(dates, horizon)`
  conta i blocchi non sovrapposti, `sized_interval` mette una banda di Wilson al 95% su
  QUEL conteggio; la stima puntuale usa tutte le righe. La cella porta `horizon_days`
  accanto a `effective_n`. «Non concludente» su tutti i detector è la risposta GIUSTA:
  serve tempo, non più titoli.
- Il cubo porta anche il tasso a pesi uguali per GIORNO (`tasso_per_giorno` in
  `app/stats/sizing.py`): un giorno con 348 segnali è un giorno.
- Abilità a schermo (`calibration_map.skill/edge_pct/quality_tag`,
  `GET /api/alerts/signal-calibration`): il tag `coinflip`/`negative`/`edge` si basa
  sulla SKILL market-neutral, non sulla base rate (una base alta che è solo beta legge
  `coinflip`). Probabilità resta la base rate; la skill serve a mostrare e ordinare.
  Si legge la tabella per detector, mai la riga aggregata (i toni opposti si compensano).
- Percentile Qualità e `quality_extras` (`scores._composite_percentiles`,
  `score_service.quality_extras`): informativi, letti al volo dalla cache. Non pesarli
  nel composito.
- `esiti_orizzonti` (`app/services/esiti_orizzonti_service.py`, maturati a fine
  scansione): ogni alert a 1, 5, 21 e 63 sedute; `signal_outcomes` resta la fonte
  dell'orizzonte proprio (cinque consumatori). Riempimento e parità:
  `python -m app.scripts.backfill_esiti_orizzonti` (esce 1 se le due tabelle
  divergono). Ancora = giorno di emissione (`emitted_at`), la stessa di
  `signal_outcomes`. Controllo = MEDIANA di cinque titoli dello stesso giorno e
  dello stesso terzile di volatilità a 20 sedute, esclusi quelli con un alert dello
  stesso detector entro 5 giorni (con la mediana di un dispari il nullo vale 50%
  esatti); meno di cinque candidati = nessun controllo, mai un controllo più piccolo.
  **Verdetto solo all'orizzonte proprio**: scegliere il migliore dei quattro dopo
  averli visti è la regola B qui sotto.
- Gli esiti si riallineano ai dati di oggi (FA-164): le barre vengono riscritte dopo
  la maturazione e non portano un orario di scrittura. Il job `riallinea_esiti`
  (domenica 06:30) ricalcola alert, scartati, setup e orizzonti con le funzioni della
  maturazione e aggiorna SOLO le righe cambiate, giorno di partenza compreso: è
  anche la strada con cui un metodo nuovo arriva sulle righe vecchie.
- Magazzino dei piani: le medie si fanno solo a finestre CHIUSE
  (`plan_performance_service._chiusa`: `legs_window_complete is True`, NULL conta come
  aperta) — le finestre aperte contengono per costruzione solo le uscite veloci, cioè
  gli stop. Le escluse si dichiarano (`open_excluded`, `only_open`) e l'ELENCO resta
  completo: uno stop colpito è vero anche a finestra aperta.
- Registro degli scartati `signal_candidates`: i match che i tre cancelli scartano,
  coi tre esiti (`passa_forza`, `passa_trend`, `passa_follow`), lo stesso cooldown
  degli alert e l'esito maturato con la STESSA `_label` (`mature_candidate_outcomes`,
  a fine scansione). Inserimento `ON CONFLICT DO NOTHING`: lo scan cattura l'eccezione
  di un titolo senza rollback, e su Postgres un doppione abortirebbe la sessione per
  tutti i titoli successivi. Le serie per la maturazione si caricano in FINESTRA (la
  storia intera sarebbero milioni di righe a ogni fine scansione).

## Un alert è una riga VIVA
Storia: docs/lezioni/motore.md § «Alert dual-timestamp model», § «Un alert è una riga VIVA», § «E il piano leggeva DUE istanti», § «La data UNICA».

- `signal_date` = la barra del match (rimessa sull'ultima barra a ogni revisione);
  `triggered_at` = **l'ULTIMA REVISIONE, non la creazione**; anche `trigger_price` si
  riscrive a ogni scansione finché il segnale persiste (`signal_scan_service`). Mai
  leggerli per datare o prezzare una rilevazione: il difetto è sistematico per i
  detector con un'ancora fissa nel passato, e ribalta gli esiti (stesso alert, stesso
  codice, −1R o +3,98R secondo quando girava la maturazione).
- Alla creazione si fissano, e si conservano a ogni revisione: `first_emitted_at`,
  `first_price`, `first_atr`, `first_invalidation`, `first_horizon`, `first_strength`,
  `first_factors`, `first_provenance`, `first_contesto`, `first_ombra`. Il resto dello
  snapshot (Forza, catena, regime) descrive ADESSO, e deve.
- **Tutti gli ingressi del piano vengono dallo stesso istante del prezzo d'ingresso**:
  un proprietario per gemello (`trade_plan.ingressi_del_piano` /
  `tradePlaybook.ingressiDelPiano`), campo per campo, coi correnti come ripiego per
  gli alert più vecchi; due vettori d'oro tengono d'accordo i gemelli. Sintomo da
  riconoscere: due target IDENTICI sul tetto del +95% = ATR gonfiato da una revisione.
- Il magazzino degli esiti legge `first_strength`. Invalidazione e orizzonte non si
  ricavano all'indietro (fatti del detector e della catena originale); l'ATR sì
  (`backfill_plan_inputs` misura il proprio ricalcolo sugli alert mai rivisti). Forza
  e fattori degli alert storici RIVISTI non si ricavano (`backfill_variabili_emissione`
  copia solo dai mai rivisti): per studiarli si filtra su `first_strength` presente.
  Se si rifà: prima il riempimento, poi la maturazione (leggi `method_version` prima).
  Gli storici di `first_price` li ha riempiti `app.scripts.backfill_first_price`.
- Niente marcatori «ricostruito» sui dati né a schermo: un valore o è giusto o si
  corregge (tolti nel 2026-09 da snapshot, `plan_outcomes.source` e pastiglie).
- Data a schermo = il giorno in cui l'alert è comparso: la DATA DEL TESTO di
  `first_emitted_at`, non il giorno locale dell'istante (le scansioni girano alle 23:32
  UTC, cioè il giorno dopo in Italia); il test forza `process.env.TZ` e asserisce
  anche la forma sbagliata. Una candela PRECEDENTE («rilevato N giorni dopo») e una
  barra SUCCESSIVA («poi rivisto N volte, con la condizione ancora valida») non si
  dicono con la stessa frase.
- La lista si ordina per `emissione` =
  `substr(coalesce($.first_emitted_at, testo di triggered_at), 1, 10)`, pareggio su
  `Alert.id`: il giorno e non l'istante, perché i due campi hanno forme testuali diverse.
- Pastiglia «in ritardo» da 4 giorni di calendario (`lib/alertDates.ts`); le tre
  divergenze leggono 100% di ritardo vero (un pivot si conferma barre dopo) e va
  lasciata suonare. Alert legacy con `signal_date = null`: la UI ripiega su
  `triggered_at` («—» o «n/d · legacy»).
- **`alerts.signal_date` nel database non si tocca alla leggera**: decide quali alert
  nascono (raffreddamento dei duplicati, finestra di recenza) e la finestra di
  confluenza. L'efficacia non la legge più: parte da `emitted_at`.

## Periodi degli indicatori: FISSI
Storia: docs/lezioni/motore.md § «Indicator periods are FIXED», § «La fonte unica c'era da mesi».

- EMA 20/50/200, RSI 14, BB 20 (k=2.0), MACD 12/26/9 su ogni timeframe, per richiesta
  esplicita dell'utente: i valori cambiano con la durata della barra, non con una
  tabella. Fonte unica: `FIXED_*` in `app/indicators/periods.py`, modulo FOGLIA senza
  dipendenze (`timeframe_service` le ri-esporta). Niente periodi scritti a mano.
- `tests/test_periodi_indicatori.py` fa il censimento sulla SORGENTE (un
  `from ... import FIXED_EMA_SLOW` lega il valore, quindi nessun test di
  comportamento distingue la costante dal numero) e pretende che `periods.py` resti
  senza import: se ne guadagna uno di `app.services`, la costante torna non importabile
  e il difetto si riapre col censimento ancora verde.
- Da NON convertire: i periodi ADATTIVI di `technical_score._trend`
  (`ema(close, min(50, max(10, n // 4)))`) e il pavimento `max(20, len // 2)` in
  `context.py` (due numeri uguali con significati diversi).
- Le chiavi `sma20`/`sma50`/`sma200`/`rsi14` del payload sono nomi di slot; nella UI si
  legge `indicators.periods`.
- Un proprietario unico va messo dove chi ne ha bisogno lo può IMPORTARE senza
  tirarsi dietro mezzo stack: la domanda è «chi deve importarlo, e cosa si porta dietro».

## Studi: verdetti, metodo, strumenti
Storia: docs/lezioni/motore.md § «Factor-adjustment fitting RUN», § «Score-IC backtest RUN», § «Conditional screen RUN», § «Studio di taratura», § «Calibration data».

- Verdetti. **Non rifarli aspettando un'altra risposta senza dati materialmente
  nuovi** (6-12+ mesi di esiti vivi, o variabili fissate all'emissione con 12+ mesi):
  - aggiustamenti per fattore (2026-07-08, `fit_signal_calibration --sample 999`, due
    split fuori campione): bocciati → `factor_adjustments` resta `{}`;
    `PROBABILITA_TOOLTIP` dice che è la base rate del detector.
  - Probabilità ha una o due cifre per detector (47-52), quindi ordinamento e filtro
    «Probabilità minima» sono stati tolti dalla UI (`AlertsTable`, `AlertFilters`;
    `filtersFromSearch` scarta `probability_min` e `sort_by=probability`). La colonna
    resta, il backend accetta ancora i parametri. Non reintrodurli senza una
    probabilità davvero per segnale.
  - score-IC (2026-07-07, `app.scripts.score_ic_backtest`, report
    `app/data/score_ic_report.json`): nessun pilastro significativo → Qualità è un
    descrittore; niente ripesature o pesi su `quality_extras` per alfa.
  - schermo condizionale (2026-08-03): zero sopravvissuti, con potenza (nessuna cella
    sopra un MDE di 10pp); rapporti `app/data/conditional_screen_report{,_h1,_h2,_h3,_h5}.json`.
    La griglia h=1 è NULLA (il controllo negativo è scattato): la regola del
    controllo si rispetta anche quando costa un risultato.
  - taratura + ML (2026-09-23,
    `docs/superpowers/specs/2026-09-23-studio-taratura-e-ml-findings.md`): nessuna leva
    batte la configurazione attuale; sopravvivono due SOTTRAZIONI (stop del piano breve
    troppo stretto a 0,5 ATR; `adx_confirmation`); l'ML trova la volatilità (R² +0,17
    sull'ATR); un GBM che sceglie il 30% dei match prima dei cancelli porta la skill da
    −0,009 a +0,009 R a parità di volume (replicato sui gruppi disgiunti).
- Metodo. Ognuna di queste regole ha prodotto prima un falso risultato convincente:
  - **A.** Le condizioni di mercato (un solo VIX per tutti i titoli quel giorno) si
    contano in BLOCCHI DI TEMPO, non in episodi per titolo, con il t di Student
    (`_MARKET_WIDE`): nove «sopravvissuti» erano falsi, uno ha rovesciato il segno.
  - **B.** La FDR vale dentro una griglia: testare N orizzonti moltiplica il budget per N.
  - `regime` è un controllo negativo a nullo noto: se una griglia lo riporta
    sopravvissuto la pipeline è rotta e ogni altro sopravvissuto della corsa è nullo
    (lo script lo stampa per primo). Un controllo passato prova solo che la pipeline
    non mente nel modo che hai pensato di controllare.
  - Quattro invarianti TDD in `tests/test_conditional_screen.py`, invisibili
    nell'output se rotti: terzili a finestra ESPANDENTE; macro letti STRETTAMENTE
    prima della data (FRED rivede e pubblica in ritardo); colpo contro la MEDIANA;
    blocchi di tempo per le condizioni di mercato.
  - Un sopravvissuto è un CANDIDATO: segno e grandezza fuori campione, verifica
    avversaria (prima la correlazione tono↔condizione), universo più largo, e solo poi
    un blocco in `signal_calibration.json`. Il meccanismo di Probabilità condizionata
    al regime è già spedito e DORMIENTE.
  - Studi sul live: serve un CONTROLLO casuale (stessa geometria nelle unità del SUO
    ATR, stesso giorno, titolo a caso), non basta «R > 0» in un universo di
    sopravvissuti; il t sui mesi si legge contro i permutati (banda del caso ~±2,6) e
    contro la REPLICA su gruppi di titoli disgiunti — conta la replica, non il t;
    un'etichetta «vince/perde» premia i target vicini.
- Strumenti costruiti — **non rifarli**: `app.scripts.backfill_macro_history` (serie di
  STATO a storia lunga, fuori dal calendario: VIXCLS, T10Y2Y, BAA10Y; **non** le
  ICE BofA OAS `BAMLH0A0HYM2`/`BAMLC0A0CM`, che FRED serve solo per ~3 anni),
  `conditional_screen_replay` (un replay, molte condizioni, una riga per segnale in
  csv.gz, nessuna aggregazione), `conditional_screen_grid` (BH FDR, n effettivo, MDE per
  cella), `conditional_screen_shorthz` (ri-valuta le righe riunendole alle OHLCV: ~4
  minuti contro ~3,2 ore di replay — usalo prima di rifare un replay),
  `backend/scripts/studio_taratura/` (dati fuori git in `backend/data/studio_taratura/`;
  `percorsi.py` dice come rigenerarli).
- Calibrazione: `python -m app.scripts.signal_factor_outcomes` (per fattore) e
  `python -m app.scripts.signal_detector_outcomes --emit-map` (scrive
  `app/data/signal_calibration.json`), entrambi senza look-ahead sulle `ohlcv_daily`.
  Gli artefatti portano `"benchmark": "universe_median"` (uno senza quella chiave è
  costruito sulla media) e `--map-version` timbra `<date>-<N>u-median`. **Una corsa
  completa (`--sample 999 --emit-map`) richiede 7-8 ORE**; scalare da un campione
  piccolo sottostima di ~4 volte. `base_rate` è `close_to_close_abs_hit`, assoluto:
  non dipende dal benchmark. Spec:
  `docs/superpowers/specs/2026-05-28-signal-strength-probability-split-design.md`.

## Dati per gli studi, titoli sospetti, archivi
Storia: docs/lezioni/motore.md § «Studio di taratura», § «Archivio puntuale», § «Rischio delle posizioni», § «Esiti a piu' orizzonti».

- Le serie complete **non si esportano dal container dell'app** (una SELECT di 2,5
  milioni di righe è finita in OOM, exit 137, limite 3 GiB): si leggono dal pod di
  Postgres con `\copy ... to stdout`, che fa streaming; il comando esatto è in `percorsi.py`.
- `app.signals.negoziazione` ferma, prima del runner e dei setup, i titoli che non si
  muovono: ATR sotto lo 0,3% del prezzo o 20 sedute a volume zero. Copre i sospesi e
  gli ANCORATI a un'offerta d'acquisto (scambiano ma non si muovono: stop a zero e
  medie distorte).
- Contesto d'emissione: `app.signals.contesto_emissione`, ~19 variabili sulla stessa
  finestra di 260 barre dello scan, SMA e non EMA (il numero non deve dipendere dalla
  lunghezza della serie). La versione 2 (FA-150) aggiunge `giorni_a_trimestrale`,
  `giorni_da_trimestrale`, `beta_252` (sul rendimento mediano del catalogo, non su un
  indice) e `rs_settore_63`; le fonti di mercato si costruiscono una volta per
  scansione (`contesto_mercato_service.costruisci`) e un loro guasto costa solo le loro
  chiavi. Le chiavi della versione 1 non cambiano: i modelli in prova le leggono per nome.
- Archivio non-prezzo `archivio_non_prezzo` (`app.services.archivio_non_prezzo_service`,
  una riga per titolo, fonte e giorno, con ciò che si sapeva QUEL giorno):
  - `fondamentali`: job `archivia_fondamentali` alle 00:30, zero chiamate di rete;
    scrive solo se la cache è stata riscaricata dopo l'ultima riga (`osservato_il` =
    istante dello scaricamento; cadenza vera circa settimanale).
  - `opzioni`: job `archivia_opzioni` nei feriali alle 20:00 di Roma, DENTRO la seduta
    USA (fuori seduta bid e ask sono a zero e la IV è un residuo: numeri validi per
    tipo e falsi per contenuto); orario fissato da un test su un anno intero (Roma e
    New York cambiano ora in giorni diversi). Solo titoli USA, tetto di 40 minuti, si
    ferma al breaker yfinance o alla prima limitazione. La IV solo da strike quotati:
    `_atm` pretende bid e ask sopra zero, spread entro il 50% del prezzo medio e strike
    entro il 5% dal prezzo, altrimenti None; lo strike usato si archivia accanto.
  - I nomi dei campi si leggono con `dataclasses.asdict(...).get(nome)`, che su un nome
    sbagliato rende None in silenzio: un test pretende che ogni campo archiviato
    esista nel dataclass (anche sotto `.micro`).
  - Nessun consumatore prima di 12+ mesi di storia: il valore è che la serie COMINCI.
- Rischio delle posizioni (`rischio_posizioni_service`): descrive, non consiglia. Primo
  passaggio su finestre storiche DISGIUNTE (stop e target nella stessa barra = stop,
  come la gara dei piani); fondi a leva al loro multiplo sul sottostante (`SOTTOSTANTI`);
  lo scenario lineare si dichiara non lineare per un ETF a leva su più giorni;
  `GET /api/etoro/rischio` resta in cache fino alla sincronizzazione successiva. Gli
  avvisi (`allarmi_posizioni_service`) stanno nel job di sincronizzazione eToro, col
  prezzo di eToro. La soglia dello stop vicino è 0,5 ATR (a 1 ATR suonerebbe ogni
  giorno): prima di abbassarla misura dove stanno le posizioni vere.

## Modelli in prova silenziosa (`app/ml/`)
Storia: docs/lezioni/motore.md § «Modelli in prova silenziosa».

- Un modello di volatilità accanto all'ATR e uno di selezione accanto alla Forza (GBM
  in numpy, `app/ml/gbm.py`), addestrati nell'app (job `addestra_modelli_ombra`, la
  domenica alle 05:00, solo se un modello manca o ha più di 27 giorni; ~60 minuti,
  picco 731 MiB) e salvati in `modelli_ombra` con le metriche dell'anno tenuto da
  parte. Lo scan fissa i punteggi in `snapshot.first_ombra` e `signal_candidates.ombra`.
  Rapporto: `python -m app.scripts.rapporto_modelli_ombra`.
- **Nessun consumatore finché il criterio scritto prima di vedere i dati non è
  soddisfatto** (`docs/superpowers/specs/2026-09-24-modelli-in-ombra.md`: sei mesi
  minimo, 16+ per la selezione). Ordinare o filtrare su `first_ombra` prima è la rampa
  di rischio sulla Forza con un altro nome. `ombra.punteggi` non deve mai sollevare:
  un modello in prova non può fermare uno scan.
- Il `t_mensile` d'addestramento della selezione non dice «riproduce lo studio» (su un
  anno e 80 titoli il t atteso sta sotto 1,5): per la salute della catena si leggono
  R² e AUC; sulla selezione decide solo il confronto dal vivo.

## Difetti già trovati, da non reintrodurre
Storia: docs/lezioni/cancelli-verifica.md § «Due difetti veri trovati».

- Una serie PIATTA non deve sparire dalla lente Tecnico: guadagni e perdite sono zero,
  l'RSI è tutto NaN e `.iloc[-1]` su una serie vuota solleva. Si protegge come fa il
  MACD (`if hd.size`). Un ramo inerte che sembra coprire il caso è peggio di nessun ramo.
- La riga tecnica persistita ha proprietari unici (`_posture`, `_riga_tecnica`):
  niente copie fra `finalize` e `recompute_one` (una copia non aggiornata aveva già
  prodotto un 500 in produzione). Mutanti segnalati in coppia sono un indizio di
  duplicazione, non di doppio lavoro.
- Trade playbook: budget di rischio costante (il livello è una scelta d'appetito
  dell'utente) e **mai dipendente dalla Forza** — invertire la rampa ripeterebbe
  l'errore col segno opposto; la taglia varia solo con `riskBudget / stopPct`; niente
  `conviction`. La geometria stop/target è l'unica parte con un backtest fuori campione.
