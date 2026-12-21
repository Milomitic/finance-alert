# Lezioni — Infrastruttura: storia completa

> **Storia, non regole operative.** Qui sono spostate parola per parola le
> sezioni che il `CLAUDE.md` della radice conteneva fino al 2026-12-21, prima
> della divisione per area. Il file **non si carica in automatico**.
> Le regole condensate stanno in: infra/CLAUDE.md, charts/CLAUDE.md, mcp/CLAUDE.md, CLAUDE.md (radice: Dockerfile); rimandano qui per titolo
> di sezione. Si legge quando serve il perche' per intero: misure, incidenti,
> controprove. **Dove questa storia e un file condensato divergono, vale il file
> condensato**: i dati superati sono corretti la', non qui.
> Mappa sezione per sezione: `docs/lezioni/MAPPA.md`.

---

## ⚠️ Un passo periodico NON puo' essere un livello Docker senza un ingresso che cambi (2026-09-12)

Il livello che scarica le patch di sicurezza Debian **non e' stato eseguito per
24 giorni** ed era scritto bene. Terza istanza della forma «presente,
documentato, creduto efficace, inerte», dopo l'unit k3s e il `_RANGE_PERIODS`
morto — e la prima che ha fermato un rilascio.

### Come si e' presentata

Il 12 settembre trivy ha rotto la pipeline con **12 CVE (3 CRITICAL)** su
`perl-base`, `libsqlite3-0`, `libpcre2-8-0` e `gzip`. Tutte con la correzione
gia' pubblicata da Debian, tutte nell'immagine base, **nessuna introdotta dal
commit che stava passando** (era solo TSX, senza nuove dipendenze). `gitops` e'
stato saltato, quindi il lavoro e' rimasto fuori dalla produzione.

Il primo istinto — cercare quale dipendenza ho aggiunto — e' sbagliato e costa
tempo. La domanda giusta e' perche' l'`apt-get upgrade` che il Dockerfile gia'
faceva non le avesse prese.

### La causa, dal log della build e non per ipotesi

    #19 [runtime 2/13] RUN apt-get update && apt-get upgrade -y ...
    #19 CACHED

CI costruisce con `cache-from: type=gha`, e buildkit riusa un livello finche' il
suo comando e i livelli sopra sono identici. Quel `RUN` **non nominava nulla di
variabile**: costruito il 19 agosto (per chiudere un fallimento trivy identico
su util-linux), e' stato riusato a ogni build successiva. L'archivio di
sicurezza e' stato letto una volta e mai piu'.

⚠️ **La cache non distingue «identico» da «ancora valido»**, e un livello di
patch di sicurezza e' l'unico posto dove i due non coincidono: il comando e'
identico per definizione, il suo risultato no. Vale per qualunque passo che
debba girare PERIODICAMENTE — aggiornamenti di pacchetti, fetch di liste di
revoca, rigenerazione di artefatti datati.

### La correzione

`ARG APT_SECURITY_DATE`, a cui il workflow passa `date -u +%Y-%m-%d`. Tre
dettagli che sembrano pignoleria e sono il motivo per cui funziona:

1. **L'ARG sta subito SOPRA il `RUN` che lo consuma.** Piu' in alto
   invaliderebbe anche i livelli precedenti; piu' in basso non toccherebbe la
   chiave di cache di questo.
2. **Va REFERENZIATO dentro il comando** (`RUN echo "... ${APT_SECURITY_DATE}"
   && apt-get update && ...`). Un ARG dichiarato e non usato non entra nella
   chiave: si otterrebbe lo stesso identico difetto, con l'aggravante di
   sembrare risolto.
3. **Granularita' giornaliera, non per push.** Il costo e' una build lenta al
   giorno — quel livello e tutti i suoi discendenti, `uv sync` compreso.

⚠️ **NON pinnare i nomi dei pacchetti vulnerabili.** Il commento nel Dockerfile
lo scartava gia' per il motivo giusto e vale la pena ripeterlo: la prossima
advisory cade su pacchetti diversi, e una lista di nomi va aggiornata a mano
esattamente quando conta — cioe' invecchia in silenzio.

