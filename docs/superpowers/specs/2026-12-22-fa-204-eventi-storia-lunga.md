# FA-204 — Studio: eventi con storia lunga e sorprese

Scheda d'origine: F8 e F19 in `docs/analisi-studio-2026-11-22.md`, FA-204 in
`docs/analisi-studio-mercati-2026-11-27.md`. Studio e piano del 2026-12-22.

## Obiettivo

Il modello «Attorno a un evento» (`studio_service.evento`) oggi ha poca storia:

- **Macro.** `studio_service.date_macro` legge `macro_release_dates`, che
  `app/scripts/refresh_fred.py` riempie con una finestra mobile (da un anno fa a 180 giorni
  avanti: `start = oggi − 365`, `end = oggi + 180`, righe 180-185). Il CPI ha 19 rilasci
  (scheda, misura del 27/11).
- **Trimestrali.** `date_trimestrali_e_sorprese` legge solo la cache in memoria
  (`stock_fundamentals_service._CACHE`), circa 20 trimestri per titolo.
- **Sorprese.** Le trimestrali «battute o mancate» ci sono già (EPS riportato contro
  stima, sulle ~20 in cache). Per le macro «sopra o sotto il consenso» no.

Questa voce porta tre cose: più date di rilascio macro nel passato, la sorpresa macro
(«sopra / sotto il consenso») come condizione dell'evento, e una storia più lunga delle
trimestrali con la loro sorpresa.

## Cosa NON fa

- Non prevede e non consiglia; non tocca il motore (nessun file sotto
  `backend/app/signals/`).
