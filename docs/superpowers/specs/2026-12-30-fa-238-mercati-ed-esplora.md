# FA-238 — Mercati, dettaglio indice ed Esplora: la stessa misura ovunque e tabelle intere

**Stato:** pronta, da costruire a fette · **Priorità:** P2 · **Area:** Mercati  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** screener/H13, mercati/ME7, mercati/ME8, prestazioni/PR11, prestazioni/PR5, mercati/ME9, prestazioni/H2, mercati/ME14, screener/H11, mercati/VM1, screener/H12

## Obiettivo

Un valore ha una definizione sola, le tabelle si leggono intere e i grafici seguono il dito.

## Cosa NON fa

- Non aggiunge mercati né indicatori.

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

### Fetta 1: Lo stesso mese

Tabella e legenda partono dalla stessa seduta: l'ultima prima del limite. Il server oggi taglia la serie al limite, quindi quella seduta non arriva al browser: va inclusa.

#### screener/H13 — Lo stesso rendimento a un mese vale +5,7% nella tabella e +3,5% nella legenda del grafico sopra

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/lib/sectorPerformance.ts:39-46 (`ribasa` parte dalla prima seduta DOPO la data limite); frontend/src/components/sectors/SectorPerformance.tsx:54 e :78-92
- **Misura:** Information Technology, pulsante 1M: legenda Settore +3,5%, S&P 500 +0,8%; tabella subito sotto, colonna 1M: +5,7% e +1,4%. Il limite cade di sabato 28 novembre: il grafico parte dal 30, la tabella dal 27; rifatto il conto sulla serie dal 27 novembre si ottiene 5,71 e 1,41, identico alla tabella. Anche a un anno: +29,5% in legenda, +28,9% in tabella e nella tessera «Un anno» (foto settore_desktop_light_1).
- **Che cosa comporta:** Due numeri diversi per la stessa domanda nella stessa scheda: succede ogni volta che la data limite cade in un giorno senza seduta, e non si sa a quale credere.
- **Proposta:** In `ribasa` usare come base l'ultima seduta con data minore o uguale al limite, e la prima disponibile solo se non esiste. Per l'anno la serie comincia il 29 dicembre, una seduta troppo tardi: il server deve mandare anche la seduta precedente alla finestra. Test con limite di sabato: legenda e tabella devono coincidere su 1M, 3M, 6M e 1A.
- **Correzione alla proposta (vale questa):** ok. Nel test usare limite di sabato e di domenica: con un limite in un giorno di borsa il test passerebbe anche col difetto. Per una linea che comincia dopo il limite (ETF entrato a metà anno) resta la prima quotazione disponibile, come oggi.

### Fetta 2: Correlazioni

Tabella piena senza metà vuota; la seconda coppia porta al confronto e non in cima.

