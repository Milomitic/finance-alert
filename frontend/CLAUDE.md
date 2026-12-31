# Frontend — regole operative

Si carica quando leggi un file sotto `frontend/`. Sono regole condensate: il
perché completo sta nella storia citata in ogni gruppo (`docs/lezioni/`, non si
carica da sola). Il gate Playwright ha il suo file: `frontend/e2e/CLAUDE.md`.

## Prima di dire «pronto»
Storia: docs/lezioni/backend.md § «FastAPI serves a pre-built frontend bundle», § «Agent operating rule»; docs/lezioni/frontend.md § «TRASPILA senza fare typecheck».

- **`npm run build` (`tsc -b && vite build`) è il vero controllo dei tipi.** Vitest
  traspila con esbuild senza typecheck: un errore di tipo in un test è invisibile a
  `npm run test:run`. Dopo aver aggiunto o modificato un file TSX, test compresi,
  gira `npm run build` — non `npx tsc -b` (incrementale: non controlla un file che
  prima non esisteva) e non `test:run`. In CI il build gira in due job (`frontend` e
  `ui-gate`). Nei log si cerca `TS[0-9]{4}` e `##[error]`, non «error»: i
  `ReferenceError: EventSource is not defined` di jsdom sono rumore.
- Un errore di build causato dalla TUA modifica va corretto prima di dire «fatto»;
  uno preesistente si dichiara.
- **Se in questa sessione l'app gira in locale su :8000**, lì FastAPI serve
  `frontend/dist` (montato da `backend/app/main.py`) e non vede le modifiche finché
  non ricostruisci; :5173 (`npm run dev`) le vede via HMR. L'utente prova di solito
  su :8000. Dopo ogni commit che tocca la sorgente frontend:
  ```bash
  git diff --name-only HEAD~1 HEAD | grep -qE '^frontend/(src|public|index\.html|vite\.config|package(-lock)?\.json|tsconfig)' && echo "FE toccato: ricostruire"
  stat -c '%y' frontend/dist/index.html     # più vecchio della sorgente modificata? ricostruisci
  cd frontend && npm run build               # atteso «✓ built in ~1s», index.html e asset con hash nuovi
  grep -c "<stringa-distintiva>" frontend/dist/assets/index-*.js   # 0 = bundle vecchio
  ```
  Vite minifica: si cercano letterali singoli, non frasi. Poi si chiede un **hard
  reload** (Ctrl+Shift+R), non F5: la pagina può tenere in memoria l'index vecchio.
- Vite (chokidar) può perdere eventi su Windows ma l'utente se ne accorge e F5
  risolve: ci si fida dell'HMR. Solo se dopo F5 la pagina resta vecchia si riavvia:
  `netstat -ano | findstr :5173 | findstr LISTENING`, `taskkill //PID <PID> //T //F`,
  `cd frontend && npm run dev` in background. Vite ascolta su `::1`: prova da
  `http://localhost:5173/`, non da `127.0.0.1`.
