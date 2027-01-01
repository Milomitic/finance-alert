# FA-249 — Una scheda in errore non dice il falso, e una richiesta non resta appesa

**Stato:** pronta, da costruire a fette · **Priorità:** P1 · **Area:** Frontend  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** stati/ST2, stati/ST10, interni/I5, stati/ST6, stati/H3, stati/ST7

**Da fare dopo:** FA-226 unita: usa il suo componente per la riga «Dati delle HH:MM».

## Obiettivo

«Non c'è» e «non è arrivato» sono due frasi diverse, ovunque. Una richiesta senza risposta finisce, e un guasto resta dentro la sua scheda.

## Cosa NON fa

- Non cambia la regola di FA-226 sui dati buoni che restano: la usa.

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

### Fetta 1: Errore non è vuoto, scheda titolo

Ogni scheda della pagina titolo distingue «non c'è» da «non è arrivato», e ha «Riprova»

#### stati/ST2 — Nella scheda titolo, se una chiamata fallisce, la scheda afferma una cosa falsa invece di dire che c'è stato un errore

Impatto 4/5 · sforzo M

- **Dove:** components/stock/InstitutionalHoldersCard.tsx:234-256; InsidersAnalystCard.tsx:282-343; StockTechnicalCard.tsx:32 e 88 (l'hook rende `isError`, la scheda non lo legge); CompanyOverviewCard.tsx:159; FundamentalsCard.tsx:669-684; NewsCard.tsx:185-196; AnalystTargetCard.tsx:574; TechnicalKpiCard.tsx:302-308; MicroDataCard.tsx:879; StockScoreCard.tsx:745-749
- **Misura:** La prova: su AAPL rispondono solo dettaglio e quotazione, il resto dà 500. A schermo: «Nessun fondo tracciato detiene questo titolo», mentre l'intestazione della stessa pagina dice «40 fondi lo detengono»; «Nessuna transazione insider direzionale recente»; «Punteggio tecnico non ancora calcolato»; «Nessuna stima analista disponibile»; «News non disponibili per questo ticker»; circa quaranta «—» in Valuation & Quality. Nove schede non hanno «Riprova» nel corpo (alcune hanno solo l'icona di aggiornamento). Solo «Titoli simili» e «Reazioni alle trimestrali» dicono l'errore e offrono «Riprova».
- **Che cosa comporta:** Sulla pagina più aperta (345 volte in 60 giorni) un guasto momentaneo si legge come un fatto sul titolo: nessun fondo, nessun insider, nessun analista. Non c'è modo di accorgersene.
- **Proposta:** In ognuna delle schede, subito dopo il ramo di caricamento: `if (q.isLoadingError) return <Card><CardContent className="p-3"><SectionTitle …/><QueryError message="dei fondi" errore={q.error} onRetry={q.refetch} isRetrying={q.isFetching}/></CardContent></Card>`. Testi: «dei fondi», «delle operazioni degli insider», «del punteggio tecnico», «del profilo», «dei fondamentali», «delle notizie», «delle stime degli analisti», «degli indicatori». Le frasi «Nessun…» restano solo a risposta arrivata. StockTechnicalCard usa l'`isError` che il suo hook già calcola; il 404 resta «non ancora calcolato». Un test a tabella: ogni scheda con la query in errore mostra `role=alert` e non contiene «Nessun».
- **Correzione alla proposta (vale questa):** Ok, ma quattro schede (Fundamentals, Valuation, Analyst, Insider) leggono la stessa query dei fondamentali: con un QueryError ciascuna uscirebbero quattro errori uguali. Il messaggio pieno con «Riprova» va nella scheda Fondamentali, nelle altre una riga corta «Fondamentali non caricati». Tenere le note SourceDegradedNote già presenti. StockScoreCard e TechnicalKpiCard passano solo a QueryError con onRetry.
- **Già noto:** F4 cita altre pagine (segnali, fondi, log): queste schede non ci sono. Ancora vero oggi

Fatta così: la riga corta dice anche la causa («Fondamentali non caricati. Il server ha
avuto un problema.») ed è `role="status"`, non `alert`, per non annunciare tre volte lo
stesso guasto; il profilo società ha il suo messaggio con «Riprova» (sugli ETF la scheda
Fondamentali non c'è, ed è l'unico «Riprova» di quella query).

