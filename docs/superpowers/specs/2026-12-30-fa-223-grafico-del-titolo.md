# FA-223 — Il grafico mostra quello che si è chiesto: primo cambio di durata, confronto, indicatori

**Stato:** pronta, da costruire a fette · **Priorità:** P1 · **Area:** Grafico  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** grafico/GR1, grafico/GR10, grafico/GR2, grafico/GR3, stati/H1, mercati/ME6, grafico/GR4, grafico/GR8, scuro/SC3, accessibilita/X5, titolo/T8

## Obiettivo

Cambiare durata, confrontare con un indice e accendere un indicatore danno subito il risultato giusto, senza errori interni.

## Cosa NON fa

- Non sposta il grafico nella pagina (FA-227) e non tocca disegni e schermo intero (FA-243).
- Non cambia quante barre manda il server (FA-248).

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

### Fetta 1: Il primo cambio di durata

I tre grafici si rimontano per durata e per stato dei dati, segnaposto o definitivi: `range|attesa` e `range|pronto` come `key`. Guardie nelle tre pulizie di PriceChart, che oggi toccano un grafico già distrutto.

#### grafico/GR1 — Alla prima scelta di un'altra durata il grafico mostra 8 candele e il 90% del riquadro è vuoto

Impatto 5/5 · sforzo S

- **Dove:** frontend/src/pages/StockDetailPage.tsx:606, 667, 695 (`key={range}`); si combina con frontend/src/components/stock/PriceChart.tsx:503-538 e frontend/src/hooks/useChartSync.ts:107-119
- **Misura:** Non dipende dall'ora né dal 5min: succede su ogni durata non ancora aperta, su AAPL, XYZ e RACE.MI, con orologio vero o fermo e anche coi tempi di produzione (scenario «lento»). Barre visibili / copertura del riquadro a 1440: 5min 8 su 4515 (9%), 30min 8 (9%), 1h 8 (8%), 1S 8 (9%), 1M 8 (9%). A 2560 copertura 3%, a 1920 5%, a 768 8%, a 375 20%. RSI e MACD uguali. La seconda volta sulla stessa durata è giusto (200, 260 barre) perché i dati sono già in memoria; anche aprendo l'indirizzo con ?range=5m è giusto. Sequenza registrata: il grafico nasce subito con le barre della durata precedente; quando arrivano le nuove, durante il ricarico delle serie l'asse contiene per un istante l'unione delle due (7197 posizioni); useChartSync crede che l'utente abbia trascinato oltre i dati e «corregge» a 4507..4595, cioè le ultime 8 barre (MIN_VISIBLE_BARS), scavalcando la finestra giusta 4315..4520 chiesta da PriceChart.
- **Che cosa comporta:** Sulla pagina più aperta dell'app, ogni primo cambio di durata per ogni titolo dà un grafico inutilizzabile: bisogna premere «Reimposta zoom» (che funziona: da 8 a 260 barre) o cambiare durata due volte. Durante l'attesa si vedono anche candele giornaliere su un asse a ore.
- **Proposta:** Rimontare i tre grafici quando arrivano i dati definitivi: `const chiaveGrafico = `${range}|${detail.isPlaceholderData ? "attesa" : "pronto"}`` e `key={chiaveGrafico}` su PriceChart, RsiPanel e MacdPanel. Provato sostituendo le tre chiavi nel file servito: 5min 200/4515 (98%), 1S 260/557 (98%), 1h 210/5071 (98%), nessun'altra modifica. Aggiungere al gate UI una prova che passa da 1G a 5min e controlla che la finestra non sia di 8 barre. Attenzione: se per il rilievo ME6 si aggiunge `placeholderData` al dettaglio indice, serve la stessa chiave anche lì.
- **Correzione alla proposta (vale questa):** ok. Provata da me sostituendo le tre chiavi nel file servito: 5min 200, 1h 210, 1S 260, 1G 252, copertura 98%. Da fare insieme a GR10: con la chiave nuova i grafici si rimontano una volta in più e le eccezioni passano da 1 a 2 a ogni primo cambio di durata; con anche la guardia di GR10 sono 0.

#### grafico/GR10 — A ogni cambio di durata e uscendo dalla scheda parte un errore interno del grafico

