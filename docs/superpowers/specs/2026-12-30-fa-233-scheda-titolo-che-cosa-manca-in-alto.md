# FA-233 — Scheda titolo: la tua posizione, la prossima trimestrale e il ritorno alla pagina di partenza

**Stato:** pronta, da costruire a fette · **Priorità:** P2 · **Area:** Scheda titolo  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** percorsi/P3, percorsi/P6, percorsi/P13, percorsi/P8

**Da fare dopo:** FA-227 unita: cambia la testata della scheda.

## Obiettivo

Le prime righe della scheda rispondono a tre domande: ce l'ho, che cosa succede a breve, da dove vengo.

## Cosa NON fa

- Non aggiunge ordini né modifica posizioni: è un riepilogo in sola lettura.
- Nessuna cifra del conto in test, fixture o commenti: si inventano.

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

### Fetta 1: «La tua posizione»

Una riga per verso, sotto la testata, dai dati che Posizioni usa già.

#### percorsi/P3 — La scheda del titolo non dice che hai una posizione aperta su quel titolo

Impatto 4/5 · sforzo M · stesso difetto: titolo/T3

- **Dove:** frontend/src/pages/StockDetailPage.tsx (sotto StockHeader); frontend/src/hooks/useEtoro.ts:17; nessun file in frontend/src/components/stock usa i dati eToro
- **Misura:** Aperta la scheda di un titolo in portafoglio a 390, 1440 e 2560 px: nessuna parola su posizione, stop o target e nessun collegamento a /positions. I dati ci sono già: ticker, lato, leva, prezzo_apertura, stop, target nella risposta /api/etoro/portafoglio. In components/stock e in StockDetailPage.tsx nessun uso di useEtoro; suEtoro in StockHeader dice solo che il titolo è negoziabile su eToro.
- **Che cosa comporta:** Per decidere su una posizione bisogna tenere a mente i livelli di una pagina mentre si guarda il grafico di un'altra.
- **Proposta:** Riga «La tua posizione» subito sotto l'intestazione, resa solo se il ticker è fra le posizioni aperte: lato e leva, ingresso medio, «stop a $X, distante N% dal prezzo», «target a $Y, distante N%», collegamento «Apri in Posizioni». Su telefono due righe con flex-wrap, su desktop una. Con più posizioni nello stesso verso: lo stop più vicino e il loro numero. Solo fatti, nessun giudizio.
- **Correzione alla proposta (vale questa):** Arrivando direttamente sulla scheda la risposta del portafoglio non è in memoria: è una chiamata in più, e una riga che nasce dopo sposta la pagina (FA-106). Metterla dentro StockHeader, o riservarne l'altezza solo quando la cache dice che il ticker è in portafoglio. Il risultato in denaro o in percentuale NON si mostra finché FA-239 (fetta 1) non è unita: porterebbe lo stesso scarto in un terzo punto. Linee sul grafico in un secondo passo, con gli stop distinti raggruppati.

### Fetta 2: La prossima trimestrale in alto

Pastiglia accanto al settore, con data e giorni; porta alla scheda delle trimestrali.

#### percorsi/P6 — La prossima trimestrale nella scheda titolo sta cinque schermate sotto e non dice cosa sia

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/stock/FundamentalsCard.tsx:557 e testata; frontend/src/components/stock/StockHeader.tsx; frontend/src/components/positions/TrimestraleVicina.tsx (usato solo in PositionsPage.tsx:298, per le posizioni manuali); frontend/src/components/stock/ConfrontiTitoloCard.tsx:146
- **Misura:** Su AAPL la data compare solo nella testata di «Fundamentals», scritta «28/01/27 · est $2,92» senza la parola trimestrale: y 4543 su telefono, 2302 a 1440. Le «Reazioni alle trimestrali», che dicono quanto si muove di solito, sono a 8508 e 2814. Dalla home «Sui tuoi titoli» porta alla scheda, dove la data non si vede. La pastiglia adatta esiste ma le posizioni eToro non la ricevono.
- **Che cosa comporta:** Chi arriva perché un suo titolo sta per pubblicare i conti deve cercare la data e poi, molto più sotto, il movimento tipico.
- **Proposta:** Nell'intestazione del titolo, sulla riga di settore e industria, una pastiglia ambra con il componente esistente e finestra di 45 giorni: «Trimestrale gio 28 gen, dopo la chiusura, fra 30 giorni». Tocco: scorre a «Reazioni alle trimestrali». Accanto, se il campione c'è, «movimento tipico ±3,2% (n 8)», come fatto storico. Stessa pastiglia nelle righe eToro di Posizioni. La tabella resta senza l'etichetta «prossima», come deciso.
- **Correzione alla proposta (vale questa):** Pastiglia sì, ma non ambra per 45 giorni: con una trimestrale ogni 90 sarebbe accesa metà del tempo e l'ambra perderebbe il senso di avviso. Ambra entro 14 giorni (la finestra che il componente ha già), pastiglia neutra come le altre etichette fra 15 e 45. Testo breve: «Trimestrale 28 gen · fra 30 g». Riservare il posto, perché i fondamentali arrivano dopo la testata. Il movimento tipico resta nella scheda Reazioni, raggiunta dal tocco: in testata è un numero in più e una chiamata in più. Per le righe eToro in Posizioni la data manca nella risposta: va aggiunta sul server.