#### mercati/ME7 — Mercati: la seconda coppia scelta nelle correlazioni riporta in cima invece che al confronto

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/pages/MarketsPage.tsx:37-39 (l'effetto dipende da [hash, pronta]); components/markets/MatriceCorrelazioni.tsx:27; hooks/useScrollRestoration.ts (navigazione PUSH: scorrimento a 0)
- **Misura:** Provato a 1440: primo clic su una cella, il confronto arriva a y=59, giusto. Secondo clic su un'altra cella: lo scorrimento va a 0 e il confronto resta a y=1.516, fuori schermo. L'indirizzo è cambiato ma `#confronto` è lo stesso di prima, quindi l'effetto non riparte.
- **Che cosa comporta:** Dal secondo clic in poi sembra che la cella non funzioni: la pagina salta in alto e il grafico appena chiesto è più di uno schermo sotto. È proprio il gesto per cui la matrice è cliccabile.
- **Proposta:** Aggiungere `location.key` alle dipendenze: `const { hash, key } = useLocation()` e `[hash, key, pronta]`. Mettere nello stesso effetto il fuoco sul titolo del confronto (`tabIndex={-1}`), così anche da tastiera si sa dove si è finiti. Test: due clic su due coppie diverse, scrollIntoView chiamato due volte.
- **Correzione alla proposta (vale questa):** ok: aggiungere location.key alle dipendenze. I cambi di periodo o simbolo dentro il confronto usano setSearchParams con replace, che toglie l'ancora dall'indirizzo, quindi non fanno saltare la pagina. Il fuoco va dato con `focus({ preventScroll: true })` sull'h2 di ConfrontoNormalizzato.tsx:50.

#### mercati/ME8 — Mercati: la tabella delle correlazioni è mezza vuota e mostra meno di metà delle colonne

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/markets/MatriceCorrelazioni.tsx:59-60 (th `h-24 w-11` con dentro uno span `inline-block w-24 -rotate-45`)
- **Misura:** Le celle sono larghe 46px ma le colonne 104 (116 su schermi grandi): lo spazio lo prende il nome ruotato, che conta ancora per i suoi 96px. A 1440 il riquadro è di 1.098px e la tabella di 2.407; a 1920 1.538 su 2.685; a 2560 2.178 su 2.685: nemmeno lì ci sta. Con una prova di stile (nome staccato dal flusso) la tabella scende a 1.148px e si vedono praticamente tutte le 22 colonne.
- **Che cosa comporta:** Una matrice serve a vedere i gruppi a colpo d'occhio. Così è una scala di quadratini isolati, da scorrere di lato anche sullo schermo grande.
- **Proposta:** Riga 59: `relative h-28 w-11 min-w-11 p-0`. Riga 60: span `absolute bottom-1 left-1/2 w-max origin-bottom-left -rotate-45 whitespace-nowrap`. Restano circa 80px di eccesso a 1440: ridurre la colonna dei nomi a sinistra o le celle a 42px. Dare un'intestazione vera alla prima cella vuota: `<th><span class="sr-only">Mercato</span></th>` (riga 57), che toglie anche un errore del controllo di accessibilità.
- **Correzione alla proposta (vale questa):** ok, togliendo anche `translate-x-5` e `inline-block w-24`. L'eccesso a 1440 è di circa 80px, dovuto alle celle da 46px e al nome inclinato dell'ultima colonna: celle `w-10` (40px) lo eliminano quasi tutto. Prima cella: th con testo sr-only «Mercato».

### Fetta 3: Segnaposto alti quanto il contenuto

Scheletri di Mercati e settore con le altezze vere; la tabella per i lettori di schermo non si ricostruisce a ogni tocco.

#### prestazioni/PR11 — Mercati e settore saltano all'apertura perché i segnaposto sono molto più bassi del contenuto vero

Impatto 3/5 · sforzo S · stesso difetto: mercati/ME10

- **Dove:** frontend/src/components/markets/OrariBorse.tsx:70 (h-[4.5rem]); frontend/src/components/markets/ContestoMercato.tsx:90 (h-[150px]); frontend/src/pages/MarketsPage.tsx:53 (h-[560px]); frontend/src/pages/SectorDetailPage.tsx:93-98 (h-[190px], h-[480px]); frontend/src/components/dashboard/OperazioniFondiCard.tsx:230 circa (riepilogo che va a capo su telefono)
- **Misura:** Salti a freddo su telefono: Mercati 0,215, settore 0,127, fondi 0,064; Mercati a 2560px 0,099 (soglia 0,1). Altezze vere contro segnaposto. Orari borse: 278 telefono, 175 tablet, 107 a 1440, 119 a 2560, contro 72. Contesto: 504, 289, 166, 169, contro 150. Intestazione settore: 399, 311, 217, 242, contro 190. Nei fondi l'arrivo di «T3 2026 · 99 fondi» manda a capo il titolo e abbassa l'elenco di 25px.
- **Che cosa comporta:** Su telefono la tabella dei mercati scende di circa 200px appena appare e poi di nuovo: se si sta per toccare una riga se ne apre un'altra.
- **Proposta:** Altezze per larghezza, in letterali. OrariBorse: h-[278px] md:h-[175px] xl:h-[107px]. ContestoMercato: h-[504px] md:h-[289px] xl:h-[166px]. Tabella: h-[1708px] md:h-[997px]. Settore, intestazione: h-[399px] md:h-[311px] lg:h-[217px]. Meglio ancora: gli stessi componenti con tessere vuote, come fa già Righe nei fondi, così l'altezza segue il testo. Fondi: su telefono il riepilogo su una riga propria sempre presente. Aggiungere /markets e /sectors/:name al controllo dei salti nel gate.
- **Correzione alla proposta (vale questa):** ok, le altezze funzionano. Le altezze fisse invecchiano appena cambia un testo o il numero di righe (1.708px dipende da quanti strumenti ci sono): preferire le tessere vuote per orari e contesto, e per la tabella un'altezza calcolata su un numero di righe finte. Se si fa solo una cosa, farla su OrariBorse e ContestoMercato: sono quelli che spingono giù la tabella.
- **Già noto:** no per i salti; F9 dice che /markets è fuori dal gate UI

#### prestazioni/PR5 — Toccare il grafico di Mercati ricostruisce ogni volta una tabella invisibile di 2.558 elementi

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/ui/grafico-svg.tsx:343-368 (tabella per lettori di schermo dentro lo stesso componente che tiene lo stato del punto attivo)
- **Misura:** In /markets la tabella nascosta è 2.558 dei 3.287 elementi su telefono; nella pagina settore 1.263 su 3.691. A CPU 4x ogni movimento sul grafico costa 105-107ms su PC e 109-125 su telefono; nel settore 68-71. Provato riducendo la tabella a circa 24 righe nel codice servito: 18-21ms a movimento (20-24 nel settore). Anche l'apertura migliora: tempo bloccato di Mercati su telefono da 425-454 a 32-49ms, su PC da 568-630 a 215-269.
- **Che cosa comporta:** Il riquadro coi valori insegue il dito a scatti, e la pagina Mercati si apre con quasi mezzo secondo di blocco per qualcosa che non si vede.
- **Proposta:** Estrarre la tabella in un componente TabellaDati avvolto in memo, che riceve dati, serie e formattatori ma non il punto attivo: così il movimento non la ridisegna. Oltre 60 punti mostrare un punto ogni ceil(n/60) più primo e ultimo, e scriverlo nella didascalia: «… (un valore ogni N sedute)». Il valore esatto di ogni punto resta leggibile da tastiera, che il grafico annuncia già. Test: muovendo il punto attivo, le righe della tabella sono gli stessi nodi (toBe).
- **Secondo controllo (in parte):** La tabella nascosta ha 2.558 elementi su 3.287 in Mercati telefono e 1.263 su 3.698 nel settore. Ogni movimento costa 134-186ms oggi contro 22-42 con circa 24 righe (settore 91 contro 27), a macchina carica. Tempo bloccato in Mercati: telefono da 642-846 a 112-264ms, PC da 958-1.098 a 368-533; nel settore non cambia in modo chiaro. Falso l'effetto su telefono: trascinando il dito arrivano solo touchmove, che il grafico non ascolta, e il riquadro resta fermo. Il punto cambia solo al tocco, quindi il costo è uno per tocco. «A scatti» vale solo per il mouse.
- **Correzione alla proposta (vale questa):** Estrarre TabellaDati in memo va bene, ma da solo non basta: in GraficoSvg formatoY e formatoX hanno come default funzioni scritte nei parametri, nuove a ogni render, e il memo verrebbe saltato nei grafici che non le passano. Portare i default a costanti di modulo. Fare lo stesso con riferimenti, bande, verticali e baffi (= []): oggi rompono anche lo useMemo di `scale`, ricalcolato a ogni movimento. Il campionamento oltre 60 punti è ciò che alleggerisce l'apertura, il memo ciò che alleggerisce il movimento: servono entrambi.
- **Già noto:** no (nasce dalla correzione di B-61)

### Fetta 4: Telefono

La tabella prima di orari e tassi; grafici SVG che seguono il dito; mesi scritti nel calendario dell'indice.

#### mercati/ME9 — Mercati sul telefono: la tabella comincia dopo più di uno schermo, sotto orari e tassi

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/pages/MarketsPage.tsx (ordine OrariBorse, ContestoMercato, TabellaPanoramica); components/markets/OrariBorse.tsx:73-99; ContestoMercato.tsx
- **Misura:** Misure a 375px: orari 278px (cinque riquadri, New York da sola nell'ultima riga), contesto 504px, primi indici a y=991. Nei riquadri degli orari il nome è tagliato e lo stato no: «Hong…», «Lon…», «New…» (New York chiede 64px e ne ha 45).
- **Che cosa comporta:** Si apre Mercati per vedere come stanno gli indici e servono due scorrimenti a ogni visita. Intanto si legge «New…» accanto a «in seduta».
- **Proposta:** Solo sotto sm: 1) gli orari diventano una lista a una riga per borsa, `flex justify-between h-7`: pallino e nome intero a sinistra, «chiude fra 6 h 13'» a destra; le chiusure per festa in una riga unica in fondo («New York chiusa ven 1 e lun 18 gen»). Circa 170px invece di 278. 2) La tabella subito dopo gli orari. 3) Il contesto dopo la tabella. Gli indici partono così a circa 320px. Su desktop l'ordine resta com'è: lì la prima riga è già a y=496.
- **Correzione alla proposta (vale questa):** Orari a una riga per borsa: ok, è la parte sicura (tenere anche la fase, non affidarla al solo colore del pallino). Contesto dopo la tabella: attenzione, sul telefono la tabella è alta 1.708px, quindi il contesto finirebbe oltre y=2.000 e in pratica sparirebbe. Meglio lasciarlo fra orari e tabella come striscia compatta: sei tessere in una fila scorrevole, solo nome, valore e variazione, circa 90px. Il primo indice parte così intorno a y=480.

#### prestazioni/H2 — Su telefono i grafici SVG non seguono il dito: per leggere un altro giorno bisogna toccare di nuovo

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/ui/grafico-svg.tsx, l'<svg> di GraficoSvg: ascolta solo onMouseMove, onMouseLeave e la tastiera, nessun evento di puntatore o tocco
- **Misura:** Con tocco simulato su /markets e sulla pagina settore: un tocco apre il riquadro dei valori; trascinando di circa 150px arrivano 18-19 touchmove, nessun mousemove, e il riquadro resta sul giorno toccato prima.
- **Che cosa comporta:** Con circa 250 sedute in 300px di grafico ogni giorno è largo poco più di 1px: col solo tocco non si riesce a scegliere un giorno preciso, e scorrere col dito sembra non funzionare.
- **Proposta:** Sostituire onMouseMove con onPointerMove e onPointerDown, onMouseLeave con onPointerLeave solo per il mouse, e aggiungere all'svg la classe touch-pan-y: il trascinamento orizzontale muove il punto, quello verticale scorre la pagina come oggi. Da fare dopo o insieme a PR5, perché oggi ogni movimento costa oltre 100ms a CPU 4x.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

#### mercati/ME14 — Dettaglio indice sul telefono: il calendario dei mesi non ha i mesi e si tocca a fatica

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/components/stats/CalendarioRendimenti.tsx:45-75
- **Misura:** Le 144 celle sono pulsanti di 13,5×21px (il minimo consigliato è 24). Non c'è una riga con le iniziali dei mesi e mancano le righe Media e Positivi che il computer mostra. Il valore compare solo in alto dopo il tocco, e da tastiera sono 144 fermate.
- **Che cosa comporta:** Si vedono quadratini rosa e verdi senza sapere quale mese sono, e toccando si prende spesso quello accanto. La domanda «com'è di solito dicembre?» sul telefono non ha risposta.
- **Proposta:** 1) Riga di intestazione G F M A M G L A S O N D, stessa griglia delle celle, `text-[0.6875rem]`. 2) In cima due righe, «Media» e «Positivi», come sul computer. 3) Un solo pulsante per anno (altezza 28px): il tocco apre sotto la riga i dodici valori in una griglia 4×3 con nome del mese e percentuale. Le celle colorate restano solo disegno (`aria-hidden`): da 144 bersagli piccoli a 12 larghi quanto la scheda.
- **Correzione alla proposta (vale questa):** Punto 1 (iniziali) e punto 3 (un pulsante per anno con aria-expanded e valori in griglia 4×3): ok. Il punto 2 non sta così com'è: in celle da 13,5px «+1,1%» o «60%» non entrano. Fare di «Media e positivi» la prima voce apribile, aperta di partenza, con la stessa griglia 4×3: mese, media e «positivo 60% su 28 anni». Così la domanda «com'è di solito dicembre?» ha risposta senza toccare niente.

