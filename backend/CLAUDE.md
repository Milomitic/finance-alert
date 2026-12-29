# Backend — regole operative

Si carica quando leggi un file sotto `backend/`. Sono regole condensate: il perché
completo sta nella storia citata in ogni gruppo (`docs/lezioni/`, non si carica da
sola).

## Indice: regole che vivono in altri CLAUDE.md
Claude Code carica un `CLAUDE.md` di cartella solo leggendo un file di QUELLA
cartella: per i file qui sotto le regole giuste non arrivano da sole. **Leggile
prima di modificarli.**

- **Motore dei segnali → `backend/app/signals/CLAUDE.md`**: `app/signals/**`,
  `app/indicators/**`, `app/ml/**`, `app/stats/**`, `app/data/signal_calibration.json`,
  `backend/scripts/studio_taratura/`; in `app/services/` i servizi `signal_*`,
  `score_*` (pacchetto `score_service/`), `technical_*`, `plan_*`, `setup_*`,
  `scan_*`, `alert_service`, `detector_performance_service`, `confluence_service`,
  `esiti_orizzonti_service`, `contesto_mercato_service`, `rischio_posizioni_service`,
  `allarmi_posizioni_service`, `archivio_non_prezzo_service`, `uscite_ombra_service`,
  `replay_segnali_service`;
  `app/api/alerts.py`, `app/api/scores.py`, `app/schemas/alert.py`,
  `app/models/{alert,signal_outcome,signal_candidate,esito_orizzonte,plan_outcome}.py`,
  `app/core/provenance.py`, `app/scheduler/`;
  in `app/scripts/` gli studi (`*_outcomes`, `conditional_screen_*`,
  `score_ic_backtest`, `fit_signal_calibration`, `backfill_*`, `rapporto_*`).
- **Riparazione dati, mutazione, codice morto, seme e2e → `backend/app/scripts/CLAUDE.md`**:
  `app/scripts/` e, in `app/services/ohlcv_service.py`, `_check_price_basis`,
  `find_basis_breaks`, `assess_bar_quality`, `find_alerts_off_basis`.
- **Server MCP in sola lettura**: `app/api/deps.py::_utente_da_token` accetta
  `Authorization: Bearer` solo su GET/HEAD e risponde 403 al resto, anche col token
  giusto. Non va allargato (regole in `mcp/CLAUDE.md`, che chi modifica `deps.py` non carica).
- Frontend servito da `main.py` (`frontend/dist`) e tipi generati: `frontend/CLAUDE.md`.

## Backend locale: riavvio di uvicorn
Storia: docs/lezioni/backend.md § «Backend restart», § «Watch out: orphaned uvicorn workers», § «`git pull` does NOT trigger».

- Vale quando in questa sessione un uvicorn locale serve l'app su `:8000`. Dopo una
  modifica a `backend/app/**` va riavviato subito: `--reload` (watchfiles) su
  Windows perde eventi — `git pull`, `git checkout`, un editor che salva con
  temp+rename — e il worker serve in silenzio il bytecode vecchio. Per il backend
  non esiste un F5: una ricarica persa diventa ore a inseguire un fantasma.
- Sequenza canonica:
  ```bash
  netstat -ano | findstr :8000 | findstr LISTENING        # PID
  taskkill //PID <PID> //F
  cd backend && ./.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000   # run_in_background
  until curl -sf http://127.0.0.1:8000/api/health 2>/dev/null | grep -q "ok"; do sleep 1; done
  ```
- La notifica «Background command failed» col task-id **VECCHIO** che arriva dopo
  10-30 s è l'ack del kill: ignorala. Non leggerla come errore d'avvio del nuovo,
  non «correggerla», non riavviare di nuovo, non scusarti. Conta solo l'health.
- Worker orfani di `--reload`: uccidere il reloader lascia vivo il figlio
  (`spawn_main`), che tiene la porta e serve codice vecchio (`netstat` mostra 2-3
  LISTENING; `tasklist` non trova più il PID). Trovali con
  `wmic process where "Name='python.exe'" get ProcessId,ParentProcessId,CommandLine`
  (righe `spawn_main(parent_pid=<reloader morto>, ...)`) e uccidili per `ProcessId`.
  Sano = UNA sola riga LISTENING su 8000.
