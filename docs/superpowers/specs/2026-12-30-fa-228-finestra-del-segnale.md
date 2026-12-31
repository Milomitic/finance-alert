# FA-228 — La finestra del segnale: tutta nello schermo, piano in alto, indietro che la chiude

**Stato:** pronta, da costruire a fette · **Priorità:** P1 · **Area:** Segnali  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** telefono/T6, segnali/SG3, segnali/SG4, interni/VI1, segnali/SG2, scuro/SC6, segnali/SG14, percorsi/P7, interni/I1, interni/I2, interni/I8

## Obiettivo

La finestra in cui si decide mostra subito che cosa è successo e che cosa prevede il piano, e su telefono si legge tutta.

## Cosa NON fa

- Non cambia livelli, stop, target né Forza e Probabilità: solo dove e come si leggono.
- Nessun consiglio: descrive il piano e i suoi costi.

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

### Fetta 1: Tutto dentro lo schermo

Riquadri impilati sotto `sm`, larghezza massima lo schermo, X e titolo fermi in alto mentre si scorre.

#### telefono/T6 — Il dettaglio del segnale su telefono e' tagliato a destra e la X sta sopra il testo, poi sparisce scorrendo

Impatto 4/5 · sforzo M · stesso difetto: segnali/SG1, riconciliazione/R3

- **Dove:** frontend/src/components/AlertDetailDialog.tsx:238-300 (testata su una riga, blocco destro shrink-0) e :366 (grid-cols-3 fisso); frontend/src/components/ui/dialog.tsx:88-97
- **Misura:** Con il segnale su XYZ il contenuto e' largo 420px in 373: «Rilevato in ritardo», la data e il bottone «Archivia» escono dal bordo. La X misura 17x17px a x 340-357 e cade dentro il testo «Rilevato…» (x 198-396). I tre riquadri sono larghi 100px e il contenuto ne vuole 127, 114 e 101: prezzo e «Invalidazione» escono dal riquadro. Il dialogo e' lungo 3.333px in una finestra di 729: dopo tre scorrimenti la X e' a -1.246.
- **Che cosa comporta:** E' la schermata che si apre dalla lista dei segnali. La data si legge a meta', Archivia si tocca a meta', e per chiudere dal fondo bisogna risalire quattro schermate o centrare la striscia scura in alto.
- **Proposta:** In dialog.tsx, sotto sm: tutto schermo (inset-0, translate 0, w-full, h-dvh, max-h-none, rounded-none), pb-[env(safe-area-inset-bottom)], e la X in una riga sticky top-0 z-10 bg-background alta 44px con bersaglio 44x44. Scrivere le classi come base mobile piu' sm:, non max-sm:, finche' T1 non e' rilasciato. In AlertDetailDialog: testata flex-col sm:flex-row; blocco data allineato a sinistra su una riga che va a capo, senza pr-6; riquadri grid-cols-2 sm:grid-cols-3 con il terzo col-span-2 sm:col-span-1. Provato iniettando il CSS: larghezza 373 su 373, riquadri 157/157/329, niente tagliato.
- **Correzione alla proposta (vale questa):** La parte su AlertDetailDialog è giusta. In dialog.tsx il tutto schermo non va messo come base per tutti: ingigantirebbe PriceAlertDialog (max-w-sm). Inoltre AlertDetailDialog, SetupDetailDialog, il giorno del calendario e i filtri passano max-h-[90dvh], che con tailwind-merge vince su un max-h-none nella base. Serve una variante, per esempio pienoSuTelefono, usata da quei quattro, togliendo lì il max-h sotto sm. Rivedere anche le animazioni slide-in da left-1/2.
- **Già noto:** E-24, aperto e ancora vero; il taglio a destra e i numeri sono nuovi

### Fetta 2: Costi e livelli detti bene

Avviso ambra quando il margine finisce prima dello stop; una frase lega «Invalidazione» e «Stop», che sono due prezzi diversi; l'escursione contraria ha il segno meno.

#### segnali/SG3 — Il preventivo dei costi scrive che allo stop si perde più del 200% del margine

Impatto 4/5 · sforzo S

