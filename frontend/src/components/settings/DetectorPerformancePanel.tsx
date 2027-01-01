import { ChevronDown, ChevronRight, FlaskConical, Loader2 } from "lucide-react";
import { useState } from "react";

import type {
  DetectorPerfCell,
  DetectorPerfMeta,
  DetectorPerfRow,
  OrizzonteCell,
} from "@/api/platformHealth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/components/ui/section-title";
import { useDetectorPerformance } from "@/hooks/useDetectorPerformance";
import { getAlertKindMeta } from "@/lib/alertMeta";
import { cn } from "@/lib/utils";
import { HintLabel } from "@/components/ui/info-hint";
import { cellTone } from "@/lib/detectorPerformance";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";
import { STATO_VUOTO } from "@/lib/stati";
import { QueryError } from "@/components/ui/query-error";
import { statoStabile } from "@/lib/query-client";

/* ─── DetectorPerformancePanel — esplora esiti per detector ─────────────── *
 *
 * Slicing del warehouse `signal_outcomes` che la UI non esponeva: hit-rate
 * per detector × regime al segnale × tono × fascia di Forza. Una riga per
 * detector (totali), espandibile alle celle dei tre breakdown.
 *
 * Onestà prima di tutto: il warehouse è giovane e PARZIALE (gli orizzonti
 * lunghi a 63g maturano mesi dopo il segnale, interi detector mancano
 * ancora), quindi l'header dichiara la copertura reale e ogni cella con
 * n < 30 è resa attenuata con un chip "n<30" — indicativa, non conclusiva.
 *
 * Collassato di default: il fetch parte solo alla prima apertura (hook con
 * `enabled`), coerente con un pannello diagnostico consultato di rado.
 */