Impatto 1/5 · sforzo S

- **Dove:** frontend/src/components/stock/PriceChart.tsx:628-630 e 647-649 (`removePriceLine`), 705-709 (`setMarkers([])`): girano dopo la pulizia di :456-475, che ha già chiamato `chart.remove()`
- **Misura:** «Object is disposed», 1 a ogni cambio di durata e 1 uscendo verso lo Screener; 0 cambiando tema, tipo di grafico, spegnendo EMA o RSI. Traccia: React esegue le pulizie nell'ordine in cui gli effetti sono scritti, quindi prima distrugge il grafico; poi la rimozione della riga dell'avviso e delle frecce chiede un nuovo disegno, che fallisce al fotogramma successivo. Su AAPL è la riga dell'avviso di prezzo; su XYZ, che non ha righe né disegni, l'errore esce lo stesso e il candidato è la pulizia delle frecce. RsiPanel, MacdPanel, useChartSync, MiniTrendChart e legenda non c'entrano.
- **Che cosa comporta:** Nessun effetto visibile misurato: riguarda il grafico vecchio, già tolto. Il danno è che la console si riempie di errori finti che nascondono quelli veri, e un controllo «nessun errore in pagina» non si può attivare. Non è la causa delle 8 candele (GR1): tolti gli errori da soli, le 8 candele restano.
- **Proposta:** In quelle tre pulizie uscire subito se il grafico non c'è più: `if (!chartRef.current) return;` prima di `removePriceLine` e di `setMarkers([])` (`chartRef.current` è già null dopo la distruzione). Provato con una guardia equivalente nel file servito: 0 errori su tre cambi di durata, RSI e MACD riaccesi e uscita dalla pagina. Poi aggiungere al gate UI l'ascolto di `pageerror` sulla scheda titolo.
- **Correzione alla proposta (vale questa):** ok, ma nello stesso intervento di GR1: la sola correzione di GR1 raddoppia le eccezioni al primo cambio di durata (2 invece di 1).

### Fetta 2: La linea di confronto

La base è la prima barra comune dentro la finestra visibile, non la prima della storia. Se non ce ne sono, lo si scrive.

#### grafico/GR2 — Scegliendo un benchmark sul grafico giornaliero non compare nessuna linea, e nessuno lo dice

Impatto 4/5 · sforzo S

- **Dove:** frontend/src/lib/benchmarkOverlay.ts:55-57 (rende una lista vuota se il confronto non esiste già alla prima barra del titolo); frontend/src/pages/StockDetailPage.tsx:229-243 (nessun uso di isError, isFetching o serie vuota)
- **Misura:** AAPL 1G + S&P 500: 0 punti disegnati, il menu dice «S&P 500» e il grafico è identico a prima. Causa: la storia del titolo parte dal 5/5/2016, quella dell'indice dal 29/12/2016 (dieci anni mobili), e basta che il confronto cominci un giorno dopo perché tutta la linea sparisca. Sui dati registrati a 1G l'S&P 500 è vuoto per tutti e quattro i titoli disponibili (AAPL, XYZ, RACE.MI, TECL). Anche AAPL contro XYZ è vuoto, per 4 giorni di differenza; RACE.MI a 5 e 30 minuti è vuoto contro qualunque titolo o indice USA, perché Milano apre prima. Con un titolo inesistente («PIPPO») il campo resta scritto con la × come se il confronto fosse attivo, senza messaggio.
- **Che cosa comporta:** Proprio nella durata predefinita il confronto con l'indice sembra rotto. L'utente non può distinguere fra dato assente, titolo sbagliato e caricamento.
- **Proposta:** 1) In `rebaseBenchmark` usare come base la prima barra del titolo in cui il confronto ha un prezzo, non la prima in assoluto; prima di quella data semplicemente non c'è linea. 2) Aggiornare i test, che oggi non coprono il confronto più giovane. 3) Accanto al campo un testo breve sulla stessa riga, `text-xs`: mentre carica «Carico XYZ…»; su 404 «Titolo PIPPO non trovato», in `text-destructive`; con serie vuota «Nessun dato di S&P 500 per questa durata».
- **Correzione alla proposta (vale questa):** ok. La base va scelta come in GR3 (stessa funzione, un solo intervento): GR2 e GR3 vanno fatti insieme. Il messaggio d'errore solo su 404; sugli altri errori «Confronto non disponibile ora».
- **Già noto:** C-44, solo per il titolo inesistente senza messaggio: ancora vero oggi. La linea vuota è nuova

