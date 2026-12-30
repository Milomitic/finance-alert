# FA-248 — Meno dati e meno lavoro: file in cache, barre che servono, misure oneste

**Stato:** pronta, da costruire a fette · **Priorità:** P3 · **Area:** Prestazioni  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** prestazioni/PR6, prestazioni/PR9, prestazioni/PR7, prestazioni/PR8

**Da fare dopo:** FA-223 unita: cambia come il grafico si rimonta.

## Obiettivo

Si scarica una volta e si disegna solo ciò che serve.

## Cosa NON fa

- Non toglie storia: le barre vecchie si caricano quando si scorre indietro.

## Come leggere questa specifica

- Dove una fetta e la proposta di un rilievo dicono cose diverse vale la fetta; dove c'è una
  «Correzione alla proposta» vale quella.
- I numeri di riga sono del commit `5411b5f3`: ritrovare il punto prima di modificarlo, e se il
  difetto non c'è più scriverlo nella specifica e passare oltre.
- Ogni presidio nuovo va visto fallire col difetto rimesso, su una copia del file.
- Se una fetta cambia un punto che un commento del codice o il backlog danno come richiesta dell'utente
  («per user request», «su richiesta»), va detto fra le decisioni nel corpo della PR.
- I testi a schermo sono in italiano; i numeri nei test si inventano.

## Disegno e prove, fetta per fetta

### Fetta 1: File dell'app in cache

Intestazioni diverse per file con l'impronta nel nome e per i punti d'ingresso.

#### prestazioni/PR6 — A ogni apertura il telefono richiede di nuovo 67 file che ha già

Impatto 2/5 · sforzo S

- **Dove:** frontend/public/sw.js:74-94 (prima la rete anche per /assets/); intestazioni di /assets mancanti secondo F10 (backend/app/main.py:1053, non riletto: fuori dal perimetro consentito)
- **Misura:** La home carica 67 file JS, 46 sotto i 2KB. Con una copia del server di replica in due versioni, seconda apertura su rete lenta simulata (150ms, 1,6Mbit, CPU 4x, senza service worker): riconvalidando ogni file il contenuto compare a 3,32-3,40 s; con immutable a 1,47-1,53 s e zero file dalla rete. Limite: il banco usa HTTP/1.1; se in produzione c'è HTTP/2 il guadagno è minore, perché le riconvalide viaggiano insieme.
- **Che cosa comporta:** L'app si apre molte volte al giorno: fuori casa, con rete lenta, si aspettano fino a circa 2 s per file identici a quelli già presenti.
- **Proposta:** Server: Cache-Control: public, max-age=31536000, immutable su /assets/ e no-cache su index.html e sw.js. Service worker: per /assets/ prima caches.match, poi la rete; navigazioni e regola sui 5xx come oggi. Dopo aver salvato un guscio nuovo, cancellare dalla cache i file /assets/ non usati da almeno due versioni. I nomi hanno l'hash: un file vecchio non può passare per nuovo. Rimisurare in produzione.
- **Secondo controllo (in parte):** La prova originale è un effetto del banco: agenti/prestazioni/La prova manda cache-control: max-age=0, che la produzione secondo F10 non manda (solo etag e last-modified). Senza intestazione Chromium tiene i file validi per circa il 10% della loro età. Rifatto su mie copie del server: file vecchi di 48 ore, zero richieste alla seconda apertura, con e senza service worker, 1,6-1,7 s come con immutable (1,6-1,7). File appena rilasciati (36 secondi): 67 riconvalide, 3,4-3,5 s in HTTP/1.1 e 2,3 s in HTTP/2, contro 1,5-1,6 con immutable. Quindi non «a ogni apertura»: succede quando la validità presunta è scaduta, cioè soprattutto nei giorni con più rilasci. In HTTP/2 il costo è circa 0,7 s, non 2. Confermato leggendo sw.js che la cache fa-runtime-v2 non viene mai potata. Le intestazioni di produzione non le ho verificate.
- **Correzione alla proposta (vale questa):** Titolo da correggere: «Dopo un rilascio il telefono richiede spesso di nuovo 67 file che ha già». Basta l'intestazione immutable sul server: con quella le richieste sono zero anche passando dal service worker di oggi, quindi la regola «prima la cache» in sw.js non serve alla velocità e si può lasciare com'è. no-cache su index.html e sw.js: ok. La potatura della cache resta utile come lavoro separato. Prima di farlo, leggere le intestazioni vere in produzione.
- **Già noto:** F10, aperta e vera oggi per sw.js (la cache ora si chiama fa-runtime-v2 e continua a crescere)

