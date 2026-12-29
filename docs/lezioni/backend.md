# Lezioni — Backend: storia completa

> **Storia, non regole operative.** Qui sono spostate parola per parola le
> sezioni che il `CLAUDE.md` della radice conteneva fino al 2026-12-21, prima
> della divisione per area. Il file **non si carica in automatico**.
> Le regole condensate stanno in: backend/CLAUDE.md (e infra/CLAUDE.md per Loki, frontend/CLAUDE.md per Vite e dist); rimandano qui per titolo
> di sezione. Si legge quando serve il perche' per intero: misure, incidenti,
> controprove. **Dove questa storia e un file condensato divergono, vale il file
> condensato**: i dati superati sono corretti la', non qui.
> Mappa sezione per sezione: `docs/lezioni/MAPPA.md`.

---

## ⚠️ Backend restart: ignore the OLD task's "failed" notification

**The most common time-waster.** Every backend restart produces a misleading
"Background command failed" notification. Internalize once and stop chasing it.

### What happens
1. I `taskkill //PID <old> //F` to kill the previous uvicorn
2. I start a fresh uvicorn with `run_in_background: true` (new task id)
3. ~10–30s later a notification arrives:
   ```
   <task-id>OLD_ID</task-id>
   <status>failed</status>
   <summary>Background command "Restart backend" failed with exit code 1</summary>
   ```

### What it actually means
The notification's `task-id` is the **OLD** task — the one whose process I just
killed. Uvicorn exiting because of `taskkill /F` returns a non-zero exit code,
so the background-task wrapper marks the OLD task "failed". This is the kill
ack, not a problem with the NEW backend.

### What to do
**Ignore the notification.** Verify the new backend is up via:
```bash
until curl -sf http://127.0.0.1:8000/api/health 2>nul | grep -q "ok"; do sleep 1; done
```
If health returns OK, everything is fine. The kill-and-restart sequence is
working as intended.

### What NOT to do
- Don't read the failure output as if it's the new backend's startup error
- Don't try to "fix" it
- Don't restart again on the assumption that the start failed
- Don't apologize to the user about the failure — it's expected

### Canonical restart sequence
```
1. netstat -ano | findstr :8000 | findstr LISTENING   # get PID
2. taskkill //PID <PID> //F                            # ignore old-task fail
3. uvicorn ... (run_in_background: true)               # new task
4. curl /api/health until 200                          # confirm new task up
```

### Watch out: orphaned uvicorn workers (the "fix doesn't work" trap)

`uvicorn --reload` forks two processes: the *reloader* (parent, listed
by `tasklist`) and the *worker* (child, spawned via
`multiprocessing.spawn`). Killing only the reloader's PID leaves the
worker alive on Windows — it keeps the listening socket bound and
serves requests with **stale code**. Symptoms:
- You fix a bug, restart backend, request still returns the pre-fix
  500 / wrong response.
- `netstat -ano | findstr :8000` shows 2-3 LISTENING entries (Windows
  allows multiple binders via `SO_REUSEADDR`).
- `tasklist | findstr <old-pid>` says the PID doesn't exist (it's the
  dead reloader).
- TestClient via Python (in-process) works fine — proves the fixed
  code is correct, but uvicorn isn't running it.

If you suspect this, find orphan workers via:
```bash
wmic process where "Name='python.exe'" get ProcessId,ParentProcessId,CommandLine
```
The orphans look like `python.exe -c "from multiprocessing.spawn import
spawn_main; spawn_main(parent_pid=<dead-reloader-pid>, ...)"`. Kill
each by its `ProcessId` (the worker's, not the parent's).

Then re-verify with `netstat`: a healthy state has exactly ONE LISTENING
entry on 8000.

### `git pull` does NOT trigger `uvicorn --reload` on Windows