#### grafico/GR3 — Quando il confronto si vede, parte da una data fuori schermo: linea lontana e candele schiacciate

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/lib/benchmarkOverlay.ts:55-66; frontend/src/pages/StockDetailPage.tsx:230-243
- **Misura:** La base è la prima barra di tutta la storia (anche dieci anni fa), non quella a sinistra dello schermo. Altezza delle candele visibili a 1440 prima e dopo: AAPL 5min + S&P da 244 a 66px, AAPL 1h + S&P da 255 a 105px, RACE.MI 1G + AAPL da 255 a 103px, AAPL 1G + RACE.MI da 258 a 163px. Con AAPL 1S la linea parte a 52 mentre il titolo è a 173, e la scala scende a prezzi negativi (−36). la foto: S&P a 322, candele a 344 compresse sotto la legenda.
- **Che cosa comporta:** Le due curve non partono insieme, quindi non si legge chi è andato meglio nel periodo guardato: AAPL +0,4% e S&P +0,9% sembrano due strumenti a prezzi diversi. In più si perde la lettura delle candele.
- **Proposta:** Passare a `rebaseBenchmark` un indice di base: `max(primaBarraComune, ohlcv.length - defaultVisibleBars(range))`, calcolando con quella stessa base anche i punti precedenti, così trascinando indietro la linea continua. Rifatto il conto sui dati veri: con S&P 500 le candele tornano al 100% dell'altezza a 5min, 1h, 1G e 1S, RACE.MI + AAPL all'81%. Aggiungere nella legenda una voce per ogni confronto con la variazione dalla base: «S&P 500 +7,1% · AAPL +25,7% dal 29/12/25».
- **Correzione alla proposta (vale questa):** Base giusta, ma non basta con un titolo molto più mosso: AAPL + XYZ resta al 22% a 5min, 16% a 1h, 7% a 1G. Per quei casi escludere la linea di confronto dalla scala automatica (`autoscaleInfoProvider: () => null`, come le rette disegnate), accettando che possa uscire dal riquadro, con la variazione in legenda. Il testo di legenda deve riportare la data di base vera.

### Fetta 3: Un cambio di durata che fallisce non porta via la pagina

Scheda titolo e dettaglio indice tengono il contenuto di prima e il selettore. L'indice copia il rimedio che la scheda titolo ha già per l'attesa, e i suoi tre grafici prendono la stessa `key` della fetta 1: con `placeholderData` e la sola durata nascerebbero con le barre vecchie.

#### stati/H1 — Se fallisce il cambio di timeframe sparisce tutta la scheda titolo, e non c'è più il comando per tornare al periodo che funzionava

Impatto 4/5 · sforzo S

