import { useQuery } from "@tanstack/react-query";
import { Briefcase, Gavel, Newspaper, Star } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { dashboard, type AnalystAction } from "@/api/dashboard";
import { StockLogo } from "@/components/dashboard/StockLogo";
import { QueryError } from "@/components/ui/query-error";
import { riprovaDaSola, statoStabile } from "@/lib/query-client";
import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/components/ui/section-title";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";
import { Segmentato } from "@/components/ui/segmentato";
import { Button } from "@/components/ui/button";
import { MostraAltre } from "@/components/ui/mostra-altre";
import { useATappe } from "@/hooks/useATappe";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { INIZIALI_PC, INIZIALI_TELEFONO } from "@/lib/elenchi";
import { percentuale } from "@/lib/numeri";
import { plAtteso, VALUTA_TARGET } from "@/lib/analisti";
import { TESTATA_SCHEDA } from "@/lib/stileScheda";

/* Genuine rating CHANGES only — the card used to be dominated by
 * "Maintain"/"Reiterate" rows (a firm reaffirming, no change) which are
 * noise. We keep upgrades, downgrades and coverage initiations and drop
 * the maintains, matching the card's own description. */
const CHANGE_ACTIONS = new Set(["up", "down", "init"]);

/* A price target is only meaningful when strictly positive. yfinance /
 * the news extractor sometimes return 0 (or null) when a firm moved the
 * rating but didn't publish a number → treat non-positive as "no number". */
function posTarget(v: number | null | undefined): number | null {
  return v != null && v > 0 ? v : null;
}

/* Grade → buy/hold/sell tone bucket. Mirrors AnalystTargetCard.gradeTone
 * so the dashboard feed and the stock-detail "Analyst" card share the
 * exact same rating vocabulary + colors. */
function gradeTone(grade: string | null | undefined): "buy" | "hold" | "sell" | "neutral" {
  const g = (grade ?? "").toLowerCase();
  if (/buy|outperform|overweight|positive|accumulate/.test(g)) return "buy";
  if (/sell|underperform|underweight|negative|reduce/.test(g)) return "sell";
  if (/hold|neutral|equal|market perform|sector weight|in-line|peer perform/.test(g))
    return "hold";
  return "neutral";
}

/* Literal class strings (not composed) so Tailwind's purger keeps them.
 * Same palette as AnalystTargetCard's TONE_CLASSES. */
const TONE_CLASSES: Record<ReturnType<typeof gradeTone>, string> = {
  buy: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200",
  hold: "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200",
  sell: "bg-rose-100 dark:bg-rose-900/40 text-rose-800 dark:text-rose-200",
  neutral: "bg-muted text-muted-foreground",
};

/* The rating itself, as a tone-classed chip (the new row "label" — the
 * Upgrade/Maintain action chip was removed). The full from→to transition
 * lives on hover for context. */
function GradeChip({
  from,
  to,
}: {
  from?: string | null;
  to?: string | null;
}) {
  const grade = to || from || "—";
  return (
    <span
      className={cn(
        "px-1.5 py-0.5 rounded text-[0.7059rem] font-semibold shrink-0",
        TONE_CLASSES[gradeTone(grade)],
      )}
      title={from && to && from !== to ? `${from} → ${to}` : grade}
    >
      {grade}
    </span>
  );
}

/* Price-target chip — arrow (direction of the target move) + the new
 * dollar figure, colored by `price_target_action`. Same inline style as
 * AnalystTargetCard.PriceTargetChip. Renders nothing when there's no
 * usable number (the date still anchors the row). */
function priceTargetTone(action: string | null | undefined): { cls: string; arrow: string } {
  switch (action) {
    case "Raises":
      return { cls: TESTO_SU, arrow: "↑" };
    case "Lowers":
      return { cls: TESTO_GIU, arrow: "↓" };
    case "Initiates":
      return { cls: "text-blue-700 dark:text-blue-300", arrow: "✦" };
    case "Maintains":
    default:
      return { cls: "text-muted-foreground", arrow: "→" };
  }
}

function PriceTargetChip({ a }: { a: AnalystAction }) {
  const cur = posTarget(a.current_price_target);
  if (cur == null) return null;
  const prior = posTarget(a.prior_price_target);
  const tone = priceTargetTone(a.price_target_action);
  // In dollari anche per Londra e Milano: vedi `VALUTA_TARGET`.
  const fmt = formatMoney(cur, VALUTA_TARGET, { decimals: Number.isInteger(cur) ? 0 : 2 });
  const tondo = (v: number) => formatMoney(v, VALUTA_TARGET, { decimals: 0 });
  const title =
    prior != null && prior !== cur
      ? `Target: ${tondo(prior)} → ${tondo(cur)}`
      : `Target: ${tondo(cur)}`;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 tabular-nums font-bold shrink-0 text-[0.7647rem]",
        tone.cls,
      )}
      title={title}
    >
      {/* «target» davanti (2026-12-01): la freccia e' il verso del TARGET,
          non del rating, e accanto a «Upgrade» un «↓» si leggeva come una
          contraddizione. */}
      <span className="font-normal text-muted-foreground">target</span>
      <span>{tone.arrow}</span>
      <span>{fmt}</span>
    </span>
  );
}


