# FA-247 — Tastiera, tocco e testo ingrandito

**Stato:** pronta, da costruire a fette · **Priorità:** P3 · **Area:** Accessibilità  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** accessibilita/X6, accessibilita/X7, accessibilita/X9, riconciliazione/R13, telefono/T13, accessibilita/X12

## Obiettivo

L'app si usa con la tastiera senza ricominciare dall'inizio, e col dito senza mancare i comandi.

## Cosa NON fa

- Non insegue i collegamenti dentro il testo: il limite vale per i comandi.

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

### Fetta 1: Il fuoco non si perde

Resta sul comando premuto e il suo riquadro è intero, anche nel grafico.

#### accessibilita/X6 — Il riquadro di focus e' tagliato proprio nei comandi del grafico

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/index.css (`:where(button, a,...):focus-visible`, `outline-offset: 2px`); frontend/src/components/stock/IndicatorToggles.tsx:178 (`overflow-hidden`); RangeSelector.tsx:58 (`overflow-x-auto`); components/AlertFilters.tsx:483 e components/stocks/StockFiltersCard.tsx:433, 477, 845, 862, 948, 1047, 1066 (`focus:outline-none` senza sostituto)
- **Misura:** Pixel che cambiano col focus rispetto all'anello intero: timeframe 24%, EMA/BB/RSI/MACD 12%, link del sito 12%, notizie 34%; campo «Forza minima» dei segnali 0%. In scuro valori uguali. Nella home 68 fermate su 536 hanno l'anello tagliato su almeno tre lati.
- **Che cosa comporta:** Chi usa il Tab sul grafico non sa quale indicatore sta per spegnere, e nel filtro Forza non vede dove sta scrivendo.
- **Proposta:** In `index.css`, dopo la regola globale: `:where([data-anello="dentro"]) :where(button, a):focus-visible { outline-offset: -2px }`. Mettere `data-anello="dentro"` sui contenitori che tagliano: pillole di IndicatorToggles, RangeSelector, lista delle notizie, liste della home (AnalystActionsCard, movers, confluenze). Provato: con -2px l'anello di «1h» e di «EMA 50» e' intero. Per i campi dentro un guscio con bordo, sul guscio: `focus-within:ring-2 focus-within:ring-ring`.
- **Secondo controllo (in parte):** Vero per i contenitori che tagliano: col focus su EMA 20 si vede solo una lineetta verticale sul lato destro, perche' IndicatorToggles.tsx:178 ha overflow-hidden e l'anello sta fuori di 2px. FALSO per i campi: «Forza minima» ha gia' focus-within:ring-1 sul guscio (AlertFilters.tsx, contenitore del campo): ombra di 1px quasi nera misurata e bordo piu' scuro visibile in la foto, non 0%. In StockFiltersCard hanno focus-within:ring-1 i gusci dei campi alle righe 433, 477, 845, 948, 1047 e 1066; il campo a 862 sembra il gemello di 845 nello stesso guscio.
- **Correzione alla proposta (vale questa):** Tenere solo l'anello interno (outline-offset -2px) sui contenitori che tagliano: pillole degli indicatori, RangeSelector, liste con scorrimento. Togliere la parte sui campi; al piu' portare ring-1 a ring-2 per uniformita'.
- **Già noto:** B-48 e B-38 in parte: la regola globale c'e', il taglio no

