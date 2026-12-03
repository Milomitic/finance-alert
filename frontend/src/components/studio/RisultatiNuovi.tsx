import { AlertTriangle, CircleDashed } from "lucide-react";

import type { Cali, PrimoPassaggio } from "@/api/studio";
import { Avviso, Dettagli, Scheletro, Tessere, Titolo } from "@/components/studio/parti";
import { TabellaDivisa } from "@/components/studio/TabellaDivisa";
import { SPIEGAZIONI, tono } from "@/lib/studioParti";
import { GraficoSvg } from "@/components/ui/grafico-svg";
import { GIU } from "@/lib/coloriGrafico";
import { numero } from "@/lib/numeri";
import { pct } from "@/lib/studio";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";
import { cn } from "@/lib/utils";

/* ─── Le domande nuove dello Studio (FA-196, FA-198) ──────────────────────
 *
 * «Toccare prima»: su finestre storiche disgiunte, cosa e' stato toccato
 * prima, con gli intervalli di Wilson. «Cali e recuperi»: i cali oltre una
 * soglia, quanto ci hanno messo a rientrare, e dove sta il calo di oggi. */

function quota(k: number | undefined, n: number | undefined): string {
  if (k == null || !n) return "—";
  return `${Math.round((k / n) * 100)}%`;
}

function iv(i: [number, number] | undefined): string {
  return i ? `da ${Math.round(i[0] * 100)}% a ${Math.round(i[1] * 100)}%` : "";
}

export function RisultatoPrimoPassaggio({ r, orizzonte }: { r: PrimoPassaggio; orizzonte: number }) {
  if (!r.disponibile) return <p className="text-sm text-muted-foreground">Non calcolabile: {r.motivo}.</p>;
  const n = r.finestre ?? 0;
  const parti = [
    { nome: "prima l'obiettivo", k: r.target ?? 0, iv: r.intervallo_target, colore: "bg-emerald-500", testo: TESTO_SU },
    { nome: "prima lo stop", k: r.stop ?? 0, iv: r.intervallo_stop, colore: "bg-rose-500", testo: TESTO_GIU },
    { nome: "nessuno dei due", k: r.nessuno ?? 0, iv: r.intervallo_nessuno, colore: "bg-muted-foreground/40", testo: "" },
  ];
  return (
    <Scheletro
      verdetto={r.verdetto === "non_concludente" ? (
        <Avviso titolo="Non concludente" livello="attenzione" icona={AlertTriangle}>
          {" "}— {n} finestre indipendenti: ne servono almeno 20 per dire qualcosa.
        </Avviso>
      ) : (
        <Avviso titolo="Descritto" livello="neutro" icona={CircleDashed}>
          {" "}— {n} finestre di {orizzonte} sedute che non si sovrappongono, dal {data(r.dal ?? null)} al {data(r.al ?? null)}.
          È la storia del titolo con queste distanze, non una probabilità per domani.
        </Avviso>
      )}
      numeri={<Tessere tessere={[
        ...parti.map((p) => ({ nome: p.nome, valore: quota(p.k, n), sotto: `${p.k} su ${n} · ${iv(p.iv)}`, tono: p.testo })),
        // F8: il risultato in R (R = la distanza dello stop), con le finestre
        // senza tocco al loro rendimento finale. Accanto, la quota di
        // obiettivi che darebbe un prezzo senza deriva: il confronto onesto.
        r.r_atteso != null
          ? { nome: "Risultato medio", valore: `${r.r_atteso > 0 ? "+" : r.r_atteso < 0 ? "−" : ""}${numero(Math.abs(r.r_atteso), 2)} R`,
              tono: tono(r.r_atteso),
              sotto: r.quota_target_casuale != null
                ? `a caso ${Math.round(r.quota_target_casuale * 100)}% obiettivo · rapporto ${numero(r.rapporto_r ?? 0, 1)}`
                : undefined,
              aiuto: "La media per finestra in multipli di R, la distanza dello stop: +1 R è un obiettivo pieno a pari distanza, −1 R uno stop. Le finestre senza tocco contano col loro rendimento finale. «A caso» è la quota di obiettivi che darebbe un prezzo che non sale né scende in media: è il numero da battere." }
          : { nome: "Campione", valore: `${n} finestre`, sotto: "disgiunte", aiuto: SPIEGAZIONI.finestre },
      ]} />}
      grafico={<>
        <Titolo>Come sono finite le finestre</Titolo>
        <div className="flex h-5 overflow-hidden rounded-full" role="img"
          aria-label={parti.map((p) => `${p.nome} ${quota(p.k, n)}`).join(", ")}>
          {parti.map((p) => <div key={p.nome} className={p.colore} style={{ width: `${n ? (p.k / n) * 100 : 0}%` }} />)}
        </div>
        <p className="text-xs text-muted-foreground">
          Obiettivo e stop nella stessa seduta contano come stop.
          {r.verdetto === "non_concludente" && " È la storia del titolo con queste distanze, non una probabilità per domani."}
        </p>
      </>}
    />
  );
}

function data(iso: string | null): string {
  if (!iso) return "—";
  const [a, m, g] = iso.split("-");
  return `${Number(g)}/${Number(m)}/${a}`;
}

