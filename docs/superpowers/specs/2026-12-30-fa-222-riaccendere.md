# FA-222 — Riaccendere ciò che è spento: notizie, testata, elenchi senza fine, comandi muti

**Stato:** pronta, da costruire a fette · **Priorità:** P1 · **Area:** Frontend  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** guscio/G2, telefono/T2, telefono/T3, riconciliazione/R1, riconciliazione/R8, home/H9, accessibilita/X3, riconciliazione/R4, home/H4, mercati/ME1, guscio/G1, stati/ST4

## Obiettivo

Dodici cose che l'app dichiara di fare e non fa, quasi tutte su telefono. Sono correzioni piccole e indipendenti: è la voce con la resa più alta.

## Cosa NON fa

- Non cambia l'ordine delle sezioni della home né l'aspetto delle schede.
- Non accorcia le pagine oltre il tetto agli elenchi: il resto è in FA-232 e FA-242.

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

### Fetta 1: La testata esce scorrendo

La variante `coarse` esce da `screens` ed entra nei plugin con `addVariant`: con una voce non semplice fra gli `screens`, Tailwind 3 smette di generare ogni `max-*`. Via il fuoco automatico dal bottone del menu, che da solo tiene ferma la testata.

#### guscio/G2 — La testata che esce scorrendo, chiesta dall'utente, non è mai uscita: le classi «max-…» non entrano nel CSS

Impatto 4/5 · sforzo S · stesso difetto: accessibilita/X1, telefono/T1

- **Dove:** frontend/tailwind.config.js:28 (`'coarse': { raw: … }` dentro `screens`); frontend/src/components/Layout.tsx:458 (`max-lg:-mt-14`)
- **Misura:** Il log di build dice: «The min-* and max-* variants are not supported with a screens configuration containing objects». Nel CSS della build di HEAD `max-lg` e `max-sm` compaiono 0 volte. Dopo 700px di scorrimento su telefono la testata resta a y=0 e <main> resta alto 693px, anche se la classe è applicata. `coarse` è del 17/11 (7abdf354), la testata del 22/11 (688d1225): non ha mai funzionato. Ho ricompilato il CSS in una cartella mia con `coarse` come variante: 2 classi max-lg e 8 max-sm, testata a -59,5px, <main> a 753px.
- **Che cosa comporta:** Su telefono la testata occupa sempre 60px su 812, in ogni pagina e a ogni scorrimento. Lo stesso guasto spegne tutte le altre classi max-*: la colonna fissa in AlertsTable.tsx:60, PositionsPage.tsx:42 e FundamentalsCard.tsx:57-64, le colonne di EtfHoldingsCard.tsx:38 e un elemento da nascondere in SuiTuoiTitoliCard.tsx:101.
- **Proposta:** In tailwind.config.js togliere `coarse` da `screens` e registrarlo come variante: `plugin(({ addVariant }) => addVariant('coarse', '@media (pointer: coarse)'))`. Le classi `coarse:` restano identiche (4 regole prima e dopo). Riguardare a 375px le tabelle che si riaccendono. Due presidi: un test che compila Tailwind e pretende `max-lg` nel risultato, e nel gate mobile «dopo 700px di scorrimento la testata ha bottom <= 0». Va fatto insieme a G3, che da solo la terrebbe ferma.
- **Correzione alla proposta (vale questa):** ok. Precisazioni: EtfHoldingsCard usa `min-[1900px]`, quindi lì l'effetto è sul monitor grande, non sul telefono. In SuiTuoiTitoliCard.tsx:101-105 oggi, con più di 5 voci, su telefono si vedrebbero tutte le righe e insieme la scritta «+N altre» (letto dal codice: nel banco nessuna lista supera 5). Il test sul CSS compilato deve pretendere anche `min-[1900px]`. Il gate deve scorrere <main>, non la finestra.
- **Già noto:** no (la testata a scomparsa risulta fatta dal 2026-11-22)

#### telefono/T2 — All'apertura il fuoco finisce sul bottone del menu: si vede un riquadro nero, e la testata resta bloccata

Impatto 3/5 · sforzo S · stesso difetto: accessibilita/X4, guscio/G3

