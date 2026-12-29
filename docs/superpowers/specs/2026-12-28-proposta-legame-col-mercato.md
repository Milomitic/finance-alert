# FA-215 — Studio: il legame col mercato (beta e correlazione nel tempo)

Proposta dell'agente, 2026-12-28. Riprende F13 di `docs/analisi-studio-2026-11-22.md`,
mai entrata nel backlog. **Si approva unendo la PR.**

## Il problema, con la prova

Lo Studio non sa dire quanto un titolo si muove col mercato, né se è cambiato.

- **«Al netto di» sottrae il riferimento uno a uno** (FA-197, rapporto fra i prezzi). Per un
  simbolo con beta β nel risultato resta circa **(β − 1) × movimento del mercato**, oltre al
  movimento proprio. Con β = 2 resta un intero movimento del mercato; con β = 3 il doppio;
  con β sotto 1 resta un'esposizione di segno opposto. La pagina non ha un numero che lo
  faccia vedere.
- **Il beta si muove.** NVDA contro `^GSPC` (strumento MCP `storico`, 60 rendimenti
  giornalieri per finestra): 29/9–22/12/2025 beta **1,86** (correlazione 0,64); 28/9–21/12/2026
  beta **3,10** (0,78). ⚠️ Il secondo numero dipende molto da poche sedute: senza il 23/11
  (NVDA +31,5%) è 2,22, senza il 20 e il 23/11 è 2,00. È un titolo solo su due finestre
  scelte: mostra che con 60 sedute il numero va letto con la sua incertezza, non quanto il
  beta cambi in generale.
- **L'app ha già due beta, nessuno con la sua storia**: «Beta (5y)» di yfinance nel
  dettaglio di ogni titolo (`MicroDataCard`) e `beta_252` contro la mediana del catalogo,
  salvato all'emissione dei segnali (`signals/contesto_emissione.py`, FA-150); un terzo, a
  252 sedute, serve al rischio delle posizioni. Nessuno dice su quale periodo è cambiato.

## Obiettivo

Una domanda nuova nello Studio, «Quanto si muove col mercato?»: beta e correlazione di un
simbolo contro un riferimento (predefinito S&P 500), l'ultima finestra accanto a tutte
quelle passate.

## Cosa NON fa

- Non prevede il beta futuro e non consiglia coperture o pesi.
- Non tocca il motore (nessun file sotto `backend/app/signals/` né `backend/app/stats/`),
  né il calcolo del rischio delle posizioni.
- Nessuna ricerca del «riferimento migliore»: lo sceglie chi guarda.
- Nessuna migrazione, nessuna fonte nuova.

## Dati e fonti

Esistono già, verificato su `origin/cloud`:

- `studio_service.serie_di(db, simbolo)`: titoli del catalogo e mercati, chiusure datate;
- `studio_service.allinea_al_netto(s, rif)`: le date comuni fra due serie;
- `rischio_posizioni_service.beta(titolo, indice, sedute)`: covarianza su varianza, con un
  minimo di 120 coppie (non copre la finestra di 60) e rendimenti calcolati sul calendario
  di ciascuna serie prima di intersecarli;
- `studio_tentativi_service.registra`: il contatore delle varianti (FA-200).

## Disegno

### Backend

`GET /api/studio/legame?simbolo=&contro=^GSPC&finestra=60|120|252` (altri valori: 422;
`contro` uguale a `simbolo`: 422; meno di una finestra di date comuni: 404).

Un servizio nuovo, `legame_service`, con **una** funzione pura per beta, correlazione ed
errore standard del beta su due elenchi di rendimenti. I rendimenti si calcolano **fra date
comuni consecutive** (`allinea_al_netto`), così un giorno di festa in una sola borsa non
sfasa le due serie. `rischio_posizioni_service.beta` usa la stessa funzione solo per il
calcolo, tenendo i suoi rendimenti e il suo minimo: i suoi numeri non cambiano (test). Il
beta del motore (`signals/`) non si tocca.

La risposta:

- `dal`, `al`, `sedute_comuni`;
- `oggi`: beta col suo errore standard, correlazione, rendimenti usati, primo e ultimo
  giorno della finestra;
- `storia`: beta e correlazione mobili, al più 600 punti;
- `finestre`: le finestre **disgiunte** precedenti a quella di oggi (quante sono e quante
  avevano un beta più basso di quello di oggi; 10°, 50° e 90° percentile **solo da 20
  finestre in su**, altrimenti nulli: a 252 sedute sono circa 9);
- `versi`: beta nelle sedute in cui il riferimento è sceso e in quelle in cui è salito,
  sull'intera storia comune, ciascuno col suo numero di sedute. Se sono meno di 120, nullo.

### Pagina

Modello «Legame col mercato» nel modulo, con «Contro» (lo stesso campo di «al netto di»)
e la finestra. In testa: beta e correlazione di oggi, con le date. Sotto: «in N delle M
finestre precedenti il beta era più basso», sempre come frazione; il grafico nel tempo; i
due versi con le sedute. Il beta si scrive con «± errore standard», e la riga avverte che
su finestre corte poche sedute estreme lo spostano molto. Il nome «beta» dice contro chi,
su quante sedute e fino a quando, per non confondersi col «Beta (5y)» del dettaglio titolo.
Una riga dice che un beta di 2 vuol dire che, nella finestra, a
un +1% del riferimento è corrisposto in media un +2% del simbolo, e che non è una
promessa. A 375 px tutto su una colonna. Il grafico è neutro: non è una direzione.

### Ingressi

