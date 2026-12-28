import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Clock, CheckCircle2, XCircle, AlertTriangle, Circle } from "lucide-react";
import type { SchedulerJobStat } from "@/api/platformHealth";

type Props = { jobs: SchedulerJobStat[] };

const RESULT_BADGE: Record<string, { Icon: React.ComponentType<{ className?: string }>; classes: string }> = {
  ok: { Icon: CheckCircle2, classes: "text-emerald-800" },
  error: { Icon: XCircle, classes: "text-rose-600" },
  missed: { Icon: AlertTriangle, classes: "text-amber-700" },
};

// Known job → human-readable description (so the card isn't all snake_case).
// Every job id registered in backend/app/scheduler/__init__.py must have an
// entry here — a new job without a label renders as raw snake_case (audit
// 2026-07-08 found 8 missing).
const JOB_LABEL: Record<string, string> = {
  scan_alerts: "Scan giornaliero alert",
  scan_alerts_eu_close: "Scan serale post-chiusura EU",
  send_digest: "Digest Telegram",
  promemoria_trimestrali: "Promemoria trimestrali (Telegram)",
  sincronizza_etoro: "Portafoglio eToro",
  sincronizza_watchlist_etoro: "Watchlist eToro → preferiti",
  recupera_storico_etoro: "Storico del conto eToro",
  aggiorna_catalogo_etoro: "Titoli negoziabili su eToro",
  refresh_catalog: "Refresh catalogo Wikipedia",
  refresh_fred: "FRED macro series",
  refresh_imminent_earnings: "Earnings imminenti (Finnhub)",
  refresh_institutionals: "Portfolio istituzionali (Dataroma)",
  refresh_sec_13f: "SEC 13F filings",
  refresh_premarket: "Refresh pre-market USA",
  dedupe_stocks: "Dedupe ticker duplicati",
  cleanup_orphan_scans: "Cleanup scan orfani",
  db_backup: "Backup notturno DB",
  retention: "Retention scan_runs",
  live_movers_sweep: "Sweep live top movers",
  riscalda_cache_home: "Risposte della home sempre pronte",
  completa_bilanci: "Schede senza ricavi di bilancio (Yahoo)",
  riscalda_dettagli: "Pagine dei titoli seguiti e degli indici sempre pronte",
  repair_ohlcv_gaps: "Riparazione buchi OHLCV",
  kpi_rollup: "Rollup KPI giornaliero",
  health_probes_fast: "Probe salute (set veloce)",
  health_probes_slow: "Probe salute (set lento)",
  addestra_modelli_ombra: "Addestramento modelli in prova",
  riallinea_esiti: "Riallineamento esiti ai dati correnti",
  costi_tipici: "Costi tipici eToro per titolo",
  archivia_fondamentali: "Archivio analisti / scoperto / insider",
  aggiorna_macro_stato: "Serie macro di stato (VIX, curva)",
  archivia_opzioni: "Archivio volatilità implicita (opzioni USA)",
  archivia_consenso_macro: "Archivio consensi macro (Forexfactory)",
};

// Grace window before a past-due next_run_time reads as "in ritardo": the
// scheduler tick + a long-running previous job can legitimately postpone a
// fire by a few minutes, so alarm only when the miss is unambiguous.
const LATE_GRACE_MS = 15 * 60_000;

function ago(ts: number | null): string {
  if (ts == null) return "—";
  const s = Math.floor(Date.now() / 1000 - ts);
  if (s < 60) return `${s}s fa`;
  if (s < 3600) return `${Math.floor(s / 60)}m fa`;
  if (s < 86400) return `${Math.floor(s / 3600)}h fa`;
  return `${Math.floor(s / 86400)}g fa`;
}

/** Durata dell'ultima esecuzione: "850ms" / "4.2s" / "3m 20s" / "1h 05m".
 *  Popolata dal listener APScheduler (SUBMITTED → EXECUTED/ERROR); utile
 *  soprattutto per lo scan, dove un raddoppio improvviso è un segnale. */
function fmtDuration(ms: number | null): string | null {
  if (ms == null || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(Math.floor(s % 60)).padStart(2, "0")}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}

