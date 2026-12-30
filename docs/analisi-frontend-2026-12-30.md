# Analisi del frontend, 30 dicembre 2026

Pagine, telefono, grafica, prestazioni e accessibilità, provate a schermo sulla versione del commit `5411b5f3`.
Questa scheda dice da dove vengono le voci da FA-222 a FA-249 del [backlog](PROJECT-BACKLOG.md). Le prove di
ogni rilievo, con file e righe, stanno nella specifica della voce che lo chiude.

## In breve

- 23 pagine, cinque larghezze (375, 768, 1440, 1920 e 2560 px), tema chiaro e scuro, con dati registrati il 29/12 a borsa aperta.
- 193 rilievi dopo aver unito i doppioni: 145 difetti, 43 miglioramenti, 5 funzioni nuove. In più 230 ritocchi minori.
- 219 rilievi sono passati da un secondo controllo indipendente: 159 confermati, 60 confermati in parte, nessuno smentito. 28, trovati da quel controllo, non hanno avuto una terza verifica: le specifiche lo dicono accanto a ognuno.
- I rimedi più importanti sono stati provati in una copia del codice; le differenze sono dentro le specifiche.

| Aspetto | Voto |
|---|---|
| Grafica | 6,5 |
| Struttura delle pagine | 6 |
| Telefono | 4 |
| Desktop | 6,5 |
| Prestazioni | 6 |
| Accessibilità | 6 |
| Coerenza | 5 |
| **Media** | **5,7** |

## Sei cause comuni

1. **I controlli leggono il codice, non la pagina prodotta.** Un test verifica che una classe sia scritta, non che faccia qualcosa: per questo la testata che esce scorrendo risultava fatta e non ha mai funzionato (FA-222, FA-229).
2. **Nessun elenco ha un tetto.** Le liste crescono coi preferiti: su telefono la home è arrivata a 25.957 px, il 60% dei quali di una scheda sola (FA-222, FA-230).
3. **Le colonne si regolano sulla finestra e non sullo spazio che hanno.** Fra 1024 e 1920 px le schede si stringono e i testi si tagliano (FA-227, FA-236, FA-238).
4. **Ogni scheda decide da sola che cosa vuol dire vecchio, in errore o vuoto.** Lo stesso prezzo può essere di oggi in un riquadro e di otto giorni fa in un altro (FA-225, FA-226, FA-249).
5. **Posizione e finestre non stanno nell'indirizzo.** Il tasto indietro esce dalla pagina, i filtri si perdono, il ritorno porta sempre allo stesso posto (FA-228, FA-231, FA-233, FA-240).
6. **Numeri, titoli e colori non hanno un proprietario.** Tre formati nella stessa riga, 24 grandezze di testo, un verde con quattro significati (FA-241, FA-244, FA-245).

## Le voci

Le corse le prendono per priorità e poi per numero. Ogni voce è una PR sola.

