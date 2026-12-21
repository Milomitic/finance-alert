# Lezioni — Regole comuni: storia completa

> **Storia, non regole operative.** Qui sono spostate parola per parola le
> sezioni che il `CLAUDE.md` della radice conteneva fino al 2026-12-21, prima
> della divisione per area. Il file **non si carica in automatico**.
> Le regole condensate stanno in: CLAUDE.md (radice), frontend/CLAUDE.md (lockfile); rimandano qui per titolo
> di sezione. Si legge quando serve il perche' per intero: misure, incidenti,
> controprove. **Dove questa storia e un file condensato divergono, vale il file
> condensato**: i dati superati sono corretti la', non qui.
> Mappa sezione per sezione: `docs/lezioni/MAPPA.md`.

---

Il preambolo originale del file, poi le sezioni:

# Finance-Alert: Project notes for the agent

Persistent notes accumulated across sessions so we don't waste time
re-discovering recurring problems and patterns. **Read this before doing
anything else in this repo.**

---

## ✅ Commit & push automatically (standing user instruction, 2026-05)

**The user has explicitly opted in to auto-commit + auto-push.** After
completing a coherent unit of work (a feature, fix, refactor, or doc update),
**commit it and push to `origin/cloud` without being asked** — this overrides
the generic "only commit when explicitly asked" default.

⚠️ It said `origin/master` until 2026-09-02. **`cloud` is the deployed branch**:
CI only builds an image and bumps the GitOps tag on a push to `refs/heads/cloud`
(see the `workflow_dispatch` note below), so a push to `master` verifies nothing
and reaches no cluster.

Expect `origin/cloud` to have moved every time you go to push: CI writes the new
image tag back into `charts/finance-alert/values-oci.yaml` on the same branch
(`chore(cd): image <sha> [skip ci]`), so the GitOps loop advances the branch on
its own after every deploy. `git fetch && git rebase origin/cloud` then push —
never force.

### ⚠️ Non citare uno SHA nello stesso push del commit che nomina (2026-09-14)

Conseguenza diretta della riga sopra, e costata due correzioni in un'ora. Le
voci di `PROJECT-BACKLOG.md` citano il commit che le chiude — «Commit `2938707`»
— ma **il rebase riscrive ogni commit locale DOPO che il riferimento e' gia'
stato scritto dentro uno di essi**. Scritto `9be0c3b`, spinto `0c8ab3c`: la
voce punta a un commit che sul ramo non esiste, e `git merge-base
--is-ancestor` lo conferma in un secondo.

Uno SHA e' stabile solo DOPO il push. Quindi la voce di backlog che cita il
commit va scritta in un push **successivo** a quello del codice — mai nello
stesso. La variante peggiore e' indovinarlo prima che il commit esista, che e'
il modo in cui questo e' cominciato.

⚠️ E' la stessa famiglia del `_RANGE_PERIODS` morto: un riferimento sbagliato e'
credibile, verificabile solo da chi lo controlla, e corrobora la convinzione che
qualcuno abbia gia' guardato.

Guidelines:
- Commit at natural completion points (work builds + tests pass), not mid-edit.
- Group related changes into one logical commit with a descriptive message;
  split unrelated work into separate commits.
- Follow the existing message style and the `Co-Authored-By` trailer.
- After any `frontend/` change: rebuild `dist` per the post-commit hygiene
  checklist below BEFORE telling the user it's ready.
- Still NEVER force-push, skip hooks, amend shared history, or commit secrets.
- If something genuinely shouldn't be committed yet (broken/experimental),
  say so explicitly rather than committing it.

---

## ⚠️ `npm audit fix` / `npm install` on Windows breaks `npm ci` on Linux

**This has now bitten FIVE times**, three of them on 2026-09-09 alone — see
the postscripts below. `frontend/package-lock.json` must be a
**cross-platform SUPERSET**: it needs the optional platform binaries for BOTH
Windows (dev) and Linux (Docker/CI). Any `npm install` / `npm audit fix` run on
Windows rewrites the lock with **only** the Windows set, and CI dies with:

```
npm ci can only install packages when your package.json and package-lock.json
are in sync … Missing: @emnapi/core@… from lock file
```

