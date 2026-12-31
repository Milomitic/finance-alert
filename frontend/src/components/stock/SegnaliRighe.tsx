import type { Alert } from "@/api/types";
import { AlertKindChip } from "@/components/AlertChips";
import { PianoCell } from "@/components/AlertsTable";
import { formatShortDate, giornoDelSegnale } from "@/lib/alertDates";
import { entryPrice, rendimentoDalSegnale } from "@/lib/alertEntry";
import { snapshotForza } from "@/lib/alertMeta";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { TONO_VARIAZIONE } from "@/lib/variazioneMacro";

const ORIZZONTE: Record<string, string> = { short: "Breve", medium: "Medio", long: "Lungo" };

/** I segnali del titolo su telefono: due righe ciascuno invece di una tabella
 *  di 590px in 314, dove prezzo, P/L e piano non si vedevano (FA-227). */
export function SegnaliRighe({ alerts, prezzoAttuale, onRowClick }: {
  alerts: Alert[];
  prezzoAttuale?: number | null;
  onRowClick: (a: Alert) => void;
}) {
  return (
    <ul className="divide-y">
      {alerts.map((a) => {
        const snap = a.snapshot as Record<string, unknown> | undefined;
        const forza = snapshotForza(snap);
        const orizzonte = typeof snap?.horizon === "string" ? ORIZZONTE[snap.horizon] : undefined;
        const pl = rendimentoDalSegnale(a, prezzoAttuale);
        const corpo = pl == null ? null : Math.abs(pl).toFixed(1);
        const tono = corpo == null || Number(corpo) === 0 ? "fermo" : pl! > 0 ? "su" : "giu";
        return (
          <li key={a.id} data-riga>
            <button type="button" onClick={() => onRowClick(a)}
              className="flex w-full flex-col gap-1 py-2 text-left hover:bg-muted/50">
              <span className="flex w-full min-w-0 items-center justify-between gap-2">
                <AlertKindChip alert={a} size="sm" breve />
                {corpo != null && (
                  <span className={cn("shrink-0 text-sm font-semibold tabular-nums", TONO_VARIAZIONE[tono])}>
                    <span className="sr-only">dal segnale </span>
                    {tono === "fermo" ? "0.0%" : `${pl! > 0 ? "+" : "−"}${corpo}%`}
                  </span>
                )}
              </span>
              <span className="flex w-full flex-wrap items-center gap-x-1.5 text-xs tabular-nums text-muted-foreground">
                <span>{formatShortDate(giornoDelSegnale(a))}</span>
                {orizzonte && <span>· {orizzonte}</span>}
                {forza != null && <span>· Forza {Math.round(forza)}%</span>}
                <span>· da {formatMoney(entryPrice(a), a.currency)}</span>
                {a.plan && <span className="ml-auto"><PianoCell plan={a.plan} /></span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
