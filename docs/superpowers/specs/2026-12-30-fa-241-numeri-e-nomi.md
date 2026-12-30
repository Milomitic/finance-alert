# FA-241 — Un numero e un concetto si scrivono nello stesso modo in tutta l'app

**Stato:** pronta, da costruire a fette · **Priorità:** P2 · **Area:** Frontend  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** percorsi/P10, percorsi/P11

## Obiettivo

Virgola decimale e punto delle migliaia, a partire dalle pagine più aperte; un nome solo per ogni concetto; un controllo che impedisce di tornare indietro.

## Cosa NON fa

- Non arrotonda diversamente: cambia la scrittura, non il valore.
- Non traduce i nomi propri (RSI, MACD, EPS).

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

### Fetta 1: Il modulo dei formati e il controllo

Un modulo solo per prezzi, percentuali, importi, quantità e date; un test che conta le scritture a mano fuori da lì, con linea di base.

#### percorsi/P10 — Lo stesso numero cambia formato da una scheda all'altra, anche nella stessa riga

Impatto 3/5 · sforzo M · stesso difetto: design/T1, design/T2, riconciliazione/R7

- **Dove:** frontend/src/components/stock/StockHeader.tsx:279; frontend/src/components/stocks/StockBrowserTable.tsx:136, 476-502, 814-859; frontend/src/components/positions/RischioPosizioniCard.tsx:32 contro 36; frontend/src/components/sectors/SectorLensTable.tsx:49, 109; frontend/src/pages/InstitutionalDetailPage.tsx:40, 57-59, 176
- **Misura:** Contati sui testi resi a 1440. Scheda titolo: 74 percentuali col punto e 70 con la virgola; nell'intestazione «+$0,209 +0.06%»; P/E «38.07» in una scheda e «38,1» in un'altra; quattro formati di data («22/12/26», «28/12», «2026-11-02», «14 dic»), la stessa trimestrale scritta «02/11/26» e «2026-11-02». Settore 83 col punto e 62 con la virgola. Esplora 83 col punto, Macro 245, Screener 50 più «₩1134000,00». Fondo: «17,7%» e «17.68%» per la stessa posizione. Leva «×5,1» in home e «5,1×» in Posizioni, dove anche gli importi perdono il punto delle migliaia che hanno in home e nel diario. Home (361), Mercati (181) e Studio sono già coerenti.
- **Che cosa comporta:** L'occhio deve rileggere: con i due segni mescolati, un punto può essere migliaia o decimali. La pagina più aperta è la più mista.
- **Proposta:** Passare questi file da lib/numeri.ts (percentuale, segnato, volte) e gli importi da formatMoneyGrouped, senza decimali sopra 10.000 o per won e yen. Regola unica: virgola decimale, punto delle migliaia, meno tipografico, leva «×5,1». Nuovo lib/date.ts con due forme: «28 dic» nel testo (con l'anno se diverso) e «28/12/26» in tabella. Un test sulla sorgente con tetto decrescente ai toFixed fuori da questi file. Ordine: scheda titolo, Screener, Posizioni, poi gli altri.
- **Correzione alla proposta (vale questa):** Ok, con una correzione: numeri.volte() scrive «5,1×», quindi per avere «×5,1» sulla leva non va usata quella funzione, oppure si lascia «×N» alla leva e «N×» ai rapporti (volume, multipli) come regola dichiarata. Partire da StockHeader.tsx:279 e StockBrowserTable, che da soli tolgono il grosso di ciò che si vede.
- **Già noto:** F7 e FA-177 (chiuso, ma ha coperto solo la home e le valute)

### Fetta 2: Le righe che mescolano punto e virgola

I cinque file in cui i due formati stanno nella stessa riga.

#### percorsi/P10 — vedi fetta 1

### Fetta 3: La scheda titolo

La cartella della pagina più aperta passa tutta dal modulo (circa 75 righe). Il resto dell'app si converte quando una voce tocca il file.

#### percorsi/P10 — vedi fetta 1

### Fetta 4: Un nome per ogni cosa

Elenco dei termini in un file solo; scheda titolo tutta in italiano.

#### percorsi/P11 — Lo stesso concetto cambia nome da pagina a pagina, e la scheda titolo resta mezza in inglese

Impatto 2/5 · sforzo M

- **Dove:** frontend/src/lib/nav.ts; frontend/src/pages/SectorsOverviewPage.tsx:104, 123; frontend/src/pages/SectorDetailPage.tsx:106, 142; frontend/src/components/stock/StockScoreCard.tsx; frontend/src/components/stock/MicroDataCard.tsx; frontend/src/components/stock/DrawingToolbar.tsx:32-34; frontend/src/pages/InstitutionalDetailPage.tsx:76, 82
- **Misura:** Il punteggio di qualità ha sei nomi: «Stock score» (titolo), «Score» (screener), «Qualità» (Esplora), «Score medio universo», «score composito», «Classifica qualità» (home). La pagina «Esplora» si chiama «Settori» nel ritorno e perfino mentre carica (righe 104 e 123). I formandi sono «Segnali», «In formazione» e «Setup». Le azioni dei fondi: «riduzione» in elenco, «Reduce» e «Add» nel dettaglio. «Bullish» accanto a «Neutrale», «CONSERVATIVE» accanto a «PRUDENTE». Etichette inglesi distinte, conteggio largo con nomi propri compresi: titolo 80, ETF 43, home 40, Esiti 19, Screener 17. Nella scheda titolo il grafico dice «1G 1S 1M» e i riquadri accanto «1D 1W 1M».
- **Che cosa comporta:** Non è chiaro se due nomi siano due misure diverse. Chi impara un controllo lo ritrova con altre sigle nella pagina dopo.
- **Proposta:** Un nome per cosa: «Qualità» ovunque per il punteggio; «Esplora» in titolo e ritorno; «In formazione» per i setup; «Nuova, Aumento, Riduzione, Uscita» per i fondi; «rialzista, ribassista, neutrale» per la direzione; «titoli», non stock; «trimestrali», non earnings; «Avviso di prezzo» e «Linea orizzontale» nel menu dei disegni. Nella scheda titolo: Fondamentali, Valutazione, Analisti, Operazioni degli insider, Notizie; sigle P/E, EPS, ROE restano, con la spiegazione al tocco. Gli indirizzi non cambiano. Tenere i nomi in un solo file, lib/lessico.ts.
- **Secondo controllo (in parte):** Confermati nel codice: «Stock score» (StockScoreCard:652, 712), «Score» (StockBrowserTable:54), «Qualità» (SectorLensTable:115), «Score medio universo» (SectorsOverviewPage:161), «Classifica qualità» (TopPicksCard:174); «Settori» in SectorsOverviewPage:123 e nei ritorni di SectorDetailPage:106 e 142; «Add» e «Reduce» in InstitutionalDetailPage; «H-line» e «Set alert» in DrawingToolbar; «1G 1S 1M» accanto a «1D 1W 1M» nella foto di AAPL; «CONSERVATIVE» nello Screener e nel titolo, «PRUDENTE» in home. Una precisazione: la riga 104 di SectorsOverviewPage dice «Esplora», quella sbagliata è solo la 123. I conteggi di etichette inglesi per pagina non li ho rifatti, e comprendono nomi propri.
- **Correzione alla proposta (vale questa):** Fare prima le incoerenze vere (stesso concetto, due nomi): Qualità, Esplora, azioni dei fondi, sigle dei periodi, Prudente. Sono poche stringhe, sforzo S. La traduzione completa della scheda titolo è gusto più che difetto per un lettore esperto: tenerla separata. lib/lessico.ts solo per i nomi usati in più file. Cercare prima i test, anche e2e, che localizzano le schede per titolo.
- **Già noto:** C-47, C-64, D-73, A-17; in parte chiusi con FA-176 e FA-177, questi restano

## Rischi

- `toLocaleString('it-IT')` non mette il punto ai numeri di quattro cifre se non si passa `useGrouping: "always"`.
- Un cancello che nasce rosso viene spento: linea di base dei casi esistenti (288 righe in 96 file), che può solo scendere. Portarla a zero non è un obiettivo di questa voce.

## Criteri di accettazione

- Nella scheda titolo, nello screener, in Posizioni e nel dettaglio di un fondo nessuna riga mescola punto e virgola decimali.
- Il conteggio dei `toFixed` a schermo fuori dal modulo può solo scendere; quelli delle coordinate SVG non contano.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Nomi scelti**: Qualità (non «Stock score»), Forza, Probabilità, Segnale. Scelta predefinita: questi; l'elenco completo sta nella prima fetta.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Titoli di scheda ancora in inglese nella pagina piu' usata.** Stock score: «Qualita'»; Fundamentals: «Fondamentali»; Valuation & Quality: «Valutazione»; News: «Notizie»; Analyst: «Analisti»; Insider transactions: «Operazioni degli insider»; RSI distribution: «Distribuzione RSI». Con i titoli corti spariscono anche i tagli. Gia' noto: C-47. (StockScoreCard.tsx:650, FundamentalsCard, MicroDataCard, NewsCard, AnalystTargetCard, InsidersAnalystCard; home «RSI distribution per indice»)
- **Timeframe con due nomi nella stessa schermata.** Usare ovunque 1h, 1G, 1S, 1M. (components/stock/TechnicalKpiCard.tsx (1H 1D 1W 1M) contro RangeSelector.tsx (1h 1G 1S 1M))
- **Importi con segno, date e simboli scritti in modi diversi.** Due formati: «28 dic» nelle liste, «28/12/26» nelle tabelle; niente ISO a schermo. (ConfrontiTitoloCard (2026-11-02), StockAlertsHistoryCard (23/12/26), AnalystActionsCard (28 dic), calendario (intervallo in formato ISO))
- **Capitalizzazioni con decimali diversi per la stessa cifra.** Un solo formattatore: 2 decimali su T, 1 su B, 0 su M; nessuno spazio prima della lettera. (lib/money.ts:180-184 (2 decimali) e :216-219 (1 sui miliardi); ConfrontiTitoloCard scrive «5,0 T», MicroDataCard «$5,02T»)
- **Nella ricerca le percentuali hanno il punto e il trattino corto (-1.95%), nel resto dell'app virgola e segno meno (−1,02%).** Usare la funzione di formato comune e togliere le emoji rimaste nelle intestazioni (:531, :542); «8 stocks» diventa «8 titoli». (frontend/src/components/NavbarSearch.tsx:256,317,367)
- **Restano parole inglesi: «Movers», «Volume spike», «RSI distribution per indice», «Closed», «Bullish», «Upgrade/Downgrade».** «Chi muove il conto», «Picchi di volume», «RSI per indice» (che a 1440 non si taglia più), «Chiuso», «Rialzista», «Alzato/Abbassato». (ContoEtoroHero.tsx (Movimenti), MarketEventsRail.tsx, RsiHistogramCard.tsx:62, MarketStateBadge.tsx, MarketBreadthBand.tsx, AnalystActionsCard.tsx (AZIONE))
- **Dettaglio indice: numeri e sigle in due lingue nella stessa pagina (7.412,48 e 7406.85; 1G/1S nel selettore e 1D/1W nella scheda KPI).** `localization.priceFormatter` con Intl it-IT nei tre grafici e intestazioni 1h, 1G, 1S, 1M. Già aperto come F7/FA-177 per i numeri. (frontend/src/components/market/MarketChart.tsx; scheda KPI in frontend/src/pages/MarketDetailPage.tsx:395-411)
- **Lo stesso punteggio si chiama Score, Qualità e «score composito».** «Qualità» ovunque: «Distribuzione della Qualità», «Migliori 5 per Qualità», «Peggiori 5 per Qualità». C-35, ancora vero. (StockBrowserTable.tsx:636, StockFiltersCard.tsx (campo Score), SectorDistributionCards.tsx:33, SectorDetailPage.tsx:268-270)
- **Etichette in inglese nei filtri, nel rischio e nel panorama dell'indice.** Industria, Borsa, Rischio, Prudente / Moderato / Aggressivo, «Capitalizzazione (mld $)», «N titoli», «Salgono/scendono», «Neutro». C-35. (StockFiltersCard.tsx:398-402, screenerColumns.ts, IndexPanoramaCard.tsx)
- **Punto e virgola decimali nella stessa riga.** «HK$63,75» sta accanto a «-0.62%», «0.3×» e «56.1». Passare dalle funzioni di lib/numeri.ts, con il meno tipografico. F7, ancora aperto. (StockBrowserTable.tsx:484, :814, :836, :859; frontend/src/lib/sectorPerformance.ts:60)
- **I prezzi in won si leggono male: «₩1134000,00».** Separatore delle migliaia da 1.000 in su e zero decimali per KRW e JPY: «₩1.134.000». (frontend/src/lib/money.ts (`formatMoney`))
- **Numeri in tre formati nella stessa pagina: «7.1%» accanto a «0,5 ATR», migliaia col punto nel Diario e senza nel conto, «-0.13 R».** Usare percentuale() e numero() di lib/numeri e formatMoneyGrouped in tutta components/positions. D-37 risulta chiusa ma ne resta un pezzo. (frontend/src/components/positions/RischioPosizioniCard.tsx:32 (pct con toFixed); DiarioEtoroCard.tsx (r_reale.toFixed); formatMoney contro formatMoneyGrouped)
- **Due formati numerici mescolati, anche nella stessa tabella: Sorpresa «+5.8%» accanto a Seduta «−1,9%»; in pagina 164 numeri col punto e 195 con la virgola. Date ISO «2026-11-02» contro gg/mm/aa altrove.** Passare tutti da lib/numeri.ts e da un solo formato data. È F7, ancora aperto: cominciare da questa pagina. (frontend/src/components/stock/ConfrontiTitoloCard.tsx:89 e :94, StockHeader.tsx, MicroDataCard.tsx, lib/ohlcLegend.ts, FundamentalsCard.tsx)
- **Titoli in inglese e in due stili: «Stock score», «Fundamentals», «Valuation & Quality», «Analyst», «Recommendation», «Insider transactions», «Prev close», «Set alert», «H-line» accanto a «Profilo società» e «Valutazione tecnica» (l'unico in un altro carattere).** Qualità, Tecnico, Fondamentali, Valutazione, Analisti, Giudizi, Operazioni degli insider, Chiusura precedente, Avviso di prezzo, Orizzontale; tutti con SectionTitle (C-47, ancora vero). (StockScoreCard.tsx, StockTechnicalCard.tsx, FundamentalsCard.tsx, MicroDataCard.tsx, AnalystTargetCard.tsx, InsidersAnalystCard.tsx, StockHeader.tsx:306, DrawingToolbar.tsx)

## Piano a fette

- [ ] Fetta 1 — Il modulo dei formati e il controllo: Un modulo solo per prezzi, percentuali, importi, quantità e date; un test che conta le scritture a mano fuori da lì, con linea di base; file: `frontend/src/components/stock/StockHeader.tsx`, `frontend/src/components/stocks/StockBrowserTable.tsx`, `frontend/src/components/positions/RischioPosizioniCard.tsx`, `frontend/src/components/sectors/SectorLensTable.tsx`, `frontend/src/pages/InstitutionalDetailPage.tsx`; test: unit: quattro cifre, negativi, zero, `null`, valute senza decimali; il conteggio può solo scendere; ~220 righe
- [ ] Fetta 2 — Le righe che mescolano punto e virgola: I cinque file in cui i due formati stanno nella stessa riga; file: `frontend/src/components/stock/StockHeader.tsx`, `frontend/src/components/stocks/StockBrowserTable.tsx`, `frontend/src/components/positions/RischioPosizioniCard.tsx`, `frontend/src/pages/InstitutionalDetailPage.tsx`; test: vitest sulle righe con numeri misti; i test che aspettano il punto decimale si aggiornano; ~200 righe
- [ ] Fetta 3 — La scheda titolo: La cartella della pagina più aperta passa tutta dal modulo (circa 75 righe). Il resto dell'app si converte quando una voce tocca il file; file: `frontend/src/components/stock`; test: vitest sulle schede; il conteggio scende; ~280 righe
- [ ] Fetta 4 — Un nome per ogni cosa: Elenco dei termini in un file solo; scheda titolo tutta in italiano; file: `frontend/src/lib/nav.ts`, `frontend/src/pages/SectorsOverviewPage.tsx`, `frontend/src/pages/SectorDetailPage.tsx`, `frontend/src/components/stock/StockScoreCard.tsx`, `frontend/src/components/stock/MicroDataCard.tsx`, `frontend/src/components/stock/DrawingToolbar.tsx`, `frontend/src/pages/InstitutionalDetailPage.tsx`; test: vitest: i nomi superati non compaiono nelle pagine toccate; ~200 righe
