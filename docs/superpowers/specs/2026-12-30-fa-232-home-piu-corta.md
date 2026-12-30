# FA-232 — Home più corta e senza sovrapposizioni, con le sezioni di consultazione chiuse su telefono

**Stato:** pronta, da costruire a fette · **Priorità:** P2 · **Area:** Home  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** home/H7, home/H8, scuro/TA1, home/VH1, home/H11, scuro/SC4, scuro/SC5, scuro/H1, home/H3

**Da fare dopo:** FA-222 e FA-231 unite: toccano le stesse schede.

## Obiettivo

Su telefono i segnali arrivano entro la terza schermata; niente si sovrappone, a nessuna larghezza.

## Cosa NON fa

- L'ordine delle sezioni scelto dall'utente non cambia: conto, novità, titoli suoi, mercati, segnali.
- Nessuna sezione viene tolta.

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

### Fetta 1: Niente sopra a niente

Prezzo e percentuale ne «I più mossi», percentuale e data nei segnali, «Ultimi» su tablet, intestazione «Valore op.»

#### home/H7 — Ne «I più mossi» il prezzo si sovrappone alla percentuale e il pallino verde copre il ticker

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/TopMoversCard.tsx:187-198 (colonna del prezzo minmax(46px, 0.6fr)) e :207-215 (pallino)
- **Misura:** Misurato: in 10 righe su 10, a 375 e a 1440, il testo del prezzo entra nella colonna della percentuale, fino a 14px («HK$42,52+2,26%» a 375, 10,6px a 1440). A 375 il pallino sta sopra «STLAM.MI» per 22px. A 1920 non succede. Foto agenti/home/la foto e home_desktop_light_3. Il minimo di 46px era calcolato per «$1234.56» e non per «HK$».
- **Che cosa comporta:** Due numeri attaccati si leggono come uno solo, proprio nella lista più consultata a mercato aperto.
- **Proposta:** Da sm: grid-cols-[minmax(0,1fr)_68px_62px_52px_34px_44px] con gap-1.5. Sotto sm togliere volume e moltiplicatore: grid-cols-[minmax(0,1fr)_68px_62px_44px] gap-2. Pallino con ml-0 dentro la cella del prezzo, a sinistra della cifra. Provato sul banco: da 10 sovrapposizioni a 0 in entrambe le viste, spazio per il nome da 93 a 137px su telefono e da 157 a 116 a 1440. Per prezzi a quattro cifre in HK$ usare zero decimali sopra 1.000.
- **Correzione alla proposta (vale questa):** Provata con CSS: spazio di +10,3px a 375 e +8,3px a 1440, nessuna sovrapposizione; colonna del nome da 93 a 137px su telefono e da 157 a 116 a 1440. A 375 il pallino non copre più nessun ticker, quindi spostarlo è facoltativo. Limitare le colonne fisse sotto row-full: a 1920 le quote attuali funzionano. Su telefono si perdono volume e moltiplicatore, accettabile perché restano nella scheda Volumi e nel dettaglio.

#### home/H8 — Nei segnali la percentuale e la data finiscono fuori dal riquadro, su telefono e anche a 1920

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/RecentAlertsFeed.tsx:84-160 (sei colonne senza variante stretta, nome fino a 200px a :89); frontend/src/components/dashboard/AlertsCompactPanel.tsx:122 (tre colonne uguali da row-full); frontend/src/components/dashboard/ConfluenceCard.tsx (gruppo destro rigido)
- **Misura:** Tabella «Ultimi»: a 375px è larga 455 in 322, a 430 è 455 in 377, a 1920 è 602 in 503. Restano fuori percentuale del target e data, e a 375 anche il prezzo è tagliato («$9,70» esce mozzato). A 1920 si legge «-45» senza il resto. Su telefono in «Top confluenze» la pastiglia copre «LTMC.MI» per 15px. A 1440 e 2560 è a posto. Foto home_telefono_light_2 e agenti/home/la foto.
- **Che cosa comporta:** Proprio nel pannello che dà il nome all'app mancano la data e la distanza dal target, senza alcun segno che la tabella scorra di lato.
- **Proposta:** Sotto sm: nascondere le colonne natura e prezzo del target, padding laterale delle celle 4px. Provato: 322 in 322, niente fuori. Da row-full: row-full:grid-cols-[1.25fr_1fr_0.9fr] e nome a max-w-[150px]. Confluenze sotto sm: togliere la barra da 40px, il numero basta. Il prezzo del target resta nel dettaglio del segnale.
- **Correzione alla proposta (vale questa):** Provate entrambe: a 375 senza natura e prezzo del target e con padding di 4px la tabella è 322 in 322; a 1920 con 1.25fr 1fr 0.9fr e nome a 150px è 599 in 599. Vanno nascoste anche le relative intestazioni, se rese. Per le confluenze ok togliere la barra sotto sm.