- Dopo un pull: se il worker è più vecchio del file, la ricarica è saltata —
  `stat -c '%y' backend/app/services/<file>.py` contro
  `wmic process where "Name='python.exe'" get ProcessId,CreationDate,CommandLine`,
  poi sequenza canonica. TestClient in-process verde + risposta vecchia da uvicorn =
  il codice è giusto, uvicorn non lo sta eseguendo.

## Database e migrazioni
Storia: docs/lezioni/backend.md § «Database migrations (alembic)», § «`env.py` IGNORA», § «SQLite ignora `VARCHAR(n)`», § «Le migrazioni non giravano MAI su Postgres», § «Iterare su Postgres».

- **La produzione è Postgres; i test e lo sviluppo locale girano su SQLite**
  (`backend/data/app.db`). Le migrazioni devono girare su entrambi: per cambiare
  colonne si usa `op.batch_alter_table(...)` (SQLite non ha `ALTER COLUMN`).
- File in `backend/alembic/versions/`. Genera con
  `./.venv/Scripts/alembic.exe revision -m "<name>"` (il file nasce vuoto: scrivi a
  mano `upgrade()` e `downgrade()`), applica con `./.venv/Scripts/alembic.exe upgrade head`.
- `alembic/env.py` impone `settings.database_url` incondizionatamente (e
  `alembic.ini` lascia `sqlalchemy.url` vuota di proposito: un solo proprietario).
  Per migrare un ALTRO database cambia `settings.database_url` (nei test
  `monkeypatch.setattr(settings, "database_url", url)`): l'url passato a `Config`
  viene ignorato. E asserisci sul RISULTATO (l'indice parziale esiste, con la sua
  `WHERE`), non sull'assenza di eccezioni: il test sbagliato passava senza toccare
  Postgres.
- Su Postgres una DDL fallita ABORTA la transazione: niente `try/except` attorno a
  una `DROP CONSTRAINT` che può mancare, si controlla l'esistenza con l'inspector.
  Si prova anche il `downgrade`; quando lo schema di arrivo non può contenere i dati,
  il downgrade sceglie di perdere righe e lo DICHIARA con un conteggio (un ripristino
  che cancella in silenzio è peggio di uno che rifiuta).
- **SQLite ignora `VARCHAR(n)`**: una costante nuova scritta in una colonna a
  lunghezza fissa va confrontata con la lunghezza — forma:
  `tests/test_setup_tone_entra_nella_colonna.py`, che importa le COSTANTI (non copie)
  e legge `Model.__table__.c[col].type.length`. La fixture `db`
  (`conftest.enforce_varchar_lengths`) crea trigger che fanno rispettare ogni
  `String(n)` anche su SQLite, sorvegliati da `tests/test_varchar_rispettato_in_sqlite.py`;
  un engine creato a mano in un test non li ha. (Guasto reale: il tono
  `undetermined` in una `String(8)` ha fermato le scansioni per ~19 ore con migliaia
  di test verdi.)
- **Postgres mette i NULL PER PRIMI in un ordinamento `DESC`**: per «il più recente»
  su una colonna nullable si usa `MAX(...)` con `IS NOT NULL` (proprietario:
  `last_successful_completed_at` in `app/models/scan_run.py`), oppure `nulls_last()`
  o un filtro esplicito se serve la riga intera; mai `ORDER BY ... DESC LIMIT 1`. Un
  test su SQLite non vede la differenza: il test vero sta nella corsia Postgres ed
  esegue la forma sbagliata pretendendo che sbagli. In JSONB, `count(x::jsonb->'campo')`
  conta anche i null JSON: si usa `->>`.
- In un `except` che segue un errore del database, **niente letture dell'ORM prima
  del rollback** (`run.id` su una sessione abortita solleva `PendingRollbackError` e
  la riga resta `running`): gli id si catturano a sessione sana.
