# FA-224 — Crescita dei ricavi giusta per 46 titoli giapponesi e coreani

**Stato:** pronta, da costruire a fette · **Priorità:** P1 · **Area:** Fondamentali  
**Origine:** analisi del frontend del 30/12/2026, [scheda](../../analisi-frontend-2026-12-30.md)  
**Rilievi che chiude:** errore del server trovato durante l'analisi, fuori dai 193 rilievi del frontend

## Obiettivo

La crescita dei ricavi mostrata e usata nel punteggio di Qualità è confrontata con l'ultimo bilancio prima di essere accettata.

## Cosa NON fa

- Non cambia la formula del punteggio: cambia un dato in ingresso.
- Non tocca `revenue_growth_curr_fy`, che è il valore grezzo archiviato da `archivio_non_prezzo_service`.
- Niente etichette «ricostruito» o «corretto» sui dati.

## La misura (produzione, 30/12/2026, sola lettura)

Definizioni: base di Yahoo = `curr_fy_revenue_estimate / (1 + revenue_growth_curr_fy)`;
crescita ricavata = `curr_fy_revenue_estimate / ultimo ricavo annuale in annual - 1`.

- 977 titoli confrontabili. Per 790 la base di Yahoo coincide con l'ultimo bilancio entro il 2%.
- 46 titoli hanno la base sotto 0,8 volte il bilancio e una crescita ricavata normale. Sono tutti
  giapponesi o coreani, ADR compresi: 4901.T, 6758.T, SONY, 9432.T, 8058.T, 6594.T, 8053.T, 9983.T,
  003550.KS, 4502.T, TAK, 6367.T, 6501.T, 6098.T, 7267.T, HMC, 9984.T, 8002.T, 8031.T, 8001.T, 4063.T,
  TM, 7203.T, 4543.T, 6503.T, 7733.T, 8306.T, MUFG, 8316.T, SMFG, 7269.T, 8411.T, 005490.KS, PKX,
  6902.T, 7270.T, 9434.T, 6273.T, 6701.T, 033780.KS, 6981.T, 9433.T, KT, 6861.T, 9020.T, 066570.KS.
- Yahoo contro ricavata: 4901.T +7.678% / +7%; SONY +1.558% / +7%; 9432.T +1.228% / +7%;
  8058.T +1.136% / +18%; 7203.T +197% / +7%; 003550.KS +838% / +14%; KT +42% / -3%.
- Base bassa ma Yahoo giusto, perché i ricavi hanno un'altra definizione (ricavata assurda):
  STJ.L +17% / -97%, MNG.L, PRU.L, KKR, APO, NDAQ, CBOE, ICE, IHG.L, IVZ.
- Crescita enorme e vera, la base coincide col bilancio: USAR +2.879%, ROIV, ONDS, PURR, NBIS, LQDA,
  IONQ, 000660.KS +276%, IREN, INSM.
- 13 titoli hanno come base il bilancio dell'anno ancora prima (IG.MI, AMCR, CIEN, FDX, 0939.HK, PFG,
  SNPS, PLD, BX, MMM, DB1.DE, ISP.MI, OXY): attenzione all'anno fiscale.
- Ipotesi NON verificata: per i titoli sbagliati Yahoo usa i ricavi della sola capogruppo.

Dove nasce: `_fy_growth_from_estimate_df` legge la colonna `growth` della riga `0y` di
`revenue_estimate`; `_ricalcola_crescite` la mette in `micro.revenue_growth` senza il controllo che
`_fill_growth_fallbacks` fa con `_reconcile` sul valore degli ultimi dodici mesi.

La produzione non è leggibile dalle corse: questi numeri bastano per i test. Lo strumento MCP
`fondamentali` rende un titolo alla volta e serve per il controllo dopo il rilascio.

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

### Fetta 1: Il controllo sui ricavi

Si sostituisce il valore di Yahoo solo quando la sua base è sotto 0,8 volte l'ultimo bilancio e la crescita ricavata è fra -30% e +60%; in ogni altro caso resta Yahoo. Rendiconti e stima devono essere nella stessa valuta.

### Fetta 2: Utili per azione e schede già salvate

Lo stesso percorso serve gli utili (`eps_growth_curr_fy`): SONY segna +535% a New York e la stessa società +207% a Tokyo. Accertare se il difetto è lo stesso e applicare lo stesso criterio solo se i numeri lo reggono. Le schede già salvate si correggono alla lettura, senza aspettare i 7 giorni: `_ricalcola_crescite` passa su tutte e tre le letture dalla cache in database (`get_fundamentals_cached`, `get_fundamentals`, `hydrate_l1_from_db`). `completa_bilanci` non basta: tocca solo le schede senza ricavi, utili o valuta.