#### accessibilita/X7 — Premendo «Aggiorna» o «Comprimi» il focus si perde e il Tab riparte dall'inizio

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/stock/CardRefreshButton.tsx:20 (`disabled={busy}`); components/stock/StockScoreCard.tsx:662; components/dashboard/ScanHeaderButton.tsx:125; components/dashboard/ContoEtoroHero.tsx:374-384 e components/dashboard/SuiTuoiTitoliCard.tsx:205-231 (due alberi diversi fra chiuso e aperto)
- **Misura:** Provato con Invio: «Aggiorna news», «Ricarica score», «Invia digest», «Comprimi» del conto e «Comprimi» di «Sui tuoi titoli» lasciano `document.activeElement` sul body. Il pulsante si disabilita mentre lavora, oppure viene smontato e sostituito da «Espandi». Paginazioni, ordinamenti, dialogo del segnale e «Mostra altri» invece lo tengono.
- **Che cosa comporta:** Dopo ogni aggiornamento chi usa la tastiera perde il posto nella pagina e deve rifare il percorso. «Comprimi» seguito da «Espandi» non si puo' fare di fila.
- **Proposta:** Nei pulsanti di aggiornamento sostituire `disabled={busy}` con `aria-disabled={busy || undefined}`, `onClick={busy ? undefined : onClick}` e la classe `aria-disabled:opacity-50`, come fanno gia' SetupOutcomeList:170 e PositionsPage:161. Per i due «Comprimi»: un ref sul pulsante di ogni ramo e, dopo il cambio chiesto dall'utente, focus al gemello con `focus({ preventScroll: true })`. Dare i nomi «Comprimi il conto» e «Comprimi sui tuoi titoli» via `aria-label`.
- **Correzione alla proposta (vale questa):** ok. CardRefreshButton, StockScoreCard e ScanHeaderButton con aria-disabled come SetupOutcomeList.tsx:170. Con aria-disabled il clic resta attivo: la guardia su onClick e' necessaria, non facoltativa.

### Fetta 2: Meno fermate

Elenchi e correlazioni come un controllo solo, con le frecce dentro.

#### accessibilita/X9 — Troppe fermate del Tab: 536 nella home, 305 in Mercati, 231 nei Segnali

Impatto 2/5 · sforzo M

- **Dove:** frontend/src/components/dashboard/AnalystActionsCard.tsx:328-330 (tutte le righe nel DOM); components/markets/MatriceCorrelazioni.tsx:85-95 (un link per cella); components/AlertsTable.tsx:534-552 (riga, casella, link e archivia)
- **Misura:** Contate dopo «Salta al contenuto», a 1440px: home 536, mercati 305 (di cui 255 nella scheda delle correlazioni), fondi 303, segnali 231 (4 per riga), titolo 111. Nella home circa 245 fermate consecutive sono le righe di «Valutazioni analisti», quasi tutte fuori dalla vista della scheda.
- **Che cosa comporta:** Con la tastiera le ultime schede della home e il fondo della pagina Mercati sono di fatto irraggiungibili.
- **Proposta:** 1) AnalystActionsCard: rendere le prime 20 righe e un pulsante «Mostra altre 20» in fondo alla lista; alleggerisce anche la pagina. 2) Correlazioni: un solo `tabIndex={0}` nella matrice, `-1` sulle altre celle, frecce per muoversi e Invio per aprire: lo schema di frecce e' gia' in MonthGrid.tsx:71-93. 3) Segnali: `tabIndex={-1}` sul link del ticker (si apre anche dal dialogo) e sul pulsante archivia, col tasto `a` sulla riga a fuoco per archiviare: da 4 a 2 fermate per riga.
- **Secondo controllo (in parte):** Conteggi rifatti a 1440px: home 536, mercati 305 (255 nelle correlazioni), fondi 303, segnali 231, titolo 107 (non 111). La lista «Valutazioni analisti» ha 245 righe e 245 collegamenti, tutti nel DOM. «Irraggiungibili» e' eccessivo per l'unico utente, che usa anche mouse e dito; il vantaggio concreto e' il minor peso della home.
- **Correzione alla proposta (vale questa):** Fare solo il punto 1 (prime 20 righe e «Mostra altre 20»): sforzo S e alleggerisce la home. Il punto 2 e' facoltativo. Il punto 3 no: togliere dal Tab il link del titolo e l'archivia, e aggiungere un tasto «a» nascosto, scambia comandi visibili con una scorciatoia che nessuno scopre.

### Fetta 3: Comandi di 36 px

Una misura minima nei componenti comuni; i comandi piccoli guadagnano area senza crescere a schermo.

#### riconciliazione/R13 — Il criterio dei 44px su telefono non regge su nessuna pagina dell'app

Impatto 2/5 · sforzo M