- Contare le esecuzioni di un job contro il suo calendario (`scan_runs` per giorno) è
  un controllo di cinque secondi: ha trovato undici scansioni fallite di fila e un
  numero di scansioni dieci volte il calendario.
- Corsia Postgres senza Docker: un ramo di prova con un workflow ridotto (il solo
  servizio `postgres:16` e il file di test, `on: push` sul ramo) gira in circa un
  minuto (es. `test_la_catena_INTERA_arriva_in_fondo_da_vuoto_su_POSTGRES`). Cancella
  il ramo alla fine. Una catena rossa si ferma al PRIMO difetto: il controllo
  negativo va fatto per ogni correzione separatamente.

## Orari, thread d'avvio, test Python
Storia: docs/lezioni/backend.md § «BackgroundScheduler(timezone=...)», § «Un thread lanciato dall'avvio»; docs/lezioni/frontend.md § «Una funzione SOSTITUITA ovunque», § «Un test puo' essere FALSO DI TUTTO»; docs/lezioni/comuni.md § «La forma della pipeline».

- `BackgroundScheduler(timezone="Europe/Rome")` NON vale per un `CronTrigger(...)`
  costruito a mano, che prende il fuso della MACCHINA (nel pod `Etc/UTC`: ogni job
  girava due ore dopo l'orario scritto). Si usa `_cron()` in `app/scheduler/__init__.py`,
  che passa il fuso. Un test sul fuso deve SIMULARE una macchina UTC (monkeypatch di
  `apscheduler.triggers.cron.get_localzone`): su una macchina a Roma passa col
  difetto dentro. In produzione `kubectl exec ... -- date` dice `UTC` e
  `scan_runs.started_at` è l'orario reale di partenza.
- `archivia_opzioni` gira nei feriali alle 20:00 di Roma, cioè DENTRO la seduta USA: fuori
  seduta bid e ask valgono zero e la volatilità implicita è solo un residuo del calcolo.
  Un test su un anno intero fissa l'orario (Roma e New York cambiano ora in giorni diversi).
- La macchina di sviluppo nasconde proprio ciò che la produzione ha di diverso
  (dialetto, fuso): un test che lo tocca va eseguito nelle condizioni della produzione.
- Ogni lavoro d'avvio lanciato in un thread (es. `settori-boot-warm`) va **spento
  sotto `PYTEST_CURRENT_TEST`**, come gli altri in `main.py`, e il suo corpo
  esercitato da un test che esegue il thread sul posto (`test_riscaldamento_avvio.py`):
  spegnerlo e basta fa scattare, giustamente, il cancello del codice mai eseguito.
  Sintomo: `Fatal Python error: Segmentation fault` dentro SQLite in un test estraneo
  (il thread sopravvive e usa la `SessionLocal` che il test successivo ha sostituito).
- Una funzione sostituita (`monkeypatch.setattr`, `patch`) in TUTTI i test non è
  verificata da nessuno, e la sua copertura sfarfalla con l'ora. **Il tempo si
  INIETTA** dove la firma lo permette (`_is_premarket(ticker, now_utc)`); altrimenti
  si asserisce una proprietà vera a QUALUNQUE ora invece di congelare l'orologio. Si
  fissa il comportamento VERO (in `_exchange_region` un suffisso ignoto cade su `"US"`),
  non quello che sembra ragionevole.
- `monkeypatch.setattr(mod, "NOME", x, raising=False)` con un nome sbagliato CREA un
  attributo nuovo invece di sostituire quello vero: `raising=False` spegne l'unico
  controllo sul nome.
- Una proprietà sull'IMPORT («questo modulo non tira dentro SQLAlchemy») si misura
  in un processo nuovo (`subprocess.run([sys.executable, "-c", ...])`) o sulla
  sorgente: dentro pytest `sqlalchemy` è già caricato dal conftest. Verifica inversa:
  rimetti la dipendenza su una copia e pretendi il rosso.
- yfinance si sostituisce sulla CLASSE (`"yfinance.data.YfData.cache_get"`), mai su
  `t._data`: e' un oggetto solo per tutto il processo, e il ripristino di pytest ci lascia
  una copia del metodo che copre le sostituzioni dei test dopo. Verde da soli, rosso in CI
  (FA-217): prima del push la suite si prova con `-n 8`, non divisa a mano.
- Con `-n auto` (pytest-xdist, come in CI) un test che conta su ciò che un ALTRO
  test ha fatto nello stesso processo diventa una lotteria (il censimento degli
  istogrammi saltava in silenzio un tetto): confronta i SALTATI, non solo i superati.
- `app/core/security.py`: `verify_password` rende False su un hash MALFORMATO
  (`ValueError` di `checkpw`); username valido =
  `isinstance(username, str) and 0 < len(username) <= 64`; la durata delle sessioni si
  asserisce come `24 * 60 * 60`, non copiando `86400` (sarebbe una tautologia). Due
  test fissano un PAVIMENTO su `rounds=12` di bcrypt e su `token_urlsafe(16)`: la
  sonda di mutazione incrementa soltanto e non può vedere un indebolimento.
- `uv.lock`: `uv remove` non è l'inverso di `uv add` e un comando `uv` ha già
  aggiornato pacchetti non chiesti (`click`): backup del lock prima, diff dopo.
  Advisory su un transitivo senza vincolo in `pyproject`:
  `uv lock --upgrade-package <nome>` (diff di tre righe: versione, sdist, wheel) e
  verifica col venv sincronizzato (`uv sync`: `anyio` sta sotto `TestClient`).

## Errori upstream tipizzati (`app/core/errors.py`)
Storia: docs/lezioni/backend.md § «Typed upstream error hierarchy», § «Only FIVE services».

- `UpstreamError(message, *, source, op)` con tre sottoclassi: `UpstreamTimeout`
  (ritentabile), `RateLimitError` (429, ritentabile con backoff), `UpstreamUnavailable`
  (5xx o corpo malformato, NON ritentabile).
- **Le sollevano solo**: `stock_fundamentals_service` (via `_normalize_yf_error`), i
  quattro servizi notizie (`stock_news_service`, `finnhub_news_service`,
  `marketaux_news_service`, `yahoo_rss_news_service`) e i servizi eToro
  (`etoro_client`, `etoro_portafoglio_service`, `etoro_watchlist_service`). **Prima di
  scrivere un `except UpstreamError`, verifica che il chiamato sia in elenco.**
- Le due fetch più grandi NON le sollevano, per scelta (un titolo guasto non deve
  fermare un lotto da mille): `ohlcv_service.fetch_and_upsert` cattura per titolo
  (`logger.exception` + `result.failed_tickers`/`stocks_failed`),
  `live_quote_service.get_quote` mette `q.error` sulla quote e `market_state="STALE"`
  per un ripristino L2. Un handler irraggiungibile costa in credenze: fa cercare nei
  log righe `[scan] upstream ...` che non esistono.
- Nuova fetch esterna: avvolgi le chiamate di rete perché sollevino il tipo giusto
  (modello: `_normalize_yf_error`), applica
  `@with_backoff(retries=N, base_delay=..., max_delay=..., on=(UpstreamTimeout, RateLimitError))`
  da `app/services/_retry.py` (mai `UpstreamUnavailable` in `on=`: si sprecherebbero
  tentativi), e nei router cattura `UpstreamError` con
  `logger.warning(f"upstream {e.source}.{e.op} failed: {e}")` dando un ripiego o un
  503 — mai un 500. `except Exception` solo come ultima difesa.

## Cache a due livelli (`fetch_cache`)
Storia: docs/lezioni/backend.md § «Two-tier cache».

- Fondamentali e notizie: L1 dict in processo (`_CACHE`) + L2 tabella `fetch_cache`
  (una riga per `(ticker, kind)`, payload JSON), idratata in L1 all'avvio (`lifespan`).
  Flusso: L1 fresca → L2 fresca (idrata L1) → upstream (UPSERT L2 + L1). **Non
  scavalcare L2.** Chi legge `_CACHE` direttamente (es. `calendar_service`) lo
  documenta e, se gli serve una lettura immediata dopo l'avvio, chiama
  `hydrate_l1_from_db()`.
- `clear_cache()` pulisce ENTRAMBI i livelli, righe persistite comprese (in
  produzione cancella la cache): per simulare un riavvio in un test usa `_CACHE.clear()`.
- **Mai persistere le risposte d'errore**: un guasto transitorio avvelenerebbe la
  cache per 24 ore attraverso i riavvii.
- Per rinnovare schede gia' in cache non si alza `_FUNDAMENTALS_SCHEMA_VERSION` (l'intero
  universo si riscaricherebbe in un colpo): si fa come `completa_bilanci`, un lotto per
  volta dentro il processo dell'app. Uno script nel pod scriverebbe L2, e l'app
  continuerebbe a servire la sua L1. yfinance rende tabelle vuote al posto degli errori:
  si INNESTA il solo pezzo che manca (`innesta_bilanci`), non si rilegge la scheda intera,
  e chi ha gia' i ricavi riceve le sole valute.
