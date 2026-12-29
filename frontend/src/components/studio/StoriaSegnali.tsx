import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import type { CellaStoriaOut, StoriaSegnaliOut } from "@/api/schema.gen";
import { studio } from "@/api/studio";
import { Titolo } from "@/components/studio/parti";
import { QueryError } from "@/components/ui/query-error";
import { pct } from "@/lib/studio";
import { giorno, quotaPositivi, sedute, tono as coloreDirezione } from "@/lib/studioParti";

/* ─── «Sulla storia di X» (FA-208) ────────────────────────────────────────
 *
 * I detector di OGGI applicati alla storia lunga del titolo, contro la storia
 * dello stesso titolo. Nessuno ha visto quei segnali allora, e la frase che lo
 * dice sta sopra i numeri. Il calcolo dura minuti: la sezione nasce chiusa,
 * cosi' non ne parte nessuno da solo. */

/** Ogni quanto si ricontrolla un calcolo in corso o in attesa del suo turno. */
const ATTESA_MS = 10_000;

const VERDETTO: Record<NonNullable<CellaStoriaOut["verdetto"]>, string> = {
  non_concludente: "non concludente", compatibile_con_zero: "compatibile con zero",
  instabile: "instabile fra le due metà", diversa_dalla_base: "diversa dalla base",
};

/** La differenza delle medie letta nel verso del segnale: per un ribassista un
 *  prezzo salito piu' del solito e' «contro il segnale». */
function verso(differenza: number, ribassista: boolean): string {
  if (pct(differenza) === "0,0%") return "alla pari";
  return (differenza > 0) !== ribassista ? "a favore" : "contro il segnale";
}

function Cella({ c, proprio, ribassista }: { c: CellaStoriaOut; proprio: boolean; ribassista: boolean }) {
  const { condizione: casi, base } = c;
  const media = (v: number | null) => <span className={coloreDirezione(v)}>{pct(v)}</span>;
  return (
    <div role="group" aria-label={sedute(c.orizzonte)} className="min-w-0 rounded-md bg-muted/40 p-2 text-xs tabular-nums">
      <p className="text-muted-foreground">
        {sedute(c.orizzonte)}{proprio && <span className="font-semibold text-foreground"> · proprio</span>}
      </p>
      {/* Ogni campione sta nel blocco dei suoi numeri: in fondo alla cella
          quello dei casi si leggeva come quello della base. */}
      <div role="group" aria-label="Dopo il segnale" className="mt-1">
        <p className="text-muted-foreground">Dopo il segnale</p>
        {casi.casi === 0 ? <p className="text-sm font-semibold">nessun caso</p> : (
          <>
            <p className="text-sm font-semibold">
              media {media(casi.media)} · mediana {media(casi.mediana)}
            </p>
            <p>in positivo {quotaPositivi(casi)}</p>
            <p className="text-muted-foreground">{casi.casi} casi · {casi.finestre} fin.</p>
          </>
        )}
      </div>
      <div role="group" aria-label="Sempre" className="mt-1">
        <p className="text-muted-foreground">Sempre</p>
        <p>media {pct(base.media)} · mediana {pct(base.mediana)}</p>
        <p className="text-muted-foreground">{base.casi} giorni · {base.finestre} fin.</p>
      </div>
      {proprio && c.differenza != null && (
        <p className="mt-1">
          <span className="font-semibold">Medie: {pct(c.differenza)} {verso(c.differenza, ribassista)}</span>
          {c.intervallo_differenza && (
            <span className="block text-muted-foreground">
              IC 95%: da {pct(c.intervallo_differenza[0])} a {pct(c.intervallo_differenza[1])}
            </span>
          )}
        </p>
      )}
      {proprio && c.verdetto && <p className="font-semibold">{VERDETTO[c.verdetto]}</p>}
    </div>
  );
}