### La verifica, che non e' «CI verde»

Quattro criteri espliciti, tutti misurati sul rilascio di `9458682`:

1. nel log del job immagine il passo **non** deve leggere `CACHED` — deve
   durare decine di secondi e stampare i pacchetti (`Setting up perl-base
   (5.40.1-6+deb13u1)`);
2. `trivy` passa;
3. `gitops` gira e bumpa il tag;
4. il pod serve il tag nuovo, e `GIT_SHA` letto DA DENTRO il container lo
   conferma (`kubectl exec ... printenv GIT_SHA`).

⚠️ Un quinto controllo vale la pena quando la modifica e' frontend: **il tag
giusto non garantisce il bundle giusto**. Si verifica direttamente —
`kubectl exec ... grep -l "<stringa della modifica>" /app/frontend/dist/assets/*.js`.

## ⚠️ «L'app non si apre» da casa = l'IP pubblico e' cambiato (2026-10-20)

La 443 (e la 6443) sono aperte nella NSG di OCI SOLO verso `allowlist_cidrs`
in `infra/terraform/terraform.tfvars`, un /32 dell'IP di casa; la 80 e la 22
no. Quando l'operatore cambia l'IP, OCI SCARTA i pacchetti senza rispondere:
il browser resta appeso, che si legge come «app lenta» e non come «bloccata».
Il server intanto e' sano (pod, health a 0,06 s, certificato valido) e SSH
funziona, quindi ogni controllo dal nodo dice che va tutto bene.

Diagnosi in un minuto: dal nodo `curl -sk https://10.0.10.165/api/health`
risponde, dall'IP pubblico no; `curl -s https://api.ipify.org` in locale
contro la voce di `allowlist_cidrs`. ⚠️ `nslookup` sulla rete WindTre stampa
`127.0.0.2` anche per google.com: e' il suffisso del router, non un blocco DNS.

**Da 2026-12-21 e' automatico**: `infra/oci/aggiorna_ip.py` gira sul PC
(attivita' «FinanceAlert-AggiornaIP», all'accesso e ogni giorno alle 9, installata
da `infra/oci/installa_aggiorna_ip.ps1`) e, se l'IP cambia, aggiorna IN PLACE la
sorgente delle due regole via SDK OCI (id presi da `terraform.tfstate`, niente
Docker) e riscrive `allowlist_cidrs` nel tfvars, cosi' `terraform plan` resta
pulito. Log in `~/.finance-alert/aggiorna-ip.log`, scritto solo quando cambia
qualcosa. Se l'app resta appesa da casa, leggere prima quel log. ⚠️ Copre solo
il PC acceso, e fra un controllo e l'altro un cambio d'IP chiude fuori fino a
24 ore: riaccedere a Windows (o lanciare l'attivita') forza il controllo.

Correzione a mano (se lo script non basta): sostituire il /32 nel tfvars, poi
Terraform in container (Docker Desktop va avviato, ~30 s) con `-target` sulle
sole regole `https_ingress` e `api_ingress`: piano «2 to add, 2 to destroy», un
secondo, nessun riavvio. ⚠️ Un `apply` cosi' RICREA le regole con id nuovi: lo
script li rilegge dallo stato, quindi va bene finche' lo stato e' quello locale.

## Server MCP locale, in sola lettura (2026-11-06)

`mcp/` e' un server MCP che gira sul PC dell'utente (stdio) e legge l'API di
produzione con un token. Claude Code lo trova da `.mcp.json`. Dettagli e
strumenti in `mcp/README.md`; i test si lanciano con `cd mcp && uv run pytest`,
ambiente e lockfile propri, fuori da quelli del backend.

- **Sola lettura per costruzione, sul server:** `api/deps._utente_da_token`
  accetta `Authorization: Bearer` solo su GET/HEAD e risponde 403 al resto,
  anche col token giusto. In produzione c'e' solo l'impronta
  (`MCP_TOKEN_SHA256` nel Secret, `optional` nello StatefulSet); il token in
  chiaro sta in `~/.finance-alert/mcp-token` sul PC. Revoca: togliere la chiave
  dal Secret e riavviare il pod.
