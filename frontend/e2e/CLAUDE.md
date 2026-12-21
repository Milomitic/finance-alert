# Gate UI (Playwright) — regole operative

Si carica quando leggi un file sotto `frontend/e2e/` (vale anche
`frontend/CLAUDE.md`). Il seme dei dati del gate ha le sue regole in
`backend/app/scripts/CLAUDE.md`: leggilo prima di toccare `seed_e2e`.

## Che cosa misura, e che cosa no
Storia: docs/lezioni/cancelli-verifica.md § «I presidi di verifica», § «Il pavimento di contenuto», § «Il corollario: un cancello deve NOMINARE».

- Job `ui-gate`, su push: traboccamento a 375/768/1440, a11y con gli stili veri,
  focus, bersagli tattili. **Un solo motore (chromium)**: un difetto solo-WebKit passa.
- **Pavimento di contenuto**: ogni rotta deve aver reso un minimo di caratteri
  PRIMA che se ne misuri il layout. Senza sessione valida `ProtectedRoute` manda al
  login, ogni rotta rende 0 caratteri e le asserzioni sullo sbordo passerebbero
  misurando il nulla, per sempre.
- La fixture interroga un endpoint PROTETTO prima di ogni test e stampa la causa
  (es. `401 {"detail":"User not found"}`: il token era firmato ma in CI il database
  nasce da `create_all`). Un messaggio d'errore deve nominare la CAUSA, non il sintomo.
- Il gate stampa i SELETTORI dei criteri a11y cresciuti: undici nodi dello stesso
  token (`text-sky-600`) sono UN difetto, non undici. Se aggiungi un criterio,
  mantieni la stampa.
- `workers: 1` resta (ragione in `playwright.config.ts`). In CI il gate è diviso su
  cinque macchine: mobile, tablet, «scuro · accessibilità» (`--project=dark`) e il desktop in due metà con `--grep a11y\.spec`
  / `--grep-invert a11y\.spec` (`--grep` confronta anche il percorso del file).
  L'inversione è voluta: un file di specifica nuovo cade da solo nella seconda metà,
  mentre un ELENCO lo lascerebbe fuori in silenzio. Chi cambia la divisione verifica
  con `--list` (progetti `mobile`, `tablet`, `desktop`, `over-fhd`, `dark`) che la somma delle parti sia il totale.
- Playwright scarica solo la «headless shell» (`--only-shell`), in cache per
  versione; le dipendenze di sistema NON vanno in cache: i font decidono il layout
  che il gate misura.
- Progetto `over-fhd` (2560x1440) solo su `stock-detail-riassetto.spec.ts`: i tre
  viewport normali stanno tutti sotto la soglia di 1920px del riassetto. Lo sbordo a
  2560px sulle altre rotte non è mai stato misurato e **un cancello che nasce rosso
  viene spento**: allargarlo è una riga, ma dopo la misura.
- Il backend del gate gira senza rete (proxy su una porta chiusa e
  `SCAN_STARTUP_STALE_HOURS=0` espliciti nel job): un dato vero da Yahoo o Dataroma
  rende la misura irripetibile.

## Linea di base a11y (`a11y_baseline.json`)
Storia: docs/lezioni/cancelli-verifica.md § «Una linea di base va generata DOVE», § «Stringere una linea di base vuole DUE osservazioni».

- È la linea di base di **CI** (lo dice il campo `_ambiente`): **non si rigenera in
  locale**. In locale il calendario ha dati veri e rende un elemento interattivo in
  meno: ne uscirebbe un file più STRETTO che fa arrossire la CI su codice intatto.
- **Stringere vuole DUE osservazioni indipendenti** in CI (es. un push e un
  `workflow_dispatch`), e si cambia UN valore a mano invece di adottare in blocco la
  candidata scritta con `E2E_UPDATE_BASELINE=1` (stringerebbe anche rotte viste una
  volta sola: `/calendar` stretta da 3 a 2 su una corsa verde ha letto 3 alla successiva).
- Un rosso su rotte che il commit non tocca: prima di cercare nel codice in esame,
  sospetta il seme e l'orologio della corsa (due incidenti su corse partite poco
  dopo la mezzanotte UTC).

## Riprodurre il gate in locale (~15 minuti)
Storia: docs/lezioni/cancelli-verifica.md § «Il seme non aveva NESSUN evento», § «Il backend del gate aveva la RETE».

- Database `sqlite:///./data/e2e_gate.db`, `create_all` + `seed_e2e`, uvicorn su una
  porta libera con il proxy su `http://0.0.0.0:9` (su Windows una porta chiusa di
  `127.0.0.1` impiega ~2 s a rifiutare e tre test scadono per il tempo), cookie
  firmato con una chiave usa-e-getta, `E2E_BASE_URL` ed `E2E_SESSION_COOKIE` per
  Playwright.
- Prova che un commit è innocente: riporta A PRIMA i soli file che tocca e rilancia.
  Se il rosso resta, non è il commit.