### Fetta 5: Esplora in una tabella

Un elenco solo a tutta larghezza; la linea del VIX neutra.

#### screener/H11 — Esplora elenca gli stessi 12 settori in due tabelle, entrambe tagliate dove servono

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/pages/SectorsOverviewPage.tsx:178-222; frontend/src/components/sectors/SectorReturnsTable.tsx:44 e :87 (`min-w-[640px]`, ordine «1 mese»); frontend/src/components/sectors/SectorLensTable.tsx:152 (`min-w-[760px]`)
- **Misura:** Telefono: nella tabella dei rendimenti restano fuori 1 mese, 3 mesi, YTD, 1 anno ed EMA200, cioè anche la colonna per cui è ordinata; nella seconda, che comincia a 2.428 px, è fuori tutto da Tecnico in poi. A 1440 la seconda ha 639 px per 767 e perde Segnali 7g e Trend, mentre la scheda accanto ha 261 px vuoti (foto settori_desktop_light_2). La variazione di giornata è scritta due volte con due numeri: Communication Services −0,8% sopra e −0,94% sotto.
- **Che cosa comporta:** Per sapere se un settore salito è anche forte per punteggio bisogna tenere a mente due elenchi in ordine diverso; su telefono l'ordine appare casuale perché la colonna che lo determina non si vede.
- **Proposta:** Una sola scheda «Settori» a tutta larghezza con un `Segmentato` «Rendimenti | Punteggi e segnali». Nome del settore fisso a sinistra e ordine condiviso fra le due viste. Rendimenti: Ultima seduta, 1 sett., 1 mese, 3 mesi, YTD, 1 anno, Sopra EMA200. Punteggi: N, Qualità, Tecnico, Divario, Segnali 7g, Trend; via la Δ% doppia. Su telefono prima colonna 116 px, le altre 56 px, e la colonna ordinata sempre portata subito dopo il nome. La matrice va sotto, affiancata ai sotto-settori.
- **Secondo controllo (in parte):** Le misure tornano. Telefono: prima tabella 646 su 314, fuori da 1 mese in poi; seconda 767 su 348, fuori da Tecnico in poi. A 1440 la seconda ha 767 su 639 e perde Segnali 7g e Trend, con molto vuoto sotto il grafico accanto. Communication Services −0,8% contro −0,94%. A 1920 e 2560 però entrambe ci stanno per intero, e a 768 manca solo Trend: il taglio riguarda telefono e 1440. Il rimedio non risolve l'effetto dichiarato: con un selettore «Rendimenti | Punteggi» le due letture non si vedono mai insieme.
- **Correzione alla proposta (vale questa):** Da md in su una sola tabella a tutta larghezza senza selettore: Settore, N, Ultima seduta, 1 mese, 3 mesi, YTD, 1 anno, Sopra EMA200, Qualità, Tecnico, Divario, Segnali 7g; Trend e 1 settimana solo da 1920. A 1440 ci sono 1.098 px: va provata prima di deciderla. Selettore «Rendimenti | Punteggi» solo su telefono, con ordine condiviso e colonna ordinata subito dopo il nome. Conservare l'evidenza reciproca fra bolla e riga al passaggio del mouse. Rimedio minimo, S: impilare grafico e tabella dei punteggi fino a 1.600 px.

