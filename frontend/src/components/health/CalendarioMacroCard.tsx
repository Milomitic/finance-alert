import { AlertTriangle, CalendarClock } from "lucide-react";

import type { MacroCopertura } from "@/api/types";
import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/components/ui/section-title";
import { giorno } from "@/lib/coperturaMacro";

/* ─── Fin dove arriva il calendario macro (FA-216) ────────────────────────
 * L'elenco a mano e' rimasto senza futuro per mesi senza che niente lo
 * dicesse. Una riga per voce attesa: una data sola nasconderebbe quella ferma
 * dietro le altre. */
export default function CalendarioMacroCard({ voci }: { voci?: MacroCopertura[] | null }) {
  return (
    <Card>
      <CardContent className="p-3">
        <SectionTitle
          icon={CalendarClock}
          label="Calendario macro"
          className="mb-1.5"
          right={
            voci ? (
              <span className="text-[0.6471rem] uppercase tracking-wider text-muted-foreground">
                {voci.filter((v) => v.in_scadenza).length} su {voci.length} sotto i 30 giorni
              </span>
            ) : undefined
          }
        />
        {voci == null ? (
          <p className="py-2 text-[0.7059rem] text-muted-foreground">
            Date del calendario non disponibili in questo momento.
          </p>
        ) : (
          <table className="w-full text-[0.7059rem]">
            <thead>
              <tr className="text-muted-foreground">
                <th className="py-1 text-left font-normal">Voce</th>
                <th className="py-1 text-right font-normal">Ultima data</th>
              </tr>
            </thead>
            <tbody>
              {voci.map((v) => (
                <tr key={v.label} className="border-t border-border/40">
                  <td className="py-1 pr-2 break-words">{v.label}</td>
                  <td className="whitespace-nowrap py-1 text-right tabular-nums">
                    {v.in_scadenza && (
                      <AlertTriangle
                        role="img"
                        aria-label="meno di 30 giorni di date"
                        className="mr-1 inline h-3 w-3 align-text-bottom text-amber-700 dark:text-amber-300"
                      />
                    )}
                    {v.ultima_data === null ? "nessuna data" : giorno(v.ultima_data)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
