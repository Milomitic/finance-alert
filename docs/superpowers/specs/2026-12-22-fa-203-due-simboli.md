# FA-203 — Studio: due simboli, il rapporto e i piccoli multipli

Scheda d'origine: F11 in `docs/analisi-studio-2026-11-22.md`, FA-203 in
`docs/analisi-studio-mercati-2026-11-27.md`. Studio e piano del 2026-12-22.

## Obiettivo

Due domande che oggi lo Studio non sa fare:

1. **Il rapporto A/B.** «Dopo che l'oro è sceso del 5% **rispetto all'S&P 500** in 5
   sedute, che cosa ha fatto il rapporto nelle 21 successive?» Oggi «al netto di» (FA-197,
   parametro `netto`) tiene la **condizione sul prezzo di A** e misura solo l'**esito**
   sul rapporto (`_dopo_movimento`: `c` per la condizione, `e = esiti` per l'esito). La
   condizione sul rapporto non c'è.
2. **Piccoli multipli.** La stessa domanda su fino a 4 simboli, uno accanto all'altro,
   con la stessa scala, per vedere se la risposta è del titolo o del gruppo.

## Cosa NON fa

- Non prevede e non consiglia; non tocca Forza, Probabilità, calibrazione o soglie del
  motore (nessun file sotto `backend/app/signals/`).
- Non cambia «al netto di»: resta com'è (condizione sul prezzo, esito sul rapporto), con
  la sua spiegazione. La condizione sul rapporto è una domanda **diversa** e si sceglie.
- Nessuna ricerca automatica del «simbolo B migliore» né del gruppo di simboli: B e i
  simboli li sceglie chi guarda, e ogni scelta conta come variante.
- Nessuna migrazione: il contatore (tabella `studi_tentativi`) ha già `simbolo`,
  `modello`, `impronta`.
- Dipende da FA-202 fetta 2 (PR aperta al momento di questo piano): `/studio` entra in
  `ROTTE` (`frontend/e2e/fixtures.ts`) da lì. Le fette 2 e 4 di questo piano
  **aggiungono** le loro rotte, non toccano quella di FA-202.
- Modelli esclusi dal rapporto: `primo_passaggio` (vuole massimi e minimi, che un
  rapporto di chiusure non ha), `evento` (le date sono di A) e `cali`. Il rapporto vale
  per `dopo_movimento` e `dopo_livello` (vedi «Decisioni», punto 1).

## Dati e fonti

Esistono già, verificato su `origin/cloud`:

- `studio_service.allinea_al_netto(s, rif)`: restringe A alle date comuni con B e rende il
  rapporto `A/B` sulle stesse date; `api/studio._al_netto` lo chiama e rende 404 sotto 30
  date in comune.
- `studio_service.serie_di(db, simbolo)`: titolo del catalogo o mercato (indice, materia
  prima) dal dettaglio mercati. Un solo accesso ai dati per entrambi.
- `studio_service._dopo_movimento` e `dopo_livello` accettano `esiti`; per la condizione
  sul rapporto basta passare **la serie del rapporto come `s`** e non passare `esiti`.
- `studio_tentativi_service.registra` e `varianti` (FA-200): le varianti sono impronte
  distinte per `(simbolo, modello)` in 30 giorni.

Non misurato in questa corsa: quante finestre indipendenti dà un rapporto su coppie
tipiche (oro/S&P 500, titolo/indice). I test lavorano su serie sintetiche e non possono
misurarlo: lo si misura con lo strumento MCP `studio` (sola lettura, dati veri) dopo
l'unione della fetta 2, e il numero va nella nota della PR. `_misura` lo calcola già
(blocchi di tempo), quindi il rapporto non cambia il metodo.

## Disegno

### Rapporto (fette 1 e 2)

`GET /api/studio/dopo_movimento` e `/dopo_livello` guadagnano `su=prezzo|rapporto`
(predefinito `prezzo`, comportamento di oggi). Con `su=rapporto` serve `netto` (422
altrimenti) e il servizio gira su **`rapporto_di(s, rif)`**: una `Serie` nuova in
`studio_service` costruita da `allinea_al_netto` (date comuni, chiusure = rapporto,
massimi e minimi `None`, un proprietario solo per l'allineamento). Condizione ed esito
stanno sulla stessa serie.

- `rapporto_di` **sostituisce** la costruzione a mano del rapporto che `stagionalita`
  fa oggi in `api/studio.py`: un proprietario solo per l'allineamento. Le soglie delle 30
  sedute (`_serie`, `_al_netto`) restano nell'API e il servizio dei multipli le riusa
  chiamando le stesse funzioni, senza ricopiarle.
- La risposta porta `su: "rapporto"`, `netto` e **`dal`, `al`, `sedute_comuni`**: il primo
  e l'ultimo giorno della serie su cui si è calcolato e quante sedute sono (con `su=prezzo`
  e senza `netto` sono quelle della serie di A). `oggi` descrive il rapporto.
- **`/sensibilita` guadagna `su`** (stessa regola): sotto «dopo un movimento» la pagina
  monta `GrigliaSensibilita`, e con la condizione sul rapporto una griglia sul prezzo
  risponderebbe a un'altra domanda senza dirlo. La sua cella corrente deve coincidere col
  risultato principale (test).
- Il tentativo registra `su` **solo quando vale `rapporto`**: con `su=prezzo` l'impronta
  resta quella di oggi (altrimenti le domande già registrate contano due volte per 30
  giorni e gonfiano la probabilità mostrata). Un test pretende l'identità dell'impronta.
- Con A = B il rapporto è costante: 422 («scegli un simbolo diverso»), in rotta e nel
  modulo.
- `netto` oggi si sceglie da un menu (`RIFERIMENTI` in `frontend/src/lib/studio.ts`) ma il
  server accetta qualunque simbolo: il campo diventa «Contro» con suggerimenti dal menu e
  testo libero (maiuscolo, come `simbolo`).
- Frontend: nel modulo, accanto a «al netto di», un interruttore «Condizione su: il
  prezzo di A | il rapporto A/B» (solo se «Contro» è pieno e il modello è
  `dopo_movimento` o `dopo_livello`). `CampoSimbolo` prende l'etichetta come prop (due
  campi non possono avere lo stesso nome accessibile).
