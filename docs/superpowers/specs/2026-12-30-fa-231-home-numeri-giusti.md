# FA-231 — Home: numeri e collegamenti che dicono il vero, con un quinto dei dati

**Stato:** pronta, da costruire a fette · **Priorità:** P2 · **Area:** Home  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** prestazioni/H1, prestazioni/PR10, percorsi/P2, home/H5, home/H12, home/H13

## Obiettivo

Ogni numero della home è calcolato su tutti i dati e porta alla lista che lo spiega.

## Cosa NON fa

- Non cambia i segnali né le loro misure.
- Non mostra né registra cifre del conto in test, fixture o commenti: si inventano.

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

### Fetta 1: Riepilogo dei segnali per titolo, server

Una rotta che rende per ogni titolo numero, verso e ultimo segnale vivo, su tutti i segnali.

#### prestazioni/H1 — Le frecce dei segnali accanto a preferiti e posizioni contano solo 200 segnali su 819: numero e direzione possono essere sbagliati

Impatto 4/5 · sforzo S

- **Dove:** frontend/src/hooks/useSegnaliSuiMieiTitoli.ts:13 (limit: 200, il totale non viene mai guardato); frontend/src/lib/segnaliPerTitolo.ts:13-36; usato in PreferitiStrip.tsx:61 e EtoroPortafoglioCard.tsx:71 e 84
- **Misura:** La risposta registrata porta 200 righe con total 819 e si ferma a otto giorni prima: copre solo una parte dei preferiti. Su due titoli confrontati con la loro lista propria, uno risulta «2 segnali vivi, rialzisti» e ne ha almeno 5, 3 rialzisti e 2 ribassisti, quindi dovrebbe dire «in direzioni opposte»; l'altro risulta con 1 segnale e ne ha almeno 4.
- **Che cosa comporta:** Si legge una direzione unica dove i segnali si contraddicono. Il codice stesso vieta di mostrare la maggioranza, ma il taglio a 200 la produce. Un titolo i cui segnali sono tutti più vecchi non mostra niente, come se non ne avesse.
- **Proposta:** Un endpoint /api/alerts/riepilogo-miei che conti sul server TUTTI i segnali non archiviati dei titoli seguiti e renda per ticker {n, rialzisti, ribassisti}; l'hook tiene la stessa chiave e la stessa forma. È lo stesso endpoint proposto in PR10, che così diventa una correzione e non solo un risparmio. Rigenerare i tipi (FA-111). Test: 250 segnali su un titolo, con il più vecchio di verso opposto, devono rendere «misti».
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.
- **Già noto:** no (PR10 cita i 200 segnali solo per il peso)

#### prestazioni/PR10 — La home scarica 822KB di dati di cui usa una piccola parte

Impatto 3/5 · sforzo M

- **Dove:** frontend/src/hooks/useSegnaliSuiMieiTitoli.ts:9-17 (200 segnali completi) usato in PreferitiStrip.tsx:61; frontend/src/lib/segnaliPerTitolo.ts:13-26 (legge solo ticker, archived_at e snapshot.tone); treemap di market-summary letta solo da NavbarSearch.tsx:61 e StockBrowserTable.tsx:313
- **Misura:** Per disegnare le freccette accanto ai preferiti arrivano 586KB di JSON (79KB ricompressi, 110KB sul banco), di cui circa 1.775 caratteri di snapshot a segnale; coi soli campi essenziali sarebbero 3,4KB. market-summary è 234KB, di cui 146 di treemap che la home non mostra: senza, da 53,5 a 24,7KB compressi; per di più viene riscritta intera in localStorage a ogni aggiornamento. Nel tempo bloccato il guadagno non si distingue dal rumore: è un risparmio di rete.
- **Che cosa comporta:** Circa 100KB compressi in meno sui 246 di API a ogni apertura: si sente su rete mobile, poco su PC.
- **Proposta:** 1) Un endpoint /api/alerts/riepilogo-miei che renda per ticker {n, rialzisti, ribassisti}, usato da PreferitiStrip ed EtoroPortafoglioCard con la stessa chiave. 2) market-summary senza treemap per la home; la mappa a richiesta con ?con=treemap e una chiave propria, per ricerca e screener. Rigenerare i tipi (FA-111).
- **Correzione alla proposta (vale questa):** Tenere il punto 1 e farlo per primo, perché corregge anche un errore di contenuto: la lista si ferma a 200 segnali su 819, quindi conteggi e direzioni sono sbagliati (vedi H1). L'endpoint deve contare su TUTTI i segnali non archiviati. Punto 2 (treemap a parte): ok, ma la ricerca del telefono, che già costa 368ms all'apertura, aspetterebbe una richiesta in più: precaricarla a riposo.