function PlAttesoChip({ a }: { a: AnalystAction }) {
  const pct = plAtteso(a);
  if (pct == null) return null;
  const up = pct >= 0;
  return (
    <span
      className={cn("shrink-0 tabular-nums text-[0.7059rem] font-semibold", up ? TESTO_SU : TESTO_GIU)}
      title={`P/L atteso dall'analisi: target ${up ? "sopra" : "sotto"} il prezzo attuale (${formatMoney(a.current_price ?? 0, a.currency, { decimals: 2 })}) del ${Math.abs(pct).toFixed(1)}%`}
    >
      {/* `percentuale` mette gia' il segno: un «+» qui scriveva «++20,0%». */}
      {percentuale(pct, 1)}
    </span>
  );
}

/* L'azione dell'analista: upgrade, downgrade o avvio di copertura. Classi
 * letterali per il purger di Tailwind. */
const AZIONE: Record<string, { label: string; cls: string }> = {
  up: { label: "Upgrade", cls: "border-emerald-600/60 text-emerald-700 dark:border-emerald-400/60 dark:text-emerald-300" },
  down: { label: "Downgrade", cls: "border-rose-600/60 text-rose-700 dark:border-rose-400/60 dark:text-rose-300" },
  init: { label: "Avvio", cls: "border-border text-muted-foreground" },
};

function AzioneChip({ action }: { action: string }) {
  const m = AZIONE[action];
  if (!m) return null;
  return (
    <span
      className={cn("shrink-0 rounded border px-1 py-px text-[0.6471rem] font-semibold uppercase tracking-wide", m.cls)}
      title={action === "init" ? "Avvio di copertura" : m.label}
    >
      {m.label}
    </span>
  );
}

function fmtDate(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("it-IT", { day: "2-digit", month: "short" });
}

/** Il segno di un titolo seguito (FA-113), sull'angolo del logo.
 *
 *  ⚠️ Non accanto al ticker: la riga misura gia' 7px rimasti alla banca a
 *  certe larghezze (vedi sotto), e un'icona `shrink-0` in piu' li toglierebbe
 *  proprio al nome — l'identita' cede e la decorazione sopravvive. Sull'angolo
 *  del logo non occupa larghezza.
 *
 *  Solo visivo: il testo per gli assistivi sta DOPO il ticker (`TestoRilevanza`).
 *  Messo qui, prima del ticker, il nome del collegamento diventava
 *  «in posizioneADBE»: il calcolo del nome accessibile non mette spazi fra
 *  elementi in linea. */
export function SegnoRilevanza({ rilevanza }: { rilevanza?: string | null }) {
  if (rilevanza !== "posizione" && rilevanza !== "preferito") return null;
  return (
    <span className="absolute -bottom-1 -right-1 rounded-full bg-card p-px leading-none" aria-hidden>
      {rilevanza === "posizione" ? (
        <Briefcase className="h-2.5 w-2.5 text-muted-foreground" />
      ) : (
        <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-700 dark:fill-amber-300 dark:text-amber-300" />
      )}
    </span>
  );
}

/** «, in posizione» dopo il ticker, per gli assistivi. La virgola separa le
 *  due parole anche dove gli spazi si perdono. */
export function TestoRilevanza({ rilevanza }: { rilevanza?: string | null }) {
  if (rilevanza !== "posizione" && rilevanza !== "preferito") return null;
  return <span className="sr-only">, {rilevanza === "posizione" ? "in posizione" : "preferito"}</span>;
}

/* 2026-12-01: due righe per voce. Su una sola, a 383px, la societa' — l'unica
 * cella flessibile — restava a 7px, e data e P/L atteso erano nascosti sotto
 * dense-4. Sopra l'identita' (ticker, societa' che ha emesso, data), sotto la
 * misura (azione, rating, target, P/L atteso): tutto visibile a ogni larghezza. */
