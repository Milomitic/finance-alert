# FA-243 — Strumenti del grafico: schermo intero vero, disegni che si annullano, avviso nel verso giusto

**Stato:** pronta, da costruire a fette · **Priorità:** P3 · **Area:** Grafico  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** grafico/GR9, titolo/T11, grafico/GR5, grafico/GR6, grafico/GR7

**Da fare dopo:** FA-223 e FA-227 unite.

## Obiettivo

Ogni comando del grafico fa quello che la sua icona dice.

## Cosa NON fa

- Non aggiunge tipi di disegno.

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

### Fetta 1: Schermo intero e rotella

Comando vero, separato da «rimetti lo zoom»; la rotella scorre la pagina.

#### grafico/GR9 — L'icona dello schermo intero rimette solo lo zoom, e lo schermo intero non esiste

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/components/stock/ChartOptionsToolbar.tsx:108-116 (icona `Maximize2` per «Reimposta zoom e posizione»); frontend/src/pages/StockDetailPage.tsx:468 (`lg:grid-cols-[1fr_480px]`)
- **Misura:** L'area disegnata delle candele misura 540x420px su uno schermo 1440x900 (18%) e 1618x420 su 2560x1440 (18%). Le due frecce che si allargano sono l'icona consueta dello schermo intero, ma il clic riporta soltanto la vista iniziale; l'unico chiarimento è un `title`, che col dito non si apre. Prova con CSS iniettato: scheda a tutto schermo a 1440x900 con prezzo, RSI e MACD insieme, area del prezzo 1338x430, cioè 2,5 volte la superficie.
- **Che cosa comporta:** Per guardare bene un grafico sul monitor grande si può solo allungarlo con la maniglia, spingendo RSI e MACD fuori schermo; e il pulsante che sembra risolvere non lo fa.
- **Proposta:** Dare a «Reimposta zoom» l'icona `RotateCcw`. Aggiungere accanto un pulsante `Maximize2` «Schermo intero» che apre la stessa scheda in `fixed inset-0 z-50 bg-background overflow-hidden`, altezze 62/15/17% dello spazio sotto la barra (con RSI o MACD spenti lo spazio va al prezzo), `X` in alto a destra, Esc e tasto indietro per chiudere. Non smontare i grafici: cambia la classe della scheda, `autoSize` fa il resto e lo zoom resta. Le tre altezze vanno passate a ResizableSection, che oggi le tiene in uno stato suo. Le funzioni di disegno restano.
- **Correzione alla proposta (vale questa):** Dividere in due: cambio icona in `RotateCcw`, subito (S); schermo intero come funzione a parte (M). Nel calcolo delle altezze contare anche la riga «Price alert» e l'avviso «Dati intraday non disponibili», e gestire il focus come un dialogo. Il tasto indietro richiede una voce di cronologia apposita: si può lasciare fuori dalla prima versione.