#### mercati/VM1 — Mercati, contesto: la linea del VIX è verde accanto a «in un mese −34,1%»

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/markets/ContestoMercato.tsx:42-54 (coloreDirezione fra primo e ultimo valore) e 61-66
- **Misura:** Nella risposta registrata la serie del VIX ha 252 punti, da 14,5 a 15,7: la linea è verde perché guarda circa un anno, mentre la riga sopra parla di un mese e dice −34,1%. Il periodo della linea non è scritto da nessuna parte. Per Fed e BCE il verde significa solo «tasso salito», per la curva dei tassi il rosso significa «differenza scesa».
- **Che cosa comporta:** Colore e testo si contraddicono nella stessa tessera, e il verde su VIX o tassi in salita si legge come una buona notizia.
- **Proposta:** Disegnare la linea in colore neutro (NEUTRO di lib/coloriGrafico) per tutte le tessere e scrivere il periodo nella riga sotto il valore, per esempio «in un mese −34,1% · linea: un anno». La tessera dell'ampiezza ha solo 21 punti: lì il testo deve dire «21 sedute».
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

### Fetta 6: La dispersione dei settori

Nomi che non si coprono; un gruppo di pochi titoli non decide la scala e lo si dice.

#### screener/H12 — Nella dispersione dei settori i nomi si coprono, e un gruppo di 2 titoli decide la scala

