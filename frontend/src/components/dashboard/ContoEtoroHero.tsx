import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronUp, Minus } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import type { EtoroAndamento, EtoroStrumentoOggi, EtoroVivo } from "@/api/etoro";
import { FlashValue } from "@/components/ui/FlashValue";
import { InfoHint } from "@/components/ui/info-hint";
import { QueryError } from "@/components/ui/query-error";
import { useEtoroAndamento } from "@/hooks/useEtoro";
import { fmtPct } from "@/lib/etoroPortafoglio";
import { formatMoneyGrouped as formatMoney, formatMoneyGroupedSigned as formatMoneySigned } from "@/lib/money";
import {
  INTERVALLI,
  type Intervallo,
  periodoDi,
  piuVicino,
  serieDi,
  tracciato,
  verso,
} from "@/lib/patrimonio";
import { cn } from "@/lib/utils";
import { contoCompattoSalvato, salvaContoCompatto } from "@/lib/contoCompatto";
import { TESTO_GIU } from "@/lib/toni";
import { Segmentato } from "@/components/ui/segmentato";
import { numero } from "@/lib/numeri";

/* ─── Il conto eToro in cima alla home (FA-127) ───────────────────────────
 *
 * La prima cosa che si vede aprendo l'app: quanto vale il conto adesso e
 * come si e' mosso. Tre zone, che sotto i 1024px si impilano:
 *
 *   saldo        il numero grande (lampeggia quando cambia), il giorno in
 *                dollari e in %, e le quattro grandezze di un conto a leva:
 *                P/L aperto, margine usato, esposizione con la leva
 *                effettiva, cassa.
 *   curva        il valore nel tempo, Oggi / 1S / 1M / 3M / 1A, e sotto il
 *                rendimento del periodo SENZA versamenti (`generato`).
 *   movimenti    chi muove il conto oggi: il guadagno del giorno per
 *                strumento, calcolato da eToro.
 *
 * ⚠️ Altezza FISSA per ogni larghezza (gate CLS 0,1, FA-106): la home
 * aspetta questi dati prima di disegnarsi (`HomePage`), e qui dentro cio' che
 * arriva dopo — la curva — ha gia' il suo riquadro. Le classi sono letterali.
 *
 * ⚠️ La curva del VALORE comprende versamenti e prelievi: puo' salire mentre
 * il conto perde. Per questo il numero sotto la curva e' il P/L generato, e la
 * curva lo dice. La sua % e' sul capitale MEDIO (Modified Dietz, lato server):
 * su un valore di partenza vicino a zero uscirebbe una percentuale a tre cifre.
 */

const ALTEZZA = "h-[700px] lg:h-[300px]";
/** La forma compatta (2026-12-01): una riga, alta uguale a ogni larghezza. */
const ALTEZZA_COMPATTA = "h-14";

function tono(v: number | null | undefined): string {
  if (v == null || v === 0) return "text-muted-foreground";
  return v > 0 ? "text-emerald-700 dark:text-emerald-400" : TESTO_GIU;
}

function ora(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
}

const USD = (v: number) => formatMoney(v, "USD");

/** L'intestazione di una colonna. ⚠️ Altezza FISSA (h-7, quella del gruppo di
 *  bottoni della curva): con l'altezza del contenuto i tre titoli stavano a tre
 *  quote diverse, perche' solo la curva ha dei bottoni accanto al titolo. */
function Intestazione({ titolo, destra }: { titolo: React.ReactNode; destra?: React.ReactNode }) {
  return (
    <div className="flex h-7 shrink-0 items-center justify-between gap-2">
      <span className="inline-flex items-center gap-1 text-[0.6765rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {titolo}
      </span>
      {destra}
    </div>
  );
}

function Tessera({ etichetta, children, sotto, className }: {
  etichetta: string; children: React.ReactNode; sotto?: React.ReactNode; className?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border/50 bg-background/60 px-2.5 py-1.5 backdrop-blur-sm">
      <div className="truncate text-[0.6471rem] font-semibold uppercase tracking-wider text-muted-foreground">{etichetta}</div>
      <div className={cn("truncate text-sm font-semibold tabular-nums", className)}>{children}</div>
      {sotto && <div className="truncate text-[0.6471rem] text-muted-foreground tabular-nums">{sotto}</div>}
    </div>
  );
}

