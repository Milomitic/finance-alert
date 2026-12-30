# FA-245 — Un colore, un significato; e un tema scuro che segue le tue scelte

**Stato:** pronta, da costruire a fette · **Priorità:** P3 · **Area:** Sistema grafico  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** design/T7, accessibilita/X11, scuro/SC1, scuro/SC2, scuro/SC7, scuro/SC8

## Obiettivo

Verde e rosa dicono solo la direzione del mercato, l'ambra solo gli avvisi; il tema scelto vale ovunque.

## Cosa NON fa

- Non cambia la tavolozza dei grafici oltre alle linee indistinguibili.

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

### Fetta 1: Un colore, un significato

Dal vivo, freschezza e «tutto bene» diventano neutri.

#### design/T7 — Il verde dice insieme «in rialzo», «dal vivo», «notizia fresca» e «tutto bene»

Impatto 2/5 · sforzo S

- **Dove:** components/dashboard/MarketStateBadge.tsx:59-67; MarketPulseJumbotron.tsx:552,732; MarketTickerTape.tsx:173; TopMoversCard.tsx:214; LiveVolumeMoversCard.tsx:215; components/stocks/StockBrowserTable.tsx:780; pages/MarketDetailPage.tsx:265; pages/PositionsPage.tsx:304; components/stock/NewsCard.tsx:87; tailwind.config.js (`emerald` e `green` hanno gli stessi undici valori)
- **Misura:** In home ci sono 90 punti verdi «dal vivo» e 44 stanno accanto a una sola variazione negativa, per esempio «S&P 500 ● 7.415 −0,05%», «XYZ ● $38,10 −3,88%». In la foto una notizia «BEARISH» ha accanto «35m fa» su fondo verde: e' solo l'eta' della notizia (livello `hot`). `green-*` ed `emerald-*` sono lo stesso esadecimale, quindi la separazione «emerald = mercato, green = stato» non esiste a schermo.
- **Che cosa comporta:** Scorrendo una colonna di ribassi si vede una colonna di punti verdi: il colore piu' importante dell'app perde significato dove serve.
- **Proposta:** Punto «dal vivo» in `bg-sky-500` (scuro `sky-400`), scritta LIVE in `text-muted-foreground`; tenerlo in un componente unico `PuntoVivo` usato negli otto file elencati. Nelle liste dove quasi tutte le righe sono vive, togliere il punto per riga e lasciarlo nell'intestazione della scheda: segnare invece la riga ferma con «chiusura». NewsCard: `hot` diventa `bg-foreground/10 text-foreground`, `warm` e `cool` muted. Dare a `green` una scala sua (Tailwind originale, 600 `#16a34a`, 700 `#15803d`) solo dopo aver verificato i contrasti nei test di toni.
- **Secondo controllo (in parte):** I punti «dal vivo» in home sono 56, non 90: gli altri 34 sono gli anelli animati (`animate-ping`) sovrapposti allo stesso punto. Accanto a una variazione negativa ce ne sono 28, a una positiva 24. L'effetto e' reale (S&P 500 con punto verde e −0,05%). NewsCard: `hot` e' davvero emerald ed e' solo l'eta'. `emerald` e `green` sono uguali in tailwind.config.js, ma per scelta: commit 88997b57 «unify all greens onto one ramp». Un punto verde per «attivo» e' una convenzione molto comune: il danno e' piccolo.
- **Correzione alla proposta (vale questa):** Non passare a sky: T8 e B-15 dicono gia' che l'azzurro ha troppi significati. Punto «dal vivo» neutro, `bg-foreground/60`, in un componente unico `PuntoVivo`, e tolto riga per riga dove la scheda porta gia' LIVE. Dove la distinzione serve, segnare la riga ferma con «chiusura» invece della viva. NewsCard: `hot` e `warm` neutri, come proposto; toccare anche il bordo laterale della stessa riga (B-36). Lasciare stare la scala di `green`.
- **Già noto:** no (vicino a B-15, che riguarda amber e sky)

### Fetta 2: Grafici leggibili da tutti

Candele piene e vuote oltre al colore; linee del confronto con tratti diversi.

