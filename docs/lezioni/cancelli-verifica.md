# Lezioni — Cancelli di verifica: storia completa

> **Storia, non regole operative.** Qui sono spostate parola per parola le
> sezioni che il `CLAUDE.md` della radice conteneva fino al 2026-12-21, prima
> della divisione per area. Il file **non si carica in automatico**.
> Le regole condensate stanno in: backend/app/scripts/CLAUDE.md, frontend/e2e/CLAUDE.md, charts/CLAUDE.md, frontend/CLAUDE.md; rimandano qui per titolo
> di sezione. Si legge quando serve il perche' per intero: misure, incidenti,
> controprove. **Dove questa storia e un file condensato divergono, vale il file
> condensato**: i dati superati sono corretti la', non qui.
> Mappa sezione per sezione: `docs/lezioni/MAPPA.md`.

---

## I presidi di verifica: che cosa c'e', e che cosa NON prova (2026-09-12)

Il divario piu' grande di questo progetto non e' fra codice scritto e codice
corretto — quello e' gia' presidiato bene. E' fra **codice corretto e codice che
ha effettivamente girato**, e ne esistono quattro istanze documentate: l'unit
k3s, il `_RANGE_PERIODS` morto, il livello `apt` inerte 24 giorni, e otto
traboccamenti mobile invisibili a 590 test verdi. Otto presidi li chiudono.
Ognuno ha un limite, e i limiti contano quanto i presidi.

| Presidio | Dove | Che cosa intercetta | Che cosa NON vede |
|---|---|---|---|
| Gate UI (Playwright) | `ui-gate`, su push | Traboccamento a 375/768/1440, a11y con stili veri, focus, bersagli tattili | **Un solo motore (chromium)**: un difetto solo-WebKit passa |
| Provenienza immagine | `image`, su push | Il livello patch non e' girato | Niente, se il file non c'e': dice NON SO |
| Notturno trivy | `nightly.yml` | CVE sull'immagine DISPIEGATA | Solo una volta al giorno |
| Codice mai eseguito | `backend`, su push | Funzioni nuove che nessun test chiama | Righe eseguite ma non verificate |
| Censimento istogrammi | `backend`, su push | Una serie nuova con un tetto non scelto | Se il tetto e' scelto male ma dichiarato |
| Mutazione | `nightly.yml` | Righe eseguite la cui correttezza nessuno verifica | Dodici moduli su ~200; e l'operatore numerico INCREMENTA soltanto |
| Parita' immagine | CronJob nel cluster | Il pod non esegue il tag desiderato, da oltre 20 min | Nulla prima dei 20 min (finestra GitOps). ⚠️ Ha letto il pod SBAGLIATO per sette ore — vedi sotto |
| Deriva del nodo | script a mano | Configurazione dichiarata e mai eseguita | Gira solo quando lo si lancia |
| **Drill di ripristino** | CronJob nel cluster, lunedi' 04:00 | Che il backup si RILEGGA: schema, privilegi, conteggi contro il vivo, e la FRESCHEZZA del dato | Si salta da solo se il nodo ha meno di 3Gi liberi — e allora non verifica niente |

### ⚠️ Il presidio di parita' leggeva il pod sbagliato, e allarmava sempre (2026-09-13)

La quinta istanza di «una risposta pulita e falsa da uno strumento guasto», ed
e' la piu' istruttiva perche' il presidio funzionava da mesi e si e' rotto senza
che nessuno toccasse il suo codice.

Il CronJob leggeva
`kubectl get pod -l app.kubernetes.io/name=finance-alert -o jsonpath='{.items[0]...}'`.
**Quell'etichetta ce l'ha OGNI pod del chart**, compresi i Job che il chart
stesso crea: il drill di ripristino e i pod della sonda medesima. `.items[0]`
prende il primo in ordine ALFABETICO, e `drill-...` viene prima di
`finance-alert-...` perche' d < f.

Bastato eseguire un drill a mano. Il suo pod e' rimasto `Completed`, la sonda
ha letto la SUA immagine (`alpine/k8s:1.31.3`), e per sette ore ha ripetuto
ogni quindici minuti «il pod NON esegue l'immagine desiderata da 409 min» —
409 minuti essendo l'eta' del pod del DRILL. L'applicazione era sana e in pari
per tutto il tempo.

⚠️ **Il danno peggiore non e' l'avviso sbagliato.** Sono due cose:

1. Un allarme che suona sempre insegna a ignorarlo — la stessa fatica da
   allarme per cui la soglia della pastiglia «in ritardo» e' passata da 1 a 4
   giorni.
2. **ArgoCD riportava `Degraded` in permanenza**, perche' un Job fallito rende
   degradata l'intera Application. Cioe' il presidio aveva reso cieco il
   cruscotto che serve a vedere i degradi VERI.

**La regola: un pod di StatefulSet si NOMINA, non si cerca.** `<sts>-<ordinale>`
e' garantito dalla specifica, nessun Job puo' chiamarsi cosi', e non e' una
ricerca ma un indirizzo. Dove un selettore serve davvero, deve fallire se
trova piu' di una corrispondenza invece di prendere la prima.

E accanto: una lettura VUOTA non e' «uguale a niente». Senza una guardia
esplicita, due stringhe vuote si confrontano uguali e la sonda dichiara
«parita' OK» mentre il pod non esiste — lo stesso difetto con il segno
invertito.