### Fetta 2: Le frecce dal riepilogo

Preferiti e posizioni leggono il riepilogo; via la lista da 200.

#### prestazioni/H1 — vedi fetta 1

### Fetta 3: «Da ieri» apre la lista giusta

Ogni numero porta alla sua lista, coi filtri nell'indirizzo; Segnali legge quei parametri.

#### percorsi/P2 — «55 segnali nuovi» e «9 sui tuoi titoli» aprono la stessa identica lista di 819 segnali, vecchi compresi

Impatto 4/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/DallUltimaVisitaStrip.tsx:93 e 98; frontend/src/lib/alertFilters.ts (predefinito «miei», ordine «rilevanza»); backend/app/api/alerts.py:369 (date_from è un giorno)
- **Misura:** Provati tutti e due i collegamenti su telefono e desktop: indirizzo finale /alerts in entrambi i casi, 819 segnali, filtro «Posizioni e preferiti», nessuna data. Il primo collegamento promette tutto il catalogo e apre solo i titoli seguiti. Le prime righe sono del 22/12, 22/12, 05/11, 15/10 e 22/09; quelle di ieri cominciano alla sesta. Su telefono la prima riga è a 1039 px, su desktop a 878. I «target raggiunti» della stessa striscia sono testo non cliccabile.
- **Che cosa comporta:** La domanda più frequente del mattino, «cosa è cambiato da ieri», si ferma al primo clic: il numero promesso non si ritrova e i segnali nuovi vanno cercati a mano per data.
- **Proposta:** Primo collegamento: /alerts?titoli=tutti&date_from=<giorno di dal>. Secondo: /alerts?titoli=miei&date_from=<giorno di dal>, col testo «9 segnali sui tuoi titoli». Quando l'indirizzo porta date_from e nessun ordine esplicito, ordinare per data. In Segnali un chip «Dal 28/12» con la x. Poiché il server filtra per giorno e la striscia conta da un istante, il numero può differire: far accettare al server anche un istante, oppure scrivere «da ieri» e contare per giorno in entrambi i punti. Collegare anche «N target raggiunti» agli Esiti. Nessun segno di letto/non letto.
- **Correzione alla proposta (vale questa):** Più semplice: la pagina legge già date_from, titoli e sort_by, quindi bastano gli indirizzi. Primo: /alerts?titoli=tutti&date_from=<giorno locale di dal>&sort_by=emissione. Secondo: uguale con titoli=miei. Non serve una regola nascosta «con date_from si ordina per data», che cambierebbe i segnalibri. Resta lo scarto fra istante (striscia) e giorno (filtro): scrivere «dal 28/12» accanto al conteggio o accettare un istante sul server. Prima di scegliere, controllare su quale data filtra date_from. Il chip con la x e il collegamento agli Esiti sono un secondo passo.

### Fetta 4: Il conto dice il vero

Linea neutra nei periodi con versamenti, e lo scrive; «Nessun movimento» solo quando non ce ne sono.

