# FA-227 — Il grafico nella prima schermata della scheda titolo, da 1024 a 1920 px

**Stato:** pronta, da costruire a fette · **Priorità:** P1 · **Area:** Scheda titolo  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** titolo/T2, grafico/H1, titolo/T1, scuro/TA2, stati/ST13, titolo/T9, titolo/T4, titolo/T14, titolo/T6, titolo/T5, riconciliazione/H1

**Da fare dopo:** FA-223 unita: tocca gli stessi file (`StockDetailPage.tsx`, `PriceChart.tsx`).

## Obiettivo

Aprendo un titolo si vede il prezzo che si muove, non un'intestazione mezza vuota. Fra 1024 e 1920 px cambia la disposizione; sopra resta com'è.

## Cosa NON fa

- Oltre i 1920 px nessun blocco cambia posto.
- Non toglie strumenti di disegno né schede: cambiano solo posto.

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

### Fetta 1: La legenda sopra il grafico

Due righe compatte prima del riquadro, non sopra le candele. L'altezza tolta al disegno si restituisce.

#### titolo/T2 — Il riquadro con i valori copre le ultime candele, la scala e il prezzo corrente

Impatto 4/5 · sforzo S · stesso difetto: design/H1

- **Dove:** frontend/src/components/stock/PriceChart.tsx:731-733 (legenda in absolute top-2 left-2 sopra il disegno); components/chart/ohlcLegend.tsx (fondo quasi pieno, righe che vanno a capo)
- **Misura:** A 1440 la legenda misura 595x110px su un'area di disegno di 540x420: copre tutta la larghezza, scala compresa, e il 26% dell'altezza. Su telefono 303x89 su 248x420. Con RACE.MI, vicino ai massimi, l'etichetta rossa del prezzo e le ultime candele finiscono sotto il riquadro sfocato: agenti/titolo/la foto. Su AAPL sono coperti 380 e 360 della scala.
- **Che cosa comporta:** Più un titolo è vicino ai massimi, meno si vede la parte che conta: dov'è il prezzo adesso. Succede a ogni apertura a 1440 e su telefono.
- **Proposta:** Togliere la legenda dalla sovrapposizione e metterla in una riga propria fra barra strumenti e grafico, senza bordo né sfocatura, corpo text-xs, `flex flex-wrap gap-x-3.5`: prima riga A, Max, Min, C, volume e variazione; seconda riga le medie accese. Riservare l'altezza (min-h di due righe) così il mirino non fa saltare il grafico. Su telefono mostrare di norma solo la prima riga e le medie quando «Strumenti» è aperto o c'è il mirino. Il pannello del segnale sotto il mirino può restare sovrapposto. Provato sul banco: due righe a 1440, grafico tutto libero. Vale la stessa cosa per MarketChart, che usa la stessa legenda.
- **Correzione alla proposta (vale questa):** Ok la riga propria sopra il grafico. Nel prototipo a 1440 sono due righe, su telefono quattro (circa 80px): lì mostrare davvero solo la prima riga e le medie a richiesta, o si restituisce lo spazio guadagnato con T1. Tolta la legenda ricompare l'etichetta «PRICE» di ResizableSection, oggi nascosta sotto: toglierla dal grafico del prezzo. Per MarketChart è facoltativo.
- **Già noto:** no (FA-175/A-53 ha spostato i valori delle medie nella legenda: è ciò che l'ha fatta crescere fino a coprire il grafico)

#### grafico/H1 — A 1440 la legenda copre i massimi del grafico: candele, un segnale e le prime etichette della scala

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/stock/PriceChart.tsx:732-735 (legenda `absolute top-2 left-2` sopra il disegno) e :254 (`rightPriceScale` senza `scaleMargins`); frontend/src/components/chart/ohlcLegend.tsx:80-134
- **Misura:** A 1440x900 la legenda misura 595x110px su un grafico largo 603px, cioè quasi tutta la larghezza e un quarto dell'altezza. AAPL 1G: 28 candele su 252 coperte in parte, 9 nascoste per intero; AAPL 1S 21 su 260, 12 per intero; RACE.MI 1G 26 su 252, 6 per intero. Nella foto spariscono i massimi di ottobre-dicembre, metà di una freccia di segnale e le etichette 360 e 380 della scala. A 1920 e 2560 zero candele coperte; su telefono al massimo 4, di cui una per intero (RACE.MI).
- **Che cosa comporta:** Con un titolo vicino ai massimi, proprio le candele recenti e il livello più alto non si leggono, nella durata predefinita e sulla pagina più aperta.
- **Proposta:** Riservare alla legenda lo spazio in alto: `rightPriceScale.scaleMargins.top` uguale a (altezza della legenda + 16px) / altezza dell'area del prezzo, con minimo 0,2 e massimo 0,35, ricalcolato con un ResizeObserver sulla legenda. Provato con 0,30 a 1440: zero candele coperte su AAPL e RACE.MI. In alternativa, quando la legenda supera il 70% della larghezza del grafico, metterla sopra il grafico nel flusso della pagina invece che sovrapposta.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.
- **Già noto:** no (A-53, già corretta, ha spostato i valori delle medie in legenda e l'ha resa più alta)

### Fetta 2: Il grafico largo fra 1024 e 1399 px

Staccata dalla fetta 3 in costruzione: è il rilievo scuro/TA2 (riportato sotto, nella fetta 3) più le
barre dello scheletro di stati/ST13. Testata e scheletro restano alla fetta 3.

### Fetta 3: Testata bassa e grafico subito sotto

Testata a tutta larghezza, alta quanto il suo contenuto; sotto, da `dense-3` (1400 px) grafico a sinistra e punteggi a destra; fra 1024 e 1399 px una colonna sola, col grafico a tutta larghezza e i punteggi sotto: con la barra laterale aperta due colonne gli lascerebbero circa 350 px. Lo scheletro e il dettaglio indice prendono la stessa forma.

#### titolo/T1 — Aprendo un titolo il grafico non si vede: a 1440 comincia sotto lo schermo, su telefono quasi due schermate più giù

Impatto 5/5 · sforzo M · stesso difetto: design/T9, riconciliazione/R2

- **Dove:** frontend/src/pages/StockDetailPage.tsx:409 (riga [2fr_1fr] con items-stretch: la testata si allunga quanto i due punteggi impilati, :440), :468 (colonna destra fissa di 480px), :507 (sm:contents: barra strumenti sempre aperta da 640px); components/stock/StockHeader.tsx:174 (justify-center)
- **Misura:** Inizio del riquadro del grafico, misurato: AAPL 978px a 1440x900 (zero pixel visibili), XYZ e RACE.MI 952; 969 a 1920x1080 (111px visibili); 916 a 2560x1440; 1.371 su telefono 375x812 (AAPL), 1.135 (XYZ). Il «523» della sonda è un piccolo svg, non il grafico. A 1440 la testata è alta 587px, di cui 165 vuoti sopra il contenuto e 175 sotto; la barra strumenti ne prende 220 su cinque righe. A 1440 il grafico è largo solo 605px. Prova del rimedio con DOM spostato sul banco: testata 181px, grafico a 439px e largo 713; su telefono testata 278 e grafico a 588; a 1920 grafico a 458 e largo 1.152.
- **Che cosa comporta:** È la pagina più aperta (345 volte in 60 giorni) e ogni volta serve uno scorrimento per vedere l'andamento del prezzo. A 1440 la prima schermata è un'intestazione per oltre metà vuota.
- **Proposta:** 1) Testata a tutta larghezza e alta quanto il suo contenuto, senza sparkline di sfondo: identità a sinistra, prezzo a destra, etichette in flex-wrap su due righe al massimo; SPY e XLK diventano due etichette come le altre al posto della fascia «Fra le prime 25 posizioni» (la frase resta in un InfoHint). Su telefono le etichette stanno su una riga sola che scorre di lato. 2) Riga successiva `lg:grid-cols-[minmax(0,1fr)_372px]`: grafico a sinistra; a destra Qualità, Tecnico, KPI per timeframe. 3) Sotto i 1920px usare anche su desktop il pulsante «Strumenti» che c'è già sul telefono (`sm:contents` -> `over-fhd:contents` e `sm:hidden` -> `over-fhd:hidden` in PulsanteStrumenti), lasciando fuori timeframe e tipo di grafico. Nessuna funzione di disegno si toglie (FA-162). 4) Su telefono i due punteggi vanno dopo il grafico. Aggiornare insieme lo scheletro di caricamento (:324).
- **Correzione alla proposta (vale questa):** Ok sotto i 1921px, con quattro aggiunte. 1) Riempire la colonna sinistra sotto il grafico con la scheda Segnali (è anche il rimedio di T4) e il Profilo, altrimenti restano circa 600px vuoti; dire dove vanno Fondi e Insider (restano a destra, sotto i KPI, con i fondi sopra gli insider come chiesto dall'utente). 2) Oltre 1920px non toccare la disposizione: è un riassetto voluto e il grafico si vede già. 3) Se si toglie lo sparkline, dare all'intestazione un data-testid e aggiornare stock-detail-riassetto.spec.ts nello stesso commit; HeaderSparkline resta perché lo usa MarketDetailPage.tsx:213. 4) La centratura verticale di StockHeader.tsx:174 è una richiesta dell'utente: non va rovesciata, diventa ininfluente quando la testata è alta quanto il contenuto. Tenere l'ordine identità, prezzo, etichette su telefono, chiesto dall'utente.
- **Già noto:** F5 (23/12) e C-40, C-44: ancora veri e un po' peggiorati (F5 misurava 953 a 1440 e 1.157 su telefono; oggi 978 e 1.371). Nuovi: misura del vuoto e prototipo provato.

