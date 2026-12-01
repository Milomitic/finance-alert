import { Bell, Clock, Flame, Layers } from "lucide-react";
import type { ComponentType } from "react";

import type { Alert, TopStock } from "@/api/types";
import { ConfluenceRows } from "@/components/dashboard/ConfluenceCard";
import { RecentAlertsFeed } from "@/components/dashboard/RecentAlertsFeed";
import { TopStocksTable } from "@/components/dashboard/TopStocksTable";
import { Card, CardContent } from "@/components/ui/card";
import { HintLabel } from "@/components/ui/info-hint";
import { SectionTitle } from "@/components/ui/section-title";

interface Props {
  topStocks: TopStock[];
  recentAlerts: Alert[];
  alertsLast24h: number;
  alertsPrev24h: number;
}

/* La legenda delle iniziali di natura, detta una volta per le due tabelle che
   le usano. */
const LEGENDA_NATURA = "C = continuazione del trend, I = inversione, M = misto";

/* ⚠️ L'ORDINE dell'array e' l'ordine a schermo: il Feed sta a sinistra dal
   2026-09-22 (richiesta dell'utente) — e' la colonna che cambia di piu' e
   quella che si legge per prima. */
const COLUMNS: { key: string; label: string; icona: ComponentType<{ className?: string }>; nota?: string }[] = [
  /* ⚠️ La `nota` raccoglie le spiegazioni che stavano nell'intestazione della
     tabella Feed, tolta su richiesta dell'utente. Non sono state cancellate ma
     SPOSTATE: quella sulla Probabilita' dice che e' un tasso di base per
     rilevatore, identico per ogni segnale dello stesso tipo, ed e' la parte
     onesta di quel numero. */
  {
    key: "feed",
    label: "Ultimi",
    icona: Clock,
    nota:
      `Colonne: titolo, natura del segnale (${LEGENDA_NATURA}), regola che è scattata, ` +
      "1° target del piano e quanto dista dal prezzo d'ingresso (la stessa geometria del " +
      "dettaglio del segnale; «—» se il detector non ha emesso un livello di invalidazione), " +
      "data. Forza e Probabilità sono nel dettaglio del segnale.",
  },
  { key: "confluence", label: "Top confluenze", icona: Layers },
  {
    key: "top",
    label: "Titoli più attivi",
    icona: Flame,
    nota:
      "Titoli con più segnali negli ultimi 30 giorni: natura della regola più frequente " +
      `(${LEGENDA_NATURA}), la regola, e quanti segnali.`,
  },
];

/* La posizione di ciascuna colonna, per larghezza. Letterali, perche' il
   purger di Tailwind legge solo stringhe intere.

     < sm        una colonna: Feed, confluenze, top
     sm..full    Feed su tutta la riga, sotto confluenze | top
     row-full    Feed | confluenze | top

   2026-12-01: niente bordi fra le colonne, lo spazio le separa — lo stile
   di «Sui tuoi titoli», chiesto dall'utente. */
const COLONNA: Record<string, string> = {
  feed: "sm:col-span-2 row-full:col-span-1",
  confluence: "",
  top: "",
};

/**
 * Was: a 3-tab card (Top stocks / Feed / Per indice), then 3 side-by-side
 * columns. 2026-05: absorbed the former standalone "Top confluenze" card as
 * a FOURTH column on the left. 2026-09-21: «Per indice» removed (user
 * request) to give the other three room — the per-index view lives in the
 * breadth table further down the page. Each column is a flex-col with a
 * fixed header and a scrollable body so the card height stays predictable.
 */
export function AlertsCompactPanel({
  topStocks,
  recentAlerts,
  alertsLast24h,
}: Props) {
  return (
    // 2026-12-01: la stessa cornice di «Sui tuoi titoli» — titolo di sezione
    // senza fascia colorata, intestazioni di colonna in maiuscoletto con
    // l'icona, colonne separate dallo spazio e non dai bordi.
    <Card className="md:h-full overflow-hidden flex flex-col">
      <CardContent className="flex min-h-0 flex-1 flex-col gap-2 p-3">
        <div className="flex shrink-0 items-center gap-3">
          <SectionTitle
            icon={Bell}
            label="Segnali"
            right={
              <span
                className="whitespace-nowrap text-xs text-muted-foreground"
                title="Nuovi segnali rilevati nelle ultime 24 ore"
              >
                {alertsLast24h} nuovi · 24h
              </span>
            }
          />
          <a
            href="/alerts"
            className="ml-auto whitespace-nowrap text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            Vedi tutti →
          </a>
        </div>

        {/* Three across only at row-full (1750px); below it the Feed takes the
            full width on top, and Top confluenze and Top stocks share the row
            beneath. Each column has a fixed header and a scrollable body from
            md, so the card height stays predictable. */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 row-full:grid-cols-3">
          {COLUMNS.map((col) => {
            const Icona = col.icona;
            return (
              <div key={col.key} className={`flex min-h-0 min-w-0 flex-col ${COLONNA[col.key] ?? ""}`}>
                <div className="mb-1 flex shrink-0 items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <Icona className="h-3.5 w-3.5" aria-hidden />
                  {col.nota ? <HintLabel text={col.nota}>{col.label}</HintLabel> : col.label}
                </div>
                {/* Mobile/tablet: natural flow capped at 55vh so a long Feed
                    doesn't run away — the page scrolls. md+: fixed-height
                    pane with its own scroll. */}
                <div className="relative max-h-[55vh] overflow-y-auto md:max-h-none md:min-h-0 md:flex-1">
                  {col.key === "confluence" && <ConfluenceRows />}
                  {col.key === "top" && <TopStocksTable data={topStocks} />}
                  {col.key === "feed" && <RecentAlertsFeed alerts={recentAlerts} />}
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
