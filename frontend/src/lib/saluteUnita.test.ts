import { describe, expect, it } from "vitest";

import type { PlatformHealth } from "@/api/platformHealth";

import { unisciSalute } from "./saluteUnita";

const REST = {
  overall: "ok", reasons: [], uso_pagine: { dal: "2026-09-28", oggi: "2026-12-01", rotte: [] },
  catalogo: { totale: 10, senza_settore: 0, senza_capitalizzazione: 0, fermi: [] },
} as unknown as PlatformHealth;

describe("unisciSalute", () => {
  it("lo stream aggiorna i campi veloci e non cancella quelli lenti del REST", () => {
    const stream = { overall: "degraded", reasons: ["x"] } as unknown as PlatformHealth;
    const u = unisciSalute(REST, stream)!;
    expect(u.overall).toBe("degraded");
    expect(u.reasons).toEqual(["x"]);
    expect(u.uso_pagine).toBe(REST.uso_pagine);
    expect(u.catalogo).toBe(REST.catalogo);
  });

  it("con una sola delle due fonti rende quella", () => {
    expect(unisciSalute(REST, null)).toBe(REST);
    const stream = { overall: "ok" } as unknown as PlatformHealth;
    expect(unisciSalute(undefined, stream)).toBe(stream);
    expect(unisciSalute(null, undefined)).toBeNull();
  });
});