#### titolo/T11 — Scorrendo la pagina con la rotella ci si ferma sui grafici, che cambiano zoom al posto della pagina

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/stock/RsiPanel.tsx:86-89, MacdPanel.tsx:70-73, PriceChart.tsx:237-247 (handleScroll disattiva solo il trascinamento verticale al tocco; la rotella resta della libreria)
- **Misura:** Col mouse sul grafico del prezzo, rotella di 300px: scorrimento della pagina 600 -> 600. Sul riquadro RSI, quattro scatti da 200px: 900 -> 900. I tre riquadri insieme sono alti 880px più gli spazi, cioè più della finestra a 1440x900: con il mouse nella metà sinistra non c'è modo di superarli.
- **Che cosa comporta:** Chi scorre per arrivare a fondamentali o notizie resta bloccato e intanto perde la finestra del grafico, che poi va reimpostata.
- **Proposta:** In RsiPanel e MacdPanel `handleScroll: { vertTouchDrag: false, mouseWheel: false }` e `handleScale: { mouseWheel: false }`: seguono già lo zoom del prezzo, non serve che lo comandino. Sul grafico del prezzo tenere la rotella, che l'utente usa, ma attivarla solo dopo un clic sul grafico o con Ctrl premuto e spegnerla quando il puntatore esce; al primo scatto a vuoto, scritta in basso «Clic per usare la rotella sul grafico».
- **Secondo controllo (in parte):** Rotella di 4x200px sul prezzo, sull'RSI e sul MACD: scorrimento invariato in tutti e tre (724->724, 1103->1103, 1326->1326), anche a 2560. Quindi il blocco è vero. Falso che «non c'è modo di superarli»: con il puntatore 10px fuori dal bordo sinistro la pagina scorre (+200), e a 1440 l'intera colonna destra è libera. Nel codice di lightweight-charts 4.2.3 (_onMousewheel, :11412) con le due opzioni mouseWheel spente l'evento non viene trattenuto: la proposta per RSI e MACD funziona. Lo zoom con la rotella è l'uso normale su un grafico finanziario.
- **Correzione alla proposta (vale questa):** Fare solo RSI e MACD: `handleScroll: { vertTouchDrag: false, mouseWheel: false }` e `handleScale: { mouseWheel: false }`. Sul grafico del prezzo lasciare la rotella com'è: l'attivazione con clic più la scritta aggiunge uno stato nascosto e il clic è già usato dagli strumenti di disegno. Se dà fastidio, chiedere all'utente se preferisce lo zoom solo con Ctrl.
- **Già noto:** no (E-25 riguardava il dito sui mercati)

### Fetta 2: Disegnare senza sorprese

Primo punto visibile, Esc annulla, cancellazione e prezzo coerenti a ogni durata.

#### grafico/GR5 — Le rette disegnate non si cancellano sui grafici a minuti e cambiano prezzo da una durata all'altra

Impatto 2/5 · sforzo M

- **Dove:** frontend/src/components/stock/PriceChart.tsx:380-392 (gomma: interpola sul tempo) e :655-691 (disegno: due soli punti alle date originali)
- **Misura:** Scritture finte via page.route. Gomma: cliccando sulla retta ai punti 0/25/50/75/100% della lunghezza, a 5min (40 e 15 barre) e a 1h si cancella solo agli estremi; al 25, 50 e 75% non succede niente. A 1G e 1S funziona ovunque. Motivo: la retta è disegnata per numero di barre, la gomma la cerca per orologio, e di notte l'orologio corre senza barre; la tolleranza è di 8px. Prezzo: una retta tracciata a 1G da 310 (1/6) a 340 (18/12) passa il 16/11 a 335,3; a 5min la stessa retta passa a 327,1, perché il primo punto precede i dati e viene attaccato all'inizio. Inoltre le due date aggiungono posizioni vuote all'asse del prezzo che RSI e MACD non hanno.
- **Che cosa comporta:** Si clicca sulla linea e non sparisce: resta solo «Pulisci», che toglie tutto. E una linea di tendenza tracciata sul giornaliero, guardata a 5 minuti, indica un livello sbagliato di circa 8 punti.
- **Proposta:** Gomma: usare i pixel, non il tempo. Calcolare `timeToCoordinate(x1)` e `timeToCoordinate(x2)`, interpolare la y sulla x del clic e misurare la distanza dal segmento, tolleranza 8px col mouse e 16px col dito. Disegno: agganciare gli estremi a barre esistenti della durata corrente (la barra che li contiene); se un estremo è fuori dai dati, tagliare la retta alla prima barra col prezzo interpolato sul tempo invece di spostare il punto. Se la retta è tutta fuori, non disegnarla. Test su una serie con un salto notturno.
- **Secondo controllo (in parte):** La gomma fallisce solo quando la retta attraversa una chiusura di borsa ed è abbastanza ripida. Ricaricando la pagina prima di ogni clic: retta a 5min tutta dentro una seduta, si cancella in tutti e cinque i punti, anche alta 84px; retta a 5min di 24 barre che attraversa la notte, solo agli estremi; di 100 barre, falliscono 50% e 75%; a 1h, 24 barre, solo il primo estremo; a 1h, 100 barre, fallisce il 25%. A 1G sempre giusto. Prezzo: retta 310 → 340 dall'1/6 al 18/12, il 16/11 vale 335,1 a 1G e 327,1 a 5min: circa 8 punti, confermato. Aggiunge anche una posizione vuota all'inizio dell'asse.
- **Correzione alla proposta (vale questa):** ok nella sostanza. Nel testo: «sui grafici a minuti una retta che passa da un giorno all'altro spesso non si cancella», non «mai». La correzione della gomma da sola è S; il taglio degli estremi fuori dai dati è la parte M.

