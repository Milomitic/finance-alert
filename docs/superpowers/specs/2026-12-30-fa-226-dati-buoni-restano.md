# FA-226 — Un aggiornamento fallito non cancella i dati buoni

**Stato:** pronta, da costruire a fette · **Priorità:** P1 · **Area:** Frontend  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** stati/ST1, stati/ST5, stati/H2, home/H10, stati/ST8, stati/ST11

## Obiettivo

Un dato buono non si toglie mai da sotto gli occhi: resta, con l'ora in cui è arrivato e un modo per riprovare.

## Cosa NON fa

- Non cambia i tempi di aggiornamento dei dati freschi.
- Non aggiunge avvisi a comparsa: il messaggio sta dove sta il dato.
- Gli errori scambiati per «non c'è» e le richieste senza scadenza sono in FA-249.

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

### Fetta 1: Il componente, la scheda titolo e la home

Con dati presenti il contenuto resta, con la riga «Dati delle HH:MM». Senza dati si decide su `errorUpdateCount > 0`: dopo il primo errore resta il riquadro d'errore, con `isRetrying`, anche mentre riprova. Il ritorno del server si vede da solo.

#### stati/ST1 — Un solo aggiornamento fallito cancella dalla pagina i dati buoni che erano già a schermo, e la pagina non si riprende da sola

Impatto 4/5 · sforzo M

- **Dove:** pages/StockDetailPage.tsx:350 (`detail.isError || !detail.data`); pages/HomePage.tsx:198 (`market.isError ||` prima di guardare `m`); stesso schema `isLoading ? … : isError ? …` in pages/StocksBrowserPage.tsx:591, SectorDetailPage.tsx:102, SectorsOverviewPage.tsx:120, MarketDetailPage.tsx:122, MarketsPage.tsx:50, InstitutionalDetailPage.tsx:234, MacroDetailPage.tsx:142, PositionsPage.tsx:232-251, StudioPage.tsx:209, components/alert/SignalsView.tsx:307, OutcomesView.tsx:449, setups/SetupsView.tsx:565, dashboard/TopPicksCard.tsx:118, SuiTuoiTitoliCard.tsx:234, AnalystActionsCard.tsx:300. Innesco: hooks/useRitornoInPrimoPiano.ts, che al ritorno dopo 60 s ricarica tutte le query attive. Riprova unica dopo 1 s: lib/query-client.ts:6
- **Misura:** Prova La prova a 375px: pagina caricata bene, scheda nascosta 2 minuti, ritorno col server a 500, poi server di nuovo buono e 1 minuto di attesa. Su 18 pagine provate, 8 perdono tutto il contenuto: la scheda titolo passa da 9.016px a un riquadro «Errore nel caricamento di AAPL: verifica che sia in catalogo»; così anche screener, indice, settore, settori, macro, fondo e studio. La home passa da 25.957 a 4.971px, i segnali da 4.663 a 1.110. Un minuto dopo il ritorno del server l'errore c'è ancora in tutte e 8, e in home e segnali. Stesso esito a 1440 e a 2560 in scuro. In React Query `isError` è vero anche quando `data` c'è ancora: i dati sono in memoria e non vengono mostrati.
- **Che cosa comporta:** Riprendi il telefono mentre la rete non è ancora pronta, o durante un rilascio: l'analisi del 23/12 ne contava 58 in 30 giorni, con 1-2 minuti di 503 ciascuno. Il titolo che stavi leggendo sparisce e resta un errore finché non tocchi «Riprova». Non ho misurato quante volte capiti davvero.
- **Proposta:** 1) Regola unica: l'errore a tutto riquadro si mostra solo se non c'è nessun dato. In React Query 5 è `isLoadingError`: sostituirlo a `isError` in tutti i rami elencati. In HomePage: `const mercatoGuasto = (market.isError && !m) || …`. 2) Con dati presenti e ultimo tentativo fallito (`isRefetchError`) il contenuto resta, con sopra una riga da 28px, testo 12px ambra: «Dati delle 14:46 · aggiornamento non riuscito · Riprova». Nuovo componente `components/ui/dato-fermo.tsx`, che legge `dataUpdatedAt` e `refetch`. 3) In lib/query-client.ts un `refetchInterval` predefinito: 15 s se la query è in errore 5xx o di rete, altrimenti `false`, così la pagina torna da sola. Mai sui 4xx. 4) Un test per StockDetailPage e uno per HomePage: dati in cache più un refetch fallito, il contenuto resta.
- **Correzione alla proposta (vale questa):** Direzione giusta, con due correzioni. 1) `isLoadingError` non basta nella scheda titolo: la chiave contiene il timeframe, quindi se fallisce il cambio di periodo il dato di quella chiave non esiste e la pagina sparisce lo stesso (vedi H1). 2) Il refetchInterval predefinito raggiunge solo le query che non ne hanno già uno. Usare 15 s, poi 30, poi 60, e solo per errori di rete o 5xx: sulla home sono circa 30 query. Il resto va bene. Mostrare la riga «Dati delle HH:MM» una volta per pagina, non per scheda.
- **Già noto:** no. F4 e C-09 parlano del primo caricamento fallito, non dei dati già presenti