### Fetta 3: Gli ETF

Al posto del punteggio che non arriverà mai, composizione e dati del fondo.

#### percorsi/P13 — Per gli ETF la scheda promette un punteggio che non arriverà mai e mostra una tabella quasi vuota

Impatto 3/5 · sforzo S · stesso difetto: titolo/T7

- **Dove:** frontend/src/components/stock/StockScoreCard.tsx (stato vuoto); frontend/src/components/stock/MicroDataCard.tsx; regola già pronta in frontend/src/lib/schedeStrumento.ts
- **Misura:** Su XYZ, prima schermata del telefono: sotto il prezzo una scheda alta circa 245 px con «Score non ancora calcolato» e la promessa del prossimo scan, che per un ETF è falsa. Più sotto i dati: circa 60 righe, 5 o 6 con un valore, le altre «—». La scheda mostra anche un posto in classifica nel settore «Financials/Other».
- **Che cosa comporta:** Lo spazio migliore della pagina è occupato da un'attesa inutile, proprio per gli ETF a leva della riga del battito.
- **Proposta:** Aggiungere a SchedeStrumento il campo «punteggio», falso per gli ETF: la scheda del punteggio non si rende e il grafico sale. Nei dati, per gli ETF, mostrare solo i gruppi con almeno un valore. Togliere il posto nel settore. Per le azioni nuove il testo resta com'è, perché lì è vero.
- **Correzione alla proposta (vale questa):** Ok, con il file giusto: il posto nel settore si toglie in StockTechnicalCard.tsx:134 per gli ETF. Togliendo la scheda del punteggio, a desktop la colonna destra resta con la sola valutazione tecnica: controllare che non resti stirata sull'altezza della testata. In MicroDataCard nascondere le righe senza valore per gli ETF.

### Fetta 4: Da dove vengo

La provenienza sta nell'indirizzo o nello stato di navigazione; il comando dice «Torna a Segnali», «Torna a Preferiti»

#### percorsi/P8 — Nella scheda titolo si torna sempre allo Screener, da qualunque parte si arrivi

Impatto 3/5 · sforzo M · stesso difetto: riconciliazione/R9

- **Dove:** frontend/src/pages/StockDetailPage.tsx:395-401 (to="/stocks" fisso); frontend/src/components/Layout.tsx (voce attiva dal prefisso); frontend/src/pages/backLinks.test.ts
- **Misura:** Arrivando da Posizioni il collegamento in alto è «← Screener» e la voce accesa nel menu è «Screener»; il clic porta a /stocks nudo. Lo stesso da home, segnali e calendario, e da uno screener filtrato si perdono i filtri. Non c'è modo di passare al titolo successivo della lista. Il tasto indietro del browser invece funziona e tiene lo scorrimento (5200 px prima e dopo).
- **Che cosa comporta:** Per guardare dieci titoli di una lista servono dieci andate e ritorni; l'indicazione di dove ci si trova è sbagliata quasi sempre.
- **Proposta:** I collegamenti verso un titolo passano nello stato di navigazione {da: indirizzo completo, nome, elenco: ticker della lista}. In alto: «← Posizioni», «← Segnali» o «← Screener (filtrato)» verso quell'indirizzo; senza stato resta «← Screener», così il collegamento ricevuto funziona e il test esistente resta valido. Con l'elenco: «‹ 3 di 40 ›» a destra, 44 px su telefono, tasti j e k su desktop. Finviz e TradingView scorrono le liste così. Priorità al ritorno, poi all'elenco.
- **Correzione alla proposta (vale questa):** Attenzione al test: backLinks.test.ts cerca nel sorgente la stringa letterale to="/stocks". Con un indirizzo calcolato fallirebbe, quindi serve un ramo separato con quel letterale quando manca lo stato. Primo passo S: solo il ritorno con nome e indirizzo, messo da un unico componente per i collegamenti ai titoli. La voce del menu può restare com'è. «3 di 40» con j e k è una funzione a parte, da fare dopo e solo per Screener e Segnali.
- **Già noto:** C-42 e C-67, ancora veri