#### scuro/TA2 — Scheda titolo e indice fra 1024 e 1400 pixel: il grafico si riduce a una striscia e i suoi comandi finiscono sotto la scheda accanto

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/pages/StockDetailPage.tsx:468 e frontend/src/pages/MarketDetailPage.tsx:316 (lg:grid-cols-[1fr_480px]); barra laterale: frontend/src/components/Layout.tsx:228-234
- **Misura:** La barra laterale compare a 1024 e la colonna di destra è fissa a 480px. Larghezza del grafico (candele) sul titolo: 872px a 1023, 124px a 1024, 212 a 1112, 280 a 1180, 380 a 1280, 466 a 1366. A 1024 escono dalla scheda e restano sotto «KPI tecnici»: timeframe 1M, menu Benchmark, «vs ticker», azzera zoom, esporta PNG, Set alert, Cancella e Pulisci. A 1180 ne escono ancora quattro, a 1280 uno. A 1024 la legenda copre quasi tutte le candele. Stesso effetto sull'indice: 122px a 1024.
- **Che cosa comporta:** Girando il tablet in orizzontale per vedere meglio il grafico, il grafico diventa sette volte più stretto e metà dei comandi non si può toccare. Lo stesso su un portatile piccolo o con la finestra a metà schermo. È la pagina più aperta.
- **Proposta:** In entrambe le righe usare «grid dense-3:grid-cols-[1fr_480px]» (soglia 1400px già nel progetto): sotto quella misura il grafico prende tutta la larghezza e la colonna di destra va sotto, con le sue schede in «grid gap-3 lg:grid-cols-2 dense-3:grid-cols-1» perché non si allunghi la pagina. Provato mettendo una sola colonna: candele da 124 a 618px a 1024, da 280 a 774 a 1180, da 466 a 960 a 1366. Il grafico comincia anche 100-190px più in alto (titolo a 1024: da 1.141 a 950). La pagina cresce di circa 900px senza le due colonne sotto. In più, se l'utente non ha mai scelto (chiave «sidebar-collapsed» assente), partire con la barra a icone quando la finestra è sotto 1280px: il contenuto a 1024 passa da 769 a 956px. La barra da sola non basta: il grafico arriva a 312px.
- **Secondo controllo (in parte):** I numeri del grafico sono giusti: candele 872 px a 1023, 124 a 1024, 280 a 1180, 380 a 1280, 466 a 1366, 540 a 1440; indice 122 a 1024. A 1024 escono dalla scheda 8 comandi, 6 davvero coperti; a 1180 ne escono 4, 2 coperti; a 1280 uno solo, ancora cliccabile. Sull'indice esce solo il pulsante 1M, e solo a 1024. Con una colonna: 618, 774 e 960 px, nessun comando fuori. Sbagliata la parte sulla barra laterale: Layout.tsx scrive «sidebar-collapsed» in un effetto già al primo montaggio (letto «0» dopo una visita senza alcuna scelta), quindi la chiave non è mai assente. Fra 1366 e 1399 il grafico è stretto ma niente è coperto.
- **Correzione alla proposta (vale questa):** Tenere «dense-3:grid-cols-[1fr_480px]» in StockDetailPage.tsx:468 e MarketDetailPage.tsx:316, con la colonna destra «grid gap-3 lg:grid-cols-2 dense-3:grid-cols-1» al posto di space-y-3 e min-w-0 sui figli. Provato: la pagina del titolo cresce di circa 700-740 px (non 900), quella dell'indice di circa 360-400. Togliere la parte sulla barra a icone: con la chiave sempre scritta non avrebbe effetto, e con una colonna il grafico ha già 618 px.
- **Già noto:** telefono/T9 e titolo/T6 (confermati) riguardano la fila delle quattro schede e il calendario; il grafico e l'indice sono nuovi

