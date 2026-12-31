#!/bin/sh
# Pubblica su `deploy` il codice verificato dalla CI, col tag della sua immagine.
#
#   scripts/ci/ramo-deploy.sh <sha intero del commit di cloud>
#
# Ogni commit di `deploy` e' una copia INTERA dell'albero di <sha>, con la sola riga
# `tag:` di values-oci.yaml cambiata. Ha due genitori: il rilascio precedente e <sha>.
# Percio' `git log --first-parent deploy` e' l'elenco dei rilasci, e «questo commit e'
# uscito?» e' `git merge-base --is-ancestor <commit> origin/deploy`.
#
# Non tocca ne' l'indice ne' i file della copia di lavoro. Mai force: se il ramo si e'
# mosso nel frattempo si rilegge e si riprova.
# Passaggio e ritorno indietro: docs/runbooks/ramo-deploy.md.
set -eu

SHA=${1:?uso: ramo-deploy.sh <sha intero>}
FILE=charts/finance-alert/values-oci.yaml
RIF=refs/remotes/origin/deploy

case $SHA in *[!0-9a-f]*) echo "sha non valido: $SHA" >&2; exit 1 ;; esac
[ ${#SHA} -eq 40 ] || { echo "serve lo sha intero: $SHA" >&2; exit 1; }
git cat-file -e "$SHA^{commit}"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

git show "$SHA:$FILE" > "$TMP/prima"
# Una riga sola, o il tag finirebbe nel posto sbagliato (o in nessuno) in silenzio.
N=$(grep -c '^  tag: ' "$TMP/prima" || true)
[ "$N" = 1 ] || { echo "attesa una riga 'tag:' in $FILE, trovate $N" >&2; exit 1; }
sed "s/^  tag: .*/  tag: \"$SHA\"/" "$TMP/prima" > "$TMP/dopo"

for i in 1 2 3 4 5; do
  if git ls-remote --exit-code origin refs/heads/deploy > /dev/null; then
    git fetch -q origin "+refs/heads/deploy:$RIF"
    # Una run vecchia rieseguita non deve riportare indietro la produzione.
    if git merge-base --is-ancestor "$SHA" "$RIF"; then
      echo "$SHA e' gia' uscito: niente da fare"
      exit 0
    fi
    set -- -p "$(git rev-parse "$RIF")" -p "$SHA"
  else
    rc=$?
    # 2 = il ramo non esiste ancora. Ogni altro codice e' un guasto di rete, e va
    # riprovato: scambiarlo per «ramo assente» ricomincerebbe la storia da capo.
    if [ "$rc" != 2 ]; then
      echo "tentativo $i: origin non risponde (rc=$rc)" >&2
      sleep "${ATTESA:-$((i * 5))}"
      continue
    fi
    set -- -p "$SHA"
  fi

  BLOB=$(git hash-object -w --stdin < "$TMP/dopo")
  GIT_INDEX_FILE="$TMP/indice" git read-tree "$SHA"
  GIT_INDEX_FILE="$TMP/indice" git update-index --cacheinfo "100644,$BLOB,$FILE"
  ALBERO=$(GIT_INDEX_FILE="$TMP/indice" git write-tree)
  NUOVO=$(printf 'chore(cd): image %s [skip ci]\n\n%s\n' "$SHA" "$(git log -1 --format=%s "$SHA")" \
    | git commit-tree "$ALBERO" "$@")

  if git push -q origin "$NUOVO:refs/heads/deploy"; then
    echo "deploy -> $NUOVO (immagine $SHA)"
    exit 0
  fi
  echo "tentativo $i: push respinto, rileggo e riprovo" >&2
  sleep "${ATTESA:-$((i * 5))}"
done
echo "::error::ramo deploy non aggiornato dopo 5 tentativi"
exit 1