- **Worktree senza `node_modules/.bin/`** («"tsc" non è riconosciuto»; il pacchetto
  c'è, manca lo shim): `cd frontend && npm ci`. **Non `npm install`**: riscrive il
  lockfile col solo ramo Windows (sezione sotto).

## Lockfile npm: superset multipiattaforma
Storia: docs/lezioni/comuni.md § «npm audit fix», § «Third occurrence», § «Fifth occurrence», § «Better, when it is ONE transitive package», § «La forma della pipeline».

- `frontend/package-lock.json` deve portare i binari opzionali di **Windows
  (sviluppo), Linux x64 (CI) e Linux arm64 musl** (lo stadio frontend del Dockerfile
  fa `npm ci` su arm64 musl: oggi rolldown e lightningcss). **Qualunque scrittura
  npm su Windows** — `npm install`, `npm audit fix`, `npm update`, perfino un
  `npm install --save-dev` di un pacchetto estraneo — può togliere il ramo Linux.
  Il guasto si vede solo in CI («npm ci can only install packages when your
  package.json and package-lock.json are in sync», poi
  `Missing: @emnapi/core@… from lock file`). In locale `npm ci`, build e test
  passano lo stesso. Il job `frontend`
  è in `needs` di `bump` (niente rilascio) e il lock rotto rompe anche la build
  dell'immagine.
- **Dopo OGNI scrittura npm, il controllo delle rimozioni deve stampare vuoto** (la
  trappola TOGLIE sempre voci Linux):
  ```bash
  git diff <base>..<head> -- frontend/package-lock.json | grep -E '^-\s+"node_modules/' | sort > /tmp/r
  git diff <base>..<head> -- frontend/package-lock.json | grep -E '^\+\s+"node_modules/' | sort > /tmp/a
  comm -23 /tmp/r /tmp/a   # deve essere VUOTO
  ```
- Ricetta completa, con Docker acceso; si committa il lock solo se passano entrambi
  i `npm ci`:
  ```bash
  cd frontend
  npm install            # o npm audit fix — la metà Windows
  MSYS_NO_PATHCONV=1 docker run --rm -v "$PWD:/app" -w /app node:20-alpine npm install --package-lock-only --no-audit --no-fund
  MSYS_NO_PATHCONV=1 docker run --rm -v "$PWD:/app" -w /app node:20-alpine npm ci
  npm ci                 # lato Windows
  ```
- Senza Docker **la CI è un rilevatore valido** (fa un `npm ci` pulito su Linux):
  spingi e leggi il job `frontend`, al prezzo di una run rossa per tentativo. Mai
  dichiarare sicuro un lock su una run Windows verde. Leggi ogni volta l'errore
  vero: `@emnapi/core` porta un `@emnapi/wasi-threads` annidato suo, quindi
  rimettere i pacchetti «noti» non basta.
- Se manca UNA voce: non rigenerare. Copia il blocco rimosso da
  `git show HEAD:frontend/package-lock.json`, reinseriscilo in ordine alfabetico,
  verifica che il file sia JSON valido, rilancia il controllo delle rimozioni e
  `npm ci`. Il diff netto deve essere il solo pacchetto voluto.
- Advisory su UN transitivo che resta dentro il range semver esistente: calcola la
  voce nuova in un posto usa-e-getta (`npm update <pkg> --package-lock-only`),
  copiane `version`/`resolved`/`integrity`, riporta il lock a HEAD
  (`git checkout -- frontend/package-lock.json`: qui si vuole proprio HEAD), scrivi
  quei tre campi e nient'altro. Poi `npm ci`, `npm run build`, `npm run test:run` e
  il gate come in CI: `npm audit --json --omit=dev > /tmp/a.json; node security/audit-gate.mjs /tmp/a.json`.
  Se serve cambiare un range in `package.json`: ricetta Docker completa.
- Non installare `@types/node` per tipare `process` nei test (è una scrittura npm):
  bastano tre righe di dichiarazione con un cast su `globalThis`, vedi
  `earningsProximity.test.ts`.

## Schermo bianco: leggi la console PRIMA
Storia: docs/lezioni/frontend.md § «White screen», § «Now guarded», § «Writing tests that can actually see».

- Pagina bianca = un componente ha lanciato durante il render: senza un error
  boundary sopra, React smonta l'intero albero. La causa è nominata con precisione
  nella **console del browser** (componente, indice dell'hook, transizione):
  leggila prima di formulare qualunque ipotesi. Ciò che era a schermo un attimo
  prima sembra il colpevole e di solito non lo è (costate due correzioni sbagliate
  e due revert di codice innocente).
- Ogni hook sta prima di ogni `return` anticipato. Caso reale: `useIsPhone()` in
  `RunProgressToast` dopo tre `return null` → 7 hook da nascosto, 8 da visibile.
- Tre presidi, da non smontare: `npm run lint:hooks` gatto in CI; `ErrorBoundary` in
  `Layout.tsx` attorno all'outlet delle rotte con `key={location.pathname}` (un
  boundary non si resetta da solo) e attorno ai due toast globali con
  `fallback={null}`; i test frontend girano in CI.
- Un test che rende il componente in UNO stato non vede un errore d'ordine degli
  hook: rendilo attraverso la TRANSIZIONE, nei due versi (`RunProgressToast.test.tsx`).
  React lo segnala con `console.error`, non con un'eccezione: si asserisce su uno spy.

## Lint e hook
Storia: docs/lezioni/comuni.md § «Test commands»; docs/lezioni/frontend.md § «The gated lint config», § «`React.memo` does nothing».

- `npm run lint` (configurazione completa) è a **zero**: un rosso lì è una
  regressione, non arretrato. Se un conteggio cresce, confrontalo prima con ciò che
  la sessione corrente ha aggiunto. Riconta prima di citare un numero.
- `npm run lint:hooks` (`eslint.hooks.config.js`) è il gate di CI su **sette** regole:
  rules-of-hooks, static-components, set-state-in-effect, exhaustive-deps, refs,
  purity, immutability. Una regola entra nel gate solo se misurata a zero PRIMA e se
  una sua violazione rompe qualcosa che un utente sente.
- **Fuori dal gate, di proposito**: `only-export-components` (a zero; rompe il Fast
  Refresh, che costa a chi sviluppa: si scioglie spostando dati e funzioni in `lib/`,
  come `NAV` → `lib/nav.ts`), `no-unused-vars` (configurata sulla convenzione del
  prefisso `_`) e `npm run lint` intero (segue le `recommended` di un plugin, che
  diventerebbero rosse per decisioni altrui). Le regole del gate si nominano una per una.
- `exhaustive-deps` non si chiude aggiungendo l'oggetto mancante (sui grafici
  ricostruirebbe tutto a ogni cambio di colore, perdendo zoom e posizione): si
  estrae la FETTA fuori dall'effetto, così il corpo legge ciò che dichiara.
