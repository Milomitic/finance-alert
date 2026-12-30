# FA-234 — Elenco dei segnali ed Esiti: colonne in vista, filtri in alto, «com'è andata sui miei titoli»

**Stato:** pronta, da costruire a fette · **Priorità:** P2 · **Area:** Segnali  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** segnali/SG5, accessibilita/X8, design/T8, accessibilita/H2, segnali/SG6, segnali/SG7, segnali/SG8, segnali/SG9, interni/I4, interni/I3, interni/I7, interni/I10, interni/VI2, design/T11, segnali/H2, interni/I6, segnali/SG10

## Obiettivo

L'elenco dice verso, forza e stato a colpo d'occhio; gli Esiti rispondono anche sui propri titoli senza falsare le misure.

## Cosa NON fa

- **Le misure d'efficacia restano sull'intero catalogo e lo dicono**: filtrarle su preferiti o posizioni è vietato da `backend/app/signals/CLAUDE.md`. Il filtro restringe solo l'elenco.
- Nessuna modifica a Forza, Probabilità, calibrazione o regole dei detector.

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

### Fetta 1: L'elenco su PC

Direzione e Piano in vista, Probabilità stretta; verso scritto; al massimo tre colori per riga; «/ 100» su una riga.

#### segnali/SG5 — A 1440 le colonne Direzione e Piano sono fuori dallo schermo, mentre Prob. occupa 151px

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/AlertsTable.tsx:58-74 (ALERTS_COLS), :281 (useColumnVisibility senza nascoste di default), :351 (menu solo col tasto destro)
- **Misura:** Tabella larga 1.379px in un riquadro di 1.132: restano fuori 247px, cioè Direzione (inizia a 1.165), Piano (1.256) e il bottone Archivia (1.337). In foto la barra di Prob. è tagliata al bordo. A 1920 e 2560 ci sta tutto; a 768 la tabella è quasi il doppio del riquadro. Prob. vale una o due cifre per tipo di segnale.
- **Che cosa comporta:** Dal portatile non si vede com'è andato un segnale senza scorrere di lato, e niente dice che le colonne esistono. Il menu per toglierne una si scopre solo col tasto destro.
- **Proposta:** Nascondere di default Natura (108px) e Prob. (151px): la tabella scende a 1.120px e sta nei 1.132 a 1440. Si riusa il meccanismo delle nascoste di default dello screener; una scelta già salvata continua a vincere. Aggiungere sopra la tabella il bottone «Colonne» (ColumnVisibilityButton, già usato in Esiti). Entrambe restano nella finestra. Sotto lg usare l'elenco compatto invece della tabella.
- **Secondo controllo (in parte):** Misure esatte: tabella 1.379 in 1.132 a 1440, Direzione a 1.165, Piano a 1.256; a 1920 e 2560 ci sta. Togliendo Natura e Prob. ho ottenuto 1.132 su 1.132, sbordo zero. Ma nella prima pagina 1 riga su 50 ha una Direzione e 2 hanno un Piano: le colonne tagliate sono quasi tutte «…» e «—». E dopo la prima visita in localStorage c'è già colvis:alerts = []: il nuovo predefinito non arriverebbe a questo utente.
- **Correzione alla proposta (vale questa):** Nascondere Natura e Prob. usando una chiave nuova («alerts:v2»), come già fatto per screener:v2, altrimenti non cambia niente. La frase «una scelta già salvata continua a vincere» va quindi tolta. Aggiungere il bottone Colonne. Sotto circa 1.400px di finestra la tabella minima (1.120px) sborda ancora: l'elenco compatto serve sotto lg, e fra lg e 1440 resta un po' di scorrimento.
- **Già noto:** D-09: ancora vero oggi. Nuove le misure e il conto che dimostra che bastano due colonne

