# FA-235 — Il calendario parte da oggi, e aprendo un giorno si leggono i ticker

**Stato:** pronta, da costruire a fette · **Priorità:** P2 · **Area:** Calendario  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** calendario/H1, calendario/V2, accessibilita/X10, calendario/H2, calendario/H3, calendario/H4, calendario/H6, calendario/H5

## Obiettivo

Aprire il calendario e leggere che cosa succede oggi e nei prossimi giorni, senza scorrere e senza indovinare i nomi.

## Cosa NON fa

- Non cambia fonti, date o consensi.
- Non rimette il controllo dentro il controllo nelle caselle del mese, tolto da FA-216.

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

### Fetta 1: Il giorno aperto su PC

Ticker sempre leggibili nella griglia e nella tabella; una trimestrale ha un colore solo; il fuoco va al dettaglio.

#### calendario/H1 — Aprendo un giorno su desktop spariscono i ticker, sia dalla griglia sia dalla tabella del giorno

Impatto 4/5 · sforzo M

- **Dove:** frontend/src/components/calendar/day-detail/EarningsTable.tsx:60-61 (COL_TEMPLATE: 480px di colonne fisse più minmax(0,1fr)) e :86 (md:overflow-visible dentro un overflow-hidden); frontend/src/pages/CalendarPage.tsx:363 (divisione 3fr/2fr); frontend/src/components/calendar/EventChip.tsx:98-142 (logo, freccia e sole/luna sono shrink-0, il ticker è l'unico che cede)
- **Misura:** Misurato aprendo giovedì 17 dicembre. A 1440 la colonna «Stock» della tabella è larga 0: tutti e 7 i ticker (MU, ACN, CTAS, NKE, GIS, FDS, FCEL) hanno larghezza 0; la tabella chiede 514px in un riquadro da 399, quindi «Risk» è tagliata e la ricerca finisce sopra «Ultimo». Nella griglia 41 pastiglie su 42 sono tagliate, 38 sotto i 6px. A 1920 i 7 ticker della tabella sono ancora a 0px e 19 pastiglie su 42 sono tagliate. Va bene solo a 2560.
- **Che cosa comporta:** Ogni clic su una giornata, cioè il gesto principale della pagina, produce una tabella di cifre senza sapere di quale società sono, e toglie i nomi anche al calendario accanto. Restano solo i logo.
- **Proposta:** 1) Tabella: sotto 640px di pannello usare cinque colonne, grid-cols-[minmax(0,1fr)_64px_60px_60px_64px] = Titolo, Cap, Uscito, Atteso, Sorpresa; Score e Risk solo dal pannello largo (classe letterale per ognuna delle due forme). Togliere la ricerca dall'intestazione e metterla sopra la tabella solo con più di 12 righe. 2) Griglia col pannello aperto e finestra sotto i 2200px: passare compatto=true a EventChip, che nasconde logo e sole/luna e tiene ticker e freccia. Provato con CSS iniettato a 1440: 0 ticker tagliati su 42 nella griglia e 0 su 7 nella tabella. Restano tagliati i nomi macro: in forma compatta mostrare la sigla (NFP, CPI, PPI, PIL). 3) Aggiungere al gate la misura «nessun ticker sotto la sua larghezza» col giorno aperto a 1440 e 1920.
- **Correzione alla proposta (vale questa):** Va bene, con tre precisazioni. 1) Tailwind qui non ha le container query: la forma a cinque o sette colonne va scelta con la finestra (sette solo da circa 2200px) o con una prop, usando due classi letterali. La stessa forma stretta serve anche nel foglio a 768px (vedi H4). 2) A cinque colonne le intestazioni «Atteso» e «Sorpresa» quasi si toccano a 1440: accorciare lo spazio o togliere le frecce inattive. 3) Le sigle macro non arrivano dal server: serve una mappa per serie nel frontend, col nome intero in aria-label. Senza sigle il rimedio lascia illeggibili tutti i macro.
- **Già noto:** no (A-55 e D-61 riguardavano la griglia senza pannello e su schermi piccoli, chiusi)