- **Con `su=rapporto` tutte le frasi che oggi nominano A vanno riscritte**, non solo una:
  `CondizioneOggi` («A ha fatto X%» diventa «il rapporto A/B ha fatto X%»), `StatoOggi`, la
  frase iniziale e l'etichetta del percorso, la pastiglia «al netto di», e `riassunto()`,
  che dà il nome agli studi salvati e recenti (oggi non cita né `netto` né `su`: due
  domande diverse avrebbero lo stesso nome). `su` entra anche nella `queryKey` di
  `Risultato` e di `GrigliaSensibilita`, altrimenti l'interruttore serve la risposta in
  cache dell'altra domanda. Test di pagina in `StudioPage.test.tsx`.
- La pagina scrive le date comuni (`dal`, `al`) accanto ai casi, e accanto al valore che
  «un +3% significa che A ha battuto B, non che A è salito»; con B qualsiasi le valute
  possono differire, e il confronto vale ciascuno nella propria valuta (lo dice la stessa
  riga).
- Gate UI: la fetta aggiunge la rotta del rapporto
  (`/studio?simbolo=AAPL&modello=dopo_movimento&netto=TSM&su=rapporto&…`) a `ROTTE`: il
  gate gira senza rete e i mercati (`^GSPC`) non hanno barre nel seme, mentre AAPL e TSM
  sono titoli del seme con 260 barre (`CATALOGO` in `seed_e2e.py`).

### Piccoli multipli (fette 3 e 4)

