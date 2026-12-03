import type { Cono } from "@/api/studio";
import { Scheletro, Tessere, Titolo } from "@/components/studio/parti";
import { GraficoSvg } from "@/components/ui/grafico-svg";
import { NEUTRO } from "@/lib/coloriGrafico";
import { numero } from "@/lib/numeri";
import { pct } from "@/lib/studio";
import { tono } from "@/lib/studioParti";

/* ─── Il cono dei movimenti (F7, 2026-12-03) ──────────────────────────────
 *
 * Per ogni k da 1 all'orizzonte, i percentili del rendimento a k sedute su
 * tutta la storia: quanto si e' mosso il prezzo, non quanto si muovera'. Le
 * finestre si sovrappongono, quindi il numero da leggere accanto e' quello
 * delle finestre disgiunte. Serve a misurare una distanza (uno stop, un
 * obiettivo) contro i movimenti normali del titolo. */

export function RisultatoCono({ r }: { r: Cono }) {
  const ultimo = r.punti[r.punti.length - 1];
  if (!ultimo) return <p className="text-sm text-muted-foreground">Storia troppo corta per {r.orizzonte} sedute.</p>;
  const livello = (v: number) => numero(v, v >= 100 ? 0 : 2);
  return (
    <Scheletro
      frase={<>
        I rendimenti di {r.simbolo} a 1-{r.orizzonte} sedute in tutta la sua storia: {r.finestre_disgiunte} finestre
        disgiunte di {r.orizzonte} sedute. Descrive il passato, non lo prevede.
      </>}
      numeri={<Tessere tessere={[
        { nome: "Mediana", valore: pct(ultimo.p50, 1), tono: tono(ultimo.p50), sotto: `a ${r.orizzonte} sedute` },
        { nome: "Metà centrale", valore: `${pct(ultimo.p25, 1)} / ${pct(ultimo.p75, 1)}`, sotto: "25° e 75° percentile" },
        { nome: "Nove su dieci", valore: `${pct(ultimo.p5, 1)} / ${pct(ultimo.p95, 1)}`, sotto: "5° e 95° percentile" },
        r.oggi
          ? { nome: "Da oggi", valore: `${livello(r.oggi.livelli.p5)} – ${livello(r.oggi.livelli.p95)}`,
              sotto: `chiusura ${livello(r.oggi.chiusura)}, mediana ${livello(r.oggi.livelli.p50)}` }
          : { nome: "Finestre", valore: String(r.finestre_disgiunte), sotto: "disgiunte" },
      ]} />}
      grafico={<>
        <Titolo>Cono</Titolo>
        <div className="h-[220px] xl:h-[300px]">
          <GraficoSvg dati={r.punti} x={(p) => String(p.seduta)} formatoY={(v) => pct(v, 0)}
            etichetta={`Percentili del rendimento di ${r.simbolo} a 1-${r.orizzonte} sedute`}
            riferimenti={[{ y: 0, tratteggio: "2 2" }]}
            bande={[
              { chiave: "esterna", da: (p) => p.p5, a: (p) => p.p95, colore: "hsl(var(--primary))", opacita: 0.12 },
              { chiave: "interna", da: (p) => p.p25, a: (p) => p.p75, colore: "hsl(var(--primary))", opacita: 0.25 },
            ]}
            tooltip={(p) => (
              <span className="tabular-nums">
                {p.seduta} sedute · mediana {pct(p.p50, 1)} · da {pct(p.p5, 1)} a {pct(p.p95, 1)}
              </span>
            )}
            serie={[{ chiave: "p50", nome: "Mediana", valore: (p) => p.p50, colore: NEUTRO, spessore: 2 }]} />
        </div>
        <p className="text-xs text-muted-foreground">
          Banda chiara: nove casi su dieci (dal 5° al 95° percentile); banda scura: la metà centrale; linea: la mediana.
          Sull&apos;asse orizzontale le sedute.
        </p>
      </>}
    />
  );
}
