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

Funzione pura `replay(ohlcv) -> list[(detector, tono, data_di_emissione)]`: per ogni
giorno costruisce la finestra di 260 barre, applica `motivo_non_negoziato`,
`detect_signals_and_setups` senza `db` e `stock`, e poi le **stesse regole** della
scansione, con un proprietario solo.

Oggi in `signal_scan_service.py` sono importabili `NON_EMESSI`, `_follow_through_ok`,
`troppo_tardi`, `_sedute_trascorse`, `_within_cooldown` e `_TREND_FOLLOWING_SIGNALS`.
Soglia di Forza, allineamento al trend, recenza e vita massima della catena sono invece
espressioni dentro `evaluate_signals`: la fetta 1 le estrae in funzioni pure **a
comportamento invariato** (stesse regole, quindi `EMISSION_RULES_VERSION` non cambia).

Aggiornato nella fetta 1: il «congelamento» non dipende più dall'esito maturato ma
dall'orizzonte contato in barre (`_orizzonte_concluso`, dal 2026-12-23), e l'archiviazione di
fine scansione usa lo stesso orologio. Il test di parità esegue comunque i tre passi.

Resta emulato solo lo stato che nella scansione sta sugli alert salvati: cooldown, vita
della catena e congelamento dopo l'esito maturato. Lo tiene fermo un **test di parità**
con `evaluate_signals` e `mature_outcomes` su SQLite, fatto come in produzione:

- l'orologio del modulo è il giorno rigiocato (con `datetime.now` vero, `first_emitted_at`
  sarebbe oggi e la vita della catena non scatterebbe mai);
- le barre si inseriscono un giorno alla volta (con la serie intera gli alert
  maturerebbero subito, con barre future);
- ogni giorno si valuta, poi si matura.

La data di emissione è il giorno in cui il segnale sarebbe comparso, non la barra del
segnale: l'ingresso è quella chiusura, senza sguardo al futuro.

### Esecuzione e cache

- Un processo separato (`python -m app.scripts.replay_segnali_titolo TICKER`, priorità
  bassa), non un thread: il calcolo è tutto CPU e nel processo web terrebbe il GIL per
  minuti. Uno alla volta.
- Il risultato va in `fetch_cache` (`kind="replay_segnali"`, `ticker`): nessuna
  migrazione. Contiene le **date** di emissione di tutti i detector (non gli indici: una
  barra inserita o tolta da una riparazione li sposterebbe), l'ultima barra usata,
  `EMISSION_RULES_VERSION` e un'impronta dei sorgenti di `app/signals` e del replay.
- Si ricalcola se cambiano la versione o l'impronta (che dalla fetta 2 comprende anche
  `app/indicators` e la calibrazione, che entra nella Forza; la versione si cambia a mano e nomina
  solo i cancelli: una correzione a un detector non la tocca), o dopo 30 giorni.
- Un fallimento **non** va in `fetch_cache` (`backend/CLAUDE.md`): resta in memoria, e il
  calcolo riparte solo su richiesta esplicita, mai dall'aggiornamento della pagina.

### API

`GET /api/studio/storia_segnali?simbolo=ENI.MI&detector=trend_pullback&tono=bull`

- `tono` obbligatorio: sommare rialzisti e ribassisti contro la stessa base non ha senso.
- Risposta: `stato` (`pronto` | `in_preparazione` | `occupato` | `fallito` |
  `non_calcolato`), `dal`, `al`, `calcolato_il` e, per 1, 5, 21 e 63 sedute, `condizione`,
  `base`, `differenza` delle medie col suo intervallo e, **solo all'orizzonte proprio**, il
  verdetto.
- La **base** sono i soli giorni rigiocati, dalla 260ª barra ad `al`: con tutta la storia
  entrerebbero giorni che non possono avere casi.
- `riprova=1` rilancia un calcolo fallito.
- 404 per un simbolo che non è un titolo; 422, con la ragione, per i detector sui
  fondamentali e per quelli in `NON_EMESSI` (`adx_confirmation`: direbbe «0 casi»);
  dalla fetta 2 anche per un titolo con meno di 260 barre. Un processo che non finisce
  in 30 minuti viene fermato da un guardiano e conta come fallito.
- Con un token del server MCP (sola lettura) non avvia calcoli: senza cache risponde
  `non_calcolato`.
- A risposta `pronto` registra il tentativo `dopo_segnale` col `detector` e il `tono`
  chiesti (stessa impronta di FA-202, quindi non conta due volte).

### Interfaccia

In `RisultatoDopoSegnale`, sotto i segnali emessi, la sezione **«Sulla storia di ENI.MI»**,
chiusa finché non la si apre (così nessun calcolo parte da solo); `storia=1` nell'URL la
apre. Con «nei due versi» chiede di scegliere il verso. Testi:

- «I detector di oggi applicati alle barre dal {dal} al {al}: nessuno ha visto questi
  segnali allora. Le regole sono state scelte anche guardando questa storia, quindi i
  numeri sono probabilmente più favorevoli di quanto sarebbero stati dal vivo.»
- durante il calcolo: «Sto rileggendo la storia di {titolo}: servono alcuni minuti. Puoi
  chiudere la pagina.» (non «nove anni»: la storia non è lunga uguale per tutti)