- Non inventa il consenso passato: `macro_consenso` esiste dall'11/10/2026 e si riempie
  indietro solo con `backfill_consenso_macro` (Nasdaq). Quanto indietro arrivi la fonte
  **non è misurato** (il docstring parla di ~800 richieste per tre anni e il comando
  d'esempio parte dal 2023-01-01): prima di quelle date la sorpresa non c'è e la pagina
  lo dice, non la stima.
- Non copre il FOMC: `DFEDTARU` ha `fred_release_id=None` di proposito
  (`refresh_fred.py`), quindi non ha date di rilascio in `macro_release_dates`.
- Non cambia le trimestrali già in cache: la tabella nuova le **completa**, non le
  sostituisce (vedi sotto).
- Nessuna chiamata a fonti esterne dall'agente: i backfill e le prove a secco li lancia
  l'utente (vedi «Azioni»).

## Dati e fonti

Verificato su `origin/cloud`:

- `app/models/macro.py`: `MacroSeries`, `MacroReleaseDate(series_id, date)` con vincolo
  unico `uq_macro_rel_series_date`, `MacroConsenso(etichetta, data, previsto, attuale,
  precedente, previsto_annuo, attuale_annuo, formato…)` con vincolo
  `uq_macro_consenso_rilascio`.
- `fred_service.fetch_release_dates(release_id, realtime_start, realtime_end,
  include_release_dates_with_no_data=True)` chiama `release/dates` di FRED e **accetta già
  una finestra `realtime_*`**: la storia lunga è la stessa chiamata con finestre larghe, a
  pezzi, senza `series/vintagedates`. Due cautele: su errore HTTP rende `[]` (un pezzo
  fallito è indistinguibile da uno vuoto) e il default `True` serve alle date future; per
  il passato la fetta 1 passa `False` esplicito, dopo averne controllato l'effetto.
- `macro_consenso_service.esiti(riga, misura)` rende la coppia (esito sul periodo, esito
  sull'anno): per le serie la cui misura è «anno» (HICP flash) il primo elemento è sempre
  `None`. `per_periodo` abbina i periodi di osservazione FRED, **non** le date di
  `macro_release_dates`: un join per data oggi non esiste, e `archivia_nasdaq` tollera già
  ±1 giorno fra le due fonti.
- `studio_service.evento(s, date_eventi, …)` e la rotta `/evento` (`tipo`, `serie`,
  `sorpresa`, `orizzonte`, `netto`): oggi per le macro il tentativo registra
  `sorpresa=None` (`api/studio.py`), e `test_studio_tentativi_salvati.py` pretende 200 e la
  stessa impronta per `tipo=macro` con e senza `sorpresa=battute`.
- `refresh_imminent_earnings.py` (job) rinnova le trimestrali.

### Il limite vero: la storia dei prezzi

`evento` scarta gli eventi fuori dalla serie dei prezzi, e il backfill dei titoli usa
`period="10y"` (`ohlcv_service.py`): per un titolo restano circa 120 CPI e 40 trimestrali
utili, non 400; solo gli indici con storia «max» ci si avvicinano. Il campo `eventi` della
risposta oggi è `len(date_)` e comprende date future e date senza prezzi: la pagina
scrive «{eventi} rilasci» (`StudioPage.tsx`) e direbbe ~400 con ~120 casi misurati. La
fetta 2 porta anche `casi_misurati`, e la pagina scrive entrambi.

### Finestre indipendenti

I blocchi di `_misura` durano circa orizzonte+margine in giorni di calendario
(`stats/sizing.py`); i rilasci del CPI sono mensili, quindi a 5 sedute non si
sovrappongono e N rilasci danno circa N finestre. Il guadagno dei ~400 rilasci è quindi
reale, ma limitato dalla storia dei prezzi (sopra) e dimezzato da ogni filtro.

## Disegno

### Date di rilascio macro storiche (fetta 1)

`app/scripts/backfill_date_rilascio.py`. **A secco di default; `--apply` scrive** (a
differenza di `backfill_macro_history.py` e `backfill_consenso_macro.py`, che scrivono
subito: l'azione 2 più sotto lo dice). Opzioni `--serie`, `--dal` (predefinito
1990-01-01), pezzi di dieci anni con pausa, idempotente (il vincolo unico). Serie: quelle
in `macro_series` con `fred_release_id` (decisione 2).

- **Controllo di data**: tre rilasci noti del CPI sono **costanti dello script**, e prima
  di ogni `--apply` lo script le confronta con ciò che la fonte rende; se una data cade un
  giorno dopo la verità (la lezione di Nasdaq) si ferma. Il test usa una fonte finta con le
  stesse costanti.
- **Pezzi vuoti o falliti**: `fetch_release_dates` rende `[]` anche su errore, quindi lo
  script elenca i pezzi senza date come **mancanti**, e termina con codice diverso da zero
  se ce ne sono; niente «tutto a posto» su un pezzo non letto.
- Effetto collaterale dichiarato: `macro_analisi_service._reazione` legge **tutti** i
  rilasci passati. Dopo il riempimento cambiano `reazione_n` e le medie SPY del dettaglio
  macro (più campione, stesse definizioni). La fetta 1 lo scrive nella PR e un test fissa
  che la definizione non cambia; se l'utente preferisce la finestra di oggi, è un
  commento (decisione 5).

### Sorpresa macro (fette 2 e 3)

`/api/studio/evento`: `sorpresa` ammette `tutte`, `battute`, `mancate` per
`tipo=trimestrali` (come oggi) e `tutte`, `sopra`, `sotto` per `tipo=macro`; un valore
dell'altro tipo rende 422, **eccetto** il test esistente che passa `sorpresa=battute` a
`tipo=macro` e pretende 200 e la stessa impronta: la fetta 2 lo aggiorna in modo esplicito
(un valore delle trimestrali su una macro è ignorato, come oggi) e `tutte` si registra
come `None` anche per le macro, quindi le impronte macro già registrate non cambiano.

- **Abbinamento**: una funzione nuova in `macro_consenso_service`, per **data** (etichetta
  = `MacroSeries.label`), con tolleranza ±1 giorno dichiarata e testata (come
  `archivia_nasdaq`). Nessun'altra definizione di «sopra».
- **Quale esito decide**: quello della **misura principale** della serie (la coppia di
  `esiti`: il secondo elemento se la misura è «anno», il primo altrimenti), con un test
  sull'HICP flash (decisione 6).
- La risposta porta `{sopra, in_linea, sotto, senza_consenso}`, la data del primo
  consenso e `casi_misurati`. Il tentativo registra `sorpresa` (diversa da `tutte`).
- Il server MCP: `sorpresa` accetta anche `sopra` e `sotto` (test a mano).

Fetta 3, frontend: il campo «sorpresa» del modello evento compare anche per
`tipo=macro` con «sopra il consenso» e «sotto il consenso»; la frase «con consenso dal
{data}»; frazione sotto 20; accanto a «{eventi} rilasci» i casi misurati.

### Trimestrali storiche (fette 4, 5 e 6)

- **Tabella** `trimestrali_storiche(simbolo, data, stima, riportato, sorpresa_pct)`,
  vincolo unico `(simbolo, data)`; migrazione **solo additiva**, in una fetta da sola.
- **Riempimento**: `app/scripts/backfill_trimestrali_storiche.py`, a secco di default,
  `--apply` scrive, da `yfinance.Ticker.get_earnings_dates(limit=100)` (la scheda dice ~25
  anni; **non verificato**: lo stampa la prova a secco lanciata dall'utente). Il job
  `refresh_imminent_earnings.py` aggiorna **solo i titoli che hanno già righe** in tabella,
  per non lasciare un titolo con poche righe là dove la cache ne ha venti.
- **Lettura**: `date_trimestrali_e_sorprese` **unisce per data** la tabella e la cache
  (la tabella prevale sulla stessa data, campo per campo: un suo vuoto non cancella la stima
  della cache): un titolo non può perdere trimestrali per aver ricevuto una riga. La cache si
  integra anche da Finnhub e Twelve Data, che possono datare un giorno prima o dopo: entro
  ±1 giorno è la stessa trimestrale (deciso nella fetta 6, per non contarla due volte). La regola di «battuta / mancata» resta `riportato >= stima`.
- Limite da dichiarare in pagina: la stima storica è quella conservata dalla fonte, non per
  forza il consenso del giorno prima.

## Statistica e onestà

- Ogni risultato porta casi misurati, finestre indipendenti e date; i rilasci noti non
  sono i casi (vedi «Il limite vero»).
- Filtrare per sorpresa dimezza il campione; sotto 20 eventi la pagina scrive la
  frazione, non un verdetto (`frontend/CLAUDE.md`).
- La sorpresa è un'altra variante della domanda: il contatore di FA-200 la registra.
- La storia lunga non autorizza a dire che «le battute fanno salire il titolo»:
  descrive i rendimenti seguiti, contro il caso base, come tutto lo Studio.
- Descrivere, non prevedere. Nessuna frase al futuro.

## Rischi

- **Date sbagliate di un giorno**: mitigato dal controllo su tre rilasci noti e dai pezzi
  mancanti elencati (fetta 1).
- **Fonte esterna**: FRED e yfinance cambiano forma o limitano; gli script sono
  idempotenti e a pezzi, e li lancia l'utente nel pod.
- **Migrazione** (fetta 4): additiva (una tabella), con `downgrade`, import in
  `app/models/__init__.py`, prova su Postgres come chiede `backend/CLAUDE.md`.
- **Effetto su `macro_analisi_service`**: vedi la fetta 1.
- **HICP flash o definitivo** (dalla revisione della fetta 2, non verificato sui dati): Nasdaq
  chiama «CPI» sia la stima flash sia la definitiva dell'Eurozona e l'abbinamento è per data.
  Se le date FRED della release 178 sono quelle della definitiva, per quella serie il
  consenso è quello della definitiva. Si controlla dopo il riempimento, sui dati veri.
- Motore: nessuna scrittura e nessun parametro.

## Criteri di accettazione

1. Dopo il riempimento, `studio(modello="evento", simbolo="^GSPC", tipo="macro",
   serie_macro="CPIAUCSL")` rende almeno 300 rilasci in `eventi` (la scheda stima ~400) e
   un `casi_misurati` coerente con la storia dei prezzi.
2. Tre rilasci noti del CPI cadono nel giorno giusto (test su fonte finta e controllo
   dello script prima di `--apply`).
3. `sopra`, `in_linea`, `sotto` e `senza_consenso` sommano ai rilasci (test con pavimento),
   con un caso a un giorno di scarto e uno sull'HICP flash.
4. Con `sorpresa` ≠ `tutte` il tentativo cambia impronta; senza, resta quella di oggi, e
   il test di `test_studio_tentativi_salvati.py` è aggiornato di proposito.
5. Un titolo con 1 riga in tabella e 20 in cache ha **almeno 20** trimestrali (test).
6. La pagina scrive «con consenso dal {data}», i casi misurati accanto ai rilasci e la
   frazione sotto 20.
7. La migrazione si applica e si ritira senza toccare le altre tabelle.

## Decisioni per l'utente

Unire questa PR le accetta tutte. Per cambiarne una basta un commento.

1. **FRED `release/dates` con finestra larga, non `series/vintagedates`.** Scelta:
   **`release/dates`** (già usato con `realtime_*`); `vintagedates` solo se la prima non
   rende la storia.
2. **Serie coperte.** Scelta: quelle in `macro_series` con un `fred_release_id` (FOMC
   escluso, come oggi).
3. **Trimestrali: tabella nuova o cache più lunga?** Scelta: **tabella**, unita alla cache
   per data.
4. **Sorpresa macro oltre il consenso Nasdaq.** Scelta: **no**, solo `macro_consenso`.
5. **Medie SPY del dettaglio macro dopo il riempimento.** Scelta: **usano tutta la
   storia nuova** (più campione, stessa definizione); alternativa: fissare la finestra di
   oggi.
6. **Quale esito decide «sopra / sotto».** Scelta: **la misura principale della serie**
   (anno per l'HICP, periodo per il CPI).

## Azioni per l'utente

Tutte nel pod; nessuna è un presupposto del codice (le pagine mostrano la storia di oggi,
dichiarandolo, finché non sono fatte).

1. **Date di rilascio**, dopo la fetta 1: prima a secco
   `python -m app.scripts.backfill_date_rilascio`, poi `--apply` se il controllo di data
   passa. Condizione che l'agente verifica da solo: `studio(modello="evento",
   simbolo="^GSPC", tipo="macro", serie_macro="CPIAUCSL")` rende almeno 300 `eventi`.
2. **Consenso passato** (opzionale, per la sorpresa macro oltre le settimane già
   archiviate): `python -m app.scripts.backfill_consenso_macro --dal 2023-01-01`.
   ⚠️ Questo script **scrive subito**, senza prova a secco. Condizione, dopo la fetta 2:
   il conteggio `sopra + in_linea + sotto` di `studio(modello="evento", …,
   serie_macro="CPIAUCSL", sorpresa="sopra")` è almeno 30.
3. **Trimestrali storiche**, dopo la fetta 6 (lo studio legge la tabella da lì): prima a
   secco `python -m app.scripts.backfill_trimestrali_storiche`, poi `--apply`. Condizione:
   `studio(modello="evento", simbolo="AAPL", tipo="trimestrali")` rende più di 30
   `eventi`.
4. **Misure con fonti esterne**, che l'agente non può fare: il numero di rilasci che FRED
   rende per ogni serie, e quanti trimestri rende yfinance, sono l'uscita delle prove a
   secco di queste azioni; si incollano nella PR della fetta corrispondente.

## Piano a fette

- [x] Fetta 1 — Date di rilascio storiche: `backfill_date_rilascio` (a secco di default, `--apply`, pezzi di dieci anni, costanti di tre rilasci noti, pezzi mancanti elencati con uscita diversa da zero, idempotente); file: `backend/app/scripts/backfill_date_rilascio.py`, `backend/app/services/fred_service.py` (solo se serve un parametro); test: `backend/tests/test_backfill_date_rilascio.py` (fonte finta: pezzi, idempotenza, data spostata di un giorno fermata, pezzo fallito non scambiato per vuoto, a secco senza `--apply`) e un test che fissa la definizione di `macro_analisi_service._reazione`; ~200 righe
- [x] Fetta 2 — Sorpresa macro, backend: valori di `sorpresa` per tipo, abbinamento per data con tolleranza ±1 giorno in `macro_consenso_service`, esito della misura principale, conteggi, primo consenso, `casi_misurati`, impronta (`tutte` → `None`), `sorpresa` anche nello strumento MCP; file: `backend/app/services/studio_service.py`, `backend/app/services/macro_consenso_service.py`, `backend/app/api/studio.py`, `mcp/finance_alert_mcp.py`; test: `backend/tests/test_studio_sorpresa_macro.py` (partizione con pavimento, scarto di un giorno, HICP flash, impronta) e l'aggiornamento di `backend/tests/test_studio_tentativi_salvati.py`; ~250 righe
- [x] Fetta 3 — Sorpresa macro, pagina: il campo «sorpresa» anche per le macro, «con consenso dal», casi misurati accanto ai rilasci, frazione sotto 20; file: `frontend/src/lib/studio.ts`, `frontend/src/api/studio.ts`, `frontend/src/components/studio/ModuloStudio.tsx`, `frontend/src/pages/StudioPage.tsx`, `frontend/src/api/tipi.verifica.ts` (rigenerato); test: `frontend/src/lib/studio.test.ts`, `frontend/src/components/studio/ModuloStudio.test.tsx`, `frontend/src/pages/StudioPage.test.tsx`; ~200 righe
- [x] Fetta 4 — Migrazione additiva `trimestrali_storiche` (modello, import in `app/models/__init__.py`, Alembic con `downgrade`, prova su Postgres); file: `backend/app/models/trimestrali_storiche.py`, `backend/app/models/__init__.py`, `backend/alembic/versions/`; test: `backend/tests/test_migrazione_trimestrali_storiche.py` (sale e scende senza toccare le altre tabelle); ~80 righe
- [x] Fetta 5 — Riempimento: `backfill_trimestrali_storiche` (a secco di default, `--apply`, idempotente) e aggiornamento dei soli titoli già riempiti dal job; file: `backend/app/scripts/backfill_trimestrali_storiche.py`, `backend/app/scheduler/jobs/refresh_imminent_earnings.py`; test: `backend/tests/test_backfill_trimestrali_storiche.py` (fonte finta, idempotenza, a secco, il job non crea titoli nuovi); ~200 righe
- [x] Fetta 6 — Lettura: `date_trimestrali_e_sorprese` unisce tabella e cache per data, frase sul limite della stima; file: `backend/app/services/studio_service.py`, `frontend/src/pages/StudioPage.tsx`; test: `backend/tests/test_studio_trimestrali_storiche.py` (una riga e venti in cache danno almeno venti, tabella che prevale a parità di data, regola «battuta» invariata); ~150 righe
