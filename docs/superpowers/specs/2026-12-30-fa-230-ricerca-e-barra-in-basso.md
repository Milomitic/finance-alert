# FA-230 — Ricerca usabile da tastiera, coi recenti in testa, e barra in basso che segue l'uso

**Stato:** pronta, da costruire a fette · **Priorità:** P2 · **Area:** Navigazione  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** accessibilita/X2, guscio/G6, telefono/T8, telefono/T14, guscio/G8

## Obiettivo

Trovare un titolo o una pagina in due gesti, da telefono e da tastiera.

## Cosa NON fa

- Non cambia che cosa trova la ricerca né l'ordine dei risultati quando si scrive.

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

### Fetta 1: Tastiera e righe che non si ricreano

Riga attiva portata in vista, righe fuori dal giro del Tab, Esc e uscita chiudono; le righe hanno chiavi stabili.

#### accessibilita/X2 — Ricerca da tastiera: con le frecce la riga scelta sparisce, col Tab si attraversano 240 voci e il pannello non si chiude

Impatto 4/5 · sforzo S

- **Dove:** frontend/src/components/NavbarSearch.tsx:192-207 (frecce senza scorrimento), :386 (apre al focus), :133-140 (si chiude solo col mouse), :217 :271 :335 (IndexRow, StockRow e CompactRow dichiarati dentro il componente)
- **Misura:** Ctrl+K su AAPL apre un elenco con tutti i preferiti, poi recenti e movers. Dall'undicesima freccia giu' la riga evidenziata e' fuori dalla lista e `scrollTop` resta 0. Ogni riga e' anche una fermata del Tab: dalla ricerca al contenuto ce ne sono 241. Uscendo col Tab o Shift+Tab il pannello resta aperto sopra la pagina ed Esc non lo chiude piu', perche' ascolta solo il campo. Le righe si ricreano a ogni freccia: 3.360 nodi aggiunti in 14 pressioni; con CPU 4x ogni freccia costa 240-400 ms. Quando arrivano dati nuovi il focus su una riga cade sul body: su AAPL e' successo dopo 14 righe, su Segnali dopo 10.
- **Che cosa comporta:** La via piu' veloce per aprire un titolo da PC funziona solo per le prime 10 voci: poi si preme Invio alla cieca. I titoli visti di recente stanno dopo tutti i preferiti, quindi non si vedono mai.
- **Proposta:** 1) A campo vuoto, ordine: «Visti di recente» (massimo 5), «Preferiti» (primi 8, poi la riga «Tutti i preferiti» che porta allo screener con «I miei titoli»), «Top movers» (5). 2) `tabIndex={-1}` sulle opzioni: si scelgono con le frecce. 3) Un effetto su `highlight` che chiama `document.getElementById(`navbar-search-option-${highlight}`)?.scrollIntoView({ block: "nearest" })`. 4) Sul contenitore `onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}`. 5) Portare IndexRow, StockRow e CompactRow fuori dal componente, con le prop necessarie.
- **Secondo controllo (in parte):** Rimisurato con Ctrl+K su AAPL: un elenco lungo (tutti i preferiti e 5 movers; i recenti nel banco sono vuoti, ma nel codice stanno dopo i preferiti). Dalla decima freccia la riga scelta e' fuori vista e scrollTop resta 0. Dopo Shift+Tab il pannello resta aperto ed Esc non lo chiude. 14 frecce aggiungono 3.360 nodi. Costo per freccia con CPU 4x: 136-160 ms, non 240-400. Il focus perso all'arrivo dei dati non l'ho riprodotto: col Tab su una riga, 20 s fermi e il focus resta. Il rimontaggio pero' e' reale, perche' i componenti sono dichiarati dentro il corpo.
- **Correzione alla proposta (vale questa):** Punti 1, 2, 3 e 5 ok; per «Tutti i preferiti» il percorso e' /stocks?miei=true, che comprende anche le posizioni: l'etichetta non puo' promettere un numero di preferiti. Il punto 4 cosi' com'e' rompe: con relatedTarget nullo (clic su un titolo di sezione o sulla barra di scorrimento, e in Safari anche clic su un pulsante) il pannello si chiuderebbe prima del clic. Usare `if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)`.
- **Già noto:** no (vicini: FA-112, C-69)

