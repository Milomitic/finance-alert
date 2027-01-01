import { describe, expect, it } from "vitest";

import { queryClient, ritenta } from "@/lib/query-client";

/* FA-249: una richiesta scaduta non si ritenta, o «entro 20 secondi» diventano 41. */

const SORGENTI = import.meta.glob("/src/{hooks,lib,components,pages}/**/*.{ts,tsx}", {
  query: "?raw", import: "default", eager: true,
}) as Record<string, string>;

describe("il ritentativo", () => {
  it("non ritenta una scadenza, ritenta una volta il resto", () => {
    expect(ritenta(0, new DOMException("x", "TimeoutError"))).toBe(false);
    expect(ritenta(0, new Error("boom"))).toBe(true);
    expect(ritenta(1, new Error("boom"))).toBe(false);
    expect(queryClient.getDefaultOptions().queries?.retry).toBe(ritenta);
  });

  it("nessuna query ha un numero suo, che ritenterebbe anche le scadenze", () => {
    const file = Object.entries(SORGENTI).filter(([f]) => !f.includes(".test."));
    expect(file.length).toBeGreaterThanOrEqual(100);
    expect(file.filter(([, t]) => /\bretry:\s*[1-9]/.test(t)).map(([f]) => f)).toEqual([]);
  });
});