function Saldo({ v, onComprimi }: { v: EtoroVivo; onComprimi: () => void }) {
  const Freccia = !v.guadagno_giorno ? Minus : v.guadagno_giorno > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="flex min-h-0 flex-col justify-between gap-3 p-4">
      <div>
        <Intestazione
          titolo="Conto eToro"
          destra={
            <span className="inline-flex items-center gap-1.5 text-[0.6471rem] text-muted-foreground">
              <span
                aria-hidden
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  v.in_ritardo ? "bg-amber-500" : "bg-emerald-500",
                )}
              />
              {v.in_ritardo ? `fermo · ${ora(v.aggiornato_il)}` : `dal vivo · ${ora(v.aggiornato_il)}`}
              <button type="button" onClick={onComprimi} aria-expanded="true"
                className="ml-1 inline-flex h-6 items-center gap-0.5 rounded-md px-1.5 text-[0.6765rem] font-medium hover:bg-accent hover:text-foreground">
                <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                Comprimi
              </button>
            </span>
          }
        />
        <FlashValue
          value={v.valore}
          format={USD}
          className="mt-1 block text-[2.35rem] font-bold leading-none tracking-tight tabular-nums lg:text-[2.6rem]"
        />
        <div className={cn("mt-2 flex items-center gap-1.5 text-sm font-semibold tabular-nums", tono(v.guadagno_giorno))}>
          <Freccia className="h-4 w-4 shrink-0" aria-hidden />
          <span>{formatMoneySigned(v.guadagno_giorno, "USD")}</span>
          <span className="text-xs">({fmtPct(v.guadagno_giorno_pct, 2)})</span>
          <span className="font-normal text-muted-foreground">oggi</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <Tessera etichetta="P/L aperto" className={tono(v.pnl_aperto)}>
          {formatMoneySigned(v.pnl_aperto, "USD")}
        </Tessera>
        <Tessera etichetta="Margine usato">
          {formatMoney(v.margine_usato, "USD")}
        </Tessera>
        <Tessera
          etichetta="Esposizione"
          sotto={v.leva_effettiva != null ? `leva effettiva ×${numero(v.leva_effettiva, 1)}` : undefined}
        >
          {formatMoney(v.esposizione, "USD")}
        </Tessera>
        <Tessera etichetta="Cassa disponibile">{formatMoney(v.cassa, "USD")}</Tessera>
      </div>
    </div>
  );
}