- **Dove:** frontend/src/components/Layout.tsx:275-281 (l'effetto a menu chiuso gira anche al primo montaggio e mette a fuoco mobileMenuTriggerRef) e :458 (focus-within:!mt-0)
- **Misura:** Su home, titolo e segnali, appena caricate, document.activeElement e' «Apri menu»; il bordo nero intorno al menu si vede nella prima schermata di quasi tutte le foto telefono. Col CSS di T1 corretto: dopo lo scorrimento la testata resta a 0; tolto il fuoco esce a -59. Aprendo e chiudendo il menu dalla testata il fuoco torna li' e la testata resta di nuovo ferma dopo due scorrimenti.
- **Che cosa comporta:** Sembra che il menu sia selezionato. Una volta corretto T1, la testata non uscirebbe comunque alla prima pagina aperta ne' dopo aver usato il menu.
- **Proposta:** Nell'effetto saltare il primo montaggio: se mobileNavOpen e' falso e previouslyFocusedRef.current e' nullo, uscire senza chiamare focus(). Restituire il fuoco solo dopo un'apertura vera, con focus({ preventScroll: true }). In Layout.tsx:458 sostituire focus-within:!mt-0 con has-[input:focus]:!mt-0: la testata deve restare solo mentre si scrive nella ricerca. Test: al montaggio document.activeElement e' body.
- **Correzione alla proposta (vale questa):** Saltare il primo montaggio: giusto. Al posto di has-[input:focus] usare has-[:focus-visible]:!mt-0: provato, dopo il menu chiuso col dito la testata esce (-59,5), e chi naviga da tastiera non si ritrova il fuoco su un bottone fuori schermo. Un campo di testo a fuoco è sempre :focus-visible, quindi la ricerca resta coperta. Oggi, senza T1, l'effetto è solo il riquadro.

### Fetta 2: Le notizie si vedono sotto i 1024 px

La posizione assoluta di NewsCard vale solo da `lg`.

#### telefono/T3 — Nella scheda di un titolo le notizie non si vedono su telefono e tablet: la scheda e' alta 2 pixel

Impatto 5/5 · sforzo S

- **Dove:** frontend/src/components/stock/NewsCard.tsx:137-138 (relative h-full con dentro Card absolute inset-0) e frontend/src/pages/StockDetailPage.tsx, contenitore «lg:h-full lg:min-h-0» intorno a NewsCard
- **Misura:** Altezza misurata della scheda News: 2px a 375 (AAPL), 2px a 430 (RACE.MI), 2px a 768 (AAPL), con 10 notizie caricate dentro; a 1440 e' 520px. Nella foto al suo posto c'e' una riga grigia fra Valuation e Analyst. Rendendo la Card relativa la scheda diventa 909px e le 10 notizie si leggono. L'altezza fissa sotto lg e' stata tolta il 7/9 (39360bb9), proprio per non tagliare i contenuti: questa e' l'unica scheda che ne viveva.
- **Che cosa comporta:** Nella pagina piu' aperta dell'app chi la guarda dal telefono non ha le notizie del titolo e niente gli dice che mancano.
- **Proposta:** In NewsCard: contenitore «relative lg:h-full», Card «overflow-hidden flex flex-col lg:absolute lg:inset-0», CardContent «p-4 flex flex-col min-h-0 lg:h-full». Il comportamento da lg in su, che CLAUDE.md chiede di non disfare, resta identico. Sotto lg mostrare le prime 5 notizie e un bottone «Mostra le altre 5». Nel gate Playwright mobile: ogni [data-card] di /stocks/AAPL alta almeno 60px.
- **Correzione alla proposta (vale questa):** ok. Il ramo da lg in su resta identico, quindi la regola di frontend/CLAUDE.md è rispettata. Aggiornare anche il commento in StockDetailPage sull'altezza mobile. Il controllo «ogni scheda alta almeno 60px» va scritto in modo che il seme e2e abbia notizie, altrimenti non prova niente.

### Fetta 3: Un tetto agli elenchi lunghi

Un componente solo, 8 voci su telefono e 12 su PC, poi «Mostra altre 20», col totale sempre scritto. Lo usano Valutazioni analisti e le aziende del dettaglio settore.

#### riconciliazione/R1 — Su telefono la home è lunga 37 schermate: «Valutazioni analisti» stende 245 righe e da sola occupa il 60% della pagina

Impatto 5/5 · sforzo S · stesso difetto: prestazioni/PR1, home/H2, percorsi/P4, telefono/T4

- **Dove:** frontend/src/pages/HomePage.tsx:~512 (`lg:h-[420px] dense-3:h-full`, nessuna altezza sotto lg) e frontend/src/components/dashboard/AnalystActionsCard.tsx:329-333 (rende tutte le righe). Il numero di righe nasce in backend/app/api/dashboard.py:~104 (`limit=10_000` per i titoli seguiti, commit 13ebab7f del 2026-09-29)
- **Misura:** Altezza misurata oggi: 25.957px a 375 e 20.966px a 768, contro 4.477px a 1440. La scheda analisti va da y 9.319 ed è alta 15.561px (14.536 a 768). I suoi 5.190 nodi sono il 58% degli 8.934 della pagina. Il 23/12 la home misurava 7.356px a 375 (analisi del 23/12, FP3). Tenendo 8 righe la pagina scende a 10.974px a 375 e a 6.958px a 768.
- **Che cosa comporta:** Chi scorre la home da telefono attraversa 22 schermate di cambi di rating prima di arrivare a «Top picks superinvestor» e «Operazioni dei fondi», che di fatto non si raggiungono. La lista cresce con ogni preferito aggiunto.
- **Proposta:** In AnalystActionsCard, sotto `lg` (useMediaQuery, non `hidden`), rendere `items.slice(0, 8)` e in fondo un bottone a tutta larghezza alto 44px «Mostra tutte (245)», che aggiunge 20 righe per tocco. Da `lg` in su resta lo scorrimento interno di oggi. Aggiungere al gate mobile un tetto d'altezza per rotta, con almeno 60 azioni di analisti nel seme: il seme corto non ha visto questa crescita.
- **Secondo controllo (in parte):** Rimisurato: 25.957px a 375 e 20.966 a 768; scheda a y 9.379, alta 15.561, con 245 righe e 5.206 nodi su 9.016. Con 8 righe la pagina scende a 10.975 e 6.959. Il difetto è vero. Non regge invece il «peggiorata»: i 7.356px del 23/12 erano presi in locale con dati di prova (lo dice analisi del 23/12:26). Inoltre il limite 10_000 è del 29/09 (13ebab7f), quindi precede quella misura: la crescita nel tempo non è dimostrata. Riga giusta: frontend/src/pages/HomePage.tsx:486, non ~512.
- **Correzione alla proposta (vale questa):** Sotto `lg` prime 8 righe, poi «Mostra altre 20 (245 in tutto)». Usare il Button standard `size="sm"` a tutta larghezza (36-40px al tocco), non 44px: l'utente ha chiesto bottoni più bassi il 22/11 (button-variants.ts). Conviene limitare le righe rese anche su desktop, dove i 5.206 nodi restano dentro un riquadro da 420px. Il tetto d'altezza nel gate va bene solo con un seme lungo.
- **Già noto:** A-26 (pagina lunga su telefono), dichiarata chiusa con FA-172: oggi è peggiorata. La causa è nuova.

#### riconciliazione/R8 — Il dettaglio di un settore su telefono è lungo 9.423px, quasi il doppio del limite con cui la fase 0 è stata chiusa

Impatto 2/5 · sforzo S · stesso difetto: screener/H14

- **Dove:** frontend/src/components/sectors/SectorDetailTables.tsx:275 (`AZIENDE_MOSTRATE_PRIMA = 20`) e :350 (MetricCardList con dieci misure per azienda)
- **Misura:** Criterio: sotto 5.000px a 375. Oggi 9.423px, 13,6 schermate. «Tutte le aziende» ne prende 4.647: 20 schede da 215px, tre e mezza per schermata. Le altre sezioni sommano da sole circa 4.780px, quindi il criterio non è raggiungibile toccando solo l'elenco. Non ho trovato un commit che l'abbia peggiorato: con 20 schede da 215px il limite non poteva essere rispettato.
- **Che cosa comporta:** Per confrontare le aziende si vedono tre titoli per volta. La pagina ha però solo 9 aperture in 60 giorni.
- **Proposta:** Sotto `sm` 8 aziende e «Mostra altre 20»; scheda ridotta a due righe: logo, ticker, nome e punteggio; poi 1 mese, 1 anno, P/E, capitalizzazione. Il resto al tocco sul titolo. Risultato stimato circa 5.600px. Riscrivere il criterio a 6.000px e metterlo nel gate, oppure unire le due schede di distribuzione in fondo per arrivare a 5.000.
- **Correzione alla proposta (vale questa):** Basta portare a 8 le aziende sotto `sm`, con «Mostra altre 20». Le schede ridotte a due righe sono facoltative: tolgono sei misure da una pagina poco usata. Il criterio a 6.000px è una stima, da fissare dopo la misura.
- **Già noto:** A-38, chiusa in FA-171: il criterio non regge

### Fetta 4: A pagina ferma niente si muove

I pallini «dal vivo» restano fermi, tranne quello della sessione. Il nastro si ferma quando esce dalla vista; dove `IntersectionObserver` o `ResizeObserver` non esistono (jsdom) scorre come oggi, altrimenti `a11yHomeCalendario.axe.test.tsx` si rompe.

#### home/H9 — A pagina ferma la home consuma processore senza sosta per 45 pallini che pulsano

Impatto 4/5 · sforzo S · stesso difetto: prestazioni/PR4

- **Dove:** animate-ping in frontend/src/components/dashboard/MarketTickerTape.tsx:172, TopMoversCard.tsx:213, LiveVolumeMoversCard.tsx:214, MarketStateBadge.tsx:66 e 85, MarketPulseJumbotron.tsx:731; scorrimento del nastro in MarketTickerTape.tsx:42-97
- **Misura:** Telefono simulato (CPU 4x), 6 secondi fermi: 61-65% del thread principale e 361 ricalcoli di stile. Spegnendo solo animate-ping: 17-19% e zero ricalcoli, in due prove concordi. Togliendo anche il nastro: 5%. Le animazioni attive sono 45, tutte «ping», 31 delle quali nel nastro. Nella tabella delle misure, a macchina scarica, la home ferma sta al 51% contro il 2% della scheda titolo.
- **Che cosa comporta:** Telefono caldo, batteria consumata e scorrimento meno fluido per tutto il tempo in cui la home resta aperta; su PC un processo sempre attivo.
- **Proposta:** Pallino fermo ovunque (basta il colore) e una sola pulsazione per pagina, quella accanto a «Wall Street aperta». Il segno che i dati arrivano lo dà già il lampeggio del valore. Nastro: fermare requestAnimationFrame quando è fuori schermo (IntersectionObserver) o la scheda è nascosta, e leggere scrollWidth solo al ridimensionamento. Controllo: a home ferma i ricalcoli di stile in 6 s devono essere quasi zero.
- **Correzione alla proposta (vale questa):** Ok pallini fermi e una sola pulsazione. Per il nastro basta IntersectionObserver: con la scheda nascosta il browser sospende già requestAnimationFrame, quindi quella parte è superflua. scrollWidth va riletto anche quando cambiano le voci (arrivo dei dati), quindi ResizeObserver sul contenuto e non solo sul ridimensionamento della finestra.
- **Già noto:** B-58, E-12 ed E-33 ne parlano per colore, movimento e nastro, ancora vere; il costo misurato e la causa principale (i pallini, non il nastro) sono nuovi

### Fetta 5: Colonne e importi persi su telefono

«Surp» raggiungibile nei Fondamentali, importi dei fondi interi, «Sui tuoi titoli» senza righe a metà né «+3 altre» quando non ce ne sono.

#### accessibilita/X3 — Fondamentali su telefono: la colonna «Surp» e' tagliata e non c'e' modo di raggiungerla

Impatto 4/5 · sforzo S · stesso difetto: telefono/H1

- **Dove:** frontend/src/components/stock/FundamentalsCard.tsx:286 e :497 (`overflow-y-auto` senza asse orizzontale), frontend/src/index.css (regola `[data-card].overflow-y-auto { overflow-y: visible }` sotto 1024px)
- **Misura:** A 375px, AAPL, Trimestrale: la scheda finisce a x=362, «EST EPS» va da 306 a 365 e «SURP» da 365 a 444, tutta fuori. In Annuale restano fuori «EST EPS» (366-425) e «SURP» (425-497). A 430px in Trimestrale «SURP» e' tagliata (365-444 contro 417). Lo stesso su RACE.MI. La tabella e' larga 418px in un riquadro da 326; il riquadro ha `overflow: visible` e la scheda, che ha `overflow: hidden`, taglia senza barra ne' sfumatura.
- **Che cosa comporta:** Sulla pagina piu' aperta dell'app, da telefono, la sorpresa sugli utili non si puo' leggere, e niente dice che manca una colonna.
- **Proposta:** Aggiungere `overflow-x-auto` ai due contenitori (righe 286 e 497): `mt-2 flex-1 min-h-0 overflow-x-auto overflow-y-auto pr-1 -mr-1`, con `tabIndex={0}`, `role="region"` e `aria-label="Conti trimestrali, scorre di lato"` quando la tabella e' piu' larga, come fa gia' `ui/table.tsx`. Con X1 corretto la colonna della data resta ferma, come era nelle intenzioni. Nel gate mobile: nessuna cella di intestazione oltre il bordo di una scheda che non scorre.
- **Correzione alla proposta (vale questa):** ok. Serve scriverlo esplicito solo sotto lg, dove index.css:353 mette overflow-y visible; da lg in su l'asse orizzontale e' gia' auto (517px in 342 a 1440, scorre). tabIndex, role e aria-label valgono quindi anche su desktop.
- **Già noto:** no; bf09f4c1 del 22/09 la dichiarava leggibile su telefono

#### riconciliazione/R4 — Superinvestor su telefono: gli importi perdono la B o la T finale, quindi «$1,41» sta per 1.410 miliardi, e in metà delle righe manca il nome del fondo

Impatto 4/5 · sforzo S · stesso difetto: calendario/H9

- **Dove:** frontend/src/components/dashboard/OperazioniFondiCard.tsx:62 (`max-w-[8rem]`), :75-79 (nome `shrink-0`), :80-86 (fondo `flex-1 min-w-0` che va a zero), :100 (valore `w-14`); frontend/src/pages/InstitutionalsPage.tsx:139-164 (tabella dei più detenuti con la colonna Holders)
- **Misura:** A 375px in «Operazioni dei fondi» 3 righe su 12 arrivano a x=384 su 375 e si legge «$3,51», «$2,92», «$2,51» senza B; il nome del fondo ha larghezza 0 in 7 righe su 12, quindi quattro righe «000660.KS» sono indistinguibili. Nella tabella dei più detenuti la cella finisce a 367 e il riquadro a 348: AAPL si legge «$1,41» invece di «$1,41T», AMZN «$740,32» invece di «$740,32B». Succede anche nella scheda della home: «$18,94» e «$7,». Con la riga su due livelli lo sbordo è zero.
- **Che cosa comporta:** Un numero tagliato sull'unità sembra intero e dice una grandezza sbagliata di mille volte. La home mostra lo stesso difetto alla seconda pagina più aperta dell'app.
- **Proposta:** Riga di OperazioniFondiCard sotto `sm`: `grid grid-cols-[minmax(0,1fr)_4.5rem_3rem_3.5rem] gap-x-2 py-1 h-auto`, titolo troncabile nella prima cella, nome del fondo su una seconda riga `col-span-4`. Da `sm` in su resta com'è. Stessa altezza per lo scheletro. Tabella dei più detenuti: colonna Holders `hidden sm:table-cell` e celle `px-1.5` sotto `sm`, così «$740,32B» entra. Titolo tabella «Tot $».
- **Correzione alla proposta (vale questa):** Ok. Costo misurato: la pagina fondi passa da 11.162 a 11.593px. Aggiornare anche `Intestazioni` alla stessa griglia, altrimenti le colonne non si allineano, e lo scheletro alla stessa altezza.
- **Già noto:** no. Lo sbordo riapre il criterio «zero sbordi» della fase 0; righe nate con 2af4c21e (22/11) e intestazioni con aa721681 (28/11)

#### home/H4 — «Sui tuoi titoli» su telefono: un riquadro quasi vuoto, uno tagliato a metà riga e «+3 altre» che non si vede mai

Impatto 3/5 · sforzo S · stesso difetto: accessibilita/H1, telefono/H2

- **Dove:** frontend/src/components/dashboard/SuiTuoiTitoliCard.tsx:59, 97-106 (cloneElement con className) e 114, 125, 143 (le tre righe non ricevono className)
- **Misura:** Il codice vuole nascondere le righe oltre la quinta passando una classe con cloneElement, ma RigaTrimestrale, RigaAnalista e RigaNotizia ignorano quella proprietà. Misurato a 375px: 8 righe visibili su 8, contenuto 221px in un riquadro di 140px con overflow nascosto. La sesta riga esce mozzata e «+3 altre» finisce fuori. Accanto, Trimestrali ha una riga sola in 140px. Foto home_telefono_light_1, terzo riquadro.
- **Che cosa comporta:** A ogni apertura da telefono si vede una riga tagliata senza modo di scorrere né di sapere che ce ne sono altre; circa 110px sono bianchi.
- **Proposta:** Tagliare in JS: figli.slice(0, 5) sotto lg con useIsPhone o equivalente, e trasformare «+3 altre» in un collegamento a /calendar per le trimestrali e in un pulsante che apre il resto per analisti e notizie. Su telefono sostituire le tre altezze fisse da 140px con un Segmentato «Trimestrali 1 · Analisti 8 · Notizie 2» sopra un solo riquadro da 150px: l'altezza resta fissa (niente salti) e la scheda scende da 572 a circa 230px. Test: a 375px le voci visibili sono 5.
- **Correzione alla proposta (vale questa):** Correzione minima: Children.toArray(children).slice(0, 5) sotto lg. La soglia è 1023px, quindi useMediaQuery("(max-width: 1023px)") e non useIsPhone, che si ferma a 639. Le notizie occupano due righe ciascuna: in 140px ne entrano 3, non 5, quindi per loro il taglio è a 3. Il Segmentato su telefono è un miglioramento separato e va bene ad altezza fissa, da riportare uguale nello scheletro (gate CLS).
- **Già noto:** C-15 riguardava gli scorrimenti interni; la classe che non arriva alle righe è nuova

### Fetta 6: Tre comandi che non fanno quello che dicono

Studio «Toccare prima» parte coi valori proposti (`step="any"`); nella ricerca Invio apre solo il titolo scritto adesso; l'avviso di prezzo chiude la finestra solo dopo la conferma del server, e il dialogo riceve l'errore e lo stato di invio.

#### mercati/ME1 — Studio, «Toccare prima»: con i valori proposti il pulsante Calcola non fa niente

Impatto 4/5 · sforzo S

- **Dove:** frontend/src/components/studio/ModuloStudio.tsx:118-125 (campo Numero senza step), 318 e 320 (min={0.5}); valori di partenza in frontend/src/lib/studio.ts (parametriDaUrl: obiettivo 8, stop 5)
- **Misura:** Provato nel browser: scelto «Toccare prima» con AAPL e premuto Calcola, l'indirizzo non cambia e compare il fumetto del browser «valori validi più vicini 7,5 e 8,5». Con minimo 0,5 e passo implicito 1 sono validi solo 0,5, 1,5, 2,5 e così via: 8, 5 e 10 sono tutti rifiutati. Gli altri 8 modelli partono. Stesso guasto a rovescio in «Dopo un movimento»: aprendo un link con soglia −9,5 il campo risulta non valido («9 o 10»), quindi una domanda aperta da link non si può ricalcolare.
- **Che cosa comporta:** Uno dei nove modelli di domanda è di fatto inutilizzabile dal modulo: chi lo prova al primo colpo resta fermo. Accanto rimane il risultato della domanda precedente, e sembra che sia quello.
- **Proposta:** In Numero (riga 122) aggiungere la proprietà `passo` e scrivere `step={passo ?? 1}`. Passare `passo="any"` ai campi in percentuale (soglia, obiettivo, stop, cali) e lasciare 1 a sedute, orizzonte e anni. Test: per ognuno dei nove modelli, montare il modulo coi valori di partenza e pretendere `form.checkValidity() === true`; un caso con soglia 9,5.
- **Correzione alla proposta (vale questa):** ok. In più: passo 1 esplicito per sedute e orizzonte, «any» per soglia, obiettivo, stop e soglia dei cali. Se si fa insieme a ME2 con un campo di testo (inputMode decimal), step non serve più e il controllo min/max va scritto a mano: conviene un solo intervento sul componente Numero.

#### guscio/G1 — Ricerca globale: scrivi un ticker, premi subito Invio e si apre il titolo cercato prima

Impatto 4/5 · sforzo S

- **Dove:** frontend/src/components/NavbarSearch.tsx:52,69-72,200-202; frontend/src/hooks/useStockSearch.ts:35-65 (attesa di 300 ms alla riga 6, più keepPreviousData)
- **Misura:** Provato con risposte simulate a 250 ms. Cerco AAPL e apro la scheda. Poi scrivo MSFT e premo Invio dopo 0, 200 o 400 ms: in lista c'è ancora la riga AAPL e si apre /stocks/AAPL tre volte su tre. Dopo 700 ms si apre MSFT. Causa: per 300 ms la chiave della ricerca è ancora quella vecchia, poi keepPreviousData tiene i risultati precedenti fino alla risposta. La riga 0 resta evidenziata e Invio la apre. Il commento alle righe 124-129 voleva evitare proprio questo («un'azione sbagliata»), ma copre solo il cambio di lunghezza della lista.
- **Che cosa comporta:** Dalla seconda ricerca in poi, chi scrive in fretta e preme Invio finisce sulla scheda di un altro titolo. La scheda titolo è la pagina più aperta.
- **Proposta:** 1) useStockSearch restituisce anche `fresca = debouncedQ === (params.q ?? "") && !query.isPlaceholderData`. 2) In NavbarSearch `stockItems` vale [] finché `fresca` è falso, e la tendina mostra «Ricerca in corso…». 3) Se si preme Invio mentre `fresca` è falso, si salva il testo in un ref e si naviga alla prima riga quando arriva la risposta per quel testo; se il testo cambia, il ref si azzera. 4) Se un risultato ha il ticker identico al testo, va in prima riga. Test: due ricerche di fila con Invio immediato, che deve fallire col codice di oggi.
- **Correzione alla proposta (vale questa):** La proposta regge e copre anche il caso della prima ricerca. Da aggiungere: `enabled: requireText ? debouncedQ.trim().length > 0 : true`, così la richiesta a testo vuoto non parte più. Il ref con Invio in sospeso va azzerato anche su Esc e alla chiusura della tendina. Titolo corretto: «si apre un altro titolo», non «quello cercato prima». Il test deve coprire sia la prima sia la seconda ricerca.