export function ActionRow({ a }: { a: AnalystAction }) {
  return (
    <li className="border-b border-border/40 last:border-b-0 min-w-0">
      <Link
        to={`/stocks/${encodeURIComponent(a.ticker)}`}
        className="flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent/30 transition-colors min-w-0"
        title={a.name ?? a.ticker}
      >
        <span className="relative shrink-0 inline-flex">
          <StockLogo ticker={a.ticker} size="xs" />
          <SegnoRilevanza rilevanza={a.rilevanza} />
        </span>
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex items-baseline gap-2 min-w-0">
            <span className="shrink-0 text-[0.7647rem] font-bold tabular-nums leading-none">
              {a.ticker}
              <TestoRilevanza rilevanza={a.rilevanza} />
            </span>
            <span className="flex-1 min-w-0 text-[0.7059rem] text-muted-foreground truncate" title={a.firm}>
              {a.firm || "—"}
            </span>
            {a.from_news && (
              <span
                className="inline-flex items-center gap-0.5 text-[0.6471rem] text-muted-foreground shrink-0"
                title="Estratto da una notizia (non dal feed strutturato)"
              >
                <Newspaper className="h-2.5 w-2.5" /> news
              </span>
            )}
            <span className="shrink-0 text-[0.6765rem] text-muted-foreground tabular-nums whitespace-nowrap">
              {fmtDate(a.date)}
            </span>
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
            <AzioneChip action={a.action} />
            <GradeChip from={a.from_grade} to={a.to_grade} />
            <PriceTargetChip a={a} />
            <span className="ml-auto">
              <PlAttesoChip a={a} />
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}

function RowSkeleton() {
  return (
    <li className="border-b border-border/40 last:border-b-0 px-3 py-2">
      <div className="flex items-center gap-2.5">
        <div className="h-7 w-7 rounded-full bg-muted/60 animate-pulse" />
        <div className="h-3 w-10 rounded bg-muted/60 animate-pulse" />
        <div className="h-3 flex-1 rounded bg-muted/40 animate-pulse" />
        <div className="h-4 w-12 rounded bg-muted/40 animate-pulse" />
      </div>
    </li>
  );
}

export function AnalystActionsCard() {
  const interrogazione = useQuery({
    queryKey: ["analyst-actions"],
    refetchInterval: riprovaDaSola,
    queryFn: ({ signal }) => dashboard.analystActions(40, signal),
    // Analyst actions only change when fundamentals are re-fetched
    // (weekly TTL). A 5-min client cache avoids re-pinging on every
    // dashboard revisit while staying fresh enough.
    staleTime: 5 * 60_000,
  });
  const q = statoStabile(interrogazione);
  // FA-149: per difetto i tuoi titoli. Il server include sempre le loro
  // azioni, anche oltre il tetto di 40, quindi il filtro qui non perde niente.
  const [vista, setVista] = useState<"miei" | "tutti">("miei");
  // Show only genuine rating changes — hide the Maintain/Reiterate rows.
  const cambi = (q.data ?? []).filter((a) => CHANGE_ACTIONS.has(a.action));
  const items = vista === "miei" ? cambi.filter((a) => a.rilevanza) : cambi;
  const isEmpty = !q.isLoading && items.length === 0;
  // FA-222: coi titoli seguiti le righe sono centinaia, e sotto `lg` la scheda
  // non ha un'altezza: la home diventava lunga decine di schermate.
  const iniziali = useMediaQuery("(max-width: 1023px)") ? INIZIALI_TELEFONO : INIZIALI_PC;
  const { visibili, radice, altre } = useATappe(items, iniziali, vista);

  return (
    <Card ref={radice} className="h-full overflow-hidden flex flex-col">
      <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
        <div className={TESTATA_SCHEDA}>
          <SectionTitle
            icon={Gavel}
            label="Valutazioni analisti"
            right={
              <Segmentato etichetta="Quali titoli" valore={vista} onCambia={setVista}
                voci={[{ id: "miei", label: "I miei" }, { id: "tutti", label: "Tutti" }]} />
            }
          />
        </div>
        {q.isLoading ? (
          <ul className="relative flex-1 min-h-0 overflow-y-auto">
            {Array.from({ length: 10 }).map((_, i) => (
              <RowSkeleton key={i} />
            ))}
          </ul>
        ) : q.isError ? (
          /* Un errore diceva "nessun upgrade/downgrade recente": una
             affermazione sul mercato, fatta quando la fetch non e' arrivata. */
          <div className="p-4">
            <QueryError message="delle azioni analisti" errore={q.error} onRetry={q.refetch} isRetrying={q.isFetching} />
          </div>
        ) : isEmpty && vista === "miei" ? (
          <div className="flex-1 min-h-0 flex items-center justify-center px-4 text-center">
            <div className="text-xs text-muted-foreground">
              Nessun cambio di rating sui tuoi titoli negli ultimi 90 giorni.
              <br />
              <Button type="button" variant="testo" size="testo" className="mt-1" onClick={() => setVista("tutti")}>
                Mostra tutto il catalogo
              </Button>
            </div>
          </div>
        ) : isEmpty ? (
          <div className="flex-1 min-h-0 flex items-center justify-center px-4 text-center">
            <div className="text-xs text-muted-foreground">
              Nessun upgrade/downgrade recente.
              <br />
              <span className="text-muted-foreground">
                Compaiono qui i cambi di rating (upgrade / downgrade /
                initiation) degli ultimi 90 giorni man mano che i
                fondamentali vengono aggiornati.
              </span>
            </div>
          </div>
        ) : (
          <ul className="relative flex-1 min-h-0 overflow-y-auto" data-tappe>
            {visibili.map((a, i) => (
              <ActionRow key={`${a.ticker}-${a.date}-${a.firm}-${i}`} a={a} />
            ))}
            {items.length > iniziali && (
              <li className="p-2">
                {/* In «Tutti» il server manda solo le piu' recenti del
                    catalogo: il numero non e' un totale. */}
                <MostraAltre mostrate={visibili.length} totale={items.length} iniziali={iniziali}
                  coda={vista === "tutti" ? "recenti" : "in tutto"} onAltre={altre} />
              </li>
            )}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
