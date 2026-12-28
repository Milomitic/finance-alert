import { Layers } from "lucide-react";
import { Link } from "react-router-dom";

import type { MultipliOut, VoceMultiploOut } from "@/api/schema.gen";
import type { DopoMovimento, Misura } from "@/api/studio";
import { Avviso, RigaVerdetto } from "@/components/studio/parti";
import { intervallo, pct } from "@/lib/studio";
import { quotaPositivi } from "@/lib/studioParti";

/* ─── FA-203: la stessa domanda su piu' simboli, uno accanto all'altro ────
 *
 * Una cella per simbolo con gli stessi numeri del modello singolo e il suo
 * verdetto; nessun verdetto «del gruppo». La striscia e' l'intervallo della
 * MEDIA su una scala sola, in colore neutro: confrontare simboli non e' una
 * direzione. La mediana si scrive a parte, perche' puo' cadere fuori
 * dall'intervallo della media. */

/** Sotto questo campione un tasso si scrive come frazione grezza. */
const CASI_PER_PERCENTUALE = 20;

/** La quota dei casi positivi: sotto il campione minimo, la frazione grezza. */
function quota(m: Misura): string {
  return m.casi < CASI_PER_PERCENTUALE && m.quota_positivi != null
    ? `${Math.round(m.quota_positivi * m.casi)} su ${m.casi}`
    : quotaPositivi(m);
}

/** «2/3/2020» da «2020-03-02», senza passare da un fuso orario. */
function giorno(iso: string): string {
  const [a, m, g] = iso.split("-");
  return `${Number(g)}/${Number(m)}/${a}`;
}

/** Dove cade `v` sulla scala comune, in percentuale della larghezza. */
function posizione(v: number, [da, a]: [number, number]): number {
  return a > da ? ((v - da) / (a - da)) * 100 : 50;
}

function Striscia({ media, iv, scala }: { media: number; iv: [number, number] | null | undefined; scala: [number, number] }) {
  const sinistra = posizione(iv?.[0] ?? media, scala);
  const larghezza = posizione(iv?.[1] ?? media, scala) - sinistra;
  return (
    <div>
      {/* Il margine tiene il punto dentro la cella anche agli estremi. */}
      <div className="px-1.5">
        <div role="img" className="relative h-4"
          aria-label={`Media ${pct(media)}${iv ? `, intervallo da ${pct(iv[0])} a ${pct(iv[1])}` : ""}, sulla scala comune da ${pct(scala[0])} a ${pct(scala[1])}`}>
          <div className="absolute inset-x-0 top-1/2 h-px bg-border" />
          {scala[0] < 0 && scala[1] > 0 && (
            <div className="absolute top-0 h-4 w-px bg-muted-foreground/60" style={{ left: `${posizione(0, scala)}%` }} />
          )}
          {iv && (
            <div data-testid="intervallo" className="absolute top-1.5 h-1 rounded-full bg-foreground/40"
              style={{ left: `${sinistra}%`, width: `${larghezza}%` }} />
          )}
          <div className="absolute top-1 h-2 w-2 -translate-x-1/2 rounded-full bg-foreground"
            style={{ left: `${posizione(media, scala)}%` }} />
        </div>
      </div>
      <div className="flex justify-between text-xs tabular-nums text-muted-foreground" aria-hidden>
        <span>{pct(scala[0])}</span>
        <span>{pct(scala[1])}</span>
      </div>
    </div>
  );
}