#### stati/ST13 — Lo scheletro della scheda titolo disegna un'altra pagina, e le barre grigie quasi non si vedono

Impatto 2/5 · sforzo M

- **Dove:** pages/StockDetailPage.tsx:315-347; components/ui/card-skeleton.tsx:62 (`bg-muted/50 animate-pulse`)
- **Misura:** Lo scheletro mette una testata da 100px, il grafico da 600px e sotto Fondamentali, Valutazione e News, con cinque schede in una colonna da 320px. La pagina vera a 1440 ha prima una testata molto più alta con due schede a destra (Stock Score, Valutazione tecnica), e il grafico comincia solo dopo i comandi. Contrasto misurato fra barra e fondo della scheda: 1,05:1 in chiaro (#f8fafc su #ffffff), 1,09:1 in scuro, e l'animazione porta l'opacità fino a circa metà.
- **Che cosa comporta:** Sulla pagina più usata l'occhio va dove sembra esserci il grafico, poi tutto cambia posto. Su uno schermo luminoso lo scheletro sembra una pagina bianca rimasta vuota.
- **Proposta:** Riscrivere lo scheletro con le stesse griglie del contenuto: a sinistra la testata e a destra «STOCK SCORE» e «VALUTAZIONE TECNICA» (`min-h-[15.75rem]` ciascuna), poi grafico e colonna «KPI TECNICI», «SUPERINVESTOR / FONDI», «INSIDER», poi la riga da 520px. Su telefono: testata, Stock Score, Valutazione tecnica, grafico. Tenere le `key` diverse di FA-106. Barre: `bg-muted` pieno con `dark:bg-muted/80`, un solo cambio in CardSkeleton, e `motion-reduce:animate-none`.
- **Correzione alla proposta (vale questa):** La griglia va bene. Le barre no: `bg-muted` pieno arriva solo a 1,10:1 in chiaro, `dark:bg-muted/80` a 1,15 in scuro, quindi resterebbero quasi invisibili. Usare `bg-foreground/10`, che dà 1,25:1 in chiaro e 1,31 in scuro, con un solo cambio in card-skeleton.tsx:62. `motion-reduce:animate-none` è superfluo: index.css:428-436 ferma già ogni animazione. La correzione delle barre è S e si può fare da sola.
- **Già noto:** C-53 e B-57, dichiarate chiuse: ancora vere oggi

### Fetta 4: Strumenti dietro un pulsante

Fuori restano durata, tipo e «Strumenti». Sotto i 1921 px il pulsante si vede (`over-fhd:hidden`) e il contenitore si apre con lui (`over-fhd:contents`); la scelta candele, linea o area esce da ChartOptionsToolbar, che oggi sta dentro quel contenitore. Su telefono aprirlo non allarga la pagina.

#### titolo/T9 — Su telefono aprire «Strumenti» allarga tutta la pagina e lascia fuori quattro comandi

Impatto 3/5 · sforzo S · stesso difetto: telefono/T5

- **Dove:** frontend/src/components/stock/ChartOptionsToolbar.tsx:56 e components/stock/DrawingToolbar.tsx:43 (`inline-flex` senza flex-wrap)
- **Misura:** A 375, con Strumenti aperto: «Reimposta zoom» da 396 a 438px, «Esporta PNG» da 445 a 487, «Pulisci» da 456 a 548, tutti fuori dallo schermo; «vs ticker» e «Cancella» tagliati a metà. L'area principale diventa larga 548px su 375 e si trascina di lato di 173px. La sonda non lo vedeva perché misura a pannello chiuso.
- **Che cosa comporta:** Reimpostare lo zoom, che su telefono è il gesto più utile dopo un pizzico, non si trova; e la pagina intera balla di lato mentre si scorre.
- **Proposta:** `flex flex-wrap` al posto di `inline-flex` nei due componenti e `min-w-0` sul campo di confronto. Meglio ancora: «Reimposta zoom» fuori dal pannello, accanto ai timeframe, visibile solo quando la finestra è diversa da quella d'apertura. Nel gate Playwright aggiungere il controllo dello sbordo a 375 con Strumenti aperto.
- **Correzione alla proposta (vale questa):** Ok `flex flex-wrap min-w-0` nei due componenti: provato, basta. Reimposta zoom fuori dal pannello è un miglioramento a parte e facoltativo: rilevare che la finestra è diversa da quella d'apertura chiede un ascolto in più. Utile il controllo nel gate a 375 con il pannello aperto.
- **Già noto:** no (FA-046 aveva chiuso gli sbordi a 375 a pannello chiuso)

### Fetta 5: Segnali e Profilo sotto il grafico

I segnali del titolo usano la larghezza del grafico e mostrano tutte le colonne; il disegno di sfondo non passa sul testo del profilo.

#### titolo/T4 — Nella tabella dei segnali del titolo Forza, Prezzo, P/L% e Piano sono fuori vista

Impatto 4/5 · sforzo M

- **Dove:** frontend/src/components/AlertsTable.tsx:310-320 (colonne fisse in modo embedded); components/stock/StockAlertsHistoryCard.tsx; StockDetailPage.tsx:764 e seguenti (scheda da 374px nella riga [2fr_1fr])
- **Misura:** Tabella larga 590px in 338 visibili a 1440 (AAPL), 561 in 338 (RACE.MI), 660 in 481 a 1920, 590 in 314 su telefono. A 1440 si leggono solo Segnale, Tipo e Orizzonte; Prezzo, P/L% e Piano sono del tutto fuori e Forza è tagliata. Nessun segno che si possa scorrere di lato. A 2560 le sette colonne ci stanno. La riga dei comandi taglia anche «Setup del titolo» su XYZ.
- **Che cosa comporta:** Si vede che c'è stato un segnale, non da che prezzo né com'è andato: la parte utile richiede di aprire ogni riga o di scoprire lo scorrimento nascosto.
- **Proposta:** Dare alla scheda la larghezza giusta: a 1440 spostarla sotto il grafico, nella colonna larga (almeno 640px), e mettere il Profilo in basso (vedi «struttura»). Sotto i 640px di contenitore usare righe a due livelli invece della tabella: sopra pastiglia del tipo e P/L% a destra; sotto «23/12/26 · Lungo · Forza 62% · da 342,43 · piano +0,6R». Scegliere la forma con una container query o con useMediaQuery, non con due copie montate. In testata: «Setup del titolo» su una riga propria sotto i 420px.
- **Correzione alla proposta (vale questa):** Ok. Il passo minimo per 1440 e 1920 è scambiare le proporzioni della riga (Profilo stretto, Segnali larghi) o mettere i Segnali sotto il grafico con T1. Su telefono righe a due livelli, scelte in JS con useMediaQuery. StockAlertsHistoryCard misura l'altezza sulla quinta «tbody tr»: con le righe nuove quel selettore va cambiato, o la lista resta senza tetto.
- **Già noto:** no (C-50 riguarda contatori e testi della stessa scheda)

#### titolo/T14 — Sugli schermi grandi il disegno di sfondo passa sopra il testo del profilo

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/stock/StockHeader.tsx:76 (sparkline `h-1/3` in fondo alla scheda) insieme a StockDetailPage.tsx:409 e seguenti (`sotto`: il profilo entra nella testata oltre il Full HD)
- **Misura:** A 2560 la linea verde taglia «Technology Hardware & Equipment», «NASDAQ», «Dipendenti» e tre righe della descrizione. Il disegno usa tutta la storia caricata, circa dieci anni, ma il colore è quello della variazione di oggi: XYZ è una montagna rosa dopo un −3,88% di giornata.
- **Che cosa comporta:** Sul monitor grande la zona più in vista della pagina ha testo attraversato da una linea; e il disegno somiglia a un grafico senza periodo né scala, a pochi centimetri da quello vero.
- **Proposta:** Togliere HeaderSparkline dalla scheda titolo: con T1 il grafico vero è subito sotto. Se si vuole tenere un accenno, solo quando `sotto` è assente, alto al massimo 40px, ultime 252 chiusure e colore preso dal rendimento di quel periodo. La striscia colorata a sinistra resta e basta a dire la direzione del giorno.
- **Correzione alla proposta (vale questa):** Ok non disegnarla quando c'è `sotto` (una condizione). Toglierla del tutto rompe e2e/stock-detail-riassetto.spec.ts, che trova l'intestazione da quel svg proprio nel viewport oltre 1920: serve comunque un data-testid sull'intestazione e l'aggiornamento del test. HeaderSparkline non va cancellato: lo usa anche MarketDetailPage.tsx:213.
- **Già noto:** A-48 in parte (area ridotta a un terzo); la sovrapposizione col profilo è nuova

### Fetta 6: Schede basse due per fila

Sotto i 1920 px due per fila; barre dei cinque pilastri visibili; ogni azione degli analisti con la sua banca.

#### titolo/T6 — La fila di quattro schede è troppo stretta: etichette illeggibili, valori sovrapposti e colonne dell'utile nascoste

Impatto 4/5 · sforzo S · stesso difetto: riconciliazione/R6, telefono/T9

- **Dove:** frontend/src/pages/StockDetailPage.tsx:365 e :789 (`lg:grid-cols-[1.5fr_1fr_1fr_1fr]`, `lg:h-[520px]`); components/stock/MicroDataCard.tsx:843 (etichetta truncate), :941 (due colonne interne da sm in 244px); components/stock/FundamentalsCard.tsx:499-518
- **Misura:** A 1440 Valutazione, News e Analisti sono larghe 244px, Fondamentali 365. In Valutazione le etichette sono visibili al 30-40% («Rev growth (5Y CAGR)» 34%, «Free Cash Flow» 30%), «Market cap» è «Ma...» e l'intervallo a 52 settimane passa sopra «ROA». La tabella trimestrale è larga 517px in 342 visibili: EPS adj. tagliata, Est EPS e Sorpresa fuori vista. A 1920 Sorpresa è ancora fuori (578 in 486). Quasi tutti i 94 testi tagliati di AAPL e i 71 di RACE.MI vengono da qui e dagli insider.
- **Che cosa comporta:** Le due cose per cui si aprono i fondamentali, quanto cresce e se ha battuto le stime, a 1440 non si leggono senza passare il mouse riga per riga o scorrere di lato.
- **Proposta:** Da lg a 1920 due file da due: `lg:grid-cols-[3fr_2fr]` con Fondamentali + Valutazione, poi News + Analisti, ognuna alta 520px (contenitori `lg:h-full lg:min-h-0` e NewsCard assoluta restano come sono). La fila a quattro torna da over-fhd. In Valutazione: gruppi con titoletto (Prezzo, Multipli, Redditività, Crescita, Bilancio, Dividendo, Azioni), intervallo a 52 settimane su riga intera, crescita come mini tabella Ricavi/EPS per Trim., Anno, 5 anni; una colonna sola sotto i 420px di scheda. Nella tabella trimestrale togliere «Est Rev» dalle righe passate, dove oggi vale sempre «—», e mostrarla solo sulla riga futura.
- **Correzione alla proposta (vale questa):** Prima le sole due file: risolvono quasi tutto con poche classi. `lg:grid-cols-[3fr_2fr] over-fhd:grid-cols-[1.5fr_1fr_1fr_1fr]`, altezza fissa sulle righe (`lg:auto-rows-[520px] over-fhd:h-[520px]`) invece di `lg:h-[520px]` sul contenitore, e solo nel ramo con fondamentali e analisti: gli ETF restano su una riga. Aggiornare la regola in frontend/CLAUDE.md che oggi prescrive la fila a quattro. Poi 52 settimane a riga intera. I gruppi con titoletto e la mini tabella di crescita sono un lavoro separato (M): non servono a rendere leggibili le etichette.
- **Già noto:** F6 e C-48: ancora veri. Nuovo: colonne Est EPS e Sorpresa fuori vista a 1440 e a 1920.

#### titolo/T5 — A 1440 le azioni degli analisti non dicono di quale banca sono

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/stock/AnalystTargetCard.tsx:440 (nome `truncate flex-1 min-w-0`), :468, :482, :491 (giudizio, target e data `shrink-0` a larghezza fissa)
- **Misura:** Larghezza del nome misurata a 1440: 0px su 55 per Citigroup, 0 su 108 per China Renaissance, 0 su 63 per JP Morgan: scompare del tutto, senza nemmeno i puntini. La riga si legge «-> Buy ↑$400 14» e anche la data è tagliata al bordo. A 1920 restano 40px su 62-121. A 2560 e su telefono il nome c'è.
- **Che cosa comporta:** L'elenco diventa una colonna di giudizi anonimi: non si può pesare chi ha detto cosa. È il caso vietato dalla regola «cede la decorazione, mai l'identità».
- **Proposta:** Nome su una riga sua sotto i 300px di scheda: griglia `grid-cols-[1rem_minmax(0,1fr)_auto]`, prima riga nome a sinistra e target a destra, seconda riga giudizio e data in text-muted-foreground. Con la riga a due schede proposta in T6 il contenuto supera i 500px e torna su una riga: in quel caso basta dare al nome `min-w-[7rem]` e lasciare restringere il giudizio. Aggiungere al gate Playwright un controllo a 1440: nome con larghezza maggiore di 60px.
- **Correzione alla proposta (vale questa):** Con le due file di T6 il nome torna intero da solo: misurati 179px su 179. Quindi si risolve con T6. Il solo min-w-[7rem] nella scheda stretta di oggi NON basta: la riga diventa 349px su 203 e sborda, quindi va messo solo insieme a T6. Se T6 non si fa, usare la griglia a due righe. Il controllo nel gate a 1440 va bene.
- **Già noto:** no (C-48 segnalava la scheda stretta, non i nomi spariti)

#### riconciliazione/H1 — Stock score: a 1440 e a 2560 le barre dei cinque pilastri sono larghe 0-1px, cioè non si vedono

Impatto 3/5 · sforzo S · stesso difetto: design/H2

- **Dove:** frontend/src/components/stock/StockScoreCard.tsx:850 (e scheletro a :724): `grid grid-cols-1 sm:grid-cols-2`; righe `grid-cols-[6.5rem_minmax(0,1fr)_2.25rem]`
- **Misura:** Larghezza delle cinque barre su /stocks/AAPL: 0px a 1280, 1px a 1440, 53px a 1920, 0px a 2560. Nella foto al loro posto c'è un trattino verticale. Con una colonna sola: 127, 181, 306 e 189px. La scheda cresce di 46-52px.
- **Che cosa comporta:** Nella pagina più aperta il confronto visivo fra i pilastri non c'è: restano solo i numeri e un segno che sembra un errore di disegno.
- **Proposta:** Riga 850 e scheletro a 724: `grid-cols-1 sm:grid-cols-2 lg:grid-cols-1`, senza tornare a due colonne oltre 1920px. Se si fa R2, con la colonna da 480px a 1440 le barre tornano visibili anche a due colonne: rimisurare prima di decidere.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

## Rimedio già provato in una copia

Differenze rispetto al commit `5411b5f3`, provate a schermo il 30/12 (`tsc -b` pulito, misure prima e dopo a
375, 768, 1440, 1920 e 2560 px). Non hanno test e non sono passate dal gate: sono un punto di
partenza, non la soluzione da incollare. Nella copia grafico e punteggi stanno affiancati già da `lg`: la fetta 3 li vuole affiancati solo da `dense-3`.

```diff
--- a/frontend/src/pages/StockDetailPage.tsx
+++ b/frontend/src/pages/StockDetailPage.tsx
@@ -128,6 +128,7 @@
    * ancora le barre del timeframe precedente, altrimenti la finestra si
    * calcolerebbe sul numero di barre sbagliato. Vedi `lib/chartInitialView`. */
   const serieGrafico = serieVisibile(ticker, range, !detail.isPlaceholderData);
+  const chiaveGrafico = `${range}|${detail.isPlaceholderData ? "attesa" : "pronto"}`;
   // Stale-intraday detection: last sub-daily bar older than 3 calendar days
   // while the (DB-served) daily feed is fine → upstream intraday gap. The
   // banner above the chart names the cutoff date instead of letting the
@@ -228,8 +229,8 @@
   );
   const benchmarkDetail = useMarketDetail(benchmark, range);
   const benchmarkLine = useMemo(
-    () => (benchmark ? rebaseBenchmark(mergedOhlcv, benchmarkDetail.data?.bars ?? []) : []),
-    [benchmark, mergedOhlcv, benchmarkDetail.data?.bars],
+    () => (benchmark ? rebaseBenchmark(mergedOhlcv, benchmarkDetail.data?.bars ?? [], defaultVisibleBars(range) ?? undefined) : []),
+    [benchmark, mergedOhlcv, benchmarkDetail.data?.bars, range],
   );
   const benchmarkLabel = BENCHMARKS.find((b) => b.symbol === benchmark)?.label;
   // Multi-ticker compare: overlay another stock, rebased the same way. Its
@@ -238,8 +239,8 @@
   const [compareTicker, setCompareTicker] = useState("");
   const compareDetail = useStockDetail(compareTicker, range, !!compareTicker);
   const compareLine = useMemo(
-    () => (compareTicker ? rebaseBenchmark(mergedOhlcv, compareDetail.data?.ohlcv ?? []) : []),
-    [compareTicker, mergedOhlcv, compareDetail.data?.ohlcv],
+    () => (compareTicker ? rebaseBenchmark(mergedOhlcv, compareDetail.data?.ohlcv ?? [], defaultVisibleBars(range) ?? undefined) : []),
+    [compareTicker, mergedOhlcv, compareDetail.data?.ohlcv, range],
   );
 
   const [indicators, setIndicators] = useState<IndicatorState>(DEFAULT_INDICATOR_STATE);
@@ -364,7 +365,7 @@
   // ⚠️ Classi letterali, una per forma: il purger non vede quelle composte.
   const rigaSchede =
     schede.fondamentali && schede.analisti
-      ? "lg:grid-cols-[1.5fr_1fr_1fr_1fr]"
+      ? "lg:grid-cols-[3fr_2fr] over-fhd:grid-cols-[1.5fr_1fr_1fr_1fr]"
       : schede.news
         ? "lg:grid-cols-2"
         : "lg:grid-cols-1";
@@ -406,7 +407,7 @@
           below, so the right rail (score+tech above, Segnali below) lines up
           by column — the two score cards together span exactly the Segnali
           card's width. */}
-      <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr] over-fhd:grid-cols-[1.8fr_1fr] gap-3 items-stretch [&>*]:min-w-0">
+      <div className={cn("grid grid-cols-1 gap-3 items-stretch [&>*]:min-w-0", oltreFhd && "grid-cols-[1.8fr_1fr]")}>
         <StockHeader
           stock={d.stock}
           kpis={d.kpis}
@@ -433,7 +434,7 @@
 
             Sotto `lg` la colonna e' invece a tutta pagina, quindi li' due
             schede affiancate ci stanno e `sm:grid-cols-2` resta giusto. */}
-        <div className="flex flex-col gap-3 min-w-0">
+        {oltreFhd && (        <div className="flex flex-col gap-3 min-w-0">
           {/* Le due colonne `over-fhd` chiudono la finestra descritta sopra: oltre
               i 1920px la colonna vale ~830px, cioe' ~410px per scheda, sopra
               i ~170px che il commento definiva insufficienti. */}
@@ -451,6 +452,7 @@
             </div>
           )}
         </div>
+        )}
       </div>
 
       {/* Il grafico subito sotto l'intestazione (C-39, A-36). Stava all'ottavo
@@ -466,7 +468,8 @@
           price scale) off-screen with it. This is invisible in the class list
           because it is a CSS default, not a utility. */}
       <div className="grid lg:grid-cols-[1fr_480px] gap-3 [&>*]:min-w-0">
-        <Card className="min-w-0">
+        <div className="flex min-w-0 flex-col gap-3">
+        <Card className="min-w-0 shrink-0">
           <CardContent className="p-4">
             {/* Single-row toolbar with three balanced clusters: timeframe
                 pinned LEFT, indicators CENTERED, drawing tools pinned
@@ -504,7 +507,6 @@
                   toolsOpen
                     ? "flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-2"
                     : "hidden",
-                  "sm:contents",
                 )}
               >
               <ChartOptionsToolbar
@@ -583,7 +585,7 @@
                 Dati insufficienti per il chart
               </div>
             ) : (
-              <ResizableSection defaultHeight={460} minHeight={240} label="Price">
+              <ResizableSection defaultHeight={508} minHeight={280}>
                 {/* Timeframe-switch feedback: `placeholderData` keeps the
                     previous range's bars on screen while the new ones load
                     (intraday hits yfinance live → can take seconds). Without
@@ -603,7 +605,7 @@
                     until it stabilizes. Remounting kills the race
                     entirely — fresh chart, fresh data, fit once. */}
                 <PriceChart
-                  key={range}
+                  key={chiaveGrafico}
                   ohlcv={mergedOhlcv}
                   serie={serieGrafico}
                   currency={d.stock.currency}
@@ -664,7 +666,7 @@
                   label={`RSI(${d.indicators.periods?.rsi ?? 14})`}
                 >
                   <RsiPanel
-                    key={range}
+                    key={chiaveGrafico}
                     serie={serieGrafico}
                     rsi14={ind.rsi14}
                     color={indicators.rsi.color}
@@ -692,7 +694,7 @@
                   }
                 >
                   <MacdPanel
-                    key={range}
+                    key={chiaveGrafico}
                     serie={serieGrafico}
                     line={ind.macd_line ?? []}
                     signal={ind.macd_signal ?? []}
@@ -707,7 +709,10 @@
           </CardContent>
         </Card>
 
+        {!oltreFhd && (<><div className="lg:min-h-[220px] lg:flex-1 lg:basis-0"><StockAlertsHistoryCard alerts={d.alerts_history} ticker={ticker} chart={grafico} /></div><div className="lg:min-h-[220px] lg:flex-1 lg:basis-0"><CompanyOverviewCard ticker={ticker} stock={d.stock} /></div></>)}
+        </div>
         <div className="space-y-3">
+          {!oltreFhd && (<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3 items-stretch [&>*]:min-w-0"><StockScoreCard ticker={ticker} /><StockTechnicalCard ticker={ticker} /></div>)}
           {/* Stock score + Technical score moved up to the hero row. */}
           <TechnicalKpiCard ticker={ticker} />
           {/* Institutional / superinvestor holders sit ABOVE insiders
@@ -753,28 +758,6 @@
           in JS e non in CSS proprio per questo: `hidden` lascerebbe montati
           due profili e due storici, cioe' due query e due alberi, uno dei
           quali invisibile ma misurato e letto dagli assistivi. */}
-      {!oltreFhd && (
-      <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-3 lg:min-h-[300px] [&>*]:min-w-0">
-        {/* Both cards fill the fixed row height (h-full inside each): the
-            profile's prose scrolls internally if its condensed summary still
-            overflows, the alerts card scrolls its rows. AlertsHistory needs a
-            concrete mobile height too, else its `flex-1 min-h-0` pane collapses
-            to 0 without the row's `lg:h-[300px]`. */}
-        <div className="lg:h-full lg:min-h-0">
-          <CompanyOverviewCard ticker={ticker} stock={d.stock} />
-        </div>
-        {/* Same axis, present then past: what is FORMING above what already
-            fired. A flex column so the two share the height explicitly —
-            setups take what they need, the history takes the rest and scrolls.
-            The history keeps a floor so its internal `flex-1 min-h-0` pane
-            can never collapse to zero. */}
-        <div className="flex flex-col gap-3 lg:h-full lg:min-h-0">
-          <div className="lg:h-auto lg:flex-1 lg:min-h-[220px]">
-            <StockAlertsHistoryCard alerts={d.alerts_history} ticker={ticker} chart={grafico} />
-          </div>
-        </div>
-      </div>
-      )}
 
       {/* Four side-by-side cards: Fundamentals | Valuation+KPIs | News | Analyst.
           Weighted columns `[1.5fr_1fr_1fr_1fr]` give Fundamentals ~33% (it has
@@ -786,7 +769,7 @@
           Valuation scrolls its now-much-longer metrics list (~50 rows
           across 2 columns after the yfinance expansion), News scrolls
           its items, Analyst scrolls its recent actions. */}
-      <div className={cn("grid grid-cols-1 gap-3 lg:h-[520px] [&>*]:min-w-0", rigaSchede)}>
+      <div className={cn("grid grid-cols-1 gap-3 lg:auto-rows-[520px] over-fhd:h-[520px] [&>*]:min-w-0", rigaSchede)}>
         {/* Fundamentals: no internal scroll — its earnings table sets
             the natural height (CLAUDE.md). Leave it auto on mobile.
             The other three scroll internally so they need an explicit
```

```diff
--- a/frontend/src/components/chart/ohlcLegend.tsx
+++ b/frontend/src/components/chart/ohlcLegend.tsx
@@ -81,12 +81,13 @@
         // Compact below sm: this box floats OVER the chart, and at the phone
         // chart height (300px) the desktop sizing covered roughly a quarter
         // of the plot area. Desktop sizing is unchanged from sm up.
-        "rounded-md border bg-card/85 backdrop-blur-sm font-mono tabular-nums shadow-sm leading-snug",
-        "px-2 py-1 text-[0.7059rem] sm:px-3 sm:py-1.5 sm:text-sm",
+        inline
+          ? "tabular-nums text-xs leading-5 px-2 pt-1 flex flex-wrap items-center gap-x-3"
+          : "rounded-md border bg-card/85 backdrop-blur-sm font-mono tabular-nums shadow-sm leading-snug px-2 py-1 text-[0.7059rem] sm:px-3 sm:py-1.5 sm:text-sm",
         !inline && "absolute top-2 left-2 z-10 pointer-events-none",
       )}
     >
-      <div className="flex flex-wrap items-center gap-x-2.5 sm:gap-x-4 gap-y-0.5">
+      <div className="flex flex-wrap items-center gap-x-3">
         {unit && (
           <span
             className="text-muted-foreground font-semibold"
@@ -113,7 +114,7 @@
           </span>
         </span>
       </div>
-      <div className="flex flex-wrap items-center gap-x-2.5 sm:gap-x-4 gap-y-0.5 mt-0.5 sm:mt-1">
+      <div className="flex flex-wrap items-center gap-x-3">
         {legend.volume != null && (
           <span>
             <span className="text-muted-foreground">Vol</span> {fmtVolume(legend.volume)}
@@ -127,7 +128,7 @@
         )}
       </div>
       {medie.length > 0 && (
-        <div className="flex flex-wrap items-center gap-x-2.5 sm:gap-x-4 gap-y-0.5 mt-0.5 sm:mt-1">
+        <div className="flex flex-wrap items-center gap-x-3">
           {medie.map((m) => (
             <span key={m.nome} className="inline-flex items-center gap-1">
               <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: m.colore }} aria-hidden />
```

```diff
--- a/frontend/src/components/stock/PulsanteStrumenti.tsx
+++ b/frontend/src/components/stock/PulsanteStrumenti.tsx
@@ -13,7 +13,7 @@
       type="button"
       onClick={onCambia}
       aria-expanded={aperto}
-      className="ml-auto inline-flex h-7 shrink-0 items-center gap-1 rounded-md border bg-muted/30 px-2 text-xs font-semibold transition-colors hover:bg-accent sm:hidden"
+      className="ml-auto inline-flex h-7 shrink-0 items-center gap-1 rounded-md border bg-muted/30 px-2 text-xs font-semibold transition-colors hover:bg-accent"
     >
       <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
       Strumenti
```

## Rischi

- Scheletro e pagina devono cambiare insieme, altrimenti il gate CLS arrossisce.
- `stock-detail-riassetto.spec.ts` descrive la disposizione di oggi: si aggiorna nella stessa fetta, senza allentare quella a 2560 px.

## Criteri di accettazione

- L'area del grafico comincia sotto i 600 px a 1440x900 e a 1920x1080, e sotto i 900 px a 375x812.
- A 1440 px nessuna etichetta di Valutazione è tagliata e la tabella dei segnali mostra Forza, Prezzo, P/L e Piano.
- La legenda non copre nessuna candela.
- A 2560 px le posizioni dei blocchi sono quelle di prima.
- CLS entro 0,1 su `/stocks/AAPL` nelle tre larghezze.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Due schede basse per fila sotto i 1920 px**, invece di quattro: a 1440 le etichette diventano «Ma…» e spariscono colonne. Scelta predefinita: due.
- **Strumenti di disegno dietro un pulsante** anche su PC sotto i 1921 px. Scelta predefinita: sì; durata e tipo di grafico restano fuori.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Variazione in valuta accanto al prezzo a 3,87:1 per via dell'opacita'.** Togliere `opacity-80`: la gerarchia la danno gia' corpo e peso. (frontend/src/components/stock/StockHeader.tsx:275)
- **Anche «Setup del titolo» esce dalla scheda Segnali su telefono (XYZ: 319-407 contro 362).** `flex-wrap` sul gruppo di destra della testata. (frontend/src/components/stock/StockAlertsHistoryCard.tsx, testata)
- **Barra di fondo colorata in alto a sinistra e sparkline dietro al testo.** A 2560 e su telefono la linea passa dietro a CEO, industria e pastiglie ETF. Limitarla alla meta' destra oppure `opacity-25` quando c'e' contenuto in basso. (components/stock/StockHeader.tsx:76,165; la foto e telefono)
- **Variazione assoluta nella testata del titolo a contrasto 3,87.** Togliere `opacity-80`: il corpo più piccolo basta a metterla in secondo piano. (frontend/src/components/stock/StockHeader.tsx:275 (`opacity-80`))
- **Le barre dei cinque pilastri dello Stock Score sono larghe 1px a 1440 e 0 a 2560: restano trattini senza senso accanto ai numeri.** Una colonna sola da lg in su, come in Valutazione tecnica, oppure niente barra quando le colonne sono due. (frontend/src/lib/rigaPunteggio.ts:13 dentro StockScoreCard.tsx (griglia sm:grid-cols-2))
- **Lo scheletro di caricamento disegna un'altra pagina: testata da 100px e grafico a 198px, mentre quella vera ha testata da 587 e grafico a 978; mostra anche Analyst Target sugli ETF.** Rifarlo insieme a T1 con le stesse colonne e altezze; con la nuova disposizione combacia quasi già (C-53, ancora vero). (frontend/src/pages/StockDetailPage.tsx:324)
- **Il nome lungo di un ETF è tagliato proprio dove dice che cos'è: «Direxion Daily Semic...» su telefono, «...Bull 3X S...» a 1440.** `line-clamp-2` e text-base sotto sm al posto di truncate; per gli ETF a leva un'etichetta «Leva 3x» se il dato c'è. (frontend/src/components/stock/StockHeader.tsx:197)
- **Nella barra del target il prezzo e il rombo coprono l'etichetta della mediana.** Prezzo sopra la barra, media e mediana sotto; se distano meno di 40px scrivere una sola etichetta «media e mediana». (frontend/src/components/stock/AnalystTargetCard.tsx (PriceTargetBar))
- **La variazione in valore ha contrasto 3,87 sul chiaro (serve 4,5).** Togliere opacity-80: la gerarchia la fanno già corpo e peso. (frontend/src/components/stock/StockHeader.tsx:275 (`opacity-80`))
- **Il riquadro dei valori va su quattro righe a ogni durata, non solo a 5min.** Unire le due bande in una voce sola, «BB 326,27–358,08»: le medie tornano su un rigo a 1440. Da fare insieme al rilievo design/H1 sulla legenda che copre le candele. (frontend/src/components/stock/PriceChart.tsx:723-724. A 1440 misura 595x110px su un'area larga 540: copre anche la scala dei prezzi e il 28% dell'altezza; va a capo solo «BB−». A 1920 e 2560 le righe sono tre)

## Piano a fette

- [x] Fetta 1 — La legenda sopra il grafico: Due righe compatte prima del riquadro, non sopra le candele. L'altezza tolta al disegno si restituisce; file: `frontend/src/components/stock/PriceChart.tsx`, `frontend/src/components/chart/ohlcLegend.tsx`; test: gate a 375, 768 e 1440: il rettangolo della legenda e quello del canvas non si toccano; ~150 righe
- [x] Fetta 2 — Il grafico largo fra 1024 e 1399 px: una colonna sola sotto i 1400px sul titolo e sull'indice, con le schede di destra affiancate sotto; barre dello scheletro visibili; file: `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/pages/MarketDetailPage.tsx`, `frontend/src/components/ui/card-skeleton.tsx`; test: gate: a 1024 il grafico oltre 500px; ~40 righe
- [ ] Fetta 3 — Testata bassa e grafico subito sotto: Testata a tutta larghezza, alta quanto il suo contenuto; sotto, da `dense-3` (1400 px) grafico a sinistra e punteggi a destra; fra 1024 e 1399 px una colonna sola, col grafico a tutta larghezza e i punteggi sotto: con la barra laterale aperta due colonne gli lascerebbero circa 350 px. Lo scheletro e il dettaglio indice prendono la stessa forma; file: `frontend/e2e/stock-detail-riassetto.spec.ts`, `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/components/stock/StockHeader.tsx`, `frontend/src/pages/MarketDetailPage.tsx`, `frontend/src/components/Layout.tsx`, `frontend/src/components/ui/card-skeleton.tsx`; test: gate: inizio del canvas sotto i 600 px a 1440 e 1920; larghezza del grafico oltre 500 px a 1024, con la barra laterale aperta; CLS; ~300 righe
- [ ] Fetta 4 — Strumenti dietro un pulsante: Fuori restano durata, tipo e «Strumenti». Sotto i 1921 px il pulsante si vede (`over-fhd:hidden`) e il contenitore si apre con lui (`over-fhd:contents`); la scelta candele, linea o area esce da ChartOptionsToolbar, che oggi sta dentro quel contenitore. Su telefono aprirlo non allarga la pagina; file: `frontend/src/components/stock/PulsanteStrumenti.tsx`, `frontend/src/components/stock/ChartOptionsToolbar.tsx`, `frontend/src/components/stock/DrawingToolbar.tsx`, `frontend/src/pages/StockDetailPage.tsx`; test: gate mobile: pannello aperto e nessuno scorrimento laterale; vitest: tipo di grafico visibile a pannello chiuso, ogni strumento raggiungibile da tastiera; ~200 righe
- [ ] Fetta 5 — Segnali e Profilo sotto il grafico: I segnali del titolo usano la larghezza del grafico e mostrano tutte le colonne; il disegno di sfondo non passa sul testo del profilo; file: `frontend/src/components/AlertsTable.tsx`, `frontend/src/components/stock/StockAlertsHistoryCard.tsx`, `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/components/stock/StockHeader.tsx`; test: gate a 1440: le colonne Forza, Prezzo, P/L e Piano stanno dentro la scheda; ~150 righe
- [ ] Fetta 6 — Schede basse due per fila: Sotto i 1920 px due per fila; barre dei cinque pilastri visibili; ogni azione degli analisti con la sua banca; file: `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/components/stock/MicroDataCard.tsx`, `frontend/src/components/stock/FundamentalsCard.tsx`, `frontend/src/components/stock/AnalystTargetCard.tsx`, `frontend/src/components/stock/StockScoreCard.tsx`; test: gate a 1440: nessuna etichetta con `scrollWidth` maggiore di `clientWidth` nella Valutazione; barre larghe almeno 40 px; ~200 righe