| Voce | Priorità | Che cosa fa | Rilievi | Fette |
|---|---|---|---|---|
| [FA-222](superpowers/specs/2026-12-30-fa-222-riaccendere.md) | P1 | Riaccendere ciò che è spento: notizie, testata, elenchi senza fine, comandi muti | 12 | 6 |
| [FA-223](superpowers/specs/2026-12-30-fa-223-grafico-del-titolo.md) | P1 | Il grafico mostra quello che si è chiesto: primo cambio di durata, confronto, indicatori | 11 | 5 |
| [FA-224](superpowers/specs/2026-12-30-fa-224-crescita-dei-ricavi.md) | P1 | Crescita dei ricavi giusta per 46 titoli giapponesi e coreani | 0 | 2 |
| [FA-225](superpowers/specs/2026-12-30-fa-225-prezzi-vecchi.md) | P1 | Un prezzo vecchio si dice vecchio, e «LIVE» si spegne quando il server tace | 6 | 4 |
| [FA-226](superpowers/specs/2026-12-30-fa-226-dati-buoni-restano.md) | P1 | Un aggiornamento fallito non cancella i dati buoni | 6 | 5 |
| [FA-227](superpowers/specs/2026-12-30-fa-227-scheda-titolo-grafico-in-vista.md) | P1 | Il grafico nella prima schermata della scheda titolo, da 1024 a 1920 px | 11 | 5 |
| [FA-228](superpowers/specs/2026-12-30-fa-228-finestra-del-segnale.md) | P1 | La finestra del segnale: tutta nello schermo, piano in alto, indietro che la chiude | 11 | 6 |
| [FA-249](superpowers/specs/2026-12-30-fa-249-errori-che-dicono-il-vero.md) | P1 | Una scheda in errore non dice il falso, e una richiesta non resta appesa | 6 | 4 |
| [FA-229](superpowers/specs/2026-12-30-fa-229-gate-sulla-pagina-prodotta.md) | P2 | Il gate misura la pagina prodotta: rotte mancanti, finestre aperte, limiti di lunghezza | 1 | 3 |
| [FA-230](superpowers/specs/2026-12-30-fa-230-ricerca-e-barra-in-basso.md) | P2 | Ricerca usabile da tastiera, coi recenti in testa, e barra in basso che segue l'uso | 5 | 3 |
| [FA-231](superpowers/specs/2026-12-30-fa-231-home-numeri-giusti.md) | P2 | Home: numeri e collegamenti che dicono il vero, con un quinto dei dati | 6 | 6 |
| [FA-232](superpowers/specs/2026-12-30-fa-232-home-piu-corta.md) | P2 | Home più corta e senza sovrapposizioni, con le sezioni di consultazione chiuse su telefono | 9 | 6 |
| [FA-233](superpowers/specs/2026-12-30-fa-233-scheda-titolo-che-cosa-manca-in-alto.md) | P2 | Scheda titolo: la tua posizione, la prossima trimestrale e il ritorno alla pagina di partenza | 4 | 4 |
| [FA-234](superpowers/specs/2026-12-30-fa-234-segnali-ed-esiti.md) | P2 | Elenco dei segnali ed Esiti: colonne in vista, filtri in alto, «com'è andata sui miei titoli» | 17 | 6 |
| [FA-235](superpowers/specs/2026-12-30-fa-235-calendario.md) | P2 | Il calendario parte da oggi, e aprendo un giorno si leggono i ticker | 8 | 5 |
| [FA-236](superpowers/specs/2026-12-30-fa-236-screener.md) | P2 | Screener: tutte le colonne a 1440, righe apribili, si parte dai titoli più grandi | 10 | 4 |
| [FA-237](superpowers/specs/2026-12-30-fa-237-studio-risponde.md) | P2 | Lo Studio risponde alla domanda nella prima riga | 7 | 5 |
| [FA-238](superpowers/specs/2026-12-30-fa-238-mercati-ed-esplora.md) | P2 | Mercati, dettaglio indice ed Esplora: la stessa misura ovunque e tabelle intere | 11 | 6 |
| [FA-239](superpowers/specs/2026-12-30-fa-239-posizioni.md) | P2 | Posizioni: un totale che torna, le aperte in ordine e un diario solo | 5 | 3 |
| [FA-240](superpowers/specs/2026-12-30-fa-240-superinvestor-e-macro.md) | P2 | Superinvestor, fondi e pagina macro: dichiarare ciò che manca, mettere in testa ciò che è recente | 7 | 4 |
| [FA-241](superpowers/specs/2026-12-30-fa-241-numeri-e-nomi.md) | P2 | Un numero e un concetto si scrivono nello stesso modo in tutta l'app | 2 | 4 |
| [FA-242](superpowers/specs/2026-12-30-fa-242-scheda-titolo-telefono.md) | P3 | Scheda titolo su telefono: salti alle sezioni e spiegazioni che si aprono | 3 | 3 |
| [FA-243](superpowers/specs/2026-12-30-fa-243-strumenti-del-grafico.md) | P3 | Strumenti del grafico: schermo intero vero, disegni che si annullano, avviso nel verso giusto | 5 | 3 |
| [FA-244](superpowers/specs/2026-12-30-fa-244-tipografia-e-tabelle.md) | P3 | Tipografia e tabelle: un carattere per i titoli, una testata, le grandezze di testo sotto controllo | 6 | 5 |
| [FA-245](superpowers/specs/2026-12-30-fa-245-colori-e-tema.md) | P3 | Un colore, un significato; e un tema scuro che segue le tue scelte | 6 | 4 |
| [FA-246](superpowers/specs/2026-12-30-fa-246-diagnostica.md) | P3 | Diagnostica: due viste d'accordo, e corta quando va tutto bene | 8 | 3 |
| [FA-247](superpowers/specs/2026-12-30-fa-247-tastiera-e-tocco.md) | P3 | Tastiera, tocco e testo ingrandito | 6 | 5 |
| [FA-248](superpowers/specs/2026-12-30-fa-248-meno-dati-e-meno-lavoro.md) | P3 | Meno dati e meno lavoro: file in cache, barre che servono, misure oneste | 4 | 4 |

FA-224 non chiude un rilievo del frontend: è un errore del server trovato mentre si controllavano i numeri a schermo.

## Fuori dalle corse

Cose che può fare solo l'utente:

- Cancellare dalla pagina di AAPL l'avviso di prezzo di prova («PRICE ALERT ↑ $999,99 smoke test»): è un dato di produzione, non codice.

## Limiti

- Dati di un giorno solo, a Wall Street aperta: gli stati di borsa chiusa sono meno provati.
- Il telefono è simulato, e il browser è uno solo (Chromium).
- Le altezze obiettivo dei disegni nuovi sono stime, da fissare in CI dopo la misura.
- La causa del totale di Posizioni che non torna è un'ipotesi: la prima fetta di FA-239 la accerta.
- Le posizioni tracciate a mano sono state provate con dati inventati.

## Indice dei rilievi

Impatto da 1 a 5; sforzo S (poche righe), M (più file), L (cambia una pagina).

