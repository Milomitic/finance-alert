# Script: riparazione dati, sonde di verifica, seme e2e

Si carica quando leggi un file sotto `backend/app/scripts/` (vale anche
`backend/CLAUDE.md`). Gli STUDI del motore che vivono qui (`*_outcomes`,
`conditional_screen_*`, `score_ic_backtest`, `fit_signal_calibration`, `backfill_*`,
`rapporto_*`) seguono `backend/app/signals/CLAUDE.md`: **leggilo prima di toccarli**.
Il gate Playwright che usa `seed_e2e` ha le sue regole in `frontend/e2e/CLAUDE.md`.

## I presidi di verifica, e che cosa NON provano
Storia: docs/lezioni/cancelli-verifica.md § «I presidi di verifica», § «Un cancello che nasce rosso», § «Una linea di base va generata DOVE».

Il divario più grande del progetto è fra codice corretto e codice che ha davvero
girato. Ogni presidio ha un limite, e il limite conta quanto il presidio:

| Presidio | Dove | Intercetta | NON vede |
|---|---|---|---|
| Gate UI (Playwright) | `ui-gate`, su push | sbordo a 375/768/1440, a11y con stili veri, focus, bersagli tattili | un solo motore (chromium) |
| Provenienza immagine | `image`, su push | il livello di patch non è girato | senza il file dice NON SO |
| Notturno trivy | `nightly.yml` | CVE sull'immagine DISPIEGATA | solo una volta al giorno |
| Codice mai eseguito | `backend`, su push | funzioni nuove che nessun test chiama | righe eseguite ma non verificate |
| Censimento istogrammi | `backend`, su push | una serie nuova con un tetto non scelto | un tetto scelto male ma dichiarato |
| Mutazione | `nightly.yml` | righe eseguite che nessuno verifica | dodici moduli su ~200; l'operatore numerico INCREMENTA soltanto |
| Parità immagine | CronJob nel cluster | pod che non esegue il tag desiderato da oltre 20 min | niente prima dei 20 min (finestra GitOps) |
| Deriva del nodo | `infra/scripts/verifica-deriva-nodo.sh`, a mano | configurazione dichiarata e mai eseguita | gira solo quando lo si lancia |
| Drill di ripristino | CronJob, lunedì 04:00 | che il backup si RILEGGA: schema, privilegi, conteggi contro il vivo, freschezza | si salta sotto 3Gi liberi sul nodo |

- **Un cancello che nasce rosso viene spento**: una regola entra solo dopo essere stata
  misurata a zero. Dove l'arretrato è reale si congela una linea di base, si sorveglia
  il DELTA, e un test separato impedisce di svuotare il file per far passare la CI.
  Gli arretrati sono a schermo nella scheda «Verifica» del cruscotto (un arretrato che
  nessuno vede non cala mai).
- **Una linea di base si genera DOVE viene applicata** (in CI): generata su Windows è
  più STRETTA e fa arrossare la CI su codice intatto. Ogni file lo dice nel campo
  `_ambiente`; in locale una voce «ora coperta» è una nota, non un errore.

## Codice mai eseguito (`dead_code_report`)
Storia: docs/lezioni/comuni.md § «Il cancello del codice morto».

- Non misura niente: LEGGE `.coverage.json`. Con una copertura vecchia risponde
  «nessuna funzione nuova», pulito e falso (costato un rosso di CI). Si esegue come in CI:
  ```bash
  cd backend && ./.venv/Scripts/python.exe -m coverage run --source=app -m pytest tests/ -q \
    && ./.venv/Scripts/python.exe -m coverage json -o .coverage.json \
    && ./.venv/Scripts/python.exe -m app.scripts.dead_code_report
  ```
- Non stringere `dead_code_baseline.json` da qui: in locale `main.py::spa_fallback`
  risulta coperta perché `frontend/dist` esiste, in CI è morta.