#### stati/ST4 — Un avviso di prezzo che il server rifiuta sparisce in silenzio: la finestra si chiude come se fosse stato creato

Impatto 4/5 · sforzo S

- **Dove:** pages/StockDetailPage.tsx:834-842 (`createPa.mutate(body); setDialogOpen(false)`, lo stesso per modifica ed eliminazione); hooks/useStockPriceAlerts.ts:14-39 (nessun `onError`)
- **Misura:** La prova, telefono e desktop: «Set alert», tocco sul grafico, «Crea», POST /api/stocks/AAPL/price-alerts risponde 500. La finestra si chiude, 0 toast, 0 messaggi d'errore. Con il server buono è identico: 0 toast.
- **Che cosa comporta:** Credi di avere un avviso su una soglia e non ce l'hai. Lo scopri quando il prezzo è già passato. È l'errore più costoso fra le azioni dell'app, ed è muto.
- **Proposta:** La finestra si chiude in `onSuccess`, non prima. Durante l'invio «Crea» è disabilitato e dice «Creo…». Riuscita: toast «Avviso a 348,38 $ creato» (valuta da `formatMoney`). Errore: la finestra resta aperta coi valori scritti e sotto i campi compare «Avviso non creato: il server ha avuto un problema. Riprova.», usando `messaggioErrore`. Stessa forma per «Salva» ed «Elimina». In più `onError` nei tre hook. Test: mutazione in errore, dialogo ancora aperto.
- **Correzione alla proposta (vale questa):** Ok. Precisazione: gli hook rendono già la promessa di invalidateQueries in onSuccess, quindi la finestra può chiudersi nell'onSuccess passato a mutate senza altre attese. In caso d'errore va conservato anche `pendingPrice`. Il toast di riuscita è facoltativo, perché la linea compare; il messaggio d'errore no.