#### guscio/G6 — Ogni passaggio del mouse o tasto nella ricerca butta via e ricrea tutte le righe, loghi compresi

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/NavbarSearch.tsx:215,263,326 (IndexRow, StockRow e CompactRow dichiarati dentro il componente)
- **Misura:** Con 8 risultati ho segnato i nodi e portato il mouse su un'altra riga: 0 righe su 8 conservate e il logo non è più nel documento, uguale su telefono, 1440 e 2560. A ogni render le tre funzioni sono tipi nuovi, quindi React smonta e rimonta. È il motivo per cui una sola freccia costa 280ms con 240 righe.
- **Che cosa comporta:** Scorrere la lista con mouse o frecce ridisegna tutto a ogni passo, con lavoro inutile proporzionale alle righe. È la regola static-components del progetto; il gate non segnala questo caso.
- **Proposta:** Portare i tre componenti fuori da NavbarSearch, con prop esplicite (`evidenziata`, `onScegli`, `onEvidenzia`, `variazione`) e `memo`. Test: segnare una riga, spostare l'evidenziazione, pretendere lo stesso nodo con `toBe`. Verificare perché la regola non vede le function declaration annidate.
- **Correzione alla proposta (vale questa):** Portarli fuori dal componente è giusto e basta. Il `memo` serve solo se `onScegli` ed `onEvidenzia` hanno identità stabile; con il tetto di 20 righe di G4 il guadagno è minimo e si può omettere. Fatto G4, il peso per l'utente cala molto.

### Fetta 2: Il campo vuoto

Recenti, otto preferiti con «Tutti», titoli del giorno; tendina larga quanto lo schermo su telefono.

#### telefono/T8 — La ricerca vuota elenca tutti i preferiti: recenti e titoli del giorno restano in fondo a 12.000 pixel, e su telefono la tendina e' larga 248

Impatto 4/5 · sforzo S · stesso difetto: guscio/G4, guscio/G5

- **Dove:** frontend/src/components/NavbarSearch.tsx:93-97 (preferiti senza tetto), :99-102 (i recenti che sono anche preferiti vengono tolti), :419 e :510 (tendina larga quanto il campo, max-h-[600px]); frontend/src/components/Layout.tsx:460-492
- **Misura:** Toccando il campo a casella vuota: «Preferiti» con una riga per ognuno, poi «Top movers» a 12.486px, in un riquadro di 600px con 12.782px di contenuto. I primi della lista sono tutti titoli di Hong Kong. A 375 la tendina e' larga 248px perche' il campo sta fra menu e uscita, e scende fino a y 697: con la tastiera aperta la parte bassa resta coperta. In fondo mostra i tasti ↑↓ ↵ esc anche col dito.
- **Che cosa comporta:** Il gesto piu' frequente e' riaprire un titolo visto da poco: i recenti ci sono, ma sotto 235 righe, e quelli che sono anche preferiti spariscono del tutto dalla sezione. Vale anche su PC.
- **Proposta:** Ordine a casella vuota: Recenti (primi 8, anche se preferiti), Preferiti (primi 8, senza quelli gia' elencati, piu' una riga «Tutti i preferiti» che apre lo screener col filtro «I miei titoli»), Top movers (5). Sotto sm, a ricerca aperta: nascondere menu e uscita e aprire i risultati a tutta larghezza sotto la testata (fixed inset-x-0 top-14 bottom-0, un solo scorrimento, overscroll-contain, 40vh di spazio in fondo per la tastiera). Riga dei tasti: hidden coarse:hidden sm:flex. Sul campo: enterKeyHint="go" autoCapitalize="none" autoCorrect="off" spellCheck={false}. Provata la larghezza piena: la foto.
- **Correzione alla proposta (vale questa):** ok con due note. «Preferiti in testa» era stato scelto con FA-112, quando erano pochi: l'ordine nuovo lo cambia e va detto all'utente. La destinazione «Tutti i preferiti» esiste già (/stocks?miei=1), ma quel filtro comprende anche le posizioni: scrivere «Tutti i miei titoli». Per la riga dei tasti, «hidden coarse:hidden sm:flex» dipende dall'ordine delle regole nel CSS: meglio useMediaQuery('(pointer: fine)'). L'altezza coperta dalla tastiera non è misurabile al banco.
- **Già noto:** no per il tetto e l'ordine; E-21 (attributi della tastiera) aperto e ancora vero; C-14 riguardava la striscia della home

