# Infrastruttura — regole operative

Si carica quando leggi un file sotto `infra/`. Storia completa:
docs/lezioni/infrastruttura.md (più la parte su Loki in docs/lezioni/backend.md).
Il chart dell'app ha il suo file: `charts/CLAUDE.md`.

## Rete e accesso al nodo
Storia: docs/lezioni/infrastruttura.md § «L'app non si apre», § «Do NOT `chmod 600`».

- **«L'app non si apre» da casa = l'IP pubblico è cambiato.** 443 e 6443 sono aperte
  nella NSG di OCI solo verso `allowlist_cidrs` in `infra/terraform/terraform.tfvars`
  (un /32 dell'IP di casa; la 80 e la 22 no). OCI scarta i pacchetti senza rispondere:
  il browser resta appeso, che si legge come «lenta» e non come «bloccata», mentre pod,
  health, certificato e SSH sono sani. Diagnosi in un minuto: dal nodo
  `curl -sk https://10.0.10.165/api/health` risponde, dall'IP pubblico no; in locale
  `curl -s https://api.ipify.org` contro la voce di `allowlist_cidrs`. Sulla rete
  WindTre `nslookup` stampa `127.0.0.2` anche per google.com: è il suffisso del router,
  non un blocco DNS.
- È automatico dal 2026-12-21: `infra/oci/aggiorna_ip.py` (attività
  «FinanceAlert-AggiornaIP», all'accesso e ogni giorno alle 9, installata da
  `infra/oci/installa_aggiorna_ip.ps1`) aggiorna IN PLACE la sorgente delle due regole
  via SDK OCI (id presi da `terraform.tfstate`, niente Docker) e riscrive
  `allowlist_cidrs` nel tfvars, così `terraform plan` resta pulito. Log in
  `~/.finance-alert/aggiorna-ip.log`, scritto solo quando cambia qualcosa: se l'app resta
  appesa, leggilo per primo. Copre solo il PC acceso, e fra un controllo e l'altro un
  cambio d'IP chiude fuori fino a 24 ore: riaccedere a Windows (o lanciare l'attività)
  forza il controllo.
- Correzione a mano: sostituisci il /32 nel tfvars, poi Terraform in container (Docker
  Desktop va avviato, ~30 s) con `-target` sulle sole regole `https_ingress` e
  `api_ingress` — piano «2 to add, 2 to destroy», un secondo, nessun riavvio. ⚠️ Un
  `apply` così RICREA le regole con id nuovi: lo script li rilegge dallo stato, quindi
  va bene finché lo stato è quello locale.
- **Non fare `chmod 600` del kubeconfig del nodo**: sul nodo `kubectl` è un symlink a
  `k3s`, che ignora `~/.kube/config` e legge `/etc/rancher/k3s/k3s.yaml` (di root). Con
  600 ogni `kubectl` dell'utente `opc` — la via SSH con cui si opera — resta senza
  credenziali, e l'errore parla di una config mancante, non di permessi. La forma chiusa
  e usabile è già in `infra/terraform/cloud-init/k3s.yaml`:
  `EXEC="--write-kubeconfig-mode 640 --write-kubeconfig-group k3s"` +
  `groupadd -f k3s && usermod -aG k3s opc`. Una raccomandazione sui permessi di un nodo
  k3s deve nominare il percorso di `k3s.yaml` e il gruppo, o è un lockout.