### Fetta 2: Barre a richiesta, server

Il dettaglio di un titolo accetta quante barre e prima di quale data; senza parametri risponde come oggi. Gli indicatori si calcolano sulla serie intera e poi si tagliano, la risposta dice il totale, la chiave di cache comprende i due parametri. Non è la rotta `ohlcv`, che è solo giornaliera e senza indicatori.

#### prestazioni/PR9 — Cambiare intervallo sul grafico scarica e ridisegna migliaia di barre per mostrarne poche

Impatto 3/5 · sforzo L

- **Dove:** frontend/src/hooks/useStockDetail.ts:23-45; frontend/src/lib/indicatoriCompatti.ts:25-39 (ricrea dieci serie di oggetti); frontend/src/pages/StockDetailPage.tsx:606, 667, 695 (key={range}: tre grafici rifatti a ogni cambio)
- **Misura:** AAPL a 1h: 5.071 barre, 996KB di JSON (299KB compressi), circa 1,1 s in produzione; 1G 2.677 barre, 503KB; 5min 4.515 barre, 891KB. Provato tagliando la risposta alle ultime 1.500 barre, due giri a CPU 4x: compiti lunghi a 1h da 676-868 a 454-492ms, il più lungo da 289-363 a 148-159; 5min da 436-485 a 313-333. Peso a 1h da 299 a 93KB. L'avvio della scheda invece non migliora in modo chiaro (948-979 contro 800-1.001).
- **Che cosa comporta:** È la pagina più aperta (345 volte in 60 giorni). Il clic risponde subito, ma poi la pagina resta bloccata a tratti per mezzo secondo o più, e su rete mobile si aspettano 300KB a intervallo.
- **Proposta:** Parametro barre=1500 sul dettaglio, con gli indicatori calcolati dal server sulla serie intera e poi tagliati, così EMA200 e MACD non cambiano. Il resto si chiede quando la vista arriva a meno di 100 barre dal bordo sinistro o si preme «tutto», conservando la posizione. La risposta dice quante barre esistono in totale. Il key={range} resta: evita un difetto documentato.
- **Correzione alla proposta (vale questa):** La direzione è giusta ma lo sforzo è maggiore di quanto scritto. Aggiungendo barre a sinistra gli indici logici cambiano, e lib/chartInitialView.ts applica la finestra d'apertura una volta per serie: bisogna spostare la vista del numero di barre aggiunte su tutti e tre i grafici sincronizzati. Le quotazioni ricostruiscono mergedOhlcv ogni 15 s, e i disegni ancorati a date più vecchie delle 1.500 barre vanno conservati. Provare prima solo 1h e 5min, dove il guadagno si vede; a 1S e 1G non conviene.
- **Già noto:** FA-181 e FA-182 chiuse hanno compattato gli indicatori; il numero di barre è ancora questo oggi

### Fetta 3: Barre a richiesta, grafico

1.500 all'apertura; scorrendo indietro arrivano le altre senza perdere posizione né zoom.

#### prestazioni/PR9 — vedi fetta 2

### Fetta 4: Misure e ricariche oneste

La misura del RUM parte dal cambio di pagina; un solo ascoltatore per la fine della scansione.

#### prestazioni/PR7 — La misura «dati freschi» conta anche il tempo passato su altre pagine: i 15 secondi non sono tutti attesa

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/hooks/useMisuraFreschezza.ts:40-50 (parte sempre da performance.timeOrigin, anche se la home è la seconda pagina della visita); frontend/src/lib/avvioHome.ts:91-97 e frontend/src/hooks/useDashboardSummary.ts:12-15; tetto a 60.000ms in backend/app/api/rum.py:30
- **Misura:** Valori inviati davvero dalla pagina, coi tempi API di produzione: home a freddo 568ms; aprendo un titolo e toccando Home dopo 12 s: 12.667ms, benché la home fosse pronta in meno di un secondo; conto in errore due volte: 31.628ms, attesa reale (PR2); riaprendo dopo 10 s: nessun invio in 45 s, perché riepilogo e mercato ripristinati hanno meno di 60 s e si richiedono solo dopo 5 minuti, oltre il tetto. Su telefono medio simulato le quattro risposte critiche arrivano entro 0,96 s. Non posso dire quale caso spieghi ciascuno dei 9 campioni.
- **Che cosa comporta:** L'obiettivo dei 2 s risulta mancato per ragioni sbagliate, i casi più rapidi non vengono contati e i guasti veri del conto restano nascosti nella media.
- **Proposta:** Fissare l'inizio così: se la prima rotta del caricamento è «/», performance.timeOrigin; altrimenti l'istante di montaggio della home. Non inviare se la pagina è stata nascosta prima dell'arrivo o se si è passati dal login. Contare come fresca una query ripristinata entro il suo staleTime. Registrare a parte l'esito: con errore o senza. Ripartire da zero col conteggio dopo il rilascio e giudicare l'obiettivo solo sui campioni nuovi.
- **Correzione alla proposta (vale questa):** ok. È un difetto della misura, non dell'app: l'utente non lo incontra. Aggiungere che chi arriva sulla home dopo più di 60 s passati altrove oggi non viene contato affatto. Va rilasciato prima o insieme a PR2 e PR3, altrimenti il loro effetto non si può giudicare.
- **Già noto:** FA-179 fase D chiusa: il difetto della misura è nuovo

