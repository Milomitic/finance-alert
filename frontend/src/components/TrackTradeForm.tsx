import { Briefcase, Check, Loader2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLiveQuote } from "@/hooks/useLiveQuote";
import { useOpenPosition } from "@/hooks/usePositions";
import { formatMoney, formatMoneyGrouped } from "@/lib/money";
import { numeroDigitato } from "@/lib/numeroDigitato";
import { segnato } from "@/lib/numeri";
import type { Playbook } from "@/lib/tradePlaybook";

interface Props {
  ticker: string;
  alertId: number;
  playbook: Playbook;
  currency: string | null;
}

const ESEMPIO = "Scrivi un numero, per esempio 142,50";
/** Precompilato con la virgola, come lo si riscriverebbe. Sotto l'unità due
 *  decimali farebbero coincidere ingresso e stop. */
const testo = (v: number) => v.toFixed(v < 1 ? 4 : 2).replace(".", ",");

function Field({
  label,
  value,
  onChange,
  placeholder,
  sbagliato,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  sbagliato: boolean;
}) {
  return (
    <div className="min-w-0">
    <label className="flex flex-col gap-1 min-w-0">
      <span className="text-[0.6765rem] uppercase tracking-wider text-muted-foreground font-semibold">
        {label}
      </span>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode="decimal"
        aria-invalid={sbagliato || undefined}
        className="h-8 text-sm tabular-nums"
      />
    </label>
      {/* Fuori dall'etichetta: il nome del campo resta il nome. */}
      {sbagliato && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{ESEMPIO}</p>}
    </div>
  );
}

/** "Traccia trade" — persists the playbook's entry/stop/target as a tracked
 *  position (B3-6). Collapsed to a single button under the PlaybookView;
 *  expands into a small inline form prefilled from the playbook. On save the
 *  position lands on the /positions page (live P&L + auto stop/target close). */