function Curva({ v, a, inAttesa }: { v: EtoroVivo; a: EtoroAndamento | undefined; inAttesa: boolean }) {
  const [intervallo, setIntervallo] = useState<Intervallo>("1M");
  const [cursore, setCursore] = useState<number | null>(null);
  const riquadro = useRef<HTMLDivElement>(null);
  const serie = useMemo(() => serieDi(intervallo, a, v), [intervallo, a, v]);
  const t = useMemo(() => tracciato(serie, 1000, 300), [serie]);
  const periodo = periodoDi(intervallo, a);
  const dir = verso(serie);
  const colore = dir === "giu" ? "rgb(225 29 72)" : "rgb(5 150 105)";
  const punto = t && cursore != null ? piuVicino(t, cursore) : null;
  const etichetta = INTERVALLI.find((i) => i.chiave === intervallo)!.etichetta;
  const descrizione = t
    ? `Valore del conto, intervallo ${etichetta}: da ${USD(serie.punti[0].v)} a ${USD(serie.punti[serie.punti.length - 1].v)}`
    : `Valore del conto, intervallo ${etichetta}: dati insufficienti`;

  return (
    <div className="flex min-h-0 flex-col p-4">
      <Intestazione
        titolo={
          <>
            Andamento
            <InfoHint
              label="Che cosa mostra la curva"
              text="Il valore del conto Trading a fine giornata, e oggi minuto per minuto. Comprende versamenti e prelievi: il rendimento vero del periodo è il P/L generato qui sotto, cioè i profitti chiusi più la variazione del P/L aperto. La percentuale è sul capitale mediamente impegnato nel periodo: un versamento conta per i giorni in cui è rimasto nel conto, non come se ci fosse stato dall'inizio."
            />
          </>
        }
        destra={
        <Segmentato etichetta="Intervallo della curva" valore={intervallo} onCambia={setIntervallo}
          voci={INTERVALLI.map((i) => ({ id: i.chiave, label: i.etichetta }))} />
        }
      />

      <div
        ref={riquadro}
        className="relative my-2 min-h-0 flex-1"
        onPointerMove={(e) => {
          const r = riquadro.current?.getBoundingClientRect();
          if (r && r.width > 0) setCursore(((e.clientX - r.left) / r.width) * 1000);
        }}
        onPointerLeave={() => setCursore(null)}
      >
        {t ? (
          <>
            <svg viewBox="0 0 1000 300" preserveAspectRatio="none" className="absolute inset-x-0 bottom-4 top-4 h-[calc(100%-2rem)] w-full" role="img" aria-label={descrizione}>
              <defs>
                <linearGradient id="conto-etoro-area" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={colore} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={colore} stopOpacity="0" />
                </linearGradient>
              </defs>
              {t.yBase != null && (
                <line x1="0" x2="1000" y1={t.yBase} y2={t.yBase} stroke="currentColor" strokeOpacity="0.25"
                  strokeDasharray="6 6" vectorEffect="non-scaling-stroke" className="text-muted-foreground" />
              )}
              <path d={t.area} fill="url(#conto-etoro-area)" />
              <path d={t.linea} fill="none" stroke={colore} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              {punto && (
                <line x1={punto.x} x2={punto.x} y1="0" y2="300" stroke="currentColor" strokeOpacity="0.35"
                  vectorEffect="non-scaling-stroke" className="text-foreground" />
              )}
            </svg>
            <span className="pointer-events-none absolute right-0 top-0 text-[0.6471rem] tabular-nums text-muted-foreground">{USD(t.max)}</span>
            <span className="pointer-events-none absolute bottom-0 right-0 text-[0.6471rem] tabular-nums text-muted-foreground">{USD(t.min)}</span>
            {punto && (
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background"
                style={{ left: `${punto.x / 10}%`, top: `calc(1rem + (100% - 2rem) * ${punto.y / 300})`, width: 10, height: 10, background: colore }}
                aria-hidden
              />
            )}
            {punto && (
              <div className="pointer-events-none absolute left-0 top-0 rounded-md border bg-popover/95 px-2 py-1 text-[0.6765rem] tabular-nums shadow-sm">
                <span className="font-semibold">{USD(punto.p.v)}</span>{" "}
                <span className="text-muted-foreground">
                  {new Date(punto.p.t).toLocaleString("it-IT", intervallo === "oggi"
                    ? { hour: "2-digit", minute: "2-digit" }
                    : { day: "2-digit", month: "short" })}
                </span>
              </div>
            )}
          </>
        ) : (
          <div className={cn("absolute inset-0 flex items-center justify-center rounded-md text-xs text-muted-foreground",
            inAttesa && "animate-pulse bg-muted/40")}>
            {inAttesa ? "" : intervallo === "oggi" ? "La curva di oggi si riempie durante la giornata." : "Storico non ancora disponibile."}
          </div>
        )}
      </div>

      <div className="min-h-[1.25rem] text-xs tabular-nums">
        {intervallo === "oggi" ? (
          <span className="text-muted-foreground">
            Dalla chiusura di ieri:{" "}
            <span className={cn("font-semibold", tono(v.guadagno_giorno))}>
              {formatMoneySigned(v.guadagno_giorno, "USD")} ({fmtPct(v.guadagno_giorno_pct, 2)})
            </span>
          </span>
        ) : periodo ? (
          <div className="flex flex-wrap gap-x-4 gap-y-0.5">
            <span className="text-muted-foreground">
              P/L generato{" "}
              <span className={cn("font-semibold", tono(periodo.generato))}>
                {formatMoneySigned(periodo.generato, "USD")} ({fmtPct(periodo.generato_pct)})
              </span>
            </span>
            {periodo.flussi != null && Math.abs(periodo.flussi) >= 1 && (
              <span className="text-muted-foreground">
                versamenti netti <span className="font-semibold text-foreground">{formatMoneySigned(periodo.flussi, "USD")}</span>
              </span>
            )}
            <span className="text-muted-foreground">dal {new Date(`${periodo.dal}T12:00:00Z`).toLocaleDateString("it-IT", { day: "2-digit", month: "short" })}</span>
          </div>
        ) : (
          <span className="text-muted-foreground">Rendimento del periodo non ancora calcolabile.</span>
        )}
      </div>
    </div>
  );
}

