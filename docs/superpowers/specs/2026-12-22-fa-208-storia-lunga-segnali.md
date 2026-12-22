# FA-208 — Studio: «Dopo un segnale», sulla storia lunga del titolo

Scheda: riga FA-208 di `docs/PROJECT-BACKLOG.md`, nata da
`docs/superpowers/specs/2026-12-22-fa-202-dopo-un-segnale.md` (decisione 3). Studio e
piano del 2026-12-22.

## Obiettivo

FA-202 mostra i segnali **emessi** dal motore, nato a maggio 2026: su un titolo sono due o
tre per detector e le finestre a 63 sedute sono 1 o 2. La domanda resta senza risposta:
«su questo titolo, quando è comparso questo disegno, che cosa è successo?».

La risposta possibile è applicare **i detector di oggi** alla storia del titolo nel
catalogo (circa 10 anni), giorno per giorno, con i cancelli della scansione, e misurare i
casi contro la storia dello stesso titolo, come fanno gli altri modelli dello Studio.

## Cosa NON fa

- Non prevede, non consiglia, non tocca Forza, Probabilità, calibrazione, soglie o
  cancelli. Non scrive alert e non entra in nessuna misura del motore.
- Non copre i detector sui fondamentali (`pead`, `analyst_momentum`, `insider_buy`): i
  loro ingressi non hanno storia puntuale.
- Non confronta con settore o universo: vorrebbe il replay di 934 titoli (vedi «Dati»).
- Non estende il server MCP.

## Dati e fonti, con le misure

- **Barre:** `ohlcv_daily`, circa 10 anni per titolo, rettificate. La finestra è di 260
  barre, quella della scansione (`scan_service._load_ohlcv`), quindi restano circa 9 anni
  rigiocabili.
- **Costo** (misurato il 2026-12-22 sul PC di sviluppo, serie sintetica di 2.520 barre):
  2.261 giorni rigiocati in 178 s, **79 ms al giorno, circa 3 minuti per titolo**. Un
  replay dà tutti i detector insieme. Il nodo di produzione (ARM, limite 1,5 CPU) non è
  misurato.
- **Universo:** 934 titoli × 3 minuti ≈ 47 ore di un core. Per questo si calcola un titolo
  alla volta, su richiesta.
- **Campione atteso.** In produzione `trend_pullback` ha 2.391 esiti a una seduta in circa
  sette mesi: circa 2,6 per titolo, cioè qualche decina in 9 anni. Sulla serie sintetica il
  replay ha reso 208 segnali in 9 anni (da 52 `sr_flip` a 2 `rsi_divergence`): la serie è
  casuale, quindi vale come ordine di grandezza e non come frequenza vera. A 63 sedute le
  finestre indipendenti possibili sono circa 36, contro le 2 di oggi.
- **Cosa esiste già:** `backend/scripts/studio_taratura/replay_ml.py` emula l'emissione
  (cancelli e cooldown) su tutto il catalogo, ma è uno strumento di studio con una copia
  della logica. `app.scripts.conditional_screen_replay`, citato nella scheda, non applica
  i cancelli: non è la base giusta.
- **Statistica già pronta:** `studio_service._risposta_casi` calcola, da indici di
  partenza, casi, base, intervalli, stabilità, verdetto e distribuzione.

## Disegno

### Calcolo (`app/services/replay_segnali_service.py`)

Funzione pura `replay(ohlcv) -> list[(detector, tono, indice_di_emissione)]`: per ogni
giorno costruisce la finestra di 260 barre, applica `motivo_non_negoziato`,
`detect_signals_and_setups` senza `db` e `stock`, e poi gli **stessi predicati** della
scansione, importati e non copiati: `NON_EMESSI`, soglia di Forza, allineamento al trend,
`_follow_through_ok`, recenza, `troppo_tardi`, `_within_cooldown`, vita massima della
catena. L'unico pezzo emulato è lo stato del cooldown (nella scansione sta sugli alert
salvati), e lo tiene fermo un **test di parità**: `evaluate_signals` più la maturazione,
giorno per giorno su SQLite, deve emettere gli stessi segnali.

L'indice di emissione è il giorno in cui il segnale sarebbe comparso, non la barra del
segnale: l'ingresso è quella chiusura, senza sguardo al futuro.

### Esecuzione e cache

- Un processo separato (`python -m app.scripts.replay_segnali_titolo TICKER`, priorità
  bassa), non un thread: il calcolo è tutto CPU e nel processo web terrebbe il GIL per
  minuti. Uno alla volta.
- Il risultato va in `fetch_cache` (`kind="replay_segnali"`, `ticker`): nessuna
  migrazione. Contiene i casi di tutti i detector, la data dell'ultima barra ed
  `EMISSION_RULES_VERSION`.
- Si ricalcola se cambiano le regole o dopo 30 giorni.

### API

`GET /api/studio/storia_segnali?simbolo=ENI.MI&detector=trend_pullback&tono=bull`

- `tono` obbligatorio: sommare rialzisti e ribassisti contro la stessa base non ha senso.
- Risposta: `stato` (`pronto` | `in_preparazione` | `occupato` | `fallito`), `dal`, `al`,
  `calcolato_il` e, per 1, 5, 21 e 63 sedute, `condizione`, `base`, `differenza` col suo
  intervallo e, **solo all'orizzonte proprio**, il verdetto.