### Fetta 3: La barra in basso e la testata

Su telefono la testata ha solo la ricerca; la barra segue le pagine più aperte e accende sempre una voce; il titolo della scheda del conto porta a `/positions`.

#### telefono/T14 — La barra in basso da' un posto fisso alla pagina meno aperta e nasconde Calendario, Studio e Superinvestor dietro «Altro»; la testata ripete lo stesso menu

Impatto 3/5 · sforzo S · stesso difetto: guscio/G7

- **Dove:** frontend/src/lib/nav.ts, PERCORSI_PRIMARI; frontend/src/components/Layout.tsx:460-492 (menu e uscita in testata); frontend/src/components/BarraInferiore.tsx:44-60
- **Misura:** Aperture in 60 giorni: studio 55, calendario 54, fondi 49, segnali 47, screener 45, posizioni 21. In barra ci sono Dashboard, Screener, Segnali e Posizioni. Menu in testata e «Altro» in basso aprono lo stesso cassetto. In testata c'e' anche l'uscita, che chiude la sessione al primo tocco senza conferma, accanto alla ricerca; i due bottoni riducono il campo a 248px su 375. I conteggi sommano telefono e PC: per il solo telefono vanno letti nel contatore d'uso.
- **Che cosa comporta:** Calendario e Studio costano due tocchi ogni volta. Un tocco sbagliato in alto a destra obbliga a rifare l'accesso.
- **Proposta:** Barra: Dashboard · Segnali · Calendario · Screener · Altro. Posizioni entra in cima al cassetto, e nella home il titolo della scheda «Conto eToro» diventa il collegamento alle posizioni. Sotto lg togliere dalla testata menu e uscita: resta la ricerca a tutta larghezza (351px). «Esci» va in fondo al cassetto accanto al tema, con la conferma in due tocchi gia' esistente (useConfermaInDuePassi). Il cassetto puo' aprirsi da destra, dove sta «Altro». La barra resta sempre visibile, come chiesto.
- **Secondo controllo (in parte):** Barra: Dashboard, Screener, Segnali, Posizioni, Altro. Posizioni ha 21 aperture, la meno aperta fra le voci di menu (Mercati 24); Calendario 54 e Studio 55. Menu in testata e «Altro» aprono lo stesso cassetto. «Esci» (x 320-362) chiama subito il logout, senza conferma. Campo di ricerca largo 247px. Però i conteggi non separano telefono e PC, e la composizione della barra è quella scritta nel piano chiuso (C-68, E-16), quindi cambiarla è una scelta dell'utente.
- **Correzione alla proposta (vale questa):** Fare subito la parte senza controindicazioni: sotto lg togliere dalla testata menu e uscita e mettere «Esci» nel cassetto con useConfermaInDuePassi. Toglie anche la causa del riquadro di T2. Il ritorno del fuoco oggi ripiega su quel bottone: spostarlo su «Altro». Lo scambio Posizioni/Calendario va proposto all'utente, dopo aver letto l'uso del solo telefono.
- **Già noto:** no (C-68 ed E-16, che hanno introdotto la barra, sono chiuse)