**Verificato sul cluster vivo prima di spedire la correzione**, che e' la parte
che chiude il cerchio: col comando nuovo desiderato == in esecuzione == il
commit spinto e pronto true, cioe' «parita' OK». La prova che il guasto
riportato non esisteva.

### Il backup era sorvegliato in quattro modi e non era verificato (2026-09-13)

Backup base giornaliero su object storage OCI, WAL continuo, retention 30d,
piu' gli allarmi `PostgresBackupStale` e `PostgresBackupFailing`. Quattro
presidi, tutti sul CATALOGO: che il backup parta, finisca, sia recente.

⚠️ **Nessuno dei quattro puo' dire se i dati dentro si rileggono.** Un backup
che completa ogni notte e ripristina un database corrotto li soddisfa tutti,
per sempre. E il runbook — che la procedura ce l'ha, provata a mano una volta a
luglio — chiudeva con «re-run the drill ... periodically otherwise»: **una
cadenza che dipende da chi se la ricorda non e' una cadenza.**

Il drill ora gira da solo. Quattro cose che non sono dettagli:

1. **Il cluster di prova NON archivia** — nessun blocco `plugins`. Uno che
   eredita la configurazione di Barman scrive WAL nella STESSA destinazione
   della produzione: il drill corromperebbe il backup che esiste per
   verificare. ⚠️ La garanzia e' un blocco ASSENTE, cioe' la forma che una
   modifica distratta reintroduce senza accorgersene.
2. **Il drill non deve causare il guasto da cui protegge.** Nodo singolo, disco
   all'86%, ogni PVC `local-path` e' una directory li' sopra. Sotto soglia si
   SALTA dichiarandolo: un drill saltato e visibile batte un nodo pieno.
3. **La pulizia sta in un `trap`**, non in coda: un fallimento a meta'
   lascerebbe il PVC e il guasto diventerebbe progressivo.
4. **La freschezza e' la verifica che i quattro presidi non potevano fare** —
   `max(ohlcv_daily.date)` entro N giorni. Una pipeline puo' riuscire per mesi
   archiviando sempre lo stesso dato fermo, e da fuori e' identica a una che
   funziona.

⚠️ E i conteggi si confrontano con la produzione VIVA, non con soglie scritte a
mano: una soglia fissa invecchia, e poi o non protegge piu' o fa arrossare
qualcosa che nessuno ha rotto.

**Prima esecuzione automatica: 2026-09-13, passata** — 29 tabelle, `fa_app`
non-superuser, ultima barra a 2 giorni, 2.479.695 righe su 2.479.695, teardown
pulito.

⚠️ Nota di metodo, ed e' la terza istanza in questa sessione. Prima di scrivere
gli allarmi ho verificato che le metriche esistessero, e la sonda ha risposto
che mancavano TUTTE E QUATTRO — compresa una che un allarme esistente gia'
usa. Era rotta la sonda: **`wget` non esiste nel container di Prometheus**.
Interrogando dal proxy dell'API ci sono tutte. Una risposta pulita e falsa da
uno strumento guasto e' il difetto piu' ricorrente di questo progetto: prima di
credere a un «non c'e'», verificare che lo strumento sappia dire «c'e'».

### ⚠️ Una linea di base va generata DOVE viene applicata

Costato due giri di CI, su due presidi diversi, per la stessa ragione.

`dead_code_baseline.json` generata su Windows dichiarava sei funzioni in meno
delle morte in CI — `spa_fallback` perche' senza `frontend/dist` il fallback SPA
non viene montato, le altre per configurazione locale che accende rami spenti in
CI. `a11y_baseline.json` aveva lo stesso problema al contrario: `/calendar` in
locale ha dati veri e rende un elemento interattivo in meno.

In entrambi i casi la baseline locale e' piu' STRETTA, quindi fa arrossare la CI
su codice che nessuno ha toccato. **Rigenerarle dai risultati di CI**, e
aspettarsi che in locale qualche voce appaia come «ora coperta»: e' una nota,
non un errore. Entrambi i file lo dicono in un campo `_ambiente`.

### ⚠️ Un cancello che nasce rosso viene spento

Regola che `eslint.hooks.config.js` si era gia' data e che vale per tutti:
**una regola entra nel cancello solo DOPO essere stata misurata a zero**,
altrimenti un rosso non distingue «hai rotto qualcosa adesso» da «esiste un
arretrato». Dove l'arretrato e' reale si congela una linea di base e si
sorveglia il DELTA — a11y 103 violazioni su 10 rotte, codice morto 351 funzioni
su 1.366 — con un test separato che impedisce di svuotare il file per far
passare la CI. Entrambi i numeri sono a schermo nella scheda «Verifica» del
cruscotto: un arretrato che nessuno vede non cala mai.

### ⚠️ Il pavimento di contenuto, di nuovo, e stavolta ha salvato tutto

Il gate UI asserisce che ogni rotta abbia reso un minimo di caratteri PRIMA di
misurarne il layout. Al primo passaggio in CI ogni rotta rendeva **0 caratteri**
— senza sessione valida `ProtectedRoute` rimanda al login — e senza quel
pavimento le dieci asserzioni sul traboccamento sarebbero passate misurando il
nulla. Il gate avrebbe riportato verde per sempre.

