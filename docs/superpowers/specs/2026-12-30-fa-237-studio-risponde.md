# FA-237 — Lo Studio risponde alla domanda nella prima riga

**Stato:** pronta, da costruire a fette · **Priorità:** P2 · **Area:** Studio  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** mercati/ME3, mercati/ME4, mercati/ME11, mercati/ME12, mercati/ME2, mercati/ME5, mercati/ME13

## Obiettivo

La prima frase dice che cosa è successo, quante volte e se si distingue da un periodo qualunque.

## Cosa NON fa

- Descrive, non prevede: nessuna frase al futuro e nessun «conviene».
- Non cambia calcoli, soglie o contatore delle varianti (FA-200).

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

### Fetta 1: La sintesi risponde

Per esempio: «In 403 casi, nelle 20 sedute dopo, AAPL ha fatto in mediana +1,9%. In un periodo qualunque +2,7%. La differenza può essere caso»

#### mercati/ME3 — Studio: il riquadro «In sintesi» ripete la domanda e non dice la risposta

Impatto 4/5 · sforzo M

- **Dove:** frontend/src/pages/StudioPage.tsx:264-286 (frase di «Dopo un movimento») e 395-442 («Attorno a un evento»); frontend/src/components/studio/parti.tsx:276-306 (Scheletro); RisultatiNuovi.tsx:29-76 («Toccare prima» non ha frase)
- **Misura:** Foto studio_desktop_light_prima: il testo più grande della pagina è «20 sedute dopo ogni giorno in cui AAPL si era mosso di −3% o peggio in 5 sedute.», cioè la domanda. La risposta va ricostruita da tre posti: il verdetto «Compatibile con zero», la mediana +1,9% e la scritta piccola «base +2,7%». Il commento di Scheletro dice invece che la frase è la risposta. «Cali e recuperi» lo fa già bene: «Oggi AAPL è −6,2% sotto il massimo del…».
- **Che cosa comporta:** Chi apre il risultato non sa in cinque secondi se è successo qualcosa di particolare. Il numero verde grande invita a leggere «di solito sale», mentre qui ha fatto meno del solito e la differenza può essere caso.
- **Proposta:** Scrivere la risposta con i numeri già presenti nella risposta del server. «Dopo un movimento»: «In 403 casi, nelle 20 sedute dopo, AAPL ha fatto in mediana +1,9%. In un periodo qualunque ha fatto +2,7%. La differenza può essere caso.» La terza frase dipende dal verdetto: «può essere caso» / «è diversa dal solito in entrambe le metà della storia» / «i casi sono troppo pochi per dirlo». «Toccare prima»: «Ha toccato prima +8% nel 33% dei casi; per puro caso sarebbe il 38%.» «Dopo un segnale», «Stagionalità» e «Cono»: stesso schema, risultato, paragone, quanto fidarsi. Sempre al passato, nessuna promessa.
- **Correzione alla proposta (vale questa):** Bene per «Dopo un movimento», con due correzioni. 1) I verdetti sono quattro: manca «instabile», testo «la differenza cambia segno fra le due metà della storia». La frase non deve ripetere parola per parola la riga del verdetto subito sotto: accorciare quella. 2) Per «Toccare prima» non scrivere «33% contro 38% per puro caso»: nel 32% circa delle finestre non si tocca niente, quindi le due quote possono non avere lo stesso denominatore. Prima verificare come il server calcola quota_target_casuale; intanto: «Su 126 finestre ha toccato prima +8% in 41, −5% in 45, nessuno dei due in 40». Tenere la domanda in piccolo sotto la risposta, perché serve a chi apre un link.

### Fetta 2: Numeri e caselle

Distribuzione che va a capo, nomi interi, colore e margine d'errore che non si scambiano.

#### mercati/ME4 — Studio: i cinque numeri della Distribuzione si sovrappongono fino a schermi di 1680

Impatto 4/5 · sforzo S

