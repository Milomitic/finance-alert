# FA-244 — Tipografia e tabelle: un carattere per i titoli, una testata, le grandezze di testo sotto controllo

**Stato:** pronta, da costruire a fette · **Priorità:** P3 · **Area:** Sistema grafico  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** design/T3, design/T4, design/T10, design/T6, design/T12, design/T5

**Da fare dopo:** FA-227 e FA-236 unite: cambiano titoli e tabelle delle stesse pagine.

## Obiettivo

Schede e tabelle sembrano della stessa app, e il grassetto torna a dire «guarda qui».

## Cosa NON fa

- Non cambia colori (FA-245) né disposizione.
- Non tocca l'interlinea di `text-xs`, usata ovunque.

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

### Fetta 1: I titoli delle schede

Un componente solo, nel carattere dell'app; via le sei fatture diverse.

#### design/T3 — I titoli delle schede sono in un carattere da terminale molto spaziato, che nessun altro testo di pari livello usa

Impatto 3/5 · sforzo S

- **Dove:** components/ui/section-title.tsx:94-96 (`text-sm tracking-[0.16em]` + `font-mono font-semibold uppercase`); components/ui/metric-tile.tsx (etichetta `font-mono`); components/stock/StockScoreCard.tsx:650
- **Misura:** Su Windows il mono e' Consolas (letto con CSS.getPlatformFontsForNode) accanto a Segoe UI. 88 `SectionTitle` in 62 file; nelle pagine misurate 80 schede hanno mono 14,9/600 con spaziatura 2,4px. Troncamenti a 1440: «RSI distribution per indice» 223px su 285, «Valuation & Quality» 181 su 201. Prova iniettata (sans, 0.8235rem, spaziatura 0.04em): zero titoli tagliati su home e titolo, larghezza totale dei titoli da 2.238 a 1.708px in home (-24%) e da 2.218 a 1.765 sul titolo (-20%). Foto di confronto: agenti/design/la foto. Su telefono «EFFICACIA DEI SEGNALI — TUTTI…» e' tagliato.
- **Che cosa comporta:** I titoli occupano piu' spazio del loro contenuto, si tagliano nelle colonne strette e danno alla pagina un secondo carattere senza significato: il mono altrove vuol dire «codice o cifre in legenda».
- **Proposta:** In section-title.tsx sostituire con `text-[0.8235rem] leading-5 font-semibold uppercase tracking-[0.04em]`, senza `font-mono`, icona `h-4 w-4`. Un solo file cambia 88 titoli. Togliere `font-mono` anche dall'etichetta di MetricTile. Il mono resta solo per: nastro degli indici, legenda OHLC, log e codici (ID FRED, nomi dei job). Aggiornare il commento in testa al file, che dichiara ancora 12px.
- **Correzione alla proposta (vale questa):** Ok. In piu', su telefono accorciare l'etichetta in «Efficacia dei segnali» e mettere «tutti gli esiti maturati» in una riga piccola sotto: il solo cambio di carattere non basta. Lasciare l'icona a 18px, non c'entra col problema.
- **Già noto:** A-18, A-19, B-07, B-45: ancora veri oggi

#### design/T4 — Schede dello stesso livello hanno titoli di sei fatture diverse, spesso una accanto all'altra

Impatto 2/5 · sforzo M