#### home/H5 — La curva del conto può essere verde in un periodo chiuso in perdita, perché conta anche i versamenti

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/ContoEtoroHero.tsx:155-156; frontend/src/lib/patrimonio.ts:115-119 (verso confronta l'ultimo valore col primo)
- **Misura:** Il colore confronta il valore di oggi con quello del primo giorno, versamenti compresi: in un periodo con versamenti la curva può salire, e quindi essere verde, mentre il «P/L generato» scritto sotto è negativo. Verificato cliccando i cinque intervalli. 1M è l'intervallo di partenza (useState("1M") in ContoEtoroHero.tsx). I «versamenti netti» sono già scritti sotto la curva.
- **Che cosa comporta:** Un verde che non vuol dire guadagno, nella prima immagine dell'app: qui verde e rosso hanno un significato preciso.
- **Proposta:** Linea e area neutre (text-foreground al 70%) quando periodo.flussi non è zero, colore solo sul P/L generato; verde o rosso come oggi nei periodi senza versamenti e per «Oggi». La frase «la curva comprende i versamenti» si attacca alla voce «versamenti netti» già presente. Test: serie inventata in salita con generato negativo, la linea non è verde.

#### home/H12 — Quando i dati del conto sono in ritardo il riquadro scrive «Nessun movimento ancora oggi», che è un'altra cosa

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/ContoEtoroHero.tsx:274-283 e la chiamata <Movimenti strumenti={v.strumenti} />; frontend/src/pages/HomePage.tsx:221 (se la richiesta fallisce il conto sparisce)
- **Misura:** Quando la risposta è in ritardo (in_ritardo vero) la lista strumenti arriva vuota anche con posizioni aperte: il riquadro afferma «Nessun movimento ancora oggi.» mentre manca solo il dettaglio. In ContoEtoroHero.tsx il componente Movimenti riceve solo strumenti.
- **Che cosa comporta:** Un'affermazione falsa accanto al numero che la smentisce, nella prima schermata.
- **Proposta:** Passare anche posizioni e in_ritardo. Con in_ritardo: «Dettaglio per titolo non disponibile: dati dell'ultima sincronizzazione.» Con posizioni uguale a zero: «Nessuna posizione aperta.» Titolo della colonna «Chi muove il conto» al posto di «Movers».
- **Correzione alla proposta (vale questa):** Il caso dell'API in errore è di FA-226 (stati/ST5): lì il riquadro tiene l'altezza dello scheletro.
- **Già noto:** C-10 per la scomparsa in errore, ancora vera oggi; il messaggio falso è nuovo; C-03 per il nome

### Fetta 5: I preferiti che servono

Recenti, poi con un segnale vivo, poi gli altri; mai i primi venti in ordine alfabetico.

#### home/H13 — La striscia dei preferiti mostra i primi venti in ordine alfabetico, quindi sempre gli stessi

Impatto 4/5 · sforzo S

- **Dove:** frontend/src/components/dashboard/PreferitiStrip.tsx:28-31, 57-60 e 107-122
- **Misura:** L'ordine «prima le stelle manuali, poi per codice» non distingue niente quando i preferiti arrivano quasi tutti da una lista importata: si vedono sempre i primi venti in ordine alfabetico. La striscia è larga 3.646 px in 350 a 375 e in 1.134 a 1440. «e altri N» è uno span e non un collegamento (PreferitiStrip.tsx:107). I Recenti vengono dopo ed escludono ogni titolo già fra i preferiti (righe 57-60): un preferito appena aperto non compare da nessuna parte se non è fra i primi venti.
- **Che cosa comporta:** Il gesto più frequente dell'app è aprire un titolo, ma la scorciatoia nata per questo offre sempre gli stessi e nasconde quelli appena visti.
- **Proposta:** Ordine: prima «Recenti» (5), poi i preferiti con un segnale vivo, poi gli altri. I segnali sono già caricati (useSegnaliSuiMieiTitoli), nessuna richiesta in più. Portare a 12 i preferiti mostrati. Ultima pastiglia: collegamento «Tutti i miei» a /stocks?miei=1. Ordinare solo quando le due liste sono arrivate, per non spostare le pastiglie sotto il dito.
- **Correzione alla proposta (vale questa):** Togliere il filtro che esclude i preferiti dai Recenti e togliere invece i doppioni dal gruppo dei preferiti, altrimenti mettere i Recenti per primi mostrerebbe una lista quasi vuota. Aggiungere i ticker recenti a useLiveQuotes, perché oggi non hanno prezzo. /stocks?miei=1 (StocksBrowserPage.tsx:240) comprende anche le posizioni: per questo l'etichetta è «Tutti i miei», senza numero.
- **Già noto:** C-14, ancora vera oggi; l'ordine alfabetico di fatto è nuovo

### Fetta 6: Riepilogo di mercato più leggero

La mappa per capitalizzazione, che la home non mostra, esce dal riepilogo e resta a chi la usa, con un parametro esplicito.

#### prestazioni/PR10 — vedi fetta 1

## Rischi

- Il riepilogo per titolo deve contare come la lista: stesse regole di archiviazione e di verso, da un proprietario solo.

## Criteri di accettazione

- Il numero accanto a un titolo coincide col totale della lista filtrata su quel titolo.
- I due collegamenti di «Da ieri» aprono liste diverse, con il filtro e la data nell'indirizzo.
- La home non scarica più la mappa per capitalizzazione né la lista da 200 segnali.
- La curva del conto non è verde in un periodo in perdita.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi, `ruff` e `pytest` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Preferiti: prima i visti di recente, poi quelli con un segnale vivo, poi l'ordine alfabetico.** Scelta predefinita: sì.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Etichetta «Conto eToro» a 4,31:1 quando il fondo della scheda e' rosato.** `text-foreground/80` su quell'etichetta, oppure far partire la tinta sotto la testata. (frontend/src/components/dashboard/ContoEtoroHero.tsx:72)
- **Grafico del conto: la linea può essere verde con il risultato del periodo negativo.** Linea in `foreground` neutro, il verso lo dice la cifra (vedi home/H5). (components/dashboard/ContoEtoroHero.tsx (curva))
- **«Conto eToro» ha contrasto 4,31 sull'alone rosa in tema chiaro.** Alone a /10 oppure etichetta in text-foreground/75: serve almeno 4,5. (frontend/src/components/dashboard/ContoEtoroHero.tsx, ContoEsteso (alone bg-rose-500/15))
- **«Vedi tutti» nei segnali ricarica l'intera app.** Usare Link di react-router al posto di <a href>. C-18, ancora vera in questo punto. (frontend/src/components/dashboard/AlertsCompactPanel.tsx:101)
- **«55 segnali nuovi» e «55 nuovi · 24h» ripetono lo stesso conto, e «9 sui tuoi titoli» non dice di che cosa.** Una pastiglia sola: «55 segnali nuovi, 9 sui tuoi titoli», col secondo pezzo che porta a /alerts?solo_rilevanti=true. C-13 in parte. (frontend/src/components/dashboard/DallUltimaVisitaStrip.tsx:97-106; AlertsCompactPanel.tsx:88-95)
- **Home: dal conto non si arriva alle posizioni.** Rendere cliccabile la tessera «P/L aperto» verso /positions; quando «Movers» è vuoto, elencarvi i titoli in posizione. (frontend/src/components/dashboard/ContoEtoroHero.tsx: 0 collegamenti a /positions nel contenuto della home)
- **«Nessun movimento ancora oggi» accanto a una variazione di giornata diversa da zero.** Se il conto si è mosso e mancano i guadagni per titolo: «Dettaglio per titolo non ancora arrivato». Il dato del banco potrebbe essere incompleto: da verificare. (components/dashboard/ContoEtoroHero.tsx:276-282)

## Piano a fette

- [ ] Fetta 1 — Riepilogo dei segnali per titolo, server: Una rotta che rende per ogni titolo numero, verso e ultimo segnale vivo, su tutti i segnali; file: `backend/app/api/alerts.py`, `backend/app/services/alert_service.py`, `frontend/src/hooks/useSegnaliSuiMieiTitoli.ts`, `frontend/src/lib/segnaliPerTitolo.ts`, `frontend/src/components/dashboard/PreferitiStrip.tsx`, `frontend/src/components/positions/EtoroPortafoglioCard.tsx`, `frontend/src/components/NavbarSearch.tsx`, `frontend/src/components/stocks/StockBrowserTable.tsx`; test: pytest: 819 segnali finti, conteggi uguali alla lista filtrata, versi opposti; tipi rigenerati; ~200 righe
- [ ] Fetta 2 — Le frecce dal riepilogo: Preferiti e posizioni leggono il riepilogo; via la lista da 200; file: `frontend/src/hooks/useSegnaliSuiMieiTitoli.ts`, `frontend/src/lib/segnaliPerTitolo.ts`, `frontend/src/components/dashboard/PreferitiStrip.tsx`, `frontend/src/components/positions/EtoroPortafoglioCard.tsx`; test: vitest: titolo con versi opposti, titolo senza segnali, oltre 200 segnali; ~150 righe
- [ ] Fetta 3 — «Da ieri» apre la lista giusta: Ogni numero porta alla sua lista, coi filtri nell'indirizzo; Segnali legge quei parametri; file: `frontend/src/components/dashboard/DallUltimaVisitaStrip.tsx`, `frontend/src/lib/alertFilters.ts`, `backend/app/api/alerts.py`; test: vitest: indirizzo prodotto e filtri letti, andata e ritorno; ~160 righe
- [ ] Fetta 4 — Il conto dice il vero: Linea neutra nei periodi con versamenti, e lo scrive; «Nessun movimento» solo quando non ce ne sono; file: `frontend/src/components/dashboard/ContoEtoroHero.tsx`, `frontend/src/lib/patrimonio.ts`, `frontend/src/pages/HomePage.tsx`; test: vitest con serie inventate: versamento e perdita, posizioni che si muovono; ~160 righe
- [ ] Fetta 5 — I preferiti che servono: Recenti, poi con un segnale vivo, poi gli altri; mai i primi venti in ordine alfabetico; file: `frontend/src/components/dashboard/PreferitiStrip.tsx`; test: unit sull'ordinamento, coi casi limite: nessun recente, nessun segnale; ~120 righe
- [ ] Fetta 6 — Riepilogo di mercato più leggero: La mappa per capitalizzazione, che la home non mostra, esce dal riepilogo e resta a chi la usa, con un parametro esplicito; file: `backend/app/api/market.py`, `backend/app/schemas/market.py`, `frontend/src/api/market.ts`, `frontend/src/hooks/useMarketSummary.ts`, `frontend/src/components/NavbarSearch.tsx`, `frontend/src/components/stocks/StockBrowserTable.tsx`; test: pytest: senza parametro la risposta non porta la mappa; vitest: la home non la chiede, ricerca e screener non perdono niente; ~180 righe