- ⚠️ `mcp` 2.x ha rinominato `FastMCP` in `MCPServer`
  (`mcp.server.mcpserver`) e i campi di `ToolAnnotations` sono snake_case
  (`read_only_hint`), con l'alias camelCase solo in rete. Il test sugli
  strumenti verifica entrambi.
- ⚠️ Se ogni chiamata scade, e' l'allowlist della 443 (sezione sotto).
- **Domande statistiche sul passato** («quante volte il Nasdaq...», «come si e'
  comportato X dopo...»): strumento `storico`, poi il calcolo in Python sul file
  in cui il client salva la risposta. Titoli ~10 anni dal database, mercati
  (indici, oro, petrolio, crypto) con la storia completa. Fuori da una
  sessione MCP lo stesso codice si chiama da `cd mcp && uv run python` con
  `finance_alert_mcp.leggi_storico(...)`. Fissare le definizioni (quale media,
  cosa e' un evento, contro quale base) e dirle nella risposta: e' li' che un
  conteggio cambia di molto.

## ⚠️ Do NOT `chmod 600` the node's kubeconfig (2026-09-09)

It reads like elementary hygiene and it **locks you out of the cluster**. Cost
a recovery via `sudo` when I did exactly this, and an external audit's backlog
recommends it in those words, so it will be proposed again.

On the node `kubectl` is a **symlink to `k3s`**, and k3s ignores
`~/.kube/config`: it reads `/etc/rancher/k3s/k3s.yaml`, which is owned by root.
Tightening that file to `600` leaves every `kubectl` the `opc` user runs — the
SSH path this repo operates through — with no readable credentials, and the
error names a missing config rather than a permission problem.

The file DID need fixing: it was world-readable, and it holds cluster-admin.
The shape that is both closed and usable is a group, already in
`infra/terraform/cloud-init/k3s.yaml`:

    EXEC="--write-kubeconfig-mode 640 --write-kubeconfig-group k3s"
    groupadd -f k3s && usermod -aG k3s opc

Mode `640` with group `k3s` removes world access and keeps `opc` working.
**A permissions recommendation for a k3s node must name the k3s.yaml path and
the group, or it is a lockout.**

**Exercised on the live node 2026-09-09, and it needed to be.** The unit had
carried the flags since 2026-09-08 while the running k3s had been up since
17 July with a bare `k3s server` argv, so the correct permissions on disk came
from a manual `chmod`/`chgrp` and the unit had never once been executed. A
staged-but-unexercised unit on the single node that runs everything is a
reboot hazard, not a fix. `systemctl restart k3s` proved it: k3s rewrote
`k3s.yaml` itself at `640 root:k3s`, whose default is `600 root:root`, so only
the flags can produce it. API ready in ~3s, all 28 pods stayed Running with
zero restarts, ingress 200. Note `/proc/<pid>/cmdline` shows a bare
`k3s server` because k3s rewrites its own proctitle — read the FILE it
produced, not the argv, to tell whether the flags applied.

## Telegram: the app and Alertmanager share ONE bot (2026-09-09)

Infra alerting was working the whole time and the app's was not, which is the
kind of asymmetry that hides because both are "Telegram".

Measured on the live Alertmanager: `alertmanager_notifications_total{
integration="telegram"} = 306` with **zero** failures across every reason. Its
route has had a real bot_token/chat_id since setup. The APP's Secret had
neither, and the chart did not even reference them — see the F03 note in
`statefulset.yaml`, the third instance of that shape after Finnhub and FRED.

The app's keys were copied FROM the Alertmanager Secret on 2026-09-09 (same
bot, same chat), verified identical by hash, and proven end to end by sending
through `notifier_service._send_telegram` rather than a bare curl — configured
is not delivers, which is exactly what the 306/0 counter established for the
other side.

⚠️ **They are now coupled.** Rotating the bot token in one place breaks the
other silently: the app would log a send failure nobody reads, and Alertmanager
would increment `notifications_failed_total`, which nothing watches. If you
rotate, update BOTH `alertmanager-kps-alertmanager` (via the kube-prometheus
values) and `finance-alert-prod`.