/** Quante righe: dieci riempiono il riquadro a tutta altezza da `lg`. Sul
 *  telefono la colonna sta sotto la curva e se ne mostrano cinque, perche'
 *  ogni riga in piu' la toglierebbe alla curva (l'altezza totale e' fissa). */
const RIGHE_MOVIMENTI = 10;
const RIGHE_TELEFONO = 5;

function Movimenti({ strumenti }: { strumenti: EtoroStrumentoOggi[] }) {
  const righe = strumenti.filter((s) => s.guadagno_giorno != null).slice(0, RIGHE_MOVIMENTI);
  const massimo = Math.max(...righe.map((s) => Math.abs(s.guadagno_giorno ?? 0)), 1);
  return (
    <div className="flex min-h-0 flex-col p-4">
      <Intestazione titolo="Movers" />
      {righe.length === 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">Nessun movimento ancora oggi.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {righe.map((s, i) => {
            const g = s.guadagno_giorno ?? 0;
            const largo = `${(Math.abs(g) / massimo) * 50}%`;
            const nome = s.ticker ?? s.simbolo ?? `#${s.instrument_id}`;
            return (
              <li
                key={s.instrument_id}
                className={cn(
                  "grid-cols-[4.5rem_minmax(0,1fr)_4.75rem] items-center gap-2 text-xs",
                  i < RIGHE_TELEFONO ? "grid" : "hidden lg:grid",
                )}
                title="Guadagno di oggi su questo strumento, calcolato da eToro"
              >
                {s.ticker ? (
                  <Link to={`/stocks/${encodeURIComponent(s.ticker)}`} className="truncate font-semibold hover:underline">{nome}</Link>
                ) : (
                  <span className="truncate font-semibold">{nome}</span>
                )}
                <div className="relative h-2 rounded-full bg-muted/60" aria-hidden>
                  <span className="absolute left-1/2 top-0 h-full w-px bg-border" />
                  <span
                    className={cn("absolute top-0 h-full rounded-full",
                      g >= 0 ? "left-1/2 bg-emerald-500/80" : "right-1/2 bg-rose-500/80")}
                    style={{ width: largo }}
                  />
                </div>
                <span className={cn("text-right font-semibold tabular-nums", tono(g))}>{formatMoneySigned(g, "USD")}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** `v` arriva dalla home, che lo aspetta prima di disegnarsi. */
/** Il posto del conto mentre la risposta arriva, alla stessa altezza
 *  (A-05): il resto della dashboard non aspetta piu' il conto. */
export function ContoEtoroScheletro() {
  const [compatto] = useState(contoCompattoSalvato);
  return (
    <div
      className={cn("rounded-xl border bg-card shadow-sm", compatto ? ALTEZZA_COMPATTA : ALTEZZA)}
      role="status"
      aria-label="Caricamento del conto eToro"
    >
      <div className="h-full w-full animate-pulse rounded-xl bg-muted/30" />
    </div>
  );
}

/** Il conto non ha risposto e non c'e' niente da mostrare (FA-226): il posto
 *  resta, alto quanto lo scheletro, anche mentre riprova. Prima spariva e la
 *  pagina saliva di 700px, e a ogni tentativo scendeva e risaliva. */
export function ContoEtoroErrore({ errore, inCorso, onRiprova }: {
  errore: unknown; inCorso: boolean; onRiprova: () => unknown;
}) {
  const [compatto] = useState(contoCompattoSalvato);
  return (
    <section
      aria-label="Il tuo conto eToro"
      className={cn(
        "flex items-center justify-center gap-3 rounded-xl border bg-card px-4 text-card-foreground shadow-sm",
        compatto ? ALTEZZA_COMPATTA : cn("flex-col", ALTEZZA),
      )}
    >
      <span className="text-[0.6765rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        Conto eToro
      </span>
      {compatto ? (
        <span className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
          <span className="truncate">non caricato</span>
          <button type="button" onClick={() => onRiprova()} disabled={inCorso}
            className="min-h-6 shrink-0 font-semibold underline underline-offset-2 disabled:opacity-50">
            Riprova
          </button>
        </span>
      ) : (
        <QueryError message="del conto" errore={errore} onRetry={onRiprova} isRetrying={inCorso} />
      )}
    </section>
  );
}

/** Il conto in una riga (2026-12-01): valore, giornata, P/L aperto, leva e
 *  cassa. Sotto sm restano valore e giornata: la riga non va a capo. */
function RigaCompatta({ v, onEspandi }: { v: EtoroVivo; onEspandi: () => void }) {
  const giornata = v.guadagno_giorno ?? 0;
  const Freccia = !giornata ? Minus : giornata > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <section
      aria-label="Il tuo conto eToro, compatto"
      className={cn("relative flex items-center gap-4 overflow-hidden rounded-xl border bg-card px-4 text-card-foreground shadow-sm", ALTEZZA_COMPATTA)}
    >
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1",
        giornata > 0 ? "bg-emerald-500/70" : giornata < 0 ? "bg-rose-500/70" : "bg-muted")} />
      <span className="hidden shrink-0 items-center gap-1.5 text-[0.6765rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground sm:inline-flex">
        <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", v.in_ritardo ? "bg-amber-500" : "bg-emerald-500")} />
        Conto eToro
      </span>
      <FlashValue value={v.valore} format={USD} className="shrink-0 text-xl font-bold tabular-nums tracking-tight" />
      <span className={cn("inline-flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums", tono(v.guadagno_giorno))}>
        <Freccia className="h-4 w-4" aria-hidden />
        {formatMoneySigned(v.guadagno_giorno, "USD")}
        <span className="text-xs">({fmtPct(v.guadagno_giorno_pct, 2)})</span>
      </span>
      <span className="hidden min-w-0 items-baseline gap-4 truncate text-xs tabular-nums text-muted-foreground md:flex">
        <span>P/L aperto <strong className={cn("font-semibold", tono(v.pnl_aperto))}>{formatMoneySigned(v.pnl_aperto, "USD")}</strong></span>
        {v.leva_effettiva != null && (
          <span className="hidden lg:inline">leva <strong className="font-semibold text-foreground">×{numero(v.leva_effettiva, 1)}</strong></span>
        )}
        <span className="hidden xl:inline">cassa <strong className="font-semibold text-foreground">{formatMoney(v.cassa, "USD")}</strong></span>
      </span>
      <button type="button" onClick={onEspandi} aria-expanded="false"
        className="ml-auto inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground">
        <ChevronDown className="h-4 w-4" aria-hidden />
        <span className="hidden sm:inline">Espandi</span>
        <span className="sr-only sm:hidden">Espandi il conto</span>
      </button>
    </section>
  );
}

export function ContoEtoroHero({ v }: { v: EtoroVivo }) {
  const [compatto, setCompatto] = useState(contoCompattoSalvato);
  const cambia = (c: boolean) => {
    setCompatto(c);
    salvaContoCompatto(c);
  };
  if (compatto) return <RigaCompatta v={v} onEspandi={() => cambia(false)} />;
  return <ContoEsteso v={v} onComprimi={() => cambia(true)} />;
}

function ContoEsteso({ v, onComprimi }: { v: EtoroVivo; onComprimi: () => void }) {
  const a = useEtoroAndamento();
  const giornata = v.guadagno_giorno ?? 0;
  return (
    <section
      aria-label="Il tuo conto eToro"
      className={cn("relative overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm", ALTEZZA)}
    >
      {/* Un alone che prende il colore della giornata: il verso si legge prima del numero. */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute -left-32 -top-32 h-80 w-80 rounded-full blur-3xl",
          giornata > 0 ? "bg-emerald-500/15" : giornata < 0 ? "bg-rose-500/15" : "bg-muted/40",
        )}
      />
      <div className="relative grid h-full grid-rows-[auto_minmax(0,1fr)_auto] divide-y divide-border/50 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1.65fr)_minmax(0,0.95fr)] lg:grid-rows-1 lg:divide-x lg:divide-y-0">
        <Saldo v={v} onComprimi={onComprimi} />
        <Curva v={v} a={a.data} inAttesa={a.isLoading} />
        <Movimenti strumenti={v.strumenti} />
      </div>
    </section>
  );
}