It is invisible locally — `npm run build` and even `npm ci` pass on Windows. Only
a clean `npm ci` on Linux shows it. And because the `frontend` job gates the
release, a broken lock silently stops the deploy. (Since 2026-09-21 `image`
builds in parallel and only `bump` is skipped — the image of a red commit
exists in the registry and nothing deploys it. A broken lock ALSO breaks the
image itself now: its frontend stage runs `npm ci` on arm64 musl.)

**The recipe (from a594b29, re-applied 2026-07-17):**

```bash
cd frontend
npm install            # or npm audit fix — the Windows half
# add the linux half (needs Docker running):
MSYS_NO_PATHCONV=1 docker run --rm -v "$PWD:/app" -w /app node:20-alpine   npm install --package-lock-only --no-audit --no-fund
# verify BOTH — this is the whole point of a superset:
MSYS_NO_PATHCONV=1 docker run --rm -v "$PWD:/app" -w /app node:20-alpine npm ci
npm ci                 # windows side
```

Commit the lock only when both pass.

### Third occurrence, and what it costs when Docker is not available (2026-09-09)

Worth recording because the agent that hit it had read this file, and the
failure still looked like success locally. Windows `npm ci`, `npm run build`
and the full vitest suite all passed; Docker Desktop was not running, so the
Linux half of the recipe above was skipped and the superset was never checked.

The push produced **two red pipelines in a row** with the exact error quoted
above:

    npm error Missing: @emnapi/core@1.11.3 from lock file
    npm error Missing: @emnapi/runtime@1.11.3 from lock file
    npm error Missing: @emnapi/wasi-threads@1.2.3 from lock file

Note the third line. The first repair commit restored the two packages this
file names and was STILL red, because `@emnapi/core` carries a nested
`@emnapi/wasi-threads` of its own. **Fixing the packages listed here is not the
same as fixing the lock** — read the actual error each time.

On both red runs `backend`, `postgres` and `dependency audit` were green while
`image`, `trivy` and `gitops` were **skipped**. That is the documented shape:
six of seven jobs look fine and nothing deploys.

**If Docker is unavailable, CI is a valid substitute detector** — it runs a
clean `npm ci` on Linux, which is the only check that matters. It is noisier
(a red run per attempt, and no deploy until green) but it is not guesswork.
Push, then read the `frontend` job. Do NOT declare a lock change safe on a
green Windows run alone; that is what produced all three occurrences.

The net diff is what to verify before merging any lock change: **zero
`node_modules/*` keys removed.** The trap always REMOVES Linux entries, so a
removal count above zero is the signature, and it is one command:

```bash
git diff <base>..<head> -- frontend/package-lock.json | grep -E '^-\s+"node_modules/' | sort > /tmp/r
git diff <base>..<head> -- frontend/package-lock.json | grep -E '^\+\s+"node_modules/' | sort > /tmp/a
comm -23 /tmp/r /tmp/a   # must be EMPTY
```

### Fifth occurrence, caught BEFORE the push (2026-09-09)

The check above is worth running because it works. Adding a single dev
dependency — `npm install --save-dev axe-core` on Windows — removed
`@emnapi/runtime` in the same breath. That is the exact package a commit two
hours earlier (`c1d3d2e fix(ci): keep optional linux dependency in lockfile`)
had just put back after occurrence four.

    RIMOSSE: "node_modules/@emnapi/runtime"
    AGGIUNTE: "node_modules/axe-core"

So the rule is stronger than "be careful with `npm audit fix`": **any** npm
write on Windows can drop the Linux half, including a routine
`install --save-dev` of one unrelated package. Run the removal check after
every one of them.

**The repair, when Docker is unavailable and only one entry was lost.** Do not
regenerate the lock. Take the removed block verbatim out of `git show
HEAD:frontend/package-lock.json`, re-insert it in alphabetical position, assert
the file still parses as JSON, then re-run the removal check and `npm ci`. The
net diff is then the one package you meant to add and nothing else, which is
the only shape that cannot regress CI.


### Better, when it is ONE transitive package: edit the three fields

The recipe above regenerates the whole lock and needs Docker running. For a
single advisory on a transitive dependency there is a smaller move that cannot
break the superset, because it never touches it:

1. Let npm compute the new entry somewhere disposable —
   `npm update <pkg> --package-lock-only` — and copy the `version` /
   `resolved` / `integrity` it produced.
2. `git checkout -- frontend/package-lock.json` to get the known-good lock
   back.