- quattro celle in griglia, ognuna con media e mediana dei casi, media e mediana della
  base, casi e finestre indipendenti; sull'orizzonte proprio anche la differenza **delle
  medie** col suo intervallo (è su quella che nasce il verdetto).
- Il rendimento è quello del prezzo. Per un ribassista una differenza positiva è contro il
  segnale: la cella lo scrive («contro il segnale» / «a favore»), come fa FA-202.

## Statistica e onestà

- Ogni cella porta casi e finestre; sotto 20 casi la quota di positivi è una frazione.
- Verdetto solo all'orizzonte proprio, con la regola di `studio_service.confronto` (mai
  «conviene»).
- Guardare un verso è un tentativo (FA-200): vedi «API». Qui una base c'è, e la frase
  delle varianti nella sezione lo dice: «N combinazioni guardate, la migliore è scelta dopo
  aver visto i numeri».
- Due limiti a schermo: regole scelte su quella storia; il titolo è fra quelli
  sopravvissuti fino a oggi.
- I numeri di questa sezione e quelli dei segnali emessi **non si sommano** e hanno
  riferimenti diversi (la storia del titolo, i cinque titoli simili): la sezione lo dice.

## Rischi

- **Il server rallenta durante il calcolo.** Processo separato, priorità bassa, uno alla
  volta. Il tempo in produzione si legge dal log del primo calcolo; se supera 10 minuti la
  sezione si toglie e la voce torna all'utente. Corretto con la fetta 3: prima del
  rilascio non si può misurare, e il primo calcolo parte solo se l'utente apre la sezione.
- **Memoria:** un secondo processo importa l'app (limite del pod: 3 GiB). La fetta 2
  registra il picco nel log.
- **Divergenza dalla scansione:** il test di parità; un cancello nuovo nella scansione che
  il replay non applica lo farebbe fallire solo se la serie del test lo tocca, quindi il
  test pretende che ogni regola del criterio 1 morda almeno una volta.
- **Lettura come prova:** è la parte più esposta. La frase sulle regole sta sopra i numeri,
  non in un suggerimento.

## Criteri di accettazione

1. Test di parità verde: stessi (detector, verso, giorno) di `evaluate_signals`, con almeno
   5 segnali emessi e almeno un caso fermato o fuso per Forza, trend, follow-through,
   recenza, `troppo_tardi`, cooldown, vita della catena e congelamento dopo l'esito.
2. In produzione la sezione su ENI.MI, `trend_pullback` rialzista, passa da
   `in_preparazione` a `pronto`, e mentre calcola `/api/health` risponde.
3. A 63 sedute le finestre indipendenti dei casi sono più di quelle dei segnali emessi.
4. Gate UI verde (375 px, CLS, axe) con la sezione **aperta e piena**, dal seme.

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

- [x] Fetta 1 — Replay di un titolo: estrazione a comportamento invariato delle regole di `evaluate_signals` e funzione pura che le usa; file: `backend/app/signals/signal_scan_service.py`, `backend/app/services/replay_segnali_service.py`; test: `backend/tests/test_replay_segnali.py` (parità con `evaluate_signals` e `mature_outcomes` giorno per giorno con orologio e barre del giorno, ogni regola del criterio 1 che morde, nessun segnale su un titolo fermo, allungando la serie i casi già emessi restano), più la suite dei segnali invariata; ~220 righe
- [x] Fetta 2 — Processo, cache e API: script, lancio a priorità bassa uno alla volta, `fetch_cache`, rotta `storia_segnali` con i cinque stati, schema e tipi rigenerati, tempo e picco di memoria nel log; file: `backend/app/scripts/replay_segnali_titolo.py`, `backend/app/services/replay_segnali_service.py`, `backend/app/api/studio.py`, `backend/app/schemas/studio.py`, `frontend/src/api/schema.gen.ts`; test: `backend/tests/test_studio_storia_segnali.py` (stati, un solo processo, ricalcolo al cambio di versione o impronta, un fallito non riparte da solo, base dai soli giorni rigiocati, verdetto solo all'orizzonte proprio, 404 e i due 422, il token di sola lettura non avvia, tentativo registrato a `pronto`); ~320 righe
- [x] Fetta 3 — La sezione nella pagina: apertura (anche da `storia=1`), attesa con aggiornamento, quattro celle, i due limiti, una riga `replay_segnali` nel seme e la rotta del gate con la sezione aperta; file: `frontend/src/api/studio.ts`, `frontend/src/api/tipi.verifica.ts` (rigenerato), `frontend/src/components/studio/StoriaSegnali.tsx`, `frontend/src/components/studio/RisultatoDopoSegnale.tsx`, `backend/app/scripts/seed_e2e.py`, `frontend/e2e/fixtures.ts` (`minChars` che pretende la sezione piena); test: `frontend/src/components/studio/StoriaSegnali.test.tsx` (nessuna richiesta finché è chiusa, verso da scegliere, attesa, fallito con «riprova», frazione sotto 20, verdetto solo sul proprio, ribassista «contro il segnale», le due frasi dei limiti), test del seme; ~300 righe
