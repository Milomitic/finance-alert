# FA-202 — Studio: dopo un segnale del motore

Scheda d'origine: F10 in `docs/analisi-studio-2026-11-22.md`, FA-202 in
`docs/analisi-studio-mercati-2026-11-27.md`. Studio e piano del 2026-12-22.

## Obiettivo

Davanti a un segnale, per esempio un `trend_pullback` rialzista su ENI.MI, la domanda
naturale è: le altre volte che il motore ha detto la stessa cosa, che cosa è successo?
Oggi si risponde solo per detector, nel pannello delle prestazioni nelle Impostazioni.
Non si può restringere a un titolo o a un settore, e non si vedono i casi uno per uno.

Lo Studio guadagna il modello **«Dopo un segnale»** (`dopo_segnale`): per un titolo, un
detector e un verso mostra

1. i segnali passati **su quel titolo**, uno per uno, con l'esito a 1, 5, 21 e 63 sedute;
2. la stessa misura per **titolo, settore e tutto l'universo**, contro il controllo
   abbinato di `esiti_orizzonti`.

Ci si arriva dal modulo dello Studio e, con un clic, dalla scheda di un segnale.

## Cosa NON fa

- Non prevede e non consiglia. Non tocca Forza, Probabilità, calibrazione o soglie.
- Non dà verdetti su un titolo o un settore (vedi «Statistica e onestà»).
- Non simula: usa i segnali emessi davvero dal 15/05/2026. La storia lunga ricostruita
  è un'altra voce (vedi «Decisioni», punto 3).