## Rimedio già provato in una copia

Differenze rispetto al commit `5411b5f3`, provate a schermo il 30/12 (`tsc -b` pulito, misure prima e dopo a
375, 768, 1440, 1920 e 2560 px). Non hanno test e non sono passate dal gate: sono un punto di
partenza, non la soluzione da incollare.

```diff
--- a/frontend/tailwind.config.js
+++ b/frontend/tailwind.config.js
@@ -25,7 +25,6 @@
   		screens: {
   			// Dove c'e' un dito invece di un puntatore (E-19): i bersagli
   			// crescono a 44px solo li', su desktop la densita' resta quella.
-  			'coarse': { raw: '(pointer: coarse)' },
   			// Page rows go 2-across. 2×330 + gap + sidebar.
   			'dense-3': '1400px',
   			// Page rows go 4-across. Below this, four dense list cards on one
@@ -128,5 +127,5 @@
   		}
   	}
   },
-  plugins: [require("tailwindcss-animate")],
+  plugins: [require("tailwindcss-animate"), ({ addVariant }) => addVariant("coarse", "@media (pointer: coarse)")],
 };
```

```diff
--- a/frontend/src/components/Layout.tsx
+++ b/frontend/src/components/Layout.tsx
@@ -274,8 +274,8 @@
   // trap Tab, close on Escape, and return focus to the hamburger on close.
   useEffect(() => {
     if (!mobileNavOpen) {
-      const trigger = previouslyFocusedRef.current ?? mobileMenuTriggerRef.current;
-      if (trigger && document.contains(trigger)) trigger.focus();
+      const trigger = previouslyFocusedRef.current;
+      if (trigger && document.contains(trigger)) trigger.focus({ preventScroll: true });
       previouslyFocusedRef.current = null;
       return;
     }
@@ -455,7 +455,7 @@
         <header
           className={cn(
             "flex h-14 shrink-0 items-center gap-2 border-b px-3 transition-[margin-top] duration-200 motion-reduce:transition-none sm:gap-4 sm:px-6",
-            testataNascosta && "max-lg:-mt-14 focus-within:!mt-0",
+            testataNascosta && "max-lg:-mt-14 has-[:focus-visible]:!mt-0",
           )}
         >
           {/* Hamburger — only on screens without the persistent
```

