# FA-246 — Diagnostica: due viste d'accordo, e corta quando va tutto bene

**Stato:** pronta, da costruire a fette · **Priorità:** P3 · **Area:** Diagnostica  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** guscio/G11, guscio/G14, guscio/H1, guscio/G9, guscio/G13, riconciliazione/H2, guscio/G12, guscio/G10

## Obiettivo

La prima riga dice che cosa è rotto e perché; il resto si apre se serve.

## Cosa NON fa

- Non cambia le sonde né le loro soglie.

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

### Fetta 1: Un giudizio solo

La vista Motore riconosce lo stato `failing`; un job senza giri registrati scrive «non ancora dal riavvio» e il prossimo giro (le metriche stanno in memoria: nessuna tabella nuova); «In esecuzione da» conta dall'avvio.

#### guscio/G11 — Motore dice «Tutto regolare … fonti dati» mentre Piattaforma segna tre fonti in errore

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/EngineHealthPanel.tsx:81-86,157-174 (mostra i flag senza data); backend/app/api/kpi.py:31 (`compute_flags`); frontend/src/pages/DiagnosticsPage.tsx:41-46
- **Misura:** Stesso momento, due schede: Motore «Nessuna anomalia rilevata su scan, fonti dati e calibrazione», Piattaforma «Servizi degradati» con 3 fonti «In errore». Anche l'istantanea usata da Motore (scansione #816 del 28/12) contiene nasdaq/analyst e nasdaq/premarket con stato `failing`, quest'ultima con 10.960 errori. E la scansione #815 è fallita. Foto motore_desktop_light_prima e salute_desktop_light_prima.
- **Che cosa comporta:** Chi apre Motore riceve un via libera falso sulle fonti. È il tipo di risposta pulita e sbagliata che il progetto combatte.
- **Proposta:** Togliere le fonti da questa scheda, perché le giudica Piattaforma. Testo: «Scansioni e calibrazione regolari · ultima scansione 28 dic, 23:43». Se ci sono fonti in errore una seconda riga ambra: «3 fonti dati in errore: vedi Piattaforma», con link, letta da `platform-health`. Il testo del flag si corregge in `compute_flags`. Correggere anche la descrizione della scheda: «Segnali attivi, scansioni, catalogo» al posto di «Efficacia dei segnali, calibrazione, studi» (D-49).
- **Correzione alla proposta (vale questa):** Correggere prima la causa: in kpi_service.py:199 riconoscere «failing» come errore (e «unavailable» solo se si vuole segnalare una fonte non compresa nel piano), con un test che usi gli stati veri prodotti dalle metriche. Il file della funzione è services/kpi_service.py, non api/kpi.py. Fatto questo, la scheda può restare com'è aggiungendo la data dell'ultima scansione; togliere le fonti e rimandare a Piattaforma è un'alternativa, non la correzione. La descrizione della scheda va cambiata come proposto (D-49).
- **Già noto:** no; D-49 per la descrizione, ancora vera

#### guscio/G14 — Scheduler scrive «mai» per job che girano ogni giorno

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/health/SchedulerCard.tsx:124,188 (`j.last_run_at != null ? ago(…) : "mai"`)
- **Misura:** 15 job su 32 mostrano «mai · 0». Fra questi «Scan giornaliero alert», mentre nella scheda accanto la scansione #816 è «cron» delle 23:43 di ieri. I conteggi quindi non coprono tutta la storia; «2369 runs · 0 err» non dice da quando conta. Dedotto dai dati registrati: 890 esecuzioni di un job frequente indicano un conteggio di alcune ore, probabilmente dall'avvio del processo; la parte del server non l'ho letta.
- **Che cosa comporta:** Dopo ogni riavvio metà della lista sembra non aver mai funzionato, che è proprio il guasto che questa scheda dovrebbe segnalare: l'allarme vero si confonde con quello finto.
- **Proposta:** Con `last_run_at` nullo scrivere «non ancora dal riavvio» e, se c'è `next_run_time`, «prossimo: lun 23:30» (la funzione nextRunLabel esiste già; vale solo per queste righe, perché l'utente ha tolto l'orario dalle altre). In testata: «2.369 esecuzioni, 0 errori dal riavvio delle 01:10», con l'ora presa da `deploy.started_at`. Ordine: errori e mancati, poi eseguiti, poi quelli in attesa.
- **Correzione alla proposta (vale questa):** Il testo «non ancora dal riavvio» più «prossimo: …» va bene. NON usare `deploy.started_at` per l'ora: quel valore è l'istante della PRIMA lettura della pagina, non dell'avvio (backend/app/api/platform_health.py:252-254; nel banco dice 14:47 UTC con 0 secondi di attività, contro le circa 15 ore dei conteggi). Prima va corretto quello (vedi H1); fino ad allora scrivere solo «dal riavvio», senza ora.
- **Già noto:** parziale: D-53 notava che le somme non dichiarano il periodo

