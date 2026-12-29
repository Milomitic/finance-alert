# FA-221 — Lo Studio su tutto il catalogo (proposta)

2026-12-29. Proposta dell'agente: si approva unendo la PR. È la voce F14 di
`docs/analisi-studio-2026-11-22.md`, mai entrata nel backlog; il suo prerequisito (il
contatore delle varianti, FA-200) è in codice.

## Obiettivo

Poter fare le domande «dopo un movimento» e «dopo un livello» su **tutti i titoli del
catalogo** (o di un settore), invece che su un titolo alla volta.

### Il problema, misurato

Quattro studi a 21 sedute su singoli titoli, letti dalla produzione il 29/12
(storia dal 2016-05-05):

| Domanda | Casi | Finestre indipendenti | Verdetto |
|---|---:|---:|---|
| AAPL dopo −10% in 5 sedute | 22 | 9 | non concludente |
| KO dopo −10% in 5 sedute | 11 | 1 | non concludente, senza intervallo |
| NVDA dopo −10% in 5 sedute | 119 | 34 | compatibile con zero |
| JPM entrato in RSI sotto 30 | 18 | 12 | non concludente |

Tre su quattro non arrivano alle 20 finestre richieste. È un campione di quattro domande
scelte a mano, non un tasso dello Studio.

Sul catalogo (circa 1.000 titoli) i casi cadono in molte più date. Il tetto resta la
lunghezza della storia: circa 127 finestre a 21 sedute, circa 42 a 63.

## Cosa NON fa

- Non prevede niente e non ordina i titoli: nessun elenco «da comprare», nessun «quali
  sono in condizione oggi».
- Non tocca il motore dei segnali, la Forza, la Probabilità o la calibrazione.
- Non ha, in questa versione, il filtro di contesto macro, «al netto di» un riferimento,
  la sensibilità a soglie vicine né il filtro per indice.
- Nessuna migrazione: il risultato sta in `fetch_cache`, come il replay di FA-208.

## Dati e fonti, con le misure

- `ohlcv_daily.date` e `ohlcv_daily.close`, un titolo alla volta; `stocks.sector` per il
  filtro. **Solo `instrument_type = "equity"`**: ETF ed ETN, leva e inversi compresi,
  non entrano né fra i casi né fra gli altri. Le stesse chiusure dello Studio sul singolo titolo (`studio_service.serie_di`),
  quindi senza dividendi.
- Condizioni: `studio_service._condizione` (movimento) e `studio_service._stato_livello`
  (livello). Un proprietario solo: titolo singolo e catalogo non possono divergere.
- Misurato il 29/12: la tabella sopra. **Non misurato**: il tempo di un calcolo sul
  catalogo. La fetta 2 lo misura su dati sintetici; la soglia in produzione è nei
  criteri di accettazione.

## Disegno

### Aggregazione per giorno

Unire i casi di tutti i titoli in un mucchio solo sarebbe sbagliato: un giorno di crollo
conterebbe centinaia di volte. Perciò **ogni giorno conta uno**.

Chi fa −10% in 5 sedute è spesso un titolo volatile o di un certo settore: confrontarlo
com'è con gli altri misurerebbe il tipo di titolo, non il movimento. Perciò da ogni
esito si toglie **la media di quel titolo** su tutte le sue finestre (la stessa base
dello studio singolo): `scarto = r − media_del_titolo`, con
`r = chiusura[t+h] / chiusura[t] − 1`. Resta la differenza di volatilità, dichiarata.

Per ogni titolo e ogni seduta `t` con esito, nella data di `t`:

- fra i **casi** se la condizione vale;
- fra gli **altri** se non vale. In «dopo un livello» il caso è solo il giorno d'ingresso,
  e chi è **già dentro** lo stato non è né caso né altro;
- sempre nel totale della data (per la base della misura 2).

Restano poche somme e conteggi per data, più i totali: la memoria non cresce col numero
dei titoli. Con un settore scelto, «altri» e base sono **quelli del settore**.

Due misure, sulle sole date che hanno almeno un caso:

1. **Contro gli altri titoli nelle stesse sedute** (porta il verdetto): per ogni data,
   scarto medio dei casi meno scarto medio degli altri. Le date con meno di 30 «altri» si
   escludono e si contano.
2. **Il rendimento** (descrive, senza verdetto): la media per data di `r` dei casi,
   accanto alla media per data di `r` di tutti i titoli su tutte le date (la base).

La prima porta il verdetto perché la seconda è confusa dal momento: i casi di «dopo un
calo» si addensano nei crolli, e un rimbalzo del mercato intero passerebbe per un effetto
della condizione.