| Rilievo | Che cosa | Impatto | Sforzo | Voce e fetta |
|---|---|---|---|---|
| guscio/G2 | La testata che esce scorrendo, chiesta dall'utente, non è mai uscita: le classi «max-…» non entrano nel CSS | 4 | S | FA-222.1 |
| telefono/T2 | All'apertura il fuoco finisce sul bottone del menu: si vede un riquadro nero, e la testata resta bloccata | 3 | S | FA-222.1 |
| telefono/T3 | Nella scheda di un titolo le notizie non si vedono su telefono e tablet: la scheda e' alta 2 pixel | 5 | S | FA-222.2 |
| riconciliazione/R1 | Su telefono la home è lunga 37 schermate: «Valutazioni analisti» stende 245 righe e da sola occupa il 60% della pagina | 5 | S | FA-222.3 |
| riconciliazione/R8 | Il dettaglio di un settore su telefono è lungo 9.423px, quasi il doppio del limite con cui la fase 0 è stata chiusa | 2 | S | FA-222.3 |
| home/H9 | A pagina ferma la home consuma processore senza sosta per 45 pallini che pulsano | 4 | S | FA-222.4 |
| accessibilita/X3 | Fondamentali su telefono: la colonna «Surp» e' tagliata e non c'e' modo di raggiungerla | 4 | S | FA-222.5 |
| riconciliazione/R4 | Superinvestor su telefono: gli importi perdono la B o la T finale, quindi «$1,41» sta per 1.410 miliardi, e in metà delle righe manca il nome del fondo | 4 | S | FA-222.5 |
| home/H4 | «Sui tuoi titoli» su telefono: un riquadro quasi vuoto, uno tagliato a metà riga e «+3 altre» che non si vede mai | 3 | S | FA-222.5 |
| stati/ST4 | Un avviso di prezzo che il server rifiuta sparisce in silenzio: la finestra si chiude come se fosse stato creato | 4 | S | FA-222.6 |
| mercati/ME1 | Studio, «Toccare prima»: con i valori proposti il pulsante Calcola non fa niente | 4 | S | FA-222.6 |
| guscio/G1 | Ricerca globale: scrivi un ticker, premi subito Invio e si apre il titolo cercato prima | 4 | S | FA-222.6 |
| grafico/GR1 | Alla prima scelta di un'altra durata il grafico mostra 8 candele e il 90% del riquadro è vuoto | 5 | S | FA-223.1 |
| grafico/GR10 | A ogni cambio di durata e uscendo dalla scheda parte un errore interno del grafico | 1 | S | FA-223.1 |
| grafico/GR2 | Scegliendo un benchmark sul grafico giornaliero non compare nessuna linea, e nessuno lo dice | 4 | S | FA-223.2 |
| grafico/GR3 | Quando il confronto si vede, parte da una data fuori schermo: linea lontana e candele schiacciate | 3 | S | FA-223.2 |
| stati/H1 | Se fallisce il cambio di timeframe sparisce tutta la scheda titolo, e non c'è più il comando per tornare al periodo che funzionava | 4 | S | FA-223.3 |
| mercati/ME6 | Dettaglio indice: cambiando la durata delle candele la pagina sparisce e torna in cima | 4 | S | FA-223.3 |
| accessibilita/X5 | Il timeframe scelto quasi non si distingue dagli altri, e gli indicatori non dicono se sono accesi | 3 | S | FA-223.4 |
| scuro/SC3 | In scuro la linea dell'RSI sparisce proprio nelle zone sopra 70 e sotto 30 | 3 | S | FA-223.4 |
| grafico/GR4 | Riaccendere RSI o MACD butta via lo zoom del grafico dei prezzi | 3 | S | FA-223.4 |
| grafico/GR8 | Nei grafici a minuti RSI e MACD scrivono la stessa data più volte, senza l'ora | 2 | S | FA-223.4 |
| titolo/T8 | Un anno di candele in 248 pixel: su telefono ogni candela è larga meno di un pixel | 3 | S | FA-223.5 |
| home/H1 | Prezzi di otto giorni fa mostrati come quelli di adesso (ETF, Volumi, Preferiti) | 4 | S | FA-225.1, FA-225.2 |
| stati/ST3 | «LIVE» resta acceso all'infinito: dopo 10 minuti senza server, senza rete o con la sessione finita il prezzo è ancora dichiarato dal vivo | 4 | M | FA-225.3 |
| titolo/T10 | «Volume oggi» è il volume di ieri mentre la borsa è aperta | 3 | S | FA-225.4 |
| home/VH2 | Quando le quotazioni non arrivano, il battito dice «simbolo non presente nel paniere live»: una causa falsa | 2 | S | FA-225.4 |
| home/VH3 | Il FTSE 100 appare «0 su, 0 giù, 0,00%», come un mercato fermo, quando manca il dato della seduta | 2 | S | FA-225.4 |
| stati/ST12 | La freschezza dei dati ha almeno sei vocabolari diversi, e il più importante su telefono non si può leggere | 2 | S | FA-225.4 |
| stati/ST1 | Un solo aggiornamento fallito cancella dalla pagina i dati buoni che erano già a schermo, e la pagina non si riprende da sola | 4 | M | FA-226.1, FA-226.2, FA-226.3 |
| stati/ST5 | Se eToro non risponde il conto sparisce dalla home senza una parola, e tutta la pagina salta in su di 700px | 4 | S | FA-226.4 |
| stati/H2 | Con eToro guasto la home salta ogni 30 secondi: lo scheletro del conto ricompare per un secondo e sparisce | 4 | S | FA-226.4 |
| home/H10 | Alla prima apertura su un dispositivo il conto compare in ritardo e spinge giù tutta la pagina | 2 | S | FA-226.4 |
| stati/ST8 | Tornando alla home dopo più di 2 minuti sparisce tutto, anche le schede con dati ancora buoni, e lo scheletro ha un altro ordine | 3 | M | FA-226.5 |
| stati/ST11 | Se la nota sul titolo non si carica appare vuota, e salvando si cancella quella vecchia | 2 | S | FA-226.5 |
| titolo/T2 | Il riquadro con i valori copre le ultime candele, la scala e il prezzo corrente | 4 | S | FA-227.1 |
| grafico/H1 | A 1440 la legenda copre i massimi del grafico: candele, un segnale e le prime etichette della scala | 3 | S | FA-227.1 |
| titolo/T1 | Aprendo un titolo il grafico non si vede: a 1440 comincia sotto lo schermo, su telefono quasi due schermate più giù | 5 | M | FA-227.2 |
| scuro/TA2 | Scheda titolo e indice fra 1024 e 1400 pixel: il grafico si riduce a una striscia e i suoi comandi finiscono sotto la scheda accanto | 3 | S | FA-227.2 |
| stati/ST13 | Lo scheletro della scheda titolo disegna un'altra pagina, e le barre grigie quasi non si vedono | 2 | M | FA-227.2 |
| titolo/T9 | Su telefono aprire «Strumenti» allarga tutta la pagina e lascia fuori quattro comandi | 3 | S | FA-227.3 |
| titolo/T4 | Nella tabella dei segnali del titolo Forza, Prezzo, P/L% e Piano sono fuori vista | 4 | M | FA-227.4 |
| titolo/T14 | Sugli schermi grandi il disegno di sfondo passa sopra il testo del profilo | 2 | S | FA-227.4 |
| titolo/T6 | La fila di quattro schede è troppo stretta: etichette illeggibili, valori sovrapposti e colonne dell'utile nascoste | 4 | S | FA-227.5 |
| riconciliazione/H1 | Stock score: a 1440 e a 2560 le barre dei cinque pilastri sono larghe 0-1px, cioè non si vedono | 3 | S | FA-227.5 |
| titolo/T5 | A 1440 le azioni degli analisti non dicono di quale banca sono | 3 | S | FA-227.5 |
| telefono/T6 | Il dettaglio del segnale su telefono e' tagliato a destra e la X sta sopra il testo, poi sparisce scorrendo | 4 | M | FA-228.1 |
| segnali/SG3 | Il preventivo dei costi scrive che allo stop si perde più del 200% del margine | 4 | S | FA-228.2 |
| segnali/SG4 | «Invalidazione» in cima e «Stop» in fondo sono due prezzi diversi, senza una parola che li leghi | 4 | S | FA-228.2 |
| interni/VI1 | L'escursione avversa, cioè quanto il prezzo è andato contro, si legge con un «+» | 2 | S | FA-228.2 |
| segnali/SG2 | Nella finestra il piano e l'unica azione stanno in fondo, dopo tre schermate e mezza | 4 | M | FA-228.3 |
| segnali/SG14 | La prima apertura della finestra su telefono blocca lo schermo per circa 0,4 secondi | 2 | S | FA-228.3 |
| scuro/SC6 | Il grafico dentro la finestra del segnale è disegnato con i grigi del tema chiaro: in scuro mirino e collegamenti spariscono | 2 | S | FA-228.3 |
| percorsi/P7 | Con un segnale aperto, il tasto indietro del telefono esce dalla pagina invece di chiuderlo | 4 | M | FA-228.4 |
| interni/I1 | Un segnale col piano già chiuso allo stop offre ancora «Traccia trade», col prezzo d'ingresso di tre mesi fa e senza dire quello di oggi | 2 | S | FA-228.5 |
| interni/I2 | Nel modulo «Traccia trade» 1.000 azioni diventano 1, e «1.234,50» spegne il bottone senza dire perché | 2 | S | FA-228.5 |
| interni/I8 | La finestra del setup non dice da quando si aspetta, quando scade né che c'è una trimestrale in arrivo | 2 | M | FA-228.6 |
| riconciliazione/R14 | I controlli automatici non vedono i punti in cui le chiusure hanno ceduto: mancano cinque pagine, le finestre e l'altezza | 3 | M | FA-229.1, FA-229.2, FA-229.3 |
| accessibilita/X2 | Ricerca da tastiera: con le frecce la riga scelta sparisce, col Tab si attraversano 240 voci e il pannello non si chiude | 4 | S | FA-230.1 |
| guscio/G6 | Ogni passaggio del mouse o tasto nella ricerca butta via e ricrea tutte le righe, loghi compresi | 2 | S | FA-230.1 |
| telefono/T8 | La ricerca vuota elenca tutti i preferiti: recenti e titoli del giorno restano in fondo a 12.000 pixel, e su telefono la tendina e' larga 248 | 4 | S | FA-230.2 |
| telefono/T14 | La barra in basso da' un posto fisso alla pagina meno aperta e nasconde Calendario, Studio e Superinvestor dietro «Altro»; la testata ripete lo stesso menu | 3 | S | FA-230.3 |
| guscio/G8 | Barra in basso: su sei sezioni non si accende niente, e la scheda titolo accende «Screener» | 2 | S | FA-230.3 |
| prestazioni/H1 | Le frecce dei segnali accanto a preferiti e posizioni contano solo 200 segnali su 819: numero e direzione possono essere sbagliati | 4 | S | FA-231.1, FA-231.2 |
| prestazioni/PR10 | La home scarica 822KB di dati di cui usa una piccola parte | 3 | M | FA-231.1, FA-231.6 |
| percorsi/P2 | «55 segnali nuovi» e «9 sui tuoi titoli» aprono la stessa identica lista di 819 segnali, vecchi compresi | 4 | S | FA-231.3 |
| home/H5 | La curva del conto può essere verde in un periodo chiuso in perdita, perché conta anche i versamenti | 3 | S | FA-231.4 |
| home/H12 | Quando i dati del conto sono in ritardo il riquadro scrive «Nessun movimento ancora oggi», che è un'altra cosa | 3 | S | FA-231.4 |
| home/H13 | La striscia dei preferiti mostra i primi venti in ordine alfabetico, quindi sempre gli stessi | 4 | S | FA-231.5 |
| home/H7 | Ne «I più mossi» il prezzo si sovrappone alla percentuale e il pallino verde copre il ticker | 3 | S | FA-232.1 |
| home/H8 | Nei segnali la percentuale e la data finiscono fuori dal riquadro, su telefono e anche a 1920 | 3 | S | FA-232.1 |
| scuro/TA1 | Home su tablet in verticale: nella scheda «Segnali» le righe di «Ultimi» finiscono scritte sopra «Top confluenze» e «Titoli più attivi» | 3 | S | FA-232.1 |
| home/VH1 | Nelle «Operazioni dei fondi» l'intestazione «Valore op.» va su due righe e la prima è tagliata | 2 | S | FA-232.1 |
| home/H11 | L'ampiezza di mercato è mostrata due volte, e la tabella completa è tagliata proprio a 1440 | 3 | M | FA-232.2 |
| scuro/SC4 | In «Ampiezza per indice» i numeri di ipervenduti, ipercomprati e nuovi minimi sono troppo scuri sul fondo scuro | 2 | S | FA-232.2 |
| scuro/SC5 | Nella distribuzione dell'RSI il Dow Jones quasi non si vede in scuro, e tre mercati hanno lo stesso grigio in entrambi i temi | 2 | S | FA-232.3 |
| scuro/H1 | Nella distribuzione dell'RSI l'S&P 500 schiaccia gli altri otto indici sul fondo del grafico | 2 | S | FA-232.3 |
| home/H3 | Su telefono i segnali cominciano dopo più di quattro schermate, perché il battito dei mercati è alto 1.930 px | 3 | M | FA-232.4, FA-232.5, FA-232.6 |
| percorsi/P3 | La scheda del titolo non dice che hai una posizione aperta su quel titolo | 4 | M | FA-233.1 |
| percorsi/P6 | La prossima trimestrale nella scheda titolo sta cinque schermate sotto e non dice cosa sia | 3 | S | FA-233.2 |
| percorsi/P13 | Per gli ETF la scheda promette un punteggio che non arriverà mai e mostra una tabella quasi vuota | 3 | S | FA-233.3 |
| percorsi/P8 | Nella scheda titolo si torna sempre allo Screener, da qualunque parte si arrivi | 3 | M | FA-233.4 |
| accessibilita/X8 | Nella tabella dei segnali il verso rialzista o ribassista e' detto solo dal colore | 3 | S | FA-234.1 |
| segnali/SG5 | A 1440 le colonne Direzione e Piano sono fuori dallo schermo, mentre Prob. occupa 151px | 3 | S | FA-234.1 |
| design/T8 | Nella tabella dei segnali ogni riga porta fino a sette colori, e l'azzurro significa tre cose | 2 | S | FA-234.1 |
| accessibilita/H2 | Filtro «Forza minima»: «/ 100» va a capo dentro il campo | 1 | S | FA-234.1 |
| segnali/SG6 | Su telefono la Forza verde a destra della riga si legge come un guadagno | 3 | S | FA-234.2 |
| segnali/SG7 | Su telefono la lista parte da segnali di settembre e niente spiega perché | 3 | S | FA-234.2 |
| segnali/SG8 | Esiti mostra solo l'intero catalogo: non si può chiedere «com'è andata sui miei titoli» | 4 | M | FA-234.3 |
| interni/I4 | Gli esiti dei setup partono in ordine di priorità, non dal più recente, e un ordine per data non esiste | 3 | S | FA-234.4 |
| segnali/SG9 | In Esiti i filtri stanno sotto tutto ciò che filtrano, e l'elenco parte dopo tre schermate | 3 | M | FA-234.4 |
| interni/I3 | Un segnale ribassista azzeccato mostra il suo ritorno in rosso, e quello sbagliato in verde | 3 | S | FA-234.5 |
| design/T11 | Le tessere d'efficacia «in evidenza» sembrano disabilitate, e sono la cosa piu' marcata della pagina | 2 | S | FA-234.5 |
| segnali/H2 | Esiti rimanda a una colonna «Esito» che nella lista dei segnali non esiste più | 2 | S | FA-234.5 |
| interni/I7 | I pannelli colorano di verde e rosso misure che loro stessi dichiarano «non concludenti», e un avviso è fermo ad agosto | 2 | S | FA-234.5 |
| interni/I10 | In Esiti l'attesa si legge «−0.0R» e tre schede a tutta larghezza contengono una riga ciascuna | 2 | S | FA-234.5 |
| interni/VI2 | Le misure per tipo di setup elencano i nomi tecnici invece di quelli italiani usati nel resto della pagina | 2 | S | FA-234.5 |
| segnali/SG10 | Toccando un esito, se il dettaglio non arriva non succede niente | 3 | S | FA-234.6 |
| interni/I6 | Il dettaglio dell'efficacia ha due tabelle con gli stessi 17 tipi e gli stessi numeri, e aprirlo sposta la lista tre schermi più giù | 2 | M | FA-234.6 |
| calendario/H1 | Aprendo un giorno su desktop spariscono i ticker, sia dalla griglia sia dalla tabella del giorno | 4 | M | FA-235.1 |
| accessibilita/X10 | Calendario: aperto un giorno, il dettaglio e' 39 Tab piu' in la' | 2 | S | FA-235.1 |
| calendario/V2 | Nella tabella del giorno la stessa trimestrale è verde e rossa insieme | 2 | S | FA-235.1 |
| calendario/H2 | Il calendario parte sempre dal giorno 1: oggi e i prossimi eventi sono fuori schermo, e «Oggi» è spento | 4 | M | FA-235.2 |
| calendario/H3 | La griglia del mese ha buchi bianchi e bordi spezzati: le caselle non riempiono la riga | 3 | S | FA-235.3 |
| calendario/H4 | Su telefono e tablet la giornata si apre in un foglio che scorre tutto di lato, coi ticker tagliati | 4 | M | FA-235.4 |
| calendario/H6 | Nell'agenda su telefono toccare un evento macro non fa niente | 3 | S | FA-235.4 |
| calendario/H5 | Su telefono i comandi del calendario occupano tre quarti della prima schermata | 3 | M | FA-235.5 |
| screener/H3 | Il menu «Colonne» esce dallo schermo e alcune colonne non si possono raggiungere | 3 | S | FA-236.1 |
| screener/H4 | A 1440 le colonne Divario e Risk restano fuori dalla tabella, spinte dalle intestazioni più grandi dei dati | 3 | S | FA-236.1 |
| screener/H9 | I filtri per pilastro si sovrappongono: il campo di uno copre l'etichetta del successivo | 2 | S | FA-236.1 |
| screener/H6 | «Successiva» in fondo lascia in fondo alla pagina nuova, e la tabella non dice quando sta caricando | 3 | S | FA-236.2 |
| screener/V1 | Nella tabella dello screener si apre un titolo solo cliccando le poche lettere del ticker | 3 | S | FA-236.2 |
| screener/H5 | Scorrendo la tabella spariscono i nomi delle colonne | 3 | M | FA-236.2 |
| screener/H2 | Lo screener si apre in ordine alfabetico, quindi su due schermate di titoli di Hong Kong | 3 | S | FA-236.3 |
| screener/H7 | Toccare «Screener» nel menu mentre ci sono filtri pulisce l'indirizzo ma non i filtri | 3 | S | FA-236.3 |
| screener/H1 | Su telefono ogni titolo dello screener occupa 127 px su quattro righe e il punteggio Tecnico non c'è | 3 | M | FA-236.4 |
| screener/H10 | Su telefono «Colonne» non cambia niente e l'ordinamento può apparire vuoto | 2 | S | FA-236.4 |
| mercati/ME3 | Studio: il riquadro «In sintesi» ripete la domanda e non dice la risposta | 4 | M | FA-237.1 |
| mercati/ME4 | Studio: i cinque numeri della Distribuzione si sovrappongono fino a schermi di 1680 | 4 | S | FA-237.2 |
| mercati/ME11 | Studio: colori e margine d'errore nelle caselle fanno leggere una cosa per un'altra | 3 | S | FA-237.2 |
| mercati/ME12 | Studio: i nomi delle caselle sono tagliati, anche sul computer | 3 | S | FA-237.2 |
| mercati/ME2 | Studio: i campi numerici cambiano quello che si sta scrivendo | 3 | S | FA-237.3 |
| mercati/ME5 | Studio: quattro secondi di riquadro grigio muto, poi altri cinque per la tabella di sensibilità | 3 | M | FA-237.4 |
| mercati/ME13 | Studio sul telefono: la domanda è scritta quattro volte e il primo numero finisce sotto la barra | 3 | S | FA-237.5 |
| screener/H13 | Lo stesso rendimento a un mese vale +5,7% nella tabella e +3,5% nella legenda del grafico sopra | 3 | S | FA-238.1 |
| mercati/ME7 | Mercati: la seconda coppia scelta nelle correlazioni riporta in cima invece che al confronto | 3 | S | FA-238.2 |
| mercati/ME8 | Mercati: la tabella delle correlazioni è mezza vuota e mostra meno di metà delle colonne | 3 | S | FA-238.2 |
| prestazioni/PR11 | Mercati e settore saltano all'apertura perché i segnaposto sono molto più bassi del contenuto vero | 3 | S | FA-238.3 |
| prestazioni/PR5 | Toccare il grafico di Mercati ricostruisce ogni volta una tabella invisibile di 2.558 elementi | 2 | S | FA-238.3 |
| mercati/ME14 | Dettaglio indice sul telefono: il calendario dei mesi non ha i mesi e si tocca a fatica | 3 | M | FA-238.4 |
| prestazioni/H2 | Su telefono i grafici SVG non seguono il dito: per leggere un altro giorno bisogna toccare di nuovo | 3 | S | FA-238.4 |
| mercati/ME9 | Mercati sul telefono: la tabella comincia dopo più di uno schermo, sotto orari e tassi | 3 | M | FA-238.4 |
| screener/H11 | Esplora elenca gli stessi 12 settori in due tabelle, entrambe tagliate dove servono | 3 | M | FA-238.5 |
| mercati/VM1 | Mercati, contesto: la linea del VIX è verde accanto a «in un mese −34,1%» | 2 | S | FA-238.5 |
| screener/H12 | Nella dispersione dei settori i nomi si coprono, e un gruppo di 2 titoli decide la scala | 2 | M | FA-238.6 |
| percorsi/P5 | In Posizioni il «P/L aperto» in alto non è la somma delle righe che ha sotto | 4 | M | FA-239.1 |
| segnali/SG13 | Per seguire una posizione bisogna incrociare due elenchi che parlano delle stesse posizioni | 3 | M | FA-239.2 |
| interni/I9 | Su telefono la tabella delle posizioni tracciate nasconde guadagno, prezzo e «Chiudi»: si vede un terzo della riga | 2 | M | FA-239.2 |
| segnali/SG12 | Diario: le operazioni precedute da un segnale non si possono elencare, e «Mostra tutte» allunga la pagina di dieci volte | 3 | S | FA-239.3 |
| segnali/SG11 | Posizioni mostra due elenchi delle operazioni chiuse, e il primo ne perde alcune senza dirlo | 3 | M | FA-239.3 |
| calendario/H7 | Con «Superinvestor» la colonna Uscite dice «Nessuna nel trimestre», ma quel dato non esiste proprio | 3 | S | FA-240.1 |
| calendario/H12 | La stessa società compare come posizione nuova e come uscita dello stesso fondo | 2 | M | FA-240.1 |
| calendario/H8 | «Le mosse che contano» mette in testa acquisti di un anno fa, e la data che lo direbbe è tagliata | 3 | M | FA-240.2 |
| calendario/H11 | Aperto un fondo e tornati indietro, il filtro è perso | 3 | S | FA-240.3 |
| calendario/H10 | L'elenco dei fondi è il 67% della pagina, e su telefono mostra solo nome e gestore | 3 | M | FA-240.3 |
| calendario/H14 | Su telefono la tabella macro nasconde proprio «Uscito / Previsto» e spreca 97px a riga | 2 | S | FA-240.4 |
| calendario/H13 | Nella pagina macro il grafico arriva dopo una scheda quasi vuota e i metadati | 2 | M | FA-240.4 |
| percorsi/P10 | Lo stesso numero cambia formato da una scheda all'altra, anche nella stessa riga | 3 | M | FA-241.1, FA-241.2, FA-241.3 |
| percorsi/P11 | Lo stesso concetto cambia nome da pagina a pagina, e la scheda titolo resta mezza in inglese | 2 | M | FA-241.4 |
| telefono/T10 | La scheda del titolo da telefono e' lunga 13 schermate senza modo di saltare a una sezione: i segnali arrivano alla sesta | 4 | L | FA-242.1, FA-242.2 |
| titolo/VT1 | Su telefono le spiegazioni delle voci di Valutazione non si aprono mai | 3 | S | FA-242.3 |
| titolo/T12 | Su telefono toccare una freccia del grafico non dice che segnale è | 3 | M | FA-242.3 |
| grafico/GR9 | L'icona dello schermo intero rimette solo lo zoom, e lo schermo intero non esiste | 3 | M | FA-243.1 |
| titolo/T11 | Scorrendo la pagina con la rotella ci si ferma sui grafici, che cambiano zoom al posto della pagina | 2 | S | FA-243.1 |
| grafico/GR5 | Le rette disegnate non si cancellano sui grafici a minuti e cambiano prezzo da una durata all'altra | 2 | M | FA-243.2 |
| grafico/GR6 | Tracciando una linea non si vede dove è caduto il primo punto e non si può annullare con Esc | 2 | M | FA-243.2 |
| grafico/GR7 | L'avviso di prezzo può proporre il verso sbagliato e non mostra il prezzo di adesso | 2 | S | FA-243.3 |
| design/T3 | I titoli delle schede sono in un carattere da terminale molto spaziato, che nessun altro testo di pari livello usa | 3 | S | FA-244.1 |
| design/T4 | Schede dello stesso livello hanno titoli di sei fatture diverse, spesso una accanto all'altra | 2 | M | FA-244.1 |
| design/T10 | Ogni tabella ha una testata diversa; quella dello screener e' piu' grande dei dati e del titolo di scheda | 3 | S | FA-244.2 |
| design/T6 | In home meta' del testo e' in grassetto, quindi niente risalta | 2 | M | FA-244.3 |
| design/T12 | Margini e larghezza cambiano da pagina a pagina: il bordo dei contenuti salta di 25-46px | 2 | S | FA-244.4 |
| design/T5 | Ventiquattro corpi di testo, molti a meno di un pixel l'uno dall'altro | 2 | L | FA-244.5 |
| design/T7 | Il verde dice insieme «in rialzo», «dal vivo», «notizia fresca» e «tutto bene» | 2 | S | FA-245.1 |
| accessibilita/X11 | Grafici: con rosso e verde confusi le candele sono uguali, e due linee del confronto diventano la stessa | 1 | M | FA-245.2 |
| scuro/SC1 | Le notifiche seguono il tema del computer e non quello scelto nell'app: con l'app scura arriva un riquadro quasi bianco | 2 | S | FA-245.3 |
| scuro/SC2 | In scuro menu, ricerca e finestre non si staccano da quello che coprono; le finestre sono perfino più scure delle schede | 2 | S | FA-245.3 |
| scuro/SC7 | In scuro la voce di menu attiva è un blocco azzurro pieno, più acceso di tutto quello che c'è nella pagina | 1 | S | FA-245.3 |
| scuro/SC8 | Il tema ha solo due stati: dopo il primo tocco non si torna più a «segui il sistema», e l'app aperta non si accorge del passaggio serale | 2 | S | FA-245.4 |
| guscio/G11 | Motore dice «Tutto regolare … fonti dati» mentre Piattaforma segna tre fonti in errore | 3 | S | FA-246.1 |
| guscio/G14 | Scheduler scrive «mai» per job che girano ogni giorno | 2 | S | FA-246.1 |
| guscio/H1 | «In esecuzione da» conta dalla prima apertura di Diagnostica, non dall'avvio dell'app | 2 | S | FA-246.1 |
| guscio/G9 | Log su telefono: il messaggio ha 64px di larghezza e una riga diventa alta 358px | 3 | S | FA-246.2 |
| guscio/G13 | Fonti dati e job: si taglia proprio la parte del nome che li distingue | 2 | S | FA-246.2 |
| riconciliazione/H2 | Diagnostica, vista Motore: il bottone che apre lo studio sulla qualità non ha nome | 1 | S | FA-246.2 |
| guscio/G10 | Diagnostica consuma processore di continuo per sei trattini verdi che scorrono | 2 | S | FA-246.3 |
| guscio/G12 | Diagnostica su telefono: 12,9 schermate, quasi tutte per dire che va tutto bene | 2 | M | FA-246.3 |
| accessibilita/X6 | Il riquadro di focus e' tagliato proprio nei comandi del grafico | 2 | S | FA-247.1 |
| accessibilita/X7 | Premendo «Aggiorna» o «Comprimi» il focus si perde e il Tab riparte dall'inizio | 2 | S | FA-247.1 |
| accessibilita/X9 | Troppe fermate del Tab: 536 nella home, 305 in Mercati, 231 nei Segnali | 2 | M | FA-247.2 |
| riconciliazione/R13 | Il criterio dei 44px su telefono non regge su nessuna pagina dell'app | 2 | M | FA-247.3 |
| telefono/T13 | Le tabelle e le strisce che scorrono di lato non lo dicono: il prezzo sembra tagliato e basta | 3 | M | FA-247.4 |
| accessibilita/X12 | Con testo piu' grande o schermo da 320px il conto perde «Comprimi» e i riquadri di destra; e l'app ignora la dimensione del testo scelta nel browser | 1 | M | FA-247.5 |
| prestazioni/PR6 | A ogni apertura il telefono richiede di nuovo 67 file che ha già | 2 | S | FA-248.1 |
| prestazioni/PR9 | Cambiare intervallo sul grafico scarica e ridisegna migliaia di barre per mostrarne poche | 3 | L | FA-248.2, FA-248.3 |
| prestazioni/PR7 | La misura «dati freschi» conta anche il tempo passato su altre pagine: i 15 secondi non sono tutti attesa | 2 | S | FA-248.4 |
| prestazioni/PR8 | Sulla home la fine di una scansione avvisa due volte e ricarica due volte gli stessi dati | 2 | S | FA-248.4 |
| stati/ST2 | Nella scheda titolo, se una chiamata fallisce, la scheda afferma una cosa falsa invece di dire che c'è stato un errore | 4 | M | FA-249.1 |
| stati/ST10 | Vicoli ciechi negli errori: «non trovato» o «verifica che sia in catalogo» quando il server è solo giù, e a volte senza «Riprova» | 3 | S | FA-249.2 |
| interni/I5 | La calibrazione, se il server non risponde, scrive che non ci sono esiti; e quando risponde nasconde la colonna «Media» | 2 | S | FA-249.2 |
| stati/ST6 | Senza rete la home diventa uno scheletro grigio che non finisce mai | 3 | S | FA-249.3 |
| stati/H3 | Se il server non risponde affatto, senza dare errore, la home resta uno scheletro: le richieste non hanno scadenza | 3 | S | FA-249.3 |
| stati/ST7 | Una sola risposta malformata abbatte tutta la pagina: nessuna scheda ha un proprio confine d'errore | 2 | M | FA-249.4 |