3. Write those three fields into that package's entry and nothing else.
4. `npm ci` + `npm run build` + `npm run test:run` on Windows, and run the
   gate the way CI does:
   `npm audit --json --omit=dev > /tmp/a.json; node security/audit-gate.mjs /tmp/a.json`

The diff is three lines and every other byte is the lock CI already passes
with, so `npm ci` on Linux cannot regress. Applied for nanoid 3.3.16 -> 3.3.18
on 2026-08-20; the ordinary `npm update` on Windows had dropped
`@emnapi/core` and `@emnapi/runtime` (the exact packages in the failure
message above), and `--os=linux --cpu=x64` restored only the first.

Only valid when the bump stays INSIDE the existing semver range — nanoid was
`^3.3.12` under postcss, so nothing else in the tree had to move. If the fix
needs a range change in package.json, use the full Docker recipe.

---

## ⚠️ Checking CI: `gh run list` serves stale results

Cost time twice in one session (2026-08-26). `gh run list --branch cloud` kept
returning runs from six days earlier while a fresh run was already finished,
and once returned a run id from a completely different day. Do not trust it.

Ask the API instead — it has been correct every time:

```bash
gh api "repos/Milomitic/finance-alert/actions/runs?per_page=5"   --jq '.workflow_runs[] | "\(.created_at)  \(.head_sha[0:8])  \(.event)  \(.status)/\(.conclusion)"'
# or for one commit:
gh api "repos/Milomitic/finance-alert/actions/runs?head_sha=$(git rev-parse HEAD)" --jq .total_count
```

⚠️ **`gh run watch --exit-status` non e' un'alternativa: ha restituito 0 su una
run FALLITA** (2026-09-12, run 34698869490, `conclusion: failure` su trivy).
Blocca fino alla fine, il che e' utile, ma il suo codice di uscita non va letto
come l'esito. L'unica lettura affidabile e' la lista dei job, che dice anche
QUALI sono stati saltati — e `gitops` saltato significa che non e' stato
rilasciato niente:

```bash
gh api "repos/Milomitic/finance-alert/actions/runs/<id>/jobs"   --jq '.jobs[] | "\(.conclusion // .status)\t\(.name)"'
```

### ⚠️ `head_sha` vuole lo SHA INTERO, e con quello corto risponde VUOTO (2026-09-19)

Settima istanza di «uno strumento risponde pulito e falso», e costata venti
minuti di attesa a vuoto. `actions/runs?head_sha=0bf2ba18` non e' un errore:
e' una lista VUOTA, perche' l'API confronta i quaranta caratteri e non fa
prefisso. In uno script che ne estrae l'id, la variabile resta vuota, l'URL
successivo diventa `.../runs//jobs` e ogni giro stampa `404` — cioe' il
sintomo indica la rotta sbagliata invece del parametro sbagliato.

    gh api "repos/.../actions/runs?head_sha=$(git rev-parse HEAD)"   # SI
    gh api "repos/.../actions/runs?head_sha=$(git rev-parse --short HEAD)"  # lista vuota

⚠️ Il ciclo di attesa va scritto in modo che una lista vuota lo FERMI. Un
`for` che ripete sessanta volte una chiamata con l'id vuoto non sta
aspettando la CI: sta aspettando niente, e lo fa con l'aria di funzionare.

### ⚠️ Una advisory nuova su un TRANSITIVO ferma il rilascio (2026-09-19)

`gitops` porta `needs: [image, audit, image-scan]`, quindi `dependency audit`
rosso salta il bump del tag. Il commento sopra quel job in `ci.yml` diceva il
contrario — «does NOT gate deploys» — ed era rimasto indietro rispetto alla
riga che l'aveva cambiato; corretto il 2026-09-19.

Ne segue che una CVE pubblicata durante la notte su un pacchetto che nessuno
ha toccato basta a fermare un rilascio, e il primo istinto («cosa ho aggiunto
io?») e' tempo perso: si legge la corsa PRECEDENTE, e se era verde la causa e'
a monte. La correzione minima per un transitivo senza vincolo in `pyproject`
e' `uv lock --upgrade-package <nome>`: diff di TRE righe — versione, sdist,
wheel — e nessun altro pacchetto che si muove. Backup del lock prima, perche'
un comando `uv` in questo repo ha gia' aggiornato di sua iniziativa un
pacchetto che nessuno aveva chiesto. E si verifica col venv SINCRONIZZATO
sulla versione nuova: `anyio` sta sotto `TestClient`, quindi una rottura si
vede nella suite solo dopo `uv sync`.