- `set-state-in-effect` si chiude aggiornando lo stato IN RENDER solo con valori
  PURI (`Date.now()` in render lo respinge `react-hooks/purity`); altrimenti si
  rimonta il componente con una `key`. ⚠️ Un effect gira anche al PRIMO montaggio,
  un aggiornamento in render guardato da `prec !== corrente` no: dove il montaggio
  conta, la guardia parte da una sentinella (`null`/`undefined`) — vedi `LogStream`
  e `PriceAlertDialog`.
- `static-components`: un componente dichiarato nel corpo di un altro è un TIPO
  nuovo a ogni render (sottoalbero distrutto, focus su `<body>`). Unico falso
  positivo ammesso: `const Icon = getSectorIcon(x)` in `SectorDetailPage` (lookup in
  una mappa di modulo); non aggiungere altri disable senza verificare che sia
  davvero un lookup.
- `React.memo` non serve con chiavi instabili (una chiave cambiata è un elemento
  nuovo, non un re-render): prima identità stabile, poi memo — e spesso l'identità
  va data dove nasce il buffer (`usePlatformHealthStream`). Memo è puro costo se una
  prop si ricostruisce a ogni render. Il memo delle righe dello screener è
  **CHIUSO**, non rimandato: non riaprirlo come lavoro di prestazioni senza misurare
  (il guadagno citato era dedotto, non misurato; memo non tocca il costo di montaggio).
- In CI la durata di vitest oscilla fra 58 e 88 s a parità di codice: è rumore dei
  runner, non una regressione.

## Test che non siano veri di niente
Storia: docs/lezioni/frontend.md § «Two ways a regression test passes», § «Tre trappole dell'armamentario», § «Node 25's `localStorage`».

- **Conferma che un test di regressione fallisca col difetto reintrodotto**: togli
  la correzione su una COPIA, esegui, ripristina dalla copia (mai con
  `git checkout --`: torna a HEAD e distrugge il lavoro non in indice).
- Identità di un nodo DOM: `toBe`, non `toEqual` (un nodo rimontato è
  strutturalmente identico e `toEqual` passa col difetto dentro).
- «Ogni X ha la proprietà P» vuole un pavimento sul numero di X
  (`toBeGreaterThanOrEqual(n)`): `StockFiltersCard` ha tre aree su quattro chiuse e
  un montaggio nudo rende quasi niente. Prima si aprono le aree.
- `vi.fn()` che lancia (o rende una promise già rifiutata) fa fallire il test anche
  se l'errore è gestito. **Il finto restituisce sempre, a lanciare è il guscio**, con
  un commento sul posto perché nessuno lo «semplifichi» (esempio vivo:
  `SourceDegradedNote.test.tsx`):
  ```ts
  vi.mock("@/api/x", async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    fetchThing: async (a: string) => { const r = fetchMock(a); if (r instanceof Error) throw r; return r; },
  }));   // nel test: fetchMock.mockReturnValue(new Error("boom"))
  ```
  Per una query in errore aspetta lo STATO
  (`qc.getQueryState(key)?.status === "error"`), non la chiamata del mock.