`uvicorn --reload` uses `watchfiles` (inotify-equivalent). On Windows
when files are touched by an external process — `git pull`, `git
checkout`, an editor like VSCode swapping the file via temp+rename —
the change events are **frequently missed**. The file mtime updates
on disk but the worker keeps serving the old in-memory bytecode.
Symptom that just bit us: pull lands a fix, browser polls /quote,
flashes the right value once (cached layer), then reverts to the
pre-fix value (worker's stale code).

**Quick check:**
```bash
# File mtime
stat -c '%y' backend/app/services/<file>.py
# Worker creation time
wmic process where "Name='python.exe'" get ProcessId,CreationDate,CommandLine
```
If the worker (the `spawn_main` row) is OLDER than the file, the
auto-reload missed the event. Solution: run the canonical restart
sequence above. Do NOT trust `--reload` after a pull — it's not free
to verify and the failure is silent.

### Agent operating rule: restart backend always, frontend only if stale after F5

**The asymmetry is real.** Both `uvicorn --reload` (watchfiles) and Vite
(chokidar) can drop file-change events on Windows — but the failure
modes are nothing alike:

| | Detection on miss | Recovery |
|---|---|---|
| Vite | User notices stale page | **F5 → fresh bundle from disk, free** |
| uvicorn | API still returns stale data, user thinks "fix didn't work" | None — module bytecode is in worker memory, MUST kill the worker |

So the agent's restart discipline is asymmetric:

1. **Backend Python edit (`backend/app/**`)** — ALWAYS restart uvicorn
   with the canonical kill-tree + spawn sequence above, immediately
   after the edit. There is no F5 for the backend; a missed reload
   means hours of debugging a phantom.

2. **Frontend file edit (`frontend/src/**`, `vite.config.ts`, etc.)** —
   trust Vite HMR by default. If the user reports the change not
   showing AFTER an F5, then restart Vite (port 5173). HMR + F5
   covers ~99% of cases; the explicit restart is the rare fallback.

Backend restart sequence (already documented above; applies verbatim
to in-session Edit tool changes, not just `git pull`).

Frontend restart sequence (only when F5 doesn't cut it):
```bash
netstat -ano | findstr :5173 | findstr LISTENING
taskkill //PID <PID> //T //F
cd frontend && npm run dev   # run_in_background: true
# Vite prints "Local: http://localhost:5173" + binds to ::1 (IPv6)
# Smoke-test via http://localhost:5173/ NOT http://127.0.0.1:5173/
```

Why this rule is conservative on the backend, relaxed on the frontend:
restart cost is the same ~1-3s either way, but the COST OF NOT RESTARTING
is asymmetric — silent stale-code on backend, visible-stale-page on
frontend (user notices instantly, F5s, problem solved).

### ⚠️ FastAPI serves a pre-built frontend bundle on :8000 — rebuild after every FE commit

`backend/app/main.py` mounts `frontend/dist/` and serves it as the SPA shell
when present. So the same app exists at TWO URLs simultaneously:

| URL | Source | Picks up source edits? | When the user reports "non funziona" |
|---|---|---|---|
| http://localhost:**5173**/ | Vite dev server (`npm run dev`) | ✅ via HMR | F5 |
| http://localhost:**8000**/ | FastAPI serving `frontend/dist/` static files | ❌ NEVER — needs `npm run build` | **REBUILD DIST FIRST**, then hard-reload |

**The user defaults to testing on :8000 in this repo.** Two losses on this in
recent sessions (recompute button + scan-toast sub-phases): edits land,
backend reloads, agent says "F5 to see it", user says "still old". Root
cause every time: dist wasn't rebuilt.

#### Post-commit hygiene checklist (run after EVERY commit that touches `frontend/`)

Treat this as a hard pre-condition for telling the user "ready". Skip it →
the user wastes a round-trip telling you the page is still old.

```bash
# 1. Did this commit touch any frontend source?
git diff --name-only HEAD~1 HEAD | grep -qE '^frontend/(src|public|index\.html|vite\.config|package(-lock)?\.json|tsconfig)' && echo "FE touched — must rebuild" || echo "FE untouched — skip rebuild"

# 2. If touched, compare dist freshness vs the most-recently-edited FE source:
stat -c '%y' frontend/dist/index.html
stat -c '%y' $(git diff --name-only HEAD~1 HEAD | grep '^frontend/src/' | head -1)

# 3. Rebuild if dist is older:
cd frontend && npm run build
# Expected: "✓ built in ~1s" + new index.html + new hashed assets.

# 4. Sanity-check that the new strings actually landed in the bundle. Vite
#    minifies, so grep individual string literals (not full sentences):
grep -c "<distinctive-string-from-your-change>" frontend/dist/assets/index-*.js
# Expect 1+ matches. Zero = the change isn't in the bundle and you have a
# stale build.

# 5. Tell the user to hard-refresh (Ctrl+Shift+R / Cmd+Shift+R), NOT plain F5.
#    Browsers cache hashed assets aggressively; soft reload may keep the old
#    bundle. The hash in the filename changes on each build, so a hard
#    reload always pulls the new one.
```

#### Worktree pitfall: `frontend/node_modules/.bin/` may be broken in a worktree

The git worktree's `node_modules` often has the package directories but
missing `.bin/` symlinks (Windows + worktree edge case). Symptom:

```bash
$ npm run build
> tsc -b && vite build
"tsc" non è riconosciuto come comando interno o esterno...

$ ls node_modules/.bin/
ls: cannot access 'node_modules/.bin/': No such file or directory
```

`tsc` lives at `node_modules/typescript/bin/tsc` — the package is there, just
the .bin shim is missing. Fix: `npm install` from the frontend dir. It's
fast (~10s on warm cache) and only needs to run once per worktree session.

```bash
cd frontend && npm install     # restores .bin/ symlinks
cd frontend && npm run build   # now works
```

#### Why "just run `npm run build`" isn't enough — typical agent failure modes

| Agent shortcut | What goes wrong | Fix |
|---|---|---|
| "Source edited, F5 should work" | User is on :8000 → bundle is from last build → no F5 helps | Always rebuild after FE edits |
| `npm run build` in worktree → tsc not found | `.bin/` broken | `npm install` first |
| Build "succeeds" with TS errors | `npm run build` = `tsc -b && vite build`. tsc errors stop the build entirely | Read the tail; if there are TS errors NOT from your change, they're pre-existing — but a build error from YOUR change must be fixed before declaring done |
| User refreshes with F5, still sees old | Browser cached the hashed asset. Each `npm run build` mints a new hash; the index.html points to the new file, but the F5'd page may have already had the old index in memory | Tell the user "hard reload" (Ctrl+Shift+R) not "F5" |

#### TL;DR rule

Anything touching `frontend/` → **commit → rebuild dist → verify strings are in bundle → THEN tell user to hard-reload**.
Anything touching `backend/app/**` → **commit → restart uvicorn → verify /api/health → THEN tell user**.
Both? Do both.

---

## Endpoint latency: what it actually is, and why it was unreadable (2026-09-09)

The audit's "other slow paths" item guessed at SQL sessions around fundamentals
and repeated ETF sparkline queries. Measuring first gave a different answer,
and the first thing it found was that the measurement was broken.

**Every p95 read exactly 1.000, for nine different handlers.** That is not a
latency. `http_request_duration_seconds` — the only latency series carrying a
`handler` label — shipped with the library's default buckets `(0.1, 0.5, 1)`,
so any quantile above one second falls in `+Inf` and `histogram_quantile`
returns the highest finite edge. It looks like a number and it is a ceiling.

The real figures, from `sum/count` over 24h, which no bucket can distort:

| handler | media |
|---|---|
| /api/stocks/quotes | 4.57 s |
| /api/stocks/{ticker}/multi-tf-kpis | 2.57 s |
| /api/stocks/{ticker}/fundamentals | 2.10 s |
| /api/dashboard/live-assets | 1.68 s |
| /api/stocks/{ticker}/quote | 1.17 s |
| /api/stocks/{ticker}/detail | 0.56 s |

So the slow paths are the QUOTE paths, dominated by the upstream this file
already documents at 43-50s under Yahoo rate limiting — not the SQL sessions
the audit expected. The buckets are now `(0.1, 0.5, 1, 2.5, 5, 10, 30, 60)` and
`tests/test_latency_buckets.py` pins the ceiling.

⚠️ **The sibling metric is a decoy.** `http_request_duration_highr_seconds` has
had fine buckets out to 60s all along, which is why nothing looked wrong at a
glance — but it carries NO handler label, so it can say the app is slow and
never which endpoint. Splitting resolution that way is the helper's design.
Read `..._seconds` for per-endpoint work and `..._highr_seconds` for the whole
app, and never assume the fine buckets you found belong to the series you are
grouping by.

Two readings that are correct and look alarming: the SSE handlers average 432 s
because that is a connection's LIFETIME, not a wait; and `/api/health` is 18k
of the ~20k daily requests because it is the liveness probe.

### ⚠️ `increase()` perde la prima raffica di ogni vita del pod (2026-09-16)

La sesta istanza di «uno strumento risponde pulito e falso», trovata rimisurando
FA-006. `increase(http_request_duration_seconds_count{handler="/api/stocks/quotes"}[8h])`
rispondeva **~0 richieste**; erano 7. La base del giorno prima ne dava **121**;
erano **175**.

**Perche'.** L'instrumentator crea la serie di una rotta alla PRIMA richiesta che
il processo riceve, quindi il primo campione raccolto vale gia' N; `increase()`
misura differenze e non ha uno zero da cui partire, quindi quelle N non esistono.
Qui fa danno piu' che altrove per due ragioni che si sommano: **ogni rilascio
riavvia il pod** (dieci il 16 settembre), e una pagina fa le sue richieste
tutte insieme all'apertura, quindi la prima raffica e' spesso TUTTO il traffico
di una vita. Vale per `rate()`, per ogni pannello e per ogni allarme costruiti
cosi' su una rotta poco usata.

⚠️ **E l'errore non e' neutro:** le richieste perse sono quelle subito dopo un
avvio, cioe' a cache FREDDE e LENTE. La base di FA-006 sembrava migliore del
vero (mediana 5,5 s dichiarata; sui grezzi il 61% oltre 5 s). Le medie della
tabella qui sopra sono state lette nello stesso modo e vanno considerate
ottimiste.

**Il metodo:** `backend/scripts/latenza_per_vita.py`. Legge i campioni grezzi,
conta ogni vita del processo (`process_start_time_seconds`) da zero, somma sulle
serie di stato, e riporta le **raffiche** accanto alle richieste — sette
richieste nello stesso minuto sono UNA pagina aperta, cioe' un'osservazione.
Si passa da stdin al pod, perche' Prometheus e Loki si raggiungono solo nel
cluster; l'uso e' nel docstring.

⚠️ Scrivendolo ho sbagliato due volte nello stesso modo, e vale la pena
saperlo: sovrascrivere invece di SOMMARE le serie di stato, e contare una vita
cominciata prima della finestra dal suo primo campione anche quando la serie e'
nata DENTRO la finestra — che e' di nuovo l'errore di `increase()`. La seconda
bozza diceva 161; il numero giusto e' 175.

### ⚠️ Loki andava in OOM per una cache da 1 GB in un container da 300 MiB (2026-09-26, FA-104)

Contando l'uso delle pagine per l'analisi del 2026-09-26, diciassette
`count_over_time(...[30d])` e un `sum by` su 7 giorni hanno mandato Loki in
**OOMKilled**. Il limite basso era il sintomo. **La causa: Loki 2.6.1 accende
di default una cache FIFO dei chunk in memoria con tetto a 1 GB**, dentro un
container limitato a 300 MiB. Una query su piu' giorni la riempie, e il kernel
uccide il processo molto prima che la cache arrivi al suo tetto. Nessun file
l'aveva mai impostata: si e' vista solo leggendo `/config` dal pod vivo, che
mostra i default. **Alzare il solo limite non sarebbe bastato.**

Ora (`infra/observability/loki-stack.values.yaml`): limite 768Mi, cache dei
chunk a 128MB, `querier.max_concurrent` 4, `max_query_parallelism` 8,
**`max_query_length` 7d1h**. Misurato dopo: un'aggregazione di 6 giorni su
tutti i namespace risponde in 7,6 s con Loki a 158 MiB; la stessa query su 10
giorni torna 400 invece di arrivare a Loki. Trenta giorni restano conservati e
interrogabili una settimana alla volta.

- Per finestre piu' lunghe, o per l'uso delle pagine: il file
  `data/logs/app.log*` dentro il pod (7 giorni di rotazione, `grep` in un
  secondo) o un contatore scritto dall'app (proposta D di
  `docs/analisi-completa-2026-09-26.md`).
- ⚠️ Un processo `kubectl get --raw` ucciso in locale NON ferma la query sul
  nodo: controllare con `pgrep -af "kubectl get --raw"` e fermarla li'.
- ⚠️ **Prima di cambiare un parametro, leggere `/config`** (`kubectl get --raw
  "/api/v1/namespaces/monitoring/services/loki:3100/proxy/config"`): dice i nomi
  VALIDI per questa versione e i default che nessun file dichiara.

**Tre trappole dell'aggiornamento, tutte pagate quel giorno:**

1. **Il chart si fissa: `--version 2.10.3`.** Senza, `helm upgrade` scarica
   l'ultimo `loki-stack` e con lui una versione di Loki che nessuno ha scelto.
   E l'`APP VERSION` che `helm list` stampa (v2.9.3) NON e' l'immagine che gira
   (2.6.1): fa fede `kubectl get pod loki-0 -o jsonpath=...image`.
2. **Helm 4 fa server-side apply, e il Secret `loki` era di `kubectl-patch`**
   (la retention del 2026-08-20 era stata cambiata con `kubectl patch`). Il
   primo `helm upgrade` e' FALLITO a meta': ha aggiornato lo StatefulSet e non
   il Secret, quindi Loki e' ripartito con 768Mi e la configurazione VECCHIA. Si
   ripete con `--force-conflicts` dopo aver verificato che il contenuto vivo
   coincida con quello del file (`helm get values loki` contro il file).
3. **Poi va riavviato a mano** (`kubectl rollout restart statefulset/loki`): il
   template era gia' cambiato al primo tentativo, quindi il secondo non tocca
   il pod, e Loki legge la configurazione solo all'avvio. Si verifica su
   `/config`, non sull'esito di helm.

## Database migrations (alembic)

### ⚠️ `env.py` IGNORA l'url che passi a `Config` (2026-09-14)

`alembic/env.py` fa `config.set_main_option("sqlalchemy.url",
settings.database_url)` **incondizionatamente**, e `alembic.ini` lascia
`sqlalchemy.url` vuota di proposito: la configurazione del database ha un
proprietario solo. E' deliberato e va lasciato com'e'.

Ne segue la cosa che costa tempo: **per far girare una migrazione contro un
ALTRO database non serve a niente passare l'url a `Config`.** Bisogna cambiare
`settings.database_url` (in un test, `monkeypatch.setattr(settings,
"database_url", url)`).

⚠️ E il modo in cui e' venuto fuori vale piu' della regola. Il primo giro di
migrazioni su Postgres di `test_postgres_integration.py` impostava l'url sul
`Config`, quindi girava contro il database predefinito e **il Postgres non
veniva toccato**. Il test PASSAVA. A smascherarlo e' stata l'unica asserzione
che guardava il RISULTATO — l'indice parziale deve esistere, e con la sua
clausola `WHERE` — invece della semplice assenza di eccezioni. Senza quella
riga sarebbe rimasto verde per sempre misurando niente: la quinta istanza di
«un test puo' essere vero di niente», e la prima trovata da un'asserzione che
avevo aggiunto per un altro motivo.

### ⚠️ SQLite ignora `VARCHAR(n)` e ordina i NULL in fondo: due guasti di produzione (2026-09-15)

La suite gira su SQLite, la produzione su Postgres, e su due punti i dialetti
danno risposte diverse **senza nessun errore dalla parte di SQLite**. Lo stesso
giorno hanno prodotto due guasti, e il primo ha fermato ogni scansione per ~19
ore.

**1. La lunghezza di un `VARCHAR` su SQLite e' decorativa.** FA-061 (`8e6b035`)
ha aggiunto il tono `undetermined` (12 caratteri) in `stock_setups.tone`,
dichiarata `String(8)`. Rilascio alle 19:51 UTC, prima scansione fallita alle
19:53, poi undici di fila compresa la notturna: Postgres rifiuta il valore con
`StringDataRightTruncation`, la sessione resta abortita e il ciclo non avanza
piu'. In produzione non esisteva UNA riga con quel tono. 2.456 test verdi.
Correzione `33ad6a7` (colonna a 16, migrazione `5e2f0b7c9d41`).

⚠️ **La regola: una costante nuova scritta in una colonna di lunghezza fissa va
confrontata con quella lunghezza.** `tests/test_setup_tone_entra_nella_colonna.py`
e' la forma: importa le COSTANTI (non copie) e le confronta con
`Model.__table__.c[col].type.length`, quindi gira su SQLite e fallisce lo stesso.
**Dal 2026-09-16 la suite lo fa rispettare a TUTTE le colonne**:
`conftest.enforce_varchar_lengths` crea su SQLite un trigger `BEFORE
INSERT/UPDATE` per ogni `String(n)` (128 trigger, ~3 ms a test, copre anche gli
`insert()` Core che il flush ORM non vede), e
`tests/test_varchar_rispettato_in_sqlite.py` lo sorveglia con un controllo
negativo. Acceso, la suite intera e' rimasta verde; in produzione la colonna
piu' vicina al tetto e' `scan_runs.phase` (28 su 32, insieme chiuso di fasi).
⚠️ Vale solo per i test che passano dalla fixture `db`: un engine creato a mano
in un test non ha i trigger.

**2. In un ordinamento decrescente Postgres mette i NULL PER PRIMI.** Due punti
chiedevano `ORDER BY completed_at DESC LIMIT 1` per «l'ultima scansione
riuscita», e in produzione ci sono 18 esecuzioni `success` di maggio senza
`completed_at`. Restituivano la #19 del 5 maggio con data nulla:

- il recupero all'avvio lanciava una scansione completa (~10 minuti) a OGNI
  ricreazione del pod — **83 ricreazioni in 7 giorni, da 5 a 22 scansioni al
  giorno invece di 1-2**, e parte delle «fallite» erano scansioni interrotte
  dal rilascio successivo;
- `effective_max_age_days` non allargava mai la finestra di recenza.

Correzione `9301f5d`: `last_successful_completed_at` in `app/models/scan_run.py`,
con `MAX(...)` e `IS NOT NULL` — la forma che `app_metrics.hydrate_from_db` usava
gia', ed e' per questo che l'allarme sulle scansioni ferme leggeva giusto
mentre il recupero all'avvio sbagliava sulla stessa tabella.

⚠️ **Per «il piu' recente» su una colonna nullable si usa `MAX`, non
`ORDER BY ... DESC LIMIT 1`.** Se serve la riga intera, `nulls_last()` o un
filtro `IS NOT NULL` esplicito. Un test di comportamento su SQLite NON puo'
vedere la differenza: il test vero sta nella corsia Postgres ed esegue la forma
sbagliata pretendendo che sbagli.

**3. E il gestore d'errore crollava sopra il guasto.** Il ramo `except` di
`run_tracked_scan` leggeva `run.id` prima del rollback; su una sessione abortita
quella lettura solleva `PendingRollbackError`, la riga restava `running` e la
pulizia la chiudeva con «heartbeat fermo da ~5min». Undici scansioni fallite
portavano quel messaggio e la causa vera stava solo nei log del pod. Correzione
`8a0b25f`. ⚠️ **In un `except` che segue un errore del database, niente letture
dell'ORM prima del rollback** — gli id si catturano a sessione sana.

⚠️ Nota di metodo, ed e' la ragione per cui questo e' stato trovato: cercavo i
job batch da ottimizzare, non un guasto. `scan_runs` raggruppato per giorno ha
detto due cose che nessun allarme diceva — undici fallite di fila, e un numero
di scansioni al giorno dieci volte il calendario. **Contare le esecuzioni di un
job contro il suo calendario e' un controllo di cinque secondi.**

### ⚠️ `BackgroundScheduler(timezone=...)` NON vale per un `CronTrigger` costruito a mano (2026-09-15)

`app/scheduler/__init__.py` diceva `BackgroundScheduler(timezone="Europe/Rome")`
e scriveva ogni orario in ora di Roma. Ma quel fuso vale solo per i job aggiunti
con la stringa `"cron"`: i 17 `CronTrigger(...)` costruiti a mano prendevano
`tzlocal.get_localzone()`, il fuso della MACCHINA. Sul desktop era Roma e tutto
tornava; nel pod e' `Etc/UTC`. **Da quando l'app e' sul cloud ogni job girava
due ore dopo l'orario scritto** — scansioni alle 18:30 e 23:30 UTC, digest alle
10:00 di Roma — e nessuno se n'e' accorto perche' due ore non rompono niente di
visibile.

Scoperto perche' un test sulle finestre di FRED era verde su Windows e rosso in
CI. Corretto con `_cron()`, che passa il fuso esplicitamente.

⚠️ **Un test sul fuso deve SIMULARE una macchina UTC** (monkeypatch di
`apscheduler.triggers.cron.get_localzone`). Su una macchina a Roma leggere il
fuso del trigger da' «Europe/Rome» anche col difetto dentro — che e' come il
difetto e' sopravvissuto: verde in locale, rosso solo dove gira. E' la stessa
famiglia di «SQLite ignora `VARCHAR(n)`» qui sopra: **la macchina di sviluppo
nasconde proprio le proprieta' che la produzione ha di diverso** (dialetto,
fuso). Quando un test tocca una di queste, va eseguito nelle condizioni della
produzione, non in quelle del portatile.