- **Dove:** frontend/src/components/stock/PulsanteStrumenti.tsx:16 (`h-7`), frontend/src/components/stats/CalendarioRendimenti.tsx (celle `h-5`), frontend/src/components/ui/segmentato.tsx, link dei ticker nelle liste; rapporto senza soglia in frontend/e2e/a11y.spec.ts:259
- **Misura:** Criterio della fase 2: meno del 10% per rotta. Oggi a 375px: segnali 12 su 71 (17%), screener 13 su 69 (19%), home 280 su 535 (52%), titolo 67 su 85 (79%), fondi 193 su 239 (81%), salute 91 su 99 (92%), indice 172 su 180 (96%). Nell'indice 144 sono celle del calendario da 14x21px. Il conteggio comprende i link nel testo. FA-173 lo ha lasciato come rapporto «da congelare dopo due corse concordi»: non è mai diventato una soglia.
- **Che cosa comporta:** Timeframe, «Strumenti» e «Comprimi» si mancano col pollice; nel calendario dei rendimenti il tocco cade quasi sempre sul mese vicino.
- **Proposta:** Non inseguire il 10% sui link di testo. Contare solo i controlli (button, select, input) e portarli a 44px con la variante `pointer: coarse` già esistente: PulsanteStrumenti, Segmentato, timeframe, Comprimi, intestazioni. Calendario dei rendimenti su telefono: riga dell'anno intera toccabile, alta 44px, con i mesi elencati sotto. Poi congelare il conteggio per rotta come soglia che può solo scendere.
- **Secondo controllo (in parte):** Contando solo i controlli in main a 375 sotto 44px: home 37 su 37, titolo 31 su 31, indice 152 su 152, fondi 16 su 20, segnali 10 su 63, screener 11 su 11. Ma l'altezza ridotta è una scelta dell'utente: button-variants.ts dice «Erano 44px; ridotti a 36-40 su richiesta dell'utente (2026-11-22, da telefono: bottoni troppo alti)», commit c28a3fc8. Il criterio dei 44px è quindi superato. Restano piccoli davvero timeframe e «Comprimi» (26px), le intestazioni di Fondi (21px), i ricarica dei punteggi (23x23) e le celle del calendario (14x21).
- **Correzione alla proposta (vale questa):** Non tornare a 44px. Obiettivo 36px al tocco: timeframe, Comprimi, ricarica dei punteggi e intestazioni ordinabili (PulsanteStrumenti è già a 30, portarlo a 36). Calendario dei rendimenti: riga dell'anno toccabile alta circa 36px con i mesi elencati sotto. Riscrivere il criterio nel piano e congelare il conteggio sotto 24px e sotto 36px dopo due corse in CI.
- **Già noto:** E-19, A-44: chiuse in FA-173, il criterio non è mai stato raggiunto

### Fetta 4: Lo scorrimento laterale si vede

Un contenitore solo per le tabelle: prima colonna ferma, ombra sul lato che continua.

#### telefono/T13 — Le tabelle e le strisce che scorrono di lato non lo dicono: il prezzo sembra tagliato e basta

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/components/ui/table.tsx:9-16 (contenitore comune) e gli overflow-x-auto a mano, per esempio frontend/src/components/dashboard/PreferitiStrip.tsx e frontend/src/components/dashboard/RecentAlertsFeed.tsx
- **Misura:** A 375, larghezza visibile contro contenuto: home «Ultimi segnali» 322 su 455, Ampiezza 348 su 922 (6 colonne fuori), Segnali del titolo 314 su 590 (fuori Forza, Prezzo, P/L%, Piano), Mosse dei fondi 322 su 578, elenco dei fondi 322 su 717, Rendimenti dei settori 314 su 646, Sensibilita' dello Studio 314 su 420. Nessuna ha sfumatura o altro segno; su Android la barra compare solo mentre si scorre.
- **Che cosa comporta:** L'utente legge due colonne e non sa che la Forza o l'esito stanno due dita piu' a destra. Un prezzo troncato puo' essere letto per intero.
- **Proposta:** Un contenitore unico ScorreDiLato, usato anche da Table: sfumatura di 24px sul lato dove c'e' altro contenuto (mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent)), accesa e spenta da un listener di scroll passivo e da un ResizeObserver; prima colonna ferma con le classi gia' scritte, che tornano vive con T1. Nella home «Ultimi segnali» non deve scorrere affatto: sotto sm solo ticker, tipo e prezzo (togliere la colonna dell'orizzonte C/I, che sta gia' nel dettaglio), 322px bastano. Nei Segnali del titolo portare Forza prima di Orizzonte.
- **Correzione alla proposta (vale questa):** Sfumatura solo a destra: a sinistra scolorirebbe proprio la prima colonna ferma. In Ultimi segnali togliere la sola colonna C/I non basta: resta 417 su 322, perché dopo il prezzo ci sono anche P/L% (62px) e data (59px). Ticker, tipo e prezzo fanno 297px: il P/L% va messo sotto il prezzo e la data nel dettaglio. L'hook useScorreDiLato in table.tsx c'è già e si può estendere.
- **Già noto:** E-22 per la colonna ferma (dichiarata chiusa, non funziona: vedi T1); la segnalazione dello scorrimento e' nuova

