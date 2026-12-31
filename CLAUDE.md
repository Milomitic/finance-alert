# Finance-Alert — istruzioni per l'agente

Questo file si carica a ogni sessione e contiene solo ciò che serve sempre. Le regole
di ogni area stanno nel `CLAUDE.md` della sua cartella, che Claude Code carica quando
**legge** un file di quella cartella, non quando ci esegue un comando. La storia
completa — misure, incidenti, controprove — sta in `docs/lezioni/` e non si carica da
sola: si legge quando serve il perché.

**Prima di modificare file di un'area, leggi il suo `CLAUDE.md`** (con Read, se non è
già nel contesto: lanciare comandi in quella cartella non lo carica).

| Area | Regole | Storia |
|---|---|---|
| Frontend: React, Vite, vitest, axe, lockfile npm, `dist` | `frontend/CLAUDE.md` | docs/lezioni/frontend.md |
| Gate UI Playwright (`frontend/e2e/`) | `frontend/e2e/CLAUDE.md` | docs/lezioni/cancelli-verifica.md |
| Backend: API, servizi, migrazioni, cache, errori, metriche | `backend/CLAUDE.md` | docs/lezioni/backend.md |
| Motore dei segnali: detector, Forza, Probabilità, esiti, studi, `app/ml` | `backend/app/signals/CLAUDE.md` (i file sparsi altrove sono indicizzati in `backend/CLAUDE.md`) | docs/lezioni/motore.md |
| Script: riparazione dati, mutazione, codice morto, seme e2e | `backend/app/scripts/CLAUDE.md` | docs/lezioni/riparazione-dati.md, docs/lezioni/cancelli-verifica.md |
| Chart Helm: StatefulSet, CronJob, hook, rate limit | `charts/CLAUDE.md` | docs/lezioni/cancelli-verifica.md, docs/lezioni/infrastruttura.md |
| Infrastruttura: OCI, Terraform, k3s, osservabilità, Telegram | `infra/CLAUDE.md` | docs/lezioni/infrastruttura.md |
| Server MCP | `mcp/CLAUDE.md` | docs/lezioni/infrastruttura.md |
| Regole comuni, CI, Dockerfile, produzione | questo file | docs/lezioni/comuni.md |

Mappa delle 40 sezioni del vecchio file unico: `docs/lezioni/MAPPA.md`. Dove la storia e
un file condensato divergono, vale il file condensato. `backend/tests/test_claude_md_dimensione.py`
tiene i tetti (radice ≤ 32.000 byte, area ≤ 40.000) e i rimandi: una regola nuova va nel
file della sua area, la sua storia in `docs/lezioni/`, e mai con `@percorso` (verrebbe
espanso subito).

## Commit e push (istruzione permanente dell'utente)
Storia: docs/lezioni/comuni.md § «Commit & push automatically», § «Non citare uno SHA».

- L'utente ha scelto commit e push automatici: a ogni unità di lavoro coerente
  (funzione, correzione, refactor, documentazione) **committa e spingi su
  `origin/cloud` senza chiedere** — prevale sul default «committa solo se richiesto».
- **`cloud` è il ramo rilasciato**: la CI costruisce l'immagine e sposta il tag GitOps
  solo su un push a `refs/heads/cloud`. Un push su `master` non verifica niente e non
  arriva a nessun cluster.
- I rilasci stanno sul ramo `deploy`, che scrive solo la CI e legge solo ArgoCD: codice
  verificato + tag dell'immagine (`docs/runbooks/ramo-deploy.md`). Non spingerci a mano.
  Prima di spingere su `cloud`: `git fetch && git rebase origin/cloud`. **Mai force-push.**
- **Uno SHA è stabile solo DOPO il push**: il rebase riscrive i commit locali. Non
  citare mai uno SHA nello stesso push del commit che nomina (es. «Commit `abc1234`» in
  `docs/PROJECT-BACKLOG.md`): quel riferimento va in un push successivo, e non si
  indovina mai prima che il commit esista. Verifica:
  `git merge-base --is-ancestor <sha> origin/cloud`.
- Committa ai punti naturali (build e test verdi), non a metà; cambi correlati in un
  commit, scollegati in commit separati; stile dei messaggi esistente (italiano) e
  trailer `Co-Authored-By`. Mai saltare gli hook (`--no-verify`), mai riscrivere storia
  condivisa (amend di commit spinti), mai committare segreti. Se qualcosa non va ancora
  committato (rotto, sperimentale), dillo esplicitamente.