Verificare in produzione: `kubectl exec ... -- date` dice `UTC`, e i
`started_at` di `scan_runs` sono l'orario reale a cui un job e' partito.

### ⚠️ Le migrazioni non giravano MAI su Postgres

Il job M7 prova che i MODELLI mappano su DDL Postgres (`create_all`), che e'
un'altra cosa: `alembic upgrade` e' DDL scritta a mano, batch mode, indici
parziali con clausole per dialetto. Su SQLite girava a ogni sviluppo; su
Postgres, mai.

Il difetto che ha scoperto appena acceso: un `try/except` attorno a una
`DROP CONSTRAINT` che puo' legittimamente non esistere. Su SQLite funziona; su
Postgres **una DDL fallita ABORTA la transazione**, quindi l'eccezione viene
ingoiata e ogni istruzione successiva muore con «current transaction is
aborted». Si CONTROLLA l'esistenza con l'inspector, non si cattura.

E si prova anche il RITORNO. Una migrazione che non si ripercorre all'indietro
va scoperta adesso, non durante un ripristino — il drill del lunedi' esiste
esattamente per questa ragione. Quando lo schema di destinazione non puo'
contenere i dati (FA-061: piu' episodi per coppia), il `downgrade` o fallisce o
perde righe, e non esiste una terza possibilita': **sceglie di perderle e lo
DICHIARA con un conteggio.** Un ripristino che cancella in silenzio e' peggio
di uno che rifiuta.


### Iterare su Postgres quando Docker Desktop non parte (2026-09-15)

Docker Desktop su questa macchina non si avvia in modo non interattivo, e
`test_la_catena_INTERA_arriva_in_fondo_da_vuoto_su_POSTGRES` vuole un Postgres
vero. Un ramo di prova con un workflow ridotto — il solo servizio `postgres:16`
e quel file di test, `on: push` sul ramo — gira in circa un minuto e ha chiuso
FA-070 in due giri. Cancellare il ramo alla fine. ⚠️ Una catena rossa si ferma
al PRIMO difetto: i controlli negativi vanno fatti per ogni correzione
separatamente, altrimenti la seconda non e' mai stata vista fallire.

- Migration files live in `backend/alembic/versions/`
- Generate with: `./.venv/Scripts/alembic.exe revision -m "<name>"`
  (the file is empty — fill in `upgrade()` and `downgrade()` manually)
- Apply with: `./.venv/Scripts/alembic.exe upgrade head`
- The DB engine is SQLite; use `op.batch_alter_table(...)` for column changes
  (SQLite doesn't support `ALTER COLUMN` natively)

---

## ⚠️ Il consenso macro e la serie FRED non sono la stessa misura (2026-10-11)

Il previsto di Forexfactory e' nell'unita' del SUO evento («CPI m/m» = una
variazione mensile in %, NFP = «212K»); `prev_value`/`prior_value` sono LIVELLI
FRED. A schermo stava «Attuale 334.1 · Previsto 0.6 · Precedente 332.8».
`calendar_service.valori_nel_consenso` porta attuale, previsto e precedente
nell'unita' del consenso.

⚠️ E la serie FRED abbinata a un evento NON e' per forza la misura del
consenso, anche col nome giusto: misurato, il CPI coincide (FRED +0,396% contro
0,4), il PPI no (+0,96 contro 0,4: un altro indice dei prezzi alla
produzione), le vendite al dettaglio nemmeno (1,13 contro 1,4). Un valore
ricavato da FRED si usa accanto al consenso SOLO se la sua ultima variazione
coincide col `previous` della fonte entro l'arrotondamento — lo si verifica sui
dati, non lo si suppone.

### I previsti PASSATI vengono da Nasdaq, che data al giorno dopo (2026-10-11)

Forexfactory pubblica solo la settimana in corso; l'archivio `macro_consenso`
si riempie all'indietro dal calendario di Nasdaq
(`api.nasdaq.com/api/calendar/economicevents?date=...`, User-Agent da browser,
~5 s a richiesta dal pod) con `app.scripts.backfill_consenso_macro`.

⚠️ **La fonte data ogni evento al giorno DOPO**: le buste paga di venerdi' 5
settembre 2025 stanno sotto `date=2025-09-06`. Il primo riempimento ha scritto
475 righe un giorno avanti e, saltando i sabati, ha perso quasi tutte le
uscite del venerdi'. `eventi_del_giorno(g)` chiede g + 1. **Una fonte di date
nuova si verifica su un rilascio noto prima di riempire la storia.**

⚠️ Il CPI compare due volte come «CPI» (mese e anno) senza un campo che le
distingua, e l'ordine cambia: `nasdaq_consensus.assegna` le riconosce contro
le variazioni FRED. Il colore di una variazione e' il suo ESITO contro la
stima della sua misura (`macro_consenso_service.esiti`), mai il segno.

## ⚠️ Un thread lanciato dall'avvio dell'app sopravvive al test che l'ha avviato (2026-11-14)

Due job backend rossi su tre in CI con `Fatal Python error: Segmentation
fault` dentro SQLite, su test che non c'entravano. Il traceback: il thread
`settori-boot-warm`, avviato dal `lifespan` di un TestClient, legge
`app.core.db.SessionLocal` QUANDO GIRA e sopravvive al test; se il test dopo
sostituisce `SessionLocal` con la propria connessione in memoria (StaticPool),
la usano in due thread e SQLite cade. Il processo muore nel test che sta
girando, non in quello che ha lasciato il thread acceso, quindi il nome del
test fallito non dice niente.

**Ogni lavoro d'avvio in un thread va spento sotto `PYTEST_CURRENT_TEST`**,
come gli altri in `main.py`, e il suo corpo si esercita in un test che
esegue il thread sul posto (`test_riscaldamento_avvio.py`). ⚠️ Spegnerlo e
basta fa scattare il cancello del codice mai eseguito, giustamente: quel
codice girava solo li'.

## Leggere metriche IN-PROCESS dal pod: serve HTTP, non `kubectl exec python` (2026-09-11)

`data_source_metrics` (e ogni contatore in memoria) vive nel worker uvicorn.
`kubectl exec ... python -` avvia un processo NUOVO che non ha mai chiamato
nulla, quindi riporta ogni fonte `idle` — una risposta plausibile e falsa. E la
stessa trappola della cache fondamentali, ma **peggiore**, perche li esiste
`hydrate_l1_from_db()` e qui non esiste alcun hydrate: i contatori non sono
persistiti.

L'unico modo e interrogare il worker vivo dall'interno del pod. Due ostacoli,
entrambi risolti nella ricetta:

```python
# kubectl exec -i -n finance-alert finance-alert-finance-alert-0 -- python -
import json, urllib.request
from app.core.security import create_session_token
from app.core.config import settings
tok  = f"{settings.session_cookie_name}={create_session_token(settings.admin_username)}"
host = settings.allowed_hosts.split(",")[0].strip()          # <- indispensabile
req  = urllib.request.Request("http://127.0.0.1:8000/api/platform/health",
                              headers={"Cookie": tok, "Host": host})
d = json.load(urllib.request.urlopen(req, timeout=60))
```

- **`curl` non e nell'immagine.** Usa `urllib` dal Python che c'e gia.
- **Senza l'header `Host` la risposta e HTTP 400.** Il middleware di
  `main.py` valida l'host su ogni path tranne `/api/health` e `/metrics`, e
  `127.0.0.1:8000` non e fra gli host ammessi. Il 400 non dice perche.

## Typed upstream error hierarchy (`app/core/errors.py`)

Upstream-fetch failures are tagged with one of three subclasses of
`UpstreamError(message, *, source, op)`:

- `UpstreamTimeout` — network timeout (retryable)
- `RateLimitError` — 429 / "too many requests" (retryable with backoff)
- `UpstreamUnavailable` — 5xx / malformed body (NOT retryable — re-fetch would
  just hit the same problem)

Routers catch the base `UpstreamError` for warning-level structured logging
(`logger.warning(f"upstream {e.source}.{e.op} failed: {e}")`), then fall back to
`except Exception` only as a defensive last-resort.

### ⚠️ Only FIVE services actually raise these — check before writing a handler

`stock_fundamentals_service` (via `_normalize_yf_error`) and the four news
services (`stock_news_service`, `finnhub_news_service`, `marketaux_news_service`,
`yahoo_rss_news_service`). Nothing else does.

**The two biggest upstream fetches in the app are NOT among them**, and they
report failures through a different channel on purpose:

| Service | How an upstream failure surfaces |
|---|---|
| `ohlcv_service.fetch_and_upsert` | caught per stock inside the loop; `logger.exception` + `result.failed_tickers` / `stocks_failed` on the returned result |
| `live_quote_service.get_quote` | `q.error` on the RETURNED quote object, plus `market_state="STALE"` for an L2 restore |

A per-item result is richer than an exception here — one bad ticker must not
abort a 999-stock batch — so this is a design choice, not a gap to close.

Two `except UpstreamError` handlers had been written around exactly these two
calls and could never run (removed 2026-09-02). The `ohlcv_service` one was
dead twice over: the service raises no typed error AND catches `Exception` per
stock, so nothing escapes to the router at all. Both sat directly above an
identical `except Exception`, so deleting them changed no behaviour.

The cost of an unreachable handler is not runtime, it is belief: it reads as
"upstream failures on this path are logged with source/op", so anyone grepping
the logs for `[scan] upstream ...` during a yfinance outage finds nothing and
goes looking for the bug somewhere else. **Before adding a handler, confirm the
callee is on the list above.**

When adding a new external fetch:
1. Wrap raw network calls so they raise the appropriate typed exception (see
   `_normalize_yf_error` in `stock_fundamentals_service.py` for the pattern).
2. Apply `@with_backoff(retries=N, base_delay=..., max_delay=..., on=(UpstreamTimeout, RateLimitError))`
   from `app/services/_retry.py` to get exponential backoff with jitter.
3. Catch `UpstreamError` in any consumer router and either return a graceful
   fallback (e.g. cached EOD, secondary provider) or surface a 503 — never let
   it 500.

The retry decorator only retries the typed errors listed in `on=`. Passing
`UpstreamUnavailable` there would waste cycles on non-recoverable failures.

---

## Two-tier cache: in-memory L1 + persistent L2 (`fetch_cache` table)

`stock_fundamentals_service` and `stock_news_service` use a two-layer cache:

- **L1**: in-process dict (`_CACHE`) — microsecond hits.
- **L2**: `fetch_cache` table (one row per `(ticker, kind)`, JSON payload) —
  survives backend restarts. Read by service on L1 miss; written on every
  successful upstream fetch. Hydrated into L1 at app startup (`lifespan`).

The flow on every `get_fundamentals(ticker)` / `get_news(ticker)`:
```
L1 hit + fresh        → return immediately (microseconds)
L1 miss / stale → L2 hit + fresh → hydrate L1 + return (single DB query)
both miss / stale     → upstream fetch → UPSERT L2 + L1 → return
```

**Don't bypass L2.** If you write a new service that reads `_CACHE` directly
(e.g. the calendar aggregator does this — see
`backend/app/services/calendar_service.py`), document it explicitly and be
aware that on a fresh process boot before any consumer has triggered
hydration, `_CACHE` may still be empty for a few seconds — call
`hydrate_l1_from_db()` if you need an immediate-read guarantee.

**`clear_cache()` clears BOTH layers** (it used to clear only L1; that was
test-isolation hostile). Calling it from production code wipes the persisted
rows too. If you really want to discard only the in-memory cache (e.g. to
simulate a process restart in a test), poke `_CACHE.clear()` directly.

**Don't persist error rows.** Both services intentionally skip the L2 write
when the upstream fetch returned an error — a transient yfinance failure
shouldn't poison the cache for 24h across restarts.

`live_quote_service` **IS** now backed by L2 (`live_quote_l2`, `kind="live_quote"`)
— this REVERSES the earlier rule that said it must not be. The old rationale
("TTL is 10s, a 30s-old quote is worse than re-fetching") assumed re-fetching
is fast. On 2026-07-23 we measured quote requests taking **43-50 seconds**
under Yahoo rate-limiting; they saturated the sync threadpool and got the pod
liveness-killed. A 30s-old price beats a 50s wait, and beats a blank page
after a restart. Rules of the layer:

- It is a **floor, never a source of truth** — read only when the live path
  can't answer NOW (breaker open, deadline blown, cold cache after restart).
- Restored quotes are flagged `market_state="STALE"`. **Never** let a restored
  price present itself as live.
- Writes are **batched**: the sweep marks tickers dirty and `flush_l2()` writes
  them in ONE transaction at the end of its pass. Don't add per-quote commits.
- Errors are never persisted (same rule as fundamentals/news).

`get_quotes_batch` also takes `deadline_seconds` (default 6s): user-facing
callers must stay bounded, background callers (the sweep) pass `None`.

---

## ⚠️ I ricavi di bilancio spariti da Yahoo, con ogni sonda verde (FA-214, 2026-12-29)

A inizio dicembre Yahoo ha spostato ricavi, EPS e medie delle azioni su codici nuovi
(`EQ2CG`, `EQ4P8`, ...). I nomi vecchi rispondono ancora, vuoti: nessun errore, nessun
429, l'utile netto presente. In produzione il 29 dicembre c'erano 0 ricavi su 4.735
righe annuali e 0 su 5.017 trimestrali, e la crescita a cinque anni, che entra nel
punteggio Growth, mancava a tutti. La sonda dei fondamentali legge `Ticker.info`, che
funzionava. Ora `probe_yfinance_income_stmt` pretende le tre righe che leggiamo.

La correzione della libreria e' in yfinance 1.9.0. L'aggiornamento portava due
regressioni silenziose, trovate confrontando le due versioni sugli stessi titoli:

- `fast_info.market_cap` dei titoli in pence e' gia' convertito: la nostra divisione
  avrebbe fatto valere Londra 100 volte meno;
- la proprieta' `earnings_dates` scarica 12 righe e non piu' 25: storico degli EPS e
  crescita a cinque anni dimezzati.

**Il confronto coi valori salvati a settembre, prima del guasto, ha trovato cio' che i
test non potevano.** Su 93 titoli, in maggioranza esteri, 9 societa' finanziarie
(Barclays, HSBC, UniCredit, SMFG...) non hanno piu' il totale, e «Operating Revenue»
vale esattamente il totale di prima. Per JPMorgan pero' i due differiscono (169 contro
178 miliardi nel 2024): prendere sempre l'operativo sarebbe stato sbagliato. Regola in
`_riga_ricavi`. Restano fuori dal 2% pochi titoli in cui e' cambiata la definizione
(Berkshire, AXA).