Strumento MCP `studio` con `modello="legame"` e una quarta domanda pronta in
`domandePronte` (`frontend/src/lib/studio.ts`), omessa quando il simbolo è il riferimento
predefinito (`^GSPC`).

Il contatore delle varianti ha una frase propria (come `fraseVariantiSegnali` di FA-202):
qui non c'è una base né un test, quindi nessuna probabilità di falso positivo.

## Statistica e onestà

- Ogni numero col suo campione: rendimenti, finestre, date.
- Il confronto col passato usa finestre disgiunte: quelle mobili si sovrappongono e
  gonfierebbero il conteggio.
- La correlazione bassa rende il beta poco informativo: si mostrano sempre insieme.
- Borse in fusi diversi (un titolo di Tokyo contro l'S&P 500) abbassano la correlazione
  del giorno: la pagina lo scrive quando il simbolo non quota negli Stati Uniti.
- Titolo e riferimento in valute diverse: ciascuno nella propria; la riga lo dice.
- Ogni combinazione (riferimento, finestra) è una variante registrata.

## Rischi

- **Confusione con «al netto di»**: sono due cose diverse; la pagina non cambia la prima.
- **Conflitti** con FA-203 e FA-204, che toccano `api/studio.py`, il modulo e la pagina:
  si comincia dopo che sono unite.
- Motore: nessuna scrittura e nessun parametro.

## Criteri di accettazione

1. Su una serie sintetica con beta noto (rendimenti = 2 × mercato) il beta è 2 e la
   correlazione 1; con due metà a beta diverso, `oggi` e le finestre passate differiscono.
2. Le finestre passate sono disgiunte e non includono quella di oggi (test sul conteggio).
3. Su serie senza buchi il beta a 252 sedute coincide con `rischio_posizioni_service.beta`;
   con un giorno mancante in una sola serie i rendimenti restano appaiati; i numeri del
   rischio posizioni non cambiano.
4. 422 per finestra non ammessa e per riferimento uguale al simbolo; 404 senza storia.
5. Il gate UI misura la pagina col modello nuovo (con `contro=TSM`: il gate è senza rete e
   il seme non ha barre per i mercati; con un pavimento di caratteri sopra il modulo vuoto): nessuno scorrimento laterale a 375 px,
   CLS ≤ 0,1, axe senza violazioni nuove, chiaro e scuro.

## Decisioni per l'utente

Unire questa PR le accetta tutte. Per cambiarne una basta un commento.

1. **Dove sta?** Scelta: **un modello dello Studio** (URL, studi salvati e contatore ci
   sono già), non una scheda nel dettaglio titolo.
2. **Riferimento predefinito.** Scelta: **S&P 500** per tutti, modificabile.
3. **Finestre.** Scelta: **60, 120 e 252 sedute**, predefinita 60.
4. **Beta nei due versi.** Scelta: **sì**, con le sedute.

## Candidate scartate

Valore da 1 a 3, costo in fette.

| Candidata | Prova | Valore | Costo | Rischio | Perché no |
|---|---|:-:|:-:|---|---|
| Studio sull'universo o su un settore (F14) | mai iniziata | 2 | 4+ | medio | moltiplica i tentativi; serve un job, e FA-208 copre già i detector |
| Assistente nell'app (`docs/analisi-evolutiva-2026-11-13.md` §5.4) | mai iniziato | 2 | 3 | medio | richiede un'API a consumo: è una spesa, la decide l'utente |
| Piani mancanti (`esiti_piani`: `squeeze_expansion` 1.243 su 2.020 alert senza piano, `adx_confirmation` 695 su 815) | misura del 28/12 | 2 | ? | alto | tocca il motore: prima serve capire se è voluto, con uno studio |
| «Studia» dalla pagina Posizioni | lo Studio si apre da titolo, mercato e segnale, non da lì | 1 | 1 | basso | piccolo: è un lavoro da pacchetto di manutenzione |

## Piano a fette

- [x] Fetta 1 — Calcolo e rotta: `legame_service`, `GET /api/studio/legame`, finestre disgiunte, i due versi, `legame` in `MODELLI` e tentativo registrato; file: `backend/app/services/legame_service.py`, `backend/app/services/rischio_posizioni_service.py`, `backend/app/api/studio.py`; test: `backend/tests/test_studio_legame.py` (beta noto, disgiunte, buco di calendario, parità col rischio posizioni, 422 e 404, percentili nulli sotto 20) e l'aggiornamento di `backend/tests/test_studio_tentativi_salvati.py` (insieme dei modelli, secondo simbolo nella fixture); ~220 righe
- [x] Fetta 2 — Pagina: modello nel modulo e nell'URL, risultato col grafico, frase delle varianti, rotta nel gate; file: `frontend/src/lib/studio.ts`, `frontend/src/lib/studioVarianti.ts`, `frontend/src/api/studio.ts`, `frontend/src/components/studio/Varianti.tsx`, `frontend/src/components/studio/ModuloStudio.tsx`, `frontend/src/components/studio/RisultatoLegame.tsx`, `frontend/src/pages/StudioPage.tsx`, `frontend/e2e/fixtures.ts`; test: `frontend/src/components/studio/RisultatoLegame.test.tsx`, `frontend/src/lib/studio.test.ts`, il gate UI; ~320 righe
- [x] Fetta 3 — Ingressi: strumento MCP e domanda pronta; file: `mcp/finance_alert_mcp.py`, `frontend/src/lib/studio.ts`; test: `mcp/test_finance_alert_mcp.py` a mano, `frontend/src/lib/studio.test.ts`; ~60 righe