#### scuro/TA1 — Home su tablet in verticale: nella scheda «Segnali» le righe di «Ultimi» finiscono scritte sopra «Top confluenze» e «Titoli più attivi»

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/pages/HomePage.tsx:278 (md:h-[520px]) e :94 (scheletro); frontend/src/components/dashboard/AlertsCompactPanel.tsx:85 e :124 (md:h-full, md:max-h-none, md:min-h-0, md:flex-1); regola globale frontend/src/index.css:352-357
- **Misura:** A 768, 820 e 1023px la scheda resta alta 520px. Il riquadro di «Ultimi» è alto 202px, ma le sue 10 righe ne occupano 417 e non scorrono: overflow-y vale «visible». Le ultime cinque righe coprono titoli e righe delle due colonne sotto. A 767px la scheda è alta 950px e non c'è sovrapposizione; a 1024px l'overflow torna «auto». Causa: il pannello diventa ad altezza fissa da md (768), mentre la regola globale toglie lo scorrimento interno alle schede fino a 1023.
- **Che cosa comporta:** Con il tablet in verticale metà della scheda dei segnali è illeggibile: ticker, prezzi e pastiglie di tre elenchi uno sull'altro. Succede a ogni apertura della home, la seconda pagina più usata.
- **Proposta:** Portare a lg le altezze fisse, come nelle altre schede. HomePage.tsx:278 e :94: «lg:h-[520px] row-full:h-[420px]». AlertsCompactPanel.tsx:85: «lg:h-full overflow-hidden flex flex-col». Riga 124: «relative overflow-y-auto lg:min-h-0 lg:flex-1», togliendo max-h-[55vh] e md:max-h-none, che sotto lg non servono. Provato togliendo l'altezza dalla pagina: a 768, 820 e 1023 la scheda va a 950px e «Top confluenze» parte a 498px, dopo l'ultima riga. Aggiungere al cancello UI un caso a 768px che verifichi che l'ultima riga di «Ultimi» finisca sopra il titolo «Top confluenze».
- **Correzione alla proposta (vale questa):** Le classi proposte per il pannello vanno bene (provate come stile: scheda 950, seconda fila a 520, nessuna sovrapposizione). NON portare però lo scheletro (HomePage.tsx:94) a «lg:h-[520px]»: il commento lì sopra ricorda che quell'altezza serve proprio al tablet (CLS 0,38). Senza altezza lo scheletro è 233 px contro i 950 del pannello, e lo spostamento tornerebbe. Scheletro: «md:h-[950px] lg:h-[520px] row-full:h-[420px]». Rilanciare e2e/cls.spec.ts sul progetto a 768 px, oltre al caso nuovo sulla sovrapposizione.

#### home/VH1 — Nelle «Operazioni dei fondi» l'intestazione «Valore op.» va su due righe e la prima è tagliata

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/OperazioniFondiCard.tsx:115-126 (riga alta h-5, colonna w-14)
- **Misura:** Misurato: il testo «Valore op.» è alto 32px a 375 e 1440 e 35px a 1920 e 2560, in una riga fissa da 20px. A 1440, 1920 e 2560 comincia 8px sopra il riquadro che scorre, quindi «VALORE» esce mozzato.
- **Che cosa comporta:** Si legge solo «OP.» sopra la colonna degli importi, e l'intestazione serve proprio a dire che non è il valore della posizione. Va contro la richiesta delle intestazioni su un rigo.
- **Proposta:** Aggiungere whitespace-nowrap alle quattro intestazioni e accorciare in «Valore», lasciando la spiegazione nel title e, per il telefono, in un InfoHint accanto al titolo della scheda. In alternativa portare la colonna a w-[4.5rem] in intestazione e righe.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

### Fetta 2: L'ampiezza una volta sola

Resta la tabella completa, senza le colonne già viste sopra, larga quanto serve a 1440; numeri leggibili in scuro.