#### grafico/GR6 — Tracciando una linea non si vede dove è caduto il primo punto e non si può annullare con Esc

Impatto 2/5 · sforzo M

- **Dove:** frontend/src/pages/StockDetailPage.tsx:264-273 e 285-309 (il commento dice che il punto in sospeso è disegnato, ma non viene passato a PriceChart), 538-547; frontend/src/components/stock/PriceChart.tsx:363-409
- **Misura:** la foto: dopo il primo clic il grafico è identico a prima; cambia solo la scritta «Clicca il 2° punto», 12px, lampeggiante, nella barra strumenti. Esc: lo strumento resta armato. Secondo clic nello spazio a destra dell'ultima candela: nessuna richiesta, nessun messaggio, strumento ancora armato. Cambiando durata a metà resta «Clicca il 2° punto» col punto della durata precedente. Il puntatore sul grafico non cambia mai forma.
- **Che cosa comporta:** Col dito, dove il punto toccato è coperto, si va alla cieca: la retta esce storta e, poiché non si può spostare, va cancellata e rifatta. Chi vuole prolungare la linea oltre oggi crede che lo strumento sia bloccato.
- **Proposta:** 1) Passare `pendingTrend` a PriceChart e segnare il punto con un pallino da 6px, più una linea tratteggiata fino al mirino mentre il mouse si muove. 2) Un ascoltatore di Esc mentre `mode !== "none"` che riporta a «none». 3) Portare la scritta sopra il grafico, in basso al centro, senza lampeggio: «Tocca il 1° punto · Annulla», «Tocca il 2° punto · Annulla», con «Annulla» premibile; valida per i quattro strumenti. 4) Se il secondo clic cade oltre l'ultima barra, usare l'ultima barra. 5) `cursor-crosshair` sul contenitore con uno strumento armato. 6) Azzerare il punto in sospeso al cambio di durata e di titolo.
- **Correzione alla proposta (vale questa):** Primo passo S che risolve quasi tutto: pallino sul primo punto, Esc per annullare, azzeramento al cambio di durata e di titolo, clic oltre l'ultima barra agganciato all'ultima barra. Linea elastica e scritta sul grafico in un secondo momento. Impatto abbassato: gli strumenti di disegno risultano poco usati (FA-135 cita richieste di disegni vuote; FA-162 li tiene).
- **Già noto:** C-45 in parte (strumento armato che passa al titolo successivo); il resto no

### Fetta 3: L'avviso di prezzo

Propone il verso giusto e mostra il prezzo di adesso.