`GET /api/studio/multipli?simbolo=A&altri=B,C&modello=dopo_movimento&…` (`simbolo` più 1–3
`altri`, cioè 2–4 in tutto, altrimenti 422; duplicati tolti, ordine mantenuto). `simbolo`
resta il primo simbolo: la pagina, gli studi recenti e il salvataggio (`StudioSalvatoIn`
rifiuta un simbolo vuoto con 422) continuano a funzionare. Per ogni simbolo il servizio
chiama **lo stesso calcolo** del modello singolo, un proprietario solo (anche le soglie
delle 30 sedute, dalle stesse funzioni dell'API), e rende una lista di risultati più
`scala`: minimo e massimo comuni degli intervalli della media, per disegnarli sullo stesso
asse. Un simbolo senza storia non fa fallire gli altri: la sua voce porta `errore` (la
pagina lo dice, senza inventare numeri) e **non registra nessun tentativo**. Nessun
filtro su campi dell'utente.

- Ogni simbolo registra il proprio tentativo (la scheda: «ogni simbolo conta come una
  variante») con **le stesse chiavi** della rotta singola (compresi `netto`, `contesto` e
  `su` quando valgono), altrimenti la stessa domanda conterebbe due volte. La risposta
  porta anche `simboli_guardati` e il conteggio dei tentativi dell'insieme nei 30 giorni.
- Modelli ammessi: `dopo_movimento` e `dopo_livello` (vedi «Decisioni», 2): sono quelli con
  media, intervallo, quota positiva e base, cioè con una cella confrontabile. `cono` ha
  un'altra forma (percentili p5…p95, nessun intervallo né base) e resta fuori.
  Parametri e validazioni sono quelli dei modelli singoli.
- Interfaccia: parametro URL `altri` (virgole) accanto a `simbolo`; un bottone
  «Confronta con…» nel modulo aggiunge fino a tre simboli. Ogni cella ha: simbolo, casi e
  finestre indipendenti, **la media col suo intervallo** (è l'intervallo della media: la
  mediana si scrive come numero a parte, mai disegnata dentro l'intervallo, perché può
  cadere fuori), la quota positiva contro la base, il verdetto della cella come nel
  modello singolo, e una striscia sulla **scala comune**. Un caso vuoto o un campione
  sotto la soglia di `frontend/CLAUDE.md` si scrive come frazione, non come percentuale.
- **Telefono (375 px)**: celle impilate a una colonna, nessuno scorrimento laterale; la
  striscia sta dentro ogni cella.
- Colori: rosa/smeraldo per la direzione di un prezzo, mai rosso/verde (riservati ai
  guasti); la striscia è neutra, perché confrontare simboli non è una direzione.

### Server MCP (fetta 5)

`studio(modello=…, simbolo=…, contro=…, su=…)` per il rapporto, e `studio_multipli` per i
multipli, in sola lettura, col docstring che ripete le cautele. Gira dal repo locale:
i suoi test non girano in CI (`cd mcp && uv run pytest`). (Fetta 6.)

## Statistica e onestà

- **Più simboli sono più confronti.** Quattro simboli sono quattro occasioni di trovare
  un risultato «diverso dalla base» per caso. Il contatore di FA-200 conta ogni simbolo,
  e la frase dei multipli lo dice con le sue parole: «Hai guardato N simboli: il migliore
  di N è scelto dopo aver visto i numeri». Non c'è un verdetto che valga «per il
  gruppo»; ogni cella ha il suo, come nel modello singolo.
- Il rapporto di due serie ha **meno** informazione di quanto sembri: le date comuni
  tagliano la storia a quella del simbolo più corto. La pagina scrive le date comuni
  (primo e ultimo giorno) accanto al numero di casi.
- Ogni numero col suo campione: casi, finestre indipendenti (`_misura`), date.
- Descrivere, non prevedere: nessuna frase al futuro, nessun «conviene».
- Un rapporto non è un prezzo: la mossa è relativa, e un «+3%» significa che A ha
  battuto B, non che A è salito. La pagina lo scrive accanto al valore.

## Rischi

- **Confusione fra le due condizioni** (prezzo di A o rapporto). Per questo l'interruttore
  ha la frase del risultato, e il link dello studio salvato porta `su`.
- **Rumore da molti simboli.** Mitigato dal contatore e dalla frase; il tetto di 4 è
  della scheda.
- **Tempo di calcolo**: i titoli sono una lettura dal database, ma un mercato a freddo
  costa circa 3,5 s (il commento F20 in `serie_di`): quattro mercati sono fino a ~14 s alla
  prima richiesta del giorno, poi la cache (`_SERIE_MERCATI`) li rende istantanei. La
  fetta 3 misura una richiesta a quattro mercati a freddo e una a quattro titoli e scrive i
  tempi nella PR. Il rimedio, se serve, è la pagina che carica **una cella per volta**
  (una richiesta per simbolo, stessa rotta singola); mai un tetto sulle date, che
  cambierebbe il campione e romperebbe la parità con il modello singolo.
- Motore: nessuna scrittura e nessun parametro.

## Criteri di accettazione

1. `dopo_movimento` con `su=rapporto&netto=^GSPC` su un titolo: le date dei casi sono
   quelle in cui il **rapporto** ha fatto la mossa; con `su=prezzo` restano quelle di
   oggi (test su una serie sintetica dove i due insiemi differiscono).
2. `su=rapporto` senza `netto` rende 422; `su=prezzo` ha le stesse risposte di prima
   (test di non regressione sui modelli esistenti).
3. Le varianti: `su=rapporto` cambia l'impronta, `su=prezzo` la lascia identica a oggi; i
   multipli registrano un tentativo per simbolo, con le chiavi della rotta singola, e
   nessuno per un simbolo in errore.
4. `multipli` con 1 o 5 simboli rende 422; con un simbolo senza storia rende gli altri e
   la voce con `errore`; ogni voce è uguale al modello singolo dello stesso simbolo.
5. Il gate UI misura la pagina Studio **col rapporto** (fetta 2) **e coi multipli** (fetta
   5): nessuno scorrimento laterale a 375 px, CLS ≤ 0,1, axe senza violazioni nuove,
   chiaro e scuro.
6. Sotto 20 casi con base la cella scrive una frazione.
7. Con `su=rapporto` nessuna frase della pagina, nessun nome di studio salvato e nessuna
   griglia di sensibilità nomina il prezzo di A al posto del rapporto.

## Decisioni per l'utente

Unire questa PR le accetta tutte. Per cambiarne una basta un commento.

1. **Quali modelli accettano la condizione sul rapporto?** Scelta: **`dopo_movimento` e
   `dopo_livello`**. `evento` ha date di A, `primo_passaggio` vuole massimi e minimi,
   `cali` sul rapporto è una domanda a parte.
2. **Quali modelli nei multipli?** Scelta: **`dopo_movimento` e `dopo_livello`**, i due
   che hanno media, intervallo e base confrontabili su una scala sola. `cono` ha
   percentili e un'altra forma: se lo vuoi, è una fetta in più con la sua cella.
3. **Il campo «Contro» è libero o un menu?** Scelta: **libero con suggerimenti**, perché
   il server già accetta qualunque simbolo e «un titolo contro il suo settore» non sta in
   un menu di cinque indici.
4. **Tetto di simboli.** Scelta: **4**, come la scheda.

## Azioni per l'utente

Una, dopo la fetta 6: il server MCP gira dalla copia locale, quindi serve un `git pull`
nel repo principale e una sessione nuova. L'agente lo verifica da solo: lo strumento
`studio_multipli` risponde con una lista di risultati. Il resto si completa con le
unioni.

## Piano a fette

- [x] Fetta 1 — Rapporto, backend: `su=rapporto` su `dopo_movimento`, `dopo_livello` e `sensibilita`; `rapporto_di` (sostituisce la costruzione a mano in `stagionalita`); `dal`, `al`, `sedute_comuni` nella risposta; 422 senza `netto` e con A = B; `su` nell'impronta solo quando vale `rapporto`; file: `backend/app/services/studio_service.py`, `backend/app/api/studio.py`; test: `backend/tests/test_studio_rapporto.py` (condizione sul rapporto contro sul prezzo su una serie sintetica dove differiscono, 422, non regressione di `netto`, impronta identica a oggi con `su=prezzo`, cella corrente della sensibilità uguale al risultato principale, pavimento sui casi); ~200 righe
- [x] Fetta 2 — Rapporto, pagina: interruttore e campo «Contro», tutte le frasi e `riassunto()` riscritti per il rapporto, `su` nelle `queryKey` e nell'URL, date comuni a schermo, rotta del rapporto nel gate; file: `frontend/src/lib/studio.ts`, `frontend/src/api/studio.ts`, `frontend/src/components/studio/ModuloStudio.tsx`, `frontend/src/pages/StudioPage.tsx`, `frontend/src/api/tipi.verifica.ts` (rigenerato), `frontend/e2e/fixtures.ts`; test: `frontend/src/lib/studio.test.ts` (andata e ritorno dell'URL con `su`), `frontend/src/components/studio/ModuloStudio.test.tsx` (l'interruttore compare solo con «Contro» pieno e nei due modelli), `frontend/src/pages/StudioPage.test.tsx` (nessuna frase nomina il prezzo di A con `su=rapporto`), il gate UI; ~300 righe
- [x] Fetta 3 — Multipli, backend: rotta `multipli` (`simbolo` + `altri`), servizio che riusa il calcolo singolo, scala comune, un tentativo per simbolo con le chiavi della rotta singola, errore per simbolo senza tentativo; file: `backend/app/services/studio_multipli_service.py`, `backend/app/api/studio.py`, `backend/app/schemas/studio.py`, tipi rigenerati; test: `backend/tests/test_studio_multipli.py` (1 e 5 simboli, duplicati, un simbolo senza storia, tentativi e impronte identiche alla rotta singola, scala comune, parità di ogni voce col modello singolo); misura dei tempi a freddo e a caldo nella PR; ~250 righe
- [x] Fetta 4 — Multipli, URL e modulo: `altri` nell'URL e negli studi salvati, «Confronta con…» nel modulo (la query della pagina arriva con la fetta 5, insieme a chi la disegna); file: `frontend/src/lib/studio.ts`, `frontend/src/lib/studioVarianti.ts`, `frontend/src/api/studio.ts`, `frontend/src/components/studio/ModuloStudio.tsx`, `frontend/src/pages/StudioPage.tsx`; test: `frontend/src/lib/studio.test.ts` (andata e ritorno con `altri`, salvataggio con `simbolo` pieno), `frontend/src/components/studio/ModuloStudio.test.tsx`; ~250 righe
- [ ] Fetta 5 — Multipli, risultato: query della pagina e `RisultatoMultipli.tsx` (media con intervallo sulla scala comune, mediana a parte, frazione sotto 20, frase delle varianti), telefono a una colonna, rotta dei multipli nel gate; file: `frontend/src/components/studio/RisultatoMultipli.tsx`, `frontend/src/pages/StudioPage.tsx`, `frontend/e2e/fixtures.ts`; test: `frontend/src/components/studio/RisultatoMultipli.test.tsx` (frazione sotto 20, scala comune, voce con errore, frase delle varianti senza probabilità inventata), il gate UI; ~300 righe
- [ ] Fetta 6 — Ingressi: server MCP (`contro`, `su`, `studio_multipli`); file: `mcp/finance_alert_mcp.py`; test: `mcp/test_finance_alert_mcp.py` lanciato a mano; ~120 righe