#### guscio/G8 — Barra in basso: su sei sezioni non si accende niente, e la scheda titolo accende «Screener»

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/BarraInferiore.tsx:50-59 («Altro» ha sempre lo stesso colore), :33-48; frontend/src/lib/nav.ts:133
- **Misura:** Letto il DOM: su /markets/^GSPC, /macro/1, /sectors/…, /institutionals/… nessuna voce ha aria-current. Su /stocks/AAPL è attiva «Screener». Studio, Calendario e Superinvestor, che stanno dietro «Altro», sono più aperti di Screener e Posizioni, che nella barra ci sono.
- **Che cosa comporta:** Nelle pagine più usate dopo home e titolo la barra non risponde a «dove sono». Sulla scheda titolo risponde una cosa falsa: quasi mai ci si arriva dallo screener.
- **Proposta:** 1) Quando il percorso non è fra le voci primarie, «Altro» prende lo stile attivo e mostra icona e nome della sezione aperta («Calendario»), restando il bottone che apre il menu. 2) Per /stocks/:ticker nessuna voce attiva nella barra e nel menu laterale: la voce Screener solo con percorso esatto. 3) Da decidere con l'utente: Calendario al posto di Posizioni nella barra (54 aperture contro 21; il conto è già in cima alla home). I conteggi non distinguono telefono e PC.
- **Correzione alla proposta (vale questa):** Punti 1 e 2 validi, con una correzione: se «Altro» cambia nome in «Calendario» sembra un link a quella pagina e invece apre il menu. Meglio lasciare la scritta «Altro» e darle solo lo stile attivo, con `aria-label="Altro, sezione aperta: Calendario"`. Il punto 3 resta una domanda all'utente.
- **Già noto:** C-67 per la voce «Screener» accesa sui titoli, ancora vero; il resto no

## Rischi

- Nessuno oltre a quelli comuni: a ogni fetta girano layout, CLS e axe su tutte le rotte.

## Criteri di accettazione

- A campo vuoto si disegnano al massimo 25 righe.
- Con le frecce la riga scelta è sempre visibile; Esc chiude; il Tab esce dalla ricerca in un passo.
- Ogni sezione accende la sua voce nella barra, o «Altro».
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **A campo vuoto prima i recenti, poi otto preferiti, poi i titoli del giorno.** Supera la scelta di FA-112 (preferiti in testa), fatta quando i preferiti erano pochi. Scelta predefinita: sì.
- **Calendario al posto di Posizioni nella barra in basso.** Scelta predefinita: sì; Posizioni resta in «Altro», e il titolo del conto nella home diventa il collegamento che ci porta (oggi non c'è).

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Emoji lette dagli assistivi nei titoli della ricerca.** Icone lucide con `aria-hidden`, come nelle altre sezioni della stessa lista (C-69). (frontend/src/components/NavbarSearch.tsx, «★ Preferiti», «🕓 Visti di recente», «🚀 Top movers oggi»)
- **«v0.1 — Fase 1» sotto il nome dell'app.** Toglierlo o sostituirlo con la versione rilasciata (GIT_SHA corto): oggi non informa. (components/Layout.tsx:128 e seguenti)
- **Con le frecce la riga scelta esce dalla vista: dopo 20 pressioni è a 1.155px in un riquadro che finisce a 664.** Dopo ogni cambio da tastiera chiamare `scrollIntoView({ block: "nearest" })` sulla riga evidenziata. (frontend/src/components/NavbarSearch.tsx:194-199)
- **Il campo promette «settori» e non li cerca; oltre l'ottavo risultato non c'è «vedi tutti» (C-69, ancora vero).** Aggiungere la sezione «Settori» con link a /sectors/<nome> e in coda «Tutti i risultati nello screener» con /stocks?q=<testo>; finché manca, togliere «settori» dal testo. (frontend/src/components/NavbarSearch.tsx:52,401,513)
- **«v0.1 — Fase 1» in ogni schermata, su PC e nel cassetto (C-71, ancora vero).** Togliere la riga; il commit in esecuzione è già in Diagnostica. (frontend/src/components/Layout.tsx:130,362)
- **Il campo di ricerca da 51px sta in una testata da 60: restano 4px sopra e sotto e l'anello di fuoco sfiora il bordo dello schermo.** `h-10` (42px) da `lg`, `h-11` sotto. (frontend/src/components/NavbarSearch.tsx:403)
- **L'avviso di avanzamento ignora i bottoni di sistema: sta a 76px dal fondo, ma con 48px di margine Android la barra arriva a circa 108px e viene coperta in parte (calcolo, non misura).** `bottom-[calc(4.5rem+env(safe-area-inset-bottom))] lg:bottom-4`. (frontend/src/components/RunProgressToast.tsx:346)
- **Pagina 404 senza menu né ricerca, e «Indietro» non fa nulla se la scheda è nuova (D-91, ancora vero).** Mostrare l'indirizzo digitato e i link di NAV_GROUPS; «Indietro» solo se `window.history.length > 1`. (frontend/src/pages/NotFoundPage.tsx:33)
- **La scritta «v0.1 — Fase 1» sotto il nome dell'app.** Toglierla, oppure mostrare lo SHA breve solo in Diagnostica. (frontend/src/components/Layout.tsx:130 e 362 (già F7))
- **La ricerca promette i settori e non li cerca.** Aggiungere un gruppo «Settori e pagine» filtrato nel client da nav.ts e dai 12 settori; oppure togliere la parola. (frontend/src/components/NavbarSearch.tsx:401 e 513 (C-69; sul banco i risultati non sono registrati, letto dal codice))
- **Aprire la ricerca su telefono costa 368ms.** Mostrare subito il campo e i recenti, e costruire l'indice dei titoli in startTransition; con PR1 e PR10 il costo di fondo cala (frontend/src/components/NavbarSearch.tsx:56 (avvia market-summary all'apertura) e misure/misure.md)
- **Telefono in orizzontale: testata e barra lasciano 256px su 375.** Dopo T1 e T2 la testata esce da sola. Con altezza sotto 480px mettere icona ed etichetta della barra su una riga sola e portarla da 56 a 40px, sempre visibile (frontend/src/components/BarraInferiore.tsx:25-30)
- **Il fondo del menu laterale e le notifiche di avanzamento non contano l'area dei tasti di sistema: solo la barra in basso usa safe-area-inset-bottom.** Al cassetto pb-[env(safe-area-inset-bottom)]; alla notifica bottom-[calc(4.5rem+env(safe-area-inset-bottom))] (frontend/src/components/Layout.tsx:419 (aside del cassetto), frontend/src/components/RunProgressToast.tsx:346)
- **Funzione nuova: la PWA non ha scorciatoie tenendo premuta l'icona.** Aggiungere shortcuts: Segnali /alerts?vista=segnali, Calendario /calendar, Posizioni /positions, Studio /studio, con icone 96x96; e launch_handler con client_mode navigate-existing, per non aprire una seconda finestra (frontend/public/manifest.webmanifest)
- **Tirare giu' per aggiornare: l'app non lo gestisce. Se il browser lo applica, ricarica tutta la pagina invece dei soli dati.** Verificare prima su un telefono vero. Poi overscroll-y-contain su main e un gesto proprio che chiama invalidateQueries({ refetchType: 'active' }), la stessa strada di useRitornoInPrimoPiano (frontend/src/components/Layout.tsx, <main>)