#### grafico/GR7 — L'avviso di prezzo può proporre il verso sbagliato e non mostra il prezzo di adesso

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/pages/StockDetailPage.tsx:374 e 832 (confronta con `kpis.last_close`, non con la quotazione viva); frontend/src/components/stock/PriceAlertDialog.tsx:99-135
- **Misura:** XYZ 5min, prezzo vivo 38,10, chiusura precedente 39,64. Cliccando a 39,02, cioè SOPRA il prezzo attuale, la finestra propone «Below (sotto il target)»: una condizione già vera mentre la si crea. La finestra non mostra né il prezzo attuale né la distanza. Testi: «Nuovo price alert», «Above (sopra il target)», «Below (sotto il target)», «es. resistance level». Un avviso già scattato si apre identico a uno attivo: niente dice che è scattato.
- **Che cosa comporta:** In una giornata mossa l'avviso nasce col verso opposto a quello voluto e può risultare già raggiunto. «Sopra il target» si può leggere al contrario, e non si vede quanto manca al livello.
- **Proposta:** Direzione calcolata su `live.data?.price ?? lastClose`. Sotto il prezzo una riga che segue ciò che si scrive: «Adesso $38,10 · manca +2,4%». Se la condizione è già vera, avviso ambra: «Il prezzo è già sotto 39,02: l'avviso risulterebbe subito raggiunto». Testi: titolo «Nuovo avviso di prezzo» / «Modifica avviso di prezzo»; campo «Prezzo»; «Avvisami quando il prezzo» con voci «sale fino a questo livello» e «scende fino a questo livello»; nota «es. resistenza». Per un avviso scattato: «Scattato il 20/12/26» sopra il campo. Pulsanti: «Avviso» al posto di «Set alert», «Linea orizzontale» al posto di «H-line».
- **Secondo controllo (in parte):** Confermato: XYZ 5min, ultima barra 38,08, clic a 39,02 → la finestra propone «Below (sotto il target)», perché StockDetailPage.tsx:832 confronta con `kpis.last_close` (39,64). Prezzo attuale e distanza assenti; testi in inglese confermati. Corretto: un avviso scattato non è identico a uno attivo, il pulsante sotto il grafico mostra il segno di spunta e «SCATTATO» (PriceAlertsStrip.tsx); manca solo dentro la finestra. Non dimostrato: che l'avviso «risulterebbe subito raggiunto». Dipende dalla regola del server, che sta fuori dalle cartelle consentite; una mia ricerca troppo larga ha mostrato per sbaglio qualche riga di price_alert_service.py, da cui sembra scattare su un attraversamento fra prezzo precedente e attuale. Non ho approfondito.
- **Correzione alla proposta (vale questa):** Direzione su `live.data?.price ?? lastClose`, riga «Adesso … · manca …», testi in italiano e «Scattato il …» nella finestra: ok. Non scrivere «risulterebbe subito raggiunto» prima di aver letto la regola del server: se serve un attraversamento, il testo giusto è «Il prezzo è già sotto 39,02: l'avviso scatterà solo se risale e poi riscende». Il simbolo va preso da lib/money, mai un $ fisso.
- **Già noto:** C-44 per i soli nomi inglesi dei pulsanti, ancora vero; verso sbagliato e prezzo assente nuovi. ST4 è un altro difetto

## Rischi

- Un disegno salvato va letto con la durata con cui è nato: attenzione a quelli già presenti.

## Criteri di accettazione

- L'icona dello schermo intero porta il grafico a schermo intero, ed Esc ne esce.
- Il primo punto di una linea si vede subito; Esc annulla.
- Una retta disegnata si cancella e tiene il prezzo a ogni durata.
- La rotella sopra il grafico scorre la pagina, salvo con Ctrl.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