- yfinance tiene in memoria fino a mezzanotte UTC le risposte ai bilanci, anche vuote
  (`YfData.cache_get`): una sonda la svuota prima di leggere.
- `live_quote_service` HA un L2 (`live_quote_l2`, `kind="live_quote"`): una quote
  arrivava a 43-50 s sotto il rate limit di Yahoo. È un PAVIMENTO, mai la fonte di
  verità: si legge solo quando il percorso vivo non può rispondere ORA (breaker
  aperto, scadenza superata, cache fredda dopo un riavvio); le quote ripristinate
  portano `market_state="STALE"` e non si presentano mai come vive; le scritture sono a
  lotti (`flush_l2()` a fine passata dello sweep, niente commit per quote); gli
  errori non si persistono. `get_quotes_batch` prende `deadline_seconds` (6 s per i
  chiamanti utente, `None` per lo sweep).

## Metriche e latenza
Storia: docs/lezioni/backend.md § «Endpoint latency», § «`increase()` perde la prima raffica», § «Leggere metriche IN-PROCESS».

- `http_request_duration_seconds` (l'unica serie con l'etichetta `handler`) ha i
  bucket `(0.1, 0.5, 1, 2.5, 5, 10, 30, 60)`, fissati da `tests/test_latency_buckets.py`.
  Un quantile uguale all'ultimo bordo finito è un TETTO, non una latenza; le medie si
  leggono da `sum/count`. `http_request_duration_highr_seconds` ha bucket fini ma
  NESSUN `handler`: dice che l'app è lenta, mai quale rotta.