- Non filtra per archiviazione né per altri campi che scrive l'utente
  (`backend/app/signals/CLAUDE.md`, «Misurare l'efficacia»).

## Dati e fonti, con le misure (produzione, 2026-12-22)

Tabella `esiti_orizzonti` (`app/services/esiti_orizzonti_service.py`): ogni alert a 1, 5,
21 e 63 sedute, con la mediana dell'universo e il controllo a cinque titoli dello stesso
giorno e della stessa fascia di volatilità. Matura a fine scansione, quindi non serve
nessun calcolo nuovo né una migrazione.

| Detector | Orizzonte | Esiti | Finestre indipendenti | Colpo sul controllo (IC 95%) |
|---|---:|---:|---:|---|
| `trend_pullback` (proprio: 63) | 1 | 2.391 | 85 | 49,2% (39–60) |
| | 5 | 2.317 | 29 | 48,0% (31–65) |
| | 21 | 2.128 | 6 | 46,7% (17–79) |
| | 63 | 1.570 | 2 | 45,4% (8–89) |
| `candle_reversal` (proprio: 5) | 1 | 2.928 | 89 | 50,0% (40–60) |
| | 5 | 2.867 | 30 | 48,9% (32–66) |

- Il catalogo ha 934 titoli senza gli ETF: circa 2,6 esiti `trend_pullback` e 3,1
  `candle_reversal` **per titolo** in sette mesi. Fra i segnali non archiviati, ENI.MI ha
  3 `trend_pullback` da settembre, NVDA 3, AAPL 2.
- **Su un titolo il campione resta piccolo per anni.** Le finestre sono blocchi di tempo:
  anche il settore, con circa 200 esiti, ne ha al massimo quante l'universo.
- **A 63 sedute il verdetto non arriverà in tempi utili, nemmeno sull'universo.** Per
  distinguere un 60% dal 50% servono circa 96 finestre, cioè 24 anni a 63 sedute, 8 a 21
  e 2 a 5. Per un 55% ne servono circa 384.

La conseguenza è nel disegno: prima i casi concreti, poi il confronto col suo intervallo,
e un verdetto solo dove il progetto lo ammette.

## Disegno

### API

`GET /api/studio/dopo_segnale?simbolo=ENI.MI&detector=trend_pullback&tono=bull`

- `detector`: uno dei nomi di `registry.DETECTORS`, altrimenti 422.
- `tono`: `bull`, `bear`, oppure assente per i due versi insieme.
- 404 se il simbolo non è un titolo del catalogo: i mercati non hanno segnali.

Risposta tipizzata, in un nuovo `app/schemas/studio.py` che riusa `OrizzonteCellOut` di
`app/schemas/platform.py`: così `genera_tipi_frontend` tiene allineato il frontend.

```
DopoSegnaleOut
  simbolo, detector, tono (None = i due versi), settore (None se manca)
  orizzonte_proprio, dal, al        # prima e ultima ancora del detector
  ambiti: [AmbitoSegnaleOut]        # titolo, settore (assente se manca), universo
    ambito: "titolo" | "settore" | "universo"
    celle: [OrizzonteCellOut]       # 1, 5, 21, 63
  casi: [CasoSegnaleOut]            # sul titolo, dal più recente, al massimo 50
    data, tono, ingresso
    esiti: { "1": {rendimento, eccesso_controllo} | None, … }
  in_attesa: int                    # segnali sul titolo senza ancora nessun esito, fra
                                    # quelli che la maturazione cerca ancora (200 giorni)
```

- `rendimento` è quello del prezzo, senza segno invertito. `eccesso_controllo` è già nel
  verso del segnale: positivo = a favore.
- Un proprietario solo per la cella: `esiti_orizzonti_service.cella`, con un parametro
  nuovo `con_verdetto: bool = True`. Titolo e settore passano `False`: la riga
  dell'orizzonte proprio resta segnata ma `verdetto` è `None`.
- Calcolo in un modulo nuovo, `app/services/studio_segnali_service.py`: una sola
  lettura per detector (indice `ix_esiti_orizzonti_detector`, oggi circa 10.000 righe
  per il più numeroso) con `stock_id` e `sector`, poi divisa in tre in memoria.
- La domanda entra in `MODELLI` di `api/studio.py`: conta come tentativo (`detector` e
  `tono` nell'impronta) e si può salvare come le altre (FA-200).

### Interfaccia

- **Modulo**: «Dopo i segnali [Trend + Pullback ▾] [rialzisti ▾] su [ENI.MI], che cosa
  è successo?» Nessun campo per l'orizzonte: si vedono tutti e quattro, quindi non c'è un
  orizzonte da scegliere dopo aver visto il risultato. Verso predefinito: «nei due versi»;
  dalla scheda di un segnale, il suo.
- **Risultato** (`RisultatoDopoSegnale.tsx`), dall'alto:
  1. la frase: «I segnali veri che il motore ha emesso dal {dal}, non una
     simulazione» (oggi da metà maggio 2026);
  2. **I casi su ENI.MI**: data, verso, ingresso e, per ogni orizzonte, rendimento e
     differenza dal controllo; «—» se non è ancora maturato. Il rendimento usa
     rosa/smeraldo, perché è la direzione di un prezzo. La differenza resta neutra: non
     lo è;
  3. **Contro cinque titoli simili**: tre righe (titolo, settore, tutti i titoli) per
     quattro orizzonti, ognuna col colpo, l'intervallo, gli esiti e le finestre. Il
     verdetto sta solo su «tutti i titoli» all'orizzonte proprio;
  4. una riga di lettura coi numeri veri: «A 63 sedute le finestre indipendenti sono 2:
     venti segnali dello stesso giorno sono un giorno di mercato»;
  5. l'avviso delle varianti di FA-200, che qui conta i detector provati sul titolo.
- **Telefono (375 px)**: ogni caso è un blocco con quattro celle in griglia, non una
  tabella che scorre di lato.
- **Scheda di un segnale**: un link «Le altre volte su ENI.MI» sotto il grafico del
  segnale, solo per i segnali del motore.
- Nessun caso: una frase sola («Nessun segnale di questo tipo su ENI.MI con un esito
  maturato dal {dal}»), più il confronto con settore e universo.

### Server MCP

`studio(modello="dopo_segnale", simbolo, detector, tono)`, in sola lettura, col docstring
che dice le stesse cautele.

## Statistica e onestà

- Verdetto solo per l'universo e solo all'orizzonte proprio: è la regola già scritta in
  `esiti_orizzonti_service` (regola B, scegliere il migliore dei quattro dopo averli
  visti). Titolo e settore descrivono.
- Benchmark: il controllo abbinato, la mediana di cinque. Mai la media.
- Ogni numero col suo campione: esiti e finestre in ogni cella, date del magazzino nella
  frase.
- I detector non più emessi (`adx_confirmation`) restano interrogabili via API per la
  storia già maturata, ma non compaiono nell'elenco del modulo.

## Rischi

- **Aspettativa**: chi apre la pagina può aspettarsi una risposta e trova «non
  concludente». Per questo i casi vengono prima, e la riga di lettura dice perché.
- **Lettura aneddotica**: tre casi positivi su tre sembrano una regola. L'intervallo e
  la frase sulle finestre stanno accanto, e sul titolo non c'è un verdetto.
- Motore: nessuna scrittura e nessun parametro. L'unica modifica a codice esistente fuori
  dallo Studio è il parametro `con_verdetto` di `cella`, che lascia `celle_per_detector`
  invariata.

## Criteri di accettazione

1. In produzione, `dopo_segnale` su `trend_pullback` nei due versi: la riga «universo»
   ha gli stessi esiti, finestre e colpi di `per_orizzonte` nel pannello delle
   prestazioni, a tutti e quattro gli orizzonti (riferimento del 22/12: 2.391, 2.317,
   2.128 e 1.570 esiti).
2. ENI.MI, `trend_pullback` rialzista: fra i casi ci sono quelli comparsi il 02/09, il
   15/10 e il 05/11/2026.
3. Un titolo senza settore non mostra la riga del settore, invece di mostrarne una a zero.
4. Nessuno scorrimento laterale a 375 px; axe senza violazioni nuove, chiaro e scuro.
5. Dalla scheda di un segnale si arriva allo studio coi suoi tre parametri.

## Decisioni per l'utente

Unire questa PR le accetta tutte. Per cambiarne una basta un commento.

1. **Farla lo stesso, sapendo che per anni descriverà e non concluderà?** Scelta: **sì**,
   in tre fette. Quando si guarda un segnale, i casi sul titolo sono la cosa più concreta
   che abbiamo, e il confronto dice già quanto poco provano.
2. **Un verdetto per settore?** Scelta: **no**. Avrebbe al massimo le finestre
   dell'universo, e undici settori sono undici occasioni di trovare rumore.
3. **Aprire una voce per la storia lunga?** Scelta: **sì, FA-208 (P3)**, da studiare a
   parte. Riapplicare i detector al passato di un titolo costa 134 ms per finestra di 500
   barre, misurati su una serie sintetica: circa 5 minuti e mezzo per 10 anni di un
   titolo. Vuole quindi un lavoro in sottofondo con una cache, e darebbe circa 120
   finestre a 21 sedute invece di 6. Due limiti da dichiarare lì: le regole sono state
   scelte guardando quella stessa storia, e i detector sui fondamentali non si possono
   ricostruire.

## Azioni per l'utente

Nessuna. La funzione si completa con le unioni.

## Piano a fette

- [x] Fetta 1 — API e calcolo: `studio_segnali_service.py`, `cella(con_verdetto)`, rotta `dopo_segnale` in `MODELLI`, `schemas/studio.py`, tipi rigenerati; file: `backend/app/services/studio_segnali_service.py`, `backend/app/services/esiti_orizzonti_service.py`, `backend/app/api/studio.py`, `backend/app/schemas/studio.py`; test: `backend/tests/test_studio_dopo_segnale.py` (parità dell'universo con `celle_per_detector`, titolo dentro settore dentro universo, filtro sul verso, verdetto solo per l'universo all'orizzonte proprio, alert archiviati contati, settore assente, casi dal più recente con gli orizzonti non maturati a `None`, tentativo registrato, 422 e 404); ~250 righe
- [ ] Fetta 2 — Pagina Studio: modello nel modulo, parametri nell'URL e negli studi salvati, `RisultatoDopoSegnale.tsx`; file: `frontend/src/lib/studio.ts`, `frontend/src/api/studio.ts`, `frontend/src/components/studio/ModuloStudio.tsx`, `frontend/src/components/studio/RisultatoDopoSegnale.tsx`, `frontend/src/pages/StudioPage.tsx`; test: `frontend/src/lib/studio.test.ts` (andata e ritorno dell'URL), `frontend/src/components/studio/RisultatoDopoSegnale.test.tsx` (verdetto solo su «tutti i titoli», differenza dal controllo senza colore di direzione, nessun caso), un test backend che confronta l'elenco dei detector del modulo con `registry.DETECTORS` meno `NON_EMESSI`; ~350 righe
- [ ] Fetta 3 — Ingressi: link nella scheda del segnale e modello nel server MCP; file: `frontend/src/components/AlertDetailDialog.tsx`, `mcp/finance_alert_mcp.py`; test: link presente coi parametri giusti per un segnale e assente per un avviso di prezzo, `mcp/test_finance_alert_mcp.py`; ~120 righe