### Fetta 2: Vicoli ciechi e calibrazione

«Non trovato» solo con un 404; con il server giù la pagina lo dice e ha il ritorno; la calibrazione in errore non si presenta come assente.

#### stati/ST10 — Vicoli ciechi negli errori: «non trovato» o «verifica che sia in catalogo» quando il server è solo giù, e a volte senza «Riprova»

Impatto 3/5 · sforzo S · stesso difetto: riconciliazione/R5, stati/ST9, segnali/H1, screener/H8, calendario/V1

- **Dove:** pages/StockDetailPage.tsx:354; pages/MarketDetailPage.tsx:126; pages/MacroDetailPage.tsx:142-157; pages/InstitutionalDetailPage.tsx:234-245; pages/StocksBrowserPage.tsx:592; pages/CalendarPage.tsx:334; components/positions/EtoroPortafoglioCard.tsx:212
- **Misura:** Con tutte le API a 500: /macro/1 dice «Indicatore non trovato.», /institutionals/ako «Portfolio non trovato.», entrambi senza «Riprova» e nei toni rose, che qui significano mercato. Lo screener dice solo «Errore nel caricamento». Il calendario scrive «ERRORE NEL CARICAMENTO — RIPROVARE» in maiuscolo, ma senza un bottone. Il portafoglio eToro in Posizioni dice «non disponibile» senza bottone. Sulla scheda titolo l'errore è l'unica cosa in pagina: manca anche il ritorno allo Screener.
- **Che cosa comporta:** Pensi che il titolo o l'indicatore sia stato tolto e lasci perdere, mentre bastava riprovare.
- **Proposta:** Distinguere il 404 dal resto con `ApiError.status`. 404: «AAPL non è in catalogo» con il collegamento «Cerca nello screener». Altro: `QueryError message="di AAPL"` senza la coda sul catalogo. Macro, fondo, screener, calendario ed eToro passano tutti a `QueryError` con `onRetry`. Tenere in alto la riga «← Screener» anche nell'errore.
- **Correzione alla proposta (vale questa):** Ok. Per la scheda titolo basta togliere la coda dal messaggio e mostrarla solo col 404: `messaggioErrore` aggiunge già la causa. EtoroPortafoglioCard riceve solo `errore: boolean`: va passato anche `onRetry` dalla pagina. Da fare nello stesso passaggio di ST1.
- **Già noto:** F4 cita titolo e screener (ancora veri), C-53 il vicolo cieco del titolo; macro, fondo, calendario ed eToro sono nuovi

#### interni/I5 — La calibrazione, se il server non risponde, scrive che non ci sono esiti; e quando risponde nasconde la colonna «Media»

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/settings/CalibrationPanel.tsx:46-68 (q.isError mai letto) e :130 (min-w-[420px])
- **Misura:** Con una risposta 500 simulata la scheda scrive «Nessun esito maturato a 21 giorni nel database: un esito nasce quando la sua finestra si chiude»: falso, gli esiti a 21 giorni sono 5.506 e la scheda accanto li conta. Con dati costruiti da me, le tabelle sono larghe 420 px in 355 a 1440, in 216 a 768, in 314 a 375: sei su sei tagliate, e a 1440 la quarta colonna, «Media», non si vede affatto. A 2560 ci stanno.
- **Che cosa comporta:** Un guasto si legge come un fatto sul motore: concludi che la calibrazione non è ancora misurabile. E quando i dati ci sono, sul tuo schermo manca il rendimento medio senza che niente dica che si può scorrere.
- **Proposta:** Prima del controllo sul conteggio: if (q.isError) return <QueryError message="della calibrazione" /> con Riprova. Tabelle: min-w-0 al posto di min-w-[420px], celle px-1.5; due colonne invece di tre fra 768 e 1919 (md:grid-cols-2 e tre solo sopra), così ogni tabella ha almeno 420 px a 1440. Già che si tocca: «Per confidenza» diventa «Per Forza», «Hit» diventa «Batte il mercato». Stesso «Riprova» negli errori di «Esiti per tipo» e «Per piano».
- **Correzione alla proposta (vale questa):** Le due colonne non servono. Provato iniettando CSS: col solo min-w-0 e px-1.5 le tre colonne stanno intere a 1440 (355 su 355) e a 375 (314 su 314). A 768 due tabelle su sei restano larghe 247-259 px in 216. Quindi: min-w-0, celle px-1.5, lg:grid-cols-3 al posto di md:grid-cols-3. «Hit» diventa «Batte il mercato» solo nel primo blocco: il riferimento da backtest è dichiarato direction-adjusted e non è misurato contro la mediana, lì si scrive «Verso giusto». Errore con QueryError; «Riprova» manca anche in PlanPerformancePanel.tsx:82-88 e in «Esiti per tipo», che è pure in rose invece che in red.

