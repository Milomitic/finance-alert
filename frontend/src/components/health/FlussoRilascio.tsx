import {
  Boxes,
  CheckCircle2,
  CircleDashed,
  GitCommitHorizontal,
  Loader2,
  Radar,
  Rocket,
  Server,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { CorsaCiOut, JobCiOut } from "@/api/schema.gen";
import type { InfraHealth } from "@/api/platformHealth";
import { cn } from "@/lib/utils";

/* ─── Il flusso di rilascio (2026-12-01) ──────────────────────────────────
 *
 * Dal commit al pod che lo esegue, come una linea di produzione: ogni tratto
 * e' una stazione col suo spazio, unita alla successiva da un nastro che
 * scorre. Quando una stazione fallisce il nastro dopo di lei si ferma e
 * diventa rosso: l'interruzione si vede prima di leggere una parola.
 *
 * ⚠️ Stato «ignoto» e non «ok» quando una fonte non risponde (GitHub,
 * Prometheus, ArgoCD non raccolto): un flusso verde perche' cieco e' il
 * difetto che la scheda Infrastruttura esiste per evitare.
 *
 * Verde/rosso qui sono «funziona/rotto», la regola della palette: niente a
 * che vedere con la direzione dei prezzi. Classi letterali per il purger. */

export type Stato = "ok" | "in_corso" | "attesa" | "errore" | "saltato" | "ignoto";

export type Stazione = {
  id: string;
  nome: string;
  icona: LucideIcon;
  stato: Stato;
  dettaglio: string;
  jobs?: JobCiOut[];
};

const SUCCESSO = new Set(["success"]);
const FALLITO = new Set(["failure", "timed_out", "cancelled", "startup_failure", "action_required"]);

export function statoDeiJob(jobs: JobCiOut[]): Stato {
  if (jobs.length === 0) return "ignoto";
  if (jobs.some((j) => FALLITO.has(j.esito ?? ""))) return "errore";
  if (jobs.some((j) => j.stato !== "completed")) return "in_corso";
  if (jobs.every((j) => j.esito === "skipped")) return "saltato";
  if (jobs.every((j) => SUCCESSO.has(j.esito ?? "") || j.esito === "skipped")) return "ok";
  return "ignoto";
}

function contaJob(jobs: JobCiOut[]): string {
  const ok = jobs.filter((j) => j.esito === "success").length;
  const ko = jobs.filter((j) => FALLITO.has(j.esito ?? "")).length;
  const vivi = jobs.filter((j) => j.stato !== "completed").length;
  const parti = [`${ok}/${jobs.length} ok`];
  if (ko) parti.push(`${ko} falliti`);
  if (vivi) parti.push(`${vivi} in corso`);
  return parti.join(" · ");
}

/** Le sette stazioni, dallo stato di CI, Prometheus/ArgoCD e del pod. */
export function stazioniDelFlusso(
  ci: CorsaCiOut | null | undefined,
  infra: InfraHealth | null | undefined,
  inEsecuzione: string | null | undefined,
): Stazione[] {
  const jobs = ci?.disponibile ? ci.jobs ?? [] : [];
  const di = (fase: string) => jobs.filter((j) => j.fase === fase);
  const breve = (sha?: string | null) => (sha ? sha.slice(0, 8) : "—");
  const test = statoDeiJob(di("test"));
  const immagine = statoDeiJob(di("immagine"));
  const rilascio = statoDeiJob(di("rilascio"));

  const argo = infra?.available ? infra.argocd : null;
  const argoStato: Stato = !argo ? "ignoto"
    : argo.sync === "Synced" && argo.health === "Healthy" ? "ok" : "attesa";

  let pod: Stato = "ignoto";
  let podDettaglio = inEsecuzione ? breve(inEsecuzione) : "commit non noto";
  if (inEsecuzione && ci?.disponibile && ci.sha) {
    if (inEsecuzione === ci.sha) {
      pod = "ok";
      podDettaglio = `${breve(inEsecuzione)} · è l'ultimo`;
    } else if (ci.esito === "failure") {
      pod = "attesa";
      podDettaglio = `${breve(inEsecuzione)} · resta il precedente`;
    } else {
      pod = "in_corso";
      podDettaglio = `${breve(inEsecuzione)} → ${breve(ci.sha)}`;
    }
  }

  const giu = infra?.available ? infra.targets_down : null;
  const allarmi = infra?.available ? infra.alerts_firing : null;
  const monitor: Stato = giu == null || allarmi == null ? "ignoto" : giu === 0 && allarmi === 0 ? "ok" : "errore";

  return [
    {
      id: "commit", nome: "Commit", icona: GitCommitHorizontal,
      stato: ci?.disponibile ? "ok" : "ignoto",
      dettaglio: ci?.disponibile ? `${breve(ci.sha)} · ${ci.titolo ?? ""}` : (ci?.errore ? "GitHub non risponde" : "—"),
    },
    { id: "test", nome: "Test", icona: ShieldCheck, stato: test, dettaglio: di("test").length ? contaJob(di("test")) : "—", jobs: di("test") },
    { id: "immagine", nome: "Immagine", icona: Boxes, stato: immagine, dettaglio: di("immagine").length ? contaJob(di("immagine")) : "—", jobs: di("immagine") },
    { id: "rilascio", nome: "Rilascio", icona: Rocket, stato: rilascio, dettaglio: di("rilascio").length ? contaJob(di("rilascio")) : "—", jobs: di("rilascio") },
    {
      id: "argocd", nome: "ArgoCD", icona: Radar, stato: argoStato,
      dettaglio: argo ? `${argo.sync} · ${argo.health}` : "non monitorato",
    },
    { id: "pod", nome: "In esecuzione", icona: Server, stato: pod, dettaglio: podDettaglio },
    {
      id: "monitor", nome: "Monitoraggio", icona: CheckCircle2, stato: monitor,
      dettaglio: giu == null || allarmi == null ? "Prometheus non risponde"
        : `${giu} target giù · ${allarmi} allarmi`,
    },
  ];
}

/* ─── Aspetto ─────────────────────────────────────────────────────────── */

const ETICHETTA: Record<Stato, string> = {
  ok: "a posto", in_corso: "in corso", attesa: "in attesa", errore: "errore", saltato: "saltato", ignoto: "non noto",
};

const ANELLO: Record<Stato, string> = {
  ok: "border-green-500/70 bg-green-500/10 text-green-700 dark:border-green-400/60 dark:text-green-300",
  in_corso: "border-sky-500/70 bg-sky-500/10 text-sky-700 dark:border-sky-400/60 dark:text-sky-300",
  attesa: "border-amber-500/70 bg-amber-500/10 text-amber-700 dark:border-amber-400/60 dark:text-amber-300",
  errore: "border-red-500/80 bg-red-500/15 text-red-700 dark:border-red-400/70 dark:text-red-300",
  saltato: "border-border bg-muted/40 text-muted-foreground",
  ignoto: "border-dashed border-border bg-muted/20 text-muted-foreground",
};

const STAZIONE: Record<Stato, string> = {
  ok: "border-green-500/25 dark:border-green-400/20",
  in_corso: "border-sky-500/40 dark:border-sky-400/30",
  attesa: "border-amber-500/40 dark:border-amber-400/30",
  errore: "border-red-500/50 bg-red-500/[0.04] dark:border-red-400/40",
  saltato: "border-border/60",
  ignoto: "border-dashed border-border/70",
};

const TESTO: Record<Stato, string> = {
  ok: "text-green-700 dark:text-green-300",
  in_corso: "text-sky-700 dark:text-sky-300",
  attesa: "text-amber-700 dark:text-amber-300",
  errore: "text-red-700 dark:text-red-300",
  saltato: "text-muted-foreground",
  ignoto: "text-muted-foreground",
};

/** Il colore del nastro che ESCE da una stazione. */
const NASTRO: Record<Stato, string> = {
  ok: "text-green-500/70 dark:text-green-400/60",
  in_corso: "text-sky-500/70 dark:text-sky-400/60",
  attesa: "text-amber-500/60 dark:text-amber-400/50",
  errore: "text-red-500/70 dark:text-red-400/60",
  saltato: "text-muted-foreground/30",
  ignoto: "text-muted-foreground/30",
};

const PUNTO: Record<string, string> = {
  success: "bg-green-500 dark:bg-green-400",
  failure: "bg-red-500 dark:bg-red-400",
  skipped: "bg-muted-foreground/30",
  in_corso: "bg-sky-500 dark:bg-sky-400 animate-pulse",
  altro: "bg-amber-500 dark:bg-amber-400",
};

function puntoDi(j: JobCiOut): string {
  if (j.stato !== "completed") return PUNTO.in_corso;
  if (j.esito === "success") return PUNTO.success;
  if (j.esito === "skipped") return PUNTO.skipped;
  if (FALLITO.has(j.esito ?? "")) return PUNTO.failure;
  return PUNTO.altro;
}

function IconaStato({ stato }: { stato: Stato }) {
  if (stato === "in_corso") return <Loader2 className="h-3 w-3 animate-spin" aria-hidden />;
  if (stato === "errore") return <XCircle className="h-3 w-3" aria-hidden />;
  if (stato === "ignoto" || stato === "saltato") return <CircleDashed className="h-3 w-3" aria-hidden />;
  return <CheckCircle2 className="h-3 w-3" aria-hidden />;
}

/** Il nastro fra due stazioni: scorre se il tratto prima e' passato o sta
 *  passando, si ferma se e' interrotto o non noto. */
function Nastro({ da }: { da: Stato }) {
  const scorre = da === "ok" || da === "in_corso";
  return (
    <div aria-hidden className="flex shrink-0 items-center justify-center lg:flex-1 lg:px-0.5">
      <div className={cn("hidden h-[3px] w-full min-w-3 rounded-full lg:block nastro", NASTRO[da], !scorre && "nastro-fermo")} />
      <div className={cn("h-3 w-[3px] rounded-full lg:hidden nastro-verticale", NASTRO[da], !scorre && "nastro-fermo")} />
    </div>
  );
}

function Stazione({ s }: { s: Stazione }) {
  const Icona = s.icona;
  return (
    <div
      className={cn(
        "relative flex min-w-0 items-center gap-2.5 rounded-lg border bg-card px-2.5 py-2 lg:w-[8.75rem] lg:shrink-0 lg:flex-col lg:items-start lg:gap-1.5",
        STAZIONE[s.stato],
      )}
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <span className={cn("relative grid h-7 w-7 shrink-0 place-items-center rounded-full border", ANELLO[s.stato])}>
          <Icona className="h-3.5 w-3.5" aria-hidden />
          {s.stato === "in_corso" && (
            <span className="absolute inset-0 animate-ping rounded-full border border-sky-500/50 motion-reduce:hidden" aria-hidden />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.7647rem] font-semibold leading-tight">{s.nome}</span>
          <span className={cn("inline-flex items-center gap-1 text-[0.6471rem] font-semibold uppercase tracking-wide", TESTO[s.stato])}>
            <IconaStato stato={s.stato} />
            {ETICHETTA[s.stato]}
          </span>
        </span>
      </span>
      <span className="min-w-0 flex-1 truncate text-[0.6765rem] text-muted-foreground lg:w-full lg:flex-none" title={s.dettaglio}>
        {s.dettaglio}
      </span>
      {s.jobs && s.jobs.length > 0 && (
        <span className="hidden flex-wrap gap-1 lg:flex" aria-hidden>
          {s.jobs.map((j) => (
            <span key={j.nome} className={cn("h-1.5 w-3 rounded-full", puntoDi(j))} title={`${j.nome}: ${j.esito ?? j.stato}`} />
          ))}
        </span>
      )}
    </div>
  );
}

export function FlussoRilascio({ stazioni, url, aggiornata }: {
  stazioni: Stazione[];
  url?: string | null;
  aggiornata?: string | null;
}) {
  const rotta = stazioni.findIndex((s) => s.stato === "errore");
  return (
    <section aria-label="Flusso di rilascio, dal commit al pod" className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[0.6471rem] uppercase tracking-[0.16em] text-muted-foreground">
          Flusso di rilascio
        </span>
        <span className="text-[0.6765rem] text-muted-foreground">
          {rotta >= 0 ? (
            <span className="font-semibold text-red-700 dark:text-red-300">Interrotto a «{stazioni[rotta].nome}»</span>
          ) : stazioni.some((s) => s.stato === "in_corso") ? (
            <span className="font-semibold text-sky-700 dark:text-sky-300">In corso</span>
          ) : null}
          {url && (
            <a href={url} target="_blank" rel="noreferrer" className="ml-2 underline hover:text-foreground">
              corsa su GitHub{aggiornata ? ` · ${new Date(aggiornata).toLocaleString("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}
            </a>
          )}
        </span>
      </div>
      {/* Su desktop una riga che scorre da sinistra; sotto lg una colonna. */}
      <ol className="flex flex-col items-stretch lg:flex-row lg:items-center">
        {stazioni.map((s, i) => {
          const ultima = i === stazioni.length - 1;
          return (
            <li key={s.id} aria-label={`${i + 1}. ${s.nome}: ${ETICHETTA[s.stato]}. ${s.dettaglio}`}
              className={cn("flex min-w-0 flex-col items-stretch lg:flex-row lg:items-center", !ultima && "lg:flex-1")}>
              <Stazione s={s} />
              {!ultima && <Nastro da={s.stato} />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
