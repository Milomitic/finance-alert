import type { Time } from "lightweight-charts";
import { describe, expect, it } from "vitest";

import { formatiOraDiBorsa, fusoDiverso } from "./asseTempo";

const istante = (Date.parse("2026-01-14T14:35:00Z") / 1000) as unknown as Time;
const quando = new Date("2026-01-14T14:35:00Z");

describe("asse del tempo", () => {
  it("scrive l'ora della borsa, e la data ai cambi di giorno", () => {
    const f = formatiOraDiBorsa(() => "America/New_York");
    expect(f.tacca(istante, 3)).toBe("09:35");
    expect(f.tacca(istante, 2)).toMatch(/^14 gen/);
    expect(f.mirino(istante)).toContain("09:35");
  });

  it("nomina il fuso solo quando l'orologio e' diverso", () => {
    expect(fusoDiverso("America/New_York", "Europe/Rome", quando)).toBe("ora di New York");
    expect(fusoDiverso("Europe/Paris", "Europe/Rome", quando)).toBeNull();
  });
});