### La forma della pipeline dal 2026-09-21: tutto in parallelo, il RILASCIO aspetta

Prima: quattro job di test → immagine → trivy → bump, ~7,5 min, di cui il
percorso critico era il gate UI (~4 min) SOMMATO a build + scansione (~3 min).
Ora `image` non ha `needs`: si costruisce e si scansiona mentre girano i test,
e `bump` porta in `needs` OGNI job di test piu' `audit`, `image`,
`image-scan`. **Il cancello e' `bump`: togliere un job da quella lista vuol
dire rilasciare senza di esso.** Un commit rosso lascia nel registro
un'immagine col suo SHA che nessuno usa; `latest` si sposta solo dopo il bump.

Tre accorgimenti, ognuno misurato:

- **pytest su tutti i core** (`-n auto`, pytest-xdist + pytest-cov). 168 s in
  un processo solo. ⚠️ Con piu' processi un test che conta su cio' che un
  ALTRO test ha fatto nello stesso processo diventa una lotteria: il
  censimento degli istogrammi saltava in silenzio il tetto dei Web Vital
  (seriale 10 salti, `-n 4` 11). **Confrontare i SALTATI, non solo i
  superati**, quando si tocca la parallelizzazione: il verde non cambia.
- **Gate UI diviso su quattro macchine**, non con piu' worker sulla stessa:
  `workers: 1` resta, per la ragione scritta in playwright.config.ts. Mobile,
  tablet, e il desktop in due meta' con `--grep a11y\.spec` /
  `--grep-invert a11y\.spec` — `--grep` confronta anche il percorso del file.
  ⚠️ L'inversione e' voluta: un file di specifica nuovo cade da solo nella
  seconda meta'; un ELENCO di file lo lascerebbe fuori dal desktop in
  silenzio. Chi cambia la divisione verifica con `--list` che la somma delle
  parti sia il totale.
- **Dockerfile: niente che cambi a ogni commit sopra le dipendenze.** `ARG
  GIT_SHA` sopra `uv sync` e un `chown -R /app` finale rifacevano ~74 s su 109
  a OGNI build per un lockfile identico. Lo SHA sta ora sopra i soli COPY del
  codice, la proprieta' si da' dove i file nascono.
- **L'immagine si costruisce su un runner arm64 NATIVO** (`ubuntu-24.04-arm`,
  gratuito per i repository pubblici), non piu' sotto QEMU: la prova degli
  import valeva 60 s emulata. ⚠️ Lo stadio frontend usa `$BUILDPLATFORM`,
  quindi ora fa `npm ci` su **arm64 musl**: il lockfile deve portare i binari
  arm64-musl di ogni pacchetto nativo (oggi rolldown e lightningcss). E' un
  QUARTO ramo della regola del superset qui sopra — Windows, Linux x64 e
  ora anche Linux arm64.
- **Playwright scarica solo la «headless shell»** (`--only-shell`), in cache
  per versione; le dipendenze di sistema no, perche' i font decidono il
  layout che il gate misura.
- **Il job `frontend` e' una matrice di tre**: lint + build, e vitest in due
  meta' con `--shard`. ⚠️ L'id resta `frontend` di proposito: `bump` lo ha in
  `needs`, e una matrice sotto lo stesso id fa aspettare al rilascio tutte le
  parti. Dividere un job in job con id NUOVI li lascerebbe fuori dal
  cancello. Il costo di vitest e' la creazione degli ambienti jsdom (128 s
  sommati contro 49 s di test), e da una run all'altra oscilla fra 58 e 88 s
  a parita' di codice: e' rumore dei runner, non una regressione.

### ⚠️ "Synced + Healthy" does NOT mean your change is on screen

Cost a round-trip on 2026-09-04 ("non vedo le modifiche"). Everything looked
right and nothing was wrong:

    CI su d8ab4c6            green, all 7 jobs including image + gitops
    ArgoCD                   sync=Synced  health=Healthy  rev=d8ab4c6
    pod                      running image 025362e3   <-- the PREVIOUS one

