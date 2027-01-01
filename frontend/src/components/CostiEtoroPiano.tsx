import { useState } from "react";

import { useEtoroCosti } from "@/hooks/useEtoro";
import { LEVE, stimaCosti } from "@/lib/costiEtoro";
import { fmtPct } from "@/lib/etoroPortafoglio";
import { formatMoneyGrouped } from "@/lib/money";
import { numero } from "@/lib/numeri";
import type { Playbook } from "@/lib/tradePlaybook";
import { cn } from "@/lib/utils";
import { Segmentato } from "@/components/ui/segmentato";

/* ─── Quanto costa questo piano su eToro (FA-126) ─────────────────────────
 *
 * Sotto il piano operativo: il preventivo eToro di un ingresso CFD con la
 * geometria del piano (lato e stop), la leva e il margine scelti qui. Apertura
 * una volta, overnight a notte per le notti della tenuta attesa, e il totale
 * in % del margine e in R — perche' lo studio del 2026-09-23 ha trovato che
 * sul piano breve i costi valgono gia' ~0,05 R a operazione.
 *
 * ⚠️ La leva di partenza e' ×5, quella del conto vero (19 posizioni su 19 il
 * 2026-10-05). Il piano qui sopra resta col suo tetto a ×3: sono due domande
 * diverse — quanta leva servirebbe al budget di rischio, e quanto costa la
 * leva che si usa.
 */

const USD = (v: number | null) => (v == null ? "—" : formatMoneyGrouped(v, "USD"));

export function CostiEtoroPiano({ ticker, playbook }: { ticker: string; playbook: Playbook }) {
  const [leva, setLeva] = useState(5);
  const [importo, setImporto] = useState(500);
  const q = useEtoroCosti({ ticker, lato: playbook.side, leva, importo, stop: playbook.stop });
  if (q.data && !q.data.configurato) return null;
  if (q.data && !q.data.disponibile) {
    return <p className="text-xs text-muted-foreground">{ticker} non risulta negoziabile su eToro.</p>;
  }
  const stima = q.data
    ? stimaCosti({
        aperturaUsd: q.data.apertura_usd, notteUsd: q.data.notte_usd, tenuta: playbook.horizon,
        importo, leva, stopPct: playbook.stopPct,
      })
    : null;
  // Dipende solo dal piano e dalla leva scelta: si dice anche senza preventivo.
  const margine = stimaCosti({
    aperturaUsd: null, notteUsd: null, tenuta: playbook.horizon, importo, leva, stopPct: playbook.stopPct,
  });
  const usato = playbook.stopPct * leva;
  const pct = (v: number) => `${numero(v, 1)}%`;
  return (
    <section aria-label="Costi del piano su eToro" className="space-y-2 rounded-md border border-border/60 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[0.6765rem] font-semibold uppercase tracking-wider text-muted-foreground">
          Costi su eToro · CFD
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Segmentato etichetta="Leva" valore={leva} onCambia={setLeva}
            voci={LEVE.map((l) =>
              margine.levaMassima != null && l <= margine.levaMassima
                ? { id: l, label: `×${l}` }
                : {
                    id: l,
                    label: <>×{l}<span aria-hidden> ⚠</span></>,
                    nome: `×${l}, non adatta a questo stop`,
                    titolo: "Allo stop va oltre il 90% del margine",
                  })} />
          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            margine $
            <input
              type="number"
              min={10}
              step={50}
              value={importo}
              onChange={(e) => setImporto(Math.max(0, Number(e.target.value) || 0))}
              className="h-7 w-20 rounded-md border bg-background px-1.5 text-xs tabular-nums text-foreground"
            />
          </label>
        </div>
      </div>
      {margine.marginePoco && (
        <p data-testid="avviso-margine" className="rounded-md border border-amber-300/70 bg-amber-50/60 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
          {/* A ridosso del 100% i due numeri arrotondati coincidono: li' si
              dice quanto consuma, non «finisce prima». */}
          {usato > 100 && pct(100 / leva) !== pct(playbook.stopPct)
            ? `A ×${leva} il margine finisce prima dello stop: senza aggiungere margine, la posizione si chiude prima. Basta un movimento contrario del ${pct(100 / leva)}, lo stop è al ${pct(playbook.stopPct)}.`
            : `A ×${leva} lo stop consuma il ${pct(usato)} del margine, senza contare i costi.`}{" "}
          {margine.levaMassima == null
            ? "Con questo stop nessuna delle leve qui sopra sta entro il 90% del margine."
            : `Fra le leve qui sopra, al massimo ×${margine.levaMassima}.`}
        </p>
      )}
      {q.isError ? (
        <p className="text-xs text-red-600 dark:text-red-400">Preventivo eToro non disponibile in questo momento.</p>
      ) : !stima ? (
        <div className="h-[3.25rem] animate-pulse rounded-md bg-muted/40" aria-label="Carico il preventivo" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-4">
            <Voce etichetta="Apertura" valore={USD(stima.apertura)} nota="commissione e spread" />
            <Voce etichetta="Overnight" valore={`${USD(q.data?.notte_usd ?? null)}/notte`} nota={`×${stima.notti} notti`} />
            <Voce etichetta="Tenuta" valore={USD(stima.detenzione)} nota={`${playbook.horizon.toLowerCase()}, stima`} />
            <Voce
              etichetta="Totale"
              valore={USD(stima.totale)}
              nota={stima.pctMargine == null ? "—" : `${fmtPct(stima.pctMargine)} del margine${stima.inR != null ? ` · ${numero(stima.inR, 2)} R` : stima.marginePoco ? " · — R" : ""}`}
              forte
            />
          </div>
          <p className="text-[0.6765rem] text-muted-foreground">
            {!stima.marginePoco && (
              <>
                Con leva ×{leva} lo stop del piano vale{" "}
                <span className="font-semibold text-rose-600 dark:text-rose-400">{fmtPct(stima.stopPctMargine)}</span> del margine.{" "}
              </>
            )}
            Le notti sono il mezzo della tenuta attesa; il preventivo è di eToro, per un ordine ipotetico.
          </p>
        </>
      )}
    </section>
  );
}

function Voce({ etichetta, valore, nota, forte }: { etichetta: string; valore: string; nota: string; forte?: boolean }) {
  return (
    <div className="min-w-0 rounded-md bg-muted/30 px-2 py-1">
      <div className="truncate text-[0.6471rem] font-semibold uppercase tracking-wider text-muted-foreground">{etichetta}</div>
      <div className={cn("truncate tabular-nums", forte ? "font-bold" : "font-semibold")}>{valore}</div>
      <div className="truncate text-[0.6471rem] text-muted-foreground">{nota}</div>
    </div>
  );
}