### Fetta 2: Le altre pagine

La stessa regola su screener, settori, dettaglio settore, mercati, dettaglio indice, fondi, dettaglio fondo, macro, posizioni e Studio.

#### stati/ST1 — vedi fetta 1

### Fetta 3: Le schede

La stessa regola nelle viste dei segnali e nelle schede della home elencate nel rilievo.

#### stati/ST1 — vedi fetta 1

### Fetta 4: Il conto quando eToro non risponde

Il posto resta, con «Riprova» e l'ora dell'ultimo dato; niente scheletro a ogni tentativo; alla prima apertura lo spazio è già riservato.

#### stati/ST5 — Se eToro non risponde il conto sparisce dalla home senza una parola, e tutta la pagina salta in su di 700px

Impatto 4/5 · sforzo S · stesso difetto: prestazioni/PR2

- **Dove:** pages/HomePage.tsx:221 (`conto ? … : etoro.isLoading && riservaConto ? <ContoEtoroScheletro/> : null`); components/dashboard/ContoEtoroHero.tsx:50 (altezza 700px su telefono, 300px da lg)
- **Misura:** Con le sole API eToro a 500 e il ricordo «il conto c'è»: CLS 0,597 a 375 px e 0,148 a 1440 (la soglia buona è 0,1). Dopo l'errore non resta nessun riquadro e nessun messaggio: dal nastro si passa a «Da ieri alle…». La query riparte ogni 30 s e, senza dati, torna in isLoading: lo scheletro ricompare per circa un secondo e sparisce di nuovo. Causa: HomePage.tsx:221 più refetchInterval 30_000 in hooks/useEtoro.ts:35.
- **Che cosa comporta:** La prima cosa per cui si apre la home manca senza spiegazione, e quello che stavi per toccare si sposta di quasi una schermata.
- **Proposta:** Terzo ramo: `etoro.isLoadingError && riservaConto` rende un riquadro con la STESSA altezza dello scheletro (`ALTEZZA`, o `ALTEZZA_COMPATTA` se compresso), titolo «Conto eToro» e `QueryError message="del conto"` con «Riprova», centrato. Quando il conto era visibile e l'aggiornamento fallisce restano i valori, con la dicitura «in ritardo · ora» che esiste già.
- **Correzione alla proposta (vale questa):** Tenere il posto fisso va bene, ma la condizione `isLoadingError` da sola alternerebbe scheletro ed errore ogni 30 s. Decidere così: se non c'è il dato e `errorUpdateCount > 0`, si mostra il riquadro d'errore anche mentre riprova, con `isRetrying`; lo scheletro solo al primo tentativo. Stessa altezza nei due casi, e ALTEZZA_COMPATTA (h-14) se il conto è compresso: in h-14 QueryError non entra, serve una riga sola con «Riprova» accanto.
- **Già noto:** no. C-09 ha protetto il conto dal guasto del mercato, non dal proprio