- **Dove:** frontend/src/lib/costiEtoro.ts:42 e :50 (stopPctMargine senza tetto, e R calcolato sul nozionale); frontend/src/components/CostiEtoroPiano.tsx:32 (leva 5 di partenza) e la frase finale «Con leva ×…»
- **Misura:** Primo segnale della lista: «Con leva ×5 lo stop del piano vale −248,4% del margine». Ho ricalcolato i 50 segnali della prima pagina con la formula dell'app: in 17 su 50 lo stop, con la leva di partenza ×5, supera il 100% del margine, e in 30 su 50 supera il 50%. In quei casi anche il costo in R è troppo basso, perché divide per un rischio più grande del margine.
- **Che cosa comporta:** Il numero descrive una perdita che non può avvenire a quel livello: il margine finisce prima dello stop. Chi valuta il rischio legge il piano come eseguibile a ×5, mentre non lo è.
- **Proposta:** Quando stopPct × leva supera 100, sostituire la frase con un avviso ambra: «A ×5 il margine finisce prima dello stop: basta un movimento contrario del 20%, lo stop è al 49,7%. Con questo stop la leva massima è ×2.» (leva massima = parte intera di 100/stopPct, minimo 1). Nel selettore segnare come non adatte le leve oltre quel valore, senza disattivarle. Per quei casi mostrare «—» al posto dei costi in R. Aggiungere un test con stopPct 49,7 e leva 5.
- **Correzione alla proposta (vale questa):** Ok l'avviso e «—» in R. Il selettore offre solo ×1, ×2, ×5, ×10: scrivere «Fra le leve qui sopra, al massimo ×N», non una leva inesistente. Con stop al 49,7% la ×2 consuma già il 99,4% del margine, senza costi: soglia prudente a 90% o dirlo. Formulare «senza aggiungere margine, la posizione si chiude prima dello stop». Non cambiare la leva iniziale ×5: è una scelta motivata nel file.

#### segnali/SG4 — «Invalidazione» in cima e «Stop» in fondo sono due prezzi diversi, senza una parola che li leghi

Impatto 4/5 · sforzo S

- **Dove:** frontend/src/components/AlertDetailDialog.tsx:394-429 (riquadro Invalidazione); frontend/src/components/PlaybookView.tsx:62-67 (stop e target); la regola è in frontend/src/lib/tradePlaybook.ts (pavimento e tetto in ATR)
- **Misura:** Segnale XYZ: Invalidazione $30,12 in evidenza ambra, poi Stop $19,20 a 2.600px di distanza. Sui 50 segnali della prima pagina, in 35 lo stop del piano differisce dall'invalidazione di oltre lo 0,5% del prezzo. Nello stesso piano «Target 1 R:R 1.9» e «Target 2 R:R 1.9» sono lo stesso prezzo $74,39 (3 casi su 50). Unico indizio, quando agisce il tetto: «- cap vol.».
- **Che cosa comporta:** L'utente vede due livelli di uscita e non sa quale vale. È il dato su cui si decide quanto si rischia.
- **Proposta:** Mettere i due livelli nello stesso blocco Piano. Sotto lo stop, una riga sempre presente quando divergono: «Più largo dell'invalidazione ($30,12): lo stop non scende sotto 2,5 ATR» oppure «Più stretto dell'invalidazione: tetto a 8 ATR». Togliere «cap vol.». Se i due target coincidono (differenza sotto 0,1%), mostrare un solo riquadro «Target». Nessun cambio ai calcoli: solo a schermo.
- **Correzione alla proposta (vale questa):** Ok, ma il testo non può avere «2,5 ATR» fisso: il pavimento è 4 per Breve, 2,5 per Medio, 1 per Lungo. Esporre dal piano il motivo e il multiplo usati. Rinominare a schermo la linea del grafico «Invalidazione», e se utile aggiungere la linea dello stop del piano.

#### interni/VI1 — L'escursione avversa, cioè quanto il prezzo è andato contro, si legge con un «+»

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/alert/PlanOutcomeBlock.tsx:233 e frontend/src/components/alert/OutcomesView.tsx:185 (formatR su mae_r, che è una grandezza positiva); frontend/src/lib/planOutcome.ts:229-231
- **Misura:** Segnale XYZ del 22 settembre, chiuso allo stop: «escursione avversa +1.1R · a favore +0.5R». Il dato è mae_r 1,079, cioè 1,08R contro. In Esiti la tessera «Escursione avversa sui vinti» dice «+0.2R». Il significato è spiegato solo da title=, che sul telefono non si apre.
- **Che cosa comporta:** Movimento contrario e movimento favorevole portano lo stesso segno, e nella stessa finestra «−1.0R» vuol dire perdita: il +1.1R si legge come un guadagno.
- **Proposta:** Mostrare l'escursione avversa come −|mae_r|: «contro −1,1R · a favore +0,5R», e «−0,2R» nella tessera di Esiti. Con valore zero nessun segno. Da fare insieme alla modifica di formatR di I10.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

### Fetta 3: Grafico e piano per primi

Il grafico si carica dopo l'apertura, coi colori del tema; il piano con la sua azione viene subito dopo i riquadri.

#### segnali/SG2 — Nella finestra il piano e l'unica azione stanno in fondo, dopo tre schermate e mezza

Impatto 4/5 · sforzo M · stesso difetto: riconciliazione/R11