- **Dove:** components/stock/StockTechnicalCard.tsx:42; components/dashboard/ContoEtoroHero.tsx:72,349; components/markets/StatisticheMercato.tsx:48; components/markets/ComposizioneIndice.tsx:74; components/markets/ConfrontoNormalizzato.tsx:50; components/markets/MatriceCorrelazioni.tsx:44; components/stats/CalendarioRendimenti.tsx:49,79; pages/MacroDetailPage.tsx:379,389,428,511; components/health/{DataSourcesCard:553,SchedulerCard:116,ScansCard:56,CacheCard:94}.tsx
- **Misura:** Il primo testo di ogni scheda, letto dal DOM, ha 27 combinazioni di famiglia, corpo, peso, maiuscole, spaziatura e colore. Fra i titoli veri: mono 14,9 maiuscolo (80), sans 17/600 nero in minuscolo (9: macro e diagnostica), sans 14,9/600 nero (6: mercati e indice), sans 12/600 maiuscolo grigio (4: «Valutazione tecnica», «Statistiche»), mono con spaziatura 1,5 invece di 2,4 (3: «Stock score»). In la foto «STOCK SCORE» e «VALUTAZIONE TECNICA» sono impilate, stessa larghezza, con due caratteri e una sola icona. La distanza del titolo dal bordo scheda ha 34 coppie x,y diverse.
- **Che cosa comporta:** L'occhio non puo' usare la forma del titolo per capire dove comincia una scheda; due punteggi gemelli sembrano di importanza diversa.
- **Proposta:** Una sola intestazione: `SectionTitle` (dopo T3) in un contenitore `px-4 pt-3 pb-2`. Portarci i circa 20 titoli elencati in «dove», ognuno con la sua icona (Valutazione tecnica: Gauge; Statistiche: Sigma; Composizione: PieChart; Correlazioni: Grid3x3). Dentro la scheda le sezioni usano solo `TESTATA_COLONNA` di lib/stileScheda.ts, gia' in 10 file. Cambiare anche `TESTATA_SCHEDA` a `px-4 pt-3 pb-2`, cosi' le schede a p-0 e quelle a p-4 allineano il titolo alla stessa x.
- **Secondo controllo (in parte):** Rimisurate sei pagine: 29 titoli mono 14,9 con spaziatura 2,4; 1 mono con 1,5 («Stock score»); 2 sans 12 maiuscoli («Valutazione tecnica», «Statistiche»); 5 sans 14,9/600; 9 sans 17/600 (macro e diagnostica). Quindi cinque fatture vere. Le «27 combinazioni» contano anche prezzi, ticker e comandi che per caso sono il primo testo della scheda. «Stock score» e «Valutazione tecnica» impilate con due stili: vero, visto in foto. Il disallineamento piu' visibile e' nella scheda titolo; macro e diagnostica si aprono 8 e 36 volte in 60 giorni.
- **Correzione alla proposta (vale questa):** Partire dalla coppia di punteggi della scheda titolo: SectionTitle con icona Gauge su «Valutazione tecnica» e la stessa spaziatura su «Stock score». Poi mercati e indice, poi macro e diagnostica. Non cambiare TESTATA_SCHEDA: le liste che scorrono fino al bordo hanno righe a px-3 e il titolo finirebbe disallineato dalle proprie righe. Attenzione al gate e2e: trova le schede per testo del titolo, quindi le etichette restano identiche.
- **Già noto:** A-18 e B-07, chiusi solo in parte: ancora veri

### Fetta 2: Una testata di tabella

Piccola, grigia, numeri a destra; si parte da segnali, screener e fondi.

#### design/T10 — Ogni tabella ha una testata diversa; quella dello screener e' piu' grande dei dati e del titolo di scheda

Impatto 3/5 · sforzo S