Nessuna: corregge cose che oggi non funzionano come dichiarato.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **La maniglia che ridimensiona il grafico funziona solo trascinando.** `tabIndex={0}`, frecce su e giu' da 40px, `aria-valuenow` con l'altezza e `aria-label={`Altezza di ${label}`}`. (frontend/src/components/stock/ResizableSection.tsx:62-80)
- **Finestra dell'avviso di prezzo mezza in inglese.** «Nuovo avviso di prezzo», «Sale sopra», «Scende sotto», «es. massimo di novembre»; bottone «Set alert» in «Avviso». (components/stock/PriceAlertDialog.tsx: «Nuovo price alert», «Above (sopra il target)», «es. resistance level»)
- **Il campo «vs ticker» del grafico apre la tastiera con maiuscole automatiche e correzione, senza un tasto di conferma chiaro.** autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="done" (frontend/src/components/stock/ChartOptionsToolbar.tsx:78; lo stesso per il titolo in frontend/src/components/markets/ConfrontoNormalizzato.tsx:76)
- **Il prezzo dell'avviso e' un type=number: secondo la lingua della tastiera la virgola puo' essere scartata.** Come in TrackTradeForm: type=text inputMode="decimal", accettando virgola e punto (frontend/src/components/stock/PriceAlertDialog.tsx:111)
- **Indicatori e tipo di grafico tornano ai predefiniti a ogni apertura.** Salvarli in lib/chartPrefs.ts come già il timeframe; azzerare invece confronto e strumento attivo al cambio di titolo (C-45, ancora vero). (frontend/src/pages/StockDetailPage.tsx (useState di indicators e chartType))
- **Passando sul segnale il nome è tagliato: «Squeeze + Es…», «Massimo 52 s…», «Trend + Pullb…».** `max-w-[min(420px,90%)]` e nome senza `truncate`, che va a capo. Il verso oggi è solo un pallino colorato: aggiungere ▲ o ▼ davanti al nome. (frontend/src/components/chart/SignalHoverPanel.tsx:25-31 (`max-w-[280px]` e `truncate`);)
- **L'immagine esportata non dice di che titolo è.** In `conFondo` aggiungere in alto una fascia da 28px con «AAPL · 1G · 29/12/26 15:46 · EMA 20, 50, 200 · BB» e chiamare il file «la foto». (frontend/src/lib/chartExport.ts:6-20; la foto: 602x450px, senza ticker, durata, data, nomi delle medie, RSI e MACD. Il file si chiama «la foto», quindi il secondo salvataggio ha lo stesso nome)
- **Il volume ha un cartellino rosso o verde sulla scala dei prezzi.** `lastValueVisible: false, priceLineVisible: false` sulla serie del volume: il numero è già nella legenda come «Vol». (frontend/src/components/stock/PriceChart.tsx:354-358; copre un prezzo della scala («1.65M» sopra 220) e porta una riga tratteggiata a tutta larghezza; su XYZ 5min dice «0»)
- **L'icona con i cursori accanto a EMA, BB, RSI e MACD promette parametri e offre solo colore e spessore.** Icona `Palette`, nome «Colore e spessore di EMA 20», etichetta «Altro colore». I periodi restano fissi per scelta: niente campo per cambiarli. (frontend/src/components/stock/IndicatorToggles.tsx:103-151 e 200-217; etichetta «Custom:»; il pulsante non ha un nome proprio per indicatore)
- **Una linea orizzontale messa col dito non si può correggere.** Toccando la linea aprire un piccolo riquadro col prezzo modificabile ed «Elimina». Sotto 1 arrotondare a 4 decimali, come fa già `fmtPrice`. (frontend/src/pages/StockDetailPage.tsx:291-293; su telefono un tocco l'ha messa a 289,16 senza anteprima. Il prezzo è arrotondato ai centesimi anche per titoli sotto 1)
- **Le altezze scelte con le maniglie si perdono a ogni visita.** Salvare l'altezza in `localStorage` per riquadro (prezzo, RSI, MACD), doppio clic sulla maniglia per tornare a 460/200/220, frecce su e giù con `tabIndex=0` e `aria-valuenow`. (frontend/src/components/stock/ResizableSection.tsx:22 (stato locale) e 62-78 (maniglia solo da puntatore, 10px))

## Piano a fette

- [ ] Fetta 1 — Schermo intero e rotella: Comando vero, separato da «rimetti lo zoom»; la rotella scorre la pagina; file: `frontend/src/components/stock/ChartOptionsToolbar.tsx`, `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/components/stock/RsiPanel.tsx`, `frontend/src/components/stock/MacdPanel.tsx`, `frontend/src/components/stock/PriceChart.tsx`; test: vitest: due comandi distinti, Esc, evento `wheel` con e senza Ctrl; ~220 righe
- [ ] Fetta 2 — Disegnare senza sorprese: Primo punto visibile, Esc annulla, cancellazione e prezzo coerenti a ogni durata; file: `frontend/src/components/stock/PriceChart.tsx`, `frontend/src/pages/StockDetailPage.tsx`; test: vitest: disegno a 1G letto a 5min; cancellazione su ogni durata; ~300 righe
- [ ] Fetta 3 — L'avviso di prezzo: Propone il verso giusto e mostra il prezzo di adesso; file: `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/components/stock/PriceAlertDialog.tsx`; test: vitest: soglia sopra, sotto e uguale al prezzo; ~90 righe