Fatta così: sui mercati il 404 ha due significati (simbolo sconosciuto, oppure seguito ma
Yahoo non ha risposto): «non è fra gli strumenti seguiti» si dice solo per il primo. Macro,
fondo e screener distinguevano già; lì è cambiato solo il colore. Il calendario usa
`statoStabile` e mostra «Dati delle HH:MM» se un aggiornamento fallisce.

### Fetta 3: Senza rete e col server muto

Ogni richiesta ha una scadenza, fatta con `AbortController` e `setTimeout` (cancellato a risposta arrivata) e unita al segnale ricevuto; non con `AbortSignal.timeout`, che gli orologi finti di vitest non fanno avanzare. Senza rete la home mostra i dati salvati o dice che manca la rete.

#### stati/ST6 — Senza rete la home diventa uno scheletro grigio che non finisce mai

Impatto 3/5 · sforzo S

- **Dove:** lib/freschezzaHome.ts:26-37 (`queryScadute` si apre solo se l'ultimo tentativo è FALLITO); pages/HomePage.tsx:532-542 (CancelloFreschezza). Senza rete React Query mette le richieste in pausa: non falliscono, quindi il cancello non si apre
- **Misura:** La prova e La prova: home buona, rete tolta. Dopo 3 minuti e anche dopo 10 ci sono 99 barre grigie, 170 caratteri di testo (i soli titoli delle schede), nessun messaggio. Quando la rete torna la pagina si riempie da sola entro 2,5 s. Lo stesso commento del file dice che lo scheletro eterno andava evitato, ma il caso «in pausa» è rimasto fuori.
- **Che cosa comporta:** In metropolitana o in ascensore l'app sembra bloccata, e i numeri di tre minuti prima, che sarebbero bastati, non si vedono più.
- **Proposta:** Passare anche `fetchStatus` a `queryScadute`: con `paused` la query non trattiene la pagina. In quel caso si mostrano gli ultimi dati con la fascia di ST3 «Connessione assente · dati delle 15:46». Resta la regola di FA-179 (niente numeri vecchi spacciati per freschi), perché l'ora è scritta. Test accanto a quelli esistenti: `fetchStatus: "paused"` deve rendere una lista vuota.
- **Correzione alla proposta (vale questa):** `fetchStatus: "paused"` copre solo l'assenza di rete dichiarata dal browser. Aggiungere una scadenza per le richieste appese: se la richiesta di una query scaduta è in volo da più di 8 s, non trattiene più la pagina (vedi H3). Da rilasciare insieme a ST3: senza la fascia con l'ora si tornerebbe a mostrare numeri vecchi con «LIVE», contro FA-179.
- **Già noto:** A-06 (chiusa) copriva il server in errore; il caso senza rete no. FP1 è vicina

#### stati/H3 — Se il server non risponde affatto, senza dare errore, la home resta uno scheletro: le richieste non hanno scadenza

Impatto 3/5 · sforzo S

- **Dove:** api/client.ts (`fetch` senza limite di tempo); lib/freschezzaHome.ts:26-37; pages/HomePage.tsx:525-544
- **Misura:** La prova a 375px: home buona, poi risposte appese. Dopo 3 minuti 99 barre e 170 caratteri, uguale dopo 13 minuti, nessun messaggio. Limite della prova: l'orologio è simulato. Nella realtà il browser prima o poi chiude la connessione, dopo un tempo che non ho misurato; fino ad allora vale lo scheletro.
- **Che cosa comporta:** È il caso dell'IP di casa cambiato o di una rete mobile che risulta attiva ma non passa: i numeri di pochi minuti prima spariscono e non si capisce perché. La correzione di ST6 con `paused` non lo copre.
- **Proposta:** In api/client.ts unire al segnale ricevuto un `AbortSignal.timeout(20_000)` per le sole GET, con eccezione esplicita per eventuali chiamate più lente (la più lenta misurata è 6,4 s). In messaggioErrore il TimeoutError diventa «Il server non risponde.». Per la home, in più, una richiesta in volo da oltre 8 s non trattiene la pagina: ultimi dati con l'ora scritta (fascia di ST3).
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.
- **Già noto:** no; vicino a ST6 e FP1

### Fetta 4: Un confine d'errore per scheda

Una risposta malformata abbatte la sua scheda, non la pagina.

#### stati/ST7 — Una sola risposta malformata abbatte tutta la pagina: nessuna scheda ha un proprio confine d'errore

Impatto 2/5 · sforzo M

- **Dove:** components/Layout.tsx:498 (l'unico confine sul contenuto); gli altri tre, righe 528-537, proteggono i toast e il contatore. components/ErrorBoundary.tsx:52-82 (pannello di errore)
- **Misura:** La prova: una API alla volta rende `{}`. Home: 10 su 22 fanno cadere l'intera pagina (visita, sui-tuoi-titoli, posizioni, live-movers, quotazioni, confluenze, analisti, fondi, andamento eToro, riepilogo). Scheda titolo: 10 su 21 (fra cui avvisi di prezzo, titoli simili, storico del punteggio, stato delle fonti). Mercati: 5 su 10. Confini attorno a una singola scheda: 0. Al posto della pagina compare «Errore di rendering» con `TypeError: Cannot read properties of undefined…`, senza «Riprova». La risposta `{}` è una forzatura del banco: nella realtà il caso è un campo nullo imprevisto, o una scheda aperta da prima di un rilascio.
- **Che cosa comporta:** Il difetto di una riga secondaria, per esempio «Dall'ultima visita», toglie conto, mercati e segnali. Ricaricare non basta se il dato resta quello.
- **Proposta:** Un componente `ConfineScheda` sopra ErrorBoundary con `fallback` a forma di scheda, stessa altezza minima, testo «Questa scheda non si è caricata.» e bottone «Riprova», che azzera il confine e invalida le query della scheda. Avvolgere ogni blocco di primo livello: circa 15 in HomePage, circa 14 in StockDetailPage, 4 in MarketsPage. Per strisce e note decorative `fallback={null}`. Nel pannello di pagina: titolo «Questa pagina ha avuto un problema», bottoni «Ricarica» e «Vai alla dashboard», dettaglio tecnico chiuso. Test: per ogni scheda della home una risposta `{}` lascia visibile l'h1 e almeno 10 schede.
- **Secondo controllo (in parte):** La struttura è vera: nel repo ErrorBoundary è usato solo in Layout.tsx:498 (tutta la pagina) e 528-537 (toast e contatore). Con risposta `{}` rimisuro home 9 su 22, non 10, e titolo 10 su 21; con `[]` 7 e 8. Ho provato anche un guasto meno artificiale, un solo campo lista o oggetto messo a null: cadono la home in 7 casi su 24 e il titolo in 14 su 30. Le risposte però vengono da modelli Pydantic e i tipi sono controllati in build (FA-111): forme simili sono improbabili, e non ho trovato un caso reale. Resta plausibile una scheda del browser più vecchia del rilascio. Mercati non riprovata.
- **Correzione alla proposta (vale questa):** Ridurre l'ambito: un confine attorno a ciascun blocco secondario di HomePage (visita, sui tuoi titoli, movers, confluenze, analisti, fondi, andamento eToro) e, nella scheda titolo, attorno a pari, reazioni alle trimestrali, storico del punteggio e note sulle fonti. Sono circa 12 involucri, riusando ErrorBoundary con un `fallback` a scheda. Per «Riprova» serve una `key` che cambia: il confine non si azzera da solo. Basta un test per pagina, non uno per API.

## Rischi

- Una scadenza troppo corta fa fallire le chiamate lente ma buone: 20 secondi, e nessuna scadenza sui flussi SSE.

## Criteri di accettazione

- Un errore non produce mai una frase che nega l'esistenza del dato: per ogni scheda toccata, tre testi diversi per risposta vuota, 404 e 500.
- Una richiesta che non risponde finisce entro 20 secondi, con «Riprova».
- Una scheda che lancia un'eccezione non porta via la pagina.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

Nessuna: corregge cose che oggi non funzionano come dichiarato.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Con il server guasto macro dice «Indicatore non trovato» e il fondo «Portfolio non trovato».** Distinguere il 404 dagli altri errori e usare QueryError con «Riprova» (D-70 e D-74, ancora veri; provato con lo scenario errori). (frontend/src/pages/MacroDetailPage.tsx:142-157; frontend/src/pages/InstitutionalDetailPage.tsx:234-246)
- **FP1 aperto: senza server non si consulta niente (nessun indexedDB nel codice).** Partire dalla sola home, che salva già l'ultima risposta: mostrarla con la fascia «Dati delle HH:MM: server non raggiungibile, riprovo». Cancellarla al logout. (frontend/public/sw.js, frontend/src/lib (avvioHome))
- **Gli errori delle azioni mostrano il dettaglio tecnico del server.** Usare `messaggioErrore(err)` come fanno già le schede: «Segnale non archiviato. Il server ha avuto un problema.» (hooks/useAlertMutations.ts:7-11, hooks/usePositions.ts:23-27; visto «Errore aggiornamento segnale: errore simulato»)
- **Con la sessione scaduta la pagina aperta resta lì finché non si torna in primo piano.** Un `QueryCache({ onError })` che su un 401 invalida `["me"]`: la guardia porta da sola al login e poi riporta alla pagina. (api/client.ts:32-40, lib/query-client.ts; prova: 10 minuti di 401 su /stocks/AAPL, stesso indirizzo; in Posizioni «accedi di nuovo» senza collegamento)
- **In errore la pagina dice «verifica che sia in catalogo» anche quando è il server a non rispondere, e non c'è il ritorno allo screener.** Quel testo solo su 404; altrimenti «Non riesco a caricare XYZ». Tenere sopra la riga con «← Screener». (frontend/src/pages/StockDetailPage.tsx (ramo detail.isError))

## Piano a fette

- [x] Fetta 1 — Errore non è vuoto, scheda titolo: Ogni scheda della pagina titolo distingue «non c'è» da «non è arrivato», e ha «Riprova»; file: `frontend/src/components/stock/InstitutionalHoldersCard.tsx`, `frontend/src/components/stock/InsidersAnalystCard.tsx`, `frontend/src/components/stock/StockTechnicalCard.tsx`, `frontend/src/components/stock/CompanyOverviewCard.tsx`, `frontend/src/components/stock/FundamentalsCard.tsx`, `frontend/src/components/stock/NewsCard.tsx`, `frontend/src/components/stock/AnalystTargetCard.tsx` e altri 3 citati nei rilievi; test: vitest: per ogni scheda risposta vuota, 404 e 500, tre testi diversi; ~250 righe
- [x] Fetta 2 — Vicoli ciechi e calibrazione: «Non trovato» solo con un 404; con il server giù la pagina lo dice e ha il ritorno; la calibrazione in errore non si presenta come assente; file: `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/pages/MarketDetailPage.tsx`, `frontend/src/pages/MacroDetailPage.tsx`, `frontend/src/pages/InstitutionalDetailPage.tsx`, `frontend/src/pages/StocksBrowserPage.tsx`, `frontend/src/pages/CalendarPage.tsx`, `frontend/src/components/positions/EtoroPortafoglioCard.tsx`, `frontend/src/components/settings/CalibrationPanel.tsx`; test: vitest: 404 e 500 sulle pagine di dettaglio; calibrazione in errore; ~180 righe
- [ ] Fetta 3 — Senza rete e col server muto: Ogni richiesta ha una scadenza, fatta con `AbortController` e `setTimeout` (cancellato a risposta arrivata) e unita al segnale ricevuto; non con `AbortSignal.timeout`, che gli orologi finti di vitest non fanno avanzare. Senza rete la home mostra i dati salvati o dice che manca la rete; file: `frontend/src/lib/freschezzaHome.ts`, `frontend/src/pages/HomePage.tsx`, `frontend/src/api/client.ts`; test: vitest: richiesta che non risponde mai con orologio finto, `navigator.onLine` falso; ~180 righe
- [ ] Fetta 4 — Un confine d'errore per scheda: Una risposta malformata abbatte la sua scheda, non la pagina; file: `frontend/src/components/Layout.tsx`, `frontend/src/components/ErrorBoundary.tsx`; test: vitest: una scheda che lancia, le altre restano; il messaggio ha «Riprova»; ~150 righe
