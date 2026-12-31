import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DEFAULT_INDICATOR_STATE } from "@/lib/indicatorState";

import { IndicatorToggles } from "./IndicatorToggles";

describe("IndicatorToggles", () => {
  it("dice quali indicatori sono accesi, e l'ingranaggio di quale indicatore e'", () => {
    const stato = { ...DEFAULT_INDICATOR_STATE, rsi: { ...DEFAULT_INDICATOR_STATE.rsi, visible: false } };
    const { container } = render(<IndicatorToggles state={stato} onChange={() => {}} />);
    const premuti = container.querySelectorAll('button[aria-pressed="true"]');
    expect(premuti.length).toBe(5);
    expect(container.querySelectorAll('button[aria-pressed="false"]').length).toBe(1);
    expect(screen.getAllByRole("button", { name: /^Colore e spessore di / })).toHaveLength(6);
  });
});