Impatto 2/5 · sforzo M

- **Dove:** frontend/src/components/sectors/SectorLensMatrix.tsx:75-82 (dominio su tutti i settori) e :219-227 (etichetta sempre sopra la bolla)
- **Misura:** Sette coppie di nomi sovrapposte su 12 etichette a 375, 768 e 1440, otto a 1920 e 2560. «Other», 2 titoli con Tecnico 76, allunga gli assi: senza, Tecnico va da 39 a 61,5 e Qualità da 59 a 67. Tolto «Other» le coppie scendono a tre. Su telefono i nomi sono alti 11 px.
- **Che cosa comporta:** Il grafico serve a vedere dove sta ogni settore, ma proprio nel gruppo centrale non si riesce a dire quale bolla sia quale; il nome completo sta in un suggerimento che al tocco non si apre.
- **Proposta:** Escludere dal disegno e dalle medie i settori con meno di 5 titoli e nominarli nella nota già presente («Non rappresentati»). Per le etichette provare in ordine sopra, sotto, destra, sinistra e scegliere la prima posizione che non tocca etichette già poste; se nessuna è libera, collegarla con una linea sottile. Su telefono testo SVG almeno 12 px resi e tocco sulla bolla che mostra nome e valori prima di aprire il settore.
- **Correzione alla proposta (vale questa):** ok l'esclusione sotto 5 titoli, ma la nota attuale dice «manca uno dei due punteggi»: serve un testo diverso per questo caso. Provato il posizionamento sopra/sotto/destra/sinistra: con «Other» resta senza posto Real Estate, senza «Other» resta Utilities, quindi la linea di richiamo serve davvero almeno per un nome. L'impatto è limitato perché la tabella accanto porta gli stessi valori per nome.