#### home/H11 — L'ampiezza di mercato è mostrata due volte, e la tabella completa è tagliata proprio a 1440

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/pages/HomePage.tsx:426-442; frontend/src/components/dashboard/BreadthMatrixTable.tsx:182-262; frontend/src/components/dashboard/RsiHistogramCard.tsx:19-31 e 124-126; frontend/src/components/dashboard/MarketBreadthBand.tsx
- **Misura:** «Umore e ampiezza» e «Ampiezza per indice» elencano gli stessi nove indici con le stesse EMA200, EMA50, rialzi/ribassi e media. La tabella è larga 922px in 552 a 1440 (cinque colonne su dieci fuori), 1.028 in 773 a 1920 e 922 in 348 su telefono (sette fuori); a 1440 e 2560 si taglia anche in basso. Nel grafico RSI FTSE 100, KOSPI e Nikkei hanno lo stesso grigio, perché manca il loro colore, e i conteggi assoluti schiacciano tutto sotto l'S&P 500. Su telefono le tre schede sommano 1.600px.
- **Che cosa comporta:** Due letture della stessa cosa a un migliaio di pixel di distanza; quella che dovrebbe essere completa va fatta scorrere di lato, e nel grafico otto linee su nove non si distinguono.
- **Proposta:** Nel battito resta «Umore e ampiezza». Sotto, una sola scheda «Ampiezza nel dettaglio», chiusa di partenza su telefono (48px con «Espandi», stessa forma di «Sui tuoi titoli»). La tabella perde le quattro colonne già viste sopra e tiene Indice, RSI<30, RSI>70, Max 52s, Min 52s, Vol×: entra in 552px. RSI in percentuale dei titoli dell'indice invece che in numero, con tre colori propri per UKX/FTSE 100, KOSPI e Nikkei. Il collegamento «tabella completa» apre la scheda e ci porta.
- **Correzione alla proposta (vale questa):** Provata a 1440: senza le quattro colonne già viste sopra la tabella è 552 in 552. Le chiavi da aggiungere in COLORS sono FTSE100, KOSPI20 e N225 (non UKX). Anche i soli tre colori e la percentuale al posto del conteggio, da fare subito, sono sforzo S; la fusione delle schede è M. «Vol×» nella tabella è il numero di picchi di volume, da nominare così.
- **Già noto:** C-06, ancora vera oggi; colonne tagliate e colori mancanti sono nuovi

#### scuro/SC4 — In «Ampiezza per indice» i numeri di ipervenduti, ipercomprati e nuovi minimi sono troppo scuri sul fondo scuro

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/BreadthMatrixTable.tsx:227, :228 e :232. Stesso errore in frontend/src/components/health/DataSourcesCard.tsx:290, frontend/src/components/health/SchedulerCard.tsx:9-10, frontend/src/pages/StockDetailPage.tsx:544
- **Misura:** text-amber-700 e text-rose-600 senza variante scura: 3,47:1 e 3,71:1 sulla scheda, 3,38-3,61 sulle righe evidenziate, contro i 4,5 richiesti. 13 celle nella home. axe non li ha segnalati, quindi il cancello non se ne accorge.
- **Che cosa comporta:** La sera, nella tabella che dice quanti titoli sono agli estremi, i numeri colorati sono i meno leggibili della riga invece dei più evidenti.
- **Proposta:** Ambra: «text-amber-700 dark:text-amber-400» (10,43:1). Minimi: «text-rose-700 dark:text-rose-400» (6,47:1). In SchedulerCard l'errore passa da rose a «text-red-700 dark:text-red-400», perché rose è riservato al mercato. Per non tornarci: un test statico che cerchi text-(amber|rose|emerald|red|green)-(600|700) senza una classe dark:text- nella stessa stringa, con linea di base di quelli esistenti.
- **Correzione alla proposta (vale questa):** Per i minimi e gli ipercomprati usare la costante esistente TESTO_GIU (lib/toni.ts:16, già «text-rose-700 dark:text-rose-400»); per l'ambra «text-amber-700 dark:text-amber-400». In SchedulerCard aggiungere anche «dark:text-emerald-400» a ok. Il test statico deve includere il gradino 800 e saltare i commenti.

### Fetta 3: La distribuzione dell'RSI

In percentuale dei titoli di ogni indice, con un colore distinguibile per ciascuno.