#### stati/H2 — Con eToro guasto la home salta ogni 30 secondi: lo scheletro del conto ricompare per un secondo e sparisce

Impatto 4/5 · sforzo S

- **Dove:** pages/HomePage.tsx:221 (`etoro.isLoading && riservaConto`); hooks/useEtoro.ts:35 (refetchInterval 30 s)
- **Misura:** Con le sole API eToro a 500, a 375 px un riquadro da 700 px appare a 25 s e sparisce a 26 s, poi di nuovo a 54 e 55 s. La somma dei salti va da 0,597 a 1,79 e a 2,99 in meno di un minuto. A 1440 il riquadro è da 300 px e la somma passa da 0,148 a 0,70. Senza dati, ogni nuovo tentativo riporta la query in isLoading.
- **Che cosa comporta:** Finché il guasto dura, tutta la pagina va giù e su di quasi una schermata mentre la si legge o si sta per toccare qualcosa.
- **Proposta:** Decidere su `etoro.errorUpdateCount > 0`, non su isLoading: dopo il primo errore il riquadro d'errore resta fermo, alto quanto lo scheletro, anche mentre riprova. Test: due tentativi falliti, altezza invariata. Da fare insieme a ST5.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.
- **Già noto:** no; aggrava ST5, che descrive un solo salto

#### home/H10 — Alla prima apertura su un dispositivo il conto compare in ritardo e spinge giù tutta la pagina

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/lib/contoAtteso.ts:12-18 (senza ricordo risponde «no»); frontend/src/pages/HomePage.tsx:174 e 221; frontend/src/pages/HomePage.tsx:101-128 (scheletro)
- **Misura:** Con i tempi veri di produzione e memoria del browser vuota: spostamento del layout 0,598 su telefono e 0,167 a 1440 (soglia 0,1), causato da «Da ieri», Preferiti e «Sui tuoi titoli» spinti giù dal conto. Dalla seconda apertura 0,001-0,012. La misura reale sul telefono dell'utente (4 campioni) ha media 0,28: può essere questa la causa, ma non è dimostrato.
- **Che cosa comporta:** Chi sta già toccando un preferito o un segnale tocca un'altra cosa. Succede con un dispositivo nuovo, un altro browser o dopo la pulizia dei dati.
- **Proposta:** Rovesciare il caso senza ricordo, come fa già «Sui tuoi titoli»: return localStorage.getItem(CHIAVE) !== "0". Chi non ha il conto vede il posto chiudersi una sola volta. Aggiornare contoAtteso.test.ts. Nello stesso giro correggere DashboardSkeleton: rende i segnali sopra il battito (righe 108-109) mentre dal 1/12 l'ordine è l'inverso, e non ha nastro, conto, strisce e «Sui tuoi titoli».
- **Secondo controllo (in parte):** Riprodotto: memoria vuota e tempi di produzione danno CLS 0,598 su telefono e 0,154 a 1440 (non 0,167), con «Da ieri», Preferiti e «Sui tuoi titoli» spinti giù dal conto; alla seconda e terza apertura 0,001-0,015. Succede però una volta per dispositivo: la chiave dashboard.conto.atteso resta anche dopo l'uscita, perché dimenticaHome toglie solo le chiavi «home:». Lo scheletro in ordine sbagliato è vero: HomePage.tsx:108-109 mette i segnali sopra il battito.
- **Correzione alla proposta (vale questa):** Rovesciare il caso senza ricordo contraddice una scelta scritta in contoAtteso.ts («prima visita, CI: non si riserva niente»). Senza conto configurato il posto da 700px si chiuderebbe da solo, e il gate CLS (e2e/cls.spec.ts, tetto 0,1) parte proprio con memoria vuota. Si può fare solo dopo aver visto verde quel gate, o impostando la chiave a «0» nel seme e2e. La correzione dello scheletro si fa comunque ed è indipendente.
- **Già noto:** C-11 per lo scheletro, di nuovo vera oggi; il salto alla prima apertura è nuovo