- **Dove:** pages/StockDetailPage.tsx:350 (`detail.isError || !detail.data`) e :103; hooks/useStockDetail.ts:22-43 (la chiave contiene `range`; `placeholderData` tiene i dati precedenti solo durante l'attesa, non in errore)
- **Misura:** La prova: AAPL caricata, tocco su «1h» con la sola chiamata detail a 503. A 375px la pagina passa da 9.016 a 693px, a 1440 da 3.267 a 841px, con «Errore nel caricamento di AAPL: verifica che sia in catalogo». I bottoni del timeframe rimasti sono 0. Dopo un minuto di server buono è ancora così; resta solo «Riprova». La proposta di ST1 (isLoadingError) non lo risolve, perché per la chiave nuova il dato non esiste.
- **Che cosa comporta:** Un solo grafico che non arriva toglie prezzo, punteggi, fondamentali e notizie già a schermo. Le chiamate per 1h e 5m sono fra le più pesanti: circa 1 MB e circa 1 secondo.
- **Proposta:** Tenere in StockDetailPage l'ultima risposta buona dello stesso ticker (anche cercandola in cache con `getQueriesData(["stock-detail", ticker])`) e usarla quando la chiave nuova è in errore. L'errore va dentro il riquadro del grafico, con `QueryError message="del grafico a 1h"`, «Riprova» e selettore del timeframe ancora attivo. L'errore a tutta pagina resta solo se non c'è nessuna risposta per quel ticker. Test: 1d buono, 1h in errore, testata e selettore visibili.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.
- **Già noto:** no; collegato a ST1, che non lo copre

#### mercati/ME6 — Dettaglio indice: cambiando la durata delle candele la pagina sparisce e torna in cima

Impatto 4/5 · sforzo S

- **Dove:** frontend/src/hooks/useMarketDetail.ts (useMarketDetail senza placeholderData); frontend/src/pages/MarketDetailPage.tsx:106 e 133-140 (pagina di caricamento intera)
- **Misura:** Provato sul telefono coi tempi veri: pagina alta 3.966px, scorsa a 300. Tocco «1S»: dopo 350 ms la pagina è alta 693px, il grafico non c'è più, lo scorrimento è a 0. Quando i dati arrivano resta a 0. la foto: solo barre grigie. La pagina del titolo non lo fa: useStockDetail.ts:27 tiene i dati precedenti.
- **Che cosa comporta:** Ogni confronto fra giornaliero e settimanale costa la perdita del punto in cui si era: sparisce anche il selettore appena toccato, e bisogna scorrere di nuovo fino al grafico.
- **Proposta:** Copiare in useMarketDetail la stessa `placeholderData` di useStockDetail (riusa la risposta solo se il simbolo è lo stesso). Durante l'attesa attenuare il grafico con `opacity-60` e mostrare lo stesso segno di caricamento della pagina del titolo (StockDetailPage.tsx:587). Test: cambio di durata con risposta in sospeso, il selettore resta nel documento.
- **Correzione alla proposta (vale questa):** ok. Aggiungere l'avviso «Aggiornamento…» copiandolo da StockDetailPage.tsx:592-595 e controllare che la finestra iniziale del grafico non si calcoli sulle barre vecchie (là è gestito con isPlaceholderData, riga 130).

### Fetta 4: RSI, MACD e scelta attiva

Riaccendere un indicatore non perde lo zoom; sulle durate a minuti l'asse scrive l'ora; in scuro la linea dell'RSI si vede sopra 70 e sotto 30; durata scelta e indicatori accesi si riconoscono.

#### grafico/GR4 — Riaccendere RSI o MACD butta via lo zoom del grafico dei prezzi

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/stock/RsiPanel.tsx:250-253 e frontend/src/components/stock/MacdPanel.tsx:165-168 (`fitContent` alla nascita del pannello), propagato da frontend/src/hooks/useChartSync.ts:87-134
- **Misura:** AAPL 1G: 252 barre visibili; RSI spento 252; RSI riacceso 1076 barre su tutti e tre i riquadri. Stesso esito col MACD. A 1S si passa da 8 a 549 barre su 557. Sul dettaglio indice succede il contrario: da una finestra trascinata al periodo 2178-2406 si salta alle ultime 91 barre. la foto: quattro anni di storia al posto di uno.
- **Che cosa comporta:** Chi ha inquadrato un periodo e accende un indicatore per leggerlo perde l'inquadratura, cioè nel momento esatto in cui gli serve.
- **Proposta:** Un grafico che si aggiunge agli altri deve prendere la loro finestra, non imporre la sua. In `useChartSync`: se al momento della registrazione c'è già un altro grafico, ignorare per 300 ms gli eventi di finestra del nuovo. Nei due pannelli, al posto di `fitContent()`: se il grafico dei prezzi ha già una `getVisibleLogicalRange()` applicare quella, altrimenti `fitContent()`. Provati insieme sul file servito: RSI e MACD spenti e riaccesi, sempre 252/251/252 barre, apertura e cambi di durata invariati. Sul dettaglio indice registrare anche MarketChart con serie e conteggio delle barre.
- **Correzione alla proposta (vale questa):** Valida per la scheda titolo. Sul dettaglio indice la causa è un'altra: MarketDetailPage.tsx:364-385 non passa `serie`, quindi `fitContent` lì non gira mai; il salto a 91 barre viene dalla vista predefinita del pannello appena nato, propagata dalla sincronia. Serve quindi passare anche `serie` ai due pannelli (oltre a registrare MarketChart con serie e conteggio, oggi `onReady?.(chart)` a MarketChart.tsx:179), altrimenti con i soli 300 ms il pannello nuovo resterebbe su una finestra diversa dal prezzo.

#### grafico/GR8 — Nei grafici a minuti RSI e MACD scrivono la stessa data più volte, senza l'ora

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/stock/RsiPanel.tsx:99 e frontend/src/components/stock/MacdPanel.tsx:77 (`timeVisible: false` fisso, nessun fuso); confronto con frontend/src/components/stock/PriceChart.tsx:220-235 e 275-280
- **Misura:** la foto, 5min a 2560: sotto RSI si legge «23 23 23 23 23 24 24 24 28 28 28…», mentre il prezzo sopra dice «11:00 12:00 13:00». Al passaggio del mouse il prezzo mostra «28 dic, 12:20», RSI e MACD «28 dic '26». Lo stesso difetto era già stato corretto nel grafico dell'indice ma non in questi due pannelli. Inoltre l'ora del prezzo è quella della borsa e nessun testo lo dice: alle 15:46 italiane l'ultima barra di AAPL è segnata 09:45.
- **Che cosa comporta:** Leggendo un incrocio del MACD a 5 o 30 minuti non si sa a che ora è avvenuto senza risalire al grafico sopra; e per un titolo USA l'ora va convertita a mente senza sapere che è un'altra ora.
- **Proposta:** Estrarre da PriceChart i due formattatori in `lib/asseTempo.ts` e usarli anche in RsiPanel e MacdPanel, passando `timeframe` ed `exchangeTz`; nel dettaglio indice `UTC`, come la legenda. Quando il fuso della borsa non è quello di chi guarda, aggiungere in legenda solo sulle durate a minuti: «ora di New York», in `text-muted-foreground`. L'asse resta in ora di borsa.
- **Correzione alla proposta (vale questa):** ok. I pannelli devono ricevere `timeframe` ed `exchangeTz`; sull'indice basta `timeVisible: isIntraday(range)` senza formattatore, come MarketChart (resta in UTC). Impatto ridotto: la linea verticale condivisa col prezzo permette già di leggere l'ora nel riquadro sopra.
- **Già noto:** no (il disallineamento orizzontale dei tre riquadri è un altro rilievo)

#### scuro/SC3 — In scuro la linea dell'RSI sparisce proprio nelle zone sopra 70 e sotto 30

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/stock/RsiPanel.tsx:45-46 (ALPHA_CENTER 0.08, ALPHA_SIDES 0.24), :60 (COLORE_RSI), :110-111 e :214-215; frontend/src/lib/coloriGrafico.ts (SERIE.rsi); frontend/src/components/market/MarketChart.tsx
- **Misura:** Linea #7c3aed: in scuro 2,61:1 nelle fasce estreme e 3,01:1 al centro; in chiaro 3,96 e 5,06. Colore e trasparenze sono gli stessi nei due temi. Le due fasce viola sono anche la macchia più grande della pagina scura. axe tace perché è un canvas.
- **Che cosa comporta:** Il momento in cui si guarda l'RSI è quando entra in ipercomprato o ipervenduto, e lì la linea si confonde col fondo viola.
- **Proposta:** In scuro linea #a78bfa e trasparenze 0,05 al centro e 0,14 ai lati: diventano 6,22:1 al centro e 5,40:1 nelle fasce. In RsiPanel e nel pannello dell'indice scegliere la terna con useTemaScuro() e riapplicarla al cambio tema, come già fanno assi e griglia. Il chiaro resta com'è.
- **Correzione alla proposta (vale questa):** Si corregge solo in RsiPanel.tsx. Il colore arriva come proprietà da lib/indicatorState.ts ed è modificabile dall'utente: usare #a78bfa in scuro solo quando il colore ricevuto è SERIE.rsi, altrimenti rispettare la scelta. Le trasparenze 0,05 e 0,14 dipendono solo dal tema. Aggiungere «scuro» alle dipendenze dell'effetto di stile, non a quello che crea il grafico, o si perde lo zoom. Mettere i contrasti in coloriGrafico.contrasto.test.ts.

#### accessibilita/X5 — Il timeframe scelto quasi non si distingue dagli altri, e gli indicatori non dicono se sono accesi

Impatto 3/5 · sforzo S · stesso difetto: design/T13

- **Dove:** frontend/src/components/stock/RangeSelector.tsx:58-76; frontend/src/components/stock/IndicatorToggles.tsx:184-192
- **Misura:** Fondo del timeframe scelto contro quello del vicino: 1,03:1 in chiaro (bianco contro #fbfcfd) e 1,12:1 in scuro (#121212 contro #1e1e1e). Resta solo il testo piu' scuro. Subito sotto, il gruppo candele/linea/area usa il fondo pieno blu notte: due linguaggi a 40px di distanza. I sei pulsanti EMA, BB, RSI e MACD non hanno `aria-pressed`.
- **Che cosa comporta:** Sul grafico, la parte piu' usata della pagina piu' aperta, per sapere se si guardano candele giornaliere o settimanali bisogna cercare.
- **Proposta:** Rendere i timeframe con `Segmentato` (`etichetta="Durata della candela"`, `taglia="piccola"`, `label` e `titolo` da OPTIONS): fondo pieno sulla scelta, come tutti gli altri. Se a 320px serve scorrere, avvolgerlo in un `div` con `max-w-full overflow-x-auto p-0.5`. In IndicatorToggles aggiungere `aria-pressed={on}` al pulsante e `aria-label={`Colore e spessore di ${live.label}`}` all'ingranaggio.
- **Correzione alla proposta (vale questa):** ok con Segmentato. Tenere l'altezza h-7 della barra e, se si avvolge in un contenitore che scorre, solo spazio orizzontale (px-0.5): il commento in RangeSelector.tsx spiega che quello verticale fa comparire una barra di scorrimento. title e aria-label dell'ingranaggio devono dire lo stesso nome.
- **Già noto:** C-43 e B-43 in parte: `aria-pressed` c'e' sui timeframe, il contrasto no

### Fetta 5: Quante candele all'apertura su telefono

Il numero iniziale dipende dalla larghezza, circa 80 a 375 px invece di 252; mai più delle barre della durata.

#### titolo/T8 — Un anno di candele in 248 pixel: su telefono ogni candela è larga meno di un pixel

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/lib/timeframeZoom.ts (`defaultVisibleBars`: 252 barre a 1G, uguale per ogni larghezza); lib/chartClamp.ts (`defaultVisibleRange`); usati in PriceChart.tsx e in StockDetailPage.tsx (resetZoom)
- **Misura:** Area di disegno misurata: 248px a 375, 304 a 430, 540 a 1440, 978 a 1920, 1.618 a 2560. Con 258 posizioni (252 barre più il margine) fanno 0,96, 1,2, 2,1, 3,8 e 6,3px per candela. Su telefono corpo e stoppino si fondono in una macchia rossa e verde; a 1920 le candele si leggono bene.
- **Che cosa comporta:** Su telefono e a 1440 bisogna ingrandire a ogni apertura per distinguere le ultime sedute, e le frecce dei segnali coprono le candele a cui si riferiscono.
- **Proposta:** Finestra d'apertura in base alla larghezza: `min(barre del timeframe, max(60, floor(larghezza / 4)))`. A 375 fa 62 sedute (circa tre mesi), a 1440 135 con il grafico di oggi e circa 160 con quello allargato di T1; da 1920 in su resta quasi un anno. Passare la larghezza dell'area (`chart.timeScale().width()`) a defaultVisibleRange, che è la stessa funzione del pulsante di reimpostazione. Sempre una volta per serie, come oggi, senza ricalcolare al ridimensionamento.
- **Correzione alla proposta (vale questa):** Idea giusta, formula da correggere. Con 4px e minimo 60, su telefono il 5min mostrerebbe 62 barre, meno di una seduta USA (78), e l'1M cinque anni invece di venti. Meglio 3px per barra (82 barre a 375, 180 a 1440) e solo per 1G e 1S, lasciando gli altri intervalli come oggi. La larghezza va letta dopo il primo layout: con autoSize al primo setData può valere 0, e la finestra si imposta una volta sola per serie. Stessa regola per resetZoom (:202) e per «Mostra sul grafico», che usa metà di defaultVisibleBars. Aggiornare chartClamp.test.ts.

## Rimedio già provato in una copia

Differenze rispetto al commit `5411b5f3`, provate a schermo il 30/12 (`tsc -b` pulito, misure prima e dopo a
375, 768, 1440, 1920 e 2560 px). Non hanno test e non sono passate dal gate: sono un punto di
partenza, non la soluzione da incollare.

```diff
--- a/frontend/src/components/stock/PriceChart.tsx
+++ b/frontend/src/components/stock/PriceChart.tsx
@@ -626,6 +626,7 @@
         }),
       );
     return () => {
+      if (!chartRef.current) return;
       created.forEach((line) => series.removePriceLine(line));
     };
   }, [priceAlerts, chartType, currency]);
@@ -645,6 +646,7 @@
       }),
     );
     return () => {
+      if (!chartRef.current) return;
       created.forEach((line) => series.removePriceLine(line));
     };
   }, [horizontalDrawings, chartType, currency]);
@@ -705,6 +707,7 @@
     return () => {
       // Clear on unmount / before re-apply so a timeframe switch (which
       // remounts) or a style switch never leaves orphaned markers behind.
+      if (!chartRef.current) return;
       series.setMarkers([]);
     };
   }, [signalMarkers, earningsMarkers, ohlcv, chartType]);
@@ -724,14 +727,16 @@
   voce("BB−", styles.bb, indicators.bb_lower);
 
   return (
-    <div ref={containerRef} className="w-full h-full relative">
+    <div className="flex h-full w-full flex-col">
+      <div className="min-h-[2.4rem] shrink-0 pb-1"><OhlcLegend legend={legend} inline currency={currency} medie={medie} /></div>
+    <div ref={containerRef} className="relative min-h-0 w-full flex-1">
       {/* Top-left overlay stack: OHLCV legend, then (only over a marked bar)
           the signal detail — a flex column so the panel always sits directly
           below the legend regardless of how many lines the legend wraps to. */}
       <div className="absolute top-2 left-2 z-10 flex flex-col items-start gap-1 pointer-events-none">
-        <OhlcLegend legend={legend} inline currency={currency} medie={medie} />
         <SignalHoverPanel signals={hoverSignals} />
       </div>
     </div>
+    </div>
   );
 }
```

```diff
--- a/frontend/src/lib/benchmarkOverlay.ts
+++ b/frontend/src/lib/benchmarkOverlay.ts
@@ -41,7 +41,7 @@
  *  performance. Aligned by date (benchmark close on the stock's bar date, or
  *  the most recent prior benchmark close). Result is strictly ascending and
  *  unique in time, as lightweight-charts requires. */
-export function rebaseBenchmark(stock: OhlcvBar[], bench: BenchmarkBar[]): LinePoint[] {
+export function rebaseBenchmark(stock: OhlcvBar[], bench: BenchmarkBar[], visibili?: number): LinePoint[] {
   if (stock.length === 0 || bench.length === 0) return [];
 
   const b = bench
@@ -52,8 +52,11 @@
   const bTimes = b.map((x) => x.t);
   const bCloses = b.map((x) => x.close);
 
-  const stockClose0 = stock[0].close;
-  const base = benchCloseAt(bCloses, bTimes, Math.floor(Date.parse(stock[0].date) / 1000));
+  let i0 = visibili ? Math.max(0, stock.length - visibili) : 0;
+  while (i0 < stock.length && benchCloseAt(bCloses, bTimes, Math.floor(Date.parse(stock[i0].date) / 1000)) == null) i0++;
+  if (i0 >= stock.length) return [];
+  const stockClose0 = stock[i0].close;
+  const base = benchCloseAt(bCloses, bTimes, Math.floor(Date.parse(stock[i0].date) / 1000));
   if (base == null || base <= 0 || stockClose0 <= 0) return [];
 
   const out: LinePoint[] = [];
```

## Rischi

- Rimontare il grafico a ogni durata può perdere disegni o zoom: i test coprono andata e ritorno fra due durate.

## Criteri di accettazione

- Al primo cambio di durata le candele occupano almeno l'85% della larghezza dell'area.
- Con l'S&P 500 scelto sul giornaliero la linea c'è e parte dalla prima barra comune della finestra visibile.
- Nessuna eccezione in console cambiando durata sei volte e uscendo dalla pagina.
- Un cambio di durata fallito lascia a schermo pagina, selettore e un messaggio con «Riprova».
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

Nessuna: corregge cose che oggi non funzionano come dichiarato.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Bande dell'RSI piu' forti della linea.** Tinta viola al 6% fuori da 30-70 e nessuna dentro; oggi e' la macchia piu' grande della scheda titolo. (RSI in components/stock e components/market (fondo viola pieno in chiaro))
- **I tre grafici impilati non hanno lo stesso asse del tempo: area di 540, 544 e 550px a 1440, quindi la linea verticale comune sbaglia fino a 10px, quattro o cinque sedute.** Stessa larghezza minima della scala nei tre riquadri: `rightPriceScale: { minimumWidth: 68 }`. Etichette dei mesi solo sotto l'ultimo riquadro. (frontend/src/components/stock/PriceChart.tsx:262, RsiPanel.tsx:92, MacdPanel.tsx:76)

## Piano a fette

- [x] Fetta 1 — Il primo cambio di durata: I tre grafici si rimontano per durata e per stato dei dati, segnaposto o definitivi: `range|attesa` e `range|pronto` come `key`. Guardie nelle tre pulizie di PriceChart, che oggi toccano un grafico già distrutto; file: `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/components/stock/PriceChart.tsx`, `frontend/src/hooks/useChartSync.ts`; test: vitest con lightweight-charts finto: dati segnaposto, poi definitivi; la finestra visibile copre le ultime barre della durata nuova; smontare non lancia errori; ~120 righe
- [x] Fetta 2 — La linea di confronto: La base è la prima barra comune dentro la finestra visibile, non la prima della storia. Se non ce ne sono, lo si scrive; file: `frontend/src/lib/benchmarkOverlay.ts`, `frontend/src/pages/StockDetailPage.tsx`; test: unit su `rebaseBenchmark`: titolo con storia più lunga dell'indice, base dentro la finestra, nessuna barra in comune; ~120 righe
- [x] Fetta 3 — Un cambio di durata che fallisce non porta via la pagina: Scheda titolo e dettaglio indice tengono il contenuto di prima e il selettore. L'indice copia il rimedio che la scheda titolo ha già per l'attesa, e i suoi tre grafici prendono la stessa `key` della fetta 1: con `placeholderData` e la sola durata nascerebbero con le barre vecchie; file: `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/hooks/useStockDetail.ts`, `frontend/src/hooks/useMarketDetail.ts`, `frontend/src/pages/MarketDetailPage.tsx`; test: vitest sulle due pagine: seconda durata lenta e poi in errore, contenuto e selettore restano; primo cambio di durata sull'indice, finestra visibile giusta; ~200 righe
- [x] Fetta 4 — RSI, MACD e scelta attiva: Riaccendere un indicatore non perde lo zoom; sulle durate a minuti l'asse scrive l'ora; in scuro la linea dell'RSI si vede sopra 70 e sotto 30; durata scelta e indicatori accesi si riconoscono; file: `frontend/src/components/stock/RsiPanel.tsx`, `frontend/src/components/stock/MacdPanel.tsx`, `frontend/src/hooks/useChartSync.ts`, `frontend/src/components/stock/PriceChart.tsx`, `frontend/src/lib/coloriGrafico.ts`, `frontend/src/components/market/MarketChart.tsx`, `frontend/src/components/stock/RangeSelector.tsx`, `frontend/src/components/stock/IndicatorToggles.tsx`; test: vitest: finestra visibile uguale prima e dopo; `aria-pressed` sugli indicatori; contrasto della linea in `coloriGrafico.contrasto.test.ts`; ~220 righe
- [ ] Fetta 5 — Quante candele all'apertura su telefono: Il numero iniziale dipende dalla larghezza, circa 80 a 375 px invece di 252; mai più delle barre della durata; file: `frontend/src/lib/timeframeZoom.ts`, `frontend/src/lib/chartClamp.ts`, `frontend/src/components/stock/PriceChart.tsx`, `frontend/src/pages/StockDetailPage.tsx`; test: unit sulla funzione che lega larghezza e barre: 248, 540 e 1.600 px; ~80 righe
