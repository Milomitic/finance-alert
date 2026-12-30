# FA-240 — Superinvestor, fondi e pagina macro: dichiarare ciò che manca, mettere in testa ciò che è recente

**Stato:** pronta, da costruire a fette · **Priorità:** P2 · **Area:** Fondi e macro  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** calendario/H7, calendario/H12, calendario/H8, calendario/H10, calendario/H11, calendario/H13, calendario/H14

## Obiettivo

Quando un dato non c'è la pagina lo dice, e le mosse in evidenza sono quelle dell'ultimo trimestre.

## Cosa NON fa

- Non aggiunge fonti né fondi.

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

### Fetta 1: Uscite e doppioni

«Dato non disponibile» dove la fonte non lo dà; un cambio di codice non è una vendita e un acquisto.

#### calendario/H7 — Con «Superinvestor» la colonna Uscite dice «Nessuna nel trimestre», ma quel dato non esiste proprio

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/OperazioniFondiCard.tsx:202 (testo fisso «Nessuna nel trimestre.»); la spiegazione è già nel commento di frontend/src/pages/InstitutionalDetailPage.tsx:324-333 (i fondi Dataroma arrivano con zero uscite)
- **Misura:** Tutti gli 89 superinvestor vengono dalla fonte dataroma; i 23 fondi con fonte sec_13f sono solo istituzionali e hedge fund. La risposta per type=superinvestor e azione=sold_out è vuota su 78 fondi, e anche nell'aggregato le vendite dei superinvestor sono solo riduzioni, mai una chiusura.
- **Che cosa comporta:** Si legge che nel trimestre 78 gestori non hanno chiuso nessuna posizione: è una mancanza della fonte presentata come un fatto. Con «Tutti» le uscite sembrano complete e sono invece solo dei 23 fondi SEC.
- **Proposta:** Se tipo è superinvestor e la colonna è Uscite e l'elenco è vuoto: «La fonte dei superinvestor (Dataroma) non riporta le posizioni chiuse.» Con «Tutti» aggiungere accanto al titolo Uscite un InfoHint: «Solo fondi con deposito SEC: istituzionali e hedge fund». Meglio ancora un campo dell'API che dica quanti fondi del gruppo possono avere uscite, così il testo non dipende da un nome nel frontend.
- **Correzione alla proposta (vale questa):** Non attribuire la mancanza alla fonte: il commento nel codice parla dello scrape dell'app. Testo: «Per i superinvestor le posizioni chiuse non sono disponibili.» Con «Tutti»: «Solo dai fondi con deposito SEC» (nel trimestre sono 21 su 99, non 23). La stessa nota serve nella colonna «Venduto» di «Le mosse che contano». Meglio il campo dell'API, come detto.

#### calendario/H12 — La stessa società compare come posizione nuova e come uscita dello stesso fondo

Impatto 2/5 · sforzo M

- **Dove:** frontend/src/components/dashboard/OperazioniFondiCard.tsx:55-77 mostra ciò che arriva; la causa è nei dati di /api/institutionals/operazioni, dove le posizioni sono confrontate per CUSIP (servizio backend non letto, fuori dai vincoli del banco)
- **Misura:** Teva ha due codici nel trimestre: M8769Q102 fra le nuove (BlackRock +0,04, FMR +0,04) e 881624209 fra le uscite (BlackRock −0,03, FMR −0,04). A 1440 le due righe di BlackRock sono nella stessa schermata, 2,51B in entrata e 2,16B in uscita.
- **Che cosa comporta:** Un cambio di codice del titolo è mostrato come due operazioni miliardarie. Occupa 3 delle 48 righe del primo riquadro e toglie fiducia alle altre.
- **Proposta:** Lato server: quando nello stesso fondo e trimestre una nuova e un'uscita hanno lo stesso nome società normalizzato (spazi multipli, INC/LTD, maiuscole) e quantità simili, unirle in una sola variazione (aumento o riduzione della differenza) o scartarla se è minima. Non unire se i nomi differiscono: HON e HONA sono uno scorporo vero. Test sul caso Teva.
- **Correzione alla proposta (vale questa):** Direzione giusta, lato server. Il nome uguale non basta: due classi di azioni della stessa società possono avere lo stesso nome. Unire solo se nello stesso fondo e trimestre un codice sparisce, l'altro nasce e le quantità sono vicine; in alternativa una piccola tabella di codici equivalenti. Test su Teva e controprova su HON/HONA.

