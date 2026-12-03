import { AlertTriangle, CheckCircle2, CircleDashed } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { Confronto, Fascia, Misura } from "@/api/studio";
import { InfoHint } from "@/components/ui/info-hint";
import { useIsPhone } from "@/hooks/useMediaQuery";
import { NEUTRO } from "@/lib/coloriGrafico";
import { TESTATA_COLONNA } from "@/lib/stileScheda";
import { intervallo, pct, posizioneSulleFasce } from "@/lib/studio";
import { quotaPositivi, SPIEGAZIONI, tono } from "@/lib/studioParti";
import { cn } from "@/lib/utils";

/* ─── I pezzi comuni a tutte le domande dello Studio (2026-12-03) ─────────
 *
 * Le cinque domande sono nate una alla volta e ognuna si era fatta i propri
 * riquadri, il proprio avviso e i propri titoli: cinque domande, quattro
 * impaginazioni. Qui c'e' un proprietario solo, e `Scheletro` fissa l'ordine
 * di lettura per tutte: la domanda, il verdetto, i numeri contro la base, il
 * grafico, e sotto i dettagli. */

/** Il titolo di una sezione: l'intestazione di colonna delle schede della
 *  home, con una riga sottile. Resta un h2: h1 → h2 senza salti. */
export function Titolo({ children }: { children: ReactNode }) {
  return (
    <h2 className={cn(TESTATA_COLONNA, "gap-2")}>
      <span className="shrink-0">{children}</span>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </h2>
  );
}

export type Tessera = { nome: string; valore: string; sotto?: ReactNode; tono?: string; aiuto?: string };