Corollario che e' costato un giro in piu': il messaggio diceva il SINTOMO («la
pagina e' vuota»), non la causa. La fixture interroga ora un endpoint PROTETTO
prima di ogni test, e al primo tentativo ha stampato `401 {"detail":"User not
found"}` — il token era firmato ma l'utente non esisteva, perche' in CI il
database nasce da `create_all`. **Un messaggio d'errore che nomina la causa vale
quanto il controllo che lo produce.**

### Il seme e' parte del cancello, non un accessorio

`app.scripts.seed_e2e` semina 12 titoli, 36 segnali, 2.232 barre e l'utente
admin, deterministici e senza rete. I NOMI SONO LUNGHI e le valute non tutte USD
di proposito: sono l'input avversariale, e seminare «Acme Inc» renderebbe il
gate cieco proprio alla compressione dell'identita' che questo progetto ha gia'
sbagliato (audit §4.6, FA-040).

⚠️ E il seme rende il gate RIPETIBILE, che e' l'altra meta'. `/calendar`
sbordava di 19px in CI e non in locale, perche' in locale il calendario aveva
dati e la striscia filtri si disponeva diversamente. Una misura che dipende da
cosa c'e' nel database non e' una misura.

### ⚠️ `flex-wrap` va messo a OGNI livello che puo' diventare una riga lunga

Terza istanza in un giorno — /stocks, /calendar, e i gruppi annidati di
/calendar. Il wrap manda a capo gli ELEMENTI; non spezza un elemento che da solo
supera la riga. Su /calendar `max-w-full` sul contenitore esterno ha portato lo
sbordo da 19px a 14px e non l'ha chiuso: mancava sui due gruppi interni.

### Mutazione: perche' un motore fatto in casa

`mutmut` era la prima scelta, installato e configurato. `mutmut run` risponde
**«To run mutmut on Windows, please use the WSL»**. Configurarlo per la sola CI
avrebbe significato spedire un cancello mai visto girare — la forma esatta che
questo lavoro sta chiudendo — quindi e' stato rimosso (portava tre dipendenze,
fra cui una TUI) e sostituito da `app.scripts.mutation_probe`: meno operatori,
gira ovunque, si legge in una pagina.

⚠️ Rimuovere una dipendenza con `uv remove` ha aggiornato `click` di tre minor
senza che nessuno lo chiedesse. Il lockfile e' stato ripristinato dal backup: un
`uv remove` non e' l'inverso di un `uv add`.

**La passata completa, 2026-09-13: 465 mutanti, 190 uccisi, 255 sopravvissuti
in linea di base** — un punteggio del 41% su DODICI moduli. Era 130 mutanti /
43 uccisi / 33% su quattro. Il numero e' scomodo ed e' quello vero: pretendere
lo zero avrebbe significato o scrivere decine di test in un colpo, o dichiarare
equivalenti centinaia di mutanti che non lo sono, cioe' mentire in un file che
esiste per dire la verita'. Congelato come linea di base con cricchetto sulla
crescita, come a11y e codice morto, e a schermo nella scheda Verifica.

⚠️ **L'arretrato a schermo salta da 63 a 255 e NON e' un peggioramento.** Il
denominatore e' passato da 130 a 465 perche' `BERSAGLI` e' cresciuto da 4 a 12
moduli; il tasso di uccisione SALE dal 33% al 41%. E' esattamente il motivo per
cui `_totale_mutanti` andava recuperato dopo il rename che l'aveva orfanato:
senza denominatore, «255» si legge come decadimento invece che come piu' codice
sorvegliato.

⚠️ **Un elenco di test troppo CORTO in `BERSAGLI` produce falsi sopravvissuti.**
Al primo giro `base.py` riportava 42 su 58 con due file di test elencati,
mentre i test veri sono 45 file in `tests/signals/`: stavo per riportare «lo
scorer della Forza non e' verificato», che era falso. Vale anche all'indietro —
**18 dei 63 sopravvissuti della vecchia linea di base (≈29%) erano falsi.** Un
conteggio alto di sopravvissuti SI LEGGE COME RIGORE, ed e' la ragione per cui
questo errore non si denuncia da solo.

I moduli dove un difetto silenzioso produce un numero plausibile invece di un
errore sono stati lavorati per primi. Il prossimo candidato e'
`confluence_service` (38 mutanti).

### La sonda non trova bug: trova ACCOPPIAMENTI NON DICHIARATI (2026-09-14)

E' il filo di tutti i rilievi usciti dall'estensione della mutazione, e cambia
cosa aspettarsi da questo strumento. In NESSUNO di questi casi il codice era
sbagliato quel giorno; in tutti era sbagliato il CONTRATTO, e il mutante e'
semplicemente il primo lettore che lo mette alla prova.

| Rilievo | Il contratto non detto |
|---|---|
| 14 periodi cablati | la fonte unica stava dove chi ne aveva bisogno non poteva importarla |
| postura duplicata | due copie identiche finche' qualcuno ne tocca una — ed era gia' successo, con un 500 |
| `_median` senza `sorted` | la correttezza dipendeva dal chiamante, e niente lo diceva |
| parita' immagine su `.items[0]` | «il primo pod con questa etichetta» vale finche' nessuno crea un Job |

⚠️ Il corollario operativo: quando un mutante sopravvive, la domanda utile non
e' «quale test manca» ma **«quale invariante sto dando per scontata»**. Le
quattro volte in cui ho risposto alla prima domanda ho scritto un test; le
quattro in cui ho risposto alla seconda ho tolto la condizione che lo rendeva
necessario.

