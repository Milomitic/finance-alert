# FA-225 — Un prezzo vecchio si dice vecchio, e «LIVE» si spegne quando il server tace

**Stato:** pronta, da costruire a fette · **Priorità:** P1 · **Area:** Dati e frontend  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** home/H1, stati/ST3, titolo/T10, home/VH2, home/VH3, stati/ST12

## Obiettivo

A schermo un prezzo è di adesso, è la chiusura dell'ultima seduta oppure porta la sua data. Una regola sola, in un posto solo.

## Cosa NON fa

- Non cambia le fonti delle quotazioni né i tempi di aggiornamento.
- Non scarta la chiusura di oggi delle borse già chiuse (Hong Kong, Tokyo): è il dato giusto.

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

### Fetta 1: Il server non serve una quotazione più vecchia della barra

`_warm_or_eod` rende l'ultima quotazione salvata qualunque età abbia, prima della chiusura in database. Se la sua data è precedente all'ultima barra si usa la barra.

#### home/H1 — Prezzi di otto giorni fa mostrati come quelli di adesso (ETF, Volumi, Preferiti)

Impatto 4/5 · sforzo S · stesso difetto: percorsi/P1, home/H6

- **Dove:** frontend/src/components/dashboard/MarketPulseJumbotron.tsx:871-876 (riga ETF); frontend/src/components/dashboard/LiveVolumeMoversCard.tsx:96-105 e 158; frontend/src/components/dashboard/PreferitiStrip.tsx:64-66. La regola giusta esiste già in frontend/src/components/stocks/StockBrowserTable.tsx:344-354 (le quotazioni STALE si scartano) e in StockHeader.tsx:126-131
- **Misura:** Risposte vere delle quotazioni registrate il 29/12 a Wall Street aperta: 73 su 142 sono dei giorni passati (72 del 21/12, una del 3/12) e il server le marca market_state=STALE con as_of_date. La home ignora quel segno. Riga ETF: 6 voci su 6 del 21/12. Volumi: SPY, QQQ, MU e SPCX del 21/12 sotto l'etichetta LIVE. Nella stessa pagina XYZ vale 42,38 (-6,37%) nella riga ETF e $38,10 (-3,88%) nei movers; YINN +2,60% in alto e -1,42% in basso; SPY +0,41% mentre l'S&P 500 fa -0,05%. Foto home_desktop_light_1/2/3.
- **Che cosa comporta:** All'apertura si leggono percentuali e segni sbagliati, colorati come veri. Per gli stessi titoli una risposta registrata nella stessa sessione era già fresca, quindi il giro successivo (15 s) probabilmente corregge: ma i primi secondi sono proprio quelli di un'occhiata da telefono.
- **Proposta:** Un helper unico in lib (es. quotazioneAttuale(q)): falso se c'è errore, prezzo nullo o market_state STALE con as_of_date precedente all'ultima seduta. Volumi: se falso, usare last_close e change_pct dell'istantanea (che sono del 28/12) senza pallino. ETF e Preferiti: mostrare il prezzo in grigio con la data («21/12») e nessuna percentuale colorata, finché arriva quello nuovo. Un test con due quotazioni STALE, una di oggi e una vecchia. Attenzione: LTMC.MI è STALE ma con data di oggi, quindi il criterio è la data, non il solo STALE.
- **Correzione alla proposta (vale questa):** Ok l'helper unico, ma nella home una regola simile c'è già: `fresh` in TopMoversCard.tsx (OPEN/PRE oppure as_of_date di oggi). Conviene estrarla in lib e usarla nei quattro punti, invece di aggiungerne una terza. Regola: scartare una quotazione STALE se la sua as_of_date è precedente alla data dell'ultima chiusura nota (l'istantanea o last_close), così nel fine settimana il venerdì resta valido. Volumi: ripiego su last_close e change_pct dell'istantanea. ETF e Preferiti: prezzo grigio con la data, senza percentuale.
- **Già noto:** no (la regola è scritta per lo screener, non applicata alla home)