## Piano a fette

- [ ] Fetta 1 — Tastiera e righe che non si ricreano: Riga attiva portata in vista, righe fuori dal giro del Tab, Esc e uscita chiudono; le righe hanno chiavi stabili; file: `frontend/src/components/NavbarSearch.tsx`; test: vitest con userEvent: frecce su 30 voci, Tab, Esc; stesso nodo DOM della riga prima e dopo un movimento; ~200 righe
- [ ] Fetta 2 — Il campo vuoto: Recenti, otto preferiti con «Tutti», titoli del giorno; tendina larga quanto lo schermo su telefono; file: `frontend/src/components/NavbarSearch.tsx`, `frontend/src/components/Layout.tsx`; test: vitest: un elenco lungo di preferiti inventati, ordine dei gruppi, tetto; gate mobile sulla larghezza; ~180 righe
- [ ] Fetta 3 — La barra in basso e la testata: Su telefono la testata ha solo la ricerca; la barra segue le pagine più aperte e accende sempre una voce; il titolo della scheda del conto porta a `/positions`; file: `frontend/src/components/dashboard/ContoEtoroHero.tsx`, `frontend/src/lib/nav.ts`, `frontend/src/components/Layout.tsx`, `frontend/src/components/BarraInferiore.tsx`; test: vitest: ogni rotta di `App.tsx` accende una voce sola; collegamento dal conto a Posizioni; «Esci» lontano dal gesto più frequente; ~220 righe
