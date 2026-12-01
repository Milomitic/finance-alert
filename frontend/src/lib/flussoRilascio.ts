import {
  Boxes,
  CheckCircle2,
  GitCommitHorizontal,
  Radar,
  Rocket,
  Server,
  ShieldCheck,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { InfraHealth } from "@/api/platformHealth";
import type { CorsaCiOut, JobCiOut } from "@/api/schema.gen";

/* Le stazioni del flusso di rilascio (2026-12-01): la logica, separata dal
 * componente `FlussoRilascio` per il Fast Refresh. */

export type Stato = "ok" | "in_corso" | "attesa" | "errore" | "saltato" | "ignoto";

export type Stazione = {
  id: string;
  nome: string;
  icona: LucideIcon;
  stato: Stato;
  dettaglio: string;
  jobs?: JobCiOut[];
};

export const SUCCESSO = new Set(["success"]);
export const FALLITO = new Set(["failure", "timed_out", "cancelled", "startup_failure", "action_required"]);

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