### ⚠️ Due mutanti sulla STESSA RIGA vanno decisi separatamente

Successo quattro volte in una notte, ed e' la ragione per cui la chiave di
linea di base porta l'ordinale `#N`.

- `if x <= 0 or ref <= 0` in `soft01`: il termine su `x` e' equivalente (zero
  rende zero comunque), quello su `ref` rende **1.0** — il fattore piu' forte
  possibile, restituito proprio quando la scala non esiste.
- `if peak > 0` nella curva di equity: `>= 0` e' equivalente (il picco parte da
  1.0 ed e' un massimo), `> 1` no — una curva che perde dalla prima operazione
  terrebbe il picco a 1.0 e perderebbe il drawdown.
- `if x <= a75 and a75 > a45` in `concave`: il primo termine e' un bordo di
  continuita', il secondo una guardia IRRAGGIUNGIBILE — e capirlo richiede di
  leggere il ramo PRECEDENTE, non quello in esame.

Con la vecchia chiave `file:riga` questi collassavano in una voce sola: si
sarebbe letto «un sopravvissuto sulla riga 93», e dichiararlo equivalente
avrebbe SEPOLTO il difetto vero sotto la ragione giusta per l'altro.

### ⚠️ Le cinque famiglie di sopravvissuto che non sono lacune

Riconoscerle a vista risparmia il triage, e ricompaiono in ogni modulo di
calcolo. `detectors/base` chiude a 43 su 58 e i quindici superstiti sono TUTTI
di queste forme:

1. **Il termine `x <= 0`** di una guardia dove la formula rende comunque 0 in
   x = 0.
2. **I bordi di una curva CONTINUA.** `concave` e' definita a tratti e il suo
   docstring lo dichiara: al nodo esatto il tratto successivo calcola lo stesso
   numero. Non sono lacune — sono la PROVA che la curva non ha salti. La mossa
   giusta non e' ucciderli ma asserire la continuita', che e' la proprieta' che
   li rende equivalenti.
3. **Guardie irraggiungibili** perche' un ramo precedente ha gia' restituito.
4. **Un `return` difensivo** che nessun cammino raggiunge.
5. **`frozen=True`** senza un consumatore che eserciti l'immutabilita'.

### ⚠️ Tre modi in cui un test di mutazione e' «vero di niente»

Tutti e tre trovati scrivendoli, quella notte:

- `monkeypatch.setattr(mod, "NOME_SBAGLIATO", x, raising=False)` **crea** un
  attributo nuovo invece di sostituire quello vero. `raising=False` spegne
  l'unico controllo che verifica di aver scritto il nome giusto.
- Un caso di prova che non DISTINGUE: il detector senza totale, messo accanto a
  vicini da 5 e 99, finiva ultimo sia col ripiego a 0 sia con quello a 1.
  Serve un vicino al valore che il ripiego assume.
- Un inserimento in `BERSAGLI` ancorato su una riga che compare in DUE elenchi
  (`test_equity_curve_direction.py` sta di proposito in entrambi): il test
  sarebbe girato contro i mutanti del modulo sbagliato, lasciando quello giusto
  scoperto **col numero che migliora altrove**. Si ancora sul nome del MODULO.

⚠️ E l'output di uno strumento letto mentre un altro riscrive i sorgenti non e'
un risultato: ruff ha segnalato quattro errori di formattazione su un file che
la sonda stava tenendo in forma `ast.unparse`.

### ⚠️ Un residuo alto non vuol dire la stessa cosa in due moduli diversi

`signal_outcome_service` chiude a **47 su 57** e `technical_score_service` a
**39 su 93**, e la differenza NON e' quanto lavoro ci e' stato messo.

Il magazzino degli esiti e' fatto di CONTRATTI: un colpo e' un colpo, il segno
dell'eccesso segue il tono, una riga nasce solo se la barra futura esiste. Ogni
mutante li' o rompe una regola o e' irraggiungibile, quindi il residuo scende
quasi a zero e i dieci superstiti stanno tutti in `EQUIVALENTI` con la ragione.

La lente Tecnico e' fatta di TARATURE: le finestre (50/200/252/63/126/20/10),
i periodi di ADX e RSI, il divisore 40, la miscela 0,6+0,4·adx_w,
l'arrotondamento, il tetto di 260 barre. **Fissarle con un test significa
rendere rossa ogni ritaratura legittima**, cioe' il contrario di cio' per cui
questi presidi esistono. Le ~46 che restano sono in linea di base, misurate e
visibili, e non sono un arretrato da smaltire.

⚠️ La regola che ha guidato il triage, e vale oltre la mutazione: **il criterio
non e' «quanto e' importante» ma «cosa succede a chi ritara».** Fissare
`adx(ohlcv, 14)` lascia il prossimo davanti a un rosso che non distingue «hai
rotto qualcosa» da «hai cambiato idea». Fissare che una serie ferma non legga
come trend non impedisce nessuna ritaratura: nessuno vuole quel
comportamento. Due asserzioni sulla stessa riga possono cadere da parti
diverse — su `pos = (price-lo)/rng if rng > 0 else 0.5` il VALORE 0,5 e'
taratura, il fatto che il denominatore sia protetto e che il ripiego stia a
meta' scala invece che a un estremo e' contratto.