- **Dove:** frontend/src/components/studio/parti.tsx:207 (`grid-cols-3 sm:grid-cols-5`)
- **Misura:** Misurato a 1440: la sezione è larga 237px, ogni casella ha 41px utili e il contenuto ne chiede 51-60. Nella foto «−26,8%» finisce sotto «10° perc.» e «+34,3%» esce dalla scheda. A 1280 le caselle hanno 28px, a 1536 41px, a 1680 53px su 63 richiesti; va bene solo da 1920. Uguale in tema scuro e in «Attorno a un evento».
- **Che cosa comporta:** A ogni risultato aperto sul portatile i numeri del caso peggiore e del migliore, quelli che danno la misura del rischio, sono illeggibili.
- **Proposta:** La griglia guarda la larghezza della finestra, ma la sezione vive in una mezza colonna. Sostituire le classi con `grid-cols-[repeat(auto-fit,minmax(4.75rem,1fr))]`: a 237px dà tre caselle e poi due, da circa 400px tutte e cinque in fila. Aggiungere `whitespace-nowrap` ai numeri. Verifica: nessuna casella con scrollWidth maggiore di clientWidth a 1280, 1440, 1536 e 1920.
- **Correzione alla proposta (vale questa):** In parti.tsx:207 usare `flex flex-wrap gap-2` e su ogni casella `flex-[1_1_4.25rem] whitespace-nowrap`. Provato: 3+2 a 375, 1440 e 1680, 2+2+1 a 1280 e 1536, 4+1 a 1920; il testo sta sempre nella casella e l'ultima riga si allarga senza buchi. Meglio ancora, spostare l'affiancamento di Scheletro (riga 298) da xl a 2xl: a 1280 anche l'istogramma vive in 173px.

#### mercati/ME11 — Studio: colori e margine d'errore nelle caselle fanno leggere una cosa per un'altra

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/studio/parti.tsx:54-64 (Riepilogo; testo alla riga 59)
- **Misura:** Foto studio_desktop_light_prima e dark: «Mediana +1,9%» in verde pieno, sotto in grigio «base +2,7%»: è andata peggio del solito ma il colore dice bene. Nella casella Media si legge «base +2,3% · da −0,1% a +3,9%»: l'intervallo è quello della media +1,9%, ma scritto lì sembra quello della base.
- **Che cosa comporta:** Chi guarda i numeri grandi si fida del verde, che qui contraddice il verdetto scritto sopra. Il margine d'errore, cioè la parte che dice quanto fidarsi, è attribuito al numero sbagliato.
- **Proposta:** Due righe distinte sotto il numero: «fra −0,1% e +3,9%» subito sotto la media, poi «di solito +2,3%». Mediana, media e «in positivo» in colore neutro (`text-foreground`): verde e rosso restano ai valori che sono una salita o una discesa (discesa e salita massima). Cambiare «base» in «di solito» nelle caselle, con la spiegazione di «base» nella «i» già presente.
- **Correzione alla proposta (vale questa):** Prima cosa: due righe, «fra −0,1% e +3,9% (95%)» poi «base +2,3%». Togliere il tono a mediana e media quando il verdetto non è «diversa dalla base». Non cambiare «base» in «di solito» solo nelle caselle: la stessa parola sta in verdetto, legenda, istogramma e tabella, e si avrebbero due nomi per una cosa. O si cambia ovunque, o resta «base» con la «i» già presente.

#### mercati/ME12 — Studio: i nomi delle caselle sono tagliati, anche sul computer

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/studio/parti.tsx:42 (`truncate`) e 38 (`lg:grid-cols-4`)
- **Misura:** A 1440 sono tagliati «Mediana a 20 sedute», «Discesa massima», «Salita massima», «Calo prima del massimo»: si legge «MEDIANA A…», «CALO PRIM…». A 1280 anche «In positivo» e «Campione»; a 1920 ancora uno. Sul telefono succede uguale, e in «Cali e recuperi» «PROFONDITÀ TIPI…».
- **Che cosa comporta:** Il nome è ciò che dà senso al numero. «CALO PRIM… −0,8%» non si capisce senza aprire la «i», a ogni risultato.
- **Proposta:** Togliere `truncate` e l'interlinea larga: `text-xs leading-tight` in minuscolo normale, massimo due righe con `min-h-[2lh]` così i numeri restano allineati nella fila. Accorciare i testi: «Mediana» (le sedute sono già nella frase), «Discesa max», «Salita max», «Calo prima del max».
- **Correzione alla proposta (vale questa):** Togliere truncate e maiuscolo spaziato, due righe al massimo con altezza minima: ok. I testi stanno in GraficoPercorso.tsx:79-86, non in parti.tsx. «Calo prima del max» è già usato in ElencoCasi.tsx:113, quindi è coerente. Passare la griglia da lg:grid-cols-4 a 2xl:grid-cols-4 aiuterebbe da sola fra 1280 e 1535, ma allunga la pagina: basta il testo su due righe.

