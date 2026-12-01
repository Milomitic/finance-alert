import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Radar, CheckCircle2, XCircle, Loader2, Bell } from "lucide-react";
import type { RecentScan } from "@/api/platformHealth";
import { useNowTick } from "@/hooks/useNowTick";

type Props = { scans: RecentScan[] };

const STATUS_BADGE: Record<
  string,
  {
    label: string;
    classes: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  success: { label: "Success", classes: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60", Icon: CheckCircle2 },
  ok: { label: "Success", classes: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60", Icon: CheckCircle2 },
  running: { label: "Running", classes: "bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/60", Icon: Loader2 },
  failed: { label: "Failed", classes: "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/60", Icon: XCircle },
  error: { label: "Failed", classes: "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/60", Icon: XCircle },
};

function fmtDuration(s: number | null): string {
  if (s == null) return "—";
  if (s < 60) return `${s.toFixed(1)}s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("it-IT", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ScansCard({ scans }: Props) {
  const now = useNowTick(60_000);
  const last = scans[0];
  const last24h = scans.filter((s) => {
    if (!s.completed_at) return false;
    return now - new Date(s.completed_at).getTime() < 86400_000;
  });
  const successRate24h =
    last24h.length > 0
      ? (last24h.filter((s) => s.status === "success" || s.status === "ok").length / last24h.length) * 100
      : null;

  return (
    <Card className="h-full overflow-hidden">
      <CardHeader className="pb-3 border-b bg-muted/20">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base font-semibold flex items-center gap-1.5">
            <Radar className="h-4 w-4" />
            Scan recenti
            <span className="text-[0.7059rem] font-normal text-muted-foreground ml-1">
              ultimi {scans.length}
            </span>
          </CardTitle>
          {successRate24h !== null && (
            <span className="text-[0.7059rem] text-muted-foreground tabular-nums">
              {successRate24h.toFixed(0)}% / 24h
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className="relative p-0 text-sm max-h-[420px] overflow-auto">
        {!last && (
          <div className="p-4 text-muted-foreground italic text-center text-sm">
            Nessuno scan ancora.
          </div>
        )}

        {last && (() => {
          const badge = STATUS_BADGE[last.status] ?? STATUS_BADGE.success;
          const progressPct =
            last.progress_total && last.progress_done
              ? (last.progress_done / last.progress_total) * 100
              : null;
          return (
            <div className="p-4 border-b bg-muted/10">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[0.7059rem] font-semibold uppercase tracking-wider text-muted-foreground">
                  Ultimo scan
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[0.7059rem] font-medium rounded-full border ${badge.classes}`}
                >
                  <badge.Icon
                    className={`h-3 w-3 ${last.status === "running" ? "animate-spin" : ""}`}
                  />
                  {badge.label}
                </span>
              </div>
              <div className="font-mono text-sm font-medium">
                #{last.id}
                <span className="ml-1.5 text-muted-foreground font-normal">
                  {last.trigger}
                </span>
              </div>
              <div className="text-xs text-muted-foreground mt-1 tabular-nums">
                {fmtDate(last.started_at)} · {fmtDuration(last.duration_s)}
                {last.alerts_count != null && (
                  <>
                    {" · "}
                    <span className="inline-flex items-center gap-0.5">
                      <Bell className="h-3 w-3" />
                      {last.alerts_count}
                    </span>
                  </>
                )}
              </div>
              {progressPct !== null && last.status === "running" && (
                <div className="mt-2">
                  <div className="flex items-center justify-between text-[0.7059rem] text-muted-foreground">
                    <span>{last.phase}</span>
                    <span className="tabular-nums">
                      {last.progress_done}/{last.progress_total}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-muted overflow-hidden mt-0.5">
                    <div
                      className="h-full bg-sky-500 transition-all"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}
              {last.error_message && (
                <div
                  className="text-[0.7059rem] text-red-700/90 dark:text-red-400/90 mt-1.5 truncate font-mono"
                  title={last.error_message}
                >
                  ✗ {last.error_message}
                </div>
              )}
            </div>
          );
        })()}

        {scans.slice(1).map((s) => {
          const badge = STATUS_BADGE[s.status] ?? STATUS_BADGE.success;
          return (
            <div
              key={s.id}
              className="flex items-center justify-between gap-2 px-4 py-1.5 border-b last:border-b-0 hover:bg-muted/30 transition-colors"
            >
              {/* 2026-12-01: una riga per scan; gli alert accanto alla durata. */}
              <div className="flex min-w-0 flex-1 items-center gap-2 text-[0.7353rem]">
                <span className="shrink-0 font-mono">#{s.id}</span>
                <span className="min-w-0 truncate font-mono text-muted-foreground">
                  {fmtDate(s.completed_at)} · {fmtDuration(s.duration_s)}
                </span>
                {s.alerts_count != null && s.alerts_count > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.7059rem] text-muted-foreground"
                    title={`${s.alerts_count} alert`}>
                    <Bell className="h-3 w-3" aria-hidden />
                    {s.alerts_count}
                    <span className="sr-only"> alert</span>
                  </span>
                )}
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[0.6471rem] font-medium rounded border shrink-0 ${badge.classes}`}
              >
                <badge.Icon className="h-3 w-3" />
                {badge.label}
              </span>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