#### scuro/SC5 — Nella distribuzione dell'RSI il Dow Jones quasi non si vede in scuro, e tre mercati hanno lo stesso grigio in entrambi i temi

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/RsiHistogramCard.tsx:19-31
- **Misura:** Dow Jones #1e40af: 2,0:1 sulla scheda scura. FTSE 100, Nikkei e KOSPI non sono nell'elenco dei colori e prendono tutti il grigio di riserva #9ca3af: tre voci in legenda e tre linee identiche. Euro Stoxx 50 usa #1ed760, il verde che nel resto dell'app vuol dire rialzo.
- **Che cosa comporta:** Non si può sapere quale delle tre linee grigie sia Tokyo, Londra o Seul, e in scuro il Dow sembra mancare.
- **Proposta:** Dare un colore a ogni codice: DJI «#6366f1» (4,5:1 in chiaro, 3,9:1 in scuro), FTSE100 «#0d9488», N225 «#d97706», KOSPI20 «#a855f7», EUSTX50 «#64748b». Tutti sopra 3:1 nei due temi. Un test: ogni indice di indexMeta attivo ha un colore e nessun colore è ripetuto. Con nove linee il colore non basta: al passaggio o al fuoco su una voce di legenda portare le altre linee a opacità 0,2.
- **Secondo controllo (in parte):** Confermati i colori: Dow Jones 2,00:1 in scuro; FTSE 100, Nikkei e KOSPI tutti rgb(156,163,175). «Non si può sapere» è troppo: toccando la legenda la linea scompare. La palette proposta non regge. Dow #6366f1 accanto a S&P #3b82f6 dista solo 7 (OKLab x100), quasi lo stesso blu; restano sotto 3:1 in chiaro Nasdaq 2,43 e FTSE MIB 1,98, non toccati; #d97706 è il colore degli avvisi.
- **Correzione alla proposta (vale questa):** Nove colori calcolati, tutti sopra 3:1 nei due temi e distanti almeno 12: SP500 #3b82f6, NDX #0891b2, DJI #7c3aed, EUSTX50 #a16207, FTSE100 #ea580c, FTSEMIB #4d7c0f, HSI30 #ec4899, N225 #c026d3, KOSPI20 #65a30d. Test: ogni indice ha un colore e nessuno è ripetuto. Evidenziare la linea dal passaggio sulla legenda è utile ma secondario: prima va corretta la scala (vedi H1).

#### scuro/H1 — Nella distribuzione dell'RSI l'S&P 500 schiaccia gli altri otto indici sul fondo del grafico

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/RsiHistogramCard.tsx, calcolo di «data» (point[idx.code] = conteggio dei titoli) e nota «Y = numero di stock»
- **Misura:** Misurata a 1440 px l'altezza delle linee nel grafico: S&P 500 112 px, Nasdaq 100 23, il primo dei tre grigi 22, Euro Stoxx 50 14, gli altri fra 4 e 10. La causa è il conteggio assoluto: l'S&P ha circa 500 titoli, gli altri da 20 a 100.
- **Che cosa comporta:** La scheda serve a confrontare gli indici, ma se ne legge uno solo. Cambiare i colori (SC5) non basta: otto linee restano una sopra l'altra in pochi pixel.
- **Proposta:** Disegnare la quota: conteggio della fascia diviso la somma delle fasce dell'indice, per 100; asse in «%». Nel riquadro al passaggio mostrare quota e conteggio («38% · 12 titoli»), perché con 20 titoli una quota da sola inganna. Nota sotto: «Y = quota dei titoli dell'indice in ciascuna fascia di RSI(14)».
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

### Fetta 4: Il battito dei mercati su telefono

Sessione, tre indici e VIX sempre aperti; il resto dietro un selettore.

