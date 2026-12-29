# FA-219 — Il consenso da Nasdaq non risponde dal pod

## Obiettivo

Quando Nasdaq non risponde si vede, con il motivo, e il riempimento si ferma invece di
andare avanti a vuoto.

## Cosa NON fa

- Non cambia fonte, non aggiunge proxy e non aggira un blocco.
- Non cambia che cosa si archivia né come si assegna il consenso.
- Non stabilisce la causa: serve leggerla in produzione dopo questa modifica.

## Dati e fonti, con le misure

- 29/12, in produzione (riga FA-219 del backlog): `backfill_consenso_macro --dal 2023-01-01`,
  51 giorni mancanti su 51, zero rilasci, circa 20 s l'uno; una richiesta singola dal pod
  finisce in `ReadTimeout`.
- `backend/CLAUDE.md` («Calendario macro e consenso») riporta circa 5 s a richiesta dal pod,
  e il riempimento di ottobre aveva scritto righe. Quindi l'ipotesi «Nasdaq non ha mai
  servito gli indirizzi cloud» non regge da sola: qualcosa è cambiato, o il guasto va e viene.
  È una deduzione, non una misura.
- Nel codice l'eccezione di ogni giorno è catturata in `archivia_nasdaq`
  (`backend/app/services/macro_consenso_service.py`) e il suo testo si perde. Il job dice
  quanti giorni mancano, non perché. La fonte non compare in Diagnostica.

## Disegno

- Il job del consenso registra in `data_source_metrics` un esito per giro, come fonte
  `nasdaq`, operazione `calendar`, presente in `source_catalog` e fra le fonti «Macro»
  della Diagnostica. Non lo fa il riempimento: è un processo a parte e riscriverebbe il
  file dei contatori dell'app coi soli suoi; i suoi fallimenti stanno nel suo log.
- `archivia_nasdaq` scrive nel log il tipo e il testo dell'errore. In Diagnostica il motivo
  è nel log e nel suggerimento della riga (al passaggio del mouse).
- `backfill_consenso_macro` si ferma dopo 10 giorni mancanti di fila e lo dice.

## Statistica e onestà

Nessuna stima: il contatore delle varianti non c'entra.

## Rischi

- Se il guasto continua, Diagnostica passa a «Servizi degradati» per questa fonte, con
  l'eventuale avviso di salute. È voluto: oggi è rotta e tace. Se invece di non rispondere
  Nasdaq rispondesse 403, la fonte risulterebbe «Non disponibile» (la regola dei limiti di
  piano), senza banner né avviso.

## Criteri di accettazione

- Una richiesta fallita compare in Diagnostica con il tipo dell'errore.
- Il riempimento contro una fonte muta termina dopo 10 giorni, con un messaggio.

## Decisioni per l'utente

1. **Mostrare la fonte in Diagnostica**, al prezzo dello stato «degradato» finché non
   risponde. Scelta predefinita: sì. Alternativa: solo il log.

## Azioni per l'utente

1. Dopo il rilascio, guardare in Diagnostica la fonte «Nasdaq — Calendario economico» dopo
   un giro del job (ogni sei ore) e riportare il motivo del fallimento. Condizione: la riga
   FA-219 del backlog porta il motivo. Da lì si decide la correzione.

## Piano a fette

- [x] Fetta 1 — Il guasto si vede: motivo in Diagnostica e nel log, riempimento che si
  ferma; file: `backend/app/scheduler/jobs/archivia_consenso_macro.py`,
  `backend/app/services/source_catalog.py`,
  `frontend/src/components/health/DataSourcesCard.tsx`,
  `backend/app/services/macro_consenso_service.py`,
  `backend/app/scripts/backfill_consenso_macro.py`; test:
  `backend/tests/test_macro_consenso_nasdaq.py` (successo e fallimento registrati, motivo
  nel log, arresto dopo 10 di fila, un giorno buono azzera il conto); ~60 righe