#### guscio/H1 — «In esecuzione da» conta dalla prima apertura di Diagnostica, non dall'avvio dell'app

Impatto 2/5 · sforzo S

- **Dove:** backend/app/api/platform_health.py:252-264; frontend/src/components/health/DataHealthCard.tsx:80-88,145-149
- **Misura:** `_deploy_health` fissa l'ora di avvio alla prima chiamata della funzione (`_boot = time.time()` se manca). La risposta registrata dal processo vivo riporta `uptime_seconds: 0` e avvio alle 14:47:17 UTC, cioè l'istante della registrazione, mentre nella stessa risposta i job a intervallo hanno 890 e 711 esecuzioni, pari a circa 14,8 ore di attività.
- **Che cosa comporta:** La scheda mostra «0m» o un tempo troppo corto e il suggerimento «Avviato …» indica un'ora falsa. Chi controlla se l'app si è riavviata da sola legge un riavvio che non c'è stato.
- **Proposta:** Salvare l'ora in una costante di modulo valutata all'import del processo (`_AVVIO = time.time()` in cima al file) e usarla in `_deploy_health`, togliendo `_boot`. Test: con `_AVVIO` spostato indietro di un'ora, la prima chiamata deve dare circa 3.600 secondi.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

### Fetta 2: Leggere su telefono

Log a tutta larghezza, nomi delle fonti tagliati al centro, nome al bottone dello studio.

#### guscio/G9 — Log su telefono: il messaggio ha 64px di larghezza e una riga diventa alta 358px

Impatto 3/5 · sforzo S

- **Dove:** frontend/src/components/health/LogStream.tsx:87-125 (ora `w-[80px]`, livello `w-[100px]`, messaggio `flex-1 break-all`, tasto copia invisibile che occupa spazio)
- **Misura:** salute_telefono_light_3 e la foto: il testo va a capo ogni 8 caratteri («[probe] n / asdaq.pre / market fa»). Misurato: 64px di larghezza, righe da 358-378px, cioè una riga e un quarto nel riquadro da 480px. Sopra ci sono otto controlli su cinque righe. Con il messaggio su un rigo suo: 301px di larghezza e righe da 116px.
- **Che cosa comporta:** Chi tocca una fonte in errore viene portato qui (da 2.173 a 8.058px) per leggere il motivo, e il motivo è illeggibile.
- **Proposta:** Sotto `sm` la riga va su due livelli: `flex-wrap`, prima ora, livello e modulo; sotto il messaggio con `basis-full order-last` e `[overflow-wrap:anywhere]` al posto di `break-all`. Il tasto copia a destra della prima riga, visibile sui dispositivi a tocco. Controlli del log sotto `sm`: a vista origine, livello e «Cerca testo»; Modulo, copia, pausa e svuota dietro «Altri comandi».
- **Correzione alla proposta (vale questa):** ok. La parte sui controlli dietro «Altri comandi» è separabile: la correzione della riga da sola risolve il problema.
- **Già noto:** parziale: D-56 per i controlli, ancora vero; la colonna da 64px no

#### guscio/G13 — Fonti dati e job: si taglia proprio la parte del nome che li distingue

Impatto 2/5 · sforzo S