Finestre indipendenti: `app.stats.sizing.independent_blocks` sulle date con casi.
Intervallo: `app.stats.media.mean_interval` con quel numero. Verdetto:
`studio_service.confronto` passando come base `media 0, intervallo [0, 0]` (con
l'intervallo nullo renderebbe sempre «non concludente»). Stabilità:
`studio_service.stabilita` con base a zero sulle **stesse date** della misura, quindi il
taglio fra le due metà è la loro mediana.

### Calcolo

Un processo a parte, come `replay_segnali_service` (FA-208): **un solo calcolo pesante
alla volta**, condiviso col replay, con tempo massimo e `os.nice(10)`. Il risultato va in
`fetch_cache` (`kind = "studio_catalogo"`) e vale 24 ore. La chiave sta nella colonna
`ticker`, che è di 32 caratteri: **i primi 16 dell'impronta** dei parametri (Postgres
rifiuta una chiave più lunga, SQLite no). Alla scrittura si cancellano le righe di questo
tipo scadute. Una richiesta col solo token MCP legge ma non avvia, come per
`storia_segnali`.

### API

`GET /api/studio/catalogo`: `modello` (`dopo_movimento` o `dopo_livello`), i parametri
del modello, `orizzonte` (1–63), `settore` facoltativo. Risponde con lo stato
(`pronto`, `in_preparazione`, `occupato`, `non_calcolato`, `fallito`) e, se pronto:
le due misure, `casi`, `titoli`, `titoli_con_casi`, `titoli_esclusi` (storia corta),
`date_con_casi`, `date_escluse`, `serie_interrotte`, `dal`, `al`, `calcolato_il`.

### Interfaccia e testi

Nel modulo dello Studio, per i due modelli, una scelta «Su: questo titolo / tutti i
titoli / un settore». Il risultato riusa i componenti di `frontend/src/components/studio/`.
Sopra i numeri, sempre:

> Calcolato sui titoli che il catalogo contiene oggi: mancano quasi tutti quelli usciti
> dal listino. Dopo un calo il risultato è probabilmente più favorevole di com'è andata.

e sotto il verdetto: «Ogni giorno conta uno, qualunque sia il numero di titoli nel caso.»

## Statistica e onestà

- **Campione:** ogni media porta finestre indipendenti, intervallo, date e titoli.
- **Sopravvivenza:** la distorsione più grande, dichiarata a schermo. `serie_interrotte`
  conta i casi senza esito dei soli titoli **fermi** (ultima barra più vecchia di oltre
  10 giorni rispetto all'ultima della loro borsa). Le ultime `h` sedute dei titoli vivi,
  che un esito non ce l'hanno ancora, non ci entrano.
- **Composizione:** la media del titolo è tolta, la differenza di volatilità no. Nota di
  metodo: «I titoli in questa condizione possono essere più volatili degli altri».
- **Contatore delle varianti (FA-200):** simbolo `*CATALOGO`, stesso `modello`; il
  settore entra nell'impronta, quindi provarne undici conta undici.
- **Borse diverse:** la data è la stessa, gli orari no. Dichiarato nella nota di metodo.
- **Descrivere:** tavolozza di direzione solo sui rendimenti; nessun verbo d'azione.

## Rischi

- **Carico sul nodo** (uno solo): mitigato dal processo a bassa priorità, dal posto unico
  e dalla cache. Se supera la soglia, si precalcola di notte in una voce a parte.
- **Memoria:** il processo legge un titolo alla volta e chiude la transazione fra un
  titolo e l'altro.
- **Lettura sbagliata** del risultato come regola operativa: le due frasi sopra, il
  verdetto a tre stati e il contatore.
- **Rilascio durante un calcolo:** il processo muore col pod e la richiesta successiva
  riparte. Nessuno stato a metà.

## Criteri di accettazione

1. In produzione «−10% in 5 sedute, 21 sedute, tutti i titoli» finisce in meno di 10
   minuti dall'avvio del processo (l'attesa del posto, occupabile dal replay fino a 30
   minuti, non conta) e il pod non si riavvia.
2. La stessa domanda mostra almeno 20 finestre indipendenti (AAPL da solo ne ha 9).
3. La pagina riporta la frase sulla sopravvivenza e il conteggio delle varianti.
4. Un test dimostra che mille casi nello stesso giorno valgono una data e una finestra.
5. Un test dimostra che, con un titolo solo, casi e condizione coincidono con quelli di
   `studio_service.dopo_movimento`.
6. Gate CLS, mobile (375 px) e axe verdi sulla vista nuova.

## Decisioni per l'utente