### Fetta 3: Scrivere nei campi

Il valore si convalida all'uscita, non a ogni tasto.

#### mercati/ME2 — Studio: i campi numerici cambiano quello che si sta scrivendo

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/studio/ModuloStudio.tsx:118-125 (onChange con Number(...)), 195 e 201 (Math.max(1, …))
- **Misura:** Provato a tastiera. Entità: si svuota il campo e compare «1»; scrivendo 15 diventa 115. Sedute: si svuota e compare «0»; scrivendo 10 diventa 010. Obiettivo: scrivendo 10 resta «010». Scrivendo 2.5 nell'entità resta «15».
- **Che cosa comporta:** Capita ogni volta che si cancella un numero per riscriverlo, cioè nel gesto più comune del modulo, soprattutto sul telefono. Il rischio peggiore è silenzioso: si calcola su −115% invece di −15% e si legge un risultato «nessun caso» senza capire perché.
- **Proposta:** Tenere in Numero una bozza di testo (`useState<string>`), aggiornata dal valore esterno solo quando il campo non ha il fuoco. In onChange passare il numero al modulo solo se il testo è un numero dentro minimo e massimo; il taglio ai limiti si fa in onBlur, non mentre si scrive. Accettare la virgola: `inputMode="decimal"` e sostituzione di «,» con «.». In onFocus selezionare tutto. Test: svuota, scrivi 15, il campo vale 15.
- **Correzione alla proposta (vale questa):** Proposta giusta (bozza di testo, taglio in onBlur, selezione al fuoco, virgola accettata). Attenzione: con inputMode decimal il campo deve diventare type=text, perché type=number non passa la virgola in modo uniforme; allora min e max vanno controllati a mano. Premendo Invio senza uscire dal campo il blur non scatta: confermare la bozza anche all'invio del modulo.

### Fetta 4: L'attesa che dice che cosa fa

La domanda resta, con lo stato del calcolo; la tabella di sensibilità arriva dopo senza spostare niente.

#### mercati/ME5 — Studio: quattro secondi di riquadro grigio muto, poi altri cinque per la tabella di sensibilità

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/pages/StudioPage.tsx:210 (riquadro `h-64 animate-pulse aria-hidden`) e 308-311 (GrigliaSensibilita montata solo dentro il risultato); components/studio/Sensibilita.tsx:17
- **Misura:** Tempi misurati in produzione: dopo_movimento 3,9 s, sensibilità 5,2 s. Cronologia sul banco con quei tempi: domanda chiesta a 0,35 s, risposta a 4,2 s, sensibilità chiesta solo a 4,3 s e arrivata a 9,5 s. La foto mostra una scheda vuota senza una parola; il riquadro è anche nascosto ai lettori di schermo.
- **Che cosa comporta:** A ogni domanda si aspetta senza sapere se sta lavorando o se è bloccato. La tabella arriva quando si è già letto il resto.
- **Proposta:** 1) Al posto del riquadro muto, la forma del risultato (frase, verdetto, quattro caselle) con il testo `role="status"`: «Calcolo su tutta la storia di AAPL: di solito 4-5 secondi». 2) Chiedere la sensibilità insieme alla domanda principale, spostando la sua useQuery in un hook chiamato dalla pagina: sulla carta la fine passa da circa 9,5 a circa 5,5 secondi. Prima verificare che le due richieste insieme non si rallentino a vicenda sul server. 3) Cambiando solo un numero della stessa domanda, tenere il risultato vecchio attenuato con «Ricalcolo…».
- **Secondo controllo (in parte):** Tempi registrati in produzione: dopo_movimento 3.872 ms, sensibilita 5.195 ms. Foto a 1,5 s: riquadro quasi bianco senza testo, con aria-hidden (StudioPage.tsx:210). La sensibilità parte solo a risultato montato (righe 308-311). Quindi attesa muta e catena sono vere. Non dimostrato il guadagno a 5,5 s: i due endpoint sono funzioni sincrone dello stesso processo (backend/app/api/studio.py:227 e 311); se il tempo è calcolo Python si rallentano a vicenda e il risultato principale potrebbe arrivare più tardi di oggi.
- **Correzione alla proposta (vale questa):** Fare subito il punto 1 (testo role=status e forma del risultato) e il punto 3 (risultato precedente attenuato, solo a parità di simbolo e modello). Scrivere «di solito qualche secondo», perché gli altri modelli hanno tempi diversi. Il punto 2 solo dopo aver misurato le due richieste insieme: se la principale rallenta, lasciare la catena, dato che la tabella sta in fondo e arriva mentre si legge. Alternativa lato server: tenere in cache la serie e i risultati.