### Fetta 2: Una funzione sola per la freschezza

`lib/freschezza.ts` rende tre esiti: viva, chiusura dell'ultima seduta, vecchia. Nasce dalla regola `fresh` di TopMoversCard e la usano ETF, Volumi, Preferiti e I più mossi.

#### home/H1 — vedi fetta 1

### Fetta 3: «LIVE» si spegne

Nella scheda titolo la scritta dipende dall'ultima risposta buona e dal suo orario, non dal solo stato del mercato; con la sessione finita o senza rete lo dice.

#### stati/ST3 — «LIVE» resta acceso all'infinito: dopo 10 minuti senza server, senza rete o con la sessione finita il prezzo è ancora dichiarato dal vivo

Impatto 4/5 · sforzo M

- **Dove:** components/stock/StockHeader.tsx:120, 131, 141 (`isMarketOpen` guarda solo `market_state`; `liveAge` finisce solo nel `title`); components/dashboard/MarketTickerTape.tsx:125; MarketPulseJumbotron.tsx:850 (il badge segue l'orologio, non i dati); TopMoversCard.tsx:522; LiveVolumeMoversCard.tsx:112; lib/marketPhase.ts
- **Misura:** La prova: pagina buona, poi 10 minuti di orologio con errori 500, con 401 e con rete assente. Su /stocks/AAPL, telefono e desktop, in tutti e tre i casi resta «LIVE» col pallino che pulsa e lo stesso prezzo, senza nessun avviso. In home, coi 500, il nastro conserva i pallini verdi. All'apertura con tutte le API guaste la home scrive «Wall Street aperta · LIVE» sopra indici tutti «—». L'età vera sta solo in un `title`, che su telefono non si apre mai.
- **Che cosa comporta:** In treno, durante un rilascio o con l'IP di casa cambiato guardi un prezzo fermo convinto che sia quello di adesso.
- **Proposta:** Una funzione sola in lib/marketPhase.ts: `faseMostrata(stato, fetched_at, ora)`, che rende «stale» se la quotazione ha più di 90 s (sei giri da 15 s) mentre lo stato è OPEN o PRE. La usano StockHeader (che ha già `useNowTick`), nastro, movers e volumi. Pastiglia nello stato fermo: «FERMO · 15:46», arancio, senza pulsazione, con l'ora scritta e non nel `title`. Nel nastro il pallino verde sparisce e compare l'ora. Nel battito la pastiglia accanto a «Wall Street aperta» diventa LIVE solo se almeno un indice ha una quotazione fresca; il titolo della sessione resta, perché è l'orologio. In Layout, sotto la testata, una fascia da 28px quando `onlineManager` dice assenza di rete: «Connessione assente · dati delle 15:46».
- **Correzione alla proposta (vale questa):** Ok con due modifiche. Misurare l'età su `dataUpdatedAt` di React Query, cioè sull'orologio del dispositivo, oltre che su `fetched_at`: un telefono con l'ora sfasata di oltre un minuto darebbe sempre o mai «fermo». Applicare la stessa regola al conto eToro, che interroga ogni 30 s, con soglia 120 s. La fascia «Connessione assente» va fatta insieme a ST6. Aggiungere un test con dato vecchio e market_state OPEN.
- **Già noto:** FP1 propone la fascia offline con una copia salvata; il «LIVE» sbagliato non è registrato

### Fetta 4: Etichette che dicono il vero

«Volume oggi» non mostra quello di ieri; un indice senza dato della seduta non scrive «0 su, 0 giù»; il motivo di una quotazione assente è quello vero; un vocabolario solo per la freschezza.

#### titolo/T10 — «Volume oggi» è il volume di ieri mentre la borsa è aperta

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/stock/MicroDataCard.tsx:218-227 (usa kpis.vol_today, cioè l'ultima barra giornaliera nel database); accanto, la legenda usa la barra viva di lib/liveOhlcvMerge.ts
- **Misura:** Registrazione del 29/12 con Wall Street aperta: AAPL «Volume oggi 22.68M», che è il volume esatto della barra del 28/12, mentre la legenda dello stesso schermo dice «Vol 1.65M». XYZ 162.85M contro 43.98M. Anche «Vol × avg20» (0.53× e 0.65×) è di ieri, ma la spiegazione dice «Volume scambiato nella sessione corrente».
- **Che cosa comporta:** A mercato aperto due volumi di «oggi» si smentiscono nella stessa pagina, e il rapporto con la media può far credere anomala o fiacca una seduta appena iniziata.
- **Proposta:** Etichetta legata alla data della barra: «Volume 28/12» quando l'ultima barra non è di oggi, «Volume oggi» solo quando lo è; stessa cosa per «Vol. su media 20 (28/12)». Passare alla scheda la data dell'ultima barra di `d.ohlcv`, non quella della serie unita alla quotazione viva. Correggere il testo dell'aiuto: «Volume dell'ultima seduta completa». Non rapportare il volume parziale di oggi alla media: sarebbe un'altra misura sbagliata.
- **Correzione alla proposta (vale questa):** Ok. Bastano etichetta e aiuto con la data dell'ultima barra di `d.ohlcv`, passata come prop; ma d.ohlcv su 5min/30min/1h contiene barre intraday, quindi lì la data va presa da una fonte giornaliera, non dall'ultima barra caricata. In mancanza: «Volume ultima seduta» senza data, sempre vero. Correggere anche l'aiuto di «Vol × avg20».

#### home/VH2 — Quando le quotazioni non arrivano, il battito dice «simbolo non presente nel paniere live»: una causa falsa

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/MarketPulseJumbotron.tsx:184-188 (funzione perche) e :795-796 (assetsQ, isError mai letto)
- **Misura:** Scenario errori a 375px: tutte le API rispondono 500 e il battito scrive «VIX: simbolo non presente nel paniere live» e lo stesso per l'S&P 500, sotto il titolo «Wall Street aperta · LIVE». L'etichetta LIVE viene dall'ora, non dai dati. Nessun «Riprova» nel riquadro, che invece c'è nelle schede vicine.
- **Che cosa comporta:** Con il server in difficoltà si legge che il VIX non è seguito dall'app, sotto un segno che dice dati dal vivo.
- **Proposta:** Passare lo stato della query a perche(): se assetsQ.isError, «quotazioni non arrivate». Nello stesso caso togliere il badge LIVE e mostrare sotto il titolo una riga QueryError «delle quotazioni dei mercati» con Riprova su assetsQ.refetch. Test: con la query in errore il testo «non presente nel paniere» non compare.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

#### home/VH3 — Il FTSE 100 appare «0 su, 0 giù, 0,00%», come un mercato fermo, quando manca il dato della seduta

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/MarketBreadthBand.tsx:187-205 (riga dell'indice)
- **Misura:** Istantanea del 28/12: FTSE100 ha 99 titoli, advancers 0, decliners 0, avg_change_pct 0. A schermo diventa barra vuota, «0» e «0», «0,00%». Novantanove titoli tutti esattamente a zero non sono una seduta: con ogni probabilità Londra era chiusa per festività, causa dedotta e non verificata. La riga dell'Europa dichiara nel suo totale anche il FTSE.
- **Che cosa comporta:** Si legge che Londra non si è mossa, mentre non c'è stata variazione da misurare. Lo stesso zero finisce accanto alla media europea.
- **Proposta:** Se advancers + decliners è 0 e n > 0, mostrare «—» al posto di barra e media, con la nota «nessuna variazione nell'ultima seduta: borsa chiusa o dati non arrivati», senza affermare la festività. Verificare a parte, lato server, se quei titoli pesano nella media del continente e in tal caso escluderli. Stessa regola in BreadthMatrixTable.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

#### stati/ST12 — La freschezza dei dati ha almeno sei vocabolari diversi, e il più importante su telefono non si può leggere

Impatto 2/5 · sforzo S

- **Dove:** components/dashboard/MarketStateBadge.tsx:42-126 («LIVE», «PRE», «STALE», «Closed»); ContoEtoroHero.tsx:108 («dal vivo · ora», «in ritardo · ora»); StockHeader.tsx:253-257 («Ultima chiusura»); pages/PositionsPage.tsx (pallino verde, oppure «eod»); MarketPulseJumbotron.tsx:1115 («ultima chiusura dell'istantanea»); EtoroPortafoglioCard.tsx:241 («aggiornato alle»)
- **Misura:** Nella sola home coesistono «LIVE», pallini verdi fissi, pallini verdi che pulsano, «in ritardo · 15:37», «Closed» e «ultima chiusura dell'istantanea». «Closed», «STALE» ed «eod» sono in inglese in un'app italiana. A mercato chiuso il battito scrive «Mercati USA chiusi» e accanto «Closed». Le spiegazioni della pastiglia stanno in `title`, che al tocco non si apre.
- **Che cosa comporta:** Per sapere se un numero è di adesso bisogna ricordare che cosa vuol dire quel segno in quella scheda.
- **Proposta:** Quattro stati e una grammatica: «DAL VIVO» (verde, pulsa), «PRE-MARKET» (ambra), «FERMO · 15:46» (arancio), «CHIUSURA · 28 dic» (grigio). L'ora compare sempre tranne che nel primo. Un componente solo, MarketStateBadge, usato anche da conto e posizioni; «in ritardo» del conto diventa «FERMO · 15:37». Nel battito, a mercato chiuso, la pastiglia sparisce perché lo dice già il titolo. Spiegazione al tocco con `InfoHint`. Il pallino verde fisso significa solo «borsa aperta».
- **Secondo controllo (in parte):** I vocabolari diversi ci sono: MarketStateBadge.tsx («LIVE», «PRE», «STALE», «Closed»), ContoEtoroHero.tsx:108 («dal vivo», «in ritardo»), StockHeader («Ultima chiusura»), PositionsPage.tsx:308-313 («eod»), MarketPulseJumbotron.tsx:1115. A borsa chiusa il battito affianca davvero «Mercati USA chiusi» e «Closed» (codice alle righe 852 e 937-938). Esagerato il titolo: il termine più importante si legge anche su telefono; quello che non si apre al tocco è la spiegazione nel title. Alcune differenze sono legittime: «ultima chiusura dell'istantanea» indica una fonte diversa, «aggiornato alle» è un orario.
- **Correzione alla proposta (vale questa):** Ridurre: tradurre «Closed» in «Chiuso», «STALE» in «Fermo · ora» ed «eod» in «chiusura»; togliere la pastiglia dal battito a mercato chiuso; InfoHint solo nella testata del titolo. «LIVE» e «PRE» possono restare: sono corti, noti a un utente esperto, e «PRE-MARKET» o «DAL VIVO» allargano testate già strette a 375px. Conto e posizioni usano lo stesso componente. Da fare dentro ST3.
- **Già noto:** no come insieme

## Rischi

- La cache delle quotazioni ha tre livelli: la regola deve valere per tutti e tre, altrimenti il prezzo vecchio rientra dal livello che resta.

## Criteri di accettazione

- Una quotazione salvata più vecchia dell'ultima barra in database non viene mai servita.
- Lo stesso titolo ha lo stesso prezzo in tutti i riquadri della home.
- Un prezzo non dell'ultima seduta è grigio, con la data e senza percentuale.
- Dopo due minuti senza risposte buone nessuna scritta «LIVE» resta accesa.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi, `ruff` e `pytest` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

Nessuna: corregge cose che oggi non funzionano come dichiarato.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **FTSE 100 scrive «0 · 0» e «0,00%» quando la borsa era chiusa: sembra un mercato immobile.** Con zero rialzi e zero ribassi mostrare «nessuna seduta» al posto della barra e «—» al posto della media. La correzione #41 di oggi riguarda un caso vicino: verificare prima se lo copre. (frontend/src/components/dashboard/MarketBreadthBand.tsx:102-127 e 191-222; BreadthMatrixTable.tsx (colonna A/D))

## Piano a fette

- [x] Fetta 1 — Il server non serve una quotazione più vecchia della barra: `_warm_or_eod` rende l'ultima quotazione salvata qualunque età abbia, prima della chiusura in database. Se la sua data è precedente all'ultima barra si usa la barra; file: `backend/app/services/live_quote_service.py`, `backend/tests/test_live_quote_l2.py`, `frontend/src/components/dashboard/MarketPulseJumbotron.tsx`, `frontend/src/components/dashboard/LiveVolumeMoversCard.tsx`, `frontend/src/components/dashboard/PreferitiStrip.tsx`, `frontend/src/components/stocks/StockBrowserTable.tsx`, `frontend/src/components/stock/StockHeader.tsx`; test: `backend/tests/test_live_quote_l2.py`: salvata vecchia e barra recente, salvata recente, nessuna barra, simbolo fuori catalogo; ~100 righe
- [ ] Fetta 2 — Una funzione sola per la freschezza: `lib/freschezza.ts` rende tre esiti: viva, chiusura dell'ultima seduta, vecchia. Nasce dalla regola `fresh` di TopMoversCard e la usano ETF, Volumi, Preferiti e I più mossi; file: `frontend/src/lib/freschezza.ts`, `frontend/src/components/dashboard/MarketPulseJumbotron.tsx`, `frontend/src/components/dashboard/LiveVolumeMoversCard.tsx`, `frontend/src/components/dashboard/PreferitiStrip.tsx`, `frontend/src/components/stocks/StockBrowserTable.tsx`, `frontend/src/components/stock/StockHeader.tsx`; test: unit a tabella: Hong Kong chiusa oggi, venerdì visto di domenica, otto giorni fa, `error`; vitest su una scheda per ogni esito; ~220 righe
- [ ] Fetta 3 — «LIVE» si spegne: Nella scheda titolo la scritta dipende dall'ultima risposta buona e dal suo orario, non dal solo stato del mercato; con la sessione finita o senza rete lo dice; file: `frontend/src/components/stock/StockHeader.tsx`, `frontend/src/components/dashboard/MarketTickerTape.tsx`, `frontend/src/components/dashboard/MarketPulseJumbotron.tsx`, `frontend/src/components/dashboard/TopMoversCard.tsx`, `frontend/src/components/dashboard/LiveVolumeMoversCard.tsx`, `frontend/src/lib/marketPhase.ts`; test: vitest con orologio finto: due minuti di errori, poi il ritorno del server; ~150 righe
- [ ] Fetta 4 — Etichette che dicono il vero: «Volume oggi» non mostra quello di ieri; un indice senza dato della seduta non scrive «0 su, 0 giù»; il motivo di una quotazione assente è quello vero; un vocabolario solo per la freschezza; file: `frontend/src/components/stock/MicroDataCard.tsx`, `frontend/src/lib/liveOhlcvMerge.ts`, `frontend/src/components/dashboard/MarketPulseJumbotron.tsx`, `frontend/src/components/dashboard/MarketBreadthBand.tsx`, `frontend/src/components/dashboard/MarketStateBadge.tsx`, `frontend/src/components/dashboard/ContoEtoroHero.tsx`, `frontend/src/components/stock/StockHeader.tsx` e altri 2 citati nei rilievi; test: vitest per ogni etichetta, col dato presente, assente e di ieri; ~220 righe