#### accessibilita/X11 — Grafici: con rosso e verde confusi le candele sono uguali, e due linee del confronto diventano la stessa

Impatto 1/5 · sforzo M

- **Dove:** frontend/src/components/stock/PriceChart.tsx:290-292 e components/market/MarketChart.tsx:128-132 (corpo pieno per entrambi i versi); frontend/src/lib/coloriGrafico.ts:38-50 (SERIE, CATEGORICA)
- **Misura:** Deuteranopia simulata. la foto: candele in rialzo e in ribasso dello stesso oliva, EMA 20 (#a855f7) ed EMA 50 (#3b82f6) entrambe blu. la foto: S&P 500 (#3b82f6) e FTSE MIB (#a855f7) hanno lo stesso blu nel grafico e nella legenda. Numeri, tabelle e mappe di calore invece portano sempre segno o freccia.
- **Che cosa comporta:** Riguarda chi non distingue rosso e verde, e chiunque guardi lo schermo al sole o con un filtro notturno. In questi due punti il colore e' l'unica informazione.
- **Proposta:** Candele in rialzo vuote e in ribasso piene: `upColor: "transparent"`, `borderVisible: true`, `borderUpColor: SU`, `borderDownColor: GIU`, stoppini invariati. Per le linee: EMA 50 tratteggiata (`lineStyle: 2`), e nel confronto il nome della serie scritto in fondo alla linea nel suo colore. In CATEGORICA scambiare la terza voce (#a855f7) con la quinta (#ec4899), cosi' le prime tre restano distanti.
- **Secondo controllo (in parte):** Le foto lo mostrano: in la foto S&P 500 e FTSE MIB hanno lo stesso blu nelle linee e nella legenda; in la foto le EMA 20 e 50 sono entrambe blu e le candele tutte oliva. Codice alle righe citate. E' una simulazione: non risulta che l'unico utente confonda i colori, e una candela si legge anche dalla posizione. «Colore unica informazione» vale per le linee, meno per le candele, il cui riquadro in alto porta i valori di apertura e chiusura.
- **Correzione alla proposta (vale questa):** Lo scambio dei colori non risolve: il confronto parte con cinque serie, quindi il viola passerebbe solo da FTSE MIB a Bitcoin e resterebbe gemello di S&P 500. Meglio il nome a fine linea, oppure un tratteggio per la voce viola. EMA 50 tratteggiata ok, ma le bande di Bollinger sono gia' tratteggiate: usare un tratto diverso. Candele vuote: a 1440px su un anno sono larghe pochi pixel e il vuoto non si vedrebbe; da provare prima, non da fare alla cieca.

### Fetta 3: Superfici in scuro

Menu, ricerca e finestre si staccano da ciò che coprono; voce di menu attiva meno accesa; notifiche col tema dell'app.

#### scuro/SC1 — Le notifiche seguono il tema del computer e non quello scelto nell'app: con l'app scura arriva un riquadro quasi bianco

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/ui/sonner.tsx:1 e :7 (useTheme di next-themes, senza provider); frontend/src/main.tsx:41 (richColors)
- **Misura:** Provato archiviando un segnale. App scura e sistema chiaro: data-sonner-theme=light, fondo rgb(236,253,243), cioè 17,8:1 contro la pagina scura. App chiara e sistema scuro: fondo rgb(0,31,15). Nel codice ci sono 32 punti che mandano una notifica.
- **Che cosa comporta:** Chi usa l'app in scuro la sera con il sistema in chiaro riceve un lampo bianco a ogni conferma: archivia, avviso creato, scan. Il messaggio sembra di un altro programma.
- **Proposta:** In sonner.tsx sostituire next-themes con useTemaScuro() da «@/hooks/useAssiDelTema», che legge la classe dark su <html>: «const scuro = useTemaScuro()» e «theme={scuro ? "dark" : "light"}». Non usare hooks/useTheme: tiene uno stato per ogni istanza. Un test che monta il componente con e senza la classe dark e legge data-sonner-theme. Togliere next-themes da package.json solo con la ricetta del lockfile.
- **Correzione alla proposta (vale questa):** ok. Lasciare next-themes in package.json per ora: toglierlo è una scrittura del lockfile e non serve alla correzione.
- **Già noto:** B-19 (aperto, riverificato oggi dal vivo)

#### scuro/SC2 — In scuro menu, ricerca e finestre non si staccano da quello che coprono; le finestre sono perfino più scure delle schede

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/index.css, blocco.dark (--popover); frontend/src/components/ui/dialog.tsx (DialogContent, bg-background); frontend/src/components/ui/popover.tsx:22, dropdown-menu.tsx:50 e :68, select.tsx:108, tooltip.tsx:40; frontend/src/components/NavbarSearch.tsx:419
- **Misura:** Fondi misurati: pagina 7%, scheda 10%, menu 10% (uguale alla scheda), finestra 7%. Il menu ha rgb(26,26,26) come la scheda sotto, un bordo da 1,28:1 e un'ombra rgba(0,0,0,.1) invisibile. In la foto i risultati della ricerca si fondono con la scheda sotto; stesso effetto in d_colonne e d_hint. La finestra del segnale è più scura delle schede della pagina.
- **Che cosa comporta:** In chiaro l'ombra dice che cosa sta sopra; in scuro non c'è niente che lo dica. Aprendo la ricerca, le colonne o una spiegazione sopra una tabella, le righe del menu sembrano continuare quelle sotto.
- **Proposta:** Una regola sola: più in alto, più chiaro. In.dark: «--popover: 0 0% 15%» e un token nuovo «--border-sollevato: 0 0% 27%» (in chiaro uguale a --border). Contrasti ricalcolati: menu contro scheda 1,15 e contro pagina 1,24; bordo contro scheda circa 1,8; testo grigio sul menu 6,00:1. Nei componenti sollevati aggiungere «dark:border-[hsl(var(--border-sollevato))] dark:shadow-black/60». DialogContent passa da bg-background a «bg-background dark:bg-popover». Il chiaro non cambia. Rivedere le tessere dentro le finestre: se restano bg-card (10%) su 15% appaiono incassate, ed è coerente.
- **Secondo controllo (in parte):** Vero per menu e ricerca: menu 10% come la scheda, bordo 1,28:1. Contrasti proposti rifatti e giusti: 1,15, 1,24, 1,82, 6,00. Gonfiato per le finestre: hanno un velo nero all'80% (dialog.tsx:24) e si staccano già. Provata la finestra al 15%: i binari delle barre in bg-muted (16%) spariscono, 1,04:1; le date del grafico del segnale scendono da 3,94 a 3,18. Anche nei menu la voce sotto il cursore usa --accent al 18%: su un menu al 15% passa da 1,28 a 1,11 e non si vede quasi più.
- **Correzione alla proposta (vale questa):** Limitarsi ai componenti che usano bg-popover: in.dark «--popover: 0 0% 15%», bordo 27% e ombra più scura. Insieme va alzato il fondo della voce attiva dentro i menu: «dark:focus:bg-[hsl(0_0%_22%)]», 1,29:1 sul 15%, in dropdown-menu.tsx, select.tsx e nelle righe di NavbarSearch. DialogContent resta su bg-background: basta il bordo al 27%.
- **Già noto:** B-30, B-34 e B-70 (aperti, stesse cause); valori e contrasti nuovi

#### scuro/SC7 — In scuro la voce di menu attiva è un blocco azzurro pieno, più acceso di tutto quello che c'è nella pagina

Impatto 1/5 · sforzo S

- **Dove:** frontend/src/components/Layout.tsx:109-111; stesso pieno in frontend/src/components/ui/segmentato.tsx:60 e button-variants.ts:18
- **Misura:** Blocco di 228x43px in #61a6fa, 6,91:1 contro la barra laterale. È l'elemento più luminoso di ogni pagina desktop in scuro. Lo stesso azzurro pieno segna anche il periodo scelto, i filtri, il pulsante «Calcola» e le barre dei dati di settori e indici. In chiaro lo stesso token è quasi nero, quindi il problema non c'è.
- **Che cosa comporta:** L'occhio va prima al menu che ai numeri, e lo stesso colore vuol dire insieme «sei qui», «scelto», «premi» e «quantità».
- **Proposta:** Solo per lo scuro, in Layout.tsx: voce attiva «bg-primary text-primary-foreground dark:bg-primary/15 dark:text-foreground dark:shadow-[inset_3px_0_0_hsl(var(--primary))]». Il fondo diventa circa rgb(37,47,60), il testo ha 12:1 e la barretta azzurra a sinistra tiene il segno. In segmentato.tsx la stessa coppia di fondo e testo. L'azzurro pieno resta alla sola azione principale (button-variants). La posizione è già detta anche da aria-current.
- **Secondo controllo (in parte):** Misure giuste: 228x43 px, rgb(97,166,250), 6,91:1 sulla barra. L'accento blu pieno è però una scelta recente e motivata (FA-175, commento in index.css), e il chiaro ha lo stesso trattamento con 17,9:1: è una questione di gusto, non un difetto. Provata la variante nel menu: si legge bene, testo 12,1:1 e barretta 5,4:1 sul fondo. In segmentato.tsx però il solo fondo al 15% stacca appena 1,28:1 dal resto, come un passaggio del mouse.
- **Correzione alla proposta (vale questa):** Solo Layout.tsx come proposto. In segmentato.tsx, se si tocca, aggiungere un segno che valga 3:1: «dark:bg-primary/15 dark:text-foreground dark:ring-1 dark:ring-inset dark:ring-primary». Altrimenti lasciarlo com'è.
- **Già noto:** design/T13 e accessibilita/X5 trattano i modi diversi di mostrare la scelta; la resa in scuro è nuova

### Fetta 4: Tre stati per il tema

Chiaro, scuro, sistema; l'app aperta segue il cambio del computer.

#### scuro/SC8 — Il tema ha solo due stati: dopo il primo tocco non si torna più a «segui il sistema», e l'app aperta non si accorge del passaggio serale

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/hooks/useTheme.ts; frontend/src/components/Layout.tsx:138-192 (interruttore); script di avvio del tema in frontend/public
- **Misura:** Provato: senza scelta salvata, se il sistema passa a scuro con la pagina aperta l'app resta chiara finché non si ricarica. Dopo un tocco dell'interruttore la scelta è salvata e nessun comando la cancella. Il codice non ascolta né il cambio del sistema né le altre schede: due schede aperte possono avere temi diversi.
- **Che cosa comporta:** Chi tiene l'app aperta tutto il giorno, o installata sul telefono con lo scuro automatico, la sera la trova accecante e deve cambiarla a mano ogni volta.
- **Proposta:** Tre stati: «Sistema», «Chiaro», «Scuro», nel menu dell'interruttore, con «Sistema» come partenza (chiave assente). In useTheme ascoltare matchMedia('(prefers-color-scheme: dark)') quando lo stato è «Sistema», e l'evento storage per allineare le schede. Etichetta: «Tema: segue il sistema». Un solo stato condiviso, non uno per istanza.
- **Correzione alla proposta (vale questa):** Bene i tre stati con chiave assente = «Sistema»: theme-init.js lo gestisce già e non va toccato. useTheme è usato solo in Layout.tsx, quindi non serve uno stato condiviso: bastano i due ascoltatori dentro l'hook. Prima parte da poche righe: seguire il sistema quando la chiave manca e allineare le schede; il menu a tre voci può venire dopo.
- **Già noto:** B-71 (in parte chiuso; i tre stati sono ancora aperti)

## Rischi

- `frontend/CLAUDE.md` riserva `rose`/`emerald` alla direzione e `red`/`green` ai guasti: i nuovi usi neutri non devono introdurne altri.

## Criteri di accettazione

- Nessun verde o rosa fuori da una direzione di prezzo: conteggio sul sorgente con linea di base che può solo scendere. Eccezione dichiarata: l'esito di un segnale (FA-234), che porta sempre il verso scritto accanto.
- Candele e linee si distinguono anche con rosso e verde confusi.
- Le notifiche hanno il tema dell'app.
- Si può tornare a «segui il sistema», e l'app aperta segue il cambio.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Tema a tre stati**: chiaro, scuro, segui il sistema. Scelta predefinita: sì.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **«BB pos» sopra il 50% e RSI vicino a 70 colorati di verde.** Un RSI a 69,7 su fondo verde si legge come buono. Per RSI e BB usare fondo neutro e ambra solo oltre 70 / sotto 30; verde e rosa restano alle distanze dalle medie e al MACD. (components/stock/TechnicalKpiCard.tsx:67-73)
- **La linea a 30 giorni degli indici prende il colore della variazione di oggi.** Colore dal confronto fra ultimo e primo punto dei 30 giorni, oppure linea neutra. (frontend/src/components/dashboard/MarketPulseJumbotron.tsx:435)
- **Le notifiche seguono il tema del sistema, non quello dell'app.** Leggere il tema da `useTheme` dell'app. B-19, ancora vero nel codice. (components/ui/sonner.tsx:1-8 (next-themes senza ThemeProvider nell'albero))
- **La barra di stato resta nera anche col tema chiaro: theme-color e' fisso.** theme-init.js e useTheme aggiornano il contenuto del meta col colore di sfondo del tema attivo (parte rimasta di E-28) (frontend/index.html (meta theme-color), frontend/src/hooks/useTheme.ts, frontend/public/theme-init.js)
- **Prima che arrivi il foglio di stile la tela è bianca anche con il tema scuro scelto.** Aggiungere «<meta name="color-scheme" content="light dark">» e far impostare allo script del tema document.documentElement.style.colorScheme. (frontend/index.html)
- **La schermata di avvio dell'app installata è blu notte (#0b0f17), diversa dal fondo scuro vero (#121212).** Mettere #121212 in theme_color e background_color. (manifest della PWA e meta theme-color in frontend/index.html (B-69, in parte aperto))
- **Il logo di Marvell è bianco su bianco in tutti e due i temi: resta un cerchio vuoto.** Un elenco corto di ticker con logo chiaro (parte da MRVL) che riceve «bg-slate-800» al posto di bg-white. (frontend/src/components/StockLogo.tsx (fondo bg-white); calendario e fondi)

## Piano a fette

- [ ] Fetta 1 — Un colore, un significato: Dal vivo, freschezza e «tutto bene» diventano neutri; file: `frontend/src/components/dashboard/MarketStateBadge.tsx`, `frontend/src/components/dashboard/MarketPulseJumbotron.tsx`, `frontend/src/components/dashboard/MarketTickerTape.tsx`, `frontend/src/components/dashboard/TopMoversCard.tsx`, `frontend/src/components/dashboard/LiveVolumeMoversCard.tsx`, `frontend/src/components/stocks/StockBrowserTable.tsx`, `frontend/src/pages/MarketDetailPage.tsx` e altri 3 citati nei rilievi; test: censimento degli usi con linea di base; vitest sulle etichette; ~220 righe
- [ ] Fetta 2 — Grafici leggibili da tutti: Candele piene e vuote oltre al colore; linee del confronto con tratti diversi; file: `frontend/src/components/stock/PriceChart.tsx`, `frontend/src/components/market/MarketChart.tsx`, `frontend/src/lib/coloriGrafico.ts`; test: unit: distanza fra i colori simulati; tratto diverso per ogni linea; ~150 righe
- [ ] Fetta 3 — Superfici in scuro: Menu, ricerca e finestre si staccano da ciò che coprono; voce di menu attiva meno accesa; notifiche col tema dell'app; file: `frontend/src/components/ui/sonner.tsx`, `frontend/src/main.tsx`, `frontend/src/index.css`, `frontend/src/components/ui/dialog.tsx`, `frontend/src/components/ui/popover.tsx`, `frontend/src/components/ui/dropdown-menu.tsx`, `frontend/src/components/ui/select.tsx` e altri 5 citati nei rilievi; test: contrasto calcolato sui token; vitest sul tema delle notifiche; ~180 righe
- [ ] Fetta 4 — Tre stati per il tema: Chiaro, scuro, sistema; l'app aperta segue il cambio del computer; file: `frontend/src/hooks/useTheme.ts`, `frontend/src/components/Layout.tsx`; test: vitest su `matchMedia` e sulla scelta salvata; ~120 righe