/** "tra 12m" / "tra 3h 05m" / "sab 04:00" for the next scheduled fire. */
function nextRunLabel(ts: number): string {
  const deltaS = Math.floor(ts - Date.now() / 1000);
  if (deltaS <= 0) return "ora";
  if (deltaS < 60) return `tra ${deltaS}s`;
  if (deltaS < 3600) return `tra ${Math.floor(deltaS / 60)}m`;
  if (deltaS < 86400) {
    const h = Math.floor(deltaS / 3600);
    const m = Math.floor((deltaS % 3600) / 60);
    return `tra ${h}h ${String(m).padStart(2, "0")}m`;
  }
  return new Date(ts * 1000).toLocaleString("it-IT", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** A registered job whose next_run_time is in the past beyond the grace
 *  window: the scheduler should have fired it and didn't (dead scheduler
 *  thread, wedged previous run) — the exact silent-death mode the 13F
 *  crons hit for months. */
function isLate(j: SchedulerJobStat): boolean {
  if (j.next_run_time == null) return false;
  return Date.now() > j.next_run_time * 1000 + LATE_GRACE_MS;
}

export default function SchedulerCard({ jobs }: Props) {
  const errors = jobs.filter((j) => j.last_result === "error").length;
  const lateJobs = jobs.filter(isLate).length;
  const totalRuns = jobs.reduce((acc, j) => acc + j.runs, 0);
  const totalErrors = jobs.reduce((acc, j) => acc + j.errors, 0);

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <CardHeader className="pb-3 border-b bg-muted/20">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base font-semibold flex items-center gap-1.5">
            <Clock className="h-4 w-4" />
            Scheduler
            <span className="text-[0.7059rem] font-normal text-muted-foreground ml-1">
              {jobs.length} job registrati
            </span>
          </CardTitle>
          <span className="text-[0.7059rem] text-muted-foreground tabular-nums">
            {totalRuns} runs · {totalErrors} err
          </span>
        </div>
        {errors > 0 && (
          <div className="text-xs text-red-700 dark:text-red-400 mt-1">
            ⚠ {errors} job in errore — verifica scheduler
          </div>
        )}
        {lateJobs > 0 && (
          <div className="text-xs text-amber-700 dark:text-amber-400 mt-1">
            ⚠ {lateJobs} job in ritardo sulla schedulazione — possibile scheduler bloccato
          </div>
        )}
      </CardHeader>
      {/* Da lg la lista occupa l'altezza della riga senza deciderla: in un
          contenitore assoluto non conta nel calcolo della griglia, quindi la
          riga la fanno Scan e Cache e qui non resta vuoto sotto (2026-12-01). */}
      <CardContent className="relative p-0 text-sm max-h-[420px] overflow-auto lg:max-h-none lg:min-h-[420px] lg:flex-1 lg:overflow-visible">
        <div className="lg:absolute lg:inset-0 lg:overflow-auto">
        {jobs.length === 0 && (
          <div className="p-4 text-muted-foreground italic text-center text-sm">
            <Circle className="h-4 w-4 mx-auto mb-2 opacity-50" />
            Nessun job registrato.
            <br />Lo scheduler potrebbe non essere partito.
          </div>
        )}
        {jobs.map((j) => {
          const badge = RESULT_BADGE[j.last_result ?? ""] ?? {
            Icon: Circle,
            classes: "text-muted-foreground",
          };
          const label = JOB_LABEL[j.job_id] ?? j.job_id;
          const late = isLate(j);
          return (
            /* 2026-12-01: una riga per job. Il prossimo orario non sta piu' a
               schermo (richiesta dell'utente); identificativo, pianificazione,
               prossima esecuzione e ultimo errore stanno nel tooltip. */
            <div
              key={j.job_id}
              className="flex items-center gap-2 py-1.5 px-4 border-b last:border-b-0 hover:bg-muted/30 transition-colors"
              title={[
                j.job_id,
                j.trigger,
                j.next_run_time != null && !late ? `prossimo: ${nextRunLabel(j.next_run_time)}` : null,
                j.next_run_time == null && j.trigger == null ? "non più registrato (storico)" : null,
                j.last_error ? `ultimo errore: ${j.last_error}` : null,
              ].filter(Boolean).join(" · ")}
            >
              <badge.Icon className={`h-3.5 w-3.5 shrink-0 ${badge.classes}`} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
              {late && (
                <span
                  className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 text-[0.6471rem] font-medium rounded border bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60"
                  title={
                    j.next_run_time != null
                      ? `Doveva partire alle ${new Date(j.next_run_time * 1000).toLocaleString("it-IT")} e non risulta eseguito`
                      : "Job in ritardo sulla schedulazione"
                  }
                >
                  <AlertTriangle className="h-3 w-3" />
                  in ritardo
                </span>
              )}
              <span className="shrink-0 font-mono text-[0.7059rem] text-muted-foreground tabular-nums">
                {j.last_run_at != null ? ago(j.last_run_at) : "mai"}
                {fmtDuration(j.last_duration_ms) != null && <> · ⏱ {fmtDuration(j.last_duration_ms)}</>}
              </span>
              <span className="w-12 shrink-0 text-right text-[0.7059rem] font-medium tabular-nums text-emerald-800 dark:text-emerald-400">
                {j.runs}
              </span>
              {j.errors > 0 && (
                <span className="shrink-0 text-[0.7059rem] tabular-nums text-red-700 dark:text-red-300">{j.errors} err</span>
              )}
            </div>
          );
        })}
        </div>
      </CardContent>
    </Card>
  );
}