- **Dove:** components/stocks/StockBrowserTable.tsx:247,574,633,683 (`text-base uppercase tracking-wide font-semibold`); components/ui/table.tsx (TableHead `h-10 px-2 font-medium`); 182 `<th>` in 36 file contro 26 `TableHead` in 2
- **Misura:** Testate lette dal DOM: 17 ricette. Screener 17px/600 maiuscolo sopra celle da 14,9px; segnali 12/600 maiuscolo con spaziatura 1,4; mercati 12,8/500 minuscolo; esiti 12,8/700; fondi 13/700 maiuscolo; motore 17/600 e 14,9/600. La sola scheda titolo ne ha quattro. In la foto le parole TICKER, SETTORE, PREZZO sono l'elemento piu' forte della pagina, e l'ultima colonna e' gia' tagliata a 1440.
- **Che cosa comporta:** Nello screener (45 aperture) la testata ruba larghezza alle colonne e attira l'occhio prima dei dati.
- **Proposta:** Una ricetta: `h-9 px-2 text-xs font-semibold text-muted-foreground`, minuscolo con iniziale maiuscola, numeri a destra, colonna ordinata in `text-foreground` con la freccia. Metterla come costante `TESTATA_TABELLA` in lib/stileScheda.ts e nel primitivo TableHead, poi applicarla alle tabelle a mano. Prima StockBrowserTable (cambiare quattro righe da `text-base uppercase tracking-wide` a `text-xs`), poi le quattro della scheda titolo. Il rigo unico resta garantito da index.css.
- **Secondo controllo (in parte):** Screener: testate a 17px/600 maiuscole sopra celle da 14,9; si vede in foto che dominano. Altre lette: segnali 12/600, mercati 12,8/500, esiti 12,8/700, fondi 13/700, motore 17/600; titolo quattro ricette. Prova iniettata a 12px minuscolo: la tabella dello screener scende da 1.344 a 1.216px su 1.132 disponibili. Quindi migliora, ma l'ultima colonna resta in parte fuori. I `<th>` nel codice, col mio conteggio, sono 165.
- **Correzione alla proposta (vale questa):** Fare subito lo screener (righe 247, 574, 633, 683 di StockBrowserTable.tsx e le altre testate con la stessa stringa) e le quattro della scheda titolo; il resto quando si tocca la pagina. Per far entrare tutto a 1440 mancano ancora 84px: ridurre anche `px-3` a `px-2` nelle celle. Tenere le testate su un rigo, richiesta dell'utente, e il ticker fisso.
- **Già noto:** B-44; FA-174 dice «non fatta: Table con densita'»

### Fetta 3: Meno grassetto in home

Ticker e cifra che ordina; il resto normale.

#### design/T6 — In home meta' del testo e' in grassetto, quindi niente risalta

Impatto 2/5 · sforzo M

- **Dove:** 592 `font-semibold` in 164 file, 159 `font-bold` in 67, 186 `font-medium` in 83; in home soprattutto components/dashboard/MarketPulseJumbotron.tsx:316,322,545,602, TopMoversCard.tsx, OperazioniFondiCard.tsx
- **Misura:** Caratteri con peso 500 o piu': home 57% a 1440 e 61% su telefono, segnali 59% e 63%, titolo 45%; mercati 27% e posizioni 27%, che infatti si leggono meglio. In piu' su Windows 500 e 600 sono lo stesso carattere: larghezza identica, 418,4px, e in entrambi i casi Segoe UI Semibold. Quindi `font-medium` sul PC e' un semibold; su Android (Roboto) puo' uscire diverso, non misurato.
- **Che cosa comporta:** Ticker, prezzo, variazione, etichetta e pastiglia hanno tutti lo stesso peso: in una riga di «I piu' mossi» l'occhio non ha un punto d'ingresso. I 186 «medium» pensati come via di mezzo sul PC gridano come gli altri.
- **Proposta:** Regola per riga di lista: 600 solo al ticker e alla cifra per cui la lista e' ordinata; 400 a prezzo, volume, nome, data. Etichette in maiuscoletto a 500 o 600 ma sempre in `text-muted-foreground`. Togliere `font-medium` dai testi che non sono comandi (corpo, nomi di fondi, celle) e portarlo a 600 dove serve davvero. Cominciare da MarketPulseJumbotron (nomi di indici, materie prime ed ETF a 400), TopMoversCard e LiveVolumeMoversCard. Obiettivo misurabile: sotto il 40% in home con La prova.
- **Secondo controllo (in parte):** Quota di testo visibile con peso 500 o piu', mia misura senza i testi per lettori di schermo: home 51% a 1440 e 56% su telefono, titolo 45% e 47%, mercati 23%, posizioni 27%. L'analista dava 57% e 61%. Segnali 66% a 1440 e 42% su telefono nella vista Segnali. La sostanza regge, i numeri erano alti. La coincidenza di 500 e 600 su Windows e' leggibile nel suo script ma non l'ho rimisurata.
- **Correzione alla proposta (vale questa):** Limitarla alle liste della home (MarketPulseJumbotron, TopMoversCard, LiveVolumeMoversCard): 600 a ticker e cifra che ordina, 400 a nome e volume. Il prezzo puo' restare a 500. Niente caccia ai 186 `font-medium` in tutta l'app. Obiettivo: home sotto il 40% con lo stesso conteggio.
- **Già noto:** B-08 per l'uso intercambiabile dei pesi; nuovi la misura e il fatto che 500 e 600 coincidono su Windows