### Fetta 5: Telefono

Domanda una volta sola, risultato subito sotto, niente sotto la barra in basso.

#### mercati/ME13 — Studio sul telefono: la domanda è scritta quattro volte e il primo numero finisce sotto la barra

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/pages/StudioPage.tsx:447-477 (IntestazioneRisultato, pillola riga 468) e 636, 736-740 (scheda chiusa); components/studio/parti.tsx:289-294
- **Misura:** Foto studio_telefono: «AAPL · −3% in 5 · 20 sedute» nella scheda La domanda, titolo «AAPL · Dopo un movimento», pillola «−3% in 5 · 20 sedute», poi la stessa domanda per esteso in «In sintesi». Il primo numero sta a y 733-770, coperto dalla barra in basso che comincia a circa 753.
- **Che cosa comporta:** Ogni risultato aperto dal telefono, anche da un link salvato, mostra uno schermo intero senza un solo numero.
- **Proposta:** Sotto lg, col modulo chiuso, una sola scheda: titolo «AAPL · Dopo un movimento» su una riga, sotto la domanda in `text-sm` su due righe al massimo (senza taglio), a destra «Modifica» e l'icona Copia link da 40px. Togliere la scheda separata e la pillola: si risparmiano circa 130px. Il riquadro «In sintesi» resta e porta la risposta (ME3). La chiusura del modulo sul telefono rimane com'è.
- **Correzione alla proposta (vale questa):** Unire scheda chiusa e intestazione: ok, è compatibile con D-87. Tenere le etichette «al netto di», «rapporto con» e «con …», che oggi stanno accanto alla pillola: vanno nella riga della domanda. Se si fa ME3 la risposta sale già a circa y=360 e questo rilievo pesa meno: fare prima ME3. Limitare a isPhone, perché la chiusura del modulo dipende da quello e non da lg.
- **Già noto:** D-87 (chiuso: modulo ripiegato sul telefono); la ripetizione no

## Rischi

- La sintesi non deve suonare più sicura della misura: con un risultato non concludente lo dice nella stessa frase.

## Criteri di accettazione

- La sintesi porta numero di casi, orizzonte, mediana del caso, mediana di un periodo qualunque e il verdetto.
- I cinque numeri della distribuzione non si toccano a 375, 768, 1024, 1440 e 1680 px.
- Scrivendo in un campo numerico il testo non cambia sotto le dita.
- Su telefono la domanda compare una volta e il primo numero sta nella prima schermata.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