### Fetta 5: Testo ingrandito

Il conto tiene «Comprimi» e i riquadri a 320 px; l'app segue la grandezza del testo del telefono.

#### accessibilita/X12 — Con testo piu' grande o schermo da 320px il conto perde «Comprimi» e i riquadri di destra; e l'app ignora la dimensione del testo scelta nel browser

Impatto 1/5 · sforzo M

- **Dove:** frontend/src/index.css (`html { font-size: 17px }` e i gradini 18, 19, 21px); frontend/src/components/dashboard/ContoEtoroHero.tsx:92-120 (testata del conto su una riga sola)
- **Misura:** Contenuto tagliato dalla scheda del conto: 42px a 320px di larghezza e 135px a 375px con corpo radice 24px: spariscono «Comprimi» e parte dei riquadri di destra. Con corpo 24px sborda anche la pagina: fondi +166px, mercati +54px, screener +25px. A 320px sbordano solo i fondi (+64px). Con zoom 200% su PC, nessuno sbordo su nove pagine. Il corpo radice e' in px, quindi l'impostazione «Dimensione carattere» del browser non ha effetto.
- **Che cosa comporta:** Chi alza il testo nel browser non vede cambiare niente; se cambiasse, il primo blocco della home perderebbe un comando e dei numeri.
- **Proposta:** Prima il conto: testata con `flex-wrap gap-y-1`, riquadri con `grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))]` e `min-w-0` sulla colonna. Poi i corpi radice in percentuale, a parita' di resa: 106.25% (17px), 112.5% (18), 118.75% (19), 131.25% (21). Nel gate mobile una prova a 320px sulla home: niente oltre il bordo della scheda del conto.
- **Secondo controllo (in parte):** Numeri rifatti. Conto: +42px a 320px (Comprimi da 250 a 332, bordo a 307), +51px a 375px con corpo 20, +135px con corpo 24; a 360 e 375px con il corpo di oggi «Comprimi» e' tutto dentro. Pagine: fondi +64 a 320px; a corpo 24 fondi +166, mercati +54, screener +25. Il corpo radice e' in px (index.css:100, 141, 146, 154), quindi la dimensione carattere del browser non agisce. Ma nessuna delle viste reali dell'utente e' a 320px, e il corpo 24 oggi non puo' capitare proprio perche' e' in px; lo zoom del browser funziona. Il danno e' ipotetico.
- **Correzione alla proposta (vale questa):** Conto: flex-wrap sulla riga di Intestazione (ContoEtoroHero.tsx:69-78), che pero' e' alta h-7 fissa: deve diventare min-h-7, altrimenti la seconda riga si sovrappone al saldo. Passare i corpi radice in percentuale solo dopo aver sistemato fondi, mercati e screener: farlo prima crea sbordi che oggi non esistono.

## Rischi

- Il limite entra nel gate solo quando è misurato a zero, con una linea di base.

## Criteri di accettazione

