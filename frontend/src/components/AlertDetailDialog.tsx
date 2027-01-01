import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  CalendarRange,
  Check,
  ChevronDown,
  Clock,
  Code2,
  DollarSign,
  History,
  Pencil,
  ShieldAlert,
  Unplug,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import type { Alert, SignalChainStep, SignalSnapshot } from "@/api/types";
import { AlertKindChip, AlertToneChip } from "@/components/AlertChips";
import { HolderCountBadge } from "@/components/stocks/HolderCountBadge";
import { SignalChartSvg } from "@/components/SignalChartSvg";
import { AlertChartButton, type AlertChartLink } from "@/components/alert/AlertChartButton";
import { AlertSetupOrigin } from "@/components/alert/AlertSetupOrigin";
import { SignalBreadthRow } from "@/components/alert/SignalBreadthRow";
import { SignalSnapshotView } from "@/components/SignalSnapshotView";
import { OpenPlanBlock, PlanOutcomeBlock } from "@/components/alert/PlanOutcomeBlock";
import { ScalaStoricaBlock } from "@/components/alert/ScalaStoricaBlock";
import { CostiEtoroPiano } from "@/components/CostiEtoroPiano";
import { PlaybookView } from "@/components/PlaybookView";
import { Dopo } from "@/components/ui/dopo";
import { TrackTradeForm } from "@/components/TrackTradeForm";
import { StockLogo } from "@/components/dashboard/StockLogo";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePatchAlert } from "@/hooks/useAlertMutations";
import { useHolderCounts } from "@/hooks/useInstitutionals";
import { useSignalOhlcv } from "@/hooks/useSignalOhlcv";
import { formatMoney } from "@/lib/money";
import { earningsProximityDays as sharedEarningsProximityDays } from "@/lib/earningsProximity";
import {
  alertDelayDays,
  barraDiversaDalSegnale,
  detectionInstant,
  giornoDelSegnale,
  isAlertDelayed,
} from "@/lib/alertDates";
import { InfoHint } from "@/components/ui/info-hint";
import { entryPrice, priceHasMoved } from "@/lib/alertEntry";
import {
  TONE_BORDER_LEFT,
  TONE_TEXT,
  NATURE_BG,
  NATURE_LABEL,
  getAlertMeta,
  isSignalKind,
  resolveSnapshot,
  signalNature,
  type AlertTone,
} from "@/lib/alertMeta";
import { cn } from "@/lib/utils";
import { urlDopoSegnale } from "@/lib/studio";
import { conLivelloDelPiano } from "@/lib/annotazioni";
import { ESITO_META, formatR, giornoBreve } from "@/lib/planOutcome";
import { ingressiDelPiano, pianoDelSegnale } from "@/lib/tradePlaybook";
import { RigaConflitto } from "@/components/alert/SegnaleInConflitto";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";

export type { AlertChartLink };

interface Props {
  alert: Alert | null;
  onClose: () => void;
  /** Chiude senza tornare indietro nella cronologia: per chi poi scorre la
   *  pagina sotto, che il «indietro» riporterebbe dov'era. */
  onLascia?: () => void;
  /** Apre il segnale in conflitto al posto di questo. */
  onApriAltro?: (id: number) => void;
  chart?: AlertChartLink;
}

/* Format helpers */

