# Il ramo `deploy`: come escono i rilasci, e come si torna indietro

In uso dal 31 dicembre 2026. A cancelli passati la CI (job `bump`,
`scripts/ci/ramo-deploy.sh`) pubblica su `deploy` una copia intera del codice verificato,
col tag della sua immagine. ArgoCD legge solo quel ramo: codice, chart e immagine escono
insieme. Su `cloud` il tag e' un segnaposto, e il chart si rifiuta di rendersi con quello.

- Elenco dei rilasci: `git log --first-parent origin/deploy`.
- «Questo commit e' uscito?»: `git merge-base --is-ancestor <sha> origin/deploy`.
- Su `deploy` scrive solo la CI: mai a mano.

Prima la CI scriveva il tag su `cloud`: quasi un commit su tre era suo, e una modifica del
chart andava in produzione prima dei test.

## Tornare indietro

**Non** puntare ArgoCD a `cloud`: li' il tag e' un segnaposto. Un rilascio sbagliato si
annulla fermando ArgoCD su quello prima:

```bash
git fetch origin && git log --first-parent --format='%H %cI %s' -5 origin/deploy
kubectl patch application -n argocd finance-alert --type merge \
  -p '{"spec":{"source":{"targetRevision":"<sha INTERO del rilascio buono su deploy>"}}}'
```

Finche' ArgoCD e' fermo su uno sha i rilasci nuovi non escono, e nessun semaforo lo dice.
Uscita la correzione, si rimette `"targetRevision":"deploy"`.

Per rinunciare del tutto al ramo: annullare la PR 52, aspettare il `bump` su `cloud`, e
solo allora `targetRevision: cloud`.

Una migrazione del database non torna indietro col codice.
