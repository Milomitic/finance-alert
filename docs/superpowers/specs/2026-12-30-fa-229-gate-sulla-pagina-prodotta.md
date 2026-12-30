# FA-229 — Il gate misura la pagina prodotta: rotte mancanti, finestre aperte, limiti di lunghezza

**Stato:** pronta, da costruire a fette · **Priorità:** P2 · **Area:** Verifica  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** riconciliazione/R14

**Da fare dopo:** FA-222 unita: crea `frontend/e2e/pagina-prodotta.spec.ts`, che questa voce estende.

## Obiettivo

Un difetto come la scheda alta 2 px o la testata ferma fa arrossire il gate, invece di essere trovato a mano mesi dopo.

## Cosa NON fa

- Non alza le linee di base esistenti e non le rigenera in locale.
- Non introduce soglie che nascono rosse: prima un rapporto, poi il limite dopo due corse di CI concordi.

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

### Fetta 1: Le rotte che mancano

Cinque rotte e la vista Motore, coi dati nel seme; corretti i nomi mancanti che il gate troverebbe subito.

#### riconciliazione/R14 — I controlli automatici non vedono i punti in cui le chiusure hanno ceduto: mancano cinque pagine, le finestre e l'altezza

Impatto 3/5 · sforzo M

- **Dove:** frontend/e2e/fixtures.ts:57-95 (ROTTE); frontend/src/components/markets/OrariBorse.tsx:47 (`text-emerald-700`)
- **Misura:** In ROTTE mancano /markets, /markets/:symbol, /sectors/:name, /macro/:id, /institutionals/:slug. Su quelle pagine axe trova oggi: contrasto 3,66 su «in seduta» (3 nodi) e un'intestazione vuota in Mercati, `select` senza nome nel dettaglio fondo, intestazione vuota nel settore. Lo sbordo di R4, la lunghezza di R1 e la finestra di R3 sono passati tutti dal gate verde. /institutionals è fra le rotte ma il seme non ha nomi lunghi noti solo per CUSIP.
- **Che cosa comporta:** Le regressioni arrivano in produzione e si scoprono solo guardando il telefono.
- **Proposta:** 1) `text-emerald-800` a riga 47. 2) `aria-label="Trimestre"` al select di InstitutionalDetailPage.tsx:371 e testo `sr-only` nelle due intestazioni vuote. 3) Aggiungere le cinque rotte con i dati nel seme. 4) Nel gate mobile: apertura della finestra del segnale, un fondo con titolo «CUSIP:» dal nome lungo, 60 azioni di analisti, e un tetto d'altezza per rotta (misura di oggi dopo le correzioni più 15%). 5) Canvas del titolo entro 900px a 1440.
- **Correzione alla proposta (vale questa):** Ok per i punti 1, 2 e 3; l'etichetta del select sia «Periodo», come a schermo. Aggiungere anche /diagnostics?vista=motore, che ha un bottone senza nome (vedi H2). Punto 4: i tetti d'altezza dipendono dal seme e si misurano in CI, dopo due corse. Punto 5 solo dopo R2, altrimenti nasce rosso.
- **Già noto:** F9 e FP2 (parte sulle rotte), ancora aperti

### Fetta 2: Finestre e nomi lunghi

Finestra del segnale aperta, un fondo con titolo «CUSIP:» dal nome lungo, 60 azioni di analisti intercettate con `page.route`.

#### riconciliazione/R14 — vedi fetta 1

### Fetta 3: Lunghezza e importi tagliati

Rapporto dell'altezza per rotta a 375 px e dei numeri tagliati; il limite è la misura di CI più il 15%, dopo due corse.

#### riconciliazione/R14 — vedi fetta 1

## Rischi

- Ogni rotta in più allunga il gate: misurare i minuti prima e dopo e scriverli nella PR.

## Criteri di accettazione

- Le cinque rotte mancanti più `/diagnostics?vista=motore` sono in `ROTTE`, coi dati nel seme e un pavimento di caratteri.
- Il gate apre la finestra di un segnale e la misura a 375 px.
- Un rapporto stampa l'altezza di ogni rotta su telefono; il limite entra solo dopo due corse.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi, `ruff` e `pytest` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

Nessuna: corregge cose che oggi non funzionano come dichiarato.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Pastiglia «in seduta» sotto la soglia di contrasto: 3,66:1.** `text-emerald-800` al posto di `text-emerald-700` in chiaro. (frontend/src/components/markets/OrariBorse.tsx:47)
- **«in seduta» ha contrasto 3,66 su 4,5 richiesto in tema chiaro (tre riquadri); la pagina non è nel controllo automatico.** `text-emerald-800` in chiaro e `/markets` nelle pagine del gate. Già noto come F9, ancora presente. (frontend/src/components/markets/OrariBorse.tsx:47)

## Piano a fette

- [ ] Fetta 1 — Le rotte che mancano: Cinque rotte e la vista Motore, coi dati nel seme; corretti i nomi mancanti che il gate troverebbe subito; file: `frontend/e2e/fixtures.ts`, `backend/app/scripts/seed_e2e.py`, `frontend/src/components/markets/OrariBorse.tsx`; test: le rotte nuove passano layout, CLS e axe con linea di base zero; ~250 righe
- [ ] Fetta 2 — Finestre e nomi lunghi: Finestra del segnale aperta, un fondo con titolo «CUSIP:» dal nome lungo, 60 azioni di analisti intercettate con `page.route`; file: `frontend/e2e/fixtures.ts`, `frontend/src/components/markets/OrariBorse.tsx`; test: controllo negativo: con la larghezza fissa rimessa il test fallisce; ~200 righe
- [ ] Fetta 3 — Lunghezza e importi tagliati: Rapporto dell'altezza per rotta a 375 px e dei numeri tagliati; il limite è la misura di CI più il 15%, dopo due corse; file: `frontend/e2e/fixtures.ts`, `frontend/src/components/markets/OrariBorse.tsx`; test: il rilevatore sa fallire: una pagina finta con un numero tagliato; ~150 righe