## Rischi

- Cambiare la base del rendimento sposta numeri già noti all'utente: la PR dice quale delle due basi resta e perché.

## Criteri di accettazione

- Tabella e grafico di Esplora danno lo stesso rendimento per lo stesso periodo.
- Scegliendo la seconda coppia la pagina resta al confronto.
- CLS entro 0,1 all'apertura di Mercati e di un settore.
- Trascinando il dito sul grafico il valore letto cambia con continuità.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi, `ruff` e `pytest` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Una tabella sola per i 12 settori**, a tutta larghezza, invece di due tagliate. Scelta predefinita: sì.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Dettaglio indice: «I migliori di oggi» e «I peggiori di oggi» sono della scansione del giorno prima, mentre il mercato è in seduta.** Se la data della scansione non è oggi: «I migliori del 28/12» e «I peggiori del 28/12». (frontend/src/components/markets/ComposizioneIndice.tsx:131-132)
- **La volatilità ha il segno più («+20%», «+161%») come se fosse un guadagno.** Formato senza segno: «20%», «161%». (frontend/src/components/markets/TabellaPanoramica.tsx:167; StatisticheMercato.tsx:59)
- **La colonna «Dal massimo» è dal massimo storico ma sta accanto a «52 settimane» e si legge come quello dell'anno.** Intestazione «Dal max storico», su un rigo solo. (frontend/src/components/markets/TabellaPanoramica.tsx:141 e 166)
- **Mercati sul telefono: manca il periodo 3M e manca il segno «fut.» accanto al prezzo dei future.** Rimettere 3M fra i periodi (sei pulsanti ci stanno a 375px) e la stessa marca «fut.» del computer. (frontend/src/components/markets/TabellaPanoramica.tsx:101 e 116 (desktop riga 159))
- **Le X per togliere un mercato dal confronto sono 13×13px.** Pulsante `h-8 w-8 -mr-2 grid place-items-center` con icona da 14px: la pillola resta alta uguale. (frontend/src/components/markets/ConfrontoNormalizzato.tsx:60-63)
- **Le linee di VIX, tassi e dollaro sono verdi se salgono e rosse se scendono, contro il commento del file stesso («nessun colore buono o cattivo»).** Colore neutro (`text-muted-foreground`). Nella tessera Fed separare «al 33° percentile dal 2023» da «estremo superiore dell'intervallo», che è l'intervallo del tasso guida: scrivere «tasso: limite alto della fascia Fed». (frontend/src/components/markets/ContestoMercato.tsx:50)
- **La nota delle correlazioni sul telefono parla di «grassetto sottolineato», che la lista delle coppie non mostra mai.** Sul telefono togliere la frase, oppure mostrare nella riga «un anno fa 0,55» per le coppie spostate di almeno 0,3. Portare le righe da 21 a 36px. (frontend/src/components/markets/MatriceCorrelazioni.tsx:98-102 e 107-130)
- **Se un solo simbolo non esiste sparisce tutto il confronto, con un messaggio tecnico («HTTP 404: …»).** Usare `errore.detail` e non `message`, dire quale simbolo non c'è («XYZ non è nel catalogo») e controllarlo al momento di Aggiungi, lasciando il grafico degli altri. (frontend/src/components/markets/ConfrontoNormalizzato.tsx:85-86)
- **Matrice delle correlazioni più larga della pagina anche a 3840 (2.963px in 2.356).** Intestazioni di colonna in verticale o sigle di 3-4 lettere, con celle da 60px. (frontend/src/components/markets/MatriceCorrelazioni.tsx)
- **Salto di layout 0,127 al caricamento del settore su telefono (0,009 a 1440).** React riusa la griglia dello scheletro e la sposta da y=292 a 501 (sorgente misurata). Mettere `key="scheletro"` e `key="pagina"` sulle due radici, come in SectorsOverviewPage:103 e :136, e altezze vere: intestazione `h-[399px] lg:h-[216px]`, andamento `h-[654px] lg:h-[614px]`. (frontend/src/pages/SectorDetailPage.tsx:92 e :130)
- **Su telefono «Top 5 per score composito» non mostra nessun punteggio.** Un nome lungo allarga la tabella a 351 px su 280 e spinge fuori la colonna dei punteggi. `table-fixed` e seconda cella `w-12`: provato, 280 su 280 col punteggio a vista. È il residuo della correzione di A-39. (frontend/src/components/sectors/SectorDetailTables.tsx:134-160)
- **La colonna «Oggi» di Esplora riporta la seduta di ieri, e per l'S&P 500 è vuota.** I dati sono del 28 dicembre con la borsa del 29 aperta. Etichetta «Ultima seduta» come nel dettaglio e la data (`aggiornato_al`) nella descrizione della scheda. Riempire la cella dell'S&P 500 o togliere il trattino spiegandolo. (frontend/src/components/sectors/SectorReturnsTable.tsx:70 e :119)
- **La classifica dei sotto-settori è guidata da gruppi di un solo titolo.** Sei delle prime dieci voci hanno 1 o 2 titoli. In classifica solo gruppi con almeno 3 titoli; gli altri 13 in coda sotto «Meno di 3 titoli». (frontend/src/components/sectors/SectorIndustriesBreakdown.tsx:49-58)
- **I sotto-settori si illuminano al passaggio ma non sono cliccabili.** Rendere la riga un link a `/stocks?industry=<nome>`, come già fa la scheda «Sotto-industrie» nel dettaglio settore. (frontend/src/components/sectors/SectorOverviewTiles.tsx:9 e :34)
- **Schede con metà altezza vuota accanto al grafico del settore.** A 1440 Ampiezza usa 311 px su 614. Metterle sotto, nella stessa colonna, la scheda «Segnali · 30 giorni»; «Chi traina e chi frena» prende la riga dopo a tutta larghezza, migliori e peggiori affiancati. (frontend/src/pages/SectorDetailPage.tsx:199-204)
- **Nel dettaglio di un indice il calendario dei rendimenti ha 144 caselle da 14x21px: col dito si prende quella accanto.** Sotto sm un anno per volta, 12 caselle su 4 colonne alte 40px col valore scritto, e frecce per cambiare anno (scheda Statistiche e rendimenti di frontend/src/pages/MarketDetailPage.tsx)
- **Il grafico dell'indice ha cartellini, legenda e mirino diversi senza un motivo.** `lastValueVisible: false` su medie e bande, valori nella legenda come nel titolo, `onReady(chart, { series, getBarCount })` e il pulsante «Reimposta zoom». Per durata non ricordata e strumenti mancanti vale C-57, ancora vero. (frontend/src/components/market/MarketChart.tsx:135-140 (sei cartellini di medie e bande ammassati sulla scala, tolti dal titolo con A-53), 179 (registrato senza serie: sotto il mirino RSI e MACD mostrano «−0.00»), 339 (legenda senza medie);)

