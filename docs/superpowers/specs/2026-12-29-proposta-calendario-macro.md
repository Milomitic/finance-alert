# FA-216 — Il calendario macro torna ad avere un futuro

Proposta dell'agente automatico (scoperta del 29/12/2026). Si approva unendo la PR.

Urgenza: oggi la pagina Calendario non ha eventi macro. La riga del backlog è P3 come tutte
le proposte; il consiglio è di trattarla da P1.

## Obiettivo

Il calendario mostra di nuovo i prossimi rilasci macro. Quando l'elenco finisce, l'app lo
dice invece di mostrare giorni vuoti che sembrano giorni tranquilli.

## Il problema, con le misure

- `calendario(giorni=45, tipo="macro")` in produzione, il 29/12/2026: **0 eventi** dal
  29/12 al 12/02. Le trimestrali invece ci sono: 5 nei soli primi 14 giorni.
- L'elenco a mano `_MACRO_EVENTS` (`backend/app/services/calendar_macros.py`) ha 0 voci
  dopo il 31/08/2026. Il file non cambia dal 07/05/2026.
- Le date FRED del passato ci sono: lo Studio, modello «evento» con `CPIAUCSL`, elenca
  19 rilasci fino al 10/12/2026. Di future, nella finestra misurata, nessuna.
- Perché FRED non dia date future **non è accertato**, ma dal codice si restringe: la
  richiesta è già giusta (da −365 a +180 giorni, `include_release_dates_with_no_data`), e
  il CPI contava 19 rilasci a novembre (`docs/analisi-studio-2026-11-22.md`) come oggi,
  con un conteggio che comprende le date future. Il rilascio del 10/12 era quindi
  probabilmente già in tabella come data futura. L'ipotesi principale è che il calendario
  2027 non sia ancora pubblicato o raccolto, non che i parametri siano sbagliati. È una
  deduzione: la fetta 3 la verifica.

Il difetto è durato almeno quattro mesi per le sole voci a mano: niente lo sorveglia.

### Causa accertata (fetta 3, 29/12/2026)

- In produzione `macro_copertura` dà tutte le serie americane ferme a dicembre 2026: l'ipotesi
  regge. La richiesta è giusta (documentazione di `fred/release/dates`) e il calendario 2027
  di FRED risponde «nessuna data» sia per il CPI sia per l'HICP: non c'è niente da correggere,
  le date entreranno da sole col giro programmato quando FRED le pubblica. Fino ad allora il
  log lo dice serie per serie.
- L'HICP dell'eurozona si fermava al 01/07/2011 per un'altra ragione: la release 178 è
  «Mexican Foreign Exchange Intervention». Quella giusta è la 251. Le date già salvate, anche
  quelle del riempimento storico di FA-204, erano messicane ed entravano nello Studio e nella
  reazione dello SPY: si cancellano quando il numero di release di una serie cambia.
- Le date della release 251 sono quelle dei dati definitivi (metà mese), non della stima
  flash: la voce si chiama ora «Eurozone HICP» e il consenso è quello del definitivo.
- La scheda di Diagnostica non cambia: mostra già l'ultima data di ogni voce, e il 2027 non è
  «mai pubblicato» ma non ancora.
- Limite noto: Nasdaq chiama «CPI» sia la stima flash sia il definitivo, e il riepilogo per
  periodo tiene il primo dei due. Oggi non si vede, perché Nasdaq non risponde dal pod
  (FA-219); il consenso di Forexfactory è quello del definitivo.
- Gli orari delle decisioni seguono l'ora legale di chi annuncia. La pastiglia macro nella
  casella del mese non è più un bottone: era un controllo dentro un controllo, e coi giorni
  delle decisioni il controllo di accessibilità sarebbe fallito.
- La storia dell'HICP riparte dalla finestra di un anno. Per riaverla dal 1990 serve
  `python -m app.scripts.backfill_date_rilascio --serie CP0000EZ19M086NEST --apply` nel pod,
  dopo il primo giro di `refresh_fred` col numero nuovo.

## Cosa NON fa

- Non calcola date con regole («primo venerdì del mese»): sarebbero date inventate.
- Non aggiunge fonti a pagamento né scraping di calendari commerciali.
- Non tocca Forza, Probabilità, calibrazione o soglie del motore.
- Non cambia il consenso macro, l'analisi delle serie né le trimestrali.

## Dati e fonti

- `macro_release_dates`, riempita da `app/scripts/refresh_fred.py` (programmato nei
  giorni feriali) per le serie curate con `fred_release_id`.
- L'elenco a mano per ciò che FRED non pubblica: banche centrali (FOMC, BCE, BoE, BoJ) e
  indagini non statunitensi.

## Disegno

- Un proprietario solo del calcolo, `backend/app/services/orizzonte_macro_service.py`.
  Per ogni voce attesa (ogni serie FRED con `fred_release_id`, ogni etichetta di
  decisione dell'elenco a mano) rende l'ultima data nota.
- `CalendarOut` guadagna `macro_copertura`: per voce, etichetta e ultima data (o nulla).
  **Non una data sola**: il massimo di tutte le voci nasconderebbe il caso in cui le
  decisioni sui tassi arrivano al 2027 e CPI, NFP e PIL sono fermi.
- Calendario: se l'intervallo mostrato va oltre l'ultima data di una o più voci, un
  avviso le nomina: «Elenco non completo: per US CPI release, US NFP e altre 3 non ci
  sono date dopo il GG/MM/AAAA (o nessuna data).»
- Diagnostica: una scheda «Calendario macro» con ogni voce e la sua ultima data;
  attenzione quando è a meno di 30 giorni.
- Lo strumento MCP `calendario` rende la risposta intera, quindi anche
  `macro_copertura`: lo stato di produzione si legge senza accedere al database.

## Statistica e onestà

Nessuna stima e nessuna domanda nuova: il contatore delle varianti non c'entra. L'avviso
dice solo fin dove arriva l'elenco. Una copertura parziale (un'origine finita, le altre
no) si vede in Diagnostica, serie per serie.