- **Dove:** frontend/src/components/AlertDetailDialog.tsx:501-640 (direzione), :650-662 (esito del piano e scala storica), :664 (grafico), :690-737 (catena e fattori), :739-776 (piano operativo, costi, tracciamento)
- **Misura:** Telefono: finestra alta 3.333px in un riquadro di 729. Il grafico parte a 1.578, «Piano operativo» a 2.641, «Traccia trade» a 3.279. Desktop 1440: 2.518px in 808, grafico a 1.068, piano a 2.088, bottone a 2.468. A 2560 il grafico parte a 1.193 di 1.294 visibili: resta fuori anche lì. In cima, per un segnale fresco, c'è «Esito in attesa dell'orizzonte». La stessa data di rilevazione è detta quattro volte (Rilevato, 7g fa, +7g vs segnale, riquadro «Segnale del»). L'avanzamento del piano è detto tre volte (4,1% del tragitto, 6,8% del primo target, massimo al 7%).
- **Che cosa comporta:** Chi vuole capire il segnale e pesarne rischio e costi deve attraversare statistiche sui piani passati prima di vedere grafico, stop e target. I livelli stanno a due schermate dal prezzo d'ingresso.
- **Proposta:** Ordine: testata (tipo, verso, ticker, una riga «Comparso mar 22 dic · 7 giorni dopo la candela · rivisto 1 volta»), poi «Grafico», poi «Piano» (ingresso, stop, target, rischio, con dentro lo stato «Aperto: al 4% della strada, massimo 7% il 24 dic»), poi «Costi su eToro», poi «Perché è scattato» (catena, Forza e fattori, conflitto, ampiezza, origine), poi «Com'è andata» (direzione e scala storica). Se l'esito non è maturo, una riga sola: «Direzione: si misura a fine orizzonte». JSON in fondo. Da lg due colonne (larghezza max-w-6xl): grafico e perché a sinistra, piano e costi a destra. Su telefono piede fisso con «Traccia», «Apri il titolo», «Archivia».
- **Correzione alla proposta (vale questa):** Procedere in due passi. Primo (S): spostare Grafico e Piano operativo con costi e Traccia subito dopo i riquadri, poi catena e fattori, poi direzione e scala storica. Secondo (M): due colonne da lg e piede fisso su telefono. Se l'esito è maturo, tenerne una riga in testata: per un segnale chiuso è la prima cosa che si cerca.
- **Già noto:** D-12: ancora vero oggi, e peggiorato: la scala storica (FA-206) ha aggiunto circa 650px sopra il grafico su telefono

#### scuro/SC6 — Il grafico dentro la finestra del segnale è disegnato con i grigi del tema chiaro: in scuro mirino e collegamenti spariscono

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/SignalChartSvg.tsx:269 (date), :359 (collegamento fra numero e candela), :377-378 (mirino), :380-382 (etichette del mirino)
- **Misura:** Colori fissi: date #64748b 3,94:1; mirino #475569 2,47:1; collegamento #0f172a al 50% 1,02:1, cioè invisibile; fondo delle etichette del mirino #0f172a 1,05:1. Sullo stesso grafico due date vicine («15/12» e «17/12») si sovrappongono e la scritta «Stop / invalidazione» cade sopra le candele.
- **Che cosa comporta:** Aprendo un segnale in scuro non si capisce a quale candela si riferisca ciascun numero della spiegazione, e il mirino si segue a fatica.
- **Proposta:** Sostituire i fissi con i token: date e mirino «hsl(var(--muted-foreground))» (circa 7:1 in scuro); collegamento «hsl(var(--foreground))» con opacità 0,5; etichette del mirino con fondo «hsl(var(--foreground))» e testo «hsl(var(--background))». Saltare una data se dista meno di 40 unità dalla precedente. Dare a «Stop / invalidazione» un contorno del colore della scheda (paint-order stroke, 3px).
- **Secondo controllo (in parte):** Colori e contrasti giusti: date 3,94; mirino 2,47 (1,91 con la sua opacità 0,75); collegamento 1,02; fondo delle etichette 1,05. Gonfiato l'effetto: il testo bianco delle etichette si legge, e a ogni numero corrisponde una guida verticale tratteggiata alla stessa x che porta alla candela e alla data. Le date «15/12» e «17/12» sovrapposte e la scritta «Stop / invalidazione» sulle candele sono vere, ma in entrambi i temi.
- **Correzione alla proposta (vale questa):** Token come proposto. Per le date non usare 40 unità fisse: il corpo cresce sul telefono (stato «corpo»), quindi saltare la data se dista meno di 3,5 volte «corpo» dalla precedente scritta. Le tre date uguali sulla stessa candela vanno disegnate una volta sola. Il contorno della scritta va del colore della finestra (--background), non della scheda.