```diff
--- a/frontend/src/components/stock/NewsCard.tsx
+++ b/frontend/src/components/stock/NewsCard.tsx
@@ -134,8 +134,8 @@
   // contribute to its sizing" — same trick used for full-bleed images
   // inside fixed-aspect containers.
   return (
-    <div className="relative h-full">
-      <Card className="absolute inset-0 overflow-hidden flex flex-col">
+    <div className="lg:relative lg:h-full">
+      <Card className="lg:absolute lg:inset-0 overflow-hidden flex flex-col">
         <CardContent className="p-4 h-full flex flex-col min-h-0">
         <SectionTitle
           icon={Newspaper}
@@ -201,7 +201,7 @@
             </div>
           ) : (
             <ul className="space-y-1">
-              {sorted.map((n) => {
+              {(window.innerWidth < 1024 ? sorted.slice(0, 5) : sorted).map((n) => {
                 const rel = relativeTime(n.published_at);
                 return (
                   <li key={n.link}>
```

```diff
--- a/frontend/src/components/dashboard/AnalystActionsCard.tsx
+++ b/frontend/src/components/dashboard/AnalystActionsCard.tsx
@@ -273,6 +273,7 @@
   // FA-149: per difetto i tuoi titoli. Il server include sempre le loro
   // azioni, anche oltre il tetto di 40, quindi il filtro qui non perde niente.
   const [vista, setVista] = useState<"miei" | "tutti">("miei");
+  const [quante, setQuante] = useState(typeof window !== "undefined" && window.innerWidth < 1024 ? 8 : 12);
   // Show only genuine rating changes — hide the Maintain/Reiterate rows.
   const cambi = (q.data ?? []).filter((a) => CHANGE_ACTIONS.has(a.action));
   const items = vista === "miei" ? cambi.filter((a) => a.rilevanza) : cambi;
@@ -327,9 +328,12 @@
           </div>
         ) : (
           <ul className="relative flex-1 min-h-0 overflow-y-auto">
-            {items.map((a, i) => (
+            {items.slice(0, quante).map((a, i) => (
               <ActionRow key={`${a.ticker}-${a.date}-${a.firm}-${i}`} a={a} />
             ))}
+            {items.length > quante && (
+              <li className="p-2"><Button type="button" variant="outline" size="sm" className="w-full" onClick={() => setQuante((q) => q + 20)}>Mostra altre 20 · {items.length} in tutto</Button></li>
+            )}
           </ul>
         )}
       </CardContent>
```