#### accessibilita/X8 — Nella tabella dei segnali il verso rialzista o ribassista e' detto solo dal colore

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/AlertChips.tsx:73-94 (AlertKindChip) e :103-129 (DetectorChip); usati in components/AlertsTable.tsx, colonna «Tipo»
- **Misura:** Con la deuteranopia simulata le pastiglie «Divergenza MACD», «Flip S/R», «Pattern grafico» e «Inversione a candela» hanno lo stesso beige per entrambi i versi. L'icona indica il tipo di detector, non la direzione, e il `title` della pastiglia porta solo il nome. Stesso caso nelle righe «Ultimi» della home. Le confluenze («Long 3», «Short 3») invece si leggono bene.
- **Che cosa comporta:** Chi confonde rosso e verde non sa il verso del segnale senza aprirlo. Anche chi li distingue deve interpretare un fondo tenue invece di leggere un segno.
- **Proposta:** Nelle due pastiglie, dopo l'icona del detector, aggiungere il segno del verso quando il tono e' bullish o bearish: `<span aria-hidden>▲</span>` o `<span aria-hidden>▼</span>` (`text-[0.6em]`), con `<span className="sr-only">rialzista</span>` o «ribassista», e completare il `title`: `${meta.label} · rialzista`. Sono circa 10px, nessuna colonna nuova. Non serve dove c'e' gia' AlertToneChip.
- **Secondo controllo (in parte):** Vero per AlertKindChip: title e testo portano solo meta.label e l'icona e' quella del detector; nella tabella Segnali nessuna colonna scrive il verso. DetectorChip invece ha gia' il verso nel title («... · rialzista»), quindi li' manca solo il segno visibile. Nella home il verso c'e' anche senza colore: accanto c'e' la distanza dal primo target con il segno + o - (RecentAlertsFeed.tsx), tranne quando il piano manca. Nel dettaglio c'e' AlertToneChip.
- **Correzione alla proposta (vale questa):** ok il segno ▲/▼ con testo sr-only in AlertKindChip; in DetectorChip solo il segno. Evitare il doppio nel dialogo, dove AlertToneChip dice gia' il verso (prop per spegnerlo), e non aggiungerlo alle etichette «Price target ↑/↓», che hanno gia' la freccia.
- **Già noto:** E-08 in parte (parlava dei puntini della Probabilita', ancora solo col colore)

#### design/T8 — Nella tabella dei segnali ogni riga porta fino a sette colori, e l'azzurro significa tre cose

Impatto 2/5 · sforzo S

- **Dove:** components/AlertsTable.tsx:86-88 (orizzonte: violet, sky, teal) e :748 (barra Probabilita' sky-500); lib/alertMeta.ts:331-332 (natura: sky, fuchsia)
- **Misura:** la foto: nella riga «Trend + Pullback» ci sono rosa o verde per il verso, azzurro per «Continuazione», azzurro o viola o turchese per l'orizzonte, verde o ambra per la Forza, un punto ambra, azzurro per la Probabilita'. Gli sfondi contati nella pagina: 50 sky-500, 48 sky-100, 37 emerald-100, 31 emerald, 58 amber, 18 fuchsia, 18 teal. L'unico colore che porta una direzione e' quello del tipo.
- **Che cosa comporta:** Natura e orizzonte, attributi stabili e secondari, pesano quanto il verso del segnale: per trovare i ribassisti bisogna leggere invece di guardare. «Medio» e «Continuazione» sembrano la stessa categoria.
- **Proposta:** Natura e orizzonte in pastiglia neutra `bg-muted text-foreground/80`, senza tinta; distinguere la natura con l'icona (freccia dritta per Continuazione, freccia che gira per Inversione) e l'orizzonte con una tacca su tre (▪▫▫ Breve, ▪▪▫ Medio, ▪▪▪ Lungo) accanto alla parola. Barra della Probabilita' in `bg-foreground/40`: e' una misura quasi costante fra 46 e 51%. Restano colorati solo il tipo (verso) e la Forza. Due mappe letterali e una riga; il cambio arriva da solo in home e nella scheda titolo.
- **Correzione alla proposta (vale questa):** Ok per pastiglie neutre e barra grigia. Rinunciare alle tacche ▪▪▫: aggiungono un simbolo da imparare accanto a una parola gia' chiara. Anche l'icona per la natura e' facoltativa. Attenzione alla lettera C/I/M della home (TopStocksTable.tsx:99): senza tinta resta solo la lettera, spiegata dal suggerimento della colonna. NATURE_BG serve anche AlertChips e AlertDetailDialog, che cambiano insieme.
- **Già noto:** B-15 in parte (sky ha troppi significati)

#### accessibilita/H2 — Filtro «Forza minima»: «/ 100» va a capo dentro il campo

Impatto 1/5 · sforzo S

- **Dove:** frontend/src/components/AlertFilters.tsx, contenitore del campo alert-strength-min (input flex-1 senza min-w-0, suffisso senza shrink-0)
- **Misura:** A 1440px il suffisso e' largo 21px e alto 34 (due righe) in un campo alto h-9; a 1920 e 2560 sta su una riga (19px).
- **Che cosa comporta:** Il campo sembra rotto nella pagina Segnali su un portatile: la barra sta sopra e il 100 sotto, a filo del bordo.
- **Proposta:** Mettere `min-w-0` sull'input e `shrink-0 whitespace-nowrap` sullo span «/ 100».
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

### Fetta 2: L'elenco su telefono

La Forza non è verde e porta il suo nome; la lista dice perché parte da segnali vecchi, e come cambiare ordine.

#### segnali/SG6 — Su telefono la Forza verde a destra della riga si legge come un guadagno

Impatto 3/5 · sforzo S · stesso difetto: riconciliazione/R10

- **Dove:** frontend/src/components/alert/ElencoSegnaliCompatto.tsx:25-29 (toneForza) e :92-97 (etichetta solo sr-only); stessa scala in frontend/src/components/AlertsTable.tsx (cella Forza) e, col colore del verso, in frontend/src/components/SignalSnapshotView.tsx:139-150
- **Misura:** Nella foto segnali_telefono_light_1 ogni riga ha in alto a destra «70%», «94%», «60%» in verde o ambra, senza etichetta visibile. In Esiti e Posizioni lo stesso posto e lo stesso verde sono il P/L. Un segnale ribassista (pastiglia rosa) porta «94%» verde. Il testo dell'app dice che una Forza più alta non ha dato esiti migliori.
- **Che cosa comporta:** A colpo d'occhio la lista sembra un elenco di rialzi, e il verde promette una qualità che il motore non ha dimostrato.
- **Proposta:** Forza in colore neutro ovunque: text-foreground con barra bg-slate-400 dark:bg-slate-500, come già fatto per Prob. Su telefono scrivere «Forza 70» (etichetta text-xs text-muted-foreground, senza %), spostata nella seconda riga accanto al tipo. A destra in alto va la data, che è ciò su cui si ordina. Togliere «%» anche in tabella e nel chip dei filtri: è un punteggio su 100.
- **Correzione alla proposta (vale questa):** Ok il colore neutro in elenco e tabella. Il chip della Forza nel dettaglio è un caso diverso e può restare a margine. Su telefono la seconda riga porta già tipo, natura, data ed esito: provare «Forza 70» in alto a destra, neutra e con etichetta visibile, prima di spostarla.
- **Già noto:** D-08: risulta chiuso nel piano di novembre (riga 165) ma a schermo è ancora così

#### segnali/SG7 — Su telefono la lista parte da segnali di settembre e niente spiega perché

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/alert/ElencoSegnaliCompatto.tsx:80-112 (non legge a.rilevanza, in_conflitto_con né il ritardo); ordine in frontend/src/lib/alertFilters.ts (ORDINE_PREDEFINITO = rilevanza)
- **Misura:** Le prime cinque righe sono dello stesso titolo, con date 22/12, 22/12, 05/11, 15/10, 22/09; poi si riparte dal 28/12. L'ordine è giusto (prima i titoli in posizione), ma su telefono mancano la valigetta, la stella, il segno di conflitto e l'orologio del ritardo che la tabella ha. Manca anche qualsiasi modo di cambiare ordine.
- **Che cosa comporta:** Sembra che la lista sia ordinata male o ferma. I segnali nuovi di ieri stanno sotto uno vecchio di tre mesi.
- **Proposta:** Dividere l'elenco con due intestazioni quando l'ordine è «rilevanza»: «In posizione · 5» e «Preferiti · 814» (text-xs font-semibold, sfondo bg-muted/40, incollate in alto). Per i titoli in posizione mostrare i due segnali più recenti e «Altri 3 più vecchi». Riportare nella riga l'icona di conflitto e l'orologio. Accanto alla ricerca una tendina «Ordina: i tuoi titoli / più recenti». I conteggi dei gruppi vanno chiesti al server; senza, le intestazioni restano senza numero.
- **Secondo controllo (in parte):** Vero l'ordine: cinque XYZ (22/12, 22/12, 05/11, 15/10, 22/09) e poi 28/12. Vero che l'elenco non legge rilevanza, conflitto e ritardo, che la tabella mostra (AlertsTable.tsx:573, 624-636). Ma l'ordine è voluto (FA-113), le righe sono 5 e la data è visibile. Non parte da settembre: parte dal 22/12. L'elenco comincia a y=1.029.
- **Correzione alla proposta (vale questa):** Versione minima: valigetta o stella accanto al ticker, orologio e segno di conflitto come in tabella, più l'intestazione «In posizione» / «Preferiti» senza numeri (basta il campo rilevanza delle righe caricate). Poi la tendina d'ordine, col parametro già esistente. Rimandare «Altri 3 più vecchi»: nasconde righe e complica la paginazione.

### Fetta 3: Esiti sui propri titoli

Parametro `solo_rilevanti` che restringe solo righe e totale, campo di ricerca, riga a due livelli su telefono.

#### segnali/SG8 — Esiti mostra solo l'intero catalogo: non si può chiedere «com'è andata sui miei titoli»

Impatto 4/5 · sforzo M

- **Dove:** frontend/src/components/alert/OutcomesView.tsx:229-236 (parametri) e :360-425 (controlli); backend/app/api/alerts.py:843-855 (plan-outcomes accetta esito, detector, tone, ticker)
- **Misura:** «Piani risolti — 11.199», 40 per pagina, 280 pagine, dalla chiusura più recente. Nessun campo di ricerca: il filtro per titolo esiste solo se si arriva con ?ticker= nell'indirizzo. La lista dei Segnali invece parte da «Posizioni e preferiti». Su telefono la riga non dice nemmeno di quale tipo di segnale si tratta né quando si è chiuso (colonne nascoste sotto xl e sm), e il nome è ridotto a 15-32px: 35 testi tagliati.
- **Che cosa comporta:** L'ultimo passo del percorso, rileggere com'è andata, finisce su un elenco di titoli mai seguiti. Per ritrovare un proprio segnale non c'è strada da questa pagina.
- **Proposta:** Aggiungere «Titoli: Posizioni e preferiti / Tutti» e il campo «cerca ticker o nome», gli stessi di Segnali. Serve un parametro solo_rilevanti in plan-outcomes. Predefinito: elenco sui propri titoli, misure in alto sempre su tutto il catalogo e dette tali, perché filtrare un'efficacia su una scelta dell'utente è vietato dalle regole del motore. Su telefono riga a due livelli come in Segnali: ticker, nome, R a destra; sotto, pastiglia del tipo, esito, data di chiusura, P/L. Sequenza solo da sm in su.
- **Correzione alla proposta (vale questa):** Attenzione: oggi elenco e misure escono dalla stessa chiamata con gli stessi filtri. Il nuovo parametro lato server deve restringere solo items e total, non summary, direction e counts, con un test che lo provi. Intanto è subito possibile (S) il campo di ricerca per ticker esatto col parametro esistente; la ricerca per nome richiede il server.

### Fetta 4: Filtri in alto e ordine per data

I filtri stanno sopra ciò che filtrano; anche gli esiti dei setup partono dal più recente.

#### segnali/SG9 — In Esiti i filtri stanno sotto tutto ciò che filtrano, e l'elenco parte dopo tre schermate

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/components/alert/OutcomesView.tsx:311-357 (prosa, tessere, tre «Direzione», due «Percorso»), :360 (filtri), :298 (max-w-5xl)
- **Misura:** L'elenco parte a y=2.528 su telefono e a 1.625 su desktop. Prima ci sono 7 tessere, un paragrafo di 4 righe, una nota di 2, tre schede «Direzione a 5/21/63 sedute» con la stessa forma e due tabelle da 4 righe. Tutte scrivono «con i filtri attivi», ma i filtri si vedono solo dopo. A 2560 la pagina usa 1.245px su 2.275 e lascia vuota la metà destra. Il valore principale è «−0.0R», col punto e col meno davanti a zero.
- **Che cosa comporta:** Si cambia un filtro e il risultato cambia sopra, fuori vista. Su telefono si scorre per tre schermate a ogni visita.
- **Proposta:** Ordine: sottoschede, barra dei filtri, 4 tessere principali, elenco; poi «Misure di dettaglio» richiudibile con le tre tessere minori, Direzione e Percorso. Le statistiche restano in cima, come chiesto per Segnali: si sposta solo il dettaglio. Unire le tre «Direzione» in una tabella a tre righe (Orizzonte, Verso corretto, Sopra la mediana, Finestre), da circa 340px a 150. Percorso a 21 e 63 sedute affiancati da lg. Paragrafo dietro «Come si legge». Oltre 1920 togliere max-w-5xl e mettere dettaglio e elenco su due colonne. Zero senza segno: «0,0 R».
- **Correzione alla proposta (vale questa):** Ok filtri in alto e dettaglio richiudibile. Lo zero: arrotondare prima di scegliere il segno. La virgola decimale va cambiata in formatR per tutta la vista, non solo nella tessera. Le due colonne oltre 1920 sono facoltative: prima l'ordine.
- **Già noto:** D-30 e D-21 in parte, ancora veri; nuovi l'ordine dei filtri e la metà vuota a 2560

#### interni/I4 — Gli esiti dei setup partono in ordine di priorità, non dal più recente, e un ordine per data non esiste

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/setups/SetupsView.tsx:299-306, :331, :344 (sort sempre inviato, default «convenience») e :535-538 (voci del menu); il server avrebbe già l'ordine giusto senza sort: backend/app/api/setups.py:225-231
- **Misura:** Prime righe su 10.389 setup chiusi: 16 set, 14 ott, 09 ott, 15 set, 06 nov, 15 set, 18 set. È il 29 dicembre e le chiusure di dicembre non sono in cima. EOG compare quattro volte nelle prime sette righe. Il componente dichiara un elenco «flat and chronological» e l'API commenta «Most recently resolved first», ma la pagina chiede sempre la priorità. Nel menu restano «Più vicini all'innesco» e «Attesa più lunga», che su un setup chiuso non dicono niente.
- **Che cosa comporta:** Apri gli esiti per sapere che fine hanno fatto i setup che seguivi, e trovi quelli di settembre. Per arrivare agli ultimi bisognerebbe sfogliare migliaia di righe.
- **Proposta:** In vista esiti il default diventa la data: non inviare sort, così vale resolved_at decrescente. Voci del menu in esiti: «Chiusura più recente» (default), «Priorità», «Titolo (A-Z)». In formazione il menu resta com'è. Un valore di ordina non valido per la vista torna al default. Righe separate dal mese («dicembre 2026»), così l'ordine si legge.
- **Correzione alla proposta (vale questa):** Ok: useSetups accetta già sort assente (hooks/useSetups.ts:260-278), quindi basta non passarlo. groupByCondition riceve sort anche in vista esiti e va lasciato su un valore valido, benché lì il gruppo non si mostri. Il separatore per mese si mette solo con l'ordine per data. Le risposte senza sort non sono registrate nel banco: il risultato va visto dopo la modifica.

### Fetta 5: Segni e colori degli esiti

Verde quando il segnale ha avuto ragione, col verso scritto (eccezione alla regola dei colori, da scrivere in `frontend/CLAUDE.md`); grigio il non concludente; niente «−0.0R»; nomi italiani dei tipi; tessere leggibili.

#### interni/I3 — Un segnale ribassista azzeccato mostra il suo ritorno in rosso, e quello sbagliato in verde

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/AlertDetailDialog.tsx:518-600 (outcome_fwd_return colorato col suo segno accanto a outcome_mkt_excess, che è già nel verso del segnale)
- **Misura:** XYZ ribassista del 5 novembre: riquadro verde, «Direzione azzeccata», poi «Ritorno su 21 sedute −18.38%» in rosso ed «Excess vs mercato +18.14%» in verde. Il primo numero è il movimento del prezzo, il secondo è già girato nel verso del segnale: due convenzioni a 20 px una dall'altra. Sull'AAPL ribassista del 26 agosto è l'opposto: riquadro rosso «mancata» e ritorno +8.81% in verde. Fra i 17 segnali registrati con esito maturo il colore contraddice il verdetto in 4.
- **Che cosa comporta:** Quando rileggi com'è andato uno short, i due numeri sembrano dire il contrario l'uno dell'altro, e il colore del primo smentisce il verdetto.
- **Proposta:** Primo numero: etichetta «Prezzo dopo 21 sedute», colore neutro (text-foreground), perché è un movimento e non un risultato. Secondo: «Contro il mercato, nel verso del segnale», colorato come oggi. Spiegazione dietro un info-hint al posto di title=, che sul telefono non si apre. Percentuali a un decimale.
- **Correzione alla proposta (vale questa):** Ok. La spiegazione dell'info-hint deve restare quella di oggi, con la mediana e la ragione per cui non è la media.

#### interni/I7 — I pannelli colorano di verde e rosso misure che loro stessi dichiarano «non concludenti», e un avviso è fermo ad agosto

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/settings/DetectorPerformancePanel.tsx:223 (retTone senza guardare low_confidence, che a :329 è rispettato) e :145 (testo di agosto); EquityCurvePanel.tsx:145-146; frontend/src/components/setups/SetupDetectorStats.tsx:78-91
- **Misura:** insider_buy: rendimento medio −11,88% in rosso su 2 esiti e 1 finestra, accanto al chip «poche finestre». Nelle misure per tipo di setup, eccesso mediano −9.04% in rosso su 1 finestra, accanto a «non concludente». Le tessere della curva sono verdi o rosse qualunque sia il numero di finestre (dati della curva costruiti da me). In testa: «i primi esiti attesi verso metà agosto; i detector assenti non hanno ancora esiti compiuti» il 29 dicembre, con 17 tipi su 17 presenti e 3.724 esiti a 63 sedute già maturi.
- **Che cosa comporta:** Scorrendo la tabella l'occhio prende il colore e legge «questo tipo perde», mentre la riga dice che non si può sapere. E l'avviso vecchio fa dubitare che i numeri siano aggiornati.
- **Proposta:** Regola unica già usata altrove: colore solo se l'intervallo esclude lo zero (o il 50%); altrimenti text-foreground. Riga 223: !t.low_confidence && retTone(...), come alla 329. SetupDetectorStats: Num riceve il verdetto e resta neutro se non è concludente. Tessere della curva neutre sotto 30 finestre. Avviso: togliere la frase su agosto e mostrare il riquadro solo se manca almeno un tipo, con l'elenco dei mancanti.
- **Correzione alla proposta (vale questa):** La correzione scritta per la riga 223 non rispetta la regola che enuncia: con !t.low_confidence candle_reversal (30 finestre, non concludente) resterebbe verde. Usare skill_verdict: colore solo se «above» o «below», altrimenti neutro; lo stesso alla riga 329, che oggi guarda solo low_confidence. Num di SetupDetectorStats riceve il verdetto già calcolato in RateBand. Il testo fermo ad agosto è già noto come P9 in analisi del 23/12, ancora aperto; P9 chiede anche «mediana» al posto di «media dell'universo» nello stesso file: farlo insieme.

#### interni/I10 — In Esiti l'attesa si legge «−0.0R» e tre schede a tutta larghezza contengono una riga ciascuna

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/alert/OutcomesView.tsx:135-139 (formatR) e :326-332 (una section per orizzonte); frontend/src/lib/planOutcome.ts:229-231 (un decimale, segno preso prima dell'arrotondamento)
- **Misura:** Valore vero registrato: −0,02R, scritto «−0.0R» come numero più grande della pagina, con IC da −2,8 a +2,7 su 3 finestre. Sotto, «Direzione a 5 / 21 / 63 sedute» sono tre schede larghe 1.088 px con dentro «Verso corretto 1587/3174 · sopra la mediana… 1553/3174»: circa 320 px a 1440 e 450 su telefono, senza una percentuale. Poi due tabelle uguali per 21 e 63 sedute. Su telefono la lista dei piani comincia a y=2.538.
- **Che cosa comporta:** «−0.0R» sembra un errore, o una perdita che non c'è. E per confrontare i tre orizzonti devi fare tu le divisioni, scorrendo tre riquadri quasi vuoti prima di arrivare ai piani.
- **Proposta:** formatR: due decimali sotto 0,1 in valore assoluto, segno calcolato dopo l'arrotondamento: «−0,02R»; zero senza segno. Una sola scheda «Direzione a orizzonte fisso» con tabella a tre righe: Sedute, Verso giusto (50%), Batte il mercato (49%), Segnali (3.174), Finestre (30). Percentuali neutre finché l'intervallo comprende il 50%; con 2 finestre la riga dice «poche finestre». Altezza circa 150 px a 1440 e 180 su telefono. «Percorso verso TP1» una volta sola, con la scelta 21 | 63 nel titolo.
- **Correzione alla proposta (vale questa):** Ok. formatR è usata anche in AlertsTable, SignalOutcomeList e PlanOutcomeBlock, e planOutcome.test.ts:102-104 fissa «+2.4R», «−1.0R», «0.0R»: due decimali sotto 0,1 e virgola valgono ovunque, quindi i test vanno aggiornati insieme. Intervallo scritto «da −2,8R a +2,7R». I valori per le tre righe sono 50/49%, 51/50%, 43/44% su 30, 7 e 2 finestre. Non perdere «segnali maturi con piano risolto»: in un info-hint accanto a Segnali.

#### interni/VI2 — Le misure per tipo di setup elencano i nomi tecnici invece di quelli italiani usati nel resto della pagina

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/setups/SetupDetectorStats.tsx, prima cella della riga ({r.detector})
- **Misura:** Aperta la tabella a 375 e 1440: le righe sono «trend_pullback», «oversold_reversal», «squeeze_expansion». Nella stessa pagina i filtri e l'elenco dicono «Trend + Pullback», «Inversione ipervenduto», «Squeeze + Espansione». È lo stesso tipo di errore visto in I6 per SignalEffectiveness.tsx, ma in un altro file che I6 non cita.
- **Che cosa comporta:** Per collegare una misura al filtro da premere devi tradurre a mente il nome interno.
- **Proposta:** Sostituire {r.detector} con detectorLabel(r.detector), già in frontend/src/lib/setupGrouping.ts:194 e già usato in questa pagina.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.
- **Già noto:** no; confina con I6

#### design/T11 — Le tessere d'efficacia «in evidenza» sembrano disabilitate, e sono la cosa piu' marcata della pagina

Impatto 2/5 · sforzo S

- **Dove:** components/ui/metric-tile.tsx:33 (`border-primary/40 bg-primary/[0.04]`); components/stock/EtfMembershipChips.tsx:67 (`border-primary/30 bg-primary/[0.06]`); components/studio/parti.tsx:290
- **Misura:** In chiaro `--primary` e' quasi nero (222 47% 11%): al 4% diventa un grigio piatto e al 40% un bordo grigio scuro. In la foto le tre tessere principali sono grigie con bordo pesante e le secondarie bianche con bordo leggero: la gerarchia si legge al contrario. In scuro, dove primary e' azzurro, il riquadro funziona. Su telefono occupano la prima schermata intera di Segnali. In piu' il valore sta a 31,9px in grassetto anche quando la nota dice «non concludente».
- **Che cosa comporta:** La prima cosa che si vede in Segnali sono tre riquadri grigi con un 50,2% enorme che la didascalia definisce non concludente: il numero dice piu' della misura.
- **Proposta:** Variante principale: `border-border bg-card` con il solo bordo sinistro `border-l-2 border-l-primary`, uguale nei due temi; valore a `text-2xl font-semibold` invece di `text-3xl font-bold`, e `text-muted-foreground` quando il chiamante passa `nonConcludente`. EtfMembershipChips: `border-border bg-muted/40` e titolo in minuscolo, «Fra le prime 25 posizioni di 2 ETF». Su telefono le tre principali in `grid-cols-3` con valore a 1.25rem e nota dietro l'icona di spiegazione, tranne l'intervallo che resta a schermo.
- **Secondo controllo (in parte):** Vero in chiaro: le tre tessere principali sono grigie con bordo scuro, le secondarie bianche. «Sembrano disabilitate» e' un giudizio; il contrasto del testo e' pieno. Con il CSS proposto su desktop la gerarchia migliora. Su telefono ho provato le tre colonne: le etichette si spezzano a meta' parola («DETECT/OR», «MERCAT/O») e le tessere restano alte circa 275px contro le due righe attuali da 178 e 130. In quella parte la proposta peggiora.
- **Correzione alla proposta (vale questa):** Tenere `border-border bg-card` con valore a `text-2xl font-semibold`. Il filo a sinistra su angoli tondi si vede come una virgola: meglio nessun filo, basta la dimensione. EtfMembershipChips neutro, ok. Su telefono NON tre colonne: tre righe a tutta larghezza, etichetta a sinistra e valore a destra, con sotto l'intervallo e «non concludente» sempre a schermo.

#### segnali/H2 — Esiti rimanda a una colonna «Esito» che nella lista dei segnali non esiste più

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/alert/OutcomesView.tsx:296-297
- **Misura:** Il paragrafo in cima dice «È una domanda diversa dalla colonna «Esito» della lista dei segnali». In AlertsTable.tsx:74-80 quella colonna si chiama «Direzione», rinominata apposta perché «Esito» era ambiguo. La colonna «Esito» oggi sta proprio nell'elenco di questa pagina.
- **Che cosa comporta:** La frase scritta per distinguere le due misure le confonde: chi legge pensa alla colonna che ha sotto gli occhi.
- **Proposta:** Sostituire «dalla colonna «Esito» della lista dei segnali» con «dalla colonna «Direzione» della scheda Segnali». Farlo insieme allo spostamento del paragrafo dietro «Come si legge» (SG9).
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

### Fetta 6: L'efficacia e il dettaglio

Una tabella sola per i 17 tipi, che aprendosi non sposta la pagina; un dettaglio che non arriva lo dice.

#### interni/I6 — Il dettaglio dell'efficacia ha due tabelle con gli stessi 17 tipi e gli stessi numeri, e aprirlo sposta la lista tre schermi più giù

Impatto 2/5 · sforzo M

- **Dove:** frontend/src/components/alert/SignalStatsSection.tsx:73-83 (cinque schede in colonna); SignalEffectiveness.tsx e DetectorPerformancePanel.tsx leggono la stessa risposta /api/platform/detector-performance
- **Misura:** «Efficacia segnali» ed «Esiti per tipo» mostrano gli stessi tipi con esiti, finestre, colpi e skill uguali: la prima ha intervallo e verdetto ma nomi grezzi, la seconda ha nomi italiani e righe apribili ma numeri arrotondati e senza verdetto. Occupano 1.070 e 1.293 px a 1440, 1.325 e 1.739 su telefono. Aprendo il dettaglio la ricerca passa da y=838 a 3.212 a 1440 e da 988 a 4.654 su telefono; con le tendine interne aperte, 5.105 e 7.252. Su telefono la prima tabella è larga 776 px in 314.
- **Che cosa comporta:** Per rispondere a «quale tipo di segnale va meglio?» leggi due tabelle quasi uguali e devi capire da solo che sono la stessa misura. Tornare alla lista costa molti scorrimenti, soprattutto sul telefono.
- **Proposta:** Una sola tabella «Per tipo di segnale»: nome italiano con icona, Finestre, Batte il mercato, Intervallo 95%, Verdetto; aprendo la riga le ripartizioni di oggi. Colpi assoluti e rendimento medio vanno nella parte aperta. Sotto md una riga a due linee: nome e verdetto, poi «51% · 45–57% · 7 finestre». Le altre schede (piano, calibrazione, curva) partono chiuse con una testata da 48 px e una frase di risposta, aperte una alla volta. La striscia sopra la tabella non si tocca. Risparmio: circa 1.070 px a 1440 e 1.325 su telefono prima ancora di chiudere il resto.
- **Correzione alla proposta (vale questa):** Subito, sforzo S: getAlertKindMeta(`signal:${r.detector}`), come già fa DetectorPerformancePanel. Poi l'unione delle due tabelle come proposta. Nella tabella unica il conteggio degli esiti resta visibile accanto alle finestre, perché un tasso porta il suo campione. gia_noto: confina con D-02.

#### segnali/SG10 — Toccando un esito, se il dettaglio non arriva non succede niente

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/alert/OutcomesView.tsx:219-220 e :508; frontend/src/components/setups/SetupsView.tsx:318-319; frontend/src/pages/PositionsPage.tsx:211-212 e :419-422 (alert={signal.data ?? null}, isError mai letto)
- **Misura:** Clic su una riga di Esiti con la risposta del dettaglio in errore (il banco risponde 404): dopo 6 secondi zero finestre, zero messaggi, zero avvisi. Con la rete lenta è lo stesso finché la risposta non arriva: la riga non cambia aspetto. Solo la tabella delle posizioni manuali e gli esiti dei setup passano uno stato di attesa.
- **Che cosa comporta:** Su telefono con rete debole, o durante un rilascio, il tocco sembra ignorato e si ritocca più volte.
- **Proposta:** Aprire subito la finestra quando c'è un id, con uno scheletro (testata e tre blocchi). Se la chiamata fallisce, QueryError dentro la finestra: «Segnale non disponibile» e «Riprova». Farlo una volta sola in un componente FinestraSegnale({ id, onClose }) usato dalle tre pagine, al posto delle tre copie di useAlert più AlertDetailDialog.
- **Correzione alla proposta (vale questa):** Ok, un solo componente FinestraSegnale, da usare anche in SegnaleInConflitto.tsx: i punti sono quattro, non tre. Conservare la chiusura con ritorno del focus alla riga e la prop chart dove è passata.

## Rischi

- Oggi elenco e misure escono dalla stessa chiamata: il parametro nuovo deve toccare solo righe e totale.

## Criteri di accettazione

- Col filtro sui propri titoli `summary`, `direction` e `counts` sono identici a senza filtro: test sul server.
- A 1440 px Direzione e Piano sono dentro la tabella.
- Il verso di un segnale è scritto, non solo colorato.
- Una misura «non concludente» è grigia.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi, `ruff` e `pytest` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Elenco degli Esiti aperto su «Posizioni e preferiti»**, come Segnali. Scelta predefinita: sì, con «Tutti» accanto.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Cinquanta pulsanti chiamati tutti «Archivia segnale».** `Archivia ${getAlertMeta(a).label} su ${a.ticker}`, come la casella della stessa riga. (frontend/src/components/AlertsTable.tsx:857)
- **I puntini ambra e rosa accanto alla Probabilita' restano spiegati solo dal `title`.** Forma diversa oltre al colore (cerchio vuoto per ~50/50, pieno per negativo), testo `sr-only`, e una riga di legenda nello `hint` della colonna. (frontend/src/components/AlertsTable.tsx, colonna Probabilita' (E-08))
- **Note di metodo prima dei dati negli Esiti.** Una frase visibile (campione e limite), il resto dietro «Come si legge». Il limite statistico resta sempre visibile. (Esiti a 390 px: sei note, 1305 caratteri; la prima è alta 149 px a y 252. Esplora: cinque note, 1040 caratteri)
- **A 1440 il filtro Titoli mostra «Posizioni ·» e due etichette vanno a capo spostando il loro campo più in basso.** xl:grid-cols-5 2xl:grid-cols-9, oppure «Tipo» e «Forza min.» come etichette e Titoli largo due colonne (xl:col-span-2). La decima colonna oggi è vuota. (frontend/src/components/AlertFilters.tsx:322 (xl:grid-cols-10 con nove controlli))
- **Su telefono 988px prima della ricerca, con una tessera sola in fila e un vuoto accanto.** L'efficacia resta sopra, come chiesto. Sotto sm una sola scheda a righe: «Contro il mercato 50,2% · non concludente», «Tipi sopra il mercato 0 su 17», «Esiti maturati 12.404». Da circa 480px a 150. «Tipi con esiti 17/17» si può togliere. (frontend/src/components/alert/SignalStatsSection.tsx; griglia di MetricStrip)
- **Caselle da 17x17px e link del ticker alti 19px in tabella.** Rendere cliccabile tutta la cella della casella (label con p-2, area 34x38) e dare al link py-1. Sono 51 caselle e una cinquantina di link sui 105 bersagli piccoli. (frontend/src/components/AlertsTable.tsx, celle casella e Titolo)
- **In Formazione «1233 in formazione» sopra e «50 in 5 condizioni» sotto, senza dire perché.** «I primi 10 per condizione · 50 su 1.233», con InfoHint sulla scelta. Aggiungere anche qui un filtro sui propri titoli: un setup su un titolo seguito ma fuori dai primi dieci non si vede da nessuna parte. (frontend/src/components/setups/SetupsView.tsx:532-540)
- **La testata di Esiti cita una colonna «Esito» che nella lista si chiama «Direzione».** Scrivere «colonna «Direzione»». Parte di D-07, rimasta indietro. (frontend/src/components/alert/OutcomesView.tsx:317)
- **Archiviare un segnale non si può annullare dal messaggio.** Toast «Segnale archiviato» con azione «Annulla» (6 s) che richiama la stessa mutazione al contrario. Già D-11, ancora vero. (hooks/useAlertMutations.ts:22)
- **Sul tablet largo il bottone Archivia nelle righe dei segnali compare solo passando il mouse: col dito non esiste.** Aggiungere coarse:opacity-100 (frontend/src/components/AlertsTable.tsx:858 (opacity-0 group-hover:opacity-100))
- **Nei Segnali la prima riga parte a 979px, 1,4 schermate: l'efficacia occupa quasi tutta la prima.** Lasciarla sopra, come chiesto, ma su telefono comprimibile come il conto: una riga «Skill 50,2% · 0 detector su 17 sopra il mercato» col suo campione e «Mostra», scelta ricordata (frontend/src/components/AlertsInsightCard.tsx)
- **Tre punti chiamano ancora i tipi di segnale col nome interno in inglese (trend_pullback, macd_divergence); in «Efficacia segnali» nome grezzo doppio e la stessa campanella su tutte le righe.** getAlertKindMeta(`signal:${r.detector}`) come già in DetectorPerformancePanel.tsx:174, oppure detectorLabel(). Il nome grezzo si toglie. (frontend/src/components/settings/SignalEffectiveness.tsx:117; PlanPerformancePanel.tsx:158, :177, :199; frontend/src/components/setups/SetupDetectorStats.tsx:159; menu di EquityCurvePanel.tsx:86)
- **Le righe che si aprono in «Esiti per tipo» rispondono solo al mouse: nessun bottone, nessun fuoco da tastiera.** Nella prima cella un <button aria-expanded> col nome del tipo e la freccia; il clic sulla riga può restare. (frontend/src/components/settings/DetectorPerformancePanel.tsx:182)
- **Quattro forme diverse per lo stesso comando Mostra/Nascondi nella stessa pagina: a destra nel titolo, a tutta riga sotto il titolo, col bordo e senza freccia, testo con freccia.** Una sola: tutta la testata della scheda è il bottone, freccia a destra che ruota, min-h 44px, aria-expanded. (DetectorPerformancePanel.tsx:50; PlanPerformancePanel.tsx:72; Confluenze in SignalsView; frontend/src/components/alert/SignalStatsSection.tsx:64-72)
- **Il chip «POCHE FINESTRE» va a capo in 16 righe su 17 e la nota sotto la tabella parla di un altro chip, «n<30».** whitespace-nowrap sul chip e nota «Le righe con "poche finestre" non bastano a concludere». (DetectorPerformancePanel.tsx:443-454 e la nota in fondo alla scheda)
- **Negli esiti dei setup la riga non apre il setup: porta alla scheda del titolo, quindi un setup chiuso non si può più rileggere.** Clic sulla riga = SetupDetailDialog anche per i chiusi, con in cima «Convertito il 16 set» o «Scaduto il 15 set: motivo»; il rimando al titolo resta dentro la finestra. (frontend/src/components/setups/SetupOutcomeList.tsx:85)
- **Esiti dei setup: date senza anno, e su telefono righe di cinque o sei linee perché l'etichetta «fuori dal tasso» stringe il testo.** Anno a due cifre quando non è quello in corso; sotto sm l'etichetta va in coda alla seconda riga di testo, non in una colonna sua. (SetupOutcomeList.tsx:45-51 e la riga da :62)
- **Striscia delle giornate di mercato: con cinque giornate «e altre 1» non si può aprire, e i «Mostra» sono alti 21 px su telefono.** Tetto a 5 giornate, e oltre «+N altre» come bottone che le elenca tutte; sotto md ogni giornata è un bottone alto 44 px su tutta la riga. (frontend/src/components/alert/GiornateDiMercato.tsx:16, :52-66)
- **In Segnali su tablet e touch il pulsante «Archivia» della riga è invisibile: compare solo col mouse.** Aggiungere «[@media(hover:none)]:opacity-100» e, per il dito, un'area di 40px. Stesso ritocco per il pulsante di frontend/src/components/health/LogStream.tsx:118. (frontend/src/components/AlertsTable.tsx:858)
- **In Esiti i riquadri «Direzione a N sedute» e «Percorso verso TP1» sono senza fondo e in scuro si confondono con la pagina.** Aggiungere bg-card alle due section. (frontend/src/components/alert/OutcomesView.tsx:327 e :343)

## Piano a fette

- [ ] Fetta 1 — L'elenco su PC: Direzione e Piano in vista, Probabilità stretta; verso scritto; al massimo tre colori per riga; «/ 100» su una riga; file: `frontend/src/components/AlertsTable.tsx`, `frontend/src/components/AlertChips.tsx`, `frontend/src/lib/alertMeta.ts`, `frontend/src/components/AlertFilters.tsx`; test: gate a 1440 sulle colonne; vitest sul nome accessibile del verso; ~220 righe
- [ ] Fetta 2 — L'elenco su telefono: La Forza non è verde e porta il suo nome; la lista dice perché parte da segnali vecchi, e come cambiare ordine; file: `frontend/src/components/alert/ElencoSegnaliCompatto.tsx`, `frontend/src/components/AlertsTable.tsx`, `frontend/src/components/SignalSnapshotView.tsx`, `frontend/src/lib/alertFilters.ts`; test: vitest: etichetta della Forza, riga di spiegazione con e senza segnali recenti; ~140 righe
- [ ] Fetta 3 — Esiti sui propri titoli: Parametro `solo_rilevanti` che restringe solo righe e totale, campo di ricerca, riga a due livelli su telefono; file: `frontend/src/components/alert/OutcomesView.tsx`, `backend/app/api/alerts.py`; test: pytest: misure identiche con e senza parametro; vitest sul filtro; ~260 righe
- [ ] Fetta 4 — Filtri in alto e ordine per data: I filtri stanno sopra ciò che filtrano; anche gli esiti dei setup partono dal più recente; file: `frontend/src/components/alert/OutcomesView.tsx`, `frontend/src/components/setups/SetupsView.tsx`, `backend/app/api/setups.py`; test: vitest sull'ordine; pytest sull'ordinamento dei setup; ~200 righe
- [ ] Fetta 5 — Segni e colori degli esiti: Verde quando il segnale ha avuto ragione, col verso scritto (eccezione alla regola dei colori, da scrivere in `frontend/CLAUDE.md`); grigio il non concludente; niente «−0.0R»; nomi italiani dei tipi; tessere leggibili; file: `frontend/src/components/AlertDetailDialog.tsx`, `frontend/src/components/settings/DetectorPerformancePanel.tsx`, `frontend/src/components/settings/EquityCurvePanel.tsx`, `frontend/src/components/setups/SetupDetectorStats.tsx`, `frontend/src/components/alert/OutcomesView.tsx`, `frontend/src/lib/planOutcome.ts`, `frontend/src/components/ui/metric-tile.tsx` e altri 2 citati nei rilievi; test: vitest: ribassista azzeccato e sbagliato, attesa zero, tipo sconosciuto; ~250 righe
- [ ] Fetta 6 — L'efficacia e il dettaglio: Una tabella sola per i 17 tipi, che aprendosi non sposta la pagina; un dettaglio che non arriva lo dice; file: `frontend/src/components/alert/SignalStatsSection.tsx`, `frontend/src/components/settings/SignalEffectiveness.tsx`, `frontend/src/components/settings/DetectorPerformancePanel.tsx`, `frontend/src/components/alert/OutcomesView.tsx`, `frontend/src/components/setups/SetupsView.tsx`, `frontend/src/pages/PositionsPage.tsx`; test: vitest: apertura, errore 500 sul dettaglio; ~200 righe