- `/proc/<pid>/cmdline` mostra `k3s server` nudo (k3s riscrive il proprio proctitle): per
  sapere se i flag valgono leggi il FILE che k3s ha prodotto, non l'argv. Un'unit
  preparata e mai eseguita, sull'unico nodo, è un rischio al riavvio, non una
  correzione: va esercitata (`systemctl restart k3s` l'ha provata senza riavvii dei pod).
- La configurazione dichiarata e mai eseguita si cerca con
  `infra/scripts/verifica-deriva-nodo.sh`, che gira solo quando lo si lancia.

## Terraform e disco del nodo
Storia: docs/lezioni/infrastruttura.md § «Node disk», § «boot volume grown», § «Both time-series stores are already CAPPED».

- Terraform gira in container (`hashicorp/terraform:1.9`, vedi `infra/oci/a1-retry.sh`):
  la cartella tf montata su `/wd`, `~/.oci` in sola lettura su `/root/.oci`, e
  `MSYS_NO_PATHCONV=1` su Git Bash. Non c'è un binario locale né la CLI `oci`. Backup di
  `terraform.tfstate` prima; piano con `-target`, e si applica solo se dice «update
  in-place» con 0 da distruggere.
- Disco: boot volume da 100 GB (`boot_volume_gbs` in `infra/terraform/variables.tf`),
  `/` circa 83 G. OCI cresce un boot volume online e non lo restringe mai: un valore più
  basso del reale fa fallire il piano. Dopo una crescita il kernel vede la dimensione
  nuova solo con `echo 1 > /sys/class/block/sda/device/rescan`; controlla `lsblk`, poi
  `/usr/libexec/oci-growfs -y` (cresce partizione, PV, LV di `/` e XFS, qualunque sia
  l'LV di `/`). `/var/oled` (15 G) è XFS e non si restringe. `du /*` salta i dotfile:
  lo `/.swapfile` da 4 GB non si vede.
- Ogni PVC `local-path` è una directory sul disco di root (app, Postgres, Prometheus,
  Loki, Grafana, Alertmanager condividono lo spazio) e local-path non fa rispettare le
  dimensioni dichiarate. Entrambi i magazzini di serie sono limitati: Prometheus con
  `retentionSize: 2500MB` (PVC 3Gi; la retention di 30d è un tetto che non raggiunge),
  Loki con `retention_period: 720h` e il compactor ogni 10m (PVC 2Gi). containerd fa da
  solo la garbage collection delle immagini: **non potarle a mano**. Il drill di
  ripristino (~2 GB transitori) è l'unico picco da pianificare.
- Gli allarmi di spazio ci sono (`NodeFilesystemAlmostOutOfSpace` sotto il 5% libero,
  `NodeFilesystemSpaceFillingUp` predittivo a 24h) e arrivano per la via già provata. Se
  scattano: disco più grande o retention di Prometheus più corta, non una potatura.

## Osservabilità (`infra/observability/`)
Storia: docs/lezioni/infrastruttura.md § «On `local-path`»; docs/lezioni/backend.md § «Loki andava in OOM»; docs/lezioni/cancelli-verifica.md § «Il backup era sorvegliato».

- Le regole qui si applicano A MANO, non via GitOps:
  `ssh ... 'kubectl apply -f -' < <percorso assoluto>`. Un percorso relativo dalla
  directory sbagliata non applica niente e la shell segnala solo un file mancante.
- Su `local-path`, `kubelet_volume_stats_*` riporta per ogni PVC il DISCO DEL NODO
  (`used_bytes`/`capacity_bytes` identici a `df /`): niente regole «PVC in riempimento»,
  misurerebbero il nodo sotto il nome di un volume. `tests/test_regole_allarme_local_path.py`
  tiene `kubelet_volume_stats` fuori da `infra/observability/`.
- Le regex PromQL sono ANCORATE per intero (`persistentvolumeclaim=~"loki.*"` non trova
  `storage-loki-0`): una regola caricata, sana e sempre `inactive` sembra una regola
  senza niente da dire. Prima di crederci, verifica che il suo selettore renda una serie.
- **Prima di credere a un «non c'è», verifica che lo strumento sappia dire «c'è»**:
  `wget` non esiste nel container di Prometheus, e una sonda fatta così riportava
  assenti metriche che c'erano. Si interroga dal proxy dell'API.
- Loki (chart `loki-stack`, immagine 2.6.1): `loki-stack.values.yaml` porta limite
  768Mi, cache dei chunk a 128MB, `querier.max_concurrent` 4, `max_query_parallelism` 8,
  `max_query_length` 7d1h. La causa dell'OOM era un default che nessun file dichiarava:
  una cache FIFO dei chunk da 1 GB in un container da 300 MiB (alzare il solo limite non
  sarebbe bastato). Prima di cambiare un parametro leggi `/config` dal pod vivo (nomi
  validi per la versione e default):
  `kubectl get --raw "/api/v1/namespaces/monitoring/services/loki:3100/proxy/config"`.
- Finestre oltre i 7 giorni non si chiedono a Loki: `data/logs/app.log*` dentro il pod
  (7 giorni di rotazione, `grep` in un secondo) o un contatore scritto dall'app. Un
  `kubectl get --raw` ucciso in locale non ferma la query sul nodo:
  `pgrep -af "kubectl get --raw"` e fermala lì.
- Aggiornare Loki, tre trappole già pagate: il chart si fissa (`--version 2.10.3`; senza,
  `helm upgrade` porta una versione di Loki che nessuno ha scelto, e l'`APP VERSION` di
  `helm list` non è l'immagine che gira: fa fede `kubectl get pod loki-0 -o jsonpath=...image`);
  Helm 4 fa server-side apply e il Secret `loki` era di `kubectl-patch`, quindi il primo
  upgrade fallisce a metà → si ripete con `--force-conflicts` dopo aver verificato che
  `helm get values loki` coincida col file; poi `kubectl rollout restart statefulset/loki`
  (Loki legge la configurazione solo all'avvio) e si verifica su `/config`, non
  sull'esito di helm.

## Telegram: un bot per due
Storia: docs/lezioni/infrastruttura.md § «Telegram».

- App e Alertmanager condividono lo STESSO bot e la stessa chat: ruotare il token in un
  posto rompe l'altro in silenzio (l'app logga un errore che nessuno legge,
  Alertmanager incrementa `notifications_failed_total`, che nessuno guarda). Si
  aggiornano entrambi: `alertmanager-kps-alertmanager` (via i values di
  kube-prometheus) e `finance-alert-prod`.
- Configurato non vuol dire consegnato: si prova inviando da
  `notifier_service._send_telegram`, non con un curl nudo.
- Accenderlo avvia il digest alle 08:00 (`digest_hour`), il push per segnale se
  `telegram_push_per_signal` è acceso, e gli avvisi di salute (`telegram_notify_health`,
  default True, al massimo uno per stato ogni 6 h). Per spegnerli: togli le due chiavi
  da `finance-alert-prod` e riavvia il pod.

## Rilascio: hook PreSync e `retry` dell'Application
Dettagli e comando Loki: `charts/CLAUDE.md` § «Hook PreSync».

- Ogni sync passa da un hook PreSync che aspetta la fine della scansione in corso, fino
  a 900 s (`deployGate.maxWaitSeconds`). Lo script esce SEMPRE 0: un PreSync fallito
  fermerebbe la sync.
- L'Application porta un `retry` in `infra/gitops/finance-alert-app.yaml`, che si applica
  A MANO: ArgoCD non gestisce la propria Application.