### Fetta 5: Tornando dopo due minuti

Il riepilogo di mercato scaduto non trascina via le schede coi dati ancora buoni; la nota non caricata non si presenta vuota e non si può sovrascrivere.

#### stati/ST8 — Tornando alla home dopo più di 2 minuti sparisce tutto, anche le schede con dati ancora buoni, e lo scheletro ha un altro ordine

Impatto 3/5 · sforzo M · stesso difetto: prestazioni/PR3

- **Dove:** pages/HomePage.tsx:542 (`if (scadute.length > 0) return <DashboardSkeleton/>`), :103-128 (ordine dello scheletro), :187; lib/freschezzaHome.ts:16-24
- **Misura:** La prova: home scorsa a 9.000px, assenza di 3 minuti, ritorno coi tempi di produzione. L'altezza passa da 25.957 a 3.592px con 99 barre grigie, poi torna; con 1,5 minuti di assenza non succede. Scadono solo paniere dei mercati e conto (limite 2 minuti), ma si smonta tutto, comprese le schede col limite di 15 minuti. Sul banco dura circa 0,4 s; nei dati veri del telefono il ritorno ai dati freschi dura in media 2,6 s (n=3). Lo scheletro comincia con «SEGNALI» e un riquadro di 250px; la pagina vera comincia con nastro, conto, due strisce, «Sui tuoi titoli» e battito. Ha in fondo «FONTI DATI», che nella pagina non esiste più.
- **Che cosa comporta:** Per qualche secondo vedi una pagina diversa dalla tua, e quello che avevi aperto dentro le schede si richiude.
- **Proposta:** Tenere FA-179 ma applicarla per scheda: `CancelloFreschezza` non sostituisce più la pagina; passa l'insieme delle chiavi scadute in un contesto, e solo nastro, battito e conto mostrano il proprio scheletro. Le altre schede restano montate. DashboardSkeleton, usato solo al primo avvio, prende l'ordine vero: striscia 44px, conto (`ALTEZZA`), due righe da 36 e 44px, «SUI TUOI TITOLI», battito, «SEGNALI», poi il resto. Via «FONTI DATI». Etichette uguali alle schede: «I più mossi», «Classifica qualità».
- **Correzione alla proposta (vale questa):** Buona, ma l'elenco delle schede coperte è incompleto: fra le query critiche ci sono anche `dashboard/summary` e `dashboard/market-summary` (15 minuti). Dopo un'assenza lunga devono coprirsi anche il pannello dei segnali e le schede di mercato che le leggono. Se le schede restano montate, `refetchQueries` può restare com'è. Primo passo piccolo e separabile (S): correggere ordine ed etichette di DashboardSkeleton e togliere «FONTI DATI».
- **Già noto:** A-07 e C-11, dichiarate chiuse: lo scheletro è di nuovo diverso dalla pagina, ancora vero oggi. Lo smontaggio totale al ritorno è nuovo

#### stati/ST11 — Se la nota sul titolo non si carica appare vuota, e salvando si cancella quella vecchia

Impatto 2/5 · sforzo S