## Sonda di mutazione (`mutation_probe`)
Storia: docs/lezioni/cancelli-verifica.md § «Mutazione: perche' un motore fatto in casa», § «La sonda non trova bug», § «Due mutanti sulla STESSA RIGA», § «Le cinque famiglie», § «Tre modi in cui un test di mutazione», § «Un residuo alto», § «La chiave della linea di base», § «`app/core/security.py`».

- Motore fatto in casa: `mutmut` risponde «To run mutmut on Windows, please use the
  WSL», e un cancello mai visto girare non si spedisce. Gira in `nightly.yml` senza
  `continue-on-error` e rende 1 sui sopravvissuti NUOVI.
- Chiave della linea di base: `modulo::funzione#N  prima -> dopo`, **senza numero di
  riga** (un commento spostava tutte le voci sotto di sé e la notturna arrossiva su
  codice intatto). La sposta, ed è voluto, solo modificare la funzione che contiene il
  mutante. Quattro test difendono la forma (uno è un controllo negativo che fissa
  l'instabilità della forma vecchia); ogni voce di linea di base ed EQUIVALENTE deve
  avere la forma nuova, e ogni EQUIVALENTE deve corrispondere a un mutante che ESISTE
  (una voce orfana non protegge niente e sembra una spiegazione).
- Due mutanti sulla STESSA riga si decidono separatamente (per questo l'ordinale `#N`):
  dichiararne uno equivalente può seppellire un difetto vero nell'altro.
- Le cinque famiglie di sopravvissuto che non sono lacune: (1) il termine `x <= 0` di
  una guardia dove la formula rende comunque 0; (2) i bordi di una curva CONTINUA (non
  si uccidono: si asserisce la continuità); (3) guardie irraggiungibili perché un ramo
  precedente ha già restituito; (4) un `return` difensivo che nessun cammino
  raggiunge; (5) `frozen=True` senza un consumatore. Ogni EQUIVALENTE porta la ragione
  scritta: una lista di sopravvissuti senza spiegazione è indistinguibile da una lista
  di difetti.
- Quando un mutante sopravvive la domanda è **«quale invariante sto dando per
  scontata»**, non «quale test manca»: la sonda trova ACCOPPIAMENTI NON DICHIARATI.
- Si fissano i CONTRATTI, non le TARATURE (finestre, periodi, divisori, miscele):
  fissare una taratura rende rossa ogni ritaratura legittima. Il criterio è «cosa
  succede a chi ritara». Su `pos = (price-lo)/rng if rng > 0 else 0.5` il valore 0,5 è
  taratura; il denominatore protetto e il ripiego a metà scala sono contratto.
- Un elenco di test troppo CORTO in `BERSAGLI` produce falsi sopravvissuti (e un
  conteggio alto si legge come rigore). Un inserimento in `BERSAGLI` si ancora sul nome
  del MODULO, non su una riga che compare in due elenchi. Un numero che sale col
  denominatore non è un peggioramento: `_totale_mutanti` sta accanto al conteggio.
  Prossimo candidato: `confluence_service`.
- **Non lanciarla mentre modifichi l'albero dei test**: verifica la suite verde una
  sola volta all'inizio, poi ogni mutante risulta «ucciso». **Una pipe maschera il
  codice di uscita**: `mutation_probe ... | tail` rende quello di `tail`; leggi
  `${PIPESTATUS[0]}`, o scrivi su file e controlla `$?`. L'output di uno strumento
  letto mentre un altro riscrive i sorgenti (ruff sui file in forma `ast.unparse`)
  non è un risultato.
- Test di mutazione veri di niente: `monkeypatch.setattr(mod, "NOME_SBAGLIATO", x,
  raising=False)` crea un attributo nuovo; un caso di prova deve DISTINGUERE (serve un
  vicino al valore che il ripiego assume).
- Su una costante di sicurezza l'operatore numerico esplora solo la direzione innocua
  (`rounds=12 -> 13`): servono test che fissino un PAVIMENTO (vedi `backend/CLAUDE.md`).
  Un punteggio di mutazione perfetto su `security.py` non direbbe niente sul costo di bcrypt.
- Su `image_provenance` la sonda ha trovato due lacune su righe coperte: il bordo
  esclusivo di una soglia (`>` contro `>=`) e il taglio a dieci caratteri di una data
  con orario. Sono le due cose da asserire per prime in un modulo nuovo.

## Seme del gate e2e (`seed_e2e`)
Storia: docs/lezioni/cancelli-verifica.md § «Un seme SEMINATO», § «Il seme e' parte del cancello».

- Semina 12 titoli, 36 segnali, 2.232 barre e l'utente admin, deterministici e senza
  rete. Nomi LUNGHI e valute non tutte USD di proposito: sono l'input avversariale per
  la compressione dell'identità. Il seme rende il gate RIPETIBILE: una misura che
  dipende da cosa c'è nel database non è una misura.
- Un generatore seminato rende riproducibili i VALORI, non il NUMERO di estrazioni:
  nessun `continue`, `if` o `break` prima della prima estrazione che dipenda da
  qualcosa di esterno (giorno della settimana, filtri, rete). `_giorni_feriali(oggi, N)`
  rende sempre esattamente N feriali.
- Ogni grandezza che la UI legge deriva dal CALENDARIO DEL SEME, non dall'orologio:
  niente `datetime.now()` (ancora a mezzogiorno UTC con `_ancora(oggi)`, lontano dai
  bordi del giorno); `signal_date` si PRENDE dal calendario dei feriali che genera le
  barre; `triggered_at` si conta dal segnale, non da oggi.
- Il backend del gate gira SENZA RETE: il seme semina i filing ed esegue la metà dello
  scan che non scarica (`run_tracked_scan` + contabilità); il job dà un proxy su una
  porta chiusa e `SCAN_STARTUP_STALE_HOURS=0` esplicito (altrimenti
  `_catch_up_scan_on_boot` incolla barre vere sulla storia sintetica e
  `_catch_up_institutionals_on_boot` lancia gli scraper 13F). Residuo dichiarato:
  `app/core/public_http.py` usa `urllib3`, che ignora i proxy — innocuo finché il seme
  non ha notizie.
- `semina_calendario` mette tre rilasci nella data di OGGI del seme (l'unica sempre
  dentro la griglia del mese visibile): un elenco scritto a mano con date assolute
  (`calendar_macros._MACRO_EVENTS`) è un orologio che scade, e il gate smette di misurare
  senza dirlo.
- `semina_esiti_orizzonti` (FA-202) scrive i casi dello Studio «Dopo un segnale»: 17 alert
  ARCHIVIATI di `trend_pullback` nel passato del seme e le loro righe di `esiti_orizzonti`.
  La guardia di idempotenza è il marcatore nello snapshot, non «la tabella ha righe»: la
  valutazione del seme ne scrive già 28 per i segnali recenti. Gira DOPO `valuta_senza_rete`
  e non tocca `rng`; test in `test_seed_e2e_esiti.py`.
- `test_seed_e2e_deterministico.py` (diciotto test) porta i controlli negativi che
  ricostruiscono la forma vecchia e ne pretendono l'instabilità: non «semplificarli».

## Riparazione delle serie di prezzo
Storia: docs/lezioni/riparazione-dati.md § «Unrepaired splits», § «The detector is deliberately blind», § «Two repair modes», § «Run the scan against PROD», § «EYPT: RESOLVED».

- `ohlcv_service._check_price_basis` vede solo il bordo della finestra di fetch: una
  rottura già DENTRO la storia salvata gli è invisibile per costruzione. Strumenti
  costruiti, **non rifarli**: `ohlcv_service.find_basis_breaks` (rilevatore) e
  `app.scripts.repair_price_basis` (rapporto + riparazione; sola lettura di default,
  `--ticker` per restringere).
- Taratura del rilevatore: `min=3.0`, `tol=0.08`; il **pavimento effettivo è
  3 x (1 - tol) = 2.76**, non 3.0. È **cieco ai 2:1 per scelta** (partire da 1,5 dava 239
  falsi positivi, quasi tutti nel crollo del marzo 2020). Il discriminante di volume
  separa uno split (che conserva il controvalore) da un crollo.
- **Due modi di riparare, e quello sbagliato distrugge dati**: `--apply` cancella la
  serie e la riscarica (giusto SOLO se un download fresco è pulito); `--truncate` toglie
  le barre PRIMA della rottura (quando è la fonte stessa a riprodurla). Prima scarica il
  titolo fresco e rilancia il rilevatore sul download. Non riscalare «a occhio» per il
  rapporto stampato: è un pattern, non un fatto, e un fattore dedotto applicato a dieci
  anni sembra sano ed è sbagliato. Troncare non inventa niente; un titolo che resta
  sotto 200 barre esce da `has_full_data` e si risana da solo.
- Una rottura che SOPRAVVIVE a un download fresco non può essere uno split non
  applicato (yfinance applica gli split dichiarati anche con `auto_adjust=False`). Il
  secondo discriminante è il CONTROVALORE, non le azioni, misurato contro le sedute
  PRIMA della rottura (non tutta la storia). `_source_verdict` lo stampa a ogni corsa di
  sola lettura (`--no-source-check` per saltarlo, una richiesta per rottura): sotto
  `_MIN_REAL_RATIO` (0,20) non dà verdetto automatico; cattura solo la chiamata di rete,
  non l'aritmetica; la data è `date` da Postgres e stringa da SQLite (`_as_date`). Limite
  noto: un crollo vero con controvalore sottile (CAPR, FDA) viene chiamato «dati
  sbagliati, indaga».
- **Si esegue in PRODUZIONE**, non sul DB locale (che è un altro dataset):
  `kubectl exec -n finance-alert finance-alert-finance-alert-0 -- python -m app.scripts.repair_price_basis`.
  Prima di scrivere si salvano le righe: `\copy (...) TO STDOUT` dal pod Postgres verso
  un file locale (il filesystem del pod è in sola lettura). Backup in
  `backend/data/basis-repair-backups/`.
- Barre mai scambiate: `assess_bar_quality` + `app.scripts.repair_bar_quality` (sola
  lettura di default; `--drop-untraded` per danni sparsi, `--truncate-to-clean` per un
  prefisso cattivo). Il marcatore è il volume ZERO, mai la barra piatta (una seduta
  illiquida vera può stampare o==h==l==c). L'obiettivo non è il numero di barre ma che
  ciò che resta sia un record coerente; prima di applicare, verifica che la data di
  taglio cada su un evento societario vero. Le festività locali riempite da yfinance
  (stesso elenco di date per titoli della stessa borsa) NON sono un difetto:
  `--drop-untraded` solo quando qualcosa a valle legge male un prezzo riportato.
- **Ogni rebase lascia gli ALERT sulla base vecchia**: `ohlcv_service.find_alerts_off_basis`
  li trova, `repair_price_basis` li stampa a ogni corsa (anche con «nessuna
  discontinuità»), `_rebase_full_history` avverte nel log. Confronto sulla finestra e
  non sulla barra del segnale; banda = quella dell'ingest (`_BASIS_RATIO_*`). **Non si
  correggono**: lo snapshot ha livelli propri sulla stessa base, il fattore sarebbe
  NOSTRO, e gli esiti li riallinea `riallinea_esiti` (FA-164).

## Catalogo e universo
Storia: docs/lezioni/riparazione-dati.md § «Universe pruned», § «Dot-ticker fix», § «Catalog ticker rows».

- L'universo è di circa mille titoli; il metodo della potatura del 2026-06-18 (pool
  ritagliabile, composito pesato sulla liquidità, cancellazioni a cascata) è
  riproducibile dalla storia.
- Il `ticker` è il simbolo che si passa a yfinance: trattino, non punto (`BRK-B`,
  `BF-B`, `BT-A.L`; Londra vuole anche il suffisso `.L`). `has_full_data` vuole almeno
  200 barre: un titolo quotato da poco sotto quella soglia è normale.
- Se ricompaiono duplicati `(ticker, exchange)`: la migrazione difensiva di dedup mai
  fusa (`128c69e4701a_dedup_stock_rows`) è descritta nella storia.