- Un push che tocca solo `**/*.md` o `docs/**` non avvia la CI (`paths-ignore` in
  `.github/workflows/ci.yml`): niente immagine e niente rilascio, voluto.
- Se in questa sessione l'app gira in locale: dopo modifiche a `frontend/` ricostruisci
  `dist` prima di dire «pronto» (`frontend/CLAUDE.md`); dopo modifiche a
  `backend/app/**` riavvia uvicorn e verifica `/api/health` (`backend/CLAUDE.md`).

## Controllo della CI e del rilascio
Storia: docs/lezioni/comuni.md § «Checking CI», § «`head_sha` vuole lo SHA INTERO», § «Synced + Healthy», § «`workflow_dispatch` verifies», § «Una advisory nuova su un TRANSITIVO».

- **L'API si interroga con lo SHA INTERO**: con quello corto `head_sha` rende una lista
  VUOTA, non un errore, e uno script che ne estrae l'id finisce su `.../runs//jobs` → 404.
  Un ciclo di attesa deve FERMARSI su una lista vuota, non ripetere sessanta volte la
  chiamata vuota.
  ```bash
  gh api "repos/Milomitic/finance-alert/actions/runs?head_sha=$(git rev-parse HEAD)" \
    --jq '.workflow_runs[] | "\(.id)  \(.status)/\(.conclusion)"'
  gh api "repos/Milomitic/finance-alert/actions/runs?per_page=5" \
    --jq '.workflow_runs[] | "\(.created_at)  \(.head_sha[0:8])  \(.event)  \(.status)/\(.conclusion)"'
  gh api "repos/Milomitic/finance-alert/actions/runs/<id>/jobs" --jq '.jobs[] | "\(.conclusion // .status)\t\(.name)"'
  ```
- `gh run list` serve risultati vecchi (anche di un altro giorno) e
  `gh run watch --exit-status` ha reso 0 su una run FALLITA: l'esito si legge solo dalla
  lista dei job, che dice anche quali sono stati SALTATI. Nei log si cerca
  `TS[0-9]{4}` e `##[error]`, non «error».
- **`bump` (a schermo «gitops — bump image tag») è il cancello del rilascio**:
  `needs: [backend, backend-postgres, frontend, ui-gate, audit, image, image-scan]`.
  Togliere un job da quella lista vuol dire rilasciare senza di esso, e un job di test
  nuovo va aggiunto lì (per questo la matrice `frontend` tiene lo stesso id: job con id
  nuovi resterebbero fuori dal cancello). `image` non ha `needs` e si costruisce in
  parallelo: un commit rosso lascia nel registro un'immagine che nessuno usa; `latest` si
  sposta solo dopo il bump. `bump` saltato = niente rilasciato.
- **`workflow_dispatch` verifica ma non rilascia** (`gh workflow run ci`): `image`, `image-scan`, `bump` e
  `latest` girano solo su `push` a `cloud`. Lo stesso per i push sui rami `auto/**`
  dell'agente automatico: solo verifica. Se un push non crea nessuna run, solo un
  altro push costruisce e rilascia.
- **Verde non è rilasciato, e nemmeno «Synced + Healthy»**: ArgoCD legge `deploy`, che si
  muove solo a CI finita, quindi fino ad allora è «Synced» al rilascio precedente. «È
  uscito?»: `git merge-base --is-ancestor <sha> origin/deploy`. Mai dire «rilasciato» su queste basi: si confronta
  l'immagine del pod col commit.
  ```bash
  kubectl get pod -n finance-alert finance-alert-finance-alert-0 -o jsonpath='{.spec.containers[0].image}'
  kubectl annotate application -n argocd finance-alert argocd.argoproj.io/refresh=hard --overwrite   # forza il poll (~3 min)
  ```
  Dentro il container: `kubectl exec ... -- printenv GIT_SHA`; per una modifica frontend
  il tag giusto non garantisce il bundle giusto:
  `kubectl exec ... -- grep -l "<stringa della modifica>" /app/frontend/dist/assets/*.js`.
- Un rilascio può aspettare fino a 15 minuti una scansione in corso (hook PreSync
  FA-109, tipicamente verso le 16:30 e le 21:30 UTC): dettagli in `charts/CLAUDE.md`.