## Rischi

- La posizione arriva da eToro e può mancare: la riga appare solo coi dati, senza spostare il resto.

## Criteri di accettazione

- Con una posizione aperta compare una riga con lato, ingresso medio, stop e target più vicini, e il collegamento a Posizioni.
- La prossima trimestrale è visibile senza scorrere a 375 e 1440 px.
- Un ETF non promette punteggi né mostra tabelle vuote.
- Il ritorno nomina la pagina di partenza e ci torna, filtri compresi.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Trimestrale in ambra solo entro 14 giorni**, altrimenti neutra. Scelta predefinita: sì.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Titoli simili: Sony compare due volte (SONY e 6758.T) con ricavi +1558%, un valore impossibile; per RACE.MI compare anche RACE.** Lato server una sola quotazione per società e verifica della fonte su crescite annue oltre il 300%; a schermo «—» con spiegazione finché il dato non è verificato. (frontend/src/components/stock/ConfrontiTitoloCard.tsx:42; il valore arriva così da /api/stocks/AAPL/pari)
- **«← Screener» porta sempre allo screener senza filtri, da qualunque pagina si arrivi.** Tenere il Link ma leggere l'ultima ricerca salvata dallo screener; testo «Screener · S&P 500, Qualità ≥ 60» quando c'è (C-42, ancora vero). (frontend/src/pages/StockDetailPage.tsx:391)
- **Su telefono la scheda Componenti ETF ha la pastiglia «media componenti» sopra la riga «10 componenti principali» e il titolo tagliato in «COMPONENTI...».** Sotto sm la pastiglia va su una riga propria sotto il sottotitolo; titolo senza truncate. (frontend/src/components/stock/EtfHoldingsCard.tsx:95-118)

## Piano a fette

- [ ] Fetta 1 — «La tua posizione»: Una riga per verso, sotto la testata, dai dati che Posizioni usa già; file: `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/hooks/useEtoro.ts`; test: vitest con dati inventati: nessuna posizione, una, più d'una nello stesso verso e in versi opposti, eToro in errore; ~250 righe
- [ ] Fetta 2 — La prossima trimestrale in alto: Pastiglia accanto al settore, con data e giorni; porta alla scheda delle trimestrali; file: `frontend/src/components/stock/FundamentalsCard.tsx`, `frontend/src/components/stock/StockHeader.tsx`, `frontend/src/components/positions/TrimestraleVicina.tsx`, `frontend/src/pages/PositionsPage.tsx`, `frontend/src/components/stock/ConfrontiTitoloCard.tsx`; test: vitest: fra 3, 14 e 40 giorni, senza data, già passata; ~100 righe
- [ ] Fetta 3 — Gli ETF: Al posto del punteggio che non arriverà mai, composizione e dati del fondo; file: `frontend/src/components/stock/StockScoreCard.tsx`, `frontend/src/components/stock/MicroDataCard.tsx`, `frontend/src/lib/schedeStrumento.ts`; test: vitest: tipo ETF senza schede di Qualità e Fondamentali vuote; ~150 righe
- [ ] Fetta 4 — Da dove vengo: La provenienza sta nell'indirizzo o nello stato di navigazione; il comando dice «Torna a Segnali», «Torna a Preferiti»; file: `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/components/Layout.tsx`, `frontend/src/pages/backLinks.test.ts`; test: vitest: da cinque pagine diverse, da indirizzo diretto, dopo un ricaricamento; ~160 righe