- **Dove:** frontend/src/components/health/DataSourcesCard.tsx:226-254; frontend/src/components/health/SchedulerCard.tsx:173-196
- **Misura:** A 1440: 20 fonti su 24 e 18 job tagliati; a 375: 22 e 21; a 2560: 0 e 1. In «Prezzi & quote» si legge «Yahoo Finance — …», «Yahoo Finance — M…», «Yahoo Fin…». Nello Scheduler due righe diverse sono entrambe «Probe salute (set …», e una è quella con l'avviso. Il testo intero è solo in un `title`, che su telefono non si apre.
- **Che cosa comporta:** Sul PC a 1440 e sul telefono non si sa quale fonte o quale job sia la riga che si guarda: il nome cede mentre conteggi, percentuale e pastiglia del ruolo restano interi. È il contrario della regola del progetto sull'identità.
- **Proposta:** Fonti: dentro il gruppo invertire il nome («OHLCV · Yahoo», «Live Quote · Yahoo», dividendo `label` su « — »); nascondere la percentuale quando è 100%; ruolo come lettera (P, F, S) con legenda in testa alla scheda e nome completo per gli assistivi. Job: etichette corte in JOB_LABEL («Probe veloci», «Probe lente», «Cache home», «Cache titoli»); la durata solo da `xl`. Resta una riga per voce. Criterio: 0 nomi tagliati a 1440 e massimo 3 a 375.
- **Secondo controllo (in parte):** Conteggi confermati: fonti tagliate 22 su 24 a 375px, 20 a 1440, 0 a 2560; job 22, 18 e 1 su 32. La proposta però non arriva al suo criterio. Provata nel DOM (nome invertito, ruolo a una lettera, 100% tolto, etichette corte, durata tolta): restano tagliate 8 fonti e circa 10 job a 375px, 5 fonti e circa 8 job a 1440.
- **Correzione alla proposta (vale questa):** Tenere inversione del nome, percentuale nascosta al 100% ed etichette corte, ma accorciare anche le altre etichette lunghe di JOB_LABEL. Criterio realistico: nessuna coppia di righe con lo stesso testo visibile, invece di «0 tagliati». Lettere P/F/S sconsigliate perché vanno decifrate: meglio mostrare il ruolo solo quando non è quello principale. Per il nome intero su telefono serve un tocco, non un `title`.
- **Già noto:** no (le righe uniche sono del 2026-12-01)

#### riconciliazione/H2 — Diagnostica, vista Motore: il bottone che apre lo studio sulla qualità non ha nome

Impatto 1/5 · sforzo S

- **Dove:** frontend/src/components/settings/ScoreIcPanel.tsx:62-63
- **Misura:** axe segnala `button-name` (critico) su questa pagina a tutte le larghezze misurate; nel DOM il bottone contiene solo la freccia, senza testo, aria-label né title. Manca anche aria-expanded.
- **Che cosa comporta:** Si vede solo una freccia: non si capisce che cosa apre, e un lettore di schermo dice soltanto «pulsante». Il gate non lo vede perché apre /diagnostics senza la vista.
- **Proposta:** Aggiungere `aria-expanded={open}` e `aria-label={open ? "Nascondi lo studio" : "Mostra lo studio"}`, oppure scrivere «Mostra» e «Nascondi» accanto alla freccia come nelle confluenze.
- **Secondo controllo:** non ha avuto un secondo controllo; ritrovare il difetto nel codice prima di correggerlo.

### Fetta 3: Corta quando va bene

Prima i guasti col motivo, poi le parti chiuse; niente animazioni continue.

#### guscio/G12 — Diagnostica su telefono: 12,9 schermate, quasi tutte per dire che va tutto bene

Impatto 2/5 · sforzo M

- **Dove:** frontend/src/pages/PlatformHealthPage.tsx:357-421; frontend/src/components/health/DataSourcesCard.tsx:331-382,501-520,577-592; frontend/src/components/health/InfraCard.tsx:317-341
- **Misura:** Altezze a 375px: Fonti dati 2.117px, Infrastruttura 1.030, Cache 782, Titoli fermi 724, Uso delle pagine 606, Log a 8.134px dalla cima. Fuori posto ci sono 4 cose (3 fonti e un job), già nel banner; per capire il perché bisogna attraversare 16 fonti verdi e 14 componenti a posto. Le 6 tessere, la barra colorata e «16/24» ripetono lo stesso conto tre volte. «Suggerimenti (4)» ripete quattro volte «Considera l'aggiunta di una fonte alternativa», anche per il portafoglio eToro, che non può averne una.
- **Che cosa comporta:** La domanda «che cosa è rotto e perché» ha la risposta a dieci schermate di distanza.
- **Proposta:** 1) I motivi del banner diventano righe complete: nome, errore («401», «tempo scaduto dopo 8s»), da quando, e «Vedi log» che filtra. 2) Fonti dati: via le 6 tessere e i Suggerimenti, resta la barra con la legenda in una riga; gruppi con problemi aperti, gruppi sani chiusi a una riga («Prezzi & quote · 3 fonti · Operativa»). 3) Log subito dopo le Fonti. 4) Sotto `lg` ogni altra scheda è chiusa a intestazione con il suo riassunto («Scheduler · 32 job · 1 mancato»), aperta solo se ha un problema. 5) Uso delle pagine e Verifica in fondo. Resta una riga per voce, come chiesto.
- **Correzione alla proposta (vale questa):** Procedere in due passi. Primo, S: il motivo dell'errore e «Vedi log» nelle righe del banner, via i Suggerimenti e le 6 tessere. Secondo, M e facoltativo: gruppi sani e schede chiuse sotto `lg`. Per spostare i log va mantenuta la condizione di FA-106 (niente log prima dello snapshot, o torna lo scatto di pagina).
- **Già noto:** D-54 e D-55, chiuse in parte con FA-176: l'ordine e la ripetizione sono ancora veri