- **Dove:** components/stock/NotaTitolo.tsx:18 (`q.data?.testo ?? ""`), :34 (`disabled={q.isLoading}` e basta); hooks/useTitoloConfronti.ts:35-48 (`staleTime: Infinity`)
- **Misura:** La prova: lettura della nota a 503. Il bottone è abilitato, l'icona è quella di «nessuna nota», il riquadro si apre vuoto senza avvisi. Scrivendo «prova» e premendo «Salva» parte `PUT {"testo":"prova"}`, che sostituisce il testo intero.
- **Che cosa comporta:** Si perde un appunto scritto a mano, senza copia e senza accorgersene. È raro, ma non si recupera.
- **Proposta:** Con `q.isLoadingError` il riquadro mostra «Nota non caricata.» e «Riprova» al posto del campo, e «Salva» non c'è. Se `q.data` manca, `salva` non parte mai. Test: lettura in errore, nessun campo di testo.
- **Correzione alla proposta (vale questa):** Ok. Usare `q.data === undefined` come condizione unica, valida per caricamento ed errore, invece di isLoadingError: copre anche la rete in pausa, dove isLoading è falso e il bottone oggi sarebbe attivo. Quando il riquadro è aperto e la nota arriva dopo «Riprova», inizializzare la bozza col testo arrivato.
- **Già noto:** no. C-52 parla della bozza persa alla chiusura

## Rischi

- In React Query 5 un nuovo tentativo senza dati riporta la query a `pending`: chi decide su `isLoading` o `isError` fa lampeggiare lo scheletro a ogni tentativo. Si decide su `errorUpdateCount`.
- Un nuovo tentativo automatico su trenta richieste può appesantire un server già in difficoltà: 15, poi 30, poi 60 secondi, e mai sugli errori 4xx.

## Criteri di accettazione

- Con dati a schermo e un aggiornamento fallito nessuna pagina perde il contenuto (oggi 8 su 18): un test per ogni pagina toccata.
- Sopra il contenuto compare una riga sola per pagina: «Dati delle HH:MM · aggiornamento non riuscito · Riprova».
- Senza dati, dopo il primo errore il riquadro d'errore resta fermo anche mentre riprova; lo scheletro si vede solo al primo tentativo.
- Con eToro guasto la home non cambia altezza a ogni nuovo tentativo.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

Una, presa costruendo la fetta 4 (home/H10, conto alla prima apertura): **non** si riserva il posto
senza un ricordo. Riservarlo chiede di toccare il seme del gate UI, e succede una volta sola per
dispositivo. La scelta scritta in `contoAtteso.ts` resta.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Errore del calendario: una riga piccola «riprovare» senza pulsante sopra una griglia vuota che sembra un mese senza eventi.** QueryError con «Riprova» al posto della griglia (D-65, ancora vero). (frontend/src/pages/CalendarPage.tsx:354-358)
- **Con l'API in errore la pagina Segnali scrive «0 segnali totali» e «Confluenze attive (0) nessuna».** «—» al posto del numero e, per le confluenze, «non disponibili ora» con Riprova. F4, ancora aperta. (frontend/src/components/alert/SignalsView.tsx:165-167 e :220-224 (conf.data ?? []))
- **La stella dei preferiti rifiutata dal server torna com'era senza dire niente.** In `onError`: toast «Preferito non salvato: il server ha avuto un problema». Se la lista non si è caricata la stella appare vuota e spenta anche su un preferito: mostrarla grigia con «Preferiti non disponibili». (hooks/usePreferiti.ts:46-48 (`onError` senza toast); prova La prova: 0 toast, 0 avvisi)
- **Posizioni e Screener caricano con una rotella o con la parola «Caricamento…» in mezzo al vuoto.** CardSkeleton con le altezze vere: in Posizioni «Portafoglio eToro» e «Posizioni aperte», nello Screener 12 righe da tabella. D-46 e B-73, ancora vere. (pages/PositionsPage.tsx:227-231, pages/StocksBrowserPage.tsx:589-590, pages/PlatformHealthPage.tsx)
- **Tre volte lo stesso errore con tre «Riprova» in Classifica qualità; quattro in Operazioni dei fondi.** Se falliscono tutte le colonne, un solo messaggio a tutta larghezza con un «Riprova» che le ricarica insieme. (components/dashboard/TopPicksCard.tsx:118-122, pagina /institutionals;)
- **Due forme diverse dello stesso errore nella stessa home.** Sostituire `MarketError` con `QueryError` e passare `errore={market.error}`, così dice anche la causa. (pages/HomePage.tsx:144-165 (`MarketError`: icona e collegamento a destra, senza la causa) contro `QueryError` nelle altre schede)
- **In errore il battito parla di «spazzata live» e «paniere live».** Con `assetsQ.isError`: «Quotazioni non disponibili · Riprova» una volta sola nella scheda, non un aiuto accanto a ogni «—». (components/dashboard/MarketPulseJumbotron.tsx:185, 1231, 1241)