export function TrackTradeForm({ ticker, alertId, playbook, currency }: Props) {
  const [open, setOpen] = useState(false);
  const [entry, setEntry] = useState(testo(playbook.entry));
  const [stop, setStop] = useState(testo(playbook.stop));
  const [target, setTarget] = useState(testo(playbook.targets[0]?.price ?? playbook.entry));
  const [size, setSize] = useState("");
  const mut = useOpenPosition();
  // La quotazione si chiede solo col modulo aperto.
  const quote = useLiveQuote(ticker, open);
  if (mut.isSuccess) {
    return (
      <div className="mt-2 flex items-center gap-2 flex-wrap rounded-md border border-emerald-300/70 bg-emerald-50/60 dark:bg-emerald-950/20 px-3 py-2 text-sm">
        <Check className="h-4 w-4 text-emerald-800 dark:text-emerald-400 shrink-0" />
        <span>Posizione aperta su {ticker}.</span>
        <Link
          to="/positions"
          className="font-medium underline underline-offset-2"
        >
          Vai alle posizioni
        </Link>
      </div>
    );
  }

  if (!open) {
    return (
      <Button
        size="sm"
        variant="outline"
        className="mt-2"
        onClick={() => setOpen(true)}
        title="Salva entry/stop/target del piano come posizione tracciata con P&L live"
      >
        <Briefcase className="h-3.5 w-3.5 mr-1.5" />
        Traccia trade
      </Button>
    );
  }

  const entryV = numeroDigitato(entry, "prezzo");
  const stopV = numeroDigitato(stop, "prezzo");
  const targetV = numeroDigitato(target, "prezzo");
  const sizeV = size.trim() === "" ? null : numeroDigitato(size, "quantita");
  const lungo = playbook.side === "long";
  const ora = quote.data?.price ?? null;
  // Same coherence rule the backend enforces: stop/target relative order
  // must match the side, or the position would auto-close on the first tick.
  const orderOk =
    stopV != null && targetV != null && (lungo ? stopV < targetV : stopV > targetV);
  const dentro =
    orderOk && entryV != null && (lungo
      ? stopV! < entryV && entryV < targetV!
      : targetV! < entryV && entryV < stopV!);
  const oltre = ora == null || !orderOk ? null
    : (lungo ? ora <= stopV! : ora >= stopV!) ? "lo stop"
    : (lungo ? ora >= targetV! : ora <= targetV!) ? "il target"
    : null;
  // Nei prezzi un punto solo resta decimale: «1.200» vale 1,2. Uno stop o un
  // target cento volte sotto l'ingresso è quasi sempre quella lettura, e il
  // server non la rifiuta.
  const migliaiaLette = entryV != null && [stopV, targetV].some((v) => v != null && v < entryV / 100);
  const valid = dentro && !migliaiaLette && oltre == null && (size.trim() === "" || sizeV != null);
  const distanza = ora == null ? null : (ora / playbook.entry - 1) * 100;

  /** Ogni tasto azzera l'errore del server: era riferito ai valori di prima. */
  const cambia = (imposta: (v: string) => void) => (v: string) => {
    imposta(v);
    if (mut.isError) mut.reset();
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || mut.isPending) return;
    mut.mutate({
      ticker,
      side: playbook.side,
      entry_price: entryV!,
      stop_price: stopV!,
      target_price: targetV!,
      size: sizeV,
      alert_id: alertId,
    });
  };

  return (
    <form onSubmit={submit} noValidate className="mt-2 rounded-md border border-border/60 p-3 space-y-2">
      <div className="text-[0.7059rem] uppercase tracking-wider text-muted-foreground font-semibold">
        Traccia trade — {lungo ? "Long" : "Short"} su {ticker}
      </div>
      {ora != null && distanza != null && (
        <div data-testid="prezzo-di-ora" className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span className="tabular-nums">
            Ora {formatMoney(ora, currency)} · {segnato(distanza, 1)}% dall'ingresso del piano
          </span>
          <Button type="button" variant="testo" size="testo" className="font-semibold"
            onClick={() => cambia(setEntry)(testo(ora))}>
            Usa il prezzo di ora
          </Button>
        </div>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Field label="Ingresso" value={entry} onChange={cambia(setEntry)} sbagliato={entryV == null} />
        <Field label="Stop" value={stop} onChange={cambia(setStop)} sbagliato={stopV == null} />
        <Field label="Target" value={target} onChange={cambia(setTarget)} sbagliato={targetV == null} />
        <Field
          label="Quantità (facoltativa)"
          value={size}
          onChange={cambia(setSize)}
          placeholder="es. 10 o 2,5"
          sbagliato={size.trim() !== "" && sizeV == null}
        />
      </div>
      {entryV != null && (size.trim() === "" || sizeV != null) && (
        <p data-testid="riepilogo-posizione" className="text-xs text-muted-foreground tabular-nums">
          {sizeV == null
            ? `Ingresso a ${formatMoney(entryV, currency)}, senza quantità: il risultato sarà solo in %.`
            : `${sizeV.toLocaleString("it-IT", { maximumFractionDigits: 6, useGrouping: true })} ${sizeV === 1 ? "azione" : "azioni"} a ${formatMoney(entryV, currency)} · impegno ${formatMoneyGrouped(sizeV * entryV, currency)}`}
        </p>
      )}
      {stopV != null && targetV != null && (
        <p data-testid="livelli-letti" className="text-xs text-muted-foreground tabular-nums">
          Stop {formatMoney(stopV, currency)} · target {formatMoney(targetV, currency)}
        </p>
      )}
      {migliaiaLette && (
        <div className="text-xs text-red-600 dark:text-red-400">
          Stop o target sono cento volte sotto l'ingresso: scrivi i numeri senza punti per le migliaia (1200, non 1.200).
        </div>
      )}
      {!orderOk && stopV != null && targetV != null && (
        <div className="text-xs text-red-600 dark:text-red-400">
          {lungo
            ? "Per un long lo stop deve stare sotto il target."
            : "Per uno short lo stop deve stare sopra il target."}
        </div>
      )}
      {orderOk && entryV != null && !dentro && (
        <div className="text-xs text-red-600 dark:text-red-400">L'ingresso deve stare fra stop e target.</div>
      )}
      {oltre != null && (
        <div className="text-xs text-amber-800 dark:text-amber-300">
          Il prezzo è già oltre {oltre}: la posizione si chiuderebbe subito.
        </div>
      )}
      {mut.isError && (
        <div className="text-xs text-red-600 dark:text-red-400">
          Errore nell'apertura della posizione: {(mut.error as Error).message}
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={!valid || mut.isPending}>
          {mut.isPending && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
          Apri posizione
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setOpen(false)}
          disabled={mut.isPending}
        >
          Annulla
        </Button>
      </div>
    </form>
  );
}
