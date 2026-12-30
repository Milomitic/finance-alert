# FA-242 — Scheda titolo su telefono: salti alle sezioni e spiegazioni che si aprono

**Stato:** pronta, da costruire a fette · **Priorità:** P3 · **Area:** Scheda titolo  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** telefono/T10, titolo/VT1, titolo/T12

**Da fare dopo:** FA-227 e FA-233 unite: cambiano la stessa pagina.

## Obiettivo

Dal telefono si arriva a una sezione con un tocco, e ogni spiegazione si apre.

## Cosa NON fa

- Non toglie contenuti: quelli lunghi si aprono a richiesta.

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

### Fetta 1: La riga dei salti

Grafico, Segnali, Conti, Analisti, Notizie, Fondi, Profilo; la voce attiva segue lo scorrimento.

#### telefono/T10 — La scheda del titolo da telefono e' lunga 13 schermate senza modo di saltare a una sezione: i segnali arrivano alla sesta

Impatto 4/5 · sforzo L · stesso difetto: titolo/T13

- **Dove:** frontend/src/pages/StockDetailPage.tsx:409-800 (ordine dei blocchi unico per tutte le larghezze)
- **Misura:** A 375, 9.016px. Inizio delle sezioni: grafico 1.216, KPI 2.283, fondi 2.563, insider 3.071, profilo 3.455, segnali 4.172, fondamentali 4.444, valutazione 5.452 (alta 1.882), notizie 7.347, analisti 7.359, titoli simili 8.070. Il profilo della societa', testo che non cambia, occupa 704px prima dei segnali. L'intestazione da sola e' alta 498px.
- **Che cosa comporta:** Per vedere i segnali del titolo servono circa sei strisciate, per gli analisti dieci, a ogni apertura della pagina piu' usata.
- **Proposta:** Sotto lg, subito dopo l'intestazione, una riga di salti fissa in alto (sticky top-0 z-20 bg-background, h-11, scorrimento laterale con sfumatura): Grafico · Segnali · Notizie · Analisti · Conti · Fondi · Profilo. Ogni voce e' un bottone che fa scrollIntoView sulla sezione (scroll-mt-12); la voce attiva si accende con IntersectionObserver e la riga la porta in vista. Ordine su telefono: intestazione, grafico, punteggi, segnali, notizie, KPI, analisti, fondamentali, valutazione, fondi, insider, titoli simili, profilo. Profilo chiuso a 4 righe con «Leggi tutto». Valutazione: aperte le prime 12 voci, poi «Tutte le 50 voci». Intestazione: borsa, indici, settore e industria su una sola riga scorrevole (oggi sono cinque).
- **Correzione alla proposta (vale questa):** La riga di salti è il pezzo che rende di più e basta da sola (S-M): farla per prima. Il riordino non si fa con «order» in CSS, perché profilo e segnali stanno in un contenitore annidato e l'ordine letto da tastiera resterebbe quello vecchio: serve un ramo in JS sotto lg, con una sola copia montata. Le voci della riga devono seguire schedeDelTitolo (un ETF non ha Conti né Analisti). Tutto insieme è L.
- **Già noto:** no per l'indice; vicino a C-39 e F5 (posizione del grafico)

### Fetta 2: Ordine e sezioni lunghe

Ordine nuovo sotto `sm`; Valutazione con otto voci e poi «Tutte le voci»; RSI e MACD chiusi.

#### telefono/T10 — vedi fetta 1

### Fetta 3: Spiegazioni al tocco

Le voci di Valutazione e le frecce del grafico aprono il loro testo.

#### titolo/VT1 — Su telefono le spiegazioni delle voci di Valutazione non si aprono mai

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/stock/MicroDataCard.tsx, RowItem (circa :800-870): Tooltip di Radix su un div con cursor-help
- **Misura:** Tocco simulato a 375 su PEG, EV/EBITDA e Debt/Equity: nessun pannello aperto. Controllo positivo a 1440 col mouse su PEG: il pannello si apre. La provato è stata fatta su AAPL.
- **Che cosa comporta:** Definizioni e motivo del colore (perché un valore è verde o ambra) esistono solo col mouse: su telefono restano sigle colorate senza spiegazione. È il caso previsto dalla regola di frontend/CLAUDE.md, che chiede InfoHint e non Tooltip perché quest'ultimo si chiude sul tocco.
- **Proposta:** In RowItem usare il Popover di components/ui/info-hint.tsx con l'intera riga come pulsante (button a tutta larghezza, stesso aspetto) e RowTooltipBody come contenuto; il passaggio del mouse resta uguale. Aggiungere un test che tocca una riga e trova la definizione.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