- `dependency audit` rosso ferma il rilascio (`audit` è in `needs` di `bump`): basta una
  CVE pubblicata nella notte su un transitivo che nessuno ha toccato. «Cosa ho aggiunto
  io?» è tempo perso: leggi la run PRECEDENTE, e se era verde la causa è a monte.
  Python: `uv lock --upgrade-package <nome>` (regole in `backend/CLAUDE.md`); npm:
  `frontend/CLAUDE.md`.
- `.github/workflows/nightly.yml`: la sonda di mutazione gira senza `continue-on-error` e
  termina con 1 se trova sopravvissuti nuovi; trivy gira di notte sull'immagine in
  produzione. Dettagli in `backend/app/scripts/CLAUDE.md`.
- trivy (`image-scan`) blocca solo CVE CORREGGIBILI (`--ignore-unfixed`): se rompe su
  pacchetti di sistema che il commit non ha introdotto, la domanda è perché il livello di
  patch non è girato (sezione sotto), non quale dipendenza hai aggiunto.

## Modificare la CI e il Dockerfile
Storia: docs/lezioni/comuni.md § «La forma della pipeline», § «Due chiavi `env`»; docs/lezioni/infrastruttura.md § «Un passo periodico NON puo' essere».

- Due chiavi `env` uguali a meno delle maiuscole (`HTTPS_PROXY` e `https_proxy`) fanno
  rifiutare il workflow: la run compare col PERCORSO del file al posto del nome, zero
  job, `failure` (per YAML sono chiavi diverse, quindi un parser lo dichiara valido). Una
  sola sta nella mappa, l'altra si esporta nello script: `export https_proxy="$HTTPS_PROXY"`.
- pytest in CI gira con `-n auto` (xdist): toccando la parallelizzazione confronta i
  SALTATI, non solo i superati. vitest è diviso in due metà con `--shard`; il gate UI su
  cinque macchine (`frontend/e2e/CLAUDE.md`).
- Dockerfile: niente che cambi a ogni commit sopra le dipendenze (`ARG GIT_SHA` sta sopra
  i soli COPY del codice; la proprietà dei file si dà dove nascono, niente
  `chown -R /app` finale: rifacevano ~74 s su 109 a ogni build). L'immagine si costruisce
  su un runner arm64 nativo (`ubuntu-24.04-arm`) e lo stadio frontend usa
  `$BUILDPLATFORM`, cioè fa `npm ci` su arm64 musl: il lockfile deve portare quei binari.
- **Un passo che deve girare PERIODICAMENTE non può essere un livello in cache senza un
  ingresso che cambi**: la cache non distingue «identico» da «ancora valido» (il livello
  `apt-get upgrade` è rimasto `CACHED` per 24 giorni). Per questo `ARG APT_SECURITY_DATE`,
  a cui la CI passa `date -u +%Y-%m-%d`: sta subito SOPRA il `RUN` che lo consuma (più in
  alto invaliderebbe i livelli precedenti) e va REFERENZIATO dentro il comando (un ARG
  dichiarato e non usato non entra nella chiave di cache); granularità giornaliera, non
  per push. Vale per ogni passo periodico (pacchetti, liste di revoca, artefatti datati).
  **Non pinnare i nomi dei pacchetti vulnerabili**: la lista invecchia in silenzio.
- Verifica di una correzione così, che non è «CI verde»: nel log del job `image` il passo
  NON legge `CACHED` e stampa i pacchetti; trivy passa; `bump` gira; il pod serve il tag
  nuovo e `GIT_SHA` letto da dentro il container lo conferma.

## Comandi dei test
Storia: docs/lezioni/comuni.md § «Test commands», § «Il cancello del codice morto».

- **Lint backend — è un gate e in CI gira PRIMA di pytest** (un errore di lint ferma il
  job senza eseguire un test): `cd backend && ./.venv/Scripts/ruff.exe check app tests`.
  Ambito `app tests`, non `.`: `backend/scripts/` è fuori dal gate e ha un I001
  preesistente che non è tuo.