## Piano a fette

- [ ] Fetta 1 — Lo stesso mese: Tabella e legenda partono dalla stessa seduta: l'ultima prima del limite. Il server oggi taglia la serie al limite, quindi quella seduta non arriva al browser: va inclusa; file: `backend/app/services/sector_performance_service.py`, `frontend/src/lib/sectorPerformance.ts`, `frontend/src/lib/sectorPerformance.test.ts`, `frontend/src/components/sectors/SectorPerformance.tsx`; test: vitest sul ribasamento con limite di sabato e di domenica (`sectorPerformance.test.ts` aspetta la regola vecchia e si aggiorna); pytest sulla serie mandata dal server; ~180 righe
- [ ] Fetta 2 — Correlazioni: Tabella piena senza metà vuota; la seconda coppia porta al confronto e non in cima; file: `frontend/src/pages/MarketsPage.tsx`, `frontend/src/components/markets/MatriceCorrelazioni.tsx`, `frontend/src/hooks/useScrollRestoration.ts`; test: vitest: due coppie di seguito e posizione; gate a 1440 sulle colonne; ~200 righe
- [ ] Fetta 3 — Segnaposto alti quanto il contenuto: Scheletri di Mercati e settore con le altezze vere; la tabella per i lettori di schermo non si ricostruisce a ogni tocco; file: `frontend/src/components/markets/OrariBorse.tsx`, `frontend/src/components/markets/ContestoMercato.tsx`, `frontend/src/pages/MarketsPage.tsx`, `frontend/src/pages/SectorDetailPage.tsx`, `frontend/src/components/dashboard/OperazioniFondiCard.tsx`, `frontend/src/components/ui/grafico-svg.tsx`; test: gate CLS sulle due rotte; vitest: stesso nodo della tabella dopo dieci movimenti; ~200 righe
- [ ] Fetta 4 — Telefono: La tabella prima di orari e tassi; grafici SVG che seguono il dito; mesi scritti nel calendario dell'indice; file: `frontend/src/pages/MarketsPage.tsx`, `frontend/src/components/markets/OrariBorse.tsx`, `frontend/src/components/markets/ContestoMercato.tsx`, `frontend/src/components/ui/grafico-svg.tsx`, `frontend/src/components/stats/CalendarioRendimenti.tsx`; test: vitest con eventi `pointermove`; gate mobile sull'inizio della tabella; ~250 righe
- [ ] Fetta 5 — Esplora in una tabella: Un elenco solo a tutta larghezza; la linea del VIX neutra; file: `frontend/src/pages/SectorsOverviewPage.tsx`, `frontend/src/components/sectors/SectorReturnsTable.tsx`, `frontend/src/components/sectors/SectorLensTable.tsx`, `frontend/src/components/markets/ContestoMercato.tsx`; test: gate a 1440: nessuna colonna tagliata; vitest sul colore; ~220 righe
- [ ] Fetta 6 — La dispersione dei settori: Nomi che non si coprono; un gruppo di pochi titoli non decide la scala e lo si dice; file: `frontend/src/components/sectors/SectorLensMatrix.tsx`; test: unit sulla scala con un gruppo da 2 titoli; rettangoli delle etichette separati; ~150 righe