#### home/H3 — Su telefono i segnali cominciano dopo più di quattro schermate, perché il battito dei mercati è alto 1.930 px

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/components/dashboard/MarketPulseJumbotron.tsx:926-1245 (le quattro fasce sempre aperte), :501 (gruppi in una colonna sola); frontend/src/pages/HomePage.tsx:247
- **Misura:** Posizioni a 375px: conto 87-787, «Da ieri» 804, preferiti 859, «Sui tuoi titoli» 923-1495, battito 1512-3442, segnali da 3.459px. Nel battito, dopo i tre indici, vengono 17 righe di quotazioni, un'agenda alta 234px (vuota per tutti e quattro i giorni nella registrazione), dieci movers e dodici righe di ampiezza. Foto home_telefono_light_1 e _2.
- **Che cosa comporta:** Chi apre dal telefono per sapere che cosa è scattato scorre oltre 3.400px, oppure passa dalla barra in basso. Il battito resta sopra i segnali come chiesto, ma la sua parte utile al mattino sta nei primi 330px.
- **Proposta:** Ordine invariato. Sotto md tenere sempre aperti sessione, tre indici e VIX; il resto in un Segmentato a quattro voci, una alla volta: «Si muove» (di partenza) · «Mondo» (indici, materie prime, cripto, ETF) · «Agenda» · «Ampiezza», con la scelta ricordata nel browser. Riquadro ad altezza minima fissa di 340px, per non far saltare la pagina al cambio. Stima: da 1.930 a circa 750px, segnali poco oltre i 2.250px; con H4 circa 2.000.
- **Correzione alla proposta (vale questa):** La direzione va bene e non tocca l'ordine deciso. Correggere i numeri: 340px di altezza minima non bastano per «Mondo» (584px in una colonna) né per «Ampiezza» (464px), quindi la pagina si muoverebbe comunque al cambio di voce. O si accetta che cresca dopo il tocco, o «Mondo» va su due colonne. La stima di circa 750px vale solo per la voce di partenza «Si muove». Passo minimo, sforzo S: quando l'agenda non ha eventi ridurla sotto md a una riga («Niente in calendario fino a ven 1»), circa 200px in meno.
- **Già noto:** C-01 e C-25 in parte: l'ordine è stato deciso dall'utente il 1/12; l'altezza su telefono è ancora un problema oggi

### Fetta 5: «Per approfondire»

Su telefono le sei sezioni di consultazione sono righe chiuse; aprendole si caricano.

#### home/H3 — vedi fetta 4

### Fetta 6: I tuoi titoli in un riquadro solo

Selettore Trimestrali, Analisti, Notizie, col numero di voci accanto.

#### home/H3 — vedi fetta 4

## Rischi

- Una sezione chiusa non deve scaricare i dati finché non si apre: è metà del guadagno.

## Criteri di accettazione

- A 375 px, con le risposte della home intercettate e piene (indici, VIX, elenchi lunghi), la home è sotto 8.000 px e i segnali cominciano sotto 2.200 px. Il test va visto fallire sul codice di prima: coi soli dati del seme, senza mercati né conto, sarebbe verde da subito.
- Nessun testo sovrapposto a 375, 768, 1440 e 1920 px.
- L'ampiezza per indice compare una volta sola.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Su telefono sei sezioni di consultazione chiuse in «Per approfondire»**: ampiezza e RSI, settori, qualità, analisti, superinvestor, operazioni dei fondi. Scelta predefinita: sì, su PC restano aperte.
- **Su telefono nel battito dei mercati restano aperti sessione, tre indici e VIX**; Si muove, Mondo, Agenda e Ampiezza stanno dietro un selettore, uno alla volta. Cambia la fascia chiesta con FA-089. Scelta predefinita: sì.
- **Trimestrali, analisti e notizie dei tuoi titoli in un riquadro con selettore**, solo su telefono. Scelta predefinita: sì.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Intestazione «VALORE OP.» su due righe, contro la scelta delle intestazioni su un rigo.** Scrivere «Valore» con whitespace-nowrap; la spiegazione resta, ma in InfoHint invece che in title. (frontend/src/components/dashboard/OperazioniFondiCard.tsx:123-125)
- **Ticker e logo stanno più in alto del nome del fondo e della pastiglia nella stessa riga.** Usare flex items-center (non inline-flex dentro un link in linea) sul collegamento del ticker. (frontend/src/components/dashboard/OperazioniFondiCard.tsx:66-76)
- **A 1920 il gruppo ETF va a capo da solo e lascia tre colonne vuote (quattro gruppi in tre colonne).** Da row-full quattro colonne fisse (row-full:grid-cols-4, gap-x-4): provato, la fascia scende da 397 a 285px. (frontend/src/components/dashboard/MarketPulseJumbotron.tsx:501)
- **L'agenda tiene 234px anche con quattro giorni vuoti.** Se i quattro giorni sono vuoti, riempire lo stesso riquadro con il prossimo evento in calendario («Prossimo: DAL, mar 12 gen»), senza cambiare altezza. (frontend/src/components/dashboard/AgendaCompatta.tsx:30 e 145-179)
- **Vuoti fino a 165px in fondo a «I più mossi» e «Volumi», allungate dalla terza scheda.** Da dense-3 mostrare 4 massimi, 3 minimi e 3 picchi nella Sintesi eventi: la riga scende di circa 120px. In alternativa 6 righe per lato ne «I più mossi». (frontend/src/pages/HomePage.tsx:384-398; frontend/src/components/dashboard/MarketEventsRail.tsx)
- **Il titolo «Dashboard», l'età dei dati e i comandi di scansione stanno a metà pagina (2.420px a 1440).** Togliere il titolo visibile, spostare «Dati di 15 h fa · prossima scansione 23:30» accanto a «Umore e ampiezza» e i tre comandi in Diagnostica o in un menu «Azioni». C-07 e C-08, ancora vere. (frontend/src/pages/HomePage.tsx:293-325)
- **Banda vuota sopra il nastro (circa 29px su telefono, 42 a 1440).** Il titolo nascosto è il primo figlio di space-y-4 e fa scattare il margine sul nastro: metterlo fuori dal contenitore recupera 16px. (frontend/src/pages/HomePage.tsx:211-218)
- **Il titolo «Dashboard» compare a metà pagina.** Togliere la parola visibile e lasciare lì solo «Dati aggiornati alle…» con i tre comandi; il titolo resta per i lettori di schermo in cima. (frontend/src/pages/HomePage.tsx, y circa 2484 a 1440 (A-08))
- **FP3 aperto: la home non si può accorciare.** Rifare la valutazione dopo R1. Se serve ancora, estendere «Comprimi» (già su conto e titoli) alle schede sotto i segnali. (frontend/src/pages/HomePage.tsx)
- **«Digest» invia subito il messaggio, «Scan» e «Ricalcola score» partono con un clic (C-08).** Conferma al secondo tocco come in AzioniPosizione, almeno su Digest. (frontend/src/components/dashboard/ScanHeaderButton.tsx:66, :93, :124)