### Fetta 4: Margini uguali

Un contenitore di pagina solo, con la stessa larghezza e gli stessi margini.

#### design/T12 — Margini e larghezza cambiano da pagina a pagina: il bordo dei contenuti salta di 25-46px

Impatto 2/5 · sforzo S

- **Dove:** pages/MacroDetailPage.tsx:183 (`max-w-6xl mx-auto p-6 space-y-6`); pages/SectorDetailPage.tsx:92,130 (`p-4 sm:p-6 max-w-[1400px]`); components/alert/OutcomesView.tsx:277 e components/setups/SetupsView.tsx:393 (`max-w-5xl`); pages/SectorsOverviewPage.tsx:103,122,136 (`space-y-6`); il margine comune sta gia' in components/Layout.tsx:492
- **Misura:** A 1440 le schede vanno da x 281 a 1415 in quasi tutte le pagine, da 306 a 1389 in macro e settore (margine doppio), da 281 a 1369 in formazione ed esiti: passando da Segnali a Esiti, due linguette della stessa pagina, il bordo destro si sposta di 46px. Su telefono la scheda e' larga 350px ovunque, 316 in settore e circa 298 in macro, dove il titolo si taglia in «US CPI …». Spazio verticale fra schede: 13 nel titolo, 17 in home e mercati, 21 nel motore, 26 in macro e settori, 9 e 13 in formazione.
- **Che cosa comporta:** Il contenuto si muove quando si cambia linguetta o si entra in un dettaglio, e sul telefono macro spreca il 15% della larghezza.
- **Proposta:** Scala di spazi con tre ruoli: fra schede `gap-4`/`space-y-4` (17px; `gap-3` nella sola scheda titolo, densa), dentro la scheda `p-4`, fra righe e tessere `gap-2`. Togliere `p-*`, `mx-auto` e `max-w-*` dalle due pagine di dettaglio; togliere `max-w-5xl` da OutcomesView e SetupsView e mettere `max-w-prose` sui soli paragrafi; `space-y-6` a `space-y-4` in SectorsOverviewPage e MacroDetailPage.
- **Correzione alla proposta (vale questa):** Ok. Togliendo `max-w-5xl` da esiti e formazione controllare le righe con testo a sinistra e numero a destra, che si allungano; il tetto a 2.400px di Layout resta.
- **Già noto:** no (B-21, B-22 e B-23 toccano larghezze e spaziature, non questi casi verificati)

### Fetta 5: Sette grandezze di testo

I sette nomi e il censimento delle grandezze scritte a mano (oggi circa 560 in 131 file), che può solo scendere; si converte la cartella della scheda titolo. Le altre quando una voce tocca il file.

#### design/T5 — Ventiquattro corpi di testo, molti a meno di un pixel l'uno dall'altro

Impatto 2/5 · sforzo L