- Letture corrette che sembrano allarmanti: gli handler SSE durano quanto la
  connessione; `/api/health` è quasi tutto il traffico (sonda di liveness). I
  percorsi lenti sono quelli delle QUOTE (upstream Yahoo), non le sessioni SQL.
- `increase()` e `rate()` perdono la prima raffica di ogni vita del pod (la serie di
  una rotta nasce alla prima richiesta; ogni rilascio riavvia il pod; una pagina fa
  tutte le richieste all'apertura), e sbagliano in modo ottimista: le richieste perse
  sono quelle a cache fredde. Metodo: `backend/scripts/latenza_per_vita.py` (ogni vita
  da zero via `process_start_time_seconds`, somma le serie di stato, riporta le
  RAFFICHE accanto alle richieste; uso nel docstring, si passa da stdin al pod).
  Errori già fatti scrivendolo: sovrascrivere invece di SOMMARE le serie di stato, e
  contare una vita iniziata prima della finestra dal suo primo campione.
- I contatori in memoria (`data_source_metrics` e simili) vivono nel worker uvicorn:
  `kubectl exec ... python -` avvia un processo NUOVO che riporta ogni fonte `idle`
  (non c'è nemmeno un hydrate). Si interroga il worker vivo via HTTP dall'interno del
  pod: `curl` non è nell'immagine, e senza l'header `Host` la risposta è un 400 muto
  (il middleware valida l'host su ogni rotta tranne `/api/health` e `/metrics`).
  ```python
  # kubectl exec -i -n finance-alert finance-alert-finance-alert-0 -- python -
  import json, urllib.request
  from app.core.security import create_session_token
  from app.core.config import settings
  tok  = f"{settings.session_cookie_name}={create_session_token(settings.admin_username)}"
  host = settings.allowed_hosts.split(",")[0].strip()          # indispensabile
  req  = urllib.request.Request("http://127.0.0.1:8000/api/platform/health",
                                headers={"Cookie": tok, "Host": host})
  d = json.load(urllib.request.urlopen(req, timeout=60))
  ```
- Le query lunghe su Loki e la sua configurazione: `infra/CLAUDE.md`.

## Calendario macro e consenso
Storia: docs/lezioni/backend.md § «Il consenso macro», § «I previsti PASSATI».

- Il previsto di Forexfactory è nell'unità del SUO evento («CPI m/m» = variazione
  mensile in %, NFP = «212K»); `prev_value`/`prior_value` sono LIVELLI FRED.
  `calendar_service.valori_nel_consenso` porta attuale, previsto e precedente
  nell'unità del consenso.
- La serie FRED abbinata a un evento non è per forza la misura del consenso, anche
  col nome giusto (CPI sì; PPI e vendite al dettaglio no): si usa accanto al consenso
  SOLO se la sua ultima variazione coincide col `previous` della fonte entro
  l'arrotondamento, verificato sui dati.
- I previsti passati vengono da Nasdaq (`app.scripts.backfill_consenso_macro`,
  `api.nasdaq.com/api/calendar/economicevents?date=...`, User-Agent da browser, ~5 s a
  richiesta dal pod). **La fonte data ogni evento al giorno DOPO**:
  `eventi_del_giorno(g)` chiede g + 1. Una fonte di date nuova si verifica su un
  rilascio noto prima di riempire la storia.
- Il CPI compare due volte come «CPI» (mese e anno), in ordine variabile e senza un
  campo che le distingua: `nasdaq_consensus.assegna` le riconosce contro le variazioni
  FRED. Il colore di una variazione è il suo ESITO contro la stima della sua misura
  (`macro_consenso_service.esiti`), mai il segno.

## Denaro, valute, catalogo, notifiche
Storia: docs/lezioni/frontend.md § «Money on screen», § «`Stock.currency` had six stale», § «`stock.market_cap` is in the LISTING currency»; docs/lezioni/riparazione-dati.md § «Catalog ticker rows»; docs/lezioni/infrastruttura.md § «Telegram».

- `currency_units.major_unit_currency` possiede la regola dell'ETICHETTA (idempotente,
  sicura su ogni percorso di visualizzazione); `scale_minor_to_major` quella del
  VALORE (una volta sola, all'ingest). Non sono intercambiabili: eseguire la seconda
  due volte è il bug ×100 al contrario. `seed_service` normalizza al confine (come
  `canonical_country`), altrimenti il prossimo import CSV disfa la riparazione.
- **yfinance ≥ 1.9 (FA-214)**: `fast_info.market_cap` di Londra arriva gia' in sterline,
  il PREZZO ancora in pence. Nessuna divisione in `market_cap_service`.
  `fast_info` si legge solo da `app/services/yf_fast_info.py` (deprecato, un avviso a
  ogni titolo); gli EPS trimestrali con `get_earnings_dates(limit=25)`, non con la
  proprieta' `earnings_dates` (12 righe).
- I ricavi di bilancio sono UNA serie intera, «Total Revenue» o «Operating Revenue»
  (`_riga_ricavi`): mai una per anno, le due definizioni differiscono.
- I titoli `.L` hanno `ohlcv_in_pounds = true` e i numeri sono già in sterline: prima
  di «correggere» un bug dei pence, confronta col range dei titoli già etichettati GBP.
- `fx_service`: una valuta irrisolvibile è SCONOSCIUTA e il chiamante non mostra niente.
- Ogni soglia o ordinamento su una capitalizzazione passa da `to_usd`:
  `stock.market_cap` è nella valuta di quotazione (lo screener ordina e filtra su
  `stock_service.market_cap_usd_expr`; `risk.py` contava come mega-cap stabili titoli
  che non lo erano).
- Conti, EPS delle trimestrali e stime di ricavo hanno ciascuno la valuta che DICHIARA
  Yahoo: `stock_fundamentals_service.valute_scheda` (FA-217). Non si deduce dai numeri e
  non e' quella di quotazione; `financial_currency` vale per i totali a dodici mesi di
  `micro` e per il ricavo PUBBLICATO di una trimestrale, che viene da Finnhub (VALE: conti
  in dollari, pubblicato in reais). Due cifre in valute diverse non si confrontano;
  ignota = cifra nuda. Una stima di ricavo a 0 e' una stima che manca.
- **`micro` ha tre valute** (FA-218, misurate): totali, Revenue/share e Cash/share in
  `financial_currency`; capitalizzazione, dividendo, Book Value, EPS TTM e atteso in quella
  di quotazione; `eps_current_year` in quella delle stime (`valute_scheda().eps`). Per i 111
  titoli con conti e quotazione diversi EV, P/S, EV/EBITDA ed EV/Revenue di Yahoo mescolano
  le due e non hanno valuta; a Londra `price_eps_current_year` e' in pence. Allo schermo va
  `micro_da_mostrare`; il punteggio legge `f.micro` grezzo, e cambiarlo sposta i voti.
  La quotazione e' quella che dichiara Yahoo (`valute_scheda().quotazione`), non
  `stock.currency`, che nasce dall'indice: un titolo di Londra che quota in dollari entra
  come GBP (CPG.L, IHG.L e MTLN.L, corretti da FA-220). Un ingresso nuovo va controllato.
- I target dei SINGOLI analisti (`analyst_actions`) sono in dollari per ogni titolo: Yahoo
  rende le righe della quotazione americana, e dalle notizie si leggono solo «$» e «US$». Il
  consenso (`price_target`) e' nella valuta di quotazione, gia' in sterline per Londra. Un
  prezzo si confronta coi primi in dollari, partendo da `valuta_quotazione(ticker, ...)`.
- Una rotta converte coi cambi in memoria (`cached_rates`, `to_usd_cached`), mai con
  `rate_for`/`to_usd`, che a cache fredda aspettano Yahoo. Una valuta che non e' di
  quotazione (BRL, CNY, TWD) la scalda solo `riscalda_dettagli`.
- Letture del catalogo per ticker:
  `select(Stock).where(Stock.ticker == ticker).limit(1)` + `.scalars().first()`, non
  `scalar_one_or_none()`. I duplicati sono risolti e vietati da
  `UniqueConstraint("ticker", "exchange")`, ma la forma difensiva resta.
- Telegram dell'app (`notifier_service._send_telegram`): digest alle 08:00
  (`digest_hour`), push per segnale se `telegram_push_per_signal`, avvisi di salute
  (`telegram_notify_health`, al massimo uno per stato ogni 6 h). Il bot è condiviso con
  Alertmanager: rotazione e spegnimento in `infra/CLAUDE.md`.

## Script e dati
Storia: docs/lezioni/motore.md § «Run scripts from `backend/`», § «One-off scan»; docs/lezioni/riparazione-dati.md § «Run the scan against PROD».

- Gli script si lanciano da `backend/`: nella radice del repo c'è un `data/app.db`
  vuoto (4 KB, zero tabelle) e l'URL SQLite è relativo, quindi da lì si interroga il
  nulla senza errori (zeri, liste vuote, `no such table: stocks`). Risultati
  sospettamente vuoti → controlla `pwd` prima dell'SQL.
- Scansione o ricalcolo una tantum sul DB locale: ferma prima uvicorn (unico scrittore
  SQLite, evita «database is locked»), lancia con
  `cd backend && PYTHONPATH=. ./.venv/Scripts/python.exe <script>`, poi riavvia e
  verifica `/api/health`. `scan_universe` usa le OHLCV salvate (veloce, senza rete) e
  scatena solo i segnali, NON ricalcola il composito; lo fa `recompute_all`
  (fondamentali dalla cache L2, qualche minuto per ~1000 titoli).
- Il DB locale non è un campione della produzione: le passate di sola lettura sui dati
  si eseguono nel pod (comandi nella radice, «Produzione in breve»).