### Fetta 2: Le mosse recenti

Solo l'ultimo trimestre, con la data leggibile.

#### calendario/H8 — «Le mosse che contano» mette in testa acquisti di un anno fa, e la data che lo direbbe è tagliata

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/components/institutionals/SmartMoneyHighlights.tsx:113-119 (table min-w-[34rem] più larga della colonna), :188-190 (periodo predefinito «Ultima dichiarazione di ogni fondo»); frontend/src/pages/InstitutionalsPage.tsx:312 (trimestri = 0)
- **Misura:** Fra i 15 acquisti mostrati, 11 sono di Vanguard con data 31/12/25; il trimestre corrente è 30/09/26. A 1440 ogni tabella chiede 578px in 545, e la colonna si legge «Dat» e «31/». Su telefono le tre colonne Valore, Peso e Data sono fuori (322px visibili). A 2560 la data si vede.
- **Che cosa comporta:** Le prime righe della scheda sembrano la notizia del trimestre e sono di quattro trimestri fa; l'unico indizio non è leggibile su un portatile.
- **Proposta:** Predefinito «Ultimo trimestre disponibile» (trimestri = 1). Le righe di un trimestre più vecchio, quando si sceglie l'altra voce, portano accanto al fondo una pastiglia ambra «T4 2025». Colonne: togliere Azione per aumenti e riduzioni (il verso è già nel titolo della colonna; resta una pastiglia piena solo per «nuova» e «uscita»), così Titolo, Fondo, Valore, Peso, Trimestre stanno in 480px e min-w scende a 28rem. Su telefono due righe per mossa: ticker e valore sopra, fondo, peso e trimestre sotto. Prima controllare che cosa rende l'API con action_quarters=1: quella risposta non era registrata nel banco.
- **Secondo controllo (in parte):** Vero: 11 acquisti su 15 sono di Vanguard con data 31/12/25, e a 1440 la tabella chiede 578px in 545, con «Dat» e «31/» in foto. A 375 (322px visibili) Valore, Peso e Data sono fuori. Da correggere: sono tre trimestri prima del 30/09/26, non quattro; a 768 la data si vede intera (690 su 690), come a 2560. Vanguard è l'unico fondo fermo al 31/12/25, quindi la causa è un solo fondo fermo. Il parametro action_quarters esiste nell'API (da 1 a 4), ma la sua risposta non è registrata.
- **Correzione alla proposta (vale questa):** Predefinito «Ultimo trimestre disponibile», dopo aver letto che cosa rende action_quarters=1. In ogni caso, con l'altra voce, marcare in ambra le righe dei fondi fermi col trimestre («T4 2025»). A 1440 basta stringere: min-w 30rem e trimestre al posto della data. Togliere la colonna Azione va bene solo se resta visibile «nuova» o «uscita».
- **Già noto:** D-77 (in parte: grandezza della mossa nascosta); il resto è nuovo

### Fetta 3: L'elenco dei fondi

Venti righe e poi tutti; su telefono anche valore e variazione; filtro nell'indirizzo.