#### titolo/T12 — Su telefono toccare una freccia del grafico non dice che segnale è

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/components/stock/PriceChart.tsx:363 (clickHandler: a strumento spento non fa niente di utile) e :418 (il dettaglio si apre solo dal movimento del mirino)
- **Misura:** Prova con tocchi simulati a 375: tocco sull'ultima candela e a metà grafico, legenda invariata e nessun pannello. Solo tenendo premuto quasi un secondo la legenda passa alla barra toccata, e resta lì anche dopo il rilascio. Nessun testo lo spiega; le «E» delle trimestrali non hanno dettaglio in nessun caso.
- **Che cosa comporta:** Frecce, numeri e «E» sono la parte più fitta del grafico e da telefono restano simboli muti.
- **Proposta:** Nel clickHandler, quando nessuno strumento è attivo e `param.time` esiste, eseguire la stessa logica del mirino: legenda e pannello del segnale su quella barra, con una linea verticale (`setCrosshairPosition`). Un secondo tocco sulla stessa barra o fuori dai dati torna all'ultima. Se la barra ha un solo segnale, nel pannello il pulsante «Apri» che apre AlertDetailDialog (il pannello oggi ha pointer-events-none: riattivarli solo sul pulsante). Aggiungere alla mappa dei dettagli anche le trimestrali: «Trimestrale 02/11: EPS +5,8% sulla stima».
- **Correzione alla proposta (vale questa):** Ok tocco uguale a mirino, solo a strumento spento (oggi il gestore passa il clic a handleChartClick senza sapere se uno strumento è attivo: serve un riferimento a `mode`). Con T8 fatto, il tocco diventa più preciso: a meno di 1px per candela si sbaglierebbe barra, quindi agganciare alla barra con segnale o trimestrale più vicina entro circa 12px. Il pulsante «Apri» è un secondo passo.

## Rischi

- Una riga di salti ferma in alto somma la sua altezza a quella della testata che esce: provare insieme.

## Criteri di accettazione

- Ogni sezione si raggiunge con un tocco dalla riga dei salti.
- I segnali del titolo cominciano entro la terza schermata a 375 px.
- Toccando una voce di Valutazione o una freccia del grafico si apre la sua spiegazione.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **RSI e MACD chiusi all'apertura, solo su telefono.** Scelta predefinita: sì; la scelta fatta resta memorizzata.
- **Ordine su telefono**: la tua posizione (resta sotto la testata, come in FA-233), grafico, segnali, punteggi, fondamentali, valutazione, analisti, notizie, fondi, profilo. Scelta predefinita: questo.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Nella tabella insider il nome ha 32px su 134 («NE…») e il testo intero sta solo nel title, che col dito non si apre.** Sotto sm due righe: nome intero e quote sopra, ruolo e operazione sotto. «Sale at price 345.04…» diventa «Vendita a 345,04» (frontend/src/components/stock/InsidersAnalystCard.tsx:239-255)
- **Insider: la colonna Operazione dice dieci volte «Sale at price 34...» e il nome su telefono è «NE...» (24% visibile).** Ridurre il testo a «Vendita» o «Acquisto» più prezzo («Vendita a $345,04»), nome in forma «J. Newstead», e raggruppare le vendite ripetute della stessa persona: «7 vendite dal 03/11 al 22/12». (frontend/src/components/stock/InsidersAnalystCard.tsx:202 e :254-257)
- **Le lettere E delle trimestrali non dicono niente nemmeno col mouse.** Sullo stesso riquadro del segnale una riga «Trimestrale · utile per azione +4,2% sulle attese», col dato `surprise_pct` già in memoria. (frontend/src/lib/signalMarkers.ts:225-262 (nessun dettaglio per barra); frontend/src/components/stock/PriceChart.tsx:441; A 1S sono circa venti quadrati con lettera sopra le candele)

## Piano a fette

- [ ] Fetta 1 — La riga dei salti: Grafico, Segnali, Conti, Analisti, Notizie, Fondi, Profilo; la voce attiva segue lo scorrimento; file: `frontend/src/pages/StockDetailPage.tsx`; test: vitest: ogni salto porta il fuoco al titolo della sezione; gate mobile senza sbordo; ~200 righe
- [ ] Fetta 2 — Ordine e sezioni lunghe: Ordine nuovo sotto `sm`; Valutazione con otto voci e poi «Tutte le voci»; RSI e MACD chiusi; file: `frontend/src/pages/StockDetailPage.tsx`; test: gate mobile: inizio dei segnali; vitest sulle otto voci e sulla scelta memorizzata; ~220 righe
- [ ] Fetta 3 — Spiegazioni al tocco: Le voci di Valutazione e le frecce del grafico aprono il loro testo; file: `frontend/src/components/stock/MicroDataCard.tsx`, `frontend/src/components/stock/PriceChart.tsx`; test: vitest con tocco e tastiera; frecce vicine: si sceglie la più prossima; ~200 righe