- Giorni fra due date: `Date.parse("2026-09-18")` è mezzanotte UTC, «oggi» con
  `setHours(0,0,0,0)` è mezzanotte locale; in UTC (cioè in CI) `Math.floor` e
  `Math.round` coincidono e il test è vacuo. **Imponi il fuso**:
  `const env = nodeEnv(); const tz = env.TZ; try { env.TZ = "America/New_York"; vi.setSystemTime(...); … } finally { env.TZ = tz; }`.
  `Math.round` di un valore in (-0.5, 0) vale `-0`, e `Object.is(-0, 0)` è falso.
- Node 25 ha un `localStorage` globale ROTTO che sotto vitest sostituisce quello di
  jsdom (anche `window.localStorage`); i try/catch del codice lo ingoiano e un test
  di persistenza passa senza salvare niente. `src/test/setup.ts` installa uno
  `Storage` in memoria su `globalThis` e `window`, svuotato nell'`afterEach`: non
  toglierlo. Le asserzioni su ciò che SOPRAVVIVE a un ricaricamento hanno senso
  solo con questo.

## Accessibilità: axe in jsdom
Storia: docs/lezioni/frontend.md § «axe runs in CI», § «axe tollera», § «Il nome di una scheda».

- axe gira dentro vitest (`*.axe.test.tsx`, helper e ragioni in `src/test/axe.ts`),
  quindi nel job `frontend` senza toccare il workflow. Superfici coperte: `Layout`
  e `StockFiltersCard`, entrambe a zero.
- jsdom non carica fogli di stile, quindi axe qui **non vede** contrasto,
  dimensione dei bersagli tattili, visibilità del focus, `display:none` contro
  `sr-only`. Vede la metà strutturale: nomi accessibili, ARIA, id duplicati, campi
  senza etichetta, ordine dei titoli. Un verde è un pavimento, mai WCAG AA; il resto
  lo misura il gate Playwright.
- Regole spente con ragione: `color-contrast` (senza stili rende «incomplete»,
  rumore che insegna a scorrere) e `region` (proprietà di una pagina intera). Non
  spegnerne altre per far passare.
- Un controllo negativo pretende che axe SEGNALI un bottone senza nome: senza, ogni
  verde potrebbe essere uno scanner mal configurato.
- `aria-controls` verso un id inesistente è tollerato da axe solo con
  `aria-expanded` (pannello non ancora montato, come nei popover). Un gruppo di tab
  senza tabpanel non è un gruppo di tab: un controllo segmentato sono bottoni con
  `aria-pressed`. Il test che lo sorveglia va ristretto al proprio controllo (non ai
  popover corretti di altri).
- Il titolo di una scheda è la sua IDENTITÀ e resta fermo; ciò che appartiene alla
  vista (es. il conteggio) varia. Il gate e2e localizza le schede per titolo.

## Colori, valuta, unità
Storia: docs/lezioni/frontend.md § «One palette per meaning», § «Money on screen», § «Units are the third», § «Frontend tone classes»; docs/lezioni/cancelli-verifica.md § «E il difetto vero».

- **`rose`/`emerald` = direzione di mercato** (giù/su); **`red`/`green` = qualcosa
  di rotto** (errori, scansioni fallite, livelli CRITICAL, «non trovato»). Mai due
  palette per lo stesso significato. I `red-*` rimasti sono tutti semantica d'errore:
  se il loro numero cresce, qualcuno ha colorato di rosso un movimento di prezzo.
  `rose-600` su bianco vale 4,70 (soglia AA 4,5): non scurire lo sfondo dietro.
  Rinominando, aggiorna i commenti accanto (`MicroDataCard`: `GOOD`/`BAD`/`WARN`).