#### calendario/H10 — L'elenco dei fondi è il 67% della pagina, e su telefono mostra solo nome e gestore

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/pages/InstitutionalsPage.tsx:358-438 (tabella intera, 112 righe), :302-305 (ordine iniziale nullo, cioè alfabetico), :237 (valore grezzo dell'API nella colonna Tipo)
- **Misura:** A 1440 l'elenco è alto 4.427px su 6.649; su telefono 7.509 su 11.162. A 375px la tabella chiede 717px in 322: restano «Portfolio» su due o tre righe e «Manager», che in 40 casi circa è un trattino; valore, posizioni e trimestre sono fuori. L'ordine è alfabetico: AKO, AQR, Abrams.
- **Che cosa comporta:** Metà dello scorrimento della pagina è una rubrica. Su telefono occupa nove schermate senza dare un numero su cui scegliere un fondo.
- **Proposta:** Ordine iniziale per valore decrescente, con la freccia visibile. Mostrare 20 righe e «Mostra tutti i 112»; con la ricerca o un ordinamento attivi, tutte. Sotto sm righe da 52px: sopra nome (una riga, truncate) e valore; sotto gestore se c'è, numero di posizioni, trimestre, e «ferma» in ambra se vecchia. Tipo con le etichette di TIPI_FONDO («Superinvestor», «Istituzionale», «Hedge fund») e solo nella scheda «Tutti». La pagina scende a circa 3.000px su desktop e 4.500 su telefono.
- **Correzione alla proposta (vale questa):** ok. Le stime tornano: con 20 righe circa 3.100px su desktop e 4.900 su telefono. Ordinando per valore il primo posto può toccare a un fondo fermo: tenere la pastiglia accanto al trimestre e scriverla «ferma» invece di «stale».
- **Già noto:** D-72 (ricerca e ordinamento fatti, le righe a schede su telefono no) e D-73 (tipo grezzo, ancora vero)

#### calendario/H11 — Aperto un fondo e tornati indietro, il filtro è perso

Impatto 3/5 · sforzo S · stesso difetto: percorsi/P14

- **Dove:** frontend/src/pages/InstitutionalsPage.tsx:298-312 (tipo, ordinamento, ricerca e periodo in useState); frontend/src/pages/InstitutionalDetailPage.tsx:274-280 (ritorno fisso a /institutionals)
- **Misura:** Provato a 1440: scelto «Superinvestor» (l'indirizzo resta /institutionals), aperto un fondo, tasto Indietro: attiva di nuovo «Tutti». Lo stesso vale per il testo cercato, che è solo in memoria.
- **Che cosa comporta:** Guardare tre superinvestor di fila vuol dire riscegliere la scheda tre volte. Il predefinito «Tutti» è dominato da FMR, BlackRock e State Street, quindi la differenza pesa: con «Superinvestor» compaiono Lone Pine, Pershing Square, Berkshire.
- **Proposta:** Tipo, ricerca, ordinamento e periodo nei parametri dell'indirizzo (?tipo=superinvestor&q=&ordina=valore), scritti con replace come già fa il Calendario. «← Tutti i portafogli» usa l'indirizzo da cui si è arrivati passato in state, con /institutionals come ripiego. In più ricordare l'ultimo tipo scelto in localStorage, così la pagina si riapre su quello; il predefinito della prima volta resta «Tutti», come chiesto.
- **Correzione alla proposta (vale questa):** Parametri nell'indirizzo scritti con replace: ok, bastano da soli. Il ritorno «Tutti i portafogli» con l'indirizzo in state: ok. Lasciare fuori localStorage: aggiunge una seconda fonte che può contraddire l'indirizzo.

### Fetta 4: La pagina macro

Grafico per primo, metadati in fondo; su telefono «Uscito» e «Previsto» si leggono.

#### calendario/H13 — Nella pagina macro il grafico arriva dopo una scheda quasi vuota e i metadati

Impatto 2/5 · sforzo M

- **Dove:** frontend/src/pages/MacroDetailPage.tsx:376-418 (descrizione e metadati), :420-423 (numeri), :426-506 (grafico), :183 (max-w-6xl p-6 dentro il padding del guscio), :209 (titolo troncato)
- **Misura:** Il grafico comincia a 1.182px a 1440 e a 2.125 su telefono, cioè alla terza schermata. Prima c'è «Cos'è questo indicatore», 240px di altezza per cinque parole in inglese («Consumer Price Index All Urban Consumers»). Su telefono il doppio margine lascia 299px alle schede su 375 e il titolo si legge «US CPI …» (94px su 137). «US CPI» su cinque anni ha dati solo da maggio 2023.
- **Che cosa comporta:** Chi apre l'indicatore dal calendario vuole vedere se l'inflazione sale o scende: deve superare testo che conosce già.
- **Proposta:** Ordine: titolo, striscia Previsto/Uscito/Precedente, grafico, numeri e correlazioni, tabella, e in fondo una scheda sola «Informazioni» con descrizione in italiano, fonte e codice FRED su tre righe. Da 1440 grafico (2/3) e numeri (1/3, due colonne di tessere) affiancati. Togliere p-6 dal contenitore. Su telefono Previsto, Uscito e Precedente su tre colonne in una riga (text-xl), e il ritorno «← Calendario» sopra il titolo, che così sta intero. Il grafico arriva a circa 380px su entrambi.
- **Secondo controllo (in parte):** Il grafico comincia a 1.182px a 1440 e a 2.125 su telefono, e l'h1 su telefono è 94px su 137: vero. Ma l'ostacolo maggiore non è quello del titolo: fra i metadati e il grafico c'è «Numeri e correlazioni», alta 434px su desktop e 916 su telefono. «Cos'è questo indicatore» è alta 240px solo su desktop, perché si allunga quanto i metadati accanto; su telefono è 152. Lo storico parte da maggio 2023, 43 rilasci. La pagina ha avuto 8 aperture in 60 giorni.
- **Correzione alla proposta (vale questa):** Ordine proposto ok; conta soprattutto portare il grafico sopra «Numeri e correlazioni». L'arrivo a 380px è ottimista: su desktop la striscia dei numeri finisce verso 400, quindi circa 430-450; su telefono dipende da quanto si stringe la striscia. La descrizione inglese arriva dall'API: tradurla è un lavoro sui dati, non solo di pagina.
- **Già noto:** D-70 (padding doppio, metadati; ancora vero), l'ordine è nuovo

#### calendario/H14 — Su telefono la tabella macro nasconde proprio «Uscito / Previsto» e spreca 97px a riga

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/pages/MacroDetailPage.tsx:513-531 e :556-569
- **Misura:** A 375px la tabella chiede 483px in 297: «Sull'anno» è tagliata a un segno «+» e la colonna Uscito/Previsto è tutta fuori. Ogni riga è alta 97px perché quella colonna invisibile ha tre righe di testo; 43 righe fanno 4.202px su 6.853 della pagina.
- **Che cosa comporta:** Si scorrono cinque schermate di date con grandi vuoti e senza il confronto con le attese, che è il motivo della tabella.
- **Proposta:** Sotto sm due righe per rilascio, 52px: sopra «Nov 2026» e a destra uscito in grassetto colorato con «prev. −0,1%»; sotto in grigio «sull'anno +3,7% (prev. +3,7%)». Mostrare 12 rilasci e «Mostra tutti i 43», anche su desktop, dove la tabella è alta 3.479px. Unire «Periodo osservato» e «Periodo», che dicono la stessa cosa («1 nov 26» e «Nov»).
- **Correzione alla proposta (vale questa):** ok le due righe per rilascio e «Mostra tutti». Unire «Periodo osservato» e «Periodo» usando l'etichetta adatta alla frequenza: «Nov 2026» va bene per i mensili, non per una serie settimanale o trimestrale.
- **Già noto:** D-69b: segnata chiusa con FA-176, ma il problema è ancora vero oggi (la colonna c'è, ma fuori dallo schermo)

## Rischi

- Un cambio di codice del titolo (CUSIP) somiglia a una vendita più un acquisto: riconoscerlo solo con lo stesso nome e quantità compatibili.

## Criteri di accettazione

- Per i superinvestor la colonna Uscite dice che il dato non c'è.
- Nessuna mossa in evidenza è più vecchia dell'ultimo trimestre depositato.
- Tornando da un fondo il filtro è quello di prima.
- Nella pagina macro il grafico comincia nella prima schermata a 1440 px.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **«Le mosse che contano» solo sull'ultimo trimestre depositato**, con la data scritta. Scelta predefinita: sì.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Campo di ricerca dei fondi alto 24px con testo da 12, accanto a schede alte 55.** Qui un campo vero: h-10, text-sm, sm:w-72. TableSearchInput resta per le intestazioni di tabella. (frontend/src/pages/InstitutionalsPage.tsx:472-478; frontend/src/components/ui/table-search-input.tsx:47-55)
- **«5A» e «MAX» danno lo stesso grafico: la storia parte da maggio 2023.** Mostrare solo gli intervalli più corti della storia disponibile, più «Tutto (da mag 2023)». (frontend/src/pages/MacroDetailPage.tsx:449-465)
- **Barre macro verdi, rosse e grigie senza legenda a schermo.** Una riga sotto il titolo: «Verde: sopra la stima. Rosso: sotto. Grigio: in linea o senza stima». (frontend/src/pages/MacroDetailPage.tsx:474-503)
- **Dettaglio fondo: fra il nome e la barra del peso ci sono circa 650px vuoti a 1440.** Nella pagina del fondo nome a 16rem e barra che prende lo spazio libero; oppure affiancare composizione e tabella da 1440. (frontend/src/components/dashboard/AllocationBars.tsx (costante ROW, barra fissa 7rem))
- **Stessa azione con due vocabolari: «aumento/riduzione» nell'elenco, «Add/Reduce/Sold out» nel dettaglio, dove la riduzione è ambra.** Riusare AZIONE_LABEL di lib/smartMoney e le stesse tinte; «Partecipazioni», «Azioni», «Variaz. trim.» al posto di Holdings, Shares, Q/Q (D-73, ancora vero). (frontend/src/pages/InstitutionalDetailPage.tsx:62-101)
- **Fondo: tendina del periodo senza etichetta per gli assistivi e tagliata su telefono «2026-09-30 (l».** aria-label «Trimestre» e voci «T3 2026 · ultimo». Su telefono la tabella chiede 675px in 322: tenere ticker, peso, valore e variazione su due righe. (frontend/src/pages/InstitutionalDetailPage.tsx:371-392)
- **Nella scheda del fondo restano nomi grezzi non cliccabili («CUSIP:846…»).** Mostrare il nome dichiarato dal fondo con «fuori catalogo» in grigio. (frontend/src/pages/InstitutionalDetailPage.tsx)
- **Elenco dei 112 fondi alto 7.509px su telefono, con nomi su quattro righe e metà della larghezza a un trattino.** Sotto `sm`: nome intero in una riga, sotto «manager · N posizioni · valore»; prime 20 e «Mostra tutti (112)». Tipo tradotto, non `hedge_fund`. (frontend/src/pages/InstitutionalsPage.tsx:370-445)
- **Nei grafici macro in scuro le barre neutre sono più accese di quelle che contano.** In scuro barre neutre #475569, così rosa e verde tornano davanti. (pagina macro, «Storico osservazioni»: neutre #94a3b8 a 6,79:1, rosa a 3,71:1)

## Piano a fette

- [ ] Fetta 1 — Uscite e doppioni: «Dato non disponibile» dove la fonte non lo dà; un cambio di codice non è una vendita e un acquisto; file: `frontend/src/components/dashboard/OperazioniFondiCard.tsx`, `frontend/src/pages/InstitutionalDetailPage.tsx`; test: pytest sul riconoscimento, coi casi che non devono unirsi; vitest sul testo; ~220 righe
- [ ] Fetta 2 — Le mosse recenti: Solo l'ultimo trimestre, con la data leggibile; file: `frontend/src/components/institutionals/SmartMoneyHighlights.tsx`, `frontend/src/pages/InstitutionalsPage.tsx`; test: pytest con depositi di trimestri diversi; vitest sulla data intera; ~180 righe
- [ ] Fetta 3 — L'elenco dei fondi: Venti righe e poi tutti; su telefono anche valore e variazione; filtro nell'indirizzo; file: `frontend/src/pages/InstitutionalsPage.tsx`, `frontend/src/pages/InstitutionalDetailPage.tsx`; test: vitest: tetto, filtro dopo il ritorno; gate mobile; ~220 righe
- [ ] Fetta 4 — La pagina macro: Grafico per primo, metadati in fondo; su telefono «Uscito» e «Previsto» si leggono; file: `frontend/src/pages/MacroDetailPage.tsx`; test: gate a 1440 e 375 con `page.route` su `/api/calendar/macro` e dati inventati (il seme non ha osservazioni): grafico e colonne esistono, poi si misurano; ~200 righe