```diff
--- a/frontend/src/components/dashboard/MarketTickerTape.tsx
+++ b/frontend/src/components/dashboard/MarketTickerTape.tsx
@@ -65,18 +65,22 @@
     const onEnter = () => { hovering = true; };
     const onLeave = () => { hovering = false; };
 
+    let half = el.scrollWidth / 2;
+    const misura = new ResizeObserver(() => { half = el.scrollWidth / 2; });
+    misura.observe(el);
+    if (el.firstElementChild) misura.observe(el.firstElementChild);
     const step = (now: number) => {
       const dt = (now - last) / 1000;
       last = now;
       if (!hovering && now >= resumeAt) {
-        const half = el.scrollWidth / 2;
         el.scrollLeft = advanceScroll(
           el.scrollLeft, half, half / durationSeconds, dt,
         );
       }
       raf = requestAnimationFrame(step);
     };
-    raf = requestAnimationFrame(step);
+    const vista = new IntersectionObserver(([e]) => { cancelAnimationFrame(raf); if (e.isIntersecting) { last = performance.now(); raf = requestAnimationFrame(step); } });
+    vista.observe(el);
 
     el.addEventListener("pointerdown", onDown);
     el.addEventListener("touchstart", onDown, { passive: true });
@@ -86,7 +90,7 @@
     el.addEventListener("pointerenter", onEnter);
     el.addEventListener("pointerleave", onLeave);
     return () => {
-      cancelAnimationFrame(raf);
+      cancelAnimationFrame(raf); vista.disconnect(); misura.disconnect();
       el.removeEventListener("pointerdown", onDown);
       el.removeEventListener("touchstart", onDown);
       el.removeEventListener("pointerup", onUp);
@@ -169,7 +173,6 @@
           the source. The two are mutually exclusive. */}
       {isLive ? (
         <span className="relative inline-flex h-1.5 w-1.5 shrink-0">
-          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
           <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
         </span>
       ) : asset.using_futures ? (
```

