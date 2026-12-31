# Il ramo `deploy`: passaggio e ritorno indietro

Oggi la CI scrive il tag dell'immagine su `cloud`, e ArgoCD legge `cloud`. Due difetti:
quasi un commit su tre di `cloud` e' un «chore(cd): image …», e ogni modifica del chart
viene applicata appena arriva, **prima** che la CI finisca.

Con `deploy` la CI, a cancelli passati, pubblica una copia intera del codice verificato
con il tag giusto (`scripts/ci/ramo-deploy.sh`) e ArgoCD legge solo quella. Codice, chart
e immagine escono insieme. L'elenco dei rilasci e' `git log --first-parent origin/deploy`;
«questo commit e' uscito?» e' `git merge-base --is-ancestor <sha> origin/deploy`.

## Fase 1 — in prova

Il job `ramo-deploy` di `ci.yml` riempie `deploy` dopo ogni `bump`. ArgoCD legge ancora
`cloud`: se il job sbaglia, la produzione non se ne accorge. Prima di passare alla fase 2
i due rami devono rendere gli stessi manifest:

```bash
git fetch origin
for r in cloud deploy; do
  rm -rf "/tmp/$r" && mkdir -p "/tmp/$r" && git archive "origin/$r" charts | tar -x -C "/tmp/$r"
  helm template finance-alert "/tmp/$r/charts/finance-alert" -n finance-alert \
    -f "/tmp/$r/charts/finance-alert/values-oci.yaml" > "/tmp/$r.yaml"
done
diff /tmp/cloud.yaml /tmp/deploy.yaml && echo uguali
```

Si confronta quando la CI di `cloud` e' ferma, o `deploy` e' giustamente indietro.

## Fase 2 — lo scambio

Lontano dalle scansioni (16:30 e 21:30 UTC), con la CI ferma e `diff` vuoto:

```bash
kubectl patch application -n argocd finance-alert --type merge \
  -p '{"spec":{"source":{"targetRevision":"deploy"}}}'
kubectl get application -n argocd finance-alert \
  -o jsonpath='{.status.sync.status} {.status.health.status} {.status.sync.revision}{"\n"}'
```

I manifest sono identici, quindi il pod **non** deve ripartire: se riparte, torna indietro
e cerca la differenza.

## Fase 3 — `cloud` senza commit della CI

Si unisce la PR che toglie la scrittura su `cloud`. Solo dopo la fase 2: prima fermerebbe
i rilasci.

## Tornare indietro

- **Fra la fase 2 e la 3**: `targetRevision` di nuovo a `cloud`, che ha ancora il tag giusto.
- **Dopo la fase 3** `cloud` non ha piu' un tag valido: **non** puntarci ArgoCD. Un rilascio
  sbagliato si annulla fermandosi su quello prima, e si riparte rimettendo `deploy`:

  ```bash
  git fetch origin && git log --first-parent --format='%h %cI %b' -5 origin/deploy
  kubectl patch application -n argocd finance-alert --type merge \
    -p '{"spec":{"source":{"targetRevision":"<sha INTERO del rilascio buono su deploy>"}}}'
  ```

  Per rinunciare del tutto al ramo: annullare la PR della fase 3, aspettare il `bump` su
  `cloud`, e solo allora `targetRevision: cloud`.

Una migrazione del database non torna indietro col codice: vale come oggi.