| # | Domanda | Scelta predefinita |
|---|---|---|
| 1 | Che cosa porta il verdetto? | La differenza con gli altri titoli nelle stesse sedute; il rendimento è solo descritto. |
| 2 | Come pesa un giorno con molti casi? | Uno, come ogni altro giorno. |
| 3 | Filtri sul catalogo? | Il settore. Niente indice in questa versione. |
| 4 | Quando si calcola? | A richiesta, uno alla volta, valido 24 ore. Niente precalcolo notturno. |
| 5 | Quali modelli? | «Dopo un movimento» e «dopo un livello». |
| 6 | Con un settore, chi sono «gli altri»? | Gli altri titoli dello stesso settore; nei settori piccoli molte date restano escluse, e il conteggio è a schermo. |

Nessuna azione richiesta all'utente oltre all'unione.

## Candidate scartate

Valore da 1 a 3, costo in fette.

| Candidata | Prova del problema | Valore | Costo | Rischio | Perché no |
|---|---|:-:|:-:|---|---|
| **Scelta: Studio sul catalogo** | 3 studi su 4 non concludenti | 3 | 5 | medio | — |
| Data di stacco del dividendo su posizioni e preferiti | nel codice non c'è nessun campo per la data di stacco (solo rendimento e importo) | 2 | 4 | medio: fonte da provare dal pod | nessuna misura di quanto pesi; rapporto più basso |
| Filtri salvati nello screener | nessuna | 1 | 2 | basso | bisogno non dimostrato |
| Seconda fonte per le barre giornaliere | una fonte sola (analisi del 13/11, §5.6) | 2 | 5 | alto: due basi di prezzo nei dati di produzione | rischio |

Scartate perché già fatte: stabilità nelle due metà (FA-178), acquisti degli insider e
13F nel riepilogo del mattino (`novita_titoli_service`), avvisi sulle posizioni (FA-146).

## Piano a fette

- [ ] Fetta 1 — Aggregazione per giorno: funzione pura che da serie (date, chiusure) e condizione rende le due misure e i conteggi; file: `backend/app/stats/catalogo.py`, `backend/app/services/studio_service.py` (estrazione dei casi, senza cambiare risposte); test: `backend/tests/test_studio_catalogo_calcolo.py` (molti casi in un giorno = una finestra, soglia dei 30 confronti, un titolo solo = stessi casi di oggi, un effetto costruito esce «diversa_dalla_base», chi è già dentro lo stato non è «altro»); ~250 righe
- [ ] Fetta 2 — Posto unico dei calcoli pesanti, estratto dal replay senza cambiare comportamento; file: `backend/app/services/calcolo_in_sottofondo.py`, `backend/app/services/replay_segnali_service.py`; test: `backend/tests/test_studio_storia_segnali.py` e `backend/tests/test_seed_e2e_esiti.py` (sostituiscono `_lancia`: vanno spostati sul nome nuovo), `backend/tests/test_replay_segnali.py`; ~150 righe
- [ ] Fetta 3 — Calcolo sul catalogo in sottofondo: solo azioni, un titolo alla volta, cache; file: `backend/app/services/studio_catalogo_service.py`, `backend/app/services/fetch_cache_store.py`, `backend/app/scripts/studio_catalogo.py`; test: `backend/tests/test_studio_catalogo_service.py` (ETF esclusi, chiave entro 32 caratteri, righe scadute cancellate, serie ferme contate); ~250 righe
- [ ] Fetta 4 — Rotta, schema, contatore delle varianti e tipi generati; file: `backend/app/api/studio.py`, `backend/app/schemas/studio.py`, `frontend/src/api/schema.gen.ts`, `frontend/src/api/tipi.verifica.ts`; test: `backend/tests/test_api_studio_catalogo.py` (stati, token MCP che non avvia, settore nell'impronta); ~200 righe
- [ ] Fetta 5 — Scelta «su tutti i titoli» e risultato a schermo, con le due frasi; un risultato seminato per il gate UI, come `semina_replay_segnali` (il seme ha troppo pochi titoli per calcolarlo); file: `frontend/src/pages/StudioPage.tsx`, `frontend/src/components/studio/ModuloStudio.tsx`, `frontend/src/components/studio/RisultatoCatalogo.tsx`, `backend/app/scripts/seed_e2e.py`, `frontend/e2e/fixtures.ts`; test: `frontend/src/components/studio/RisultatoCatalogo.test.tsx`, `backend/tests/test_seed_e2e_esiti.py` (la riga seminata si legge come pronta), gate UI; ~350 righe
- [ ] Fetta 6 — Strumento MCP: `studio` accetta l'ambito del catalogo e legge il risultato già calcolato; file: `mcp/finance_alert_mcp.py`; test: `mcp/test_finance_alert_mcp.py`; ~60 righe