/** G4: il fondo di ogni calo oltre soglia, sul punto piu' vicino della curva
 *  (la curva e' campionata a ~600 punti, quindi il giorno esatto puo' mancare). */
function fondiSullaCurva(r: Cali): Set<Cali["sott_acqua"][number]> {
  const out = new Set<Cali["sott_acqua"][number]>();
  for (const e of r.episodi) {
    const p = r.sott_acqua.find((q) => q.data >= e.minimo);
    if (p) out.add(p);
  }
  return out;
}

export function RisultatoCali({ r }: { r: Cali }) {
  const fondi = fondiSullaCurva(r);
  return (
    <Scheletro
      frase={r.corrente ? (
        <>
          Oggi {r.simbolo} è{" "}
          <strong className="tabular-nums">{pct(r.corrente.profondita, 1)}</strong> sotto il massimo del {data(r.corrente.picco)}
          {r.cali_passati != null && r.meno_profondi_del_corrente != null && r.cali_passati > 0 && (
            <>: un calo più profondo di <strong className="tabular-nums">{r.meno_profondi_del_corrente}</strong> dei{" "}
              {r.cali_passati} cali passati oltre il {r.soglia_pct}% dal {data(r.dal)}
              {r.episodi_piu_profondi_del_corrente === 0
                ? ", il più profondo di tutti"
                : <> (più profondi: <span className="tabular-nums">{r.episodi_piu_profondi_del_corrente}</span>)</>}</>
          )}. Descrive il passato, non lo prevede.
        </>
      ) : undefined}
      numeri={<Tessere tessere={[
        { nome: "Cali oltre la soglia", valore: String(r.numero), sotto: `dal ${data(r.dal)}` },
        { nome: "Profondità tipica", valore: pct(r.profondita_mediana, 1), tono: tono(r.profondita_mediana), sotto: "mediana" },
        { nome: "Discesa tipica", valore: r.sedute_discesa_mediane == null ? "—" : `${Math.round(r.sedute_discesa_mediane)} sedute`, sotto: "dal massimo al minimo" },
        { nome: "Recupero tipico", valore: r.sedute_recupero_mediane == null ? "—" : `${Math.round(r.sedute_recupero_mediane)} sedute`, sotto: `${r.recuperati} su ${r.numero} recuperati` },
      ]} />}
      grafico={<>
        <Titolo>Sott&apos;acqua</Titolo>
        <div className="h-[180px] sm:h-[220px] xl:h-[280px]">
          <GraficoSvg dati={r.sott_acqua} x={(p) => p.data} formatoX={(d) => d.slice(0, 4)} formatoY={(v) => pct(v, 0)}
            riferimenti={[{ y: -r.soglia_pct / 100, tratteggio: "4 3", colore: GIU }]}
            bande={[{ chiave: "sotto", da: (p) => p.valore, a: () => 0, colore: GIU, opacita: 0.25 }]}
            etichetta={`Distanza di ${r.simbolo} dal massimo precedente, nel tempo`}
            tooltip={(p) => <span className="tabular-nums">{data(p.data)} · {pct(p.valore, 1)}</span>}
            serie={[
              { chiave: "valore", nome: "Dal massimo", valore: (p) => p.valore, colore: GIU, spessore: 1 },
              { chiave: "fondo", nome: "Fondo di un calo", tipo: "punti", colore: GIU,
                valore: (p) => (fondi.has(p) ? p.valore : null) },
            ]} />
        </div>
        <p className="text-xs text-muted-foreground">
          Quanto il prezzo era sotto il massimo raggiunto fino a quel giorno. Tratteggio: la soglia del {r.soglia_pct}%;
          punti: il fondo di ciascuno dei {r.numero} cali. L&apos;ultimo punto della curva è oggi.
        </p>
      </>}
      dettagli={r.episodi.length > 0 ? (
        <Dettagli titolo={`I ${r.episodi.length} cali, dal più recente`} aperto>
          {/* Dal piu' recente, per data del massimo: non si conta sull'ordine
              in cui arrivano dal server. */}
          <TabellaDivisa
            righe={[...r.episodi].sort((a, b) => b.picco.localeCompare(a.picco))}
            intestazione={<>
              <th className="py-1 pr-2 font-medium">Massimo</th>
              <th className="py-1 pr-2 font-medium">Minimo</th>
              <th className="py-1 pr-2 text-right font-medium">Calo</th>
              <th className="py-1 pr-2 text-right font-medium">Discesa</th>
              <th className="py-1 text-right font-medium">Recupero</th>
            </>}
            riga={(e) => (
              <tr key={e.picco} className="border-b last:border-0">
                <td className="py-1 pr-2">{data(e.picco)}</td>
                <td className="py-1 pr-2">{data(e.minimo)}</td>
                <td className={cn("py-1 pr-2 text-right font-semibold", TESTO_GIU)}>{pct(e.profondita, 1)}</td>
                <td className="py-1 pr-2 text-right">{e.sedute_discesa} sedute</td>
                <td className="py-1 text-right">{e.sedute_recupero == null ? "in corso" : `${e.sedute_recupero} sedute`}</td>
              </tr>
            )} />
        </Dettagli>
      ) : undefined}
    />
  );
}