#### prestazioni/PR8 — Sulla home la fine di una scansione avvisa due volte e ricarica due volte gli stessi dati

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/hooks/useScanStatus.ts:43-90 e frontend/src/hooks/useScoreRecompute.ts:43-96 (ogni uso apre il proprio flusso e ha il proprio avviso); usati sia da ScanProgressToast.tsx:219 e ScoreRecomputeToast.tsx:73 sia da ScanHeaderButton.tsx:48-49, montato anche su telefono dove HomePage lo nasconde solo con «hidden sm:block»
- **Misura:** Simulata la fine di una scansione: sulla home due avvisi identici «Scan completato: 7 nuovi alert generati» e due richieste ciascuno per summary e market-summary; su Mercati un avviso solo. Sulla home del telefono si aprono 4 flussi permanenti invece di 2.
- **Che cosa comporta:** Succede a ogni scansione che finisce con la home aperta: messaggio doppio, circa 60KB in più scaricati e due ridisegni della pagina più pesante.
- **Proposta:** Separare i ruoli. useScanStatus e useScoreRecomputeStatus leggono solo la cache. Flusso, avviso e invalidazioni passano in useScanStatusLive e useScoreRecomputeLive, montati una volta sola in Layout. ScanHeaderButton usa le versioni di sola lettura. Test: con home e Layout montati, una transizione running → success dà un avviso e un EventSource per tipo.
- **Correzione alla proposta (vale questa):** ok. La versione di sola lettura deve restare una useQuery con la stessa chiave, senza refetchInterval proprio, altrimenti senza flusso aperto riparte il giro di riserva dei 30 s.
- **Già noto:** E-32 parla dei due flussi sempre aperti; il doppione sulla home e il doppio avviso sono nuovi

## Rischi

- Una regola di cache sbagliata su `index.html` o sul service worker blocca gli aggiornamenti: quei file restano `no-cache`, e un test lo fissa.

## Criteri di accettazione

- `/assets/*` risponde `immutable` per un anno; `index.html`, `sw.js` e il manifesto `no-cache`.
- A un'ora la prima risposta porta al massimo 1.500 barre e pesa meno di 100 KB compressi (oggi 299).
- La misura «dati freschi» parte dall'apertura della pagina, non dell'app.
- La fine di una scansione avvisa e ricarica una volta sola.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi, `ruff` e `pytest` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