Le schede vuote in cache si riempiono con `completa_bilanci` (120 ogni mezz'ora). Gira nel
processo dell'app perche' la cache servita e' la sua L1.

**Le prime due stesure riscaricavano la scheda intera, e la danneggiavano.** yfinance
nasconde gli errori e rende tabelle vuote: con l'endpoint dei bilanci giu' il lavoro
avrebbe tolto l'utile netto a 60 schede ogni mezz'ora scrivendo «completate». Aggiunto un
controllo su cio' che non si doveva perdere, restavano fuori profilo, trimestrali di
Finnhub, insider. L'elenco non finiva perche' era sbagliato il disegno: ora si innestano
i soli due conti economici (`innesta_bilanci`) e il resto non viene toccato.

**Una sonda puo' leggere una copia.** yfinance tiene in memoria le risposte ai bilanci
(`YfData.cache_get`, 64 voci, indirizzo che cambia una volta al giorno), anche quelle
vuote: la sonda la svuota prima di leggere, o resterebbe verde durante il guasto.

Per PBR, VALE e 0981.HK i rendiconti arrivano in dollari mentre `financialCurrency` dice
real o yuan: corretto con FA-217, qui sotto.
⚠️ Per CPG.L, RTO.L, 0267.HK, 0868.HK e 0968.HK gli anni piu' vecchi dichiarano una valuta
diversa, ma i valori sono GIA' convertiti in quella degli altri anni (hanno decimali che
un bilancio non ha): convertirli di nuovo sarebbe un errore.