### Due difetti veri trovati scrivendo quei test (2026-09-13)

Nessuno dei due e' stato trovato leggendo il codice.

1. **Un titolo fermo spariva dalla lente Tecnico.** `_momentum` guardava
   `if n > 15 else 50.0`, cioe' il numero di BARRE. Doppiamente sbagliato:
   `_momentum` e' chiamata solo da `partial_for`, che sbarra sotto le trenta,
   quindi quel ramo era CODICE MORTO; e il caso reale non e' «poche barre» ma
   una serie PIATTA, dove guadagni e perdite sono entrambi zero, l'RSI e' tutto
   NaN e `.iloc[-1]` su una serie vuota solleva IndexError — raccolto dal
   `except Exception` di `partial_for`, che rende None. La riga del MACD due
   sotto lo faceva gia' nel modo giusto (`if hd.size`). ⚠️ Stessa forma del
   `_RANGE_PERIODS` morto: un ramo inerte che sembra coprire il caso e' peggio
   di nessun ramo, perche' corrobora la convinzione che sia coperto.

2. **La costruzione della riga persistita era duplicata** fra `finalize` e
   `recompute_one`, postura e arrotondamenti compresi — e quella duplicazione
   aveva GIA' prodotto un 500 in produzione quando `_recent_signal_facets`
   passo' da "confidence" a "strength" e solo una copia fu aggiornata. La
   correzione di allora sistemo' la copia. Ora `_posture` e `_riga_tecnica`
   sono proprietari unici. ⚠️ La sonda l'aveva reso visibile segnalando gli
   STESSI mutanti due volte, alle righe 236 e 322: non due lacune, la stessa
   logica non verificata in due posti. **Mutanti in coppia sono un indizio di
   duplicazione, non di doppio lavoro** — e togliere la copia ha portato il
   modulo da 107 a 93 mutanti, cioe' meno codice non verificato invece di piu'
   test.

### La chiave della linea di base NON contiene il numero di riga (2026-09-13)

`modulo::funzione#N  prima -> dopo`. Sembra un dettaglio di formato ed era un
cancello rotto.

**Il difetto.** `mutation_probe` gira in `nightly.yml` senza
`continue-on-error` e rende 1 quando trova sopravvissuti nuovi. Con la vecchia
chiave `file:riga  prima -> dopo`, aggiungere un COMMENTO a uno dei dodici
moduli sorvegliati spostava ogni voce sotto di esso e tutti i suoi mutanti
diventavano «NUOVI»: la notturna arrossiva su codice che nessuno aveva toccato
— la forma che questo file registra tre volte come fatale a un cancello, dopo
le baseline di a11y e codice morto generate nell'ambiente sbagliato.

Misurato mentre succedeva: nove righe di commento in `signal_outcome_service`
hanno prodotto quattro falsi sopravvissuti, e il riassetto di
`technical_score_service` ne avrebbe prodotti 85.

⚠️ **Il numero di riga non e' una proprieta' del mutante: e' una proprieta' del
file che lo contiene.** E' la stessa distinzione che questo file fa altrove fra
identita' e posizione — un token di revoca si indicizza sul digest, non su dove
sta la riga.

**Cosa si guadagna oltre alla stabilita'.** L'ordinale `#N` conserva la
risoluzione che la vecchia chiave perdeva: due mutazioni IDENTICHE sulla stessa
riga condividevano una voce, quindi ucciderne una sola non si vedeva. I tre
confronti di `pts` in `_trend` erano un caso reale — una voce sola per tre
mutanti.

**Cosa la sposta ancora, ed e' voluto:** modificare la funzione che contiene il
mutante. Che e' esattamente quando ri-misurare e' giusto.

**Quattro test la difendono**, e uno e' un CONTROLLO NEGATIVO che fissa
l'instabilita' della vecchia forma — senza, il test sulla stabilita' sarebbe
vero anche di una `genera()` che rende una lista vuota. Piu' due pavimenti:
ogni chiave in linea di base e ogni EQUIVALENTE devono avere la forma nuova, e
ogni EQUIVALENTE deve corrispondere a un mutante che ESISTE. ⚠️ Quest'ultimo
chiude un fallimento silenzioso: una voce orfana non protegge piu' niente, il
mutante che dichiarava ricompare come nuovo, e la voce resta nel file a sembrare
una spiegazione. Costa due secondi, perche' generare i mutanti non esegue un
solo test.

### `app/core/security.py`: da 0 su 9 a 7 su 9 (2026-09-13)

Il modulo delle sessioni uccideva **ZERO** dei suoi nove mutanti. Non
significava che fosse sbagliato — significava che nessuna delle sue difese era
verificata, e una difesa non verificata e' indistinguibile da una assente
finche' non serve. Due erano lacune vere e gravi:

- `verify_password`, `except ValueError: return False` -> `True`: `checkpw`
  solleva `ValueError` su un hash MALFORMATO, quindi col mutante una colonna
  troncata o una migrazione storta autentica CHIUNQUE. I test esistenti
  provavano solo la coppia giusta e quella sbagliata, cioe' due hash validi.
- `isinstance(username, str) and 0 < len(username) <= 64` -> `or`: uno username
  vuoto o da duecento caratteri veniva accettato, e un valore non-stringa
  faceva esplodere `len()` — un rifiuto pulito diventava un 500.