**Aggiunta alla regola (dalla revisione).** Se la base di Yahoo coincide entro il 2% col penultimo
bilancio resta Yahoo: appena chiuso l'anno la stima è ancora su di esso, e la base giusta è quella.

**Correzione alla fetta 2.** Alle letture dalla cache passa solo la correzione dei ricavi
(`_correggi_ricavi`), non tutto `_ricalcola_crescite`: un ricalcolo intero cambierebbe anche le altre
crescite delle schede già salvate.

**Gli utili restano com'erano (misura del 31/12/2026, 6758.T e SONY dallo strumento `fondamentali`).**
Il criterio dei ricavi non si trasferisce: l'ultimo utile per azione di bilancio è negativo (un anno in
perdita), quindi la crescita ricavata non ha senso, e per SONY il bilancio è in yen mentre la stima è in
dollari. Non è accertato che il +207% o il +535% siano sbagliati: nessun valore si sostituisce.

## Rischi

- Ricavare sempre la crescita dai bilanci sarebbe un errore: assicurazioni, gestori di fondi e borse definiscono i ricavi in un altro modo, e lì vale Yahoo.

## Criteri di accettazione

- SONY, 6758.T, 7203.T, TM, 9432.T e 003550.KS danno una crescita fra -20% e +40%.
- STJ.L, MNG.L, PRU.L, KKR, NDAQ e IHG.L tengono il valore di Yahoo.
- USAR, ROIV, ONDS, IONQ e 000660.KS tengono la loro crescita enorme, perché è vera.
- `npm run lint` a zero, `npm run build` e `npm run test:run` verdi, `ruff` e `pytest` verdi; il gate UI verde senza allargare le linee di base.

## Decisioni per l'utente

- **Il punteggio di Qualità di questi titoli scende.** Scelta predefinita: sì, perché oggi il pilastro Crescita premia un numero sbagliato. La PR riporta i 46 titoli misurati qui; di quanto cambia il punteggio si guarda dopo il rilascio e non è un criterio della corsa.

Unire la PR vuol dire accettarle; un commento sulla PR vuol dire cambiarle.

## Ritocchi vicini, facoltativi

Si fanno solo se una fetta sta già modificando quel file, e solo se restano nel suo tetto di righe.
Quelli non fatti restano qui: non aprono una voce.

- **Ricavi in crescita di oltre il 1500% per SONY e 6758.T fra i titoli simili.** Verificare valuta o unità alla fonte; intanto sopra il 500% mostrare «—» con la spiegazione al tocco. (frontend/src/components/stock/ConfrontiTitoloCard.tsx: «+1558,3%» e «+1557,8%»)

## Piano a fette

- [x] Fetta 1 — Il controllo sui ricavi: Si sostituisce il valore di Yahoo solo quando la sua base è sotto 0,8 volte l'ultimo bilancio e la crescita ricavata è fra -30% e +60%; in ogni altro caso resta Yahoo. Rendiconti e stima devono essere nella stessa valuta; file: `backend/app/services/stock_fundamentals_service.py`, `backend/tests/test_growth_fallbacks.py`; test: `backend/tests/test_growth_fallbacks.py`: un caso giapponese corretto, un'assicurazione lasciata a Yahoo, una crescita vera lasciata intatta, valute diverse, bilancio assente; ~120 righe
- [x] Fetta 2 — Utili per azione e schede già salvate: Lo stesso percorso serve gli utili (`eps_growth_curr_fy`): SONY segna +535% a New York e la stessa società +207% a Tokyo. Accertare se il difetto è lo stesso e applicare lo stesso criterio solo se i numeri lo reggono. Le schede già salvate si correggono alla lettura, senza aspettare i 7 giorni: `_ricalcola_crescite` passa su tutte e tre le letture dalla cache in database (`get_fundamentals_cached`, `get_fundamentals`, `hydrate_l1_from_db`). `completa_bilanci` non basta: tocca solo le schede senza ricavi, utili o valuta; file: `backend/app/services/stock_fundamentals_service.py`; test: una scheda salvata prima della correzione, letta con `hydrate_l1_from_db` e con le altre due: la crescita è quella giusta, il resto è identico campo per campo, e una seconda lettura non cambia niente; ~150 righe