**What turning it on starts:** the daily digest at 08:00 (`digest_hour`), the
per-signal push if `telegram_push_signals` is enabled, and health-transition
alerts (`telegram_notify_health`, default True, max one per state per 6h). To
stop them, remove the two keys from `finance-alert-prod` and restart the pod.

## Ingress rate limit: 50/s, burst 100 — and how to test one (2026-09-09)

Until this date `kubectl get middleware -A` returned **No resources found**:
the app was on a public address with nothing in front of it, on a node it
shares with Postgres, Prometheus, Loki and Grafana. `rateLimit` is now a
Traefik Middleware in the chart, on only in `values-oci.yaml`.

**The numbers, and why not stricter.** A stock detail page fans out to ~20 API
calls on load, so `burst: 100` absorbs a page open. `average: 50` per second is
about two orders of magnitude above real browsing and two below a flood, which
is the only band worth defending on one node. No `inFlightReq` beside it on
purpose: the health page holds an SSE connection open for its whole life, so a
concurrency cap counts every open tab as a permanent occupant and locks the
owner out of their own dashboard.

⚠️ **A burst test that comes back all-200 usually means your TEST is too slow,
not that the limiter is off.** This cost two rounds. From a browser-like client
over the internet, 300 requests at 40-way parallelism measured **45.7 req/s** —
*below the 50/s limit*, so zero 429s was the correct answer and proved nothing.
Repeating it from INSIDE the cluster changed nothing (46.1 req/s), because the
script joined each batch before starting the next, so throughput was
`parallelism / batch latency` and a fresh TLS handshake dominated every request.

What actually generates load: **persistent connections and continuous workers**.
24 sockets, keep-alive, 40 sequential requests each — 276 req/s, and the limiter
answered:

    960 richieste in 3.48s     200: 276     429: 684

Those 276 are not arbitrary. A token bucket permits `burst + average x elapsed`
= 100 + 50 x 3.48 = **274**, against 276 measured. The limiter is doing exactly
what it is configured to do, and that arithmetic is the check to repeat if the
numbers are ever changed.

**Corollary worth keeping:** a single remote client on an ordinary connection
tops out around 46 req/s against this endpoint and therefore *cannot* trip the
limit. It only ever engages against something genuinely abusive, so a spurious
429 for the owner is not a realistic failure mode at these settings.

## Node disk: 82% full, and that is monitored (2026-09-09)

Worth not re-investigating. The node's root filesystem is 30G with ~5.6G free,
and every `local-path` PVC is a directory on it — app, Postgres, Prometheus,
Loki, Grafana, Alertmanager all share that headroom, and local-path does NOT
enforce the sizes the PVCs declare.

There is no runaway consumer: containerd holds 7.4G for 28 images (k3s GCs them
itself), the PVCs 4.1G (Prometheus 2.5G is the largest), the OS ~4.8G. The 7G
under `/var/lib/kubelet/pods` is mostly the same PVC content seen through its
bind mounts, counted twice by `du`.

`kps-node-exporter` already ships `NodeFilesystemAlmostOutOfSpace` (fires under
5% free) and `NodeFilesystemSpaceFillingUp` (predictive, 24h), and the delivery
path is the proven one above. So this is watched, not urgent — but the fix when
it fires is a bigger disk or shorter Prometheus retention, not a prune.

### Both time-series stores are already CAPPED (measured 2026-09-09)

Checked rather than assumed, and it closes the question. Neither store can run
away:

| Store | Bound | PVC |
|---|---|---|
| Prometheus | `retentionSize: 2500MB` — a hard SIZE cap | 3Gi |
| Loki | `retention_period: 720h` with the compactor on a 10m interval | 2Gi |

Prometheus drops the oldest blocks before exceeding 2.5 GB, so its 30d
retention is an upper bound it will not reach. Loki is capped on TIME, not
size — the one theoretical gap, since `local-path` does not enforce a PVC's
declared size — but 30 days of this cluster's log volume is well inside 2 GB,
and the oldest line actually retained measured 23 days.

