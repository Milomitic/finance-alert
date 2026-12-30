import postcss from "postcss";
import tailwindcss from "tailwindcss";
import { describe, expect, it } from "vitest";

/* FA-222: con una voce a oggetto dentro `screens` (era `coarse`), Tailwind 3
 * smette di generare OGNI variante `min-*` e `max-*`, con un solo avviso nel log
 * di build. La testata a scomparsa e le colonne fisse su telefono non sono mai
 * esistite nel CSS, e i test che leggevano il nome della classe erano verdi. */

// Il percorso in una variabile: il file di configurazione non ha tipi.
const CONFIG = "../tailwind.config.js";

async function compila(classi: string): Promise<string> {
  const { default: config } = await import(/* @vite-ignore */ CONFIG);
  const out = await postcss([
    tailwindcss({ ...config, content: [{ raw: classi, extension: "html" }] }),
  ]).process("@tailwind utilities;", { from: undefined });
  return out.css;
}

describe("le varianti che il codice usa arrivano nel CSS", () => {
  it("max-lg, max-sm e min-[1900px] generano una regola", async () => {
    const css = await compila("max-lg:-mt-14 max-sm:sticky min-[1900px]:hidden");
    expect(css).toContain(".max-lg\\:-mt-14");
    expect(css).toContain(".max-sm\\:sticky");
    expect(css).toContain(".min-\\[1900px\\]\\:hidden");
  });

  it("coarse resta una variante sul tipo di puntatore", async () => {
    const css = await compila("coarse:h-11");
    expect(css).toMatch(/@media \(pointer: coarse\)\s*\{\s*\.coarse\\:h-11/);
  });
});
