import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { DataSourceMetric } from "@/api/platformHealth";

import DataSourcesCard from "./DataSourcesCard";

const fonte: DataSourceMetric = {
  source: "nasdaq", op: "calendar", label: "Nasdaq — Calendario economico", role: "scheduled",
  per_minute_limit: null, per_day_limit: null, notes: "",
  success: 1, failure: 0, success_rate: 1,
  last_success_at: null, last_failure_at: null, last_failure_reason: null,
  health: "healthy", calls_last_minute: 0, calls_last_day: 1,
};

describe("DataSourcesCard: categorie", () => {
  it("il calendario di Nasdaq sta fra le fonti macro (FA-219)", () => {
    render(<DataSourcesCard metrics={[fonte]} yfinanceBreaker={{ state: "closed" }} suggestions={[]} />);
    expect(screen.getByText("Macro")).toBeInTheDocument();
    expect(screen.queryByText("Altre fonti")).not.toBeInTheDocument();
  });
});