#### calendario/V2 — Nella tabella del giorno la stessa trimestrale è verde e rossa insieme

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/calendar/day-detail/EarningsTable.tsx:318-330 (il tono di «Ultimo» si ricava da uscito meno atteso, quello di «Sorpresa» da surprise_pct) e :394-397 (signedTone: zero conta come positivo)
- **Misura:** 17 dicembre, NKE: uscito 0,37 e atteso 0,37 danno «Ultimo» in verde, mentre surprise_pct -0,85 dà «-0.9%» in rosso, e nel calendario la pastiglia è rossa con la freccia in giù. Nella stessa riga convivono la virgola ($0,37) e il punto (-0.9%).
- **Che cosa comporta:** Non si capisce se la società ha battuto le stime o no.
- **Proposta:** Un solo proprietario del verso: colorare «Ultimo» col segno di surprise_pct quando c'è, e solo in sua assenza con la differenza; zero esatto senza colore. Scrivere la percentuale con la virgola come gli altri numeri della riga.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

#### accessibilita/X10 — Calendario: aperto un giorno, il dettaglio e' 39 Tab piu' in la'

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/calendar/DayCell.tsx:53-63 (`tabIndex={0}` su ogni cella, nome in formato ISO); components/calendar/MonthGrid.tsx:71-93; components/calendar/DayDetailPanel.tsx:180; pages/CalendarPage.tsx:230-236
- **Misura:** Focus sul 3 dicembre, Invio: il pannello si apre a destra ma il focus resta sulla cella. Il primo elemento del pannello («Chiudi pannello») arriva dopo 39 Tab, perche' vengono prima tutte le celle restanti. Le 42 celle sono 42 fermate, anche se le frecce funzionano gia'. Il nome letto e' «2026-12-03, 9 eventi».
- **Che cosa comporta:** Chi si muove con le frecce, che funzionano bene, sceglie un giorno e poi non riesce ad aprire una trimestrale del pannello.
- **Proposta:** 1) Una sola cella nel giro del Tab: `tabIndex` 0 sul giorno selezionato, o oggi, o il primo del mese; -1 sulle altre; le frecce spostano lo 0. Cosi' dalla cella al pannello basta un Tab. 2) Esc nel pannello chiude e riporta il focus alla cella del giorno. 3) Nome: `Giovedi' 3 dicembre 2026, 9 eventi`, con `toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })`. 4) `aria-pressed={isSelected}` sulla cella.
- **Correzione alla proposta (vale questa):** Punti 1, 3 e 4 ok. Al punto 2 la chiusura con Esc esiste gia': manca solo riportare il focus alla cella del giorno, anche quando si preme la X del pannello.
- **Già noto:** D-67 in parte (il titolo in ISO, ancora vero sulla cella)

### Fetta 2: Si parte da oggi

La riga di oggi in vista, mese e frecce sempre visibili, «Oggi» attivo; su telefono il passato chiuso.

#### calendario/H2 — Il calendario parte sempre dal giorno 1: oggi e i prossimi eventi sono fuori schermo, e «Oggi» è spento

Impatto 4/5 · sforzo M · stesso difetto: telefono/T11, percorsi/P12

- **Dove:** frontend/src/pages/CalendarPage.tsx:148-151 (atCurrent) e :304-309 (periodoAgenda si ferma a fine mese); frontend/src/components/calendar/MonthNav.tsx:81 (disabled={atCurrent}); frontend/src/components/calendar/AgendaCalendario.tsx:35-45 (solo giorni con eventi, dal primo del mese)
- **Misura:** Oggi è il 29 dicembre. A 1440x900 la casella di oggi va da y 1202 a 1347; a 1920x1080 da 1342 a 1504; a 2560x1440 da 1282 a 1443. Su telefono l'agenda comincia da martedì 1 dicembre e finisce a mercoledì 23: nessuna riga per oggi e zero eventi futuri, benché la risposta già scaricata contenga il 6 e il 7 gennaio (STZ, CAG, APLD). Il pulsante «Oggi» è disabilitato perché il mese è già quello corrente.
- **Che cosa comporta:** Un calendario si apre per sapere che cosa arriva. Dalla metà del mese in poi si vedono prima due o tre settimane passate, e a fine mese su telefono si conclude che non c'è niente in arrivo, cosa falsa.
- **Proposta:** Desktop: al primo montaggio, se il periodo è quello corrente e non c'è «selected» nell'indirizzo, portare la riga di oggi a metà schermo (scrollIntoView block:center, una volta sola). «Oggi» sempre acceso: se il periodo è già quello giusto, scorre alla casella e apre la giornata. Telefono e tablet: nel mese corrente l'agenda parte da oggi; mettere sempre una riga «Martedì 29 dicembre · oggi» anche senza eventi («Niente in calendario»), estendere aISO alla fine della griglia già richiesta (qui 10 gennaio) e raccogliere i giorni passati in un richiudibile in cima: «13 giornate passate · mostra».
- **Correzione alla proposta (vale questa):** Telefono e tablet: ok così com'è (le giornate passate sono 13). Desktop: ho provato scrollIntoView block:center. Oggi e il 6-7 gennaio si vedono, ma il nome del mese finisce a y -447 e spariscono anche frecce e filtri. Quindi o si rende fissa la riga mese/frecce/Oggi, o si apre il mese corrente con le settimane già finite richiuse in una riga. Lo scorrimento va fatto dopo l'arrivo dei dati, perché le righe cambiano altezza, e non quando si torna indietro da un titolo. «Oggi» sempre acceso: ok.

### Fetta 3: La griglia del mese

Le caselle riempiono la riga, senza buchi bianchi né bordi spezzati.

#### calendario/H3 — La griglia del mese ha buchi bianchi e bordi spezzati: le caselle non riempiono la riga

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/calendar/MonthGrid.tsx:139-145 (il div che avvolge la casella si allunga) e frontend/src/components/calendar/DayCell.tsx:70-74 (la casella ha solo min-h-[8.5rem], senza altezza piena)
- **Misura:** 12 caselle su 42 sono più basse della loro riga, fino a 92px a 1440 e 103px a 1920 e 2560. Nelle la foto i bordi inferiori della prima e della terza settimana stanno a quattro altezze diverse, lo sfondo del fine settimana si interrompe e sotto resta una fascia bianca senza linee. Uguale in tema scuro.
- **Che cosa comporta:** Ogni settimana con una giornata piena sembra impaginata male e non si capisce a quale giorno appartiene lo spazio vuoto; in quella fascia il clic non apre niente.
- **Proposta:** Aggiungere h-full alla casella in DayCell (il contenitore è già un elemento di griglia che si allunga). Provato con CSS iniettato: caselle bucate da 12 a 0. Togliere anche la lineetta grigia in fondo ai giorni vuoti (DayCell.tsx:211-217), che oggi sembra un secondo bordo.
- **Correzione alla proposta (vale questa):** ok. Basta h-full sulla casella. La lineetta dei giorni vuoti è un ritocco a parte.

### Fetta 4: La giornata su telefono

Elenco a due righe per titolo sotto i 1024 px; un evento macro toccato si apre.

#### calendario/H4 — Su telefono e tablet la giornata si apre in un foglio che scorre tutto di lato, coi ticker tagliati

Impatto 4/5 · sforzo M · stesso difetto: telefono/T12

- **Dove:** frontend/src/components/calendar/day-detail/EarningsTable.tsx:86,95,173 (min-w-[620px]); frontend/src/pages/CalendarPage.tsx:436-443 (DialogContent è una griglia senza min-w-0 sul figlio, quindi lo scorrimento previsto nella tabella non scatta)
- **Misura:** A 375px il foglio è largo 373 ma il suo contenuto 667: scorre l'intero foglio, titolo compreso, non la tabella. A riposo si vedono Cap e Ultimo; Atteso è tagliato a metà, Sorpresa, Score e Risk sono fuori. ACN, CTAS, FDS, FCEL si leggono «A…», «C…», «F…», «F…».
- **Che cosa comporta:** Proprio la sorpresa, cioè com'è andata la trimestrale, richiede uno scorrimento laterale che sposta anche il titolo della giornata; due titoli diversi si leggono entrambi «F…».
- **Proposta:** Sotto md niente tabella: un elenco con due righe per titolo. Riga 1: logo, ticker intero, «prima dell'apertura» o «dopo la chiusura», a destra la sorpresa colorata. Riga 2 in grigio: «EPS 4,06 contro 3,93 · cap. 133,2B». Ordine per capitalizzazione, con un menu «Ordina per» solo oltre 12 righe. In ogni caso min-w-0 sull'aside dentro il foglio.
- **Correzione alla proposta (vale questa):** L'elenco a due righe va usato in tutto il foglio, cioè sotto lg (1024px) e non sotto md, altrimenti a 768 i ticker restano invisibili. min-w-0 sul figlio del foglio: ok come rete di sicurezza. Usare il valore con la sua valuta (formatEps), non la cifra nuda dell'esempio.
- **Già noto:** D-67 (in parte: la tabella da 620px); ancora vero oggi, e lo scorrimento dell'intero foglio è nuovo

#### calendario/H6 — Nell'agenda su telefono toccare un evento macro non fa niente

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/calendar/AgendaCalendario.tsx:84-86 (EventChip senza onClick); frontend/src/components/calendar/EventChip.tsx:225-231 (il pulsante macro conta sul clic che risale alla casella, che nell'agenda non esiste)
- **Misura:** Provato a 375px: tocco su «US CPI release», nessun foglio aperto (0 finestre di dialogo), indirizzo invariato. Accanto, una pastiglia di trimestrale invece porta alla scheda del titolo.
- **Che cosa comporta:** Un pulsante con bordo, colore e nome non risponde; si pensa a un blocco. L'unica via è l'intestazione della giornata, che non lo dice.
- **Proposta:** In AgendaCalendario passare onClick={() => onSelectDate(iso)} alle pastiglie macro: apre la giornata, da cui si va al dettaglio. In alternativa, se event.series_id c'è, farne un collegamento diretto a /macro/{series_id}. Portare anche l'altezza delle pastiglie da 26 a 36px sotto lg (oggi 26px con 6px di distanza). Test: tocco sul macro, il foglio si apre.
- **Correzione alla proposta (vale questa):** ok la prima strada: onClick che apre la giornata, solo per le pastiglie macro. Una trimestrale con lo stesso onClick navigherebbe e aprirebbe il foglio insieme.

### Fetta 5: Comandi compatti su telefono

Filtri dietro un pulsante col numero di quelli attivi.

#### calendario/H5 — Su telefono i comandi del calendario occupano tre quarti della prima schermata

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/pages/CalendarPage.tsx:331-398; frontend/src/components/calendar/FilterStrip.tsx:110-230; frontend/src/components/calendar/MonthNav.tsx:41-90
- **Misura:** A 375x812 il primo giorno comincia a y 602 e la barra in basso sta a circa 752: restano 150px di contenuto. Sopra ci sono schede (57px), mese, «Oggi» su una riga sua, filtri su quattro righe con «I miei titoli» da solo in fondo, conteggi su due righe, avviso su due righe.
- **Che cosa comporta:** A ogni apertura bisogna scorrere prima di leggere un evento, e il filtro più utile a un utente solo («I miei titoli») è l'ultimo.
- **Proposta:** Tre righe fisse, circa 150px in tutto. 1) freccia, mese in text-lg, freccia, «Oggi», e un commutatore compatto Mese/Settimana (SchedePagina dimensione compatta). 2) una riga: «I miei titoli» per primo, poi «Tutti · Trimestrali · Macro» e un pulsante «Importanza» che apre Alta/Media/Bassa. 3) una riga di testo «Dicembre: 45 trimestrali, 6 macro». L'avviso «Elenco non completo» va in fondo all'agenda, dove finiscono i dati, non sopra. Su desktop stesso ordine, tutto su una riga già da 1440.
- **Correzione alla proposta (vale questa):** Direzione giusta, un numero da correggere: gli eventi di dicembre sono 42 trimestrali e 6 macro. Le 46 a schermo contano anche il 30 novembre e tre giorni di gennaio, quindi il conteggio va ristretto al mese (D-65). La taglia compatta di SchedePagina esiste ma ha tasti da 36px: su touch vanno portati a 44. Spostando in fondo l'avviso di copertura, lasciare una parola in cima («macro fino al 23 dic»), perché dice che l'elenco è incompleto.
- **Già noto:** D-63 e D-65 (filtri senza gruppo, conteggio di sei settimane); ancora veri oggi

## Rischi

- Altri cambi recenti su `EventChip.tsx` (FA-216): rileggere il file prima di toccarlo.

## Criteri di accettazione

- Con un giorno aperto a 1440 e 1920 px ogni ticker è largo almeno 40 px.
- All'apertura la riga di oggi è nella prima schermata, a 375 e a 1440 px.
- Il foglio del giorno a 375 px non scorre di lato.
- Dal giorno scelto al suo dettaglio bastano due Tab.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Su telefono i giorni passati del mese sono chiusi in cima.** Scelta predefinita: sì.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **NKE: EPS uscito verde e sorpresa −0,9% rossa sulla stessa riga (0,37 contro 0,37 arrotondati).** Un solo criterio: colorare «Uscito» col segno di surprise_pct quando c'è. (frontend/src/components/calendar/day-detail/EarningsTable.tsx:317-329)
- **16 caselle del calendario sono pulsanti che contengono collegamenti, e i ticker non si raggiungono da tastiera.** Casella come div; pulsante vero sul numero del giorno con ::after a tutta casella, pastiglie sopra con z-10 e tabIndex 0. Nome accessibile con formatLongDate invece della data ISO. (frontend/src/components/calendar/DayCell.tsx:53-66, frontend/src/components/calendar/EventChip.tsx:50)
- **Importanza alta dei macro in rosa, uguale alla trimestrale sotto le stime nella stessa casella.** Macro in tinta neutra (slate) con i soli puntini a dire l'importanza; il rosa resta alla direzione. (frontend/src/lib/calendarMeta.ts:15,45,283)
- **Orario dei macro in UTC con l'invito a convertirlo da soli.** «14:30» in ora italiana, UTC nell'InfoHint (D-67, ancora vero). (frontend/src/components/calendar/day-detail/MacroRow.tsx:51-57)
- **Settimana senza eventi: cinque colonne vuote alte più di 550px, e il messaggio «Nessun evento» sotto lo schermo.** Con zero eventi min-h-[10rem] e messaggio sopra la griglia con «Prossimo: mer 6 gennaio, STZ e CAG». La testata di oggi è anche 8px più alta delle altre: h-10 per tutte. (frontend/src/components/calendar/WeekGrid.tsx:80; frontend/src/pages/CalendarPage.tsx:425-431)
- **Calendario desktop: bottoni dentro celle che sono bottoni, 16 nodi (E-10).** Cella come semplice contenitore, con il numero del giorno come unico bottone che apre la giornata. (frontend/src/components/calendar/DayCell.tsx:53-60)

## Piano a fette

- [ ] Fetta 1 — Il giorno aperto su PC: Ticker sempre leggibili nella griglia e nella tabella; una trimestrale ha un colore solo; il fuoco va al dettaglio; file: `frontend/src/components/calendar/day-detail/EarningsTable.tsx`, `frontend/src/pages/CalendarPage.tsx`, `frontend/src/components/calendar/EventChip.tsx`, `frontend/src/components/calendar/DayCell.tsx`, `frontend/src/components/calendar/MonthGrid.tsx`, `frontend/src/components/calendar/DayDetailPanel.tsx`; test: gate a 1440 con `page.route` su `/api/calendar`, trimestrali inventate e ticker lunghi (il seme non ne ha): prima asserisce almeno 7 righe nel giorno aperto, poi misura; vitest sul colore e sul fuoco; ~250 righe
- [ ] Fetta 2 — Si parte da oggi: La riga di oggi in vista, mese e frecce sempre visibili, «Oggi» attivo; su telefono il passato chiuso; file: `frontend/src/pages/CalendarPage.tsx`, `frontend/src/components/calendar/MonthNav.tsx`, `frontend/src/components/calendar/AgendaCalendario.tsx`; test: gate: rettangolo di oggi dentro la prima schermata; vitest con orologio finto a fine mese; ~220 righe
- [ ] Fetta 3 — La griglia del mese: Le caselle riempiono la riga, senza buchi bianchi né bordi spezzati; file: `frontend/src/components/calendar/MonthGrid.tsx`, `frontend/src/components/calendar/DayCell.tsx`; test: gate a 1440: caselle della stessa riga alte uguali; ~90 righe
- [ ] Fetta 4 — La giornata su telefono: Elenco a due righe per titolo sotto i 1024 px; un evento macro toccato si apre; file: `frontend/src/components/calendar/day-detail/EarningsTable.tsx`, `frontend/src/pages/CalendarPage.tsx`, `frontend/src/components/calendar/AgendaCalendario.tsx`, `frontend/src/components/calendar/EventChip.tsx`; test: gate mobile con le stesse trimestrali intercettate: righe presenti e nessuno scorrimento laterale nel foglio; vitest sul tocco dell'evento; ~300 righe
- [ ] Fetta 5 — Comandi compatti su telefono: Filtri dietro un pulsante col numero di quelli attivi; file: `frontend/src/pages/CalendarPage.tsx`, `frontend/src/components/calendar/FilterStrip.tsx`, `frontend/src/components/calendar/MonthNav.tsx`; test: gate mobile: il primo giorno comincia entro 350 px; ~180 righe