- **Backend**: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/ -x -q` (un file
  solo: aggiungi il percorso). In CI gira in parallelo (`-n auto`) con la copertura.
- **Frontend**: `cd frontend && npm run test:run`. `npm run lint` deve restare a **0** (un
  rosso è una regressione, non arretrato); `npm run lint:hooks` è il gate di CI.
- **`npm run build` (`tsc -b && vite build`) è il vero controllo dei tipi**: vitest
  traspila senza typecheck. Dopo aver aggiunto o modificato un file TSX, test compresi:
  `npm run build` — non `npx tsc -b` (incrementale) e non `test:run`.
- **Codice mai eseguito**: il rapporto legge `.coverage.json`, e con una copertura vecchia
  risponde «niente di nuovo», pulito e falso. Rigenerala come in CI:
  ```bash
  cd backend && ./.venv/Scripts/python.exe -m coverage run --source=app -m pytest tests/ -q \
    && ./.venv/Scripts/python.exe -m coverage json -o .coverage.json \
    && ./.venv/Scripts/python.exe -m app.scripts.dead_code_report
  ```
- **Tipi generati (FA-111)**: dopo aver cambiato un modello Pydantic che l'API espone, o
  un `export interface`/`type` sotto `frontend/src`:
  `cd backend && ./.venv/Scripts/python.exe -m app.scripts.genera_tipi_frontend`.
  `tests/test_tipi_frontend.py` fallisce se `schema.gen.ts` o `tipi.verifica.ts` sono
  indietro; `npm run build` fallisce se un tipo scritto a mano dichiara un campo che il
  server non manda. Il rimedio NON è un `?` sul campo: o il server deve mandarlo, o lo
  scrive il client e va in `CAMPI_DEL_CLIENT` con la ragione. Il generatore abbina per
  nome (`X` → `XOut` o `X`): un tipo nuovo che coincide con un modello entra da solo nei
  controlli.
- **MCP**: `cd mcp && uv run pytest`.
- Worktree: se manca `frontend/node_modules/.bin/`, `cd frontend && npm ci` (mai
  `npm install`); se manca `backend/.venv`, `cd backend && uv sync --frozen`.
- Una pipe maschera il codice di uscita (`... | tail` rende quello di `tail`): leggi
  `${PIPESTATUS[0]}`, o scrivi su file e controlla `$?`.

## Regole che fanno danni anche lanciando solo comandi
- **Lockfile npm**: nessuna scrittura npm su Windows (`npm install`, `npm audit fix`,
  `npm update`, `--save-dev`) senza il **controllo delle rimozioni** su
  `frontend/package-lock.json`, che deve stampare vuoto (comando e ricetta in
  `frontend/CLAUDE.md`), cioè:
  ```bash
  git diff <base>..<head> -- frontend/package-lock.json | grep -E '^-\s+"node_modules/' | sort > /tmp/r
  git diff <base>..<head> -- frontend/package-lock.json | grep -E '^\+\s+"node_modules/' | sort > /tmp/a
  comm -23 /tmp/r /tmp/a   # deve essere VUOTO
  ```
  Il lock deve restare un superset Windows + Linux x64 + Linux
  arm64 musl, e una run Windows verde non lo prova. Per ripristinare `node_modules`: `npm ci`.
- **Mai force-push**, mai `--no-verify`, mai amend di commit già spinti.
- **`git checkout -- <file>` non è un ripristino: è un ritorno a HEAD**, e distrugge il
  lavoro non in indice (la suite torna rossa ovunque e sembra un altro guasto). Prima di
  rompere un file per un controllo negativo: `cp <file> "$SCRATCH/<nome>.bak"`; si
  ripristina con `cp` dalla copia.
- **Le linee di base si generano dove si applicano** (in CI): a11y, codice morto e
  mutazione generati in locale sono più stretti e arrossano la CI su codice intatto. Si
  stringono solo dopo due osservazioni in CI.
- **Niente segreti**: mai committare `.env`, credenziali, token o `kubeconfig-oci`; mai
  stampare un token in chat o con `echo`; `frontend/public/__dev-session.html` contiene
  un token valido e si cancella subito dopo l'uso.
- **Niente cifre del conto dell'utente**: il repository è pubblico. In documenti,
  commenti e fixture i numeri sul conto si inventano, anche quando la forma della
  risposta è letta dal vero; per dire che due numeri coincidono basta dirlo.
  `backend/tests/test_documenti_senza_importi_del_conto.py` legge documenti e
  commenti, non i numeri nudi delle fixture.
- Gli script Python si lanciano da `backend/`: dalla radice si interroga un `data/app.db`
  vuoto, senza errori.
- Un comando `uv` può aggiornare pacchetti non chiesti: backup di `uv.lock` prima, diff dopo.

## Principi trasversali
- **Uno strumento può rispondere pulito e falso** — il difetto più ricorrente del
  progetto: `head_sha` corto, `gh run watch`, `kubectl exec python` su un processo nuovo,
  `wget` assente nel container, `increase()`, `.items[0]`, `count(->)` sui JSON, una
  copertura vecchia. Prima di credere a un «non c'è», verifica che sappia dire «c'è».
- **Un test può essere vero di niente**: conferma che fallisca col difetto reintrodotto
  (su una copia), metti un pavimento sui conteggi di «ogni X ha P», asserisci sul
  risultato e non sull'assenza di eccezioni, dai a ogni sonda un controllo negativo.
- **Quando un commento o una nota dice «risolto», rifai l'aritmetica**: il codice morto
  corrobora le note vecchie e una correzione parziale corrobora un caso chiuso. Se nota e
  codice divergono sospetta entrambi, e togli il perdente invece di lasciarlo a ingannare.
- **La macchina di sviluppo nasconde le differenze della produzione** (SQLite contro
  Postgres, fuso locale contro UTC, lockfile Windows contro Linux): un test che le tocca
  si esegue nelle condizioni della produzione.
- **Un cancello che nasce rosso viene spento**: una regola entra nel gate solo misurata a
  zero; altrimenti linea di base e sorveglianza del delta.
- **Il motore è un descrittore e un filtro d'attenzione, non un predittore**: sette studi
  senza un vantaggio dimostrato. Nessuna modifica che sposta un punteggio senza uno
  studio nuovo; mai filtrare una misura d'efficacia su un campo che scrive l'utente; un
  tasso porta il suo campione. Dettagli: `backend/app/signals/CLAUDE.md`.
- Un numero, un'icona o un verbo che dice più della misura è un difetto quanto un numero
  sbagliato.

## Produzione in breve
Storia: docs/lezioni/backend.md § «Leggere metriche IN-PROCESS»; docs/lezioni/infrastruttura.md § «L'app non si apre»; docs/lezioni/riparazione-dati.md § «Run the scan against PROD».

- Un solo nodo k3s su OCI A1, GitOps con ArgoCD. Si opera via SSH:
  `ssh -i ~/.ssh/oci_finance_alert opc@80.225.80.141 '<comando>'` (IP da
  `terraform output -raw ingress_public_ip`), oppure con `kubectl` in locale dopo
  `export KUBECONFIG=$PWD/kubeconfig-oci` (generato da `infra/oci/deploy-k3s.sh`; mai
  committarlo). Sul nodo `kubectl` è un symlink a k3s: non toccare i permessi del
  kubeconfig (`infra/CLAUDE.md`).
- Pod dell'app (StatefulSet): `finance-alert-finance-alert-0`, namespace
  `finance-alert`; si NOMINA, non si cerca con un selettore. Application ArgoCD
  `finance-alert` nel namespace `argocd`.
- Python nel pod passato da stdin:
  `kubectl exec -i -n finance-alert finance-alert-finance-alert-0 -- python - < script.py`.
  È un processo NUOVO: non vede i contatori in memoria del worker (si interrogano via
  HTTP dall'interno del pod, ricetta in `backend/CLAUDE.md`). Nell'immagine non c'è `curl`.
- Gli script di sola lettura sui dati girano nel pod, non sul DB locale (è un altro
  dataset): `kubectl exec -n finance-alert finance-alert-finance-alert-0 -- python -m app.scripts.<nome>`.
  Prima di una scrittura si salvano le righe con `\copy (...) TO STDOUT` dal pod Postgres
  verso un file locale. Le serie complete non si leggono mai dal container dell'app
  (OOM al limite di 3 GiB).
- Prometheus e Loki si raggiungono solo dentro il cluster (`kubectl get --raw .../proxy/...`).
- **Niente segreti in chat, nei log o nei commit**: i token di sessione si firmano in
  memoria o in un file usa-e-getta; il token MCP sta in `~/.finance-alert/mcp-token`.
- **«L'app non si apre» da casa = l'IP pubblico è cambiato** (443 aperta solo al /32 di
  casa): dal nodo `curl -sk https://10.0.10.165/api/health` risponde, dall'IP pubblico no.
  Leggi prima `~/.finance-alert/aggiorna-ip.log`; correzione a mano in `infra/CLAUDE.md`.
- 404 a raffica su `/assets/*.js` subito dopo un rilascio = una scheda VECCHIA (la PWA
  ripresa dal background), non un bundle rotto.
- Domande statistiche sul passato: strumento MCP `storico` più il calcolo in Python;
  fissa e dichiara le definizioni (`mcp/CLAUDE.md`).