The image tag bump is a SEPARATE COMMIT that lands AFTER the code commit — CI
can only write it once the image exists (`chore(cd): image <sha> [skip ci]`,
here `58588e5` after `d8ab4c6`). So ArgoCD reporting `Synced` at your commit
means it applied the manifests **as they were at that commit**, whose
`values-oci.yaml` still carried the PREVIOUS tag. There is always a window
where every dashboard is green and the pod runs the old image.

It resolves itself on the next poll (~3 min). To confirm or force it:

```bash
# what is ACTUALLY running — this is the check that matters
kubectl get pod -n finance-alert finance-alert-finance-alert-0   -o jsonpath='{.spec.containers[0].image}'

# force the poll instead of waiting
kubectl annotate application -n argocd finance-alert   argocd.argoproj.io/refresh=hard --overwrite
```

**Never tell the user "it is deployed" on the strength of a green CI run or an
ArgoCD status.** Compare the running image tag against the commit. The rule is
the same one as `workflow_dispatch` below: green is not deployed.

### I 404 su `/assets/*.js` subito dopo un rilascio sono una scheda VECCHIA (2026-09-29)

Una scheda aperta prima del rilascio — tipicamente la PWA sul telefono, ripresa
dal background — ha in memoria il bundle vecchio e chiede i chunk coi nomi
vecchi. Nei log e' una raffica di `GET /assets/<nome>-<hash>.js -> 404` e NON
e' un bundle rotto: quei nomi non esistono piu'. Da FA-116
`lib/ricaricaDopoRilascio.ts` ricarica la pagina su `vite:preloadError`, una
volta al minuto. ⚠️ `sw.js` e' network-first e questo caso NON lo copre:
protegge le navigazioni, non gli `import()` di un JavaScript gia' caricato.

### Un rilascio puo' ASPETTARE fino a 15 minuti: l'hook di FA-109 (2026-09-28)

Ogni sync di ArgoCD passa prima da un Job PreSync
(`charts/finance-alert/templates/hook-attesa-scansione.yaml`) che legge
`scan_running` da `/api/health` e, se c'e' una scansione in corso, aspetta fino
a `deployGate.maxWaitSeconds` (900 s) prima di lasciar applicare il chart. Un
pod che non ha ancora l'immagine nuova 5-10 minuti dopo il bump, alle 16:30 o
alle 21:30 UTC, sta probabilmente aspettando QUESTO, non e' rotto. Si legge da
Loki, perche' il Job si cancella da solo quando riesce:

    kubectl get --raw "/api/v1/namespaces/monitoring/services/loki:3100/proxy/loki/api/v1/query_range?query=%7Bnamespace%3D%22finance-alert%22%2Cpod%3D~%22.*attesa-scansione.*%22%7D&limit=10&since=1h"

⚠️ Lo script esce SEMPRE 0, e non e' un dettaglio da «sistemare»: un hook
PreSync fallito ferma la sync, e la sonda di parita' non lo vedrebbe perche'
lo StatefulSet non cambia. Per la stessa ragione l'Application porta un
`retry` (in `infra/gitops/finance-alert-app.yaml`, applicato A MANO: ArgoCD non
gestisce la propria Application).

### `workflow_dispatch` verifies but does NOT deploy

`image`, `trivy` and `gitops` all carry
`if: github.event_name == 'push' && github.ref == 'refs/heads/cloud'`. A run
started with `gh workflow run ci` therefore goes green with those three
**skipped** — tests and audits pass, no image is built and no tag is bumped,
so nothing reaches the cluster. Green is not deployed; check the job list.

If a push somehow fails to trigger CI (observed once, cause not established —
the ref had moved and no run was ever created), dispatching will not fix it.
Only another push event will build and deploy.

### ⚠️ Due chiavi `env` uguali a meno delle maiuscole: il workflow NON PARTE (2026-09-15)

`HTTPS_PROXY` e `https_proxy` nella stessa mappa `env` di un passo. GitHub
confronta i nomi senza maiuscole, rifiuta il file e non crea nessun job: la run
compare col PERCORSO del file al posto del nome del workflow, zero job,
`conclusion: failure`. Un parser YAML lo dichiara valido, perche' per YAML sono
due chiavi diverse. Se servono entrambe le forme, una sola sta nella mappa e
l'altra si esporta nello script: `export https_proxy="$HTTPS_PROXY"`.

## Test commands