#### segnali/SG14 — La prima apertura della finestra su telefono blocca lo schermo per circa 0,4 secondi

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/AlertDetailDialog.tsx:236-790 (tutto il contenuto nel primo disegno); frontend/src/components/ui/dialog.tsx (fuoco iniziale)
- **Misura:** Misure: INP 400ms con CPU 4x. Mie misure: prima apertura 384 e 400ms, di cui 319-344 di lavoro nel gestore del tocco; le successive 192-320ms. Con una sola riga in lista al posto di 50 la prima apertura resta 336-400ms: il peso è la finestra, non la lista dietro. Togliere l'animazione non migliora. Nel profilo spicca focus() con 105ms, un ricalcolo forzato di tutto il contenuto. Tempi presi a macchina condivisa: valgono i confronti, non i decimali.
- **Che cosa comporta:** Si tocca un segnale e per un attimo non accade nulla. Succede alla prima finestra di ogni visita, che è la più frequente.
- **Proposta:** Disegnare subito testata, riquadri e lo spazio del grafico (altezza riservata). Montare il resto al fotogramma dopo con startTransition: scala storica, catena, fattori, piano, costi. Obiettivo: sotto 200ms alla prima apertura con lo stesso banco. Memoizzare la lista non serve, come mostra la prova con una riga. Rimisurare con agenti/segnali/La prova.
- **Secondo controllo (in parte):** Rilanciato La prova a CPU 4x: prima apertura 288 e 360ms con 50 righe, 280 e 320 con una. Quindi la finestra pesa, ma meno di 400ms e con tempi rumorosi. Nelle aperture successive la lista conta: 160-256ms con 50 righe contro 112-160 con una. Il RUM vero dà INP 8-120ms, con pochi campioni. I 105ms di focus() non li ho riprodotti.
- **Correzione alla proposta (vale questa):** Farlo insieme a SG2, non da solo: con grafico e piano in alto cambia che cosa va disegnato subito. Rimandare solo scala storica, catena e fattori, riservando l'altezza per non far saltare la pagina. L'obiettivo sotto 200ms non è provato. Non dire che la lista non conta: vale solo per la prima apertura.

### Fetta 4: Il segnale aperto sta nell'indirizzo

Aprire aggiunge un parametro, chiudere lo toglie; indietro chiude; un indirizzo copiato riapre lo stesso segnale. Il parametro lo legge un hook solo, una volta per pagina, e non la finestra: la aprono sette componenti e più copie montate reagirebbero insieme. Passare al segnale opposto sostituisce l'indirizzo, non aggiunge un passo.

#### percorsi/P7 — Con un segnale aperto, il tasto indietro del telefono esce dalla pagina invece di chiuderlo

Impatto 4/5 · sforzo M · stesso difetto: riconciliazione/R12, telefono/T7

- **Dove:** frontend/src/components/AlertDetailDialog.tsx e chi lo apre (AlertsTable, SetupsView, OutcomesView); nessun parametro nell'indirizzo
- **Misura:** Da /alerts, aperto il dettaglio di ONTO: l'indirizzo resta /alerts e la cronologia resta a 2 voci. Premuto indietro si finisce su /, con filtri e punto di lettura persi. Provato su telefono e desktop. Sul telefono il dettaglio copre quasi tutto lo schermo, quindi sembra una pagina.
- **Che cosa comporta:** Il gesto più naturale su Android fa perdere il posto. E un segnale non si può salvare né riaprire da un collegamento.
- **Proposta:** Il dettaglio si apre con ?segnale=<id>, aggiungendo una voce alla cronologia; indietro toglie il parametro e chiude. Da un segnale in conflitto sostituire l'id, non impilare un secondo dialogo. Aprendo direttamente l'indirizzo, la x toglie il parametro e lascia la lista. Serve anche a Telegram e a Posizioni per puntare a un segnale preciso.
- **Correzione alla proposta (vale questa):** Ok. Il parametro convive con i filtri: searchFromState riparte dai parametri correnti e non tocca chiavi altrui. Aprire con push, chiudere con la x tornando indietro solo se la voce l'ha aggiunta l'app, altrimenti replace senza parametro. Mettere la logica in un solo hook usato da tutti e sei i punti che aprono il dialogo; RigaConflitto sostituisce l'id con replace. Serve la lettura del singolo segnale per id, che gli Esiti già usano.
- **Già noto:** D-13, ancora vero; il tasto indietro che esce è nuovo

### Fetta 5: «Traccia trade»

Numeri all'italiana accettati e motivo scritto quando il bottone è spento; con il piano già chiuso il modulo non si offre.

