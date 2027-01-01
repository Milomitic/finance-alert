import { Loader2, Target } from "lucide-react";
import { useState } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/components/ui/section-title";
import { useCalibration } from "@/hooks/useRulePerformance";
import { QueryError } from "@/components/ui/query-error";
import { statoStabile } from "@/lib/query-client";


/* ─── Calibration panel ─────────────────────────────────────────────────── */

export function CalibrationPanel() {
  const [horizon, setHorizon] = useState(21);
  const q = statoStabile(useCalibration(horizon));
  const c = q.data;
  // La popolazione viene dal server (`total`), non dalla somma dei bucket:
  // il pannello diceva "esiti maturati: 3" mentre il magazzino ne aveva 4.830,
  // perche' il calcolo leggeva i soli alert non archiviati.
  const matured = c?.total ?? 0;
  const pct = (v: number | null) => (v == null ? "-" : `${(v * 100).toFixed(0)}%`);
  const ret = (v: number | null) => (v == null ? "-" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`);

  return (
    <Card>
      <CardContent className="p-4">
        <SectionTitle
          icon={Target}
          label="Calibrazione - Forza vs esito reale"
          right={
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Orizzonte:</span>
              <select
                aria-label="Orizzonte"
                value={horizon}
                onChange={(e) => setHorizon(Number(e.target.value))}
                className="bg-background border rounded px-2 py-0.5 text-xs"
              >
                {/* Gli orizzonti che il magazzino etichetta davvero. */}
                <option value={5}>5 giorni</option>
                <option value={21}>21 giorni</option>
                <option value={63}>63 giorni</option>
              </select>
            </div>
          }
          className="mb-3"
        />
        {q.isLoading ? (
          <div className="py-8 text-center text-sm text-muted-foreground inline-flex items-center gap-2 justify-center w-full">
            <Loader2 className="h-4 w-4 animate-spin" />
            Calcolo calibrazione...
          </div>
        ) : q.isError ? (
          <QueryError className="py-6 text-center" message="della calibrazione" errore={q.error} onRetry={q.refetch} isRetrying={q.isFetching} />
        ) : (
          <div className="space-y-4">
            {matured > 0 ? (
              <div>
                <div className="text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold mb-1">
                  Tutti gli esiti maturati nel database: {matured.toLocaleString("it-IT")} (orizzonte {c?.window ?? horizon}g) · colpo = batte la mediana dell'universo
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <CalTable title="Per Forza" rows={c!.by_confidence} colpo="Batte il mercato" pct={pct} ret={ret} />
                  <CalTable title="Per orizzonte" rows={c!.by_horizon} colpo="Batte il mercato" pct={pct} ret={ret} />
                  <CalTable title="Per natura" rows={c!.by_nature} colpo="Batte il mercato" pct={pct} ret={ret} />
                </div>
              </div>
            ) : (
              <div className="text-xs text-muted-foreground">
                Nessun esito maturato a {horizon} giorni nel database: un esito nasce
                quando la sua finestra si chiude. Sotto, il riferimento da backtest.
              </div>
            )}
            {c?.backtest_seed && (
              <div>
                <div className="text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold mb-1">
                  Riferimento backtest - forward {c.backtest_seed.window}g, direction-adjusted
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <CalTable title="Per Forza" colpo="Verso giusto" rows={seedRows(c.backtest_seed.by_confidence, ["60-69", "70-79", "80-89", "90-100"])} pct={pct} ret={ret} />
                  <CalTable title="Per orizzonte" colpo="Verso giusto" rows={seedRows(c.backtest_seed.by_horizon, ["short", "medium", "long"], HZ_IT)} pct={pct} ret={ret} />
                  <CalTable title="Per natura" colpo="Verso giusto" rows={seedRows(c.backtest_seed.by_nature, ["continuazione", "inversione"])} pct={pct} ret={ret} />
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const HZ_IT: Record<string, string> = { short: "Breve", medium: "Medio", long: "Lungo" };

/** Adapt a backtest-seed Record<label, cell> into CalTable rows in a fixed
 *  order (mean_pct in the seed is already in %, so it's passed straight). */
function seedRows(
  rec: Record<string, { count: number; hit_rate: number | null; mean_pct: number | null }>,
  order: string[],
  labels?: Record<string, string>,
): { label: string; count: number; hit_rate: number | null; mean_pct: number | null }[] {
  return order.map((k) => {
    const cell = rec?.[k];
    return {
      label: labels?.[k] ?? k,
      count: cell?.count ?? 0,
      hit_rate: cell?.hit_rate ?? null,
      mean_pct: cell?.mean_pct ?? null,
    };
  });
}

function CalTable({
  title,
  rows,
  pct,
  ret,
  colpo,
}: {
  title: string;
  /** Che cosa conta come riuscito: i due blocchi non misurano la stessa cosa. */
  colpo: string;
  rows: { label: string; count: number; hit_rate: number | null; mean_pct: number | null }[];
  pct: (v: number | null) => string;
  ret: (v: number | null) => string;
}) {
  return (
    <div>
      <div className="text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold mb-1">
        {title}
      </div>
      {/* The only raw table in the app with no overflow container: 5 numeric
          columns pushed the whole PAGE wide on a phone. Scrolling the table
          instead of the body keeps the section title and the rest of the page
          in place. */}
      <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums min-w-0">
        <thead className="text-muted-foreground border-b">
          <tr>
            <th className="text-left px-1.5 py-1 font-semibold">Gruppo</th>
            <th className="text-right px-1.5 py-1 font-semibold">N</th>
            <th className="text-right px-1.5 py-1 font-semibold">{colpo}</th>
            <th className="text-right px-1.5 py-1 font-semibold">Media</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-border/40">
              <td className="px-1.5 py-1">{r.label}</td>
              <td className="px-1.5 py-1 text-right">{r.count || "-"}</td>
              <td className="px-1.5 py-1 text-right font-semibold">{r.count ? pct(r.hit_rate) : "-"}</td>
              <td className="px-1.5 py-1 text-right">{r.count ? ret(r.mean_pct) : "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
