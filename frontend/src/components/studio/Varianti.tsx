import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Layers, X } from "lucide-react";
import { Link } from "react-router-dom";

import { studio } from "@/api/studio";
import { Avviso } from "@/components/studio/parti";
import { CHIAVE_SALVATI, fraseVarianti, fraseVariantiLegame, fraseVariantiSegnali } from "@/lib/studioVarianti";
import { ICONA_COLONNA, TESTATA_COLONNA } from "@/lib/stileScheda";

/* FA-200: il presidio contro la ricerca del rumore, e gli studi salvati. */

/** Sotto il verdetto: quante varianti della stessa domanda sono state
 *  provate, e la probabilita' che almeno una esca «diversa» per caso. Niente
 *  sotto le due varianti, e niente se il conteggio non arriva: e' un presidio,
 *  non un pezzo del risultato. `chiave` e' la domanda intera (l'URL), cosi' il
 *  conteggio si rilegge dopo ogni calcolo nuovo. */
export function AvvisoVarianti({ simbolo, modello, chiave }: { simbolo: string; modello: string; chiave: string }) {
  const q = useQuery({
    queryKey: ["studio", "tentativi", simbolo, modello, chiave],
    queryFn: ({ signal }) => studio.tentativi({ simbolo, modello }, signal),
  });
  // Le domande senza base ne' verdetto hanno la loro frase, senza probabilita'.
  const propria = { dopo_segnale: fraseVariantiSegnali, legame: fraseVariantiLegame }[modello];
  const frase = q.data ? (propria ?? fraseVarianti)(q.data) : null;
  if (!frase) return null;
  return (
    <Avviso titolo="Più varianti della stessa domanda" livello="attenzione" icona={Layers}>
      {" "}— <span>{frase}</span>
      {!propria && (
        <span className="text-muted-foreground">
          {" "}(1 − 0,95ⁿ: un&apos;approssimazione che tratta le prove come indipendenti; soglie vicine guardano quasi
          gli stessi casi.)
        </span>
      )}
    </Avviso>
  );
}

/** Gli studi salvati, nella colonna della domanda. Si riaprono dal loro URL. */
export function StudiSalvati() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: CHIAVE_SALVATI, queryFn: ({ signal }) => studio.salvati(signal) });
  const cancella = useMutation({
    mutationFn: (id: number) => studio.cancellaSalvato(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: CHIAVE_SALVATI }),
  });
  const lista = q.data ?? [];
  if (lista.length === 0) return null;
  return (
    <nav aria-label="Studi salvati" className="space-y-1.5 border-t pt-3">
      <span className={TESTATA_COLONNA}>
        <Bookmark className={ICONA_COLONNA} aria-hidden />
        Salvati
      </span>
      <ul className="space-y-0.5">
        {lista.map((s) => (
          <li key={s.id} className="flex items-center gap-1">
            <Link to={`/studio?${new URLSearchParams(s.parametri).toString()}`}
              className="block min-w-0 flex-1 truncate rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
              {s.nome}
            </Link>
            {/* Uno studio salvato e' scritto a mano e non si ricostruisce: la X
                sta accanto al link, e su telefono un tocco sbagliato basta. */}
            <button type="button" disabled={cancella.isPending}
              onClick={() => {
                if (window.confirm(`Eliminare lo studio salvato «${s.nome}»? Non si recupera.`)) cancella.mutate(s.id);
              }}
              aria-label={`Elimina lo studio salvato «${s.nome}»`} title="Elimina"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50">
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