#### interni/I1 — Un segnale col piano già chiuso allo stop offre ancora «Traccia trade», col prezzo d'ingresso di tre mesi fa e senza dire quello di oggi

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/AlertDetailDialog.tsx:747-780 (Piano operativo, costi e modulo resi senza guardare alert.plan); frontend/src/components/TrackTradeForm.tsx:56-59 (campi precompilati dal piano)
- **Misura:** Segnale XYZ del 22 settembre (dato registrato): la finestra dice «Stop −1.0R, 13 ott, ha chiuso la posizione» e più sotto propone Entry 151.95, Stop 118.49, Target 252.33 col bottone «Apri posizione» attivo. Premuto (risposta finta), spedisce proprio quei numeri. La quotazione registrata è 38,03: sotto lo stop. Dei 218 segnali registrati, 20 non archiviati hanno il piano già chiuso. Nei 50 più rilevanti il prezzo si è già spostato di oltre il 3% dall'ingresso in 8 casi.
- **Che cosa comporta:** Quando rileggi un segnale vecchio e lo tracci, nasce una posizione con un ingresso che non hai avuto e uno stop già superato: il controllo automatico può chiuderla subito in perdita, e quel risultato entra nei totali delle posizioni tracciate. Anche su un segnale di pochi giorni non vedi che il prezzo si è mosso.
- **Proposta:** 1) Se alert.plan esiste, al posto di costi e modulo mettere una riga: «Piano chiuso il 13 ott allo stop. I livelli qui sopra sono quelli di allora.» Titolo della sezione: «Piano operativo di allora». 2) Se il piano è aperto, sopra i campi: «Ora 38,03 $ · −0,3% dall'ingresso del piano», con un bottone testuale «Usa il prezzo di ora» che riempie Ingresso. 3) Se il prezzo è già oltre stop o target, avviso «Il prezzo è già oltre lo stop: la posizione si chiuderebbe subito» e bottone spento.
- **Correzione alla proposta (vale questa):** Ok il punto 1, col testo che segue l'esito: «allo stop», «al target», «a orizzonte scaduto», «stop e target nella stessa seduta». Il punto 2 (prezzo di ora e distanza dall'ingresso) è la parte utile sui segnali vivi. Il punto 3 oggi non scatterebbe su nessun piano aperto dei 50: tenerlo come semplice controllo nel modulo. Se la quotazione manca, non mostrare la riga e non spegnere il bottone.

#### interni/I2 — Nel modulo «Traccia trade» 1.000 azioni diventano 1, e «1.234,50» spegne il bottone senza dire perché

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/TrackTradeForm.tsx:18-21 (parsePrice), :94-104 (controlli), :120 (div invece di form), :160 (nota nascosta su telefono)
- **Misura:** Provato a 375 e 1440. Quantità «1.000»: parte size: 1. Ingresso «1.234,50», quantità «abc», ingresso vuoto: «Apri posizione» si spegne e non compare nessun messaggio. Ingresso 20 con stop 19,20 e target 74,39: nessun controllo sul posto dell'ingresso rispetto allo stop. Dopo un rifiuto del server l'errore resta a schermo anche cambiando i campi. Invio non salva. La nota «Senza size il P&L è solo in %» non c'è su telefono. Foto: agenti/interni/la foto, dove si vede un errore vecchio accanto a un campo sbagliato non segnalato.
- **Che cosa comporta:** Se scrivi la quantità come la scrivi di solito, la posizione nasce mille volte più piccola e non te ne accorgi finché non guardi l'importo. Negli altri casi resti davanti a un bottone grigio senza sapere quale campo correggere.
- **Proposta:** Lettura italiana: se c'è la virgola, i punti sono migliaia; se c'è solo un punto seguito da esattamente tre cifre, nella Quantità sono migliaia, nei prezzi si chiede («1.234: intendi 1234 o 1,234?»). Precompilare con la virgola. Messaggio sotto il campo sbagliato, in rosso da errore: «Scrivi un numero, per esempio 142,50». Controllo «L'ingresso deve stare fra stop e target». Sotto i campi il riepilogo di ciò che si salva: «10 azioni a 38,15 $ · impegno 381,50 $». <form onSubmit>, errore del server azzerato al primo tasto, nota sulla quantità visibile anche su telefono. Etichette: Ingresso, Stop, Target, Quantità (facoltativa).
- **Correzione alla proposta (vale questa):** Ok, con una semplificazione: niente domanda sui prezzi ambigui, basta il riepilogo «10 azioni a 38,15 $ · impegno 381,50 $» sotto i campi, che rende visibile ogni lettura sbagliata. Attenzione alle quantità frazionarie: «1.234» letto come mille azioni è giusto solo se il campo dice che i decimali vogliono la virgola (segnaposto «es. 10 o 2,5»). La valuta del riepilogo passa da lib/money.ts, e senza valuta niente simbolo. Il controllo su ingresso e stop era già in D-27 (docs/analisi-frontend-parziali/D), ancora aperto: gia_noto va corretto.