- Le mappe di toni (`lib/alertMeta.ts`, `SCORE_TEXT_TONE` e simili) restano
  `Record<Tone, string>` di **letterali**: il purger di Tailwind vede solo
  letterali, e una classe composta a runtime sparisce dal build di produzione
  (invisibile in dev). Vale anche per le griglie responsive
  (`` `sm:grid-cols-[${cols.join("_")}]` `` viene scartata): una forma, un letterale.
- Il contrasto di un colore che dipende da una soglia sui dati si **calcola sui
  token** (`scoreMeta.contrasto.test.ts`: aritmetica WCAG con controllo negativo e
  deroga dichiarata), non si cerca nel DOM: il gate vede solo i colori che i dati di
  quella corsa fanno comparire. Bocciati su fondo scheda: `amber-600` 3,19 e
  `sky-600` 4,10. Le varianti scure si muovono al contrario (non scurire
  `amber-400` su fondo scuro). Gli sfondi si prendono dai token (fondo muto vero
  `#f1f5f9` = `hsl(210 40% 96.1%)`); vitest non legge `index.css` (gli import `?raw`
  tornano vuoti), quindi i valori sono trascritti e verificati rifacendo la
  conversione HSL. La formula si verifica contro un numero noto (`rose-600` su
  bianco = 4,70).
- **Denaro: proprietario unico `lib/money.ts`** (gemello di `currency_units` nel
  backend). Mai un `$` scritto a mano: un terzo dell'universo non è in dollari.
  **Non usare `Intl` con `currencyDisplay: "narrowSymbol"`**: rende USD, HKD e AUD
  tutti come `$`. La mappa a mano è la risposta; `money.test.ts` tiene distinti i
  quattro dollari e `¥` da `CN¥`.
- **Una valuta mancante non diventa mai USD** (e una regex che pretende maiuscole
  rifiuta il `GBp` di yfinance): una valuta irrisolvibile è SCONOSCIUTA e non si
  mostra alcun simbolo. Un livello d'indice non è denaro.
- Capitalizzazioni: si ordina in USD lato server (`market_cap_usd`) e si mostra
  nella valuta propria del titolo (`formatCompactMoney` con la sua valuta); una tabella
  che ordina nel browser usa `market_cap_usd` come chiave. Le valute dei dati chiave sono
  tre e stanno in `MicroDataCard` (`Valute`): non si indovinano dal nome della cifra. I
  target dei singoli analisti sono in dollari per ogni titolo (`lib/analisti.VALUTA_TARGET`),
  il consenso no. In una trimestrale ogni cifra porta la sua: `currency`,
  `revenue_currency`, `revenue_estimate_currency`, `eps_currency`.
- Tre controlli di unità che non richiedono di leggere codice: una percentuale di
  un intero non cambia di più di 100 punti (`|delta_pp| <= 100`); due riquadri con
  etichette diverse non stampano lo stesso numero; un suffisso compatto deve
  conoscere la scala memorizzata (un valore già in migliaia non prende `K`).
  Trovato un difetto di finestra, correggi TUTTI i timeframe: il caso plausibile (60
  giorni etichettati «52 settimane») è quello creduto. Audit:
  `docs/frontend-audit-2026-09-10.md` (FA-030..039).

## Layout: identità, larghezza mobile, `title=`
Storia: docs/lezioni/frontend.md § «When space runs out, the IDENTITY», § «Larghezza su mobile», § «`title=` e una spiegazione»; docs/lezioni/cancelli-verifica.md § «`flex-wrap` va messo».

- **Quando lo spazio manca cede la decorazione, mai l'identità**: nome e misura
  stanno nella stessa unità di lettura; se non ci stanno si va a capo o si impila
  (`flex-wrap`, una voce per riga, griglia a due righe sotto `sm`). Il nome non va a
  zero mentre timestamp, icone e percentuali restano `shrink-0` (`SectionTitle`,
  `EventChip`, `AllocationBars`).
- Una correzione parziale NASCONDE il difetto: quando un commento dice che è
  risolto, **rifai l'aritmetica** delle larghezze sulle soglie vere (la colonna di
  `[2fr_1fr]` è stretta da `lg` in su; il ramo a due colonne del calendario arriva a
  1440px).
- `flex-wrap` va messo a OGNI livello che può diventare una riga lunga: manda a capo
  gli elementi, non spezza un elemento più largo della riga.