---

## La valuta la dichiara la fonte, e l'avevamo dedotta (FA-217, 2026-12-29)

FA-213 aveva scritto una regola che capiva la valuta di EPS e stime dai rapporti fra le
cifre, perche' «yfinance non lo dichiara». Era falso: la colonna `currency` stava gia' nelle
tabelle delle stime che scaricavamo (`earningsCurrency` e `revenueCurrency` di Yahoo, anche in
yfinance 1.8). Solo il `currencyCode` accanto a ogni cifra dei conti viene scartato.

Confronto sui 366 titoli dove poteva esserci differenza (rendiconti o quotazione non in
dollari, piu' quelli con stime lontane dai ricavi): i conti la dichiarano sempre, le stime
per 360. La deduzione sbagliava l'EPS di 10 titoli (HMC, PRU.L, PRX.AS e sette di Hong Kong) e
la stima dei ricavi di 10 (GFI in rand, ITH.L in dollari canadesi, PRU.L, gli stessi sette). Si
asteneva sotto un rapporto di 4 fra le due valute, che e' proprio dove stanno quasi tutti, e
conosceva solo due candidate: per SMIC, quotata in dollari di Hong Kong e coi totali in yuan,
la risposta era una terza.

La scheda Fondamentali metteva la valuta dei rendiconti su tutto. Ora una per famiglia di cifre
(`valute_scheda`), e dove due differiscono niente crescita, colore o asse in comune: per PBR il
ricavo stimato e' in reais e quello dei conti in dollari.

**La valuta segue la FONTE della cifra, non il suo nome.** La prima stesura dava al ricavo
pubblicato di una trimestrale la valuta dei conti, «sono entrambi ricavi». Ma quello lo manda
Finnhub: per VALE 53 miliardi di reais diventavano 53 miliardi di dollari, in verde contro una
stima di 11. L'ha trovato la rilettura, sulla scheda vera; il test che lo fissava era stato
appena sostituito con un altro titolo.

**Allargare chi un lavoro tocca cambia cio' che puo' rompere.** `completa_bilanci` rileggeva
solo schede senza ricavi, e non poteva perderli. Con la valuta da aggiungere le tocca tutte, e
un Yahoo guasto a meta' avrebbe cancellato ricavi buoni scrivendo «completate». Chi ha i conti
ora riceve le sole valute.

La valuta dei conti si legge ascoltando la risposta che yfinance riceve per costruire la
tabella (`_ascolta_valuta_conti`): nessuna richiesta in piu', ma il nome del metodo e' interno.
Se un aggiornamento lo cambia i conti si leggono lo stesso, e
`test_ogni_cifra_porta_la_valuta_che_yahoo_le_dichiara` diventa rosso.

**Prima di dedurre un dato, guardare la risposta grezza della fonte**, non solo cio' che la
libreria ne tiene.

---

## Un numero che non ha una valuta (FA-218, 2026-12-29)

La scheda dei dati chiave scriveva «$» su ricavi, utile, cassa e debito di tutti: 311
titoli non hanno i conti in dollari. Un commento diceva che la valuta non era dichiarata
e che toccarla sarebbe stato indovinare. Era vero quando fu scritto; da FA-217 non piu'.

La valuta di ogni cifra si e' MISURATA, non letta dal nome, con le identita' contabili:
una cifra per azione moltiplicata per le azioni deve dare il suo totale, un multiplo per
la sua cifra deve dare il prezzo, e torna in una valuta sola. «Revenue/share» e
«Cash/share» sono nella valuta dei conti, non in quella di quotazione come diceva la
scheda. `epsCurrentYear` coincide fino all'ultima cifra con la stima `0y` di Yahoo: e' nella
valuta delle stime.

**L'Enterprise Value non tornava in nessuna delle due.** Per chi ha due valute Yahoo somma
la capitalizzazione in dollari al debito in reais: PBR 406 miliardi di niente, 158 di
dollari rifacendo il conto. Lo stesso nei rapporti: il P/S di TSM era 0,37 invece di 12
(106 titoli su 107 sono la divisione grezza). E a Londra il P/EPS dell'anno divide pence per
sterline: BARC.L 792 invece di 7,9. Un'etichetta giusta su questi numeri non esiste: si
rifanno.

**Uno scarto mediano zero nascondeva la coda.** La prima stesura rifaceva l'EV con
capitalizzazione + debito − cassa, perche' sui titoli a valuta unica tornava: mediana zero
su 893. Ma l'EV di Yahoo contiene le quote di terzi, e per CITIC valgono il doppio della
capitalizzazione: l'EV/EBITDA passava da 5,1 a 2,5, piu' sbagliato del miscuglio di prima. Il
resto si legge dall'EV di Yahoo stesso, se e' plausibile: per ASML vale 14.000 volte il
debito. Di una formula si guardano i casi peggiori, non la mediana.

**La valuta di quotazione del catalogo non e' quella vera**, per CPG.L e IHG.L (dollari) e
MTLN.L (euro): il seme da' sterline a tutto il FTSE 100. Rifare i loro rapporti, gia' giusti,
li spostava del cambio. Lo dichiara Yahoo (`info.currency`), nella stessa lettura.

**Un dollaro scritto a mano puo' essere giusto.** I target dei singoli analisti dicevano «$»
su ogni titolo, e la correzione li aveva passati alla valuta di quotazione. Yahoo rende pero'
le righe della quotazione americana: RACE.MI e RACE hanno la stessa UBS «450 → 465». Con
«€465» il target stava sopra il massimo del consenso nella stessa scheda. Il chip della
scheda e la home sbagliavano gia' prima (C-20), e il P/L atteso della home divideva dollari
per euro: +20% invece di +2%. A Londra erano anche divisi per cento.

⚠️ Il punteggio legge ancora i rapporti di Yahoo, di proposito: correggerli li' toglie voti
di Valore agli ADR, che oggi sembrano regalati. E' una decisione a parte; intanto la scheda
del voto lo dice, perche' la stessa pagina mostra due P/S diversi.

Nella pagina Settori, in quattro settori su dodici almeno tre dei primi cinque per
capitalizzazione erano sbagliati, e le mega-cap erano 104 invece di 82: le soglie sono in
dollari e le cifre erano in won e in dollari di Hong Kong. (La prima misura diceva 163 e 85:
contava tutto il catalogo, anche i 125 titoli che gli elenchi non mostrano. L'ha corretta la
stessa domanda fatta all'app in produzione prima e dopo il rilascio.) Il filtro «Mkt cap ≥» dello screener aveva lo stesso difetto,
accanto a un ordinamento gia' corretto: FA-026 aveva sistemato l'ordine e non la soglia.

I cambi si leggono dalla memoria: `rate_for` nella rotta avrebbe aspettato Yahoo a ogni
rilascio, e nessuno scaldava reais e yuan, che non sono valute di quotazione. Tutti i test
sostituivano `rate_for`, quindi nessuno lo vedeva: ora il finto della rete solleva.

**Una correzione porta con se' chi si appoggiava all'errore.** Detto che i target sono in
dollari, la seconda rilettura ha trovato chi non lo sapeva: le notizie («HK$735» letto 735),
il digest Telegram (target senza simbolo accanto a un prezzo in euro), il cambio vero
sovrascritto da quello della tabella dopo una lettura fallita, la home che convertiva IHG.L
dalle sterline del catalogo. E 185 target a zero, che Yahoo scrive dove la cifra manca,
uscivano «$0».

La build ha trovato cio' che 268 test verdi non vedevano: una riga («Dividend rate»)
chiamava una variabile tolta, dentro una funzione che i dati finti non facevano eseguire.