### Fetta 6: La finestra del setup

Dice da quando si aspetta, quando scade e se c'è una trimestrale in arrivo.

#### interni/I8 — La finestra del setup non dice da quando si aspetta, quando scade né che c'è una trimestrale in arrivo

Impatto 2/5 · sforzo M

- **Dove:** frontend/src/components/setups/SetupDetailDialog.tsx:92-133 (solo i giorni d'attesa), :225 (chiavi inglesi dei fattori), :243-249 (nota e «Apri il titolo» in fondo)
- **Misura:** Aperti SGRO.L e MPC. La risposta contiene la scadenza (pending_until, per esempio 21 gennaio 2027), la prima osservazione (first_seen_at) e la prossima trimestrale (next_earnings_date): nessuna delle tre compare, e la riga dell'elenco da cui si arriva la trimestrale la segnala con un'icona. I fattori hanno nomi inglesi ricavati dalle chiavi. Con un giorno solo scrive «in attesa da 1 giorni». Su telefono la finestra è alta 1.019-1.060 px in 729 visibili: i tre riquadri con la loro prosa occupano circa 400 px e «Apri il titolo» resta sotto la piega.
- **Che cosa comporta:** Apri il dettaglio per decidere se tenere d'occhio il titolo, e mancano proprio le date: quanto tempo ha ancora, e se in mezzo c'è un evento che può muovere il prezzo. Per saperlo devi tornare all'elenco o aprire la scheda del titolo.
- **Proposta:** Sotto il titolo una riga di date: «In formazione dal 12 dic · scade il 21 gen · trimestrale il 14 gen», con la trimestrale evidenziata se cade prima della scadenza. Poi «Che cosa manca», poi i tre numeri in una griglia a tre colonne col solo valore e la spiegazione dietro info-hint (da circa 400 a 90 px su telefono), poi i fattori coi nomi italiani di FATTORI_LABEL. «Apri il titolo» in una barra ferma in fondo (sticky bottom-0) e accanto «Esiti passati su SGRO.L», che è il rimando già usato nella finestra del segnale. «1 giorno» al singolare.
- **Secondo controllo (in parte):** Aperti SGRO.L, MPC e MUV2.DE. Scadenza, data d'inizio e trimestrale non compaiono, pur essendo nella risposta. Fattori in inglese («gate tagged», «trend alignment»). «1 giorni» viene dal codice (SetupDetailDialog.tsx, `${days} giorni`). Telefono: 1.019-1.067 px in 729, i tre riquadri 391-408 px, «Apri il titolo» a 946-994. A 1440 la finestra entra intera (656-680 px). Due correzioni. Primo: l'icona della trimestrale nell'elenco compare solo se cade prima della scadenza (SetupConditionGroup.tsx:140), e nessuno dei 50 setup registrati è in quel caso; per SGRO.L la trimestrale è il 10 febbraio e la scadenza il 21 gennaio. Secondo: il titolo si apre già toccando il ticker in testata, quindi il bottone sotto la piega pesa poco.
- **Correzione alla proposta (vale questa):** Riga di date ok: «In formazione dal 24 dic · scade il 21 gen»; la trimestrale si aggiunge solo se cade entro la scadenza, con la stessa regola dell'elenco (earningsProximityDays). FATTORI_LABEL non esiste: la mappa è FACTOR_LABELS, privata in SignalSnapshotView.tsx:46. Va spostata in lib/ e completata, perché mancano gate_squeeze, gate_tagged, gate_rsi_extreme e level_distance. Niente barra ferma in fondo: con i tre riquadri compattati la finestra scende verso i 730 px. Il collegamento agli esiti passati del titolo va bene; confina con D-29.

**Nota della fetta 3:** fatto il primo dei due passi di SG2 (ordine delle sezioni, riga dell'esito in
testata). Le due colonne da `lg` e il piede fisso su telefono non sono nel piano a fette e restano fuori.
Di SG14 si rimandano al secondo disegno grafico, perché del segnale ed esiti; il tempo di apertura non è
stato rimisurato. Il contrasto del grafico in scuro non è misurato nel browser (il seme non ha catene di segnale da disegnare): lo coprono solo i test sui colori usati.

## Rimedio già provato in una copia

Differenze rispetto al commit `5411b5f3`, provate a schermo il 30/12 (`tsc -b` pulito, misure prima e dopo a
375, 768, 1440, 1920 e 2560 px). Non hanno test e non sono passate dal gate: sono un punto di
partenza, non la soluzione da incollare.

```diff
--- a/frontend/src/components/AlertDetailDialog.tsx
+++ b/frontend/src/components/AlertDetailDialog.tsx
@@ -239,8 +239,8 @@
         <DialogHeader
           className={cn("p-5 pb-4 space-y-2 border-l-4", TONE_BORDER_LEFT[meta.tone])}
         >
-          <div className="flex items-start justify-between gap-3">
-            <div className="flex items-center gap-2 flex-wrap">
+          <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:gap-3">
+            <div className="flex items-center gap-2 flex-wrap pr-10 sm:pr-0">
               <AlertKindChip alert={alert} />
               <AlertToneChip alert={alert} />
               {(() => {
@@ -275,10 +275,10 @@
                 );
               })()}
             </div>
-            <div className="text-right shrink-0 pr-6">
+            <div className="shrink-0 sm:pr-6 sm:text-right">
               <div
                 className={cn(
-                  "flex items-center justify-end gap-1 text-[0.7059rem] font-semibold",
+                  "flex items-center gap-1 text-[0.7059rem] font-semibold sm:justify-end",
                   delayed ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                 )}
               >
@@ -363,7 +363,7 @@
           </DialogDescription>
         </DialogHeader>
 
-        <div className="px-5 grid grid-cols-3 gap-3">
+        <div className="px-5 grid grid-cols-2 sm:grid-cols-3 gap-3">
           <div className="rounded-lg border border-border/60 bg-muted/30 dark:bg-muted/15 p-3">
             <div className="flex items-center gap-1 text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold">
               <DollarSign className="h-3 w-3" />
```

## Rischi

- Il segnale nell'indirizzo cambia la cronologia del browser: aprire e chiudere dieci finestre non deve lasciare dieci passi indietro.

## Criteri di accettazione

- A 375 e 430 px niente esce a destra e la X resta visibile scorrendo.
- Il piano comincia entro 900 px dall'inizio della finestra su telefono (oggi 2.641).
- Il tasto indietro chiude la finestra e lascia sulla stessa pagina, nello stesso punto.
- Quando stop per leva supera il 90% del margine compare un avviso, non una perdita impossibile.
- Scrivendo «1.000» se ne registrano mille.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Ordine**: riquadri, grafico e piano, perché del segnale, esiti storici. Scelta predefinita: questo.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Aprendo un segnale il focus parte da «Archivia», l'azione che lo toglie dalla lista.** `onOpenAutoFocus` sul titolo del dialogo (`tabIndex={-1}`), cosi' un Invio di troppo non archivia. (frontend/src/components/AlertDetailDialog.tsx:313)
- **Nel dettaglio del segnale su telefono i prezzi escono dai riquadri e la x copre «Rilevato».** Sotto sm griglia a due colonne con la data su tutta la larghezza, prezzo text-lg; pr-10 sulla riga in alto per lasciare posto alla x. (frontend/src/components/AlertDetailDialog.tsx, tre riquadri in testa, foto a 390 px (ONTO: «$175,49» oltre il bordo))
- **«Mostra JSON grezzo» nel dettaglio di un segnale.** Spostarlo in Diagnostica o toglierlo. (frontend/src/components/AlertDetailDialog.tsx, in fondo)
- **Prezzo, invalidazione e stop del piano senza spiegare la differenza.** Se il prezzo è già oltre l'invalidazione dirlo: «già oltre alla rilevazione»; una riga che distingue invalidazione e stop. (Dettaglio ONTO: $175,00, invalidazione $175,49 (già superata) e stop $143,66)
- **«1 fondi» nella finestra del segnale.** «1 fondo» al singolare. (frontend/src/components/institutionals (HolderCountBadge))
- **«confirmation_count» grezzo fra i fattori di forza.** Aggiungere confirmation_count: «Eventi concomitanti». Compare in 44 dei 50 segnali della prima pagina. Correggere anche «Estremita RSI» ed «Entita cluster acquisti». (frontend/src/components/SignalSnapshotView.tsx:45-84 (FACTOR_LABELS))
- **La pastiglia «conferma» verde dice «rinforza il segnale», contro la conclusione del progetto.** Pastiglia neutra bg-muted «stesso giorno», spiegazione in InfoHint. D-16, ancora vera. (frontend/src/components/SignalSnapshotView.tsx, ramo step.kind === "confirmation")
- **Gergo e inglese nella finestra.** Ingresso, Quantità, «Traccia la posizione», «al netto del mercato 51%», «Rialzista». D-17 e D-18, ancora vere. (frontend/src/components/PlaybookView.tsx:63; TrackTradeForm.tsx (Entry, Size, Traccia trade); SignalSnapshotView.tsx (skill, edge); AlertChips (BULLISH))
- **«Le altre volte su XYZ» porta allo Studio ma sembra un filtro della lista.** «Nello Studio: le altre volte su XYZ». Resta sotto il grafico. (frontend/src/components/AlertDetailDialog.tsx, sotto il grafico (dopoSegnale))
- **Aprire il dettaglio non cambia l'indirizzo: Indietro sul telefono esce dalla pagina invece di chiudere la finestra.** ?segnale=ID con una voce di cronologia: Indietro chiude la finestra e un segnale diventa ritrovabile. D-13, ancora vera. Dedotto dal codice, non provato su un telefono. (frontend/src/components/alert/SignalsView.tsx:51 (openDetail nello stato))
- **La finestra non sa se il titolo è già in portafoglio su eToro.** Se rilevanza è «posizione», sopra il bottone: «Hai già questo titolo in posizione → vedi». Evita di tracciare a mano un doppione, che la pagina Posizioni poi chiede di chiudere. (frontend/src/components/AlertDetailDialog.tsx, sezione Piano operativo (il campo rilevanza c'è già))
- **Grafico del segnale su telefono: etichette sovrapposte e linea dello stop con scritta illeggibile.** Sotto 420px mostrare la data solo della prima e dell'ultima tappa, saltare quelle a meno di 40px e portare la scritta dello stop a sinistra, sotto la linea. (frontend/src/components/SignalChartSvg.tsx (date delle tappe e scritta «Stop / invalidazione»))

## Piano a fette

- [x] Fetta 1 — Tutto dentro lo schermo: Riquadri impilati sotto `sm`, larghezza massima lo schermo, X e titolo fermi in alto mentre si scorre; file: `frontend/src/components/AlertDetailDialog.tsx`, `frontend/src/components/ui/dialog.tsx`; test: gate mobile con la finestra aperta su un segnale del seme: nessun elemento oltre il bordo, X visibile dopo 600 px; ~120 righe
- [x] Fetta 2 — Costi e livelli detti bene: Avviso ambra quando il margine finisce prima dello stop; una frase lega «Invalidazione» e «Stop», che sono due prezzi diversi; l'escursione contraria ha il segno meno; file: `frontend/src/lib/costiEtoro.ts`, `frontend/src/components/CostiEtoroPiano.tsx`, `frontend/src/components/AlertDetailDialog.tsx`, `frontend/src/components/PlaybookView.tsx`, `frontend/src/lib/tradePlaybook.ts`, `frontend/src/components/alert/PlanOutcomeBlock.tsx`, `frontend/src/components/alert/OutcomesView.tsx`, `frontend/src/lib/planOutcome.ts`; test: vitest: stop al 49,7% con leva 5, 2 e 1; i due livelli uguali e diversi; ~200 righe
- [x] Fetta 3 — Grafico e piano per primi: Il grafico si carica dopo l'apertura, coi colori del tema; il piano con la sua azione viene subito dopo i riquadri; file: `frontend/src/components/AlertDetailDialog.tsx`, `frontend/src/components/SignalChartSvg.tsx`, `frontend/src/components/ui/dialog.tsx`; test: vitest sull'ordine delle sezioni; tema scuro nel test di contrasto; il grafico non entra nel primo disegno; ~250 righe
- [x] Fetta 4 — Il segnale aperto sta nell'indirizzo: Aprire aggiunge un parametro, chiudere lo toglie; indietro chiude; un indirizzo copiato riapre lo stesso segnale. Il parametro lo legge un hook solo, una volta per pagina, e non la finestra: la aprono sette componenti e più copie montate reagirebbero insieme. Passare al segnale opposto sostituisce l'indirizzo, non aggiunge un passo; file: `frontend/src/hooks/useSegnaleAperto.ts`, `frontend/src/components/alert/SignalsView.tsx`, `frontend/src/components/alert/OutcomesView.tsx`, `frontend/src/components/setups/SetupsView.tsx`, `frontend/src/pages/PositionsPage.tsx`, `frontend/src/components/dashboard/RecentAlertsFeed.tsx`, `frontend/src/components/stock/StockAlertsHistoryCard.tsx`; test: vitest con la cronologia: apri e indietro, apri e X, indirizzo diretto, segnale che non esiste, passaggio al segnale opposto; ~300 righe
- [x] Fetta 5 — «Traccia trade»: Numeri all'italiana accettati e motivo scritto quando il bottone è spento; con il piano già chiuso il modulo non si offre; file: `frontend/src/components/AlertDetailDialog.tsx`, `frontend/src/components/TrackTradeForm.tsx`; test: vitest: «1.000», «1.234,50», «1.000,5», vuoto, lettere; segnale col piano chiuso allo stop; ~150 righe
- [ ] Fetta 6 — La finestra del setup: Dice da quando si aspetta, quando scade e se c'è una trimestrale in arrivo; file: `frontend/src/components/setups/SetupDetailDialog.tsx`; test: vitest coi tre dati presenti e assenti; ~180 righe
