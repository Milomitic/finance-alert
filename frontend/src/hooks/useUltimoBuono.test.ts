import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useUltimoBuono } from "./useUltimoBuono";

const a = { nome: "A" };
const vecchio = { nome: "segnaposto" };

describe("useUltimoBuono", () => {
  it("tiene l'ultima risposta buona, solo dello stesso soggetto", () => {
    const { result, rerender } = renderHook(
      ({ soggetto, dati, segnaposto }: { soggetto: string; dati?: { nome: string }; segnaposto?: boolean }) =>
        useUltimoBuono(soggetto, dati, segnaposto),
      { initialProps: { soggetto: "AAA", dati: a } as { soggetto: string; dati?: { nome: string }; segnaposto?: boolean } },
    );
    expect(result.current).toBe(a);

    // Un segnaposto si mostra ma non diventa «l'ultima buona».
    rerender({ soggetto: "AAA", dati: vecchio, segnaposto: true });
    expect(result.current).toBe(vecchio);
    rerender({ soggetto: "AAA", dati: undefined });
    expect(result.current).toBe(a);

    rerender({ soggetto: "BBB", dati: undefined });
    expect(result.current).toBeUndefined();
  });
});