- 404 per un simbolo che non è un titolo; 422 per i detector sui fondamentali, con la
  ragione. Con un token del server MCP (sola lettura) non avvia calcoli.

### Interfaccia

In `RisultatoDopoSegnale`, sotto i segnali emessi, la sezione **«Sulla storia di ENI.MI»**,
chiusa finché non la si apre (così nessun calcolo parte da solo). Con «nei due versi»
chiede di scegliere il verso. Testi:

- «I detector di oggi applicati alle barre dal {dal} al {al}: nessuno ha visto questi
  segnali allora. Le regole sono state scelte anche guardando questa storia, quindi i
  numeri sono probabilmente più favorevoli di quanto sarebbero stati dal vivo.»
- durante il calcolo: «Sto rileggendo nove anni di barre: servono alcuni minuti. Puoi
  chiudere la pagina.»
- quattro celle in griglia, ognuna con mediana dei casi, mediana della base, casi e
  finestre indipendenti.

## Statistica e onestà

- Ogni cella porta casi e finestre; sotto 20 casi la quota di positivi è una frazione.
- Verdetto solo all'orizzonte proprio, con la regola di `studio_service.confronto` (mai
  «conviene»).
- La sezione non crea tentativi nuovi: vale quello di `dopo_segnale`, con `detector` e
  `tono` nell'impronta (FA-200).
- Due limiti a schermo: regole scelte su quella storia; il titolo è fra quelli
  sopravvissuti fino a oggi.
- I numeri di questa sezione e quelli dei segnali emessi **non si sommano** e hanno
  riferimenti diversi (la storia del titolo, i cinque titoli simili): la sezione lo dice.

## Rischi

- **Il server rallenta durante il calcolo.** Processo separato, priorità bassa, uno alla
  volta. Il tempo in produzione si legge dal log della fetta 2; se supera 10 minuti la
  fetta 3 non si fa e la voce torna all'utente.
- **Memoria:** un secondo processo importa l'app (limite del pod: 3 GiB). La fetta 2
  registra il picco nel log.
- **Divergenza dalla scansione:** il test di parità; un cancello nuovo nella scansione che
  il replay non applica lo farebbe fallire solo se la serie del test lo tocca, quindi il
  test pretende almeno un segnale scartato per ciascun cancello.
- **Lettura come prova:** è la parte più esposta. La frase sulle regole sta sopra i numeri,
  non in un suggerimento.

## Criteri di accettazione

1. Test di parità verde: stessi (detector, verso, giorno) di `evaluate_signals`, con almeno
   5 segnali emessi e almeno uno scartato per Forza, trend e follow-through.
2. In produzione la sezione su ENI.MI, `trend_pullback` rialzista, passa da
   `in_preparazione` a `pronto`, e mentre calcola `/api/health` risponde.
3. A 63 sedute le finestre indipendenti dei casi sono più di quelle dei segnali emessi.
4. Gate UI verde: 375 px, CLS, axe.

## Decisioni per l'utente

Unire questa PR le accetta tutte.

1. **Riferimento.** Scelta: la storia dello stesso titolo, non i titoli simili (che
   vorrebbero il replay di tutto il catalogo).
2. **Su richiesta o di notte per tutto il catalogo?** Scelta: **su richiesta**, un titolo
   alla volta: circa 3 minuti d'attesa la prima volta, niente 47 ore di calcolo per titoli
   che nessuno guarda.
3. **Come chiamarla a schermo.** Scelta: «Sulla storia di {titolo}», con la frase che dice
   che sono i detector di oggi. Nessuna etichetta sui singoli casi.
4. **Una seconda voce per il confronto con l'universo?** Scelta: **no** per ora.

## Azioni per l'utente

Nessuna.

## Piano a fette

Le fette 3 e successive richiedono FA-202 fetta 3 unita (la pagina).

- [ ] Fetta 1 — Replay di un titolo: funzione pura con i predicati della scansione; file: `backend/app/services/replay_segnali_service.py`; test: `backend/tests/test_replay_segnali.py` (parità con `evaluate_signals` giorno per giorno, un caso per cancello, nessun segnale su un titolo fermo, il futuro non cambia il passato: allungando la serie i casi già emessi restano); ~150 righe
- [ ] Fetta 2 — Processo, cache e API: script, lancio a priorità bassa uno alla volta, `fetch_cache`, rotta `storia_segnali`, schema e tipi rigenerati, tempo e picco di memoria nel log; file: `backend/app/scripts/replay_segnali_titolo.py`, `backend/app/services/replay_segnali_service.py`, `backend/app/api/studio.py`, `backend/app/schemas/studio.py`, `frontend/src/api/schema.gen.ts`; test: `backend/tests/test_studio_storia_segnali.py` (stati, un solo processo, ricalcolo al cambio di regole, verdetto solo all'orizzonte proprio, 404 e 422, il token di sola lettura non avvia); ~300 righe
- [ ] Fetta 3 — La sezione nella pagina: apertura, attesa con aggiornamento, quattro celle, i due limiti; file: `frontend/src/api/studio.ts`, `frontend/src/components/studio/StoriaSegnali.tsx`, `frontend/src/components/studio/RisultatoDopoSegnale.tsx`; test: `frontend/src/components/studio/StoriaSegnali.test.tsx` (nessuna richiesta finché è chiusa, verso da scegliere, attesa, frazione sotto 20, verdetto solo sul proprio, le due frasi dei limiti); ~220 righe