- **Dove:** tailwind.config.js (nessun `fontSize`); 1.683 classi di corpo sotto src, le piu' usate: text-xs 597, text-sm 418, text-[0.7059rem] 226 in 84 file, text-[0.6765rem] 140 in 59, text-[0.6471rem] 84 in 36, text-[0.7647rem] 50 in 25
- **Misura:** conta.py sul codice: 24 valori distinti. Sullo schermo la home ne mostra 15 e la scheda titolo 15: 11,0 / 11,1 / 11,5 / 12,0 / 12,5 / 12,8 / 13,0 / 13,5 sono otto gradini in 2,5px. Il 63% dei caratteri della home sta sotto 13px. Prova iniettata su 7 pagine: corpi in home da 15 a 10 a 1440 e da 15 a 9 su telefono, calendario da 9 a 4; testi tagliati invariati (un solo caso in piu', calendario desktop), nessun elemento nuovo oltre il bordo, altezza +0,1% a 1440 e +4% nella home da telefono.
- **Che cosa comporta:** Differenze che non si leggono come gerarchia ma come imprecisione; chi aggiunge una scheda sceglie a occhio e il numero cresce (i valori arbitrari erano 19 a novembre).
- **Proposta:** Sette nomi in `theme.extend.fontSize`, con interlinea inclusa: `nota` 0.6765rem/1rem (pastiglie, note a pie', assi); `xs` 0.75rem/1.125rem (etichette, metadati, testate di tabella); `sm` 0.875rem/1.25rem (corpo e celle); `base` 1rem/1.5rem (testo lungo, nome del titolo in riga); `titolo` 1.25rem/1.625rem (h1 di pagina); `cifra` 1.5rem/1.75rem (valore principale di una tessera); `cifra-xl` 2.625rem/1 (prezzo e valore del conto). Pesi: 400 corpo, 600 identita' e valori, 700 solo cifra e cifra-xl. Conversione meccanica: 0.6471/0.65/0.6765/0.6875 a `nota` (232 usi); 0.7/0.7059/0.7353/0.7647 a `text-xs` (289); 0.7941/0.8235/0.8529/0.95 a `text-sm` (25, tranne il titolo di scheda T3). A ondate: components/stock, components/dashboard, poi il resto. Stringere corpiMinimi.test.ts: nessun `text-[…rem]` fuori da un elenco che scende.
- **Correzione alla proposta (vale questa):** Ok a ondate, ma non ridefinire l'interlinea di `text-xs` (circa 600 usi): tenere 1rem, perche' allunga la home da telefono che e' gia' di 37 schermate. Definire i nomi nuovi (`nota`, `titolo`, `cifra`, `cifra-xl`), vietare i valori arbitrari nuovi con il censimento, e convertire una cartella per volta quando la si tocca per altro.
- **Già noto:** B-01, B-10; FA-174 dice esplicitamente «non fatta: scala tipografica con nome»

## Rimedio già provato in una copia

Differenze rispetto al commit `5411b5f3`, provate a schermo il 30/12 (`tsc -b` pulito, misure prima e dopo a
375, 768, 1440, 1920 e 2560 px). Non hanno test e non sono passate dal gate: sono un punto di
partenza, non la soluzione da incollare.

```diff
--- a/frontend/src/components/ui/section-title.tsx
+++ b/frontend/src/components/ui/section-title.tsx
@@ -91,9 +91,9 @@
           // density of cards on the detail pages — bumping a single size
           // here cascades to every SectionTitle uniformly per the
           // single-source-of-truth contract above.
-          "flex items-center min-w-0 gap-2 text-sm tracking-[0.16em]",
+          "flex items-center min-w-0 gap-2 text-[0.8235rem] leading-5 tracking-[0.04em]",
           tone,
-          "font-mono font-semibold uppercase",
+          "font-semibold uppercase",
         )}
       >
         <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
```

```diff
--- a/frontend/src/components/ui/metric-tile.tsx
+++ b/frontend/src/components/ui/metric-tile.tsx
@@ -38,7 +38,7 @@
             e' l'identita' della metrica, e quando lo spazio manca cede la
             decorazione, non l'etichetta (CLAUDE.md). Trovato nel collaudo in
             browser del 2026-09-16. */}
-        <div className="flex items-start gap-1 text-[0.6765rem] uppercase tracking-wider text-muted-foreground font-mono">
+        <div className="flex items-start gap-1 text-[0.6765rem] uppercase tracking-wider text-muted-foreground">
           <span className="min-w-0 break-words leading-snug">{label}</span>
           {note && <InfoHint label={label} text={note} />}
         </div>
```

## Rischi

- Un cambio di grandezza sposta le altezze riservate: CLS e layout a ogni fetta, una cartella per volta, mai in blocco.

## Criteri di accettazione

- Un solo carattere per i titoli di scheda.
- Una sola testata di tabella, sul modello di quella di Mercati.
- Le grandezze di testo scritte a mano, contate sul sorgente, possono solo scendere; nella scheda titolo sono zero.
- Il bordo dei contenuti sta nello stesso punto in ogni pagina.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Titoli delle schede nel carattere dell'app**, non in quello da terminale. Scelta predefinita: sì.
- **Intestazioni di tabella piccole e grigie ovunque.** Nello screener cambia una richiesta passata dell'utente, già portata fra le decisioni di FA-236: qui vale la risposta data là. Scelta predefinita: sì.
- **In home il grassetto solo su ticker e cifra che ordina la lista.** Scelta predefinita: sì.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Nessun `aria-sort` sulle tabelle ordinabili piu' usate: 0 su 10 intestazioni nello screener, 0 su 8 nei segnali, 0 su 10 nella home (Mercati e Settori lo hanno).** `aria-sort={active ? (sortDir === "desc" ? "descending" : "ascending") : "none"}` sul `<th>`, come in SectorReturnsTable:101. (frontend/src/components/stocks/StockBrowserTable.tsx:247; components/AlertsTable.tsx, intestazioni; tabella «Ampiezza per indice» della home. E-03 ancora aperto li')
- **Una scheda non e' un titolo: la pagina AAPL ha 14 schede e un solo titolo (h1), quindi non si salta da una sezione all'altra.** Prop `livello` (2 o 3, predefinito 2) che rende `<h2>` o `<h3>` con le stesse classi. Nessun cambio visivo. (frontend/src/components/ui/section-title.tsx:100 (l'etichetta e' uno `<span>`))
- **I testi degli assi restano a 11px su monitor grandi.** A 2560 tutto cresce a 12,3px o piu' e gli assi no (270 caratteri a 11px in Mercati). In SVG usare `style={{ fontSize: "0.6765rem" }}`; nei canvas leggere il corpo radice e calcolare Math.round(radice * 0.7). (components/ui/grafico-svg.tsx:217,223,229 (`fontSize={11}`); PriceChart.tsx:256; MarketChart.tsx:96)
- **Centodieci pastiglie scritte a mano con 65 ricette.** Tre forme in Badge: `stato` (rounded, text-nota, 600, px-1.5 py-0.5, fondo tinto), `contorno` (stesso con bordo, senza fondo), `conteggio` (rounded-full). Il tono si passa da lib/toni.ts. Convertire quando si tocca il file. Gia' noto: B-41. (63 file; `Badge` usato solo in 2 (components/ui/badge.tsx))
- **Sedici raggi, quattro per lo stesso ruolo.** Scheda `rounded-xl`, tessera e campo `rounded-md`, pastiglia e cella `rounded`, punti e barre `rounded-full`. `rounded-lg` interno a `rounded-md`, `rounded-sm` a `rounded`. Gia' noto: B-29. (198 `rounded`, 156 `rounded-md`, 71 `rounded-lg`, 25 `rounded-sm`, 14 `rounded-xl`)
- **Una quindicina di componenti «tessera con etichetta e valore» diversi.** Un componente `Dato` con etichetta (text-xs 600 muted), valore (base, titolo o cifra), nota (text-nota). Cominciare dalle due `Tessera` gemelle di components/markets. (ContoEtoroHero.tsx:80, StatisticheMercato.tsx:22, ComposizioneIndice.tsx:26, MacroAnalisiCard.tsx:27, DiarioEtoroCard.tsx:41, EtoroPortafoglioCard.tsx:44, PortfolioSummary.tsx:45, EngineHealthPanel.tsx:176, ScanLogPanel.tsx:122, DataHealthCard.tsx:38, InfraCard.tsx:44, Metrica.tsx:8, SetupDetailDialog.tsx:60, MacroDetailPage.tsx:593)
- **Etichette in maiuscoletto con 62 combinazioni.** Due ricette in lib/stileScheda.ts: `TESTATA_COLONNA` (gia' c'e') e `ETICHETTA_DATO` = `text-xs text-muted-foreground`, senza maiuscole. Il maiuscolo resta a titolo di scheda e sezione. Gia' noto: B-04. (253 stringhe con `uppercase`)
- **Icone in 53 misure.** Dentro testo `nota` e `xs`: h-3.5; accanto a `sm` e titoli di scheda: h-4; h1: h-6. Eliminare h-3 per le icone (resta per i segni di direzione). Gia' noto: B-49. (`h-3` 137, `h-3.5` 127, `h-4` 91 usi)
- **Tabelle ordinabili principali senza `aria-sort` (E-03).** Lo stesso attributo già usato in TabellaPanoramica.tsx:71. (frontend/src/components/AlertsTable.tsx:160-195, frontend/src/components/stocks/StockBrowserTable.tsx:242, BreadthMatrixTable.tsx, InstitutionalsPage.tsx, SectorDetailTables.tsx)
- **Due testi sotto 11px: richiamo a 8,6px nella home e motto del login a 10,2px su telefono.** `text-[0.6875rem] leading-none` sul richiamo; `.login-brand-caption` a.75rem. (frontend/src/components/dashboard/BreadthMatrixTable.tsx (il `<sup>` accanto agli indici), frontend/src/pages/LoginPage.css:26)
- **Le intestazioni ordinabili della tabella del settore non si usano da tastiera.** `<button>` dentro il `<th>` e `aria-sort`: oggi zero intestazioni su 12 ricevono il focus. `aria-sort` anche in StockBrowserTable.tsx:247. Resto di E-03 ed E-05. (frontend/src/components/sectors/SectorDetailTables.tsx:383-397)
- **Righe di tessere con l'ultima spaiata e metà riga vuota su tablet: Segnali (3 tessere su 2 colonne), Studio, Macro, tappe dei mercati.** Regola unica: con un numero dispari di tessere usare tre colonne già da md («md:grid-cols-3») oppure far occupare la riga all'ultima («[&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1»). (griglie a due colonne sotto lg; per esempio frontend/src/components/macro/MacroAnalisiCard.tsx:69)

## Piano a fette

- [ ] Fetta 1 — I titoli delle schede: Un componente solo, nel carattere dell'app; via le sei fatture diverse; file: `frontend/src/components/ui/section-title.tsx`, `frontend/src/components/ui/metric-tile.tsx`, `frontend/src/components/stock/StockScoreCard.tsx`, `frontend/src/components/stock/StockTechnicalCard.tsx`, `frontend/src/components/dashboard/ContoEtoroHero.tsx`, `frontend/src/components/markets/StatisticheMercato.tsx`, `frontend/src/components/markets/ComposizioneIndice.tsx` e altri 4 citati nei rilievi; test: test sul sorgente: nessun titolo di scheda fuori dal componente; ~180 righe
- [ ] Fetta 2 — Una testata di tabella: Piccola, grigia, numeri a destra; si parte da segnali, screener e fondi; file: `frontend/src/components/stocks/StockBrowserTable.tsx`, `frontend/src/components/ui/table.tsx`; test: vitest sul componente; gate «un'intestazione di tabella sta su un rigo»; ~300 righe
- [ ] Fetta 3 — Meno grassetto in home: Ticker e cifra che ordina; il resto normale; file: `frontend/src/components/dashboard/MarketPulseJumbotron.tsx`, `frontend/src/components/dashboard/TopMoversCard.tsx`, `frontend/src/components/dashboard/OperazioniFondiCard.tsx`; test: conteggio sul testo reso: sotto il 25% in grassetto (oggi oltre la metà); ~150 righe
- [ ] Fetta 4 — Margini uguali: Un contenitore di pagina solo, con la stessa larghezza e gli stessi margini; file: `frontend/src/pages/MacroDetailPage.tsx`, `frontend/src/pages/SectorDetailPage.tsx`, `frontend/src/components/alert/OutcomesView.tsx`, `frontend/src/components/setups/SetupsView.tsx`, `frontend/src/pages/SectorsOverviewPage.tsx`, `frontend/src/components/Layout.tsx`; test: gate: il bordo sinistro dei contenuti coincide su tutte le rotte; ~120 righe
- [ ] Fetta 5 — Sette grandezze di testo: I sette nomi e il censimento delle grandezze scritte a mano (oggi circa 560 in 131 file), che può solo scendere; si converte la cartella della scheda titolo. Le altre quando una voce tocca il file; file: `frontend/tailwind.config.js`, `frontend/src/components/stock`; test: test sul sorgente che conta e può solo scendere; CLS; ~280 righe
