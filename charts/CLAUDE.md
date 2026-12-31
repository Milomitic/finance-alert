# Chart Helm — regole operative

Si carica quando leggi un file sotto `charts/`. Storia completa:
docs/lezioni/cancelli-verifica.md e docs/lezioni/infrastruttura.md.

## Valori e segreti
Storia: docs/lezioni/comuni.md § «Commit & push automatically»; docs/lezioni/infrastruttura.md § «Telegram».

- In `values-oci.yaml` la riga `tag:` è un segnaposto: quella vera la scrive la CI (job
  `bump`) sul ramo `deploy`, che è ciò che ArgoCD legge. Deve restare UNA riga `  tag: `:
  `scripts/ci/ramo-deploy.sh` si ferma se ne trova zero o due. Una modifica del chart
  arriva in produzione solo a CI verde. Guida: `docs/runbooks/ramo-deploy.md`.
- In cloud i segreti NON stanno nel chart (ArgoCD rende solo da git): una chiave nuova
  si referenzia dal Secret durevole `finance-alert-prod`, con `optional` dove può
  mancare. Una chiave configurata e mai referenziata nello StatefulSet è già successa
  tre volte (Finnhub, FRED, Telegram: la nota F03 in `statefulset.yaml`).

## Pod e sonde
Storia: docs/lezioni/cancelli-verifica.md § «Il presidio di parita' leggeva il pod sbagliato».

- **Un pod di StatefulSet si NOMINA, non si cerca**: `finance-alert-finance-alert-0`
  (`<sts>-<ordinale>` è garantito dalla specifica e nessun Job può chiamarsi così).
  `-l app.kubernetes.io/name=finance-alert` + `.items[0]` prende anche i pod dei Job del
  chart (drill, sonda) in ordine ALFABETICO: la sonda di parità ha allarmato per sette
  ore leggendo un pod `Completed`. Dove un selettore serve davvero, deve fallire se trova
  più di una corrispondenza invece di prendere la prima.
- Una lettura VUOTA non è «uguale a niente»: senza una guardia esplicita due stringhe
  vuote si confrontano uguali e la sonda dichiara «parità OK» con il pod assente.
- Un allarme che suona sempre insegna a ignorarlo, e un Job fallito rende `Degraded`
  l'intera Application di ArgoCD, accecando il cruscotto che serve a vedere i degradi
  veri. Una correzione a una sonda si verifica sul cluster vivo prima di spedirla.

## Drill di ripristino (`templates/cronjob-restore-drill.yaml`)
Storia: docs/lezioni/cancelli-verifica.md § «Il backup era sorvegliato».

- Il cluster di prova **NON archivia: nessun blocco `plugins`**. Uno che eredita la
  configurazione di Barman scriverebbe WAL nella STESSA destinazione della produzione e
  corromperebbe il backup che esiste per verificare. La garanzia è un blocco ASSENTE,
  la forma che una modifica distratta reintroduce senza accorgersene.
- Il drill non deve causare il guasto da cui protegge: sotto `restoreDrill.minFreeGi`
  (3Gi) liberi sul nodo si SALTA e lo dichiara (un drill saltato e visibile batte un
  nodo pieno; ma finché non gira, il backup non è verificato).
- La pulizia sta in un `trap`, non in coda: un fallimento a metà lascerebbe il PVC.
- I conteggi si confrontano con la produzione VIVA, non con soglie scritte a mano (una
  soglia fissa invecchia); si verifica anche la FRESCHEZZA, `max(ohlcv_daily.date)`
  entro N giorni: una pipeline può archiviare per mesi lo stesso dato fermo.
- Backup base giornaliero, WAL continuo, retention 30d e gli allarmi
  `PostgresBackupStale`/`PostgresBackupFailing` sorvegliano il CATALOGO (che il backup
  parta, finisca, sia recente), non che i dati si rileggano: per questo esiste il drill.

## Hook PreSync di attesa scansione (FA-109)
Storia: docs/lezioni/comuni.md § «Un rilascio puo' ASPETTARE».

- `templates/hook-attesa-scansione.yaml` (+ `files/attesa-scansione.sh`) legge
  `scan_running` da `/api/health` e, se c'è una scansione in corso, aspetta fino a
  `deployGate.maxWaitSeconds` (900 s) prima di lasciar applicare il chart. Un pod senza
  l'immagine nuova 5-10 minuti dopo il bump, verso le 16:30 o le 21:30 UTC, sta
  probabilmente aspettando questo, non è rotto. Il Job si cancella da solo quando
  riesce, quindi il suo log si legge da Loki:
  ```bash
  kubectl get --raw "/api/v1/namespaces/monitoring/services/loki:3100/proxy/loki/api/v1/query_range?query=%7Bnamespace%3D%22finance-alert%22%2Cpod%3D~%22.*attesa-scansione.*%22%7D&limit=10&since=1h"
  ```
- ⚠️ Lo script **esce SEMPRE 0**, e non va «sistemato»: un PreSync fallito ferma la
  sync, e la sonda di parità non lo vedrebbe perché lo StatefulSet non cambia. Per la
  stessa ragione l'Application porta un `retry` in `infra/gitops/finance-alert-app.yaml`,
  applicato A MANO (ArgoCD non gestisce la propria Application).

## Rate limit d'ingresso (`templates/middleware-ratelimit.yaml`)
Storia: docs/lezioni/infrastruttura.md § «Ingress rate limit».

- Middleware Traefik `rateLimit`: `average: 50`, `burst: 100`, `period: 1s`, acceso solo
  in `values-oci.yaml` (lo conferma `kubectl get middleware -A`). Il burst assorbe l'apertura di una pagina dettaglio (~20
  chiamate); 50/s sta due ordini sopra la navigazione e due sotto un'inondazione.
  **Niente `inFlightReq`**: la pagina salute tiene aperta una connessione SSE per tutta
  la sua vita, e un tetto di concorrenza chiuderebbe fuori il proprietario.
- Un test che torna tutto 200 di solito è troppo LENTO, non un limitatore spento:
  servono connessioni persistenti e worker continui (24 socket keep-alive, 40 richieste
  ciascuno: 960 richieste, 276 OK, 684 risposte 429). Il conto da rifare se cambiano i
  numeri: `burst + average x elapsed` (100 + 50 x 3,48 = 274 contro 276 misurati). Un
  client remoto ordinario arriva a ~46 req/s e non può farlo scattare.