function Risposta({ r, riprova, riprovando, errore }: {
  r: StoriaSegnaliOut; riprova: () => void; riprovando: boolean; errore: boolean;
}) {
  if (r.stato === "in_preparazione") {
    return <p className="text-sm">Sto rileggendo la storia di {r.simbolo}: servono alcuni minuti. Puoi chiudere la pagina.</p>;
  }
  if (r.stato === "occupato") {
    return <p className="text-sm">Sto calcolando la storia di un altro titolo: questo parte appena finisce, se lasci la pagina aperta.</p>;
  }
  if (r.stato === "non_calcolato") return <p className="text-sm">Non ancora calcolato.</p>;
  if (r.stato === "fallito") {
    return (
      <p className="flex flex-wrap items-center gap-2 text-sm">
        Il calcolo non è riuscito.
        <button type="button" onClick={riprova} disabled={riprovando}
          className="min-h-10 rounded-md border px-3 font-semibold hover:bg-accent disabled:opacity-50">
          Riprova
        </button>
        {errore && <span role="alert">La richiesta di riprovare non è arrivata al server.</span>}
      </p>
    );
  }
  return (
    <>
      {r.dal && r.al && (
        <p className="text-sm">
          I detector di oggi applicati alle barre dal {giorno(r.dal)} al {giorno(r.al)}: nessuno ha visto questi
          segnali allora. Le regole sono state scelte anche guardando questa storia, quindi i numeri sono
          probabilmente più favorevoli di quanto sarebbero stati dal vivo.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        E {r.simbolo} è fra i titoli sopravvissuti fino a oggi. Il confronto è con la storia dello stesso titolo, sul
        rendimento del prezzo. Questi numeri non si sommano a quelli dei segnali emessi qui sopra, che si confrontano
        con cinque titoli simili.
      </p>
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        {r.celle.map((c) => (
          <Cella key={c.orizzonte} c={c} proprio={c.orizzonte === r.orizzonte_proprio} ribassista={r.tono === "bear"} />
        ))}
      </div>
    </>
  );
}

function Contenuto({ simbolo, detector, tono }: { simbolo: string; detector: string; tono: string }) {
  const qc = useQueryClient();
  const chiave = ["studio", "storia_segnali", simbolo, detector, tono];
  const q = useQuery({
    queryKey: chiave,
    queryFn: ({ signal }) => studio.storiaSegnali({ simbolo, detector, tono }, signal),
    refetchInterval: (query) => {
      const stato = query.state.data?.stato;
      return stato === "in_preparazione" || stato === "occupato" ? ATTESA_MS : false;
    },
  });
  const riprova = useMutation({
    mutationFn: () => studio.storiaSegnali({ simbolo, detector, tono, riprova: 1 }),
    onSuccess: (r) => qc.setQueryData(chiave, r),
  });
  // A risultato pronto il server conta il tentativo: si rilegge l'avviso delle varianti.
  const pronto = q.data?.stato === "pronto";
  useEffect(() => {
    if (pronto) void qc.invalidateQueries({ queryKey: ["studio", "tentativi"] });
  }, [pronto, qc]);

  if (q.isError && q.error instanceof ApiError && q.error.status === 422) {
    return <p className="text-sm text-muted-foreground">Non si può rileggere: {q.error.detail}.</p>;
  }
  if (q.isError) return <QueryError message="della storia lunga" errore={q.error} onRetry={q.refetch} isRetrying={q.isFetching} />;
  if (!q.data) return <div className="h-24 animate-pulse rounded-md bg-muted/40" aria-hidden />;
  return <Risposta r={q.data} riprova={() => riprova.mutate()} riprovando={riprova.isPending} errore={riprova.isError} />;
}

/** `tono` null = i due versi insieme: qui bisogna sceglierne uno, perche' la
 *  base e' la stessa per entrambi. */
export function StoriaSegnali({ simbolo, detector, tono }: { simbolo: string; detector: string; tono: string | null }) {
  const [sp, setSp] = useSearchParams();
  const aperta = sp.get("storia") === "1";
  const [scelto, setScelto] = useState<"bull" | "bear" | null>(null);
  const alterna = () => {
    const n = new URLSearchParams(sp);
    if (aperta) n.delete("storia");
    else n.set("storia", "1");
    setSp(n, { replace: true });
  };
  const verso = tono ?? scelto;
  const Freccia = aperta ? ChevronDown : ChevronRight;
  return (
    <section className="space-y-2">
      <Titolo>Sulla storia di {simbolo}</Titolo>
      <button type="button" onClick={alterna} aria-expanded={aperta}
        className="flex min-h-10 items-center gap-1.5 rounded-md border px-3 text-sm font-semibold hover:bg-accent">
        <Freccia className="h-4 w-4" aria-hidden />
        Rileggi la storia lunga
      </button>
      {aperta && tono === null && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Quale verso?</span>
          {([["bull", "Rialzisti"], ["bear", "Ribassisti"]] as const).map(([v, nome]) => (
            <button key={v} type="button" onClick={() => setScelto(v)} aria-pressed={scelto === v}
              className="min-h-10 rounded-md border px-3 hover:bg-accent aria-pressed:bg-accent aria-pressed:font-semibold">
              {nome}
            </button>
          ))}
        </div>
      )}
      {aperta && verso && <Contenuto key={`${simbolo}-${detector}-${verso}`} simbolo={simbolo} detector={detector} tono={verso} />}
    </section>
  );
}