export function DetectorPerformancePanel() {
  const [open, setOpen] = useState(false);
  const q = statoStabile(useDetectorPerformance(open));
  const data = q.data;

  return (
    <Card>
      <CardContent className="p-4">
        <SectionTitle
          icon={FlaskConical}
          label="Esiti per tipo di segnale — regime · tono · Forza"
          right={
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setOpen((v) => !v)}
              className="text-xs"
            >
              {open ? (
                <ChevronDown className="h-3.5 w-3.5 mr-1" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 mr-1" />
              )}
              {open ? "Nascondi" : "Mostra"}
            </Button>
          }
          className={open ? "mb-3" : "mb-0"}
        />

        {open && (
          <>
            {q.isLoading ? (
              <div className="py-8 text-center text-sm text-muted-foreground inline-flex items-center gap-2 justify-center w-full">
                <Loader2 className="h-4 w-4 animate-spin" />
                Aggrego gli esiti maturati…
              </div>
            ) : q.isError ? (
              <QueryError className="py-6 text-center" message="degli esiti" errore={q.error} onRetry={q.refetch} isRetrying={q.isFetching} />
            ) : !data || data.meta.total_rows === 0 ? (
              <div className={STATO_VUOTO}>
                Nessun esito maturato nel warehouse: si popola a fine scan man
                mano che gli orizzonti dei segnali si compiono.
              </div>
            ) : (
              <div className="space-y-3">
                <CoverageBanner meta={data.meta} />
                <div className="overflow-x-auto">
                  <table className="w-full text-sm tabular-nums">
                    <thead className="bg-muted/30 text-muted-foreground border-b">
                      <tr>
                        <th className="text-left px-3 py-2 font-semibold">
                          Detector
                        </th>
                        <th className="text-right px-3 py-2 font-semibold">N</th>
                        <th className="text-right px-3 py-2 font-semibold">
                          Hit
                        </th>
                        <th
                          className="text-right px-3 py-2 font-semibold"
                        >
                          <HintLabel text="Hit-rate market-neutral: quota di segnali che hanno battuto la media dell'universo nella loro direzione (skill al netto del mercato).">Hit neutro</HintLabel>
                        </th>
                        <th className="text-right px-3 py-2 font-semibold">
                          Fwd medio
                        </th>
                        <th className="px-2 py-2 w-6" />
                      </tr>
                    </thead>
                    <tbody>
                      {data.detectors.map((row) => (
                        <DetectorRow key={row.detector} row={row} />
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-[0.7059rem] text-muted-foreground italic">
                  "Hit" = direzione del prezzo coerente col tono entro
                  l'orizzonte del detector; "Hit neutro" al netto della media
                  dell'universo (skill, non beta). Le celle attenuate con chip
                  "n&lt;{data.meta.min_n}" hanno campione sottile: indicative,
                  non conclusive.
                </p>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/* Header di copertura: il warehouse è parziale e il pannello lo DICE, invece
 * di lasciar credere che 9 detector su 17 siano "tutti i detector". */
function CoverageBanner({ meta }: { meta: DetectorPerfMeta }) {
  const fmt = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleDateString("it-IT", {
          day: "2-digit",
          month: "2-digit",
          year: "2-digit",
        })
      : "—";
  return (
    <div className="rounded-md border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300">
      <span className="font-semibold">Copertura parziale:</span>{" "}
      {meta.total_rows} esiti maturati · {meta.n_detectors}/
      {meta.n_detectors_universe} detector · segnali dal {fmt(meta.date_min)} al{" "}
      {fmt(meta.date_max)}. Gli orizzonti lunghi (63g) maturano ~3 mesi dopo il
      segnale — i primi esiti attesi verso metà agosto; i detector assenti non
      hanno ancora esiti compiuti.
    </div>
  );
}

/* Etichette italiane dei bucket. Mappe a stringhe LITERALI (vedi CLAUDE.md:
 * il purger Tailwind e la leggibilità preferiscono literal, niente template). */
const REGIME_LABELS: Record<string, string> = {
  bull: "Regime bull",
  bear: "Regime bear",
  flat: "Regime flat",
  "n/d": "Regime n/d",
};
const TONE_LABELS: Record<string, string> = {
  bull: "Bull",
  bear: "Bear",
};
const STRENGTH_LABELS: Record<string, string> = {
  "<60": "Forza <60",
  "60-74": "Forza 60–74",
  ">=75": "Forza ≥75",
  "n/d": "Forza n/d",
};

function DetectorRow({ row }: { row: DetectorPerfRow }) {
  const [expanded, setExpanded] = useState(false);
  // I nomi nel warehouse sono "nudi" (volume_breakout); il meta-helper vuole
  // il prefisso "signal:" per risolvere etichetta + icona amichevoli.
  const meta = getAlertKindMeta(`signal:${row.detector}`);
  const Icon = meta.icon;
  const t = row.total;

  return (
    <>
      <tr
        className="border-b border-border/40 hover:bg-muted/30 cursor-pointer"
        onClick={() => setExpanded((v) => !v)}
      >
        <td className="px-3 py-2">
          <span className="inline-flex items-center gap-2">
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            )}
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span className="font-semibold">{meta.label}</span>
          </span>
        </td>
        {/* Righe sopra, finestre indipendenti sotto. Senza il secondo numero
            il grigio di tutte le celle sembra un pannello spento invece che
            la risposta: 1.884 righe sono 16 osservazioni. */}
        <td className="text-right px-3 py-2">
          <span className="font-bold">{t.n}</span>
          {t.effective_n != null && (
            <span
              className="block text-[0.6765rem] font-normal text-muted-foreground"
              title="Finestre forward non sovrapposte: e' questo il numero su cui e' dimensionato l'intervallo, non il conteggio delle righe."
            >
              {t.effective_n} finestre
            </span>
          )}
        </td>
        {/* Mai colorato: l'hit assoluto contiene il beta, quindi tingerlo
            premia l'essere long in un mercato che sale. */}
        <td className="text-right px-3 py-2 text-muted-foreground">
          {pct(t.abs_hit_rate)}
        </td>
        <td
          className={cn(
            "text-right px-3 py-2 font-semibold",
            cellTone(t),
          )}
        >
          {pct(t.mkt_neutral_hit_rate)}
          <PerGiorno cell={t} />
        </td>
        <td className={cn("text-right px-3 py-2 font-semibold", retTone(t.avg_fwd_return))}>
          {ret(t.avg_fwd_return)}
        </td>
        <td className="px-2 py-2 text-right">
          {t.low_confidence && <LowNChip windows={t.effective_n} />}
        </td>
      </tr>
      {expanded && (
        <tr className="border-b border-border/40 bg-muted/20">
          <td colSpan={6} className="px-3 py-3">
            {row.per_orizzonte && row.per_orizzonte.length > 0 && (
              <OrizzontiTable cells={row.per_orizzonte} />
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <BreakdownTable
                title="Regime al segnale"
                cells={row.by_regime}
                labels={REGIME_LABELS}
              />
              <BreakdownTable
                title="Tono"
                cells={row.by_tone}
                labels={TONE_LABELS}
              />
              <BreakdownTable
                title="Fascia di Forza"
                cells={row.by_strength}
                labels={STRENGTH_LABELS}
              />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function BreakdownTable({
  title,
  cells,
  labels,
}: {
  title: string;
  cells: DetectorPerfCell[];
  labels: Record<string, string>;
}) {
  return (
    <div>
      <div className="text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold mb-1">
        {title}
      </div>
      <table className="w-full text-xs tabular-nums">
        <thead className="text-muted-foreground border-b">
          <tr>
            <th className="text-left px-2 py-1 font-semibold">Gruppo</th>
            <th className="text-right px-2 py-1 font-semibold">N</th>
            <th className="text-right px-2 py-1 font-semibold">Hit</th>
            <th className="text-right px-2 py-1 font-semibold">Neutro</th>
            <th className="text-right px-2 py-1 font-semibold">Fwd</th>
          </tr>
        </thead>
        <tbody>
          {cells.map((c) => (
            <tr
              key={c.key}
              className={cn(
                "border-b border-border/40",
                c.low_confidence && "text-muted-foreground",
              )}
            >
              <td className="px-2 py-1">
                <span className="inline-flex items-center gap-1.5">
                  {labels[c.key] ?? c.key}
                  {c.low_confidence && <LowNChip windows={c.effective_n} />}
                </span>
              </td>
              {/* Anche qui righe sopra e finestre sotto: senza il secondo
                  numero il grigio di ogni riga sembrerebbe un pannello spento
                  invece della risposta. Stessa ragione della tabella sopra. */}
              <td className="px-2 py-1 text-right">
                {c.n}
                {c.effective_n != null && (
                  <span className="block text-[0.6471rem] text-muted-foreground">
                    {c.effective_n} fin.
                  </span>
                )}
              </td>
              <td
                className={cn(
                  "px-2 py-1 text-right font-semibold",
                  "text-muted-foreground",
                )}
              >
                {pct(c.abs_hit_rate)}
              </td>
              <td
                className={cn(
                  "px-2 py-1 text-right font-semibold",
                  cellTone(c),
                )}
              >
                {pct(c.mkt_neutral_hit_rate)}
              </td>
              <td
                className={cn(
                  "px-2 py-1 text-right",
                  !c.low_confidence && retTone(c.avg_fwd_return),
                )}
              >
                {ret(c.avg_fwd_return)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* Il tasso con ogni giorno a peso uguale (FA-140), solo quando si scosta dal
 * tasso per riga di oltre 3 punti: e' il segno che pochi giorni affollati
 * stanno decidendo il numero. Sotto quella soglia sarebbe una cifra in piu'
 * che dice la stessa cosa. */
function PerGiorno({ cell }: { cell: DetectorPerfCell }) {
  const pg = cell.mkt_neutral_hit_rate_per_giorno;
  const riga = cell.mkt_neutral_hit_rate;
  if (pg == null || riga == null || Math.abs(pg - riga) <= 3) return null;
  return (
    <span
      className="block text-[0.6765rem] font-normal text-muted-foreground"
      title={`Con ogni giorno a peso uguale, su ${cell.giorni ?? "?"} giorni. Il tasso sopra pesa ogni segnale: un giorno con molti segnali conta quanto molti giorni.`}
    >
      {pg.toFixed(0)}% per giorno
    </span>
  );
}

/* Lo stesso detector a 1, 5, 21 e 63 sedute (FA-138), contro due
 * riferimenti. «Mercato» e' la mediana dell'universo, come nel resto della
 * tabella; «Controllo» la mediana di cinque titoli dello stesso giorno e
 * della stessa fascia di volatilita' (FA-139), dove senza alcuna capacita'
 * il colpo vale 50% esatti.
 *
 * Il colore e la parola del verdetto stanno SOLO sulla riga dell'orizzonte
 * proprio: quattro orizzonti sono quattro confronti, e colorare il migliore
 * dei quattro sarebbe scegliere il risultato dopo averlo visto. */
function OrizzontiTable({ cells }: { cells: OrizzonteCell[] }) {
  return (
    <div className="mb-4">
      <div className="text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold mb-1">
        Per orizzonte, contro mercato e controllo
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs tabular-nums">
          <thead className="text-muted-foreground border-b">
            <tr>
              <th className="text-left px-2 py-1 font-semibold">Orizzonte</th>
              <th className="text-right px-2 py-1 font-semibold">N</th>
              <th className="text-right px-2 py-1 font-semibold">Mercato</th>
              <th className="text-right px-2 py-1 font-semibold">Controllo</th>
              <th className="text-right px-2 py-1 font-semibold">Eccesso</th>
            </tr>
          </thead>
          <tbody>
            {cells.map((c) => (
              <tr
                key={c.orizzonte}
                className={cn(
                  "border-b border-border/40",
                  !c.proprio && "text-muted-foreground",
                )}
              >
                <td className="px-2 py-1 whitespace-nowrap">
                  {c.orizzonte} {c.orizzonte === 1 ? "seduta" : "sedute"}
                  {c.proprio && (
                    <span className="ml-1.5 px-1 py-px rounded text-[0.6471rem] uppercase tracking-wider font-semibold bg-muted text-foreground">
                      proprio
                    </span>
                  )}
                </td>
                <td className="px-2 py-1 text-right">
                  {c.n}
                  <span className="block text-[0.6471rem] text-muted-foreground">
                    {c.effective_n} fin. · {c.giorni} gg
                  </span>
                </td>
                <td className="px-2 py-1 text-right">{pct(c.colpo_mediana)}</td>
                <td
                  className={cn(
                    "px-2 py-1 text-right font-semibold",
                    c.proprio && cellTone({ skill_verdict: c.verdetto }),
                  )}
                >
                  {pct(c.colpo_controllo)}
                  {c.colpo_controllo_ci_low != null && c.colpo_controllo_ci_high != null && (
                    <span className="block text-[0.6471rem] font-normal text-muted-foreground">
                      {c.colpo_controllo_ci_low.toFixed(0)}–{c.colpo_controllo_ci_high.toFixed(0)}
                    </span>
                  )}
                </td>
                <td className="px-2 py-1 text-right">{ret(c.eccesso_controllo_medio)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* Chip "campione sottile" — sempre sotto la soglia min_n del backend (30). */
/* Il chip diceva "n<30" con tooltip "sotto la soglia di 30 esiti maturati" —
 * cioe' il conteggio delle RIGHE. Ma l'intervallo accanto e' dimensionato
 * sulle finestre indipendenti, quindi candle_reversal mostrava "1.884 esiti ·
 * 16 finestre · 23,6-67,4" SENZA chip: "campione a posto" stampato accanto a
 * un intervallo largo 44 punti. Due garanzie nella stessa cella, in
 * disaccordo, e il badge stava sulla piu' debole.
 *
 * Ora conta finestre. Il blocco replay non ne ha (l'artefatto conserva solo i
 * conteggi), quindi li' il chip torna a parlare di righe e lo dice. */
function LowNChip({ windows }: { windows?: number | null }) {
  const byWindows = windows != null;
  return (
    <span
      className="px-1 py-px rounded text-[0.6471rem] uppercase tracking-wider font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
      title={
        byWindows
          ? `${windows} finestre forward non sovrapposte: sotto la soglia di 30 osservazioni indipendenti, quindi il valore è indicativo e l'intervallo lo mostra. Le righe sono molte di più e non aggiungono evidenza.`
          : "Campione sotto la soglia di 30 esiti maturati: valore indicativo, non conclusivo."
      }
    >
      {byWindows ? "poche finestre" : "n<30"}
    </span>
  );
}

/* ─── formattazione + toni (percentuali 0..100 dal backend) ─────────────── */

function pct(v: number | null): string {
  return v == null ? "—" : `${v.toFixed(0)}%`;
}

function ret(v: number | null): string {
  return v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}

function retTone(v: number | null): string {
  if (v == null) return "text-muted-foreground";
  if (v > 0) return TESTO_SU;
  if (v < 0) return TESTO_GIU;
  return "";
}