- Dalla ricerca al contenuto bastano due Tab; la lista delle valutazioni analisti dà al massimo 20 fermate più «Mostra altre 20».
- Dopo «Aggiorna» e «Comprimi» il fuoco resta sul comando.
- Ogni tabella che scorre di lato lo mostra e tiene ferma la prima colonna.
- A 320 px e col testo al 200% nessun comando sparisce.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **36 px come misura minima dei comandi su telefono**, invece dei 44 di novembre che nessuna pagina rispetta. Scelta predefinita: 36, con i 44 come obiettivo per le azioni principali.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Con movimento ridotto due scorrimenti restano animati.** `behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"`: il parametro JS vince sulla regola CSS. (frontend/src/pages/StockDetailPage.tsx:224; pages/PlatformHealthPage.tsx:114)
- **Login su telefono: slogan e «Bentornato» spingono «Accedi» a 619-671px, sotto la tastiera (D-88, ancora vero).** Sotto 900px nascondere slogan, «Area personale» e la nota finale: il bottone sale di circa 150px. (frontend/src/pages/LoginPage.tsx:86-103)
- **I pulsanti «Comprimi» sono alti 24px anche su telefono.** Area di tocco da 44px sotto lg con padding e margine negativo, senza cambiare l'aspetto. (frontend/src/lib/stileScheda.ts:28-29; frontend/src/components/dashboard/ContoEtoroHero.tsx (Saldo))
- **Pannelli che scorrono non raggiungibili da tastiera nella scheda titolo (4 a 1440, 2 a 375).** `tabIndex={0}`, `role="region"` e nome, come nelle altre tabelle (E-04). (frontend/src/components/stock/CompanyOverviewCard.tsx e le schede con `overflow-y-auto`)
- **I `<button>` scritti a mano sono risaliti da 91 a 116.** Il confronto è col 91 scritto in FA-174. Mettere il conteggio nel censimento della sorgente con tetto che può solo scendere. (frontend/src, 68 file (contati oggi con grep))
- **Aree che scorrono non raggiungibili da tastiera: quattro su AAPL a 1440 (profilo, valutazione, analisti, reazioni).** `tabIndex={0}`, `role="region"` e aria-label col nome della scheda. (CompanyOverviewCard.tsx, MicroDataCard.tsx, AnalystTargetCard.tsx, ConfrontiTitoloCard.tsx)

## Piano a fette

- [ ] Fetta 1 — Il fuoco non si perde: Resta sul comando premuto e il suo riquadro è intero, anche nel grafico; file: `frontend/src/index.css`, `frontend/src/components/stock/IndicatorToggles.tsx`, `frontend/src/components/stock/RangeSelector.tsx`, `frontend/src/components/AlertFilters.tsx`, `frontend/src/components/stocks/StockFiltersCard.tsx`, `frontend/src/components/stock/CardRefreshButton.tsx`, `frontend/src/components/stock/StockScoreCard.tsx` e altri 3 citati nei rilievi; test: vitest: `document.activeElement` dopo l'azione; gate: riquadro non tagliato; ~140 righe
- [ ] Fetta 2 — Meno fermate: Elenchi e correlazioni come un controllo solo, con le frecce dentro; file: `frontend/src/components/dashboard/AnalystActionsCard.tsx`, `frontend/src/components/markets/MatriceCorrelazioni.tsx`; test: vitest sulle fermate della lista analisti e della matrice; frecce, Inizio e Fine dentro la matrice; ~180 righe
- [ ] Fetta 3 — Comandi di 36 px: Una misura minima nei componenti comuni; i comandi piccoli guadagnano area senza crescere a schermo; file: `frontend/src/components/stock/PulsanteStrumenti.tsx`, `frontend/src/components/stats/CalendarioRendimenti.tsx`, `frontend/src/components/ui/segmentato.tsx`, `frontend/e2e/a11y.spec.ts`; test: gate mobile: i bersagli sotto i 36 px possono solo scendere; ~220 righe
- [ ] Fetta 4 — Lo scorrimento laterale si vede: Un contenitore solo per le tabelle: prima colonna ferma, ombra sul lato che continua; file: `frontend/src/components/ui/table.tsx`, `frontend/src/components/dashboard/PreferitiStrip.tsx`, `frontend/src/components/dashboard/RecentAlertsFeed.tsx`; test: vitest sull'ombra all'inizio, in mezzo e alla fine; gate mobile; ~220 righe
- [ ] Fetta 5 — Testo ingrandito: Il conto tiene «Comprimi» e i riquadri a 320 px; l'app segue la grandezza del testo del telefono; file: `frontend/src/index.css`, `frontend/src/components/dashboard/ContoEtoroHero.tsx`; test: gate a 320 px e con `font-size` della radice raddoppiato; ~120 righe