/** I numeri in testa al risultato, ciascuno con la riga che lo confronta. */
export function Tessere({ tessere }: { tessere: Tessera[] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {tessere.map((t) => (
        <div key={t.nome} className="rounded-lg border bg-gradient-to-b from-muted/40 to-transparent px-3 py-2">
          <dt className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <span className="min-w-0 truncate">{t.nome}</span>
            {t.aiuto && <InfoHint label={t.nome} text={t.aiuto} />}
          </dt>
          <dd className={cn("text-xl font-bold tabular-nums leading-tight", t.tono)}>{t.valore}</dd>
          {t.sotto != null && <dd className="text-xs tabular-nums text-muted-foreground">{t.sotto}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** Mediana, media, quota positiva e campione, ciascuno accanto alla base. */
export function Riepilogo({ cond, base, etichetta }: { cond: Misura; base: Misura; etichetta: string }) {
  if (cond.casi === 0) return null;
  return (
    <Tessere tessere={[
      { nome: `Mediana ${etichetta}`, valore: pct(cond.mediana, 1), sotto: <>base {pct(base.mediana, 1)}</>, tono: tono(cond.mediana), aiuto: SPIEGAZIONI.base },
      { nome: "Media", valore: pct(cond.media, 1), sotto: <>base {pct(base.media, 1)} · <span title="Intervallo della media al 95%">{intervallo(cond)}</span></>, tono: tono(cond.media) },
      { nome: "In positivo", valore: quotaPositivi(cond), sotto: <>base {quotaPositivi(base)}</> },
      { nome: "Campione", valore: `${cond.casi} casi`, sotto: `${cond.finestre} finestre indip.`, aiuto: SPIEGAZIONI.finestre },
    ]} />
  );
}

/** Una banda d'avviso in testa al risultato: il verdetto, o la sua assenza. */
export function Avviso({ titolo, children, livello, icona: Icona }: {
  titolo: string; children?: ReactNode; livello: "attenzione" | "neutro" | "esce"; icona: LucideIcon;
}) {
  const stile = {
    attenzione: ["border-amber-500/50 bg-amber-50 dark:bg-amber-950/30", "text-amber-700 dark:text-amber-300"],
    neutro: ["border-border bg-muted/40", "text-muted-foreground"],
    esce: ["border-sky-500/50 bg-sky-50 dark:bg-sky-950/30", "text-sky-700 dark:text-sky-300"],
  }[livello];
  return (
    <div className={cn("flex gap-2.5 rounded-lg border px-3 py-2.5 text-sm", stile[0])}>
      <Icona className={cn("mt-0.5 h-4 w-4 shrink-0", stile[1])} aria-hidden />
      <div className="min-w-0">
        <strong>{titolo}</strong>
        {children}
      </div>
    </div>
  );
}

/** Il verdetto (D-84): quattro stati, mai «conviene». */
const VERDETTO: Record<Confronto["verdetto"], { titolo: string; livello: "attenzione" | "neutro" | "esce"; icona: LucideIcon }> = {
  non_concludente: { titolo: "Non concludente", livello: "attenzione", icona: AlertTriangle },
  compatibile_con_zero: { titolo: "Compatibile con zero", livello: "neutro", icona: CircleDashed },
  instabile: { titolo: "Non regge nelle due metà", livello: "attenzione", icona: AlertTriangle },
  diversa_dalla_base: { titolo: "Diversa dalla base", livello: "esce", icona: CheckCircle2 },
};

export function RigaVerdetto({ c, finestre }: { c: Confronto; finestre: number }) {
  const v = VERDETTO[c.verdetto];
  const iv = c.intervallo_differenza;
  const perche =
    c.verdetto === "non_concludente"
      ? finestre < 20
        ? `${finestre} finestre indipendenti: ne servono almeno 20 per dire qualcosa.`
        : "l'intervallo non è stimabile."
      : c.verdetto === "compatibile_con_zero"
        ? "l'intervallo della differenza contiene lo zero: potrebbe essere caso."
        : c.verdetto === "instabile"
          ? "nel complesso esclude lo zero, ma nelle due metà della storia la differenza cambia segno."
          : "l'intervallo della differenza esclude lo zero e regge nelle due metà. Descrive il passato, non lo prevede.";
  const st = c.stabilita;
  return (
    <Avviso titolo={v.titolo} livello={v.livello} icona={v.icona}>
      {" "}— {perche}
      {c.differenza != null && (
        <div className="mt-0.5 text-xs text-muted-foreground">
          Differenza dalla base{" "}
          <span className={cn("tabular-nums", c.verdetto === "diversa_dalla_base" && "font-semibold text-foreground")}>
            {pct(c.differenza, 2)}
          </span>
          {iv && <span className="tabular-nums"> (da {pct(iv[0], 2)} a {pct(iv[1], 2)}, 95%)</span>}
        </div>
      )}
      {st && (st.prima != null || st.seconda != null) && (
        <div className="text-xs text-muted-foreground tabular-nums">
          {/* F4: la stessa differenza sulla prima e sulla seconda metà della storia. */}
          Prima metà {pct(st.prima, 2)} · seconda metà {pct(st.seconda, 2)}
        </div>
      )}
    </Avviso>
  );
}

function RigaMisura({ nome, m, prima }: { nome: string; m: Misura; prima: boolean }) {
  return (
    <tr className={cn("border-b last:border-0", prima && "bg-primary/[0.04]")}>
      <td className={cn("py-1.5 pl-3 pr-3", prima ? "font-semibold" : "font-medium text-muted-foreground")}>{nome}</td>
      <td className="py-1.5 pr-3 text-right tabular-nums">{m.casi}</td>
      <td className="py-1.5 pr-3 text-right tabular-nums">{m.finestre}</td>
      <td className={cn("py-1.5 pr-3 text-right font-semibold tabular-nums", tono(m.media))}>{pct(m.media, 2)}</td>
      <td className={cn("py-1.5 pr-3 text-right tabular-nums", tono(m.mediana))}>{pct(m.mediana, 2)}</td>
      <td className="py-1.5 pr-3 text-right tabular-nums">{quotaPositivi(m)}</td>
      <td className="py-1.5 pr-3 text-xs text-muted-foreground">{intervallo(m)}</td>
    </tr>
  );
}

export function TabellaMisure({ righe }: { righe: [string, Misura][] }) {
  const isPhone = useIsPhone();
  if (isPhone) {
    // D-87: a 375px la tabella era larga 560 e scorreva di lato. Una scheda per riga.
    return (
      <ul className="space-y-2">
        {righe.map(([n, m]) => (
          <li key={n} className="rounded-md border p-2 text-sm">
            <div className="font-medium">{n}</div>
            <dl className="mt-1 grid grid-cols-3 gap-x-2 gap-y-1 text-xs">
              <div><dt className="text-muted-foreground">Media</dt><dd className="font-semibold tabular-nums">{pct(m.media, 2)}</dd></div>
              <div><dt className="text-muted-foreground">Mediana</dt><dd className="tabular-nums">{pct(m.mediana, 2)}</dd></div>
              <div><dt className="text-muted-foreground">Positivi</dt><dd className="tabular-nums">{quotaPositivi(m)}</dd></div>
              <div><dt className="text-muted-foreground">Casi</dt><dd className="tabular-nums">{m.casi}</dd></div>
              <div className="col-span-2"><dt className="text-muted-foreground">Finestre indip.</dt><dd className="tabular-nums">{m.finestre}</dd></div>
              <div className="col-span-3"><dt className="text-muted-foreground">Intervallo della media (95%)</dt><dd>{intervallo(m)}</dd></div>
            </dl>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="border-b bg-muted/30 text-left text-xs text-muted-foreground">
            <th className="py-1.5 pl-3 pr-3 font-medium" />
            <th className="py-1.5 pr-3 text-right font-medium">Casi</th>
            <th className="py-1.5 pr-3 text-right font-medium">Finestre indip.</th>
            <th className="py-1.5 pr-3 text-right font-medium">Media</th>
            <th className="py-1.5 pr-3 text-right font-medium">Mediana</th>
            <th className="py-1.5 pr-3 text-right font-medium">Positivi</th>
            <th className="py-1.5 pr-3 font-medium">Intervallo della media (95%)</th>
          </tr>
        </thead>
        <tbody>{righe.map(([n, m], i) => <RigaMisura key={n} nome={n} m={m} prima={i === 0 && righe.length === 2} />)}</tbody>
      </table>
    </div>
  );
}

/** Un blocco comprimibile in fondo al risultato: cio' che serve per
 *  verificare, non per leggere. Il contenuto resta montato (un link o una
 *  ricerca nella pagina lo trovano anche chiuso). */
export function Dettagli({ titolo, children, aperto = false }: { titolo: ReactNode; children: ReactNode; aperto?: boolean }) {
  return (
    <details className="group rounded-lg border" open={aperto}>
      <summary className="flex cursor-pointer select-none items-center gap-2 px-3 py-2 text-sm font-semibold marker:content-none">
        <span aria-hidden className="text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none">›</span>
        <span>{titolo}</span>
      </summary>
      <div className="space-y-3 border-t px-3 py-3">{children}</div>
    </details>
  );
}

/** La forma della distribuzione (F1): i percentili e l'istogramma specchiato. */
export function Distribuzione({ cond, base, fasce }: { cond: Misura; base: Misura; fasce?: Fascia[] }) {
  if (cond.casi === 0) return null;
  return (
    <section className="space-y-2" aria-label="Distribuzione">
      <Titolo>Distribuzione</Titolo>
      <dl className="grid grid-cols-3 gap-2 text-sm sm:grid-cols-5">
        {([["Peggiore", cond.peggiore], ["10° perc.", cond.p10], ["Mediana", cond.mediana], ["90° perc.", cond.p90], ["Migliore", cond.migliore]] as const).map(([n, v]) => (
          <div key={n} className="rounded-md bg-muted/30 px-2 py-1">
            <dt className="text-xs text-muted-foreground">{n}</dt>
            <dd className={cn("font-semibold tabular-nums", tono(v))}>{pct(v ?? null, 1)}</dd>
          </div>
        ))}
      </dl>
      {fasce && fasce.length > 0 && <Istogramma fasce={fasce} cond={cond} base={base} />}
      <p className="sr-only">
        Peggiore {pct(cond.peggiore ?? null, 1)}, mediana {pct(cond.mediana ?? null, 1)}, migliore {pct(cond.migliore ?? null, 1)};
        nella base la mediana è {pct(base.mediana ?? null, 1)}.
      </p>
    </section>
  );
}

/** FA-192, 2026-12-03: specchiato. La condizione sale dalla linea di mezzo,
 *  la base scende, sulla stessa griglia e sulla stessa scala: le due forme si
 *  confrontano senza barre da 7px affiancate. */
function Istogramma({ fasce, cond, base }: { fasce: Fascia[]; cond: Misura; base: Misura }) {
  const max = Math.max(0.0001, ...fasce.flatMap((f) => [f.condizione, f.base]));
  const L = fasce.length * 20;
  const MEZZO = 50;
  const ALT = 46;
  const zero = posizioneSulleFasce(0, fasce);
  const medCond = posizioneSulleFasce(cond.mediana, fasce);
  const medBase = posizioneSulleFasce(base.mediana, fasce);
  return (
    <figure>
      <svg viewBox={`0 0 ${L} 100`} className="h-28 w-full" preserveAspectRatio="none" role="img"
        aria-label="Quota dei casi per fascia di rendimento: sopra dopo la condizione, sotto in tutte le finestre">
        {fasce.map((f, i) => (
          <g key={i}>
            <rect x={i * 20 + 1} y={MEZZO - (f.condizione / max) * ALT} width={18} height={(f.condizione / max) * ALT}
              fill="hsl(var(--primary))" opacity={0.85} />
            <rect x={i * 20 + 1} y={MEZZO} width={18} height={(f.base / max) * ALT} fill={NEUTRO} opacity={0.55} />
          </g>
        ))}
        <line x1={0} x2={L} y1={MEZZO} y2={MEZZO} stroke="currentColor" className="text-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {zero != null && (
          <line x1={zero * L} x2={zero * L} y1={0} y2={100} stroke="currentColor" className="text-muted-foreground"
            strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
        )}
        {medCond != null && (
          <line x1={medCond * L} x2={medCond * L} y1={2} y2={MEZZO} stroke="hsl(var(--primary))" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        )}
        {medBase != null && (
          <line x1={medBase * L} x2={medBase * L} y1={MEZZO} y2={98} stroke={NEUTRO} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      <div className="relative mt-1 h-4 text-xs text-muted-foreground tabular-nums">
        <span className="absolute left-0">{pct(fasce[0].da, 1)}</span>
        {zero != null && zero > 0.12 && zero < 0.88 && (
          <span className="absolute -translate-x-1/2" style={{ left: `${zero * 100}%` }}>0</span>
        )}
        <span className="absolute right-0">{pct(fasce[fasce.length - 1].a, 1)}</span>
      </div>
      <figcaption className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        <span><span className="text-primary">■</span> sopra: dopo la condizione (linea: mediana {pct(cond.mediana ?? null, 1)})</span>
        <span><span style={{ color: NEUTRO }}>■</span> sotto: base (mediana {pct(base.mediana ?? null, 1)})</span>
        {zero != null && <span>tratteggio: zero</span>}
      </figcaption>
    </figure>
  );
}

/** L'ordine di lettura di ogni risposta. `affianco` sta accanto al grafico da
 *  xl in su (la distribuzione, o una seconda vista). */
export function Scheletro({ frase, verdetto, numeri, grafico, affianco, dettagli }: {
  frase?: ReactNode;
  verdetto?: ReactNode;
  numeri?: ReactNode;
  grafico?: ReactNode;
  affianco?: ReactNode;
  dettagli?: ReactNode;
}) {
  return (
    <div className="space-y-4">
      {/* 2026-12-03: la frase e' la risposta, quindi sta in evidenza: un
          riquadro col filo del colore primario, corpo piu' grande, e i
          numeri in grassetto ovunque la frase li metta. */}
      {frase && (
        <div className="rounded-lg border border-primary/25 border-l-4 border-l-primary bg-primary/[0.06] px-4 py-3">
          <span className="mb-1 block text-[0.6875rem] font-semibold uppercase tracking-wider text-primary">In sintesi</span>
          <p className="text-[0.95rem] leading-relaxed text-foreground [&_.tabular-nums]:font-semibold">{frase}</p>
        </div>
      )}
      {verdetto}
      {numeri}
      {(grafico || affianco) && (
        <div className={cn("grid gap-5", grafico && affianco && "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start")}>
          {grafico && <div className="min-w-0 space-y-2">{grafico}</div>}
          {affianco && <div className="min-w-0 space-y-2">{affianco}</div>}
        </div>
      )}
      {dettagli && <div className="space-y-2">{dettagli}</div>}
    </div>
  );
}
