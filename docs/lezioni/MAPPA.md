# Mappa: dal CLAUDE.md unico ai file per area

Fino al 2026-12-21 il `CLAUDE.md` della radice conteneva tutto (4.172 righe, 234.170
byte, ~89.000 token) e si caricava intero in ogni sessione. Ora la radice tiene solo ciò
che serve sempre, ogni area ha il suo `CLAUDE.md` condensato, e le 40 sezioni originali
stanno parola per parola nei file di storia di questa cartella, che non si caricano da soli.

Questa tabella dice, per ogni sezione originale, dove sta la regola condensata (file e
intestazione `##`) e dove sta la storia completa. Una sezione può aver dato regole a più
file: il primo è quello principale. Il preambolo del vecchio file sta in `comuni.md`.

| # | Sezione originale | Regole condensate | Storia |
|---|---|---|---|
| 1 | ✅ Commit & push automatically (standing user instruction, 2026-05) | `CLAUDE.md` § Commit e push (istruzione permanente dell'utente); `charts/CLAUDE.md` § Valori e segreti | `comuni.md` |
| 2 | ⚠️ Backend restart: ignore the OLD task's "failed" notification | `backend/CLAUDE.md` § Backend locale: riavvio di uvicorn; `frontend/CLAUDE.md` § Prima di dire «pronto» | `backend.md` |
| 3 | ⚠️ `npm audit fix` / `npm install` on Windows breaks `npm ci` on Linux | `frontend/CLAUDE.md` § Lockfile npm: superset multipiattaforma; `CLAUDE.md` § Regole che fanno danni anche lanciando solo comandi | `comuni.md` |
| 4 | ⚠️ Checking CI: `gh run list` serves stale results | `CLAUDE.md` § Controllo della CI e del rilascio, § Modificare la CI e il Dockerfile; `charts/CLAUDE.md` § Hook PreSync di attesa scansione (FA-109); `frontend/e2e/CLAUDE.md` § Che cosa misura, e che cosa no; `frontend/CLAUDE.md` § Pagine e componenti | `comuni.md` |
| 5 | ⚠️ Un passo periodico NON puo' essere un livello Docker senza un ingresso che cambi (2026-09-12) | `CLAUDE.md` § Modificare la CI e il Dockerfile | `infrastruttura.md` |
| 6 | I presidi di verifica: che cosa c'e', e che cosa NON prova (2026-09-12) | `backend/app/scripts/CLAUDE.md` § I presidi di verifica, e che cosa NON provano, § Sonda di mutazione (`mutation_probe`); `charts/CLAUDE.md` § Pod e sonde, § Drill di ripristino; `frontend/e2e/CLAUDE.md` § Che cosa misura, e che cosa no; `backend/app/signals/CLAUDE.md` § Difetti già trovati, da non reintrodurre; `backend/CLAUDE.md` § Orari, thread d'avvio, test Python; `infra/CLAUDE.md` § Osservabilità; `CLAUDE.md` § Principi trasversali | `cancelli-verifica.md` |
| 7 | ⚠️ «L'app non si apre» da casa = l'IP pubblico e' cambiato (2026-10-20) | `infra/CLAUDE.md` § Rete e accesso al nodo; `CLAUDE.md` § Produzione in breve | `infrastruttura.md` |
| 8 | Server MCP locale, in sola lettura (2026-11-06) | `mcp/CLAUDE.md` (file intero) | `infrastruttura.md` |
| 9 | ⚠️ Do NOT `chmod 600` the node's kubeconfig (2026-09-09) | `infra/CLAUDE.md` § Rete e accesso al nodo | `infrastruttura.md` |
| 10 | Telegram: the app and Alertmanager share ONE bot (2026-09-09) | `infra/CLAUDE.md` § Telegram: un bot per due; `backend/CLAUDE.md` § Denaro, valute, catalogo, notifiche | `infrastruttura.md` |
| 11 | axe runs in CI, and what a green run does NOT mean (2026-09-09) | `frontend/CLAUDE.md` § Accessibilità: axe in jsdom | `frontend.md` |
| 12 | Endpoint latency: what it actually is, and why it was unreadable (2026-09-09) | `backend/CLAUDE.md` § Metriche e latenza; `infra/CLAUDE.md` § Osservabilità | `backend.md` |
| 13 | Ingress rate limit: 50/s, burst 100 — and how to test one (2026-09-09) | `charts/CLAUDE.md` § Rate limit d'ingresso | `infrastruttura.md` |
| 14 | Node disk: 82% full, and that is monitored (2026-09-09) | `infra/CLAUDE.md` § Terraform e disco del nodo, § Osservabilità | `infrastruttura.md` |
| 15 | Database migrations (alembic) | `backend/CLAUDE.md` § Database e migrazioni, § Orari, thread d'avvio, test Python | `backend.md` |
| 16 | Universe pruned 1494 → 1000 (2026-06-18) | `backend/app/scripts/CLAUDE.md` § Catalogo e universo | `riparazione-dati.md` |
| 17 | Unrepaired splits inside the stored history (tooling EXISTS — 2026-09) | `backend/app/scripts/CLAUDE.md` § Riparazione delle serie di prezzo | `riparazione-dati.md` |
| 18 | Catalog ticker rows — duplicates RESOLVED (2026-05) | `backend/CLAUDE.md` § Denaro, valute, catalogo, notifiche; `backend/app/scripts/CLAUDE.md` § Catalogo e universo | `riparazione-dati.md` |
| 19 | One palette per meaning: rose/emerald = direction, red = broken (2026-09-08) | `frontend/CLAUDE.md` § Colori, valuta, unità | `frontend.md` |
| 20 | Money on screen: one owner, and the two ways to get it wrong (2026-09-10) | `frontend/CLAUDE.md` § Colori, valuta, unità; `backend/CLAUDE.md` § Denaro, valute, catalogo, notifiche | `frontend.md` |
| 21 | ⚠️ Il consenso macro e la serie FRED non sono la stessa misura (2026-10-11) | `backend/CLAUDE.md` § Calendario macro e consenso | `backend.md` |
| 22 | Units are the third recurring defect class, after palettes and rates (2026-09-10) | `frontend/CLAUDE.md` § Colori, valuta, unità | `frontend.md` |
| 23 | When space runs out, the IDENTITY gives way and the decoration survives (2026-09-10) | `frontend/CLAUDE.md` § Layout: identità, larghezza mobile, `title=` | `frontend.md` |
| 24 | Un seme SEMINATO non basta: conta il NUMERO di estrazioni (2026-09-13) | `backend/app/scripts/CLAUDE.md` § Seme del gate e2e (`seed_e2e`); `frontend/e2e/CLAUDE.md` (tutte le sezioni); `frontend/CLAUDE.md` § Colori, valuta, unità, § Pagine e componenti | `cancelli-verifica.md` |
| 25 | Larghezza su mobile: il difetto c'e, ma il CONTROLLO ovvio non lo vede (2026-09-12) | `frontend/CLAUDE.md` § Layout: identità, larghezza mobile, `title=` | `frontend.md` |
| 26 | `title=` e una spiegazione che su un telefono NON esiste (2026-09-12) | `frontend/CLAUDE.md` § Layout: identità, larghezza mobile, `title=` | `frontend.md` |
| 27 | Frontend tone classes (Tailwind purger) | `frontend/CLAUDE.md` § Colori, valuta, unità | `frontend.md` |
| 28 | Tre trappole dell'armamentario, non del prodotto (2026-09-11) | `frontend/CLAUDE.md` § Test che non siano veri di niente, § Accessibilità: axe in jsdom; `backend/CLAUDE.md` § Orari, thread d'avvio, test Python; `CLAUDE.md` § Regole che fanno danni anche lanciando solo comandi | `frontend.md` |
| 29 | ⚠️ Un thread lanciato dall'avvio dell'app sopravvive al test che l'ha avviato (2026-11-14) | `backend/CLAUDE.md` § Orari, thread d'avvio, test Python | `backend.md` |
| 30 | Leggere metriche IN-PROCESS dal pod: serve HTTP, non `kubectl exec python` (2026-09-11) | `backend/CLAUDE.md` § Metriche e latenza; `CLAUDE.md` § Produzione in breve | `backend.md` |
| 31 | ⚠️ Tre strumenti che rispondono in modo pulito e FALSO (2026-09-14) | `CLAUDE.md` § Comandi dei test; `frontend/CLAUDE.md` § Prima di dire «pronto», § Strumenti locali; `backend/CLAUDE.md` § Orari, thread d'avvio, test Python | `frontend.md` |
| 32 | Test commands | `CLAUDE.md` § Comandi dei test; `frontend/CLAUDE.md` § Lint e hook; `backend/app/scripts/CLAUDE.md` § Codice mai eseguito, § Sonda di mutazione | `comuni.md` |
| 33 | ⚠️ White screen = a component threw during render. READ THE CONSOLE FIRST. | `frontend/CLAUDE.md` § Schermo bianco: leggi la console PRIMA, § Lint e hook, § Test che non siano veri di niente, § Strumenti locali | `frontend.md` |
| 34 | Stock detail card layout (the one that always tries to break) | `frontend/CLAUDE.md` § Pagine e componenti | `frontend.md` |
| 35 | Indicator periods are FIXED, not adaptive (reversed — read this) | `backend/app/signals/CLAUDE.md` § Periodi degli indicatori: FISSI | `motore.md` |
| 36 | Alert dual-timestamp model | `backend/app/signals/CLAUDE.md` § Un alert è una riga VIVA; `frontend/CLAUDE.md` § Pagine e componenti | `motore.md` |
| 37 | Read/unread alert system was removed | `frontend/CLAUDE.md` § Pagine e componenti | `frontend.md` |
| 38 | Typed upstream error hierarchy (`app/core/errors.py`) | `backend/CLAUDE.md` § Errori upstream tipizzati | `backend.md` |
| 39 | Two-tier cache: in-memory L1 + persistent L2 (`fetch_cache` table) | `backend/CLAUDE.md` § Cache a due livelli | `backend.md` |
| 40 | Scoring architecture: 3 orthogonal lenses (2026-05 redesign) | `backend/app/signals/CLAUDE.md` (tutte le sezioni); `backend/CLAUDE.md` § Script e dati; `CLAUDE.md` § Principi trasversali | `motore.md` |

## Che cosa è cambiato rispetto al testo originale

Le regole condensate correggono alcuni dati che il vecchio file riportava superati; la
storia resta com'era. Elenco completo, con le ragioni, nella descrizione della pull request
che ha introdotto questa struttura. In breve:

- `npm install` nel worktree per ripristinare `.bin/` → `npm ci` (non riscrive il lockfile).
- «The DB engine is SQLite» → la produzione è Postgres; SQLite per test e sviluppo locale.
- Conteggi dei test (1756+, 152) tolti: invecchiano a ogni commit.
- Disco del nodo all'82-86% → boot volume da 100 GB, root circa al 31%.
- «Only FIVE services» sollevano gli errori tipizzati → anche i servizi eToro.
- Gate degli hook a «una» o «due» regole → sette regole.
- `confidence` alias «in via di ritiro» → presente solo negli snapshot vecchi.
- Riga di tre schede nel dettaglio titolo → quattro schede, riga alta 520px.
- `telegram_push_signals` → il setting si chiama `telegram_push_per_signal`.
- `score_service.py` → pacchetto `score_service/`.
- Elenco di file CRLF (fra cui `SetupsPage.tsx`, che non esiste più) → l'indice è tutto LF.
- `2>nul` nel ciclo di attesa dell'health → `2>/dev/null` (Git Bash).
- Nuovo: un push di soli `**/*.md` o `docs/**` non avvia la CI (`paths-ignore`).
