import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { InfraHealth } from "@/api/platformHealth";
import type { CorsaCiOut, JobCiOut } from "@/api/schema.gen";

import { statoDeiJob, stazioniDelFlusso } from "@/lib/flussoRilascio";

import { FlussoRilascio } from "./FlussoRilascio";

const job = (nome: string, fase: string, esito: string | null, stato = "completed"): JobCiOut =>
  ({ nome, fase, esito, stato });

const CI: CorsaCiOut = {
  disponibile: true, sha: "abcdef1234567", titolo: "feat: cosa", stato: "completed", esito: "success",
  url: "https://github.com/x/y/actions/runs/1", aggiornata: "2026-12-01T11:00:00Z",
  jobs: [job("backend", "test", "success"), job("arm64 image", "immagine", "success"),
    job("trivy", "immagine", "success"), job("gitops", "rilascio", "success")],
};

const INFRA = {
  available: true, targets_down: 0, alerts_firing: 0, argocd: { sync: "Synced", health: "Healthy" },
} as unknown as InfraHealth;

describe("stato dei job di un tratto", () => {
  it("un fallimento vince, poi il lavoro in corso, poi il successo", () => {
    expect(statoDeiJob([job("a", "test", "success"), job("b", "test", "failure")])).toBe("errore");
    expect(statoDeiJob([job("a", "test", "success"), job("b", "test", null, "in_progress")])).toBe("in_corso");
    expect(statoDeiJob([job("a", "test", "success"), job("b", "test", "skipped")])).toBe("ok");
    expect(statoDeiJob([job("a", "test", "skipped")])).toBe("saltato");
    expect(statoDeiJob([])).toBe("ignoto");
  });
});

describe("stazioni del flusso", () => {
  it("tutto a posto quando il pod esegue l'ultimo commit", () => {
    const st = stazioniDelFlusso(CI, INFRA, CI.sha);
    expect(st.map((s) => s.stato)).toEqual(["ok", "ok", "ok", "ok", "ok", "ok", "ok"]);
    expect(st[5].dettaglio).toContain("è l'ultimo");
  });

  it("una CI rossa interrompe il flusso e il pod resta al precedente", () => {
    const rossa = { ...CI, esito: "failure", jobs: [job("backend", "test", "failure"), job("gitops", "rilascio", "skipped")] };
    const st = stazioniDelFlusso(rossa, INFRA, "0000000000");
    expect(st.find((s) => s.id === "test")?.stato).toBe("errore");
    expect(st.find((s) => s.id === "pod")?.stato).toBe("attesa");
    render(<FlussoRilascio stazioni={st} />);
    expect(screen.getByText("Interrotto a «Test»")).toBeInTheDocument();
  });

  it("senza GitHub ne' Prometheus non dice «a posto» da nessuna parte", () => {
    const st = stazioniDelFlusso({ disponibile: false, errore: "timeout" }, { available: false } as unknown as InfraHealth, null);
    expect(st.every((s) => s.stato === "ignoto")).toBe(true);
    expect(st[0].dettaglio).toBe("GitHub non risponde");
  });

  it("un rilascio in arrivo e' in corso, non un errore", () => {
    const st = stazioniDelFlusso(CI, INFRA, "1111111111");
    expect(st.find((s) => s.id === "pod")?.stato).toBe("in_corso");
  });

  it("sette stazioni in una lista ordinata, ciascuna col suo stato leggibile", () => {
    render(<FlussoRilascio stazioni={stazioniDelFlusso(CI, INFRA, CI.sha)} url={CI.url} />);
    const voci = screen.getAllByRole("listitem");
    expect(voci).toHaveLength(7);
    expect(voci[0]).toHaveAccessibleName(/^1\. Commit: a posto/);
    expect(voci[6]).toHaveAccessibleName(/^7\. Monitoraggio: a posto\. 0 target giù · 0 allarmi/);
    expect(screen.getByRole("link", { name: /corsa su GitHub/ })).toHaveAttribute("href", CI.url);
  });
});
