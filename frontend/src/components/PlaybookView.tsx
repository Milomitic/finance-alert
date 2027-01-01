import { formatMoney } from "@/lib/money";
import { numero } from "@/lib/numeri";
import type { Playbook } from "@/lib/tradePlaybook";
import { cn } from "@/lib/utils";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";

/** «Invalidazione» e «Stop» sono due prezzi: perche' differiscono (FA-228). */
function fraseStop(p: Playbook, currency: string | null): string | null {
  if (!p.stopMotivo || p.invalidazione == null) return null;
  if (Math.abs(p.stop - p.invalidazione) / p.entry <= 0.001) return null;
  const livello = formatMoney(p.invalidazione, currency);
  const atr = p.stopAtr == null ? null : `${numero(p.stopAtr, Number.isInteger(p.stopAtr) ? 0 : 1)} ATR`;
  if (p.stopMotivo === "oltre") {
    return `L'invalidazione (${livello}) è già oltre l'ingresso: lo stop sta dall'altra parte${atr ? `, a ${atr}` : ""}.`;
  }
  if (p.stopMotivo === "tetto") {
    return `Stop più stretto dell'invalidazione (${livello}): si ferma a ${atr ?? "una distanza massima stimata"} dall'ingresso.`;
  }
  return `Stop più largo dell'invalidazione (${livello}): non sta a meno ${atr ? `di ${atr}` : "della distanza minima stimata"} dall'ingresso.`;
}

function Cell({
  label, value, hint, tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "rose" | "emerald";
}) {
  const vcls =
    tone === "rose"
      ? TESTO_GIU
      : tone === "emerald"
        ? TESTO_SU
        : "text-foreground";
  return (
    <div className="rounded-md border border-border/60 px-2.5 py-1.5">
      <div className="text-[0.6765rem] uppercase tracking-wider text-muted-foreground font-semibold truncate" title={label}>
        {label}
      </div>
      <div className={cn("font-bold tabular-nums", vcls)}>{value}</div>
      {hint && <div className="text-[0.6765rem] text-muted-foreground tabular-nums">{hint}</div>}
    </div>
  );
}

/* Renders a rule-based trade playbook (action, entry/stop/targets, duration,
   risk + leverage). Descriptive, with a not-financial-advice disclaimer. */
export function PlaybookView({
  playbook,
  currency,
}: {
  playbook: Playbook;
  /** Valuta di quotazione del titolo. ⚠️ Obbligatoria e non opzionale con un
   *  default: un default sarebbe il dollaro, cioe' il difetto che questa
   *  prop esiste per chiudere. `null` dice «sconosciuta» e fa rendere il
   *  numero nudo, che e' una cosa diversa da «dollari». */
  currency: string | null;
}) {
  const p = playbook;
  const frase = fraseStop(p, currency);
  // Due target sullo stesso prezzo sono un target solo.
  const targets = p.targets.length === 2 && Math.abs(p.targets[1].price - p.targets[0].price) / p.entry < 0.001
    ? [{ ...p.targets[0], label: "Target" }]
    : p.targets;
  const isLong = p.side === "long";
  const accent = isLong ? TESTO_SU : TESTO_GIU;
  const chipCls = isLong
    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
    : "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300";
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold", chipCls)}>
          {p.action}
        </span>
        {/* The "ingresso" / "osserva" label lived here until 2026-09-02. It
            read as an instruction and rested on Forza, which the app's own
            outcome warehouse shows has no measured relation to results — the
            90-99 band hits 42.3% market-neutral against 52-53% for 60-89.
            The plan describes a geometry; it does not tell you to enter. */}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Cell label="Entry" value={formatMoney(p.entry, currency)} />
        <Cell label="Stop" value={formatMoney(p.stop, currency)} hint={`-${p.stopPct.toFixed(1)}%`} tone="rose" />
        {targets.map((t) => (
          <Cell key={t.label} label={`${t.label} - R:R ${t.rr.toFixed(1)}`} value={formatMoney(t.price, currency)} tone="emerald" />
        ))}
      </div>
      {frase && (
        <p data-testid="stop-e-invalidazione" className="text-xs text-muted-foreground">{frase}</p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border border-border/60 px-2.5 py-1.5">
          {/* ⚠️ «Tenuta attesa», non «Orizzonte». Questo viene da
              `snapshot.horizon`, che e' la CAMPATA DELLA CATENA — quanto tempo
              la struttura ha impiegato a formarsi — mentre l'Esito accanto e'
              misurato sulla finestra del DETECTOR. Sono due cose, e chiamarle
              entrambe «orizzonte» le faceva leggere come una: misurato in
              produzione, dieci detector su sedici portano piu' di
              un'etichetta per la STESSA finestra misurata — `sr_flip` ne ha
              tre (short/medium/long) su 807 righe tutte misurate a 21 sedute,
              e `analyst_momentum` legge «short» mentre viene misurato a 63. */}
          <span className="text-muted-foreground">Tenuta attesa </span>
          <span className="font-medium">{p.horizon}</span>
          <span className="text-muted-foreground"> - {p.duration}</span>
        </div>
        <div className="rounded-md border border-border/60 px-2.5 py-1.5">
          <span className="text-muted-foreground">Rischio: </span>
          <span
            className="font-medium"
            title="Budget di rischio fisso. La dimensione varia con la distanza dello stop, non con la Forza del segnale."
          >
            {p.riskBudgetPct.toFixed(1)}% del capitale
          </span>
          <span className="text-muted-foreground"> - </span>
          <span className={cn("font-medium", accent)}>{p.leverageNote}</span>
        </div>
      </div>
      <div className="text-[0.6765rem] text-muted-foreground italic">
        Stime educative su base tecnica, non un consiglio finanziario o di investimento.
      </div>
    </div>
  );
}