## Piano a fette

- [x] Fetta 1 — Il componente, la scheda titolo e la home: Con dati presenti il contenuto resta, con la riga «Dati delle HH:MM». Senza dati si decide su `errorUpdateCount > 0`: dopo il primo errore resta il riquadro d'errore, con `isRetrying`, anche mentre riprova. Il ritorno del server si vede da solo; file: `frontend/src/components/ui/dato-fermo.tsx`, `frontend/src/lib/query-client.ts`, `frontend/src/pages/StockDetailPage.tsx`, `frontend/src/pages/HomePage.tsx`; test: vitest su StockDetailPage e HomePage: dati in cache e aggiornamento fallito, il contenuto resta; nessun dato, errore e nuovo tentativo in volo, il riquadro d'errore è ancora lì; niente nuovi tentativi sui 4xx; ~260 righe
- [x] Fetta 2 — Le altre pagine: La stessa regola su screener, settori, dettaglio settore, mercati, dettaglio indice, fondi, dettaglio fondo, macro, posizioni e Studio; file: `frontend/src/pages/StocksBrowserPage.tsx`, `frontend/src/pages/SectorsOverviewPage.tsx`, `frontend/src/pages/SectorDetailPage.tsx`, `frontend/src/pages/MarketsPage.tsx`, `frontend/src/pages/MarketDetailPage.tsx`, `frontend/src/pages/InstitutionalsPage.tsx`, `frontend/src/pages/InstitutionalDetailPage.tsx`, `frontend/src/pages/MacroDetailPage.tsx`, `frontend/src/pages/PositionsPage.tsx`, `frontend/src/pages/StudioPage.tsx`; test: un test parametrico che monta ogni pagina con dati in cache e poi un errore; ~260 righe
- [x] Fetta 3 — Le schede: La stessa regola nelle viste dei segnali e nelle schede della home elencate nel rilievo; file: `frontend/src/components/alert/SignalsView.tsx`, `frontend/src/components/alert/OutcomesView.tsx`, `frontend/src/components/setups/SetupsView.tsx`, `frontend/src/components/dashboard/TopPicksCard.tsx`, `frontend/src/components/dashboard/SuiTuoiTitoliCard.tsx`, `frontend/src/components/dashboard/AnalystActionsCard.tsx`; test: vitest su SignalsView, OutcomesView e SetupsView: elenco in cache e aggiornamento fallito, le righe restano; ~200 righe
- [x] Fetta 4 — Il conto quando eToro non risponde: Il posto resta, con «Riprova» e l'ora dell'ultimo dato; niente scheletro a ogni tentativo; alla prima apertura lo spazio è già riservato; file: `frontend/src/pages/HomePage.tsx`, `frontend/src/components/dashboard/ContoEtoroHero.tsx`, `frontend/src/hooks/useEtoro.ts`, `frontend/src/lib/contoAtteso.ts`; test: vitest con errori ripetuti ogni 30 s: altezza e testo stabili; gate CLS sulla home; ~200 righe
- [x] Fetta 5 — Tornando dopo due minuti: Il riepilogo di mercato scaduto non trascina via le schede coi dati ancora buoni; la nota non caricata non si presenta vuota e non si può sovrascrivere; file: `frontend/src/pages/HomePage.tsx`, `frontend/src/lib/freschezzaHome.ts`, `frontend/src/components/stock/NotaTitolo.tsx`, `frontend/src/hooks/useTitoloConfronti.ts`; test: vitest: ritorno alla home con una sola query scaduta; nota in errore con «Salva» spento; ~200 righe