- **Backend lint (GATED, and the one that's easy to forget)**:
  `cd backend && ./.venv/Scripts/ruff.exe check app tests`
  CI runs ruff BEFORE pytest and a lint error fails the job without a single
  test running — so a green local pytest tells you nothing about the gate.
  Cost a red CI on 2026-09-02 (`fc3ee7c`): an `import pytest` inserted at line
  1, ahead of `import pandas`. Note the scope is **`app tests`**, not `.` —
  `backend/scripts/` is deliberately outside the gate and has a pre-existing
  I001 that is NOT yours to fix; `ruff check .` will report it and mislead you.
- **Backend**: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/ -x -q`
  (1756+ tests, runs in ~35s)
- **Frontend tests**: `cd frontend && npm run test:run` (152 tests, ~5s)
- **Frontend hook gate**: `cd frontend && npm run lint:hooks` (see below — clean
  output and exit 0 is the only acceptable result)
- **Frontend build/typecheck**: `cd frontend && npm run build`
  (also: `npx tsc -b` for type-only check)
- **Tipi generati (FA-111)**: dopo aver cambiato un modello Pydantic che l'API
  espone, o un `export interface`/`type` sotto `frontend/src`,
  `cd backend && ./.venv/Scripts/python.exe -m app.scripts.genera_tipi_frontend`.
  `tests/test_tipi_frontend.py` fallisce se `schema.gen.ts` o
  `tipi.verifica.ts` sono indietro; `npm run build` fallisce se un tipo scritto
  a mano dichiara un campo che il server non manda. ⚠️ Il rimedio a quel rosso
  NON e' un `?` sul campo: o il server deve mandarlo (`series_stalled`, che
  l'API scartava in silenzio), o lo scrive il client e va in
  `CAMPI_DEL_CLIENT` con la ragione. Il generatore abbina PER NOME (`X` ->
  `XOut` o `X`): un tipo nuovo del frontend che coincide con un modello entra
  nei controlli da solo.
- **Single test file**: append the file path to the pytest command

### ⚠️ Il cancello del codice morto va letto con una copertura FRESCA (2026-09-18)

`dead_code_report` non misura niente: LEGGE `.coverage.json`. Eseguito senza
rigenerarlo risponde sulla copertura di ieri — e quindi, su un file scritto
cinque minuti prima, risponde «nessuna funzione nuova mai eseguita». Pulito e
falso. Costato un rosso di CI (`891a3eb4`) su `seed_asia_adr.py::run` dopo che
il controllo locale aveva detto che non c'era nulla. Si esegue **come in CI**:

```bash
cd backend && ./.venv/Scripts/python.exe -m coverage run --source=app -m pytest tests/ -q \
  && ./.venv/Scripts/python.exe -m coverage json -o .coverage.json \
  && ./.venv/Scripts/python.exe -m app.scripts.dead_code_report
```

⚠️ E NON stringere la linea di base da qui: in locale `main.py::spa_fallback`
risulta coperta perché `frontend/dist` esiste, in CI è morta. Vale la regola
già scritta sopra — una linea di base si genera DOVE viene applicata.

**Stessa famiglia, altri due modi di leggere male uno strumento**, entrambi
pagati lo stesso giorno:

- **Una pipe maschera il codice di uscita.** `mutation_probe ... | tail -28`
  restituisce l'esito di `tail`, sempre zero: la sonda aveva trovato CINQUE
  sopravvissuti nuovi e sembrava verde. Si legge `${PIPESTATUS[0]}`, o si
  scrive su file e si controlla `$?`.
- **La sonda di mutazione non si lancia mentre si modifica l'albero dei test.**
  Controlla che la suite bersaglio sia verde UNA VOLTA, all'inizio; se diventa
  rossa dopo, ogni mutante risulta «ucciso» e il rapporto è un verde che non
  significa niente. Misurato: 61 uccisi su 66 contro i 47 veri, perché nel
  frattempo avevo creato un file di test che non compilava ancora.

⚠️ `npm run lint` (the FULL config) reports **ZERO** findings, misurato
2026-09-13. Era 60 a settembre e 31 stamattina. **Un rosso li' adesso e' una
regressione, non l'arretrato** — la frase «a red result there is expected», che
questo file ha portato per mesi, non vale piu'.

`lint:hooks` gatta SETTE regole: rules-of-hooks, static-components,
set-state-in-effect, exhaustive-deps, refs, purity, immutability.

**set-state-in-effect (14) ed exhaustive-deps (9) sono a ZERO e sono entrate
nel gate** il 2026-09-13. La barra e' quella che `eslint.hooks.config.js` si e'
sempre dato: misurata a zero PRIMA, e una violazione deve rompere qualcosa che
un utente sente. Entrambe l'hanno superata con difetti veri trovati durante la
pulizia — fra gli altri, l'evidenziazione della ricerca che puntava a una riga
di una lista gia' accorciata (Invio apriva il titolo sbagliato), lo spessore
applicato a una sola delle due linee del pannello MACD, e l'orologio dell'asse
che non si accendeva passando a un intervallo intraday.

**only-export-components (25) e' a zero e NON e' gatta, deliberatamente.**
Rompe il Fast Refresh, che costa a chi sviluppa e non a chi usa: la seconda
meta' della barra di `eslint.hooks.config.js` chiede che una violazione rompa
qualcosa che un utente SENTE. Stessa ragione per cui `no-unused-vars` sta
fuori. Le 25 sono state sciolte spostando funzioni e costanti in `lib/` — il
precedente e' `NAV` -> `lib/nav.ts` — perche' un dato non e' un componente.

⚠️ E NON e' stato gatto `npm run lint` per intero, benche' oggi sia a zero: un
gate su una config che segue le `recommended` di un plugin diventa rosso quando
il plugin aggiunge una regola, cioe' su una decisione di qualcun altro e su
codice che nessuno ha toccato. Le regole si nominano una per una.

⚠️ **Nessuna delle due si chiude nel modo ovvio**, ed e' la parte che costa
tempo se non la si sa:

- `exhaustive-deps` NON si chiude aggiungendo l'oggetto mancante. Sui grafici
  avrebbe distrutto e ricostruito l'intero grafico a ogni cambio di colore,
  perdendo zoom e posizione. Si chiude estraendo la FETTA fuori dall'effetto,
  cosi' che il corpo legga esattamente cio' che dichiara.
- `set-state-in-effect` si chiude aggiornando lo stato IN RENDER (il pattern
  che React documenta per «aggiustare lo stato quando cambia una prop»), ma
  solo se il valore e' PURO: il primo tentativo su `DataSourcesCard` leggeva
  `Date.now()` in render e `react-hooks/purity` l'ha respinto. Li' la risposta
  era rimontare il componente con una `key`.

⚠️ E la trappola che ha prodotto l'unico rosso della pulizia, trovata da un
test e non a ragionamento: **un effect gira anche al PRIMO montaggio, un
aggiornamento in render guardato da `prec !== corrente` no** — se si
inizializza `prec` col valore corrente, il primo confronto e' gia' uguale e il
comportamento al montaggio sparisce. Dove il montaggio conta la guardia parte
da una sentinella (`null`/`undefined`): vedi `LogStream` e `PriceAlertDialog`.

⚠️ **The number grew from 47 and the growth was partly MINE**, which is the
thing to check first when this count moves. `Layout.tsx` gained an
`only-export-components` the moment FA-044 exported `NAV` beside the component;
it is fixed by moving the nav data to `lib/nav.ts`, which is better design
anyway — the data is not a component, and the navigation test now reads it
without mounting the app. Before treating this count as a backlog to burn down,
diff it against what the current session added.

The count read 60 on 2026-09-09 (with exhaustive-deps 15, purity 5,
immutability 1). The last two categories are now at zero and were not cleaned
deliberately — they fell out of ordinary work. **Re-count before quoting this
number**; a stale figure here is exactly the failure mode the `_RANGE_PERIODS`
note below describes, where a believable number corroborates a wrong belief.

What was cleaned on 2026-09-09, and why the rest was not: nine
`no-unused-vars` findings were placeholders this codebase already marks with a
leading underscore, so the rule was CONFIGURED to read that convention rather
than the code renamed to satisfy an unconfigured rule. Two `eslint-disable`
directives suppressed rules that are not enabled, so they documented a
constraint that did not exist. One ternary-as-statement became an if/else,
because in that shape a dropped `()` evaluates to a method reference and
silently does nothing. That category is now at zero and is still NOT gated —
`eslint.hooks.config.js` requires a violation to break something a user can
feel, and an unused variable does not.

---