Nessuna: corregge cose che oggi non funzionano come dichiarato.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Il cancello di primo disegno non si vede mai: trova sempre in cache la risposta della sessione e nasce aperto.** Dato che gli scheletri per scheda bastano (salto 0,001 all'apertura normale), togliere FirstPaintGate dalla home insieme a firstPaint.ts, oppure escludere la chiave «me» se lo si vuole davvero (frontend/src/components/ui/first-paint-gate.tsx:85-88; verificato: 0 comparse in un avvio a freddo)
- **Sei richieste di quotazioni ogni 15 secondi sulla home, con 12 titoli chiesti due volte (142 per 130 unici).** Un raccoglitore unico in pagina: unione dei ticker, blocchi da 50, tre richieste invece di sei; ogni scheda legge i suoi (useLiveQuotes in PreferitiStrip.tsx:63, TopMoversCard.tsx:400, LiveVolumeMoversCard.tsx:94, MarketPulseJumbotron.tsx:824 e 871)
- **Il paniere dei mercati e le posizioni si aggiornano ogni 15 secondi anche a borse chiuse.** Come useLiveQuote: 60 secondi quando nessuno strumento ha is_live vero. Le crypto sono sempre vive: per loro valutare 30 secondi (frontend/src/hooks/useLiveAssets.ts:46 e frontend/src/hooks/usePositions.ts:16)
- **I flussi di stato restano aperti a pagina nascosta.** Chiuderli dopo 60 secondi di pagina nascosta e riaprirli al ritorno con una lettura immediata dello stato (E-32, ancora vera) (frontend/src/hooks/useScanStatus.ts:43 e frontend/src/hooks/useScoreRecompute.ts:43)
- **46 dei 67 file JavaScript della home pesano meno di 2KB.** Raggruppare icone e componenti ui condivisi in un solo pezzo e rimisurare. Da fare dopo PR6, che toglie il costo alle aperture successive (frontend/vite.config.ts, manualChunks)
- **Il codice della home parte solo dopo aver eseguito il file d'ingresso.** In main.tsx, accanto a precaricaHome, avviare import("@/pages/HomePage") quando il percorso è «/»; lo stesso per StockDetailPage in precaricaTitolo (frontend/src/App.tsx (lazy HomePage) e frontend/src/main.tsx; sul telefono simulato HomePage si chiede a 642ms, l'ingresso è arrivato a 355)
- **Metà del JavaScript scaricato all'avvio non si usa (49% usato su home e scheda titolo).** Vedere che cosa trascina il pezzo «table» nella home e caricare a richiesta dialoghi e menu a tendina (table-BGyZlCjJ.js: 64KB inutilizzati su 80; select-sCls48Yx.js: 44 su 51 nella scheda titolo)
- **F10 aperto: i file con hash passano sempre dalla rete e la cache del service worker non si svuota mai.** `Cache-Control: public, max-age=31536000, immutable` su /assets; in sw.js prima la cache per /assets e potatura dei file non citati dal guscio corrente. (backend/app/main.py:1053; frontend/public/sw.js:11 e :60-80)
- **Il cancello di primo disegno della home non si vede mai: è codice morto.** Toglierlo da HomePage insieme a lib/firstPaint.ts. Il comportamento attuale, schede subito, è quello giusto. (components/ui/first-paint-gate.tsx (stato `warm`): la risposta di `me` è sempre in cache prima della home; prova La prova: sovrapposizione vista 0 volte su telefono e desktop)

## Piano a fette

- [ ] Fetta 1 — File dell'app in cache: Intestazioni diverse per file con l'impronta nel nome e per i punti d'ingresso; file: `frontend/public/sw.js`, `backend/app/main.py`; test: pytest sulle intestazioni di un file in `/assets`, `index.html`, `sw.js`, manifesto e 404; ~80 righe
- [ ] Fetta 2 — Barre a richiesta, server: Il dettaglio di un titolo accetta quante barre e prima di quale data; senza parametri risponde come oggi. Gli indicatori si calcolano sulla serie intera e poi si tagliano, la risposta dice il totale, la chiave di cache comprende i due parametri. Non è la rotta `ohlcv`, che è solo giornaliera e senza indicatori; file: `backend/app/api/stocks.py`, `backend/app/api/indicatori_compatti.py`; test: pytest: ultime N, pagina precedente, inizio della storia, indicatori uguali sul tratto comune; tipi rigenerati; ~200 righe
- [ ] Fetta 3 — Barre a richiesta, grafico: 1.500 all'apertura; scorrendo indietro arrivano le altre senza perdere posizione né zoom; file: `frontend/src/hooks/useStockDetail.ts`, `frontend/src/lib/indicatoriCompatti.ts`, `frontend/src/pages/StockDetailPage.tsx`; test: vitest: caricamento al bordo, unione senza doppioni, indicatori uguali sul tratto comune; ~300 righe
- [ ] Fetta 4 — Misure e ricariche oneste: La misura del RUM parte dal cambio di pagina; un solo ascoltatore per la fine della scansione; file: `frontend/src/hooks/useMisuraFreschezza.ts`, `frontend/src/lib/avvioHome.ts`, `frontend/src/hooks/useDashboardSummary.ts`, `backend/app/api/rum.py`, `frontend/src/hooks/useScanStatus.ts`, `frontend/src/hooks/useScoreRecompute.ts`, `frontend/src/components/ScanProgressToast.tsx` e altri 2 citati nei rilievi; test: vitest: due pagine di seguito, un evento e una ricarica; ~140 righe