#### guscio/G10 — Diagnostica consuma processore di continuo per sei trattini verdi che scorrono

Impatto 2/5 · sforzo S · stesso difetto: prestazioni/PR12

- **Dove:** frontend/src/index.css:443-456 (`nastro-scorre` anima background-position); frontend/src/components/health/FlussoRilascio.tsx:89-97 (`scorre` vero anche con stato «ok»)
- **Misura:** A pagina ferma le sole animazioni infinite sono i 6 elementi `.nastro`. Processore con CPU 4x: 46% com'è, 1% fermando solo il nastro (macchina non scarica; nel riepilogo, a macchina scarica, 35%, con circa 60 ricalcoli di stile al secondo). background-position si ridisegna sul filo principale.
- **Che cosa comporta:** Lasciare aperta Diagnostica su un monitor scalda il PC per dire che un rilascio già finito è a posto. In più il movimento fa sembrare in corso ciò che è concluso.
- **Proposta:** In FlussoRilascio.tsx:90 `const scorre = da === "in_corso";`: con «ok» il tratto resta verde e fermo. Per il caso in corso animare `transform: translateX` su uno pseudo-elemento largo 24px in più dentro un contenitore `overflow-hidden`, che non fa ricalcolare lo stile. Aggiornare FlussoRilascio.test.tsx.
- **Correzione alla proposta (vale questa):** Fermarlo con stato «ok» è giusto, ma il nastro che scorre quando va tutto bene è una scelta scritta (commento in FlussoRilascio.tsx:7-10 e 87-88, commit 6a09755b): va detto all'utente che cambia aspetto. Aggiornare quei commenti. La riscrittura con `translateX` per il caso in corso si può saltare, perché dura pochi minuti. Viste: anche telefono e tablet.

## Rischi

- Nessuno oltre a quelli comuni: a ogni fetta girano layout, CLS e axe su tutte le rotte.

## Criteri di accettazione