⚠️ **Avevo previsto 7 uccisi su 9 e ne sono morti 4**, e l'aritmetica era sullo
schermo prima della previsione: la linea di base diceva `uccisi: 0`, i test
nuovi coprivano due righe per un totale di quattro mutanti, 0+4=4. Avevo
assunto che la suite preesistente coprisse il resto proprio mentre leggevo il
numero che diceva il contrario.

Gli altri tre (riga 45 `<=` -> `<`, righe 62 e 98 `86400` -> `86401`) erano
lacune piu' quiete: il mutante «+1» e' innocuo, ma quello che dimostra e' che
**nessuno sorvegliava quelle moltiplicazioni** — `8640` al posto di `86400`
accorcia ogni sessione a due ore e mezza in silenzio. Chiusi. ⚠️ L'asserzione e'
scritta `24 * 60 * 60` e non `86400`: copiare la costante renderebbe il test
una tautologia che cambia insieme alla riga che deve sorvegliare.

⚠️ **E l'operatore numerico della sonda INCREMENTA soltanto**, quindi su un
parametro di sicurezza puo' esplorare solo la direzione innocua. `rounds=12 ->
13` e `token_urlsafe(16) -> 17` sopravvivono perche' sono piu' FORTI
dell'originale — stanno in `EQUIVALENTI` — ma i mutanti che conterebbero,
`12 -> 11` e `16 -> 15`, la sonda non li genera e sarebbero sopravvissuti nello
stesso identico modo. Due test fissano quindi un PAVIMENTO senza uccidere
nessun mutante: e' il buco che lo strumento non sa nominare. **Un punteggio di
mutazione perfetto su questo modulo non direbbe niente sul costo di bcrypt.**

Al primo giro su `image_provenance` ha trovato **quattro sopravvissuti, due dei
quali lacune vere**: il bordo esclusivo della soglia (`>` contro `>=`, il
fuori-di-uno piu' comune che esista) e il taglio a dieci caratteri di una data
con orario. Entrambi su righe COPERTE dai test. Gli altri due sono equivalenti e
stanno in `EQUIVALENTI` con la ragione scritta — **una lista di sopravvissuti
senza spiegazione e' indistinguibile da una lista di difetti.**

## Un seme SEMINATO non basta: conta il NUMERO di estrazioni (2026-09-13)

Il gate UI e' diventato rosso su `/alerts` e `/sectors` per un commit che non
aveva toccato ne' l'una ne' l'altra (le sue modifiche frontend erano solo
`InfraCard` e `platformHealth`, cioe' /diagnostics). Cercare il difetto nel
codice in esame e' stato tempo perso: non era li'.

`seed_e2e` usa `random.Random(20260912)` e sembrava quindi gia' conforme alla
regola che questo file impone — «una misura che dipende da cosa c'e' nel
database non e' una misura». La dipendenza non era dai DATI. Era dal TEMPO, su
due canali distinti, ed entrambi meritano di essere riconosciuti a vista.

### 1. Un `continue` dentro il ciclo cambia quante estrazioni si consumano

    for i in range(BARRE, 0, -1):
        giorno = oggi - timedelta(days=i)
        if giorno.weekday() >= 5:
            continue              # <- salta PRIMA di estrarre
        prezzo *= 1 + rng.uniform(...)

Questo conta i feriali DENTRO un intervallo fisso di giorni, che non e' un
numero fisso di feriali: misurato, **215 il sabato e la domenica, 214 il
lunedi'**. Ogni barra consuma un'estrazione, quindi una barra in meno sposta
l'INTERA sequenza successiva: tutti i prezzi cambiano, con essi le percentuali
a schermo, e con esse i colori che le vestono.

⚠️ **Un generatore seminato rende riproducibili i VALORI, non il NUMERO di
estrazioni.** Se il conteggio dipende da qualcosa di esterno — il giorno della
settimana, un filtro sui dati, una condizione di rete — il seme non serve a
niente e il codice sembra deterministico. La forma da cercare e' un `continue`,
un `if` o un `break` fra l'inizio del ciclo e la prima estrazione.

La correzione: `_giorni_feriali(oggi, N)` rende sempre esattamente N feriali.

### 2. `datetime.now()` in un seme e' l'ora della corsa

    triggered_at = datetime.now(UTC) - timedelta(hours=6 * (i + j))

Gli scarti valgono fino a 78 ore, e la UI legge lo scarto in GIORNI DI
CALENDARIO fra `signal_date` e `triggered_at` (soglia 4 giorni -> pastiglia «in
ritardo»). Quello scarto cambia con l'ORA in cui parte il job: **la corsa che
ha fallito girava alle 00:18 UTC**, dove `now - 6h*k` scivola nel giorno prima
per i k piccoli. Numero di elementi resi diverso, conteggio axe diverso.

Ancora a **mezzogiorno UTC** (`_ancora(oggi)`): lontano da entrambi i bordi del
giorno, quindi nessuna ora di partenza puo' spostarlo oltre la mezzanotte.

Diciotto test in `test_seed_e2e_deterministico.py`, col controllo negativo che
fissa l'INSTABILITA' della vecchia forma — senza, il test nuovo sembra una
formalita' e qualcuno lo «semplifica» all'indietro.

### 3. ⚠️ E la data del SEGNALE non era agganciata ai feriali (2026-09-14)

**La stessa lezione, applicata a meta', e l'ho scoperto il giorno dopo averla
scritta.** I due canali sopra erano chiusi — `_giorni_feriali` rende sempre N
barre, `_ancora` e' mezzogiorno UTC — ma `signal_date` era rimasto
`oggi - N giorni di CALENDARIO`, mentre le barre esistono SOLO nei feriali.

Quindi quanti segnali cadono su un giorno che HA una barra dipendeva ancora dal
giorno della settimana in cui gira il job. Misurato:

    domenica 13/09:  29 segnali su 36 hanno una barra
    lunedi'  14/09:  21 segnali su 36

⚠️ **E' bastato che la CI attraversasse la mezzanotte.** Il gate a11y e'
diventato rosso su `/alerts` (`button-name: 48 -> 49`) per un commit che non
toccava ne' il seme ne' il frontend: la corsa delle 18:57 UTC passava, quella
delle 00:24 no. Identico all'incidente precedente, che girava alle 00:18.

La correzione: `signal_date` si PRENDE dal calendario dei feriali, lo stesso che
genera le barre, quindi ogni segnale ne ha una per costruzione. E `triggered_at`
si conta **dal segnale, non da oggi** — la pastiglia «in ritardo» misura giorni
di CALENDARIO, quindi ancorandolo a `oggi` lo scarto cambiava con i fine
settimana di mezzo e il conteggio restava legato all'orologio anche dopo aver
sistemato le barre.

Verificato su QUATTORDICI giorni consecutivi: una sola combinazione distinta
(36 segnali su 36 con la loro barra, 7 con la pastiglia, 0 nel futuro), dove
prima erano tre. Col controllo negativo che ricostruisce la forma vecchia e
pretende che domenica e lunedi' divergano.

**La regola generale, dopo tre canali:** in un seme, ogni grandezza che la UI
legge va derivata dal CALENDARIO DEL SEME, non dall'orologio. «Oggi meno N
giorni» sembra deterministico e non lo e' appena qualcos'altro nel seme vive su
una griglia diversa — qui i feriali.

### 4. ⚠️ Il backend del gate aveva la RETE, e l'avvio la usava (2026-09-15)

Il quarto canale e il piu' largo: non l'orologio del seme, ma cosa Yahoo e
Dataroma rispondevano quel giorno. Due percorsi d'avvio:

- `_catch_up_scan_on_boot` (soglia `SCAN_STARTUP_STALE_HOURS`) scaricava barre
  VERE per i ticker del seme e le incollava sopra la storia sintetica. Su
  /stocks la chiusura vera di 0016.HK sopra una serie da 146 dava RSI 18,8, e il
  gate a11y e' diventato rosso (`button-name: 46 -> 49`) su un commit di sole
  migrazioni.
- `_catch_up_institutionals_on_boot` lancia gli scraper 13F quando
  `filings_refresh_is_stale`, che risponde vero anche quando NON ESISTE nessun
  filing — cioe' sempre, su un database nato vuoto.

La chiusura ha tre pezzi e nessuno basta da solo: il seme semina i filing ed
esegue la meta' dello scan che non scarica (`run_tracked_scan` + contabilita');
il job da' al backend un proxy su una porta chiusa; e
`SCAN_STARTUP_STALE_HOURS=0` e' esplicito. ⚠️ `app/core/public_http.py` usa
`urllib3` diretto, che le variabili di proxy NON le legge: residuo dichiarato,
innocuo finche' il seme non ha notizie.

⚠️ Per riprodurre il gate senza rete su Windows il proxy va su
`http://0.0.0.0:9`: una connessione a una porta chiusa di `127.0.0.1` impiega
~2s a essere rifiutata (su Linux e' istantanea), e tre test scadono per il
tempo, non per un difetto.

### 5. ⚠️ Il seme non aveva NESSUN evento di calendario (2026-10-11)

I chip che /calendar mostrava al gate venivano dall'elenco macro scritto a
mano (`calendar_macros._MACRO_EVENTS`), che finisce il 31 agosto 2026. Da
ottobre il gate misurava una griglia vuota (`nested-interactive` 3 -> 0) e la
domenica 11 ottobre e' arrossito su `color-contrast 3 -> 4` per un commit che
non toccava il calendario — riprodotto in locale, lo stesso rosso usciva col
frontend di PRIMA. Il nodo nuovo era un difetto vero (il cerchio di oggi,
bianco su sky-500, ~2,8:1) che axe di solito non misurava per l'alone sfumato.

`semina_calendario` mette tre rilasci nella data di OGGI del seme: e' l'unica
che cade sempre nella griglia del mese visibile. ⚠️ Un elenco scritto a mano
con date assolute e' un orologio anche lui: scade, e il gate smette di
misurare senza dirlo.

⚠️ Riprodurre il gate in locale e' un quarto d'ora, non una giornata: database
`sqlite:///./data/e2e_gate.db`, `create_all` + `seed_e2e`, uvicorn su una porta
libera con il proxy su `http://0.0.0.0:9`, cookie firmato con una chiave
usa-e-getta, `E2E_BASE_URL` e `E2E_SESSION_COOKIE` per Playwright. La prova che
il commit e' innocente si fa riportando A PRIMA i soli file toccati e
rilanciando: se il rosso resta, non e' il commit.

### Stringere una linea di base vuole DUE osservazioni

Col seme corretto `/alerts` e' scesa a 46, e il gate stesso suggerisce
`E2E_UPDATE_BASELINE=1`. Due cautele, entrambe gia' pagate:

1. **Non si rigenera in locale.** Questa linea di base e' quella di CI e il file
   lo dice in `_ambiente`: in locale il calendario ha dati veri e rende un
   elemento in meno, quindi si otterrebbe un file piu' STRETTO che fa arrossire
   la CI su codice intatto.
2. **Non si stringe su una corsa sola.** `/calendar` fu stretta da 3 a 2 su una
   verde e la successiva lesse 3. Qui il 46 e' stato letto da DUE corse
   indipendenti (un push e un `workflow_dispatch`) prima di scendere, e si e'
   cambiato UN SOLO valore a mano invece di adottare una candidata non
   leggibile — adottarla in blocco stringerebbe anche rotte viste una volta.

### Il corollario: un cancello deve NOMINARE il colpevole

«button-name: 53 -> 54» su un arretrato di 53 non dice quale nodo, ne' se la
colpa e' del commit. La diagnosi e' costata scaricare gli artefatti di CI e
leggere uno screenshot. Il gate stampa ora i SELETTORI dei criteri cresciuti, e
la prima esecuzione con quella stampa ha risolto in un colpo due domande
diverse: su `/alerts` i nodi erano caselle di riga (seme), su `/sectors` erano
**undici volte lo stesso token `text-sky-600`** — cioe' un difetto unico, non
undici.

### E il difetto vero che tutto questo ha portato a galla

`amber-600` vale **3,19 : 1** e `sky-600` **4,10 : 1** su fondo scheda, contro
la soglia AA di 4,5. **Diciassette nodi** in due rotte — 6 su /stocks/AAPL e 11
su /sectors, di cui 10 gia' in linea di base — tutti da un token solo
(`SCORE_TEXT_TONE`, proprietario unico di dieci componenti). Sette sono
comparsi col seme corretto; gli altri dieci erano li' da sempre, accettati come
arretrato senza che nessuno avesse notato che erano LA STESSA COSA.

⚠️ **Erano invisibili a TUTTI i presidi, e non per una svista.** axe in jsdom
non carica fogli di stile, quindi non misura contrasto — gia' scritto qui. Il
gate e2e gli stili ce li ha, ma vede solo i colori che i DATI di quella corsa
fanno comparire, e col vecchio seme nessun punteggio cadeva nelle fasce
«mediocre» e «buono». Un difetto di mesi, scoperto da una correzione che
riguardava altro.

La lezione operativa: **dove un colore dipende da una soglia sui dati, il
contrasto va calcolato sui TOKEN, non cercato nel DOM.**
`scoreMeta.contrasto.test.ts` fa aritmetica WCAG sulla tabella dei toni — non
dipende da quali dati ci sono, quindi non puo' essere vero per caso. Porta un
controllo negativo (la formula DEVE bocciare i due colori tolti) e una deroga
dichiarata con la ragione scritta, nella forma di `EQUIVALENTI`.

⚠️ `sky-600` a 4,10 e' il motivo per cui va CALCOLATO: sembra scuro abbastanza.
E la formula va verificata contro un numero indipendente — questo file
registrava gia' `rose-600` su bianco a 4,70, e il calcolo nuovo rende 4,70.

⚠️ Le varianti scure NON si scuriscono insieme alle chiare: `amber-400` su
fondo scuro e' gia' molto sopra soglia e scurirlo lo porterebbe SOTTO. Le due
meta' di un token si muovono in direzioni opposte.

⚠️ E gli sfondi vanno presi dai token, non a occhio: il fondo muto vero e'
`#f1f5f9` (`hsl(210 40% 96.1%)`), non il `#f8fafc` che il primo tentativo aveva
indovinato — piu' SCURO, cioe' la stima era ottimista, sbagliata nella
direzione che nasconde i difetti. `index.css` non e' leggibile da vitest
(neutralizza gli import di fogli di stile: sia `import.meta.glob(...?raw)` sia
l'import statico `?raw` tornano stringa vuota), quindi i valori sono trascritti
e la trascrizione e' verificata rifacendo la conversione dall'HSL.

### Il quarto viewport, e perche' e' ristretto a una specifica

La pagina dettaglio titolo si riassetta oltre i 1920px. I tre viewport del gate
— 375, 768, 1440 — sono TUTTI sotto quella soglia, quindi misuravano solo il
ramo vecchio; e jsdom non fa layout, quindi «affiancate» e «sotto» non sono
nemmeno esprimibili in vitest. Progetto `over-fhd` a 2560x1440.

⚠️ Gira SOLO su `stock-detail-riassetto.spec.ts`, non su `layout.spec.ts`: il
traboccamento a 2560px sulle altre nove rotte non e' mai stato misurato, e
**un cancello che nasce rosso viene spento**. Allargarlo e' una riga, dopo la
misura.

⚠️ Quando un riassetto cambia CHI sta DOVE (non come appare), il ramo va in JS:
con `hidden` resterebbero montate due copie — due query, due alberi — e quella
nascosta verrebbe comunque misurata e letta dagli assistivi. Ne segue che
esistono DUE soglie, una in `tailwind.config.js` e una nel componente, e vanno
PINNATE INSIEME: la banda di larghezze fra due soglie divergenti e' il peggio
delle due disposizioni. Il test che conta di piu' li' e' il CONTEGGIO delle
copie, perche' una doppia montatura e' invisibile a occhio.