function Cella({ voce, nome, orizzonte, scala, rapporto, link }: {
  voce: VoceMultiploOut; nome: string; orizzonte: number; scala: [number, number] | null; rapporto: boolean;
  link: string;
}) {
  const r = voce.risultato as unknown as DopoMovimento | null | undefined;
  const c = r?.condizione;
  // Serve anche a zero casi: e' li' che spiega perche' la cella e' vuota.
  const soloContesto = r?.base_contesto ? (
    <p className="text-xs text-muted-foreground">
      Il solo contesto, in ogni giorno: mediana {pct(r.base_contesto.mediana)} su {r.base_contesto.casi} casi.
      {r.contesto && r.contesto.casi_esclusi_senza_dato > 0
        ? ` ${r.contesto.casi_esclusi_senza_dato} casi esclusi per mancanza del dato macro.` : ""}
    </p>
  ) : null;
  return (
    <section aria-label={nome} className="min-w-0 space-y-2 rounded-lg border p-3 text-sm">
      <h3 className="break-words font-mono text-base font-semibold">{nome}</h3>
      {!r || !c ? (
        <p className="text-muted-foreground">Non calcolato: {voce.errore}</p>
      ) : (
        <>
          {/* Le storie hanno lunghezze diverse: ogni cella dice la sua. */}
          {r.sedute_comuni != null && r.dal && r.al && (
            <p className="text-xs text-muted-foreground">
              {r.sedute_comuni} sedute{rapporto || r.netto ? " in comune" : ""}, dal {giorno(r.dal)} al {giorno(r.al)}
            </p>
          )}
          {c.casi === 0 || c.media == null ? (
            <>
              <p className="text-muted-foreground">
                {r.contesto ? "Nessun caso con questo contesto." : "Nessun caso nella sua storia."}
              </p>
              {soloContesto}
            </>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">{c.casi} casi, {c.finestre} finestre indipendenti</p>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 tabular-nums">
                <dt className="text-muted-foreground">Media a {orizzonte} sedute</dt>
                <dd className="text-right font-semibold">{pct(c.media)}</dd>
                <dt className="text-muted-foreground">Intervallo al 95%</dt>
                <dd className="text-right">{intervallo(c)}</dd>
                <dt className="text-muted-foreground">Mediana</dt>
                <dd className="text-right">{pct(c.mediana)}</dd>
                <dt className="text-muted-foreground">In positivo</dt>
                <dd className="text-right">
                  {quota(c)}
                  <span className="block text-xs text-muted-foreground">
                    base {quota(r.base)}{r.base.casi >= CASI_PER_PERCENTUALE ? ` su ${r.base.casi} casi` : ""}
                  </span>
                </dd>
                <dt className="text-muted-foreground">Media della base</dt>
                <dd className="text-right">{pct(r.base.media)}</dd>
                {r.base.finestre != null && (
                  <>
                    <dt className="text-muted-foreground">Finestre della base</dt>
                    <dd className="text-right">{r.base.finestre}</dd>
                  </>
                )}
              </dl>
              {scala && <Striscia media={c.media} iv={c.intervallo} scala={scala} />}
              {soloContesto}
              <RigaVerdetto c={r} finestre={c.finestre} />
            </>
          )}
          <Link to={link} className="inline-block text-xs font-medium text-primary underline underline-offset-2">
            Apri lo studio di {voce.simbolo}
          </Link>
        </>
      )}
    </section>
  );
}

export function RisultatoMultipli({ r, orizzonte, rapportoCon, linkDi }: {
  r: MultipliOut;
  orizzonte: number;
  /** Col rapporto, il nome del riferimento; assente sul prezzo. */
  rapportoCon?: string;
  /** L'URL della stessa domanda su quel simbolo solo. */
  linkDi: (simbolo: string) => string;
}) {
  const scala = r.scala && r.scala.length === 2 ? (r.scala as [number, number]) : null;
  const n = r.simboli_guardati;
  return (
    <div className="space-y-3">
      {(n > 1 || r.tentativi > 1) && (
        <Avviso titolo="Più tentativi, più occasioni" livello="attenzione" icona={Layers}>
          {" "}— <span>
            {[
              n > 1 ? `Hai guardato ${n} simboli: il migliore di ${n} è scelto dopo aver visto i numeri.` : "",
              r.tentativi > n ? `Su ${n > 1 ? "questi simboli" : "questo simbolo"} hai provato ${r.tentativi} varianti di questa domanda in ${r.giorni} giorni.` : "",
            ].filter(Boolean).join(" ")}
          </span>
        </Avviso>
      )}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {r.voci.map((v) => (
          <Cella key={v.simbolo} voce={v} orizzonte={orizzonte} scala={scala} rapporto={rapportoCon != null} link={linkDi(v.simbolo)}
            nome={rapportoCon ? `${v.simbolo} / ${rapportoCon}` : v.simbolo} />
        ))}
      </div>
    </div>
  );
}