```diff
--- a/frontend/src/components/dashboard/LiveVolumeMoversCard.tsx
+++ b/frontend/src/components/dashboard/LiveVolumeMoversCard.tsx
@@ -211,7 +211,7 @@
                           title="Pollato live (refresh ogni 15s)"
                           aria-label="live"
                         >
-                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
+                          <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                           <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                         </span>
                       )}
```

```diff
--- a/frontend/src/components/dashboard/MarketPulseJumbotron.tsx
+++ b/frontend/src/components/dashboard/MarketPulseJumbotron.tsx
@@ -728,7 +728,7 @@
 function PuntoLive({ titolo, etichetta }: { titolo: string; etichetta: string }) {
   return (
     <span role="img" className="relative inline-flex h-1.5 w-1.5 shrink-0" title={titolo} aria-label={etichetta}>
-      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
+      <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
       <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
     </span>
   );
```

```diff
--- a/frontend/src/components/dashboard/TopMoversCard.tsx
+++ b/frontend/src/components/dashboard/TopMoversCard.tsx
@@ -210,7 +210,7 @@
               title="Pollato live (refresh ogni 15s)"
               aria-label="live"
             >
-              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
+              <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
               <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
             </span>
           )}
```

## Rischi

- Riaccendere le classi `max-*` accende in un colpo anche tutte le altre già scritte: il presidio è il giro di layout, CLS e axe su ogni rotta e larghezza.

## Criteri di accettazione

- A 375 px, dopo 700 px di scorrimento, il bordo basso della testata è a 0 o sopra; scorrendo in su la testata torna.
- All'apertura `document.activeElement` è `body`.
- A 375, 430 e 768 px la scheda Notizie di un titolo è alta almeno 60 px.
- Con 60 azioni di analisti la scheda ne disegna 8 su telefono e 12 su PC, e il totale resta scritto.
- A home ferma l'unico pallino che pulsa è quello della sessione.
- Un avviso di prezzo rifiutato dal server lascia la finestra aperta, col motivo.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi, `ruff` e `pytest` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

Nessuna: corregge cose che oggi non funzionano come dichiarato.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Il nastro si ferma col mouse ma non quando ci si entra col Tab: il link a fuoco scorre via.** Ascoltare `focusin` e `focusout` come `pointerenter` e `pointerleave`. (frontend/src/components/dashboard/MarketTickerTape.tsx:55-80)
- **Operazioni dei fondi: valore tagliato («$18,94» senza B, «$7,») e colonne sfalsate sulle righe senza ticker a 375px; a 1440 l'intestazione «Valore op.» va a capo ed è mozzata in alto.** Dare al nome senza ticker min-w-0 e flex-shrink (max-w-[5.5rem] sotto sm) invece di shrink-0; intestazione «Valore» con whitespace-nowrap, il resto nel suggerimento. (frontend/src/components/dashboard/OperazioniFondiCard.tsx:62, 78-82, 100, 123-125)
- **Il nastro su telefono arriva al bordo sinistro ma si ferma 25px prima di quello destro.** Con i margini negativi la larghezza al 100% non basta: sotto sm usare w-[calc(100%+1.5rem)] max-w-none, da sm w-full max-w-full. (frontend/src/components/dashboard/MarketTickerTape.tsx:224 e 255-263)
- **I puntini «dal vivo» accanto a movers e volumi pulsano tutti insieme (17 sulla home).** Pulsa solo il pallino «LIVE» nella testata della scheda; nelle righe pallino fisso (TopMoversCard.tsx:213, LiveVolumeMoversCard.tsx:214, MarketPulseJumbotron.tsx:731)
- **In «Sui tuoi titoli» la sesta riga degli analisti e' tagliata a meta' e «+N altre» non si vede mai: 221px di contenuto in 140, anche dopo T1, perche' RigaAnalista, RigaTrimestrale e RigaNotizia ignorano la className passata da cloneElement.** Tagliare i figli in JS sotto lg (slice(0, 5)) invece di passare una classe, e lasciare la riga «+N altre» (frontend/src/components/dashboard/SuiTuoiTitoliCard.tsx:59, 76-135)
- **Il nastro dei mercati su telefono arriva al bordo sinistro ma si ferma 25px prima di quello destro (largo 350 su 375).** Sotto sm usare w-[calc(100%+1.5rem)] max-w-none, da sm w-full max-w-full (frontend/src/components/dashboard/MarketTickerTape.tsx:224 e :259-263 (w-full e max-w-full con -mx-3))
- **Nelle Operazioni dei fondi le righe senza ticker mettono il nome della societa' al suo posto e spingono fuori schermo il valore.** Colonne con misure fisse uguali per tutte le righe, minmax(0,1fr) 4.75rem 3rem 3.5rem, e nome con truncate dentro la prima (frontend/src/components/dashboard/OperazioniFondiCard.tsx e la stessa tabella in Superinvestor)
- **«Sui tuoi titoli» taglia l'elenco degli analisti a metà riga anche su tablet, non solo su telefono.** Applicare fino a 1023px il rimedio già proposto in home/H4 per il telefono. (frontend/src/components/dashboard/SuiTuoiTitoliCard.tsx:59 (a 768px: riquadro 140px, contenuto 221px, senza scorrimento))