- `truncate` su un flex item non scatta senza `min-w-0` (il default
  `min-width: auto` è la min-content). Un `<select>` si dimensiona sull'opzione più
  lunga: `min-w-0 max-w-full`. Un grep di `w-[NNNpx]` non trova queste cause.
- **Rilevare lo sbordo a 375px**: `document.documentElement.scrollWidth > clientWidth`
  dà SEMPRE zero (`html` e `body` sono `overflow-x: clip`; `<main>` con
  `overflow-y-auto` forza `overflow-x: auto`). Si misura contro il riquadro di `<main>`:
  ```js
  const main = document.querySelector("main");
  const limite = main.getBoundingClientRect().left + main.clientWidth;
  // offensore = right > limite+1, nessun antenato (fino a main ESCLUSO) con overflow-x
  // auto|scroll|hidden|clip, elemento visibile; si tengono solo i più ESTERNI
  ```
  La sonda del controllo negativo va DENTRO `<main>` (una appesa a `document.body`
  viene vista anche dal rilevatore rotto). Viewport: `resize_window` col preset
  **mobile** (375px, UA Android, 5 punti di tocco); una larghezza custom è stata
  accettata senza cambiare il layout — leggi `window.innerWidth` dalla pagina prima
  di crederci.
- **`title=` su touch non si apre mai**: le spiegazioni vanno in
  `components/ui/info-hint.tsx` (`TableHead` accetta `hint=`). Radix Popover, non
  Tooltip (si chiude su `pointerdown`, cioè sul tap); il click APRE e non commuta
  (col mouse `pointerenter` ha già aperto: si disinnesca il toggle interno con
  `preventDefault()`); portale e `collisionPadding` (il default 0 incolla il
  pannello al bordo tagliato). **Non convertire ciò che è un DATO**: bande di
  confidenza, minimi/massimi e «non concludente» restano a schermo (un tasso senza
  il campione rompe la regola d'onestà). Censimento in
  `components/mobileLayout.test.ts`: classi fissate alla sorgente, pavimenti sui
  conteggi, e le spiegazioni devono esistere ancora altrove.

## Pagine e componenti
Storia: docs/lezioni/frontend.md § «Stock detail card layout», § «Read/unread»; docs/lezioni/cancelli-verifica.md § «Il quarto viewport»; docs/lezioni/motore.md § «The honesty rules are enforced in the UI», § «La data UNICA»; docs/lezioni/comuni.md § «I 404 su».

- Dettaglio titolo, schede basse (FA-227): da `lg` due file da due,
  `lg:grid-cols-[3fr_2fr] lg:auto-rows-[520px]` (Fondamentali | Valutazione+KPI,
  poi News | Analisti: a quattro per fila sotto i 1920px etichette e nomi delle
  banche sparivano); la fila a quattro `[1.5fr_1fr_1fr_1fr]` torna da `over-fhd`.
  `lg:grid-cols-2`/`lg:grid-cols-1` con `lg:h-[520px]` quando lo strumento non ha
  alcune schede (`lib/schedeStrumento`, es. ETF); ogni wrapper `lg:h-full lg:min-h-0`,
  scroll interno con `flex-1 min-h-0 overflow-y-auto`. `NewsCard` da `lg` in su è
  `relative lg:h-full` con la Card `lg:absolute lg:inset-0`, così i suoi 25 elementi
  non gonfiano la riga: non disfarlo. Sotto `lg` la riga non ha un'altezza, quindi la
  Card resta in flusso (assoluta era alta 2px) e mostra 5 notizie, poi le altre.
- Riassetto oltre i 1920px: quando cambia CHI sta DOVE il ramo va in JS (con
  `hidden` resterebbero montate due copie, con due query, misurate e lette dagli
  assistivi). La soglia in `tailwind.config.js` e quella nel componente vanno
  pinnate insieme; il test che conta è il CONTEGGIO delle copie.
- Letto/non letto degli alert è stato tolto: `Alert.read_at` resta in DB e API, la
  UI non lo mostra (niente badge, filtri, azioni di massa). Non reintrodurlo senza
  richiesta esplicita. L'asse `archived_at` resta attivo.
- Data e prezzo d'ingresso di un alert: proprietari `lib/alertDates.detectionInstant`
  e `lib/alertEntry.entryPrice` (leggono `snapshot.first_emitted_at` e
  `snapshot.first_price`); mai `triggered_at` o `trigger_price`. In evidenza va la
  DATA DEL TESTO di `first_emitted_at`, non il giorno locale dell'istante. Pastiglia
  «in ritardo» da 4 giorni di calendario (`lib/alertDates.ts`), +Ng esatto nel
  tooltip. Il perché: `backend/app/signals/CLAUDE.md`.
- Onestà a schermo: la Forza non dimensiona il rischio (`lib/tradePlaybook.ts`:
  budget costante, niente `conviction`); niente filtro né ordinamento per
  Probabilità (vale una o due cifre per detector); un tasso sotto 20 casi si mostra
  come frazione grezza, un caso irrisolto come «—», mai 0%; la classifica qualità
  della home non porta un trofeo («Classifica qualità · non prevede i rendimenti»;
  `SuperinvestorPicksCard` tiene «Top picks»: sono posizioni dichiarate alla SEC).
  Tooltip unici `FORZA_TOOLTIP` e `PROBABILITA_TOOLTIP` in `lib/alertMeta.ts`.
- 404 a raffica su `/assets/*.js` subito dopo un rilascio = una scheda VECCHIA (la
  PWA ripresa dal background chiede i chunk coi nomi vecchi), non un bundle rotto.
  `lib/ricaricaDopoRilascio.ts` ricarica su `vite:preloadError`, una volta al
  minuto; `sw.js` è network-first e protegge le navigazioni, non gli `import()`.
- Durante un rilascio l'ingress risponde 503, che è una RISPOSTA: `sw.js` sui 5xx serve
  il guscio dell'app, salvato sotto UNA chiave (`/`) da qualunque pagina arrivi. Salvato
  per pagina, tornerebbe quello di settimane fa. Quando il server torna,
  `ProtectedRoute` riarma la ricarica (`riarmaRicarica`), spesa mentre era giù:
  all'arrivo della risposta, non nella pulizia di un effetto, che con le pagine
  `lazy()` gira solo dopo che il chunk vecchio è già fallito. Anche il riarmo si
  concede una volta al minuto, o due guasti insieme farebbero un ciclo di ricariche.
- Sessione (`hooks/useAuth.ts`): `null` = il server dice che non c'è (401), errore = non
  si sa. Mai mandare al login su un 5xx. Dopo l'accesso si fa `resetQueries(["me"])`, non
  `invalidate`: il vecchio `null` sopravviverebbe a un 5xx.
- A sessione finita i dati privati si tolgono dalla memoria E dal dispositivo
  (`dimenticaHome`): `avvioHome` salva in `localStorage` anche il conto. Una cache nuova
  sul dispositivo va aggiunta lì.

## Strumenti locali
Storia: docs/lezioni/frontend.md § «Local repro of a logged-in browser session», § «Il repo ha file CRLF».

- Sessione autenticata in un browser vero, senza password: il cookie si firma col
  firmatario dell'app e finisce in una pagina usa-e-getta (il token non passa mai
  dalla chat né da un echo).
  ```bash
  cd backend && ./.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000   # in background
  cd backend && ./.venv/Scripts/python.exe -c "
  import io
  from app.core.security import create_session_token
  from app.core.config import settings
  tok = create_session_token(settings.admin_username)
  io.open('../frontend/public/__dev-session.html','w',encoding='utf-8').write(
    \"<script>document.cookie='%s=%s; path=/; SameSite=Lax'</script>\" % (settings.session_cookie_name, tok))"
  cd frontend && npm run dev            # visita /__dev-session.html, poi /
  rm frontend/public/__dev-session.html # SEMPRE: contiene un token valido
  ```
  `frontend/public/` è committata: quel file non va mai committato
  (`git log --all -- frontend/public/__dev-session.html` deve essere vuoto).
- L'indice git è tutto LF (`.gitattributes`: `* text=auto eol=lf`), ma le copie di
  lavoro su Windows possono essere CRLF: uno script di sostituzione multi-riga
  conta le occorrenze (e si ferma se non sono quelle attese) e preserva i fine riga
  del file, altrimenti il diff riscrive tutto e seppellisce la modifica.
