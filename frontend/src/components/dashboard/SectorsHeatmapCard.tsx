import { LayoutGrid } from "lucide-react";
import { Link } from "react-router-dom";

import type { SectorBreadth } from "@/api/types";
import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/components/ui/section-title";
import { getSectorIcon, getSectorIconColor } from "@/lib/sectorMeta";
import { cn } from "@/lib/utils";
import { STATO_VUOTO } from "@/lib/stati";
import { percentuale } from "@/lib/numeri";
import { TESTATA_SCHEDA } from "@/lib/stileScheda";

interface Props {
  sectors: SectorBreadth[];
}

function bgFor(change: number): string {
  if (change >= 1.0) return "bg-emerald-300 dark:bg-emerald-800/60 text-emerald-900 dark:text-emerald-100";
  if (change >= 0.5) return "bg-emerald-200 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-100";
  if (change >= 0.0) return "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-100";
  if (change >= -0.5) return "bg-rose-100 dark:bg-rose-900/40 text-rose-900 dark:text-rose-100";
  if (change >= -1.0) return "bg-rose-200 dark:bg-rose-900/60 text-rose-900 dark:text-rose-100";
  return "bg-rose-300 dark:bg-rose-800/60 text-rose-900 dark:text-rose-100";
}

export function SectorsHeatmapCard({ sectors }: Props) {
  return (
    <Card className="h-full overflow-hidden flex flex-col">
      <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
        <div className={TESTATA_SCHEDA}>
          <SectionTitle icon={LayoutGrid} label="Settori (Δ% medio)" />
        </div>
        {sectors.length === 0 ? (
          <div className={STATO_VUOTO}>Nessun settore</div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-2">
          {/* Re-balanced: sector name takes the bulk of the row, % stays
              right-aligned with a fixed width tinted by sign. The previous
              w-[60%] on the % cell forced the heatmap blob to be wider than
              the sector label even on long names — flipping it makes the
              text the focal point. */}
          <table className="w-full text-sm tabular-nums table-fixed">
            <colgroup>
              <col style={{ width: "70%" }} />
              <col style={{ width: "30%" }} />
            </colgroup>
            <tbody>
              {sectors.map((s) => {
                const Icon = getSectorIcon(s.sector);
                const iconColor = getSectorIconColor(s.sector);
                return (
                  <tr
                    key={s.sector}
                    className="hover:bg-muted/40 transition-colors cursor-pointer"
                  >
                    <td className="px-2 py-1.5">
                      <Link
                        to={`/sectors/${encodeURIComponent(s.sector)}`}
                        className="inline-flex items-center gap-2 min-w-0 w-full hover:underline"
                        title={`Vedi dettaglio settore: ${s.sector}`}
                      >
                        <Icon
                          className={cn("h-4 w-4 shrink-0", iconColor)}
                          strokeWidth={1.75}
                        />
                        <span className="truncate">{s.sector}</span>
                      </Link>
                    </td>
                    <td className={`px-2 py-1.5 text-right font-semibold ${bgFor(s.avg_change_pct)}`}>
                      {percentuale(s.avg_change_pct, 2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