## Rischi

- Una data di banca centrale copiata male è peggio di una mancante: ogni blocco porta
  l'indirizzo della pagina ufficiale e il giorno di lettura.
- FRED potrebbe non pubblicare il futuro di alcuni rilasci: in quel caso quelle voci
  restano scoperte e la Diagnostica lo dice.
- Basso per motore e dati: nessuna migrazione.

## Criteri di accettazione

- Con una voce senza date future, il calendario mostra l'avviso e la nomina, anche se le
  altre voci sono coperte.
- La Diagnostica elenca ogni voce con la sua ultima data.
- Dopo la fetta 4, `calendario(giorni=60, tipo="macro")` rende almeno una decisione FOMC.

## Decisioni per l'utente

1. **Da dove vengono le date delle banche centrali.** Scelta predefinita: elenco a mano
   per le sole decisioni di FOMC, BCE, BoE e BoJ, copiate dalle pagine ufficiali durante
   l'esecuzione. Alternativa: nessun elenco a mano, solo FRED (perdi le decisioni sui
   tassi).
2. **Tutte le altre voci a mano** (ISM, ZEW, IFO, PMI, BoK, PBoC, SNB, CPI e PIL
   britannici, cinesi e giapponesi, Tankan, Jackson Hole). Scelta predefinita: non si
   rimettono. Alternativa: le si aggiorna a mano, sapendo che scadranno di nuovo.

3. **Soglia dell'allarme.** Scelta predefinita: 30 giorni.

## Azioni per l'utente

1. Unire la prima PR (fette 1-2) e lasciarla rilasciare. Condizione verificabile: lo
   strumento MCP `calendario` rende il campo `macro_copertura`.
2. Solo se le pagine ufficiali delle banche centrali non sono leggibili durante la fetta
   4: incollare le date nella PR. Condizione: il commento c'è.

## Piano a fette

La funzione si divide in due PR: le fette 1-2 subito, le fette 3-4 dopo il rilascio delle
prime, perché la fetta 3 legge `macro_copertura` dalla produzione.

- [x] Fetta 1 — Fin dove arriva il calendario: servizio, `macro_copertura` in
  `CalendarOut` e nello snapshot di Diagnostica, con i tipi generati; file:
  `backend/app/services/orizzonte_macro_service.py`, `backend/app/schemas/calendar.py`,
  `backend/app/schemas/platform.py`, `backend/app/api/calendar.py`,
  `backend/app/api/platform_health.py`; test: `backend/tests/test_orizzonte_macro.py`
  (una voce coperta e una no, serie senza date, database vuoto),
  `backend/tests/test_api_platform_health.py`; ~200 righe
- [x] Fetta 2 — L'avviso nel calendario e la scheda in Diagnostica; file:
  `frontend/src/pages/CalendarPage.tsx`,
  `frontend/src/components/health/CalendarioMacroCard.tsx`,
  `frontend/src/pages/PlatformHealthPage.tsx`; test: avviso con voci nominate, assente,
  nessuna data; gate axe, mobile e CLS; ~200 righe
- [x] Fetta 3 — Le date future di FRED: leggere `macro_copertura` in produzione. Se le
  serie FRED hanno di nuovo date, non c'è niente da correggere e resta solo la
  registrazione: un aggiornamento che per una serie non porta date future lo scrive nel
  log. Se sono ancora senza, accertare la causa con la documentazione FRED e correggerla;
  se FRED non le pubblica, dirlo nella scheda di Diagnostica. File:
  `backend/app/services/fred_service.py`, `backend/app/scripts/refresh_fred.py`; test:
  risposta finta con e senza date future, parametri inviati; ~120 righe
- [x] Fetta 4 — Le decisioni sui tassi 2027 e via le voci scadute; file:
  `backend/app/services/calendar_macros.py`. Le decisioni passate spariscono dal
  calendario. Le etichette di BCE, BoE e BoJ nell'elenco («ECB rate decision») non
  coincidono con quelle delle serie («ECB Deposit Facility Rate»): solo il FOMC aggancia
  il valore, e la fetta non lo cambia. Vanno riscritti su un elenco finto i test che
  oggi pretendono le voci di maggio-agosto 2026: `backend/tests/test_calendar_service.py`,
  `backend/tests/test_fomc_freshness_regression.py`,
  `backend/tests/test_api_calendar.py`; test nuovo: ogni decisione ha data feriale e
  regione; ~200 righe

## Candidate scartate

Valore da 1 a 3, costo in fette.

| Candidata | Prova | Valore | Costo | Rischio | Perché no |
|---|---|:-:|:-:|:-:|---|
| Studio sull'universo o su un settore (F14 di `docs/analisi-studio-2026-11-22.md`) | mai iniziata; nessuna misura di richiesta | 2 | 5+ | alto | moltiplica i tentativi |
| Sorveglianza generale dei campi che si svuotano (seguito di FA-214) | 0 ricavi su 4.735 righe annuali | 2 | 3-4 | medio | FA-214 ha già aggiunto una sonda sul conto economico; da riprendere se ricapita |
| Violazioni di accessibilità residue | 8 nella coda (3 nel tema scuro) | 1 | 1 | basso | è manutenzione, non una funzione |