Nessuna: corregge cose che oggi non funzionano come dichiarato.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Studio, «Cali e recuperi» sul telefono a 375px: l'ultima colonna, Recupero, è tagliata a destra e non si può scorrere (tabella 341px in 286).** Mettere l'unità nell'intestazione («Discesa, sedute», «Recupero, sedute») e solo il numero nelle celle: si torna su una riga e la tabella rientra. Tenere la lista chiusa sul telefono. (frontend/src/components/studio/RisultatiNuovi.tsx:142-160)
- **Studio, «Dopo un segnale»: sul telefono 9 schede di casi precedono il confronto coi titoli simili, che è la risposta (y=2.287; i casi possono essere 50).** Prima «Contro cinque titoli simili», poi i casi: gli ultimi 3 aperti e gli altri dentro Dettagli «Tutti i 9 casi». (frontend/src/components/studio/RisultatoDopoSegnale.tsx:124-150)
- **Studio, sensibilità: con 20 sedute nessuna casella è riquadrata (le colonne sono 5, 10, 21, 63) ma la nota dice «Il riquadro è la domanda che hai fatto».** Se la combinazione non è in tabella scrivere «La tua domanda (20 sedute) sta fra le colonne 10 e 21». Allineare anche i due testi: riga 48 dice mediana, riga 91 differenza della media. (frontend/src/components/studio/Sensibilita.tsx:66 e 93)
- **Studio: cambiando modello o numeri resta a destra il risultato vecchio, senza avviso.** Quando la bozza è diversa dall'indirizzo, testo accanto a Calcola: «Domanda cambiata: premi Calcola». Risultato attenuato a `opacity-60`. (frontend/src/components/studio/ModuloStudio.tsx:405-414)
- **Studio, «Legame col mercato» e «Stagionalità»: a 1440 le date sotto l'asse si toccano («25/12/200714/12/2009») e il calendario taglia dicembre e la colonna Anno.** Asse con mese e anno («dic 2007»); calendario con `min-w-[600px]` e colonna Anno fissa a destra (`sticky right-0 bg-card`). (frontend/src/components/studio/RisultatoLegame.tsx:73-74; frontend/src/components/stats/CalendarioRendimenti.tsx:81)
- **Dallo Studio non si torna alla scheda del titolo studiato.** Rendere cliccabile il simbolo nel titolo del risultato, verso /stocks o /markets. (frontend/src/pages/StudioPage.tsx: 0 collegamenti nel contenuto)
- **Conferma nativa del browser tornata nello Studio.** Usare la conferma in due tocchi introdotta per D-34. (frontend/src/components/studio/Varianti.tsx:66)

## Piano a fette

- [ ] Fetta 1 — La sintesi risponde: Per esempio: «In 403 casi, nelle 20 sedute dopo, AAPL ha fatto in mediana +1,9%. In un periodo qualunque +2,7%. La differenza può essere caso»; file: `frontend/src/pages/StudioPage.tsx`, `frontend/src/components/studio/parti.tsx`, `frontend/src/components/studio/RisultatiNuovi.tsx`; test: vitest per ogni modello: concludente, non concludente, sotto 20 casi (frazione), zero casi; ~260 righe
- [ ] Fetta 2 — Numeri e caselle: Distribuzione che va a capo, nomi interi, colore e margine d'errore che non si scambiano; file: `frontend/src/components/studio/parti.tsx`; test: gate a 1024 e 1680: rettangoli dei cinque numeri separati; vitest sui colori; ~220 righe
- [ ] Fetta 3 — Scrivere nei campi: Il valore si convalida all'uscita, non a ogni tasto; file: `frontend/src/components/studio/ModuloStudio.tsx`; test: vitest: «-», «0,5», vuoto, incolla; ~100 righe
- [ ] Fetta 4 — L'attesa che dice che cosa fa: La domanda resta, con lo stato del calcolo; la tabella di sensibilità arriva dopo senza spostare niente; file: `frontend/src/pages/StudioPage.tsx`, `frontend/src/components/studio/Sensibilita.tsx`; test: vitest con risposta lenta; CLS nel gate; ~160 righe
- [ ] Fetta 5 — Telefono: Domanda una volta sola, risultato subito sotto, niente sotto la barra in basso; file: `frontend/src/pages/StudioPage.tsx`, `frontend/src/components/studio/parti.tsx`; test: gate mobile: primo numero entro la prima schermata; ~140 righe