## Piano a fette

- [x] Fetta 1 — La testata esce scorrendo: La variante `coarse` esce da `screens` ed entra nei plugin con `addVariant`: con una voce non semplice fra gli `screens`, Tailwind 3 smette di generare ogni `max-*`. Via il fuoco automatico dal bottone del menu, che da solo tiene ferma la testata; file: `frontend/tailwind.config.js`, `frontend/e2e/pagina-prodotta.spec.ts`, `frontend/src/components/Layout.tsx`; test: `frontend/e2e/pagina-prodotta.spec.ts` (nuovo, progetto mobile): scorrimento di 700 px, testata fuori e poi di ritorno, fuoco su `body`; il test di oggi legge il nome della classe e resta verde anche senza CSS; ~80 righe
- [ ] Fetta 2 — Le notizie si vedono sotto i 1024 px: La posizione assoluta di NewsCard vale solo da `lg`; file: `frontend/src/components/stock/NewsCard.tsx`, `frontend/src/pages/StockDetailPage.tsx`; test: nello stesso file del gate: su `/stocks/AAPL`, a 375 e 768 px, ogni scheda con un titolo è alta almeno 60 px; ~40 righe
- [ ] Fetta 3 — Un tetto agli elenchi lunghi: Un componente solo, 8 voci su telefono e 12 su PC, poi «Mostra altre 20», col totale sempre scritto. Lo usano Valutazioni analisti e le aziende del dettaglio settore; file: `frontend/src/components/ui/mostra-altre.tsx`, `frontend/src/pages/HomePage.tsx`, `frontend/src/components/dashboard/AnalystActionsCard.tsx`, `backend/app/api/dashboard.py`, `frontend/src/components/sectors/SectorDetailTables.tsx`; test: vitest con 60 righe sintetiche: quante se ne disegnano, il passo di 20, il totale; fuoco che resta sul primo elemento nuovo; ~150 righe
- [ ] Fetta 4 — A pagina ferma niente si muove: I pallini «dal vivo» restano fermi, tranne quello della sessione. Il nastro si ferma quando esce dalla vista; dove `IntersectionObserver` o `ResizeObserver` non esistono (jsdom) scorre come oggi, altrimenti `a11yHomeCalendario.axe.test.tsx` si rompe; file: `frontend/src/components/dashboard/MarketTickerTape.tsx`, `frontend/src/components/dashboard/TopMoversCard.tsx`, `frontend/src/components/dashboard/LiveVolumeMoversCard.tsx`, `frontend/src/components/dashboard/MarketStateBadge.tsx`, `frontend/src/components/dashboard/MarketPulseJumbotron.tsx`; test: vitest: nessun `animate-ping` nelle schede coi prezzi; nastro in pausa quando un `IntersectionObserver` finto lo dà fuori vista; ~100 righe
- [ ] Fetta 5 — Colonne e importi persi su telefono: «Surp» raggiungibile nei Fondamentali, importi dei fondi interi, «Sui tuoi titoli» senza righe a metà né «+3 altre» quando non ce ne sono; file: `frontend/src/components/stock/FundamentalsCard.tsx`, `frontend/src/index.css`, `frontend/src/components/dashboard/OperazioniFondiCard.tsx`, `frontend/src/pages/InstitutionalsPage.tsx`, `frontend/src/components/dashboard/SuiTuoiTitoliCard.tsx`; test: gate mobile: su `/institutionals` nessun importo più largo della sua cella, «Surp» visibile o raggiungibile scorrendo; vitest sul conteggio di «altre»; ~180 righe
- [ ] Fetta 6 — Tre comandi che non fanno quello che dicono: Studio «Toccare prima» parte coi valori proposti (`step="any"`); nella ricerca Invio apre solo il titolo scritto adesso; l'avviso di prezzo chiude la finestra solo dopo la conferma del server, e il dialogo riceve l'errore e lo stato di invio; file: `frontend/src/components/stock/PriceAlertDialog.tsx`, `frontend/src/components/studio/ModuloStudio.tsx`, `frontend/src/lib/studio.ts`, `frontend/src/components/NavbarSearch.tsx`, `frontend/src/hooks/useStockSearch.ts`, `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/hooks/useStockPriceAlerts.ts`; test: vitest: invio del modulo coi valori predefiniti; Invio premuto prima che arrivino i risultati; risposta 422 e 500 alla creazione dell'avviso; ~200 righe