- Le due viste danno lo stesso giudizio sulle fonti: un proprietario solo.
- Nessun job con un prossimo giro è scritto «mai».
- A 375 px il messaggio di un log è largo almeno 250 px (oggi 64) e la pagina, senza guasti, sta sotto le cinque schermate.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi, `ruff` e `pytest` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Le parti senza problemi restano chiuse.** Scelta predefinita: sì, con un riepilogo di una riga.
- **Il nastro del flusso di rilascio sta fermo quando tutto è passato** e scorre solo a rilascio in corso. Scelta predefinita: sì.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **A 2560 Diagnostica ha due margini sinistri: titolo a 313px, contenuto di Piattaforma a 522px; Motore si ferma a 1.368px a sinistra.** Togliere `mx-auto` e i due tetti dalle viste e mettere un solo `max-w-[1800px]` in DiagnosticsPage, titolo compreso. (frontend/src/pages/PlatformHealthPage.tsx:235; frontend/src/pages/SettingsPage.tsx:23)
- **Log scan su telefono: 20 righe da 115-137px, con Fasi, Stock e Segnali fuori dal bordo.** Sotto `sm` una scheda compatta per scansione (quando, stato, durata, segnali) con le fasi al tocco; mostrarne 8 e poi «Mostra altre 12». (frontend/src/components/settings/ScanLogPanel.tsx:95-107,275)
- **Le fasi delle scansioni sono colorate per hash: due fasi diverse prendono lo stesso azzurro o lo stesso rosa, e il rosa è il colore del ribasso.** Mappa fissa fase → colore, senza rose ed emerald, con una legenda sola in testa al posto delle tre pastiglie per riga. (frontend/src/components/settings/ScanLogPanel.tsx:230-247)
- **Frase tecnica da due righe a corpo 17 prima dello stato («aggiornato in tempo reale via SSE»), già detta dalla scheda e da «Live».** Toglierla nella vista incorporata e mettere «Aggiorna» e «Live» sulla riga del titolo: circa 100px in meno su telefono. (frontend/src/pages/PlatformHealthPage.tsx:242-246)
- **Toccando una fonte si salta di 5.900px fino al log senza un modo per tornare.** Accanto a «Fonte: nasdaq» aggiungere «Torna alle fonti», che ripristina lo scorrimento. (frontend/src/pages/PlatformHealthPage.tsx:112-115)
- **«Outage in corso», «Success», «Failed», «success/failed», «fallback/scheduled» nella pagina italiana (D-52, ancora vero).** «Guasto in corso», «Riuscita», «Fallita», «di riserva», «pianificata». (frontend/src/pages/PlatformHealthPage.tsx:52,59; frontend/src/components/health/ScansCard.tsx; frontend/src/components/settings/ScanLogPanel.tsx:180,189)
- **«Dati: OHLCV aggiornati al 2026-12-29 · 1 titoli»: a borsa aperta il conteggio dell'ultima data vale 1 e sembra un guasto.** Mostrare la data dell'ultima seduta completa con i suoi titoli, e «seduta di oggi in corso» a parte; data in formato italiano. (frontend/src/components/health/CacheCard.tsx:117-124)
- **Un tempo negativo in Diagnostica: «-23s fa».** Sotto zero scrivere «adesso». (Diagnostica, orari relativi (può dipendere dall'orologio fermo del banco))
- **In Diagnostica «· meno fresco …» è sotto soglia in scuro (4,05:1).** Togliere opacity-70 e lasciare text-muted-foreground. (frontend/src/components/health/CacheCard.tsx (opacity-70, 8 testi))
- **Nel log degli scan la fase «scoring» è rosa, il colore di ribasso e guasto, anche quando è andata bene.** Usare la palette CATEGORICA per le fasi e lasciare il rosso al solo stato «failed». (Motore, tabella «Log scan — performance per fase»)

## Piano a fette

- [ ] Fetta 1 — Un giudizio solo: La vista Motore riconosce lo stato `failing`; un job senza giri registrati scrive «non ancora dal riavvio» e il prossimo giro (le metriche stanno in memoria: nessuna tabella nuova); «In esecuzione da» conta dall'avvio; file: `backend/app/services/kpi_service.py`, `frontend/src/components/EngineHealthPanel.tsx`, `backend/app/api/kpi.py`, `frontend/src/pages/DiagnosticsPage.tsx`, `frontend/src/components/health/SchedulerCard.tsx`, `backend/app/api/platform_health.py`, `frontend/src/components/health/DataHealthCard.tsx`; test: pytest: fonte in errore in entrambe le viste; job con esecuzioni e senza; ~180 righe
- [ ] Fetta 2 — Leggere su telefono: Log a tutta larghezza, nomi delle fonti tagliati al centro, nome al bottone dello studio; file: `frontend/src/components/health/LogStream.tsx`, `frontend/src/components/health/DataSourcesCard.tsx`, `frontend/src/components/health/SchedulerCard.tsx`, `frontend/src/components/settings/ScoreIcPanel.tsx`; test: gate mobile sulla larghezza del messaggio; axe; ~160 righe
- [ ] Fetta 3 — Corta quando va bene: Prima i guasti col motivo, poi le parti chiuse; niente animazioni continue; file: `frontend/src/pages/PlatformHealthPage.tsx`, `frontend/src/components/health/DataSourcesCard.tsx`, `frontend/src/components/health/InfraCard.tsx`, `frontend/src/index.css`, `frontend/src/components/health/FlussoRilascio.tsx`; test: vitest: zero guasti, tre guasti; nessuna animazione infinita; ~250 righe
