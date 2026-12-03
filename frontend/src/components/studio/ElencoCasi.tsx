import { Download } from "lucide-react";
import { useState } from "react";

import type { Caso } from "@/api/studio";
import { Button } from "@/components/ui/button";
import { Dettagli } from "@/components/studio/parti";
import { TabellaDivisa } from "@/components/studio/TabellaDivisa";
import { useIsPhone } from "@/hooks/useMediaQuery";
import { csvDeiCasi, nomeFileCasi } from "@/lib/csvCasi";
import { pct } from "@/lib/studio";
import { cn } from "@/lib/utils";

/* ─── I casi di uno studio, uno per uno (FA-193) ──────────────────────────
 *
 * Il primo controllo di chiunque davanti a «22 casi» e' guardare quali: se il
 * 2020 pesa da solo, se tre giorni di fila sono un episodio solo. Gli episodi
 * sono le finestre indipendenti contate nel verdetto (stessa regola, un
 * proprietario solo). */

/** «14/6/22»: corta, perche' sta accanto a un numero in una cella stretta. */
function giornoCorto(d: string | null | undefined): string | null {
  if (!d) return null;
  const [a, m, g] = d.split("-");
  return `${Number(g)}/${Number(m)}/${a.slice(2)}`;
}

/** Il valore e, sotto, il giorno in cui e' stato toccato. */
function ConGiorno({ v, giorno }: { v: number | undefined; giorno: string | null | undefined }) {
  const g = giornoCorto(giorno);
  return (
    <>
      {pct(v ?? null, 1)}
      {g && <span className="ml-1.5 text-[0.6875rem] text-muted-foreground">{g}</span>}
    </>
  );
}

function scarica(testo: string, nome: string) {
  const url = URL.createObjectURL(new Blob([testo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

export function ElencoCasi({ casi, totale, episodi, simbolo, modello, etichettaMossa }: {
  casi: Caso[];
  /** I casi contati in tutto (l'elenco puo' essere tagliato ai piu' recenti). */
  totale: number;
  episodi: number;
  simbolo: string;
  modello: string;
  /** «Mossa» per «dopo un movimento»; assente per gli eventi. */
  etichettaMossa?: string;
}) {
  const isPhone = useIsPhone();
  const [soloPrimi, setSoloPrimi] = useState(false);
  if (casi.length === 0) return null;
  // Dal piu' recente: non si conta sull'ordine in cui arrivano dal server.
  const visibili = (soloPrimi ? casi.filter((c) => c.primo) : [...casi]).sort((a, b) => b.data.localeCompare(a.data));
  // Le escursioni ci sono per gli studi con una finestra in avanti (2026-12-03).
  const conEscursioni = casi.some((c) => c.mae != null);
  // 2026-12-03: il periodo a cui le misure si riferiscono, dalla data alla
  // fine della finestra; e accanto a discesa e salita il giorno del minimo e
  // del massimo.
  const conPeriodo = casi.some((c) => c.fine != null);
  const conMossa = etichettaMossa != null;
  return (
    <Dettagli titolo={`I ${totale} casi (${episodi} episodi)`}>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={soloPrimi} onChange={(e) => setSoloPrimi(e.target.checked)} />
            Solo il primo giorno di ogni episodio
          </label>
          <Button type="button" variant="outline" size="sm"
            onClick={() => scarica(csvDeiCasi(casi, conMossa), nomeFileCasi(simbolo, modello))}>
            <Download className="mr-1 h-3.5 w-3.5" aria-hidden /> Esporta CSV
          </Button>
        </div>
        {casi.length < totale && (
          <p className="text-xs text-muted-foreground">I {casi.length} più recenti; il verdetto usa tutti i {totale}.</p>
        )}
        {conPeriodo && (
          <p className="text-xs text-muted-foreground">
            Esito, discesa e salita sono misurati dalla chiusura d&apos;ingresso fino alla seduta «Fino al»; accanto a
            discesa e salita, il giorno del minimo e del massimo. Il calo prima del max conta solo le sedute fino al massimo.
          </p>
        )}
        {isPhone ? (
          <ul className="max-h-96 space-y-1 overflow-y-auto">
            {visibili.map((c) => (
              <li key={c.data} className={cn("flex justify-between rounded px-2 py-1 text-sm", c.primo ? "bg-muted/40" : "pl-5")}>
                <span className="tabular-nums">{c.data}</span>
                {conMossa && <span className="tabular-nums text-muted-foreground">{pct(c.mossa ?? null, 1)}</span>}
                <span className="font-semibold tabular-nums">{pct(c.esito, 1)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <TabellaDivisa
            righe={visibili}
            minimaPerColonna={conPeriodo ? 760 : conEscursioni ? 600 : 420}
            intestazione={<>
              <th className="py-1 pr-2 font-medium">Data</th>
              {conPeriodo && <th className="py-1 pr-2 font-medium">Fino al</th>}
              {conMossa && <th className="py-1 pr-2 text-right font-medium">{etichettaMossa}</th>}
              <th className="py-1 pr-2 text-right font-medium">Esito</th>
              {conEscursioni && <>
                <th className="py-1 pr-2 text-right font-medium">Discesa max</th>
                <th className="py-1 pr-2 text-right font-medium">Salita max</th>
                <th className="py-1 pr-2 text-right font-medium">Calo prima del max</th>
              </>}
              <th className="py-1 text-right font-medium">Ep.</th>
            </>}
            riga={(c) => (
              <tr key={c.data} className={cn("border-b last:border-0", !c.primo && "text-muted-foreground")}>
                <td className={cn("py-1 pr-2", !c.primo && "pl-4")}>{c.data}</td>
                {conPeriodo && <td className="py-1 pr-2 text-muted-foreground">{c.fine ?? "—"}</td>}
                {conMossa && <td className="py-1 pr-2 text-right">{pct(c.mossa ?? null, 1)}</td>}
                <td className="py-1 pr-2 text-right font-semibold">{pct(c.esito, 1)}</td>
                {conEscursioni && <>
                  <td className="py-1 pr-2 text-right"><ConGiorno v={c.mae} giorno={c.giorno_discesa} /></td>
                  <td className="py-1 pr-2 text-right"><ConGiorno v={c.mfe} giorno={c.giorno_salita} /></td>
                  <td className="py-1 pr-2 text-right">{pct(c.calo_prima_del_massimo ?? null, 1)}</td>
                </>}
                <td className="py-1 text-right">{c.episodio}</td>
              </tr>
            )} />
        )}
      </div>
    </Dettagli>
  );
}