## Piano a fette

- [ ] Fetta 1 — Niente sopra a niente: Prezzo e percentuale ne «I più mossi», percentuale e data nei segnali, «Ultimi» su tablet, intestazione «Valore op.»; file: `frontend/src/components/dashboard/TopMoversCard.tsx`, `frontend/src/components/dashboard/RecentAlertsFeed.tsx`, `frontend/src/components/dashboard/AlertsCompactPanel.tsx`, `frontend/src/components/dashboard/ConfluenceCard.tsx`, `frontend/src/pages/HomePage.tsx`, `frontend/src/index.css`, `frontend/src/components/dashboard/OperazioniFondiCard.tsx`; test: gate a 375, 768 e 1920: rettangoli dei testi vicini che non si toccano, con nomi lunghi intercettati; ~200 righe
- [ ] Fetta 2 — L'ampiezza una volta sola: Resta la tabella completa, senza le colonne già viste sopra, larga quanto serve a 1440; numeri leggibili in scuro; file: `frontend/src/pages/HomePage.tsx`, `frontend/src/components/dashboard/BreadthMatrixTable.tsx`, `frontend/src/components/dashboard/RsiHistogramCard.tsx`, `frontend/src/components/dashboard/MarketBreadthBand.tsx`, `frontend/src/components/health/DataSourcesCard.tsx`, `frontend/src/components/health/SchedulerCard.tsx`, `frontend/src/pages/StockDetailPage.tsx`; test: gate a 1440: la tabella entra; contrasto in scuro; ~180 righe
- [ ] Fetta 3 — La distribuzione dell'RSI: In percentuale dei titoli di ogni indice, con un colore distinguibile per ciascuno; file: `frontend/src/components/dashboard/RsiHistogramCard.tsx`; test: unit sui valori normalizzati; colori diversi a due a due nei due temi; ~130 righe
- [ ] Fetta 4 — Il battito dei mercati su telefono: Sessione, tre indici e VIX sempre aperti; il resto dietro un selettore; file: `frontend/src/components/dashboard/MarketPulseJumbotron.tsx`, `frontend/src/pages/HomePage.tsx`; test: gate mobile con `page.route` e dati pieni: altezza del battito sotto 900 px (in produzione 1.930), rosso sul codice di prima; ~250 righe
- [ ] Fetta 5 — «Per approfondire»: Su telefono le sei sezioni di consultazione sono righe chiuse; aprendole si caricano; file: `frontend/src/components/dashboard/MarketPulseJumbotron.tsx`, `frontend/src/pages/HomePage.tsx`; test: vitest: chiusa non chiede dati, aperta sì; la scelta resta al ritorno; ~220 righe
- [ ] Fetta 6 — I tuoi titoli in un riquadro solo: Selettore Trimestrali, Analisti, Notizie, col numero di voci accanto; file: `frontend/src/components/dashboard/MarketPulseJumbotron.tsx`, `frontend/src/pages/HomePage.tsx`; test: vitest: selettore, conteggi, voce vuota; ~180 righe