**And containerd garbage-collects itself, with evidence.** Over one morning it
went 8.1G -> 6.8G and the retained app images 6 -> 2, with no intervention. Do
not prune images by hand; the earlier reading of "7.4G for 28 images" was a
snapshot of that cycle, not a leak. Disk over the same morning: 82% -> 89%
during a restore drill -> 79% after. The drill's ~2 GB is the only transient
worth planning for.

### ✅ 2026-09-15, later: boot volume grown 50 -> 100 GB, root 86% -> 31% (FA-076)

**The paragraph below is history.** Option 2 was applied: `boot_volume_gbs`
default 100 in `infra/terraform/variables.tf`, `terraform apply
-target=oci_core_instance.k3s` (update in-place, 26 s, no reboot — node uptime
unchanged), then `/usr/libexec/oci-growfs -y` on the node, which grew
partition sda3, the PV, the root LV and XFS in one go: `/` 30 G -> 83 G, 58 G
free. Terraform then reports "No changes".

How to repeat it, because every step has a trap:

- **Terraform runs in a container** (`hashicorp/terraform:1.9`, see
  `infra/oci/a1-retry.sh`): mount the tf dir on `/wd` and `~/.oci` read-only on
  `/root/.oci`, with `MSYS_NO_PATHCONV=1` on Git-Bash. There is no local binary
  and no local `oci` CLI. Back up `terraform.tfstate` first; plan with
  `-target` and apply only if it says update in-place with 0 to destroy.
- **The disk was 50 GB all along**, not 30: Oracle Linux splits the LVM PV into
  `root` (29.5 G) and `/var/oled` (15 G, ~300 MB used). XFS cannot shrink, so
  that 15 G stays where it is; growing the volume is the only way to give `/`
  more room.
- **OCI grows a boot volume online but never shrinks it.** Lowering
  `boot_volume_gbs` below the real size makes the plan fail, it does not shrink.
- The kernel only sees the new size after a rescan
  (`echo 1 > /sys/class/block/sda/device/rescan`); `oci-growfs` refuses nothing
  and grows whatever the LV of `/` is, so check `lsblk` first.

### ⚠️ 2026-09-15: 86%, and the critical alert has been firing for days (FA-076)

The section above was true on 09-09 and is not any more. Measured: 26.9 GB of
31.6 GB, `FinanceAlertNodeRootFilling` **399 samples firing in 7 days**, 63
notifications delivered. The breakdown that the 09-09 note missed is a **4 GB
`/.swapfile`** (323 MB used) — `du /*` skips dotfiles, so it is invisible to
the obvious command. The growth since then is containerd (7.4 -> 8.66 GB).
Prometheus is at its 2.5 GB cap and cannot grow. The fix is a decision, not a
prune: shrink swap, grow the boot volume, or cut Prometheus retention.

### ⚠️ On `local-path`, `kubelet_volume_stats_*` is the NODE disk, not the volume

Every PVC in this cluster reports the same `used_bytes` / `capacity_bytes` —
26.83 GB / 31.6 GB, identical to `df /` — because a local-path PVC is a
directory on the root filesystem and the kubelet reports that filesystem.
Loki's PVC really holds 122 MB. So a per-PVC "filling up" rule measures the node
under a volume's name and prescribes the wrong remedy.

The Loki rule that existed (FA-015) never fired anyway, and the backlog blamed
the kubelet for it: the selector was `persistentvolumeclaim=~"loki.*"`, and
**PromQL regexes are fully anchored**, so it never matched `storage-loki-0`.
A rule that is loaded, healthy and permanently `inactive` looks exactly like a
rule with nothing to report — check that its selector returns a series before
believing either. Removed in `05de476`; `tests/test_regole_allarme_local_path.py`
keeps `kubelet_volume_stats` out of `infra/observability/`. Rules there are
applied BY HAND (`ssh ... 'kubectl apply -f -' < <absolute path>`), not by
GitOps — and a relative path from the wrong working directory applies nothing
while the shell reports only a missing file.