function formatAbsolute(iso: string): string {
  return new Date(iso).toLocaleString("it-IT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatRelative(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "";
  const diffMin = (Date.now() - ts) / (1000 * 60);
  if (diffMin < 1) return "pochi secondi fa";
  if (diffMin < 60) return `${Math.round(diffMin)}m fa`;
  const diffH = diffMin / 60;
  if (diffH < 24) return `${Math.round(diffH)}h fa`;
  const diffD = diffH / 24;
  if (diffD < 30) return `${Math.round(diffD)}g fa`;
  const diffMo = diffD / 30;
  if (diffMo < 12) return `${Math.round(diffMo)} mesi fa`;
  return `${Math.round(diffMo / 12)} anni fa`;
}

/** Fallback horizon in trading days per snapshot.horizon bucket — mirrors the
 *  backend's `_H_BY_HORIZON` (signal_drift_service). Used only when the alert
 *  hasn't matured yet (no outcome_horizon_days); final fallback is 14. */
const HORIZON_FALLBACK_DAYS: Record<string, number> = { short: 5, medium: 21, long: 63 };

/** Days until the next earnings release IF it falls inside the signal's
 *  horizon window, else null.
 *
 *  ⚠️ Solo la FINESTRA e calcolata qui: la regola — leggi la data, contala da
 *  oggi, scarta il passato, confronta col limite — vive in
 *  `lib/earningsProximity.ts`. Questa funzione ne conteneva una copia privata
 *  finche il consumatore era uno solo; dal 2026-09-11 ce n'e un secondo (la
 *  riga del setup, con una finestra diversa) e due copie della stessa regola
 *  divergono in silenzio. Stessa forma di `lib/money.ts` e `lib/lensGap.ts`.
 *
 *  Quello che resta qui e giustamente locale: l'orizzonte di un segnale e una
 *  proprieta del segnale, non della regola. */
function earningsProximityDays(a: {
  next_earnings_date?: string | null;
  outcome_horizon_days?: number | null;
  snapshot: Record<string, unknown>;
}): number | null {
  const hzKey = (a.snapshot as { horizon?: unknown }).horizon;
  const horizon =
    a.outcome_horizon_days ??
    (typeof hzKey === "string" ? HORIZON_FALLBACK_DAYS[hzKey] : undefined) ??
    14;
  return sharedEarningsProximityDays(a.next_earnings_date, horizon);
}

function SnapshotRow({
  label,
  value,
  hint,
  valueTone,
}: {
  label: string;
  value: string;
  hint?: string;
  valueTone?: AlertTone;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 border-b border-border/40 last:border-b-0">
      <div className="flex flex-col min-w-0 flex-1">
        <span className="text-sm font-medium text-foreground/80">{label}</span>
        {hint && (
          <span className="text-xs text-muted-foreground italic mt-0.5">
            {hint}
          </span>
        )}
      </div>
      <span
        className={cn(
          "text-base font-bold tabular-nums shrink-0",
          valueTone ? TONE_TEXT[valueTone] : "text-foreground",
        )}
      >
        {value}
      </span>
    </div>
  );
}

const CHIUSO_COME: Record<string, string> = {
  stop: "allo stop", tp1: "al target", tp2: "al target",
  scaduto: "a orizzonte scaduto", ambigua: "con stop e target nella stessa seduta",
};

const spazioGrafico = <div data-testid="spazio-grafico" className="aspect-[680/264] w-full" />;

export function AlertDetailDialog({ alert, onClose, onLascia, onApriAltro, chart }: Props) {
  // Hooks run unconditionally, above the early-return guard. The OHLCV fetch is
  // gated on isSig so it fires only for signal alerts.
  const [showRaw, setShowRaw] = useState(false);
  const isSig = !!alert && isSignalKind(alert.rule_kind);
  const ohlcvQ = useSignalOhlcv(alert?.ticker, isSig);
  // «Apri l'altro» cambia il contenuto della stessa finestra: si riparte dall'alto.
  const finestra = useRef<HTMLDivElement>(null);
  useEffect(() => {
    finestra.current?.scrollTo?.({ top: 0 });
  }, [alert?.id]);
  // Smart-money badge: batch endpoint with a single-ticker "batch".
  // Empty array = disabled query (hooks must run unconditionally).
  const holderCounts = useHolderCounts(alert?.ticker ? [alert.ticker] : []);
  // Archivia/Disarchivia from the header — patches, then closes the dialog
  // (the list query is invalidated by the hook, so the row leaves the view).
  const patchAlert = usePatchAlert();

  if (!alert) {
    return <Dialog open={false} onOpenChange={(open) => !open && onClose()} />;
  }

  const meta = getAlertMeta(alert);
  const resolution = resolveSnapshot(alert.rule_kind, alert.snapshot ?? {});
  const hasResolvedRows = resolution.rows.length > 0;
  const hasRawData = Object.keys(alert.snapshot ?? {}).length > 0;
  const isArchived = alert.archived_at != null;
  // ⚠️ Dall'alert intero e non da `triggered_at`: quel campo viene riscritto
  // a ogni revisione, quindi misurava da quanto il segnale PERSISTE invece di
  // quanto ci ha messo a comparire. Vedi `alertDates.detectionInstant`.
  const delayed = isAlertDelayed(alert);
  const delta = alertDelayDays(alert);
  // Provenance: a snapshot revised after first emission (by a later scan or
  // an enrichment pass) carries `amended_at`. Surface it so the displayed
  // content — incl. confirmation steps appended later — is never mistaken for
  // analysis available at the original emission (`first_emitted_at`).
  const prov = alert.snapshot as {
    amended_at?: string;
    first_emitted_at?: string;
    amend_count?: number;
  };
  const amendedAt = typeof prov.amended_at === "string" ? prov.amended_at : null;
  const firstEmittedAt = typeof prov.first_emitted_at === "string" ? prov.first_emitted_at : null;
  const amendCount = typeof prov.amend_count === "number" ? prov.amend_count : null;
  // La data ORIGINARIA diverge da quella a schermo: l'aggiornamento in
  // cooldown ha spostato signal_date su una barra successiva, quindi il
  // riquadro «Data segnale» racconta l'ULTIMA osservazione e non la nascita
  // del segnale. Misurato in produzione il 2026-09-14: 2.807 alert VISIBILI
  // su 8.396 sono in questo stato, con punte di 371 revisioni — e l'unico
  // posto in cui la data originaria compariva era un attributo title, che su
  // un dispositivo tattile non si apre mai.
  // La barra del match quando e' un giorno diverso da quello di nascita, e
  // l'ultima revisione quando ce n'e' stata una: due fatti secondari, sotto
  // l'unica data in evidenza.
  const barraDiversa = barraDiversaDalSegnale(alert);
  // ⚠️ Una barra PRECEDENTE e una SUCCESSIVA raccontano due cose opposte: la
  // prima è una rilevazione tardiva (l'abbiamo visto giorni dopo la candela),
  // la seconda è il segnale che PERSISTE e la cui ancora avanza a ogni
  // scansione. Dirle con la stessa frase rimetterebbe in testa al lettore
  // proprio la confusione che questa data unica chiude.
  const barraTardiva = barraDiversa != null && barraDiversa < giornoDelSegnale(alert);
  const ultimaRevisione = amendedAt ? amendedAt.slice(0, 10) : null;
  // ⚠️ Il livello del PIANO, cioè quello della prima emissione: il riquadro
  // sta accanto al prezzo d'ingresso e allo stop, e mostrarne uno di un altro
  // istante rimetterebbe a schermo la mescolanza che `ingressiDelPiano` chiude.
  const inv = ingressiDelPiano(alert.snapshot).invalidation ?? null;
  const invLevel = inv && typeof inv.level === "number" ? inv.level : null;
  const dopoSegnale = urlDopoSegnale(alert);

  return (
    <Dialog open={alert !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent ref={finestra} pienoSuTelefono titoloFisso={alert.ticker} className="sm:max-w-4xl p-0 sm:overflow-y-auto">
        <DialogHeader
          className={cn("p-5 pb-4 space-y-2 border-l-4", TONE_BORDER_LEFT[meta.tone])}
        >
          <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <AlertKindChip alert={alert} />
              <AlertToneChip alert={alert} />
              {(() => {
                const nat = signalNature(
                  alert.rule_kind,
                  (alert.snapshot as { chain?: { label?: string }[] }).chain,
                );
                return nat ? (
                  <span className={cn("inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold", NATURE_BG[nat])}>
                    {NATURE_LABEL[nat]}
                  </span>
                ) : null;
              })()}
              {isArchived && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-muted text-muted-foreground">
                  Archiviato
                </span>
              )}
              {(() => {
                // Earnings-proximity risk flag: la trimestrale cade dentro
                // l'orizzonte del segnale → volatilità evento in arrivo.
                const gg = earningsProximityDays(alert);
                if (gg == null) return null;
                return (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60"
                    title={`Trimestrale il ${alert.next_earnings_date}: cade dentro l'orizzonte del segnale — attesa volatilità da evento.`}
                  >
                    <CalendarClock className="h-3 w-3" />
                    {gg === 0 ? "Earnings oggi" : `Earnings tra ${gg} gg`}
                  </span>
                );
              })()}
            </div>
            <div className="shrink-0 text-left sm:pr-6 sm:text-right">
              <div
                className={cn(
                  "flex items-center gap-1 text-[0.7059rem] font-semibold sm:justify-end",
                  delayed ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                )}
              >
                {delayed ? <Clock className="h-3 w-3" /> : <CalendarClock className="h-3 w-3" />}
                {delayed ? "Rilevato in ritardo" : "Rilevato"}
              </div>
              <div className="text-[0.7059rem] text-muted-foreground tabular-nums mt-0.5">
                {formatRelative(detectionInstant(alert))} - {formatAbsolute(detectionInstant(alert))}
              </div>
              {delayed && delta != null && (
                <div className="text-[0.6765rem] text-amber-700 dark:text-amber-300 italic mt-0.5">
                  +{delta}g vs segnale
                </div>
              )}
              {amendedAt && (
                <div
                  className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.6765rem] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60"
                  title={`Snapshot rivisto da uno scan successivo il ${formatAbsolute(amendedAt)}${
                    firstEmittedAt ? ` · emesso originariamente il ${formatAbsolute(firstEmittedAt)}` : ""
                  }. La catena riflette l'ultima revisione: eventi aggiunti dopo non risalgono alla data di emissione originale.`}
                >
                  <Pencil className="h-2.5 w-2.5" />
                  Rivisto {formatRelative(amendedAt)}
                </div>
              )}
              {/* Archivia/Disarchivia — patcha e chiude. La lista si aggiorna
                  via invalidazione della query (hook usePatchAlert). */}
              <Button
                variant="outline"
                size="sm"
                className="mt-2 h-7 text-xs"
                disabled={patchAlert.isPending}
                onClick={() =>
                  patchAlert.mutate(
                    { id: alert.id, archived: !isArchived },
                    { onSuccess: () => onClose() },
                  )
                }
                title={
                  isArchived
                    ? "Ripristina il segnale nella vista principale"
                    : "Sposta il segnale nell'archivio"
                }
              >
                {isArchived ? (
                  <>
                    <ArchiveRestore className="h-3.5 w-3.5 mr-1" /> Disarchivia
                  </>
                ) : (
                  <>
                    <Archive className="h-3.5 w-3.5 mr-1" /> Archivia
                  </>
                )}
              </Button>
            </div>
          </div>
          <DialogTitle className="text-2xl flex items-center gap-2 flex-wrap">
            {alert.ticker && <StockLogo ticker={alert.ticker} size="sm" />}
            {alert.ticker ? (
              <Link
                to={`/stocks/${encodeURIComponent(alert.ticker)}`}
                className="font-bold tracking-tight hover:underline decoration-2 underline-offset-4"
                title="Vai al dettaglio stock"
              >
                {alert.ticker}
              </Link>
            ) : (
              <span className="font-bold tracking-tight">-</span>
            )}
            {alert.name && (
              <span className="text-base font-medium text-muted-foreground truncate min-w-0">
                {alert.name}
              </span>
            )}
            {alert.ticker && (
              <HolderCountBadge count={holderCounts.data?.[alert.ticker]} />
            )}
          </DialogTitle>
          {/* Per un segnale chiuso e' la prima cosa che si cerca (FA-228). */}
          {alert.plan && (
            <p data-testid="esito-in-testata" className="text-xs font-semibold text-muted-foreground">
              Piano chiuso: {ESITO_META[alert.plan.esito]?.label ?? alert.plan.esito}, {formatR(alert.plan.r_multiple)}
            </p>
          )}
          <DialogDescription className="sr-only">
            Dettagli segnale {meta.label} per {alert.ticker ?? "ticker sconosciuto"}.
          </DialogDescription>
        </DialogHeader>

        <div data-testid="riquadri-segnale" className="px-5 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="rounded-lg border border-border/60 bg-muted/30 dark:bg-muted/15 p-3">
            <div className="flex items-center gap-1 text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold">
              <DollarSign className="h-3 w-3" />
              Prezzo alla rilevazione
              <InfoHint
                label="Prezzo alla rilevazione"
                text={
                  "Il prezzo a cui il segnale è comparso, cioè l'ingresso su cui poggia il piano " +
                  "qui sotto. Non cambia più. Il prezzo del segnale VIVO avanza invece a ogni " +
                  "revisione: quando i due si sono scostati, trovi anche quello."
                }
              />
            </div>
            <div className="text-2xl font-bold tabular-nums mt-1 leading-tight">
              {/* ⚠️ Era `$` cablato. Misurato in produzione, 2.669 segnali su
                  8.905 — il 30% — sono su titoli non quotati in dollari. */}
              {formatMoney(entryPrice(alert), alert.currency)}
            </div>
            {/* Due fatti diversi, entrambi giusti, mostrati come DUE invece di
                lasciarne vedere uno: il prezzo della rilevazione sopra, quello
                del segnale vivo qui, solo quando si sono scostati. */}
            {priceHasMoved(alert) && (
              <div className="text-[0.6765rem] text-muted-foreground mt-0.5">
                segnale vivo a {formatMoney(alert.trigger_price, alert.currency)}
              </div>
            )}
          </div>

          <div
            className={cn(
              "rounded-lg border p-3",
              invLevel != null
                ? "border-amber-300/70 bg-amber-50/60 dark:bg-amber-950/20"
                : "border-border/60 bg-muted/30 dark:bg-muted/15",
            )}
          >
            <div
              className={cn(
                "flex items-center gap-1 text-[0.7059rem] uppercase tracking-wider font-semibold",
                invLevel != null ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground",
              )}
            >
              <ShieldAlert className="h-3 w-3" />
              Invalidazione
            </div>
            {invLevel != null ? (
              <>
                <div className="text-2xl font-bold tabular-nums mt-1 leading-tight">
                  {formatMoney(invLevel, alert.currency)}
                </div>
                {inv?.reason && (
                  <div className="text-[0.7059rem] text-muted-foreground mt-0.5 leading-snug">
                    {inv.reason}
                  </div>
                )}
              </>
            ) : (
              <div className="text-base font-medium italic mt-1 leading-tight text-muted-foreground">
                n/d
              </div>
            )}
          </div>

          <div className="col-span-2 sm:col-span-1 rounded-lg border border-border/60 bg-muted/30 dark:bg-muted/15 p-3">
            <div className="flex items-center gap-1 text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold">
              <CalendarRange className="h-3 w-3" />
              Segnale del
              <InfoHint
                label="Comparso il"
                text={
                  "Il giorno in cui il segnale è comparso: è la barra su cui poggiano il prezzo "
                  + "d'ingresso, lo stop e i target. Se la regola aveva fatto match su una barra "
                  + "precedente, quella data è qui sotto insieme ai giorni di scarto. Finché il "
                  + "segnale persiste ogni scansione lo rivede: l'ultima revisione è un fatto "
                  + "diverso e sta anch'essa qui sotto, non in evidenza."
                }
              />
            </div>
            {alert.signal_date || firstEmittedAt ? (
              <>
                {/* ⚠️ UNA data in evidenza, e la scelta non e' cosmetica. Qui
                    stava `signal_date`, che per i detector di stato viene
                    ririmessa sull'ultima barra a ogni revisione: su MRNA
                    diceva «21 ago» mentre il piano era costruito sulla barra
                    del 12, e il riquadro accanto mostrava il prezzo di quel
                    12. Vedi `lib/alertDates.giornoDelSegnale`. */}
                <div className="text-base font-bold tabular-nums mt-1 leading-tight">
                  {new Date(`${giornoDelSegnale(alert)}T00:00:00`).toLocaleDateString("it-IT", {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })}
                </div>
                <div className="text-xs text-muted-foreground tabular-nums mt-0.5">
                  {giornoDelSegnale(alert)}
                </div>
                {barraTardiva && (
                  <div className="mt-1.5 pt-1.5 border-t border-border/50 text-[0.7059rem] leading-snug text-amber-700 dark:text-amber-300">
                    La candela è del{" "}
                    <span className="tabular-nums">{barraDiversa}</span>
                    {delta != null && delta > 0
                      ? `: rilevato ${delta} ${delta === 1 ? "giorno" : "giorni"} dopo.`
                      : "."}
                  </div>
                )}
                {amendCount != null && amendCount > 0 && ultimaRevisione && (
                  <div className="mt-1.5 pt-1.5 border-t border-border/50 text-[0.7059rem] leading-snug text-muted-foreground">
                    Poi rivisto {amendCount} {amendCount === 1 ? "volta" : "volte"},
                    l'ultima il <span className="tabular-nums">{ultimaRevisione}</span>
                    {!barraTardiva && barraDiversa ? (
                      <>
                        , con la condizione ancora valida sulla barra del{" "}
                        <span className="tabular-nums">{barraDiversa}</span>
                      </>
                    ) : null}
                    .
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="text-base font-medium italic mt-1 leading-tight text-muted-foreground">
                  n/d
                </div>
                <div
                  className="text-xs text-muted-foreground italic mt-0.5"
                  title="Segnale legacy creato prima della data segnale"
                >
                  legacy
                </div>
              </>
            )}
          </div>
        </div>

        {isSignalKind(alert.rule_kind) && (
          <div className="px-5 pt-4">
            <div className="text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold mb-2">
              Grafico del segnale
            </div>
            {/* Lo spazio resta riservato finche' le barre arrivano: sotto ci
                sono il piano e i suoi comandi, che non devono saltare. */}
            <Dopo key={alert.id} riserva={spazioGrafico}>
              {ohlcvQ.isLoading ? spazioGrafico : (
                <SignalChartSvg
                  bars={ohlcvQ.data ?? []}
                  annotations={conLivelloDelPiano((alert.snapshot as { annotations?: SignalSnapshot["annotations"] }).annotations, invLevel)}
                  chain={(alert.snapshot as { chain?: SignalChainStep[] }).chain ?? []}
                />
              )}
            </Dopo>
            {dopoSegnale && (
              <Link
                to={dopoSegnale}
                className="mt-1 inline-flex items-center gap-1 py-1.5 text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
              >
                <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Le altre volte su {alert.ticker}
              </Link>
            )}
          </div>
        )}

        {isSignalKind(alert.rule_kind) && (() => {
          // ⚠️ Sul prezzo della PRIMA emissione: e' l'ingresso che il
          // magazzino dei piani misura, e mostrare una geometria mentre se ne
          // misura un'altra e' peggio di non mostrarla.
          const pb = pianoDelSegnale(alert);
          return (
            <div className="px-5 pt-2 pb-4">
              <div className="text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold mb-2">
                Piano operativo{alert.plan ? " di allora" : ""}
              </div>
              {pb ? (
                <>
                  <PlaybookView playbook={pb} currency={alert.currency ?? null} />
                  {/* Quanto costa davvero su eToro, con la leva del conto (FA-126). */}
                  {alert.ticker && !alert.plan && (
                    <div className="mt-2">
                      <CostiEtoroPiano ticker={alert.ticker} playbook={pb} />
                    </div>
                  )}
                  {/* B3-6: persiste entry/stop/target del piano come
                      posizione tracciata (P&L live + chiusura automatica
                      su stop/target). Prefill dal playbook + alert_id. */}
                  {/* A piano chiuso i livelli sono storia: tracciarli aprirebbe
                      una posizione con un ingresso mai avuto (FA-228). */}
                  {alert.plan && (
                    <p data-testid="piano-chiuso" className="mt-2 text-xs text-muted-foreground">
                      Piano chiuso il {giornoBreve(alert.plan.resolved_date)} {CHIUSO_COME[alert.plan.esito] ?? ""}. I livelli qui sopra sono quelli di allora.
                    </p>
                  )}
                  {alert.ticker && !alert.plan && (
                    <TrackTradeForm
                      currency={alert.currency ?? null}
                      key={alert.id}
                      ticker={alert.ticker}
                      alertId={alert.id}
                      playbook={pb}
                    />
                  )}
                </>
              ) : (
                <div className="rounded-lg border border-dashed border-border/60 p-3 text-xs text-muted-foreground italic text-center">
                  Piano non disponibile: manca un livello di stop strutturale per questo segnale.
                </div>
              )}
            </div>
          );
        })()}

        <Dopo key={`perche-${alert.id}`}>
        <div data-testid="perche-del-segnale" className="px-5 pt-4 pb-1">
          {!isSignalKind(alert.rule_kind) && (
            <div className="text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold mb-2">
              Snapshot del trigger
            </div>
          )}
          {/* Ampiezza prima dello snapshot: dice se leggere i numeri sotto
              come un fatto del titolo o come una condizione di mercato. */}
          {alert.in_conflitto_con && (
            <div className="mb-3">
              <RigaConflitto c={alert.in_conflitto_con} onApri={onApriAltro} />
            </div>
          )}
          <div className="mb-3">
            <SignalBreadthRow
              alertId={alert.id}
              sameTone={alert.same_day_same_tone}
              sameToneSector={alert.same_day_same_tone_sector}
              oppositeTone={alert.same_day_opposite_tone}
            />
          </div>
          {/* FA-066: da dove viene il segnale e dove sta sul grafico. Accanto
              all'ampiezza, perche' rispondono alla stessa domanda — come
              leggere questo evento nella storia del titolo — prima dei numeri. */}
          {(alert.setup_origin || chart) && (
            <div className="mb-3 space-y-2">
              <AlertSetupOrigin alert={alert} />
              <AlertChartButton alert={alert} chart={chart} onClose={onLascia ?? onClose} />
            </div>
          )}
          {isSignalKind(alert.rule_kind) ? (
            <SignalSnapshotView
              snapshot={alert.snapshot ?? {}}
              showInvalidation={false}
              detector={(alert.rule_kind ?? "").replace(/^signal:/, "") || undefined}
            />
          ) : hasResolvedRows ? (
            <div className="rounded-lg border border-border/60 px-3 py-1">
              {resolution.rows.map((r) => (
                <SnapshotRow key={r.label} {...r} />
              ))}
            </div>
          ) : hasRawData ? (
            <pre className="rounded-lg border border-border/60 bg-muted/40 dark:bg-muted/15 p-3 text-xs overflow-auto max-h-48 leading-relaxed">
              {JSON.stringify(alert.snapshot, null, 2)}
            </pre>
          ) : (
            <div className="rounded-lg border border-dashed border-border/60 p-3 text-xs text-muted-foreground italic text-center">
              Nessun dato di snapshot per questo segnale.
            </div>
          )}

          {(hasResolvedRows || isSignalKind(alert.rule_kind)) && hasRawData && (
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <Code2 className="h-3 w-3" />
              {showRaw ? "Nascondi" : "Mostra"} JSON grezzo
              <ChevronDown
                className={cn("h-3 w-3 transition-transform", showRaw && "rotate-180")}
              />
            </button>
          )}
          {(hasResolvedRows || isSignalKind(alert.rule_kind)) && hasRawData && showRaw && (
            <pre className="mt-2 rounded-lg border border-border/60 bg-muted/40 dark:bg-muted/15 p-3 text-xs overflow-auto max-h-48 leading-relaxed">
              {JSON.stringify(alert.snapshot, null, 2)}
            </pre>
          )}
        </div>
        </Dopo>

        <Dopo key={`esito-${alert.id}`}>
        {/* Esito realizzato — dal warehouse signal_outcomes. Presente solo per
            segnali con signal_date: maturato → valori reali; altrimenti hint
            "in maturazione". I legacy senza signal_date non maturano mai →
            nessuna sezione. */}
        {isSignalKind(alert.rule_kind) && alert.signal_date && (
          <div className="px-5 pt-4">
            {/* «Direzione», non «Esito»: quel nome prometteva di rispondere a
                «com'e' andato questo segnale» e rispondeva a una domanda
                sola — se la direzione avesse pagato a orizzonte fisso. Il
                piano, cioe' stop e target, sta nel blocco qui sotto. */}
            <div className="text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold mb-2">
              Direzione all'orizzonte
            </div>
            {alert.outcome_hit != null ? (
              (() => {
                const hit = alert.outcome_hit;
                const fwd = alert.outcome_fwd_return;
                const mkt = alert.outcome_mkt_excess;
                const hz = alert.outcome_horizon_days;
                const fmtPct = (v: number) => `${v >= 0 ? "+" : ""}${(v * 100).toFixed(2)}%`;
                return (
                  <div
                    className={cn(
                      "rounded-lg border p-3 flex items-center gap-5 flex-wrap",
                      hit
                        ? "border-emerald-300/70 bg-emerald-50/60 dark:bg-emerald-950/20"
                        : "border-rose-300/70 bg-rose-50/60 dark:bg-rose-950/20",
                    )}
                  >
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold",
                        hit
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                          : "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
                      )}
                    >
                      {hit ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                      {hit ? "Direzione azzeccata" : "Direzione mancata"}
                    </span>
                    <div>
                      <div className="text-[0.6765rem] uppercase tracking-wider text-muted-foreground font-semibold">
                        Ritorno su {hz ?? "?"} sedute
                      </div>
                      <div
                        className={cn(
                          "font-bold tabular-nums",
                          fwd != null && fwd >= 0
                            ? TESTO_SU
                            : TESTO_GIU,
                        )}
                      >
                        {fwd != null ? fmtPct(fwd) : "n/d"}
                      </div>
                    </div>
                    {(() => {
                      /* Il prezzo da cui il rendimento e' misurato: la chiusura del
                         giorno in cui il segnale e' comparso, di norma lo stesso del
                         box in cima. Si mostra solo quando i due divergono: segnale
                         comparso prima della chiusura, mercati chiusi, o barre
                         corrette dopo (FA-069). */
                      const entry = alert.outcome_entry_close;
                      const tp = entryPrice(alert);
                      if (entry == null || tp == null) return null;
                      const scarto = Math.abs(entry - tp) / (tp || 1);
                      if (scarto <= 0.005) return null;
                      return (
                        <div title="La chiusura del giorno in cui il segnale è comparso, da cui il rendimento è stato calcolato. Può differire dal prezzo in cima se il segnale è comparso prima di quella chiusura, se i mercati erano chiusi o se le barre sono state corrette dopo.">
                          <div className="text-[0.6765rem] uppercase tracking-wider text-muted-foreground font-semibold">
                            Ingresso misurato
                          </div>
                          <div className="font-bold tabular-nums">
                            {formatMoney(entry, alert.currency)}
                          </div>
                        </div>
                      );
                    })()}
                    {mkt != null && (
                      <div title="Excess market-neutral: quanto il segnale ha battuto la MEDIANA dell'universo nella sua direzione, sulla stessa finestra di misura. La mediana e non la media: i rendimenti trasversali sono asimmetrici a destra, quindi la media sta sopra il titolo tipico e addebiterebbe ~1,6pp a ogni segnale rialzista.">
                        <div className="text-[0.6765rem] uppercase tracking-wider text-muted-foreground font-semibold">
                          Excess vs mercato
                        </div>
                        <div
                          className={cn(
                            "font-bold tabular-nums",
                            mkt >= 0
                              ? TESTO_SU
                              : TESTO_GIU,
                          )}
                        >
                          {fmtPct(mkt)}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              alert.series_stalled ? (
                /* ⚠️ Per questi alert la frase «l'orizzonte non è ancora
                   trascorso» è FALSA: non trascorrerà. La serie prezzi del
                   titolo si è fermata, quindi le barre che servono a misurare
                   l'esito non arriveranno. Si dichiara il FATTO — la data
                   dell'ultima barra — e non solo la conclusione. */
                <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/20 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <Unplug className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <div className="leading-snug">
                    <span className="font-semibold">Esito non raggiungibile.</span>{" "}
                    La serie prezzi di {alert.ticker} si è fermata
                    {alert.series_last_bar ? (
                      <>
                        {" "}il{" "}
                        <span className="tabular-nums font-semibold">
                          {alert.series_last_bar}
                        </span>
                      </>
                    ) : null}
                    : le barre che servono a misurare l'orizzonte non arrivano
                    più. Finché il titolo non torna a quotare, questo segnale non
                    maturerà.
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground italic">
                  Direzione: si misura a fine orizzonte.
                </p>
              )
            )}
          </div>
        )}

        {/* ⚠️ La SECONDA domanda, accanto a quella sopra e non al posto suo.
            «Direzione» dice se il detector ha previsto la deriva a orizzonte
            fisso; questo dice se il piano si sarebbe chiuso in guadagno, e
            quale gamba l'ha chiuso. Un segnale puo' prendere il target in tre
            sedute e finire l'orizzonte sotto il prezzo d'ingresso: sono due
            fatti diversi, entrambi veri, e fonderli cambierebbe in silenzio
            ogni numero d'efficacia gia' a schermo. */}
        {isSignalKind(alert.rule_kind) && (
          <div className="px-5 pt-4">
            <div className="mb-2 flex items-center gap-1 text-[0.7059rem] font-semibold uppercase tracking-wider text-muted-foreground">
              Piano · stop contro target
            </div>
            {alert.plan ? <PlanOutcomeBlock plan={alert.plan} /> : <OpenPlanBlock id={alert.id} />}
            {/* FA-206: fin dove arrivano i piani simili, per chi chiude a mano. */}
            <div className="mt-2">
              <ScalaStoricaBlock id={alert.id} piccoChiuso={alert.plan ? alert.plan.peak_fraction ?? null : undefined} />
            </div>
          </div>
        )}
        </Dopo>

      </DialogContent>
    </Dialog>
  );
}
