import { expect, test } from "./fixtures";

/* ─── Che cosa la pagina PRODOTTA fa davvero ────────────────────────────────
 *
 * Un test di vitest legge il nome di una classe; che quella classe esista nel
 * CSS costruito, e che niente la contraddica, si vede solo in un browser vero.
 * La testata a scomparsa (2026-11-22) e' rimasta spenta per cinque settimane
 * con i test verdi (FA-222).
 */

test.describe("la testata esce scorrendo", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) !== 375, "solo telefono");

  test("scorrendo <main> esce, tornando su rientra", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const testata = page.locator("header").first();
    const main = page.locator("main");

    // Nessun fuoco automatico: un comando a fuoco da tastiera tiene la testata.
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");

    // Il pavimento: senza abbastanza pagina da scorrere il resto non prova niente.
    const scorribile = await main.evaluate((m) => m.scrollHeight - m.clientHeight);
    expect(scorribile).toBeGreaterThan(900);

    const altezzaMain = (await main.boundingBox())!.height;
    // A passi: l'hook confronta ogni posizione con la precedente.
    for (const y of [200, 450, 700]) {
      await main.evaluate((m, top) => m.scrollTo({ top }), y);
      await page.waitForTimeout(100);
    }
    await expect
      .poll(async () => {
        const r = (await testata.boundingBox())!;
        return r.y + r.height;
      })
      .toBeLessThanOrEqual(0);
    expect((await main.boundingBox())!.height).toBeGreaterThan(altezzaMain);

    await main.evaluate((m) => m.scrollTo({ top: 400 }));
    await expect.poll(async () => (await testata.boundingBox())!.y).toBe(0);
  });

  test("dopo il menu chiuso col dito la testata esce ancora", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const testata = page.locator("header").first();
    const main = page.locator("main");

    await page.getByRole("button", { name: "Apri menu" }).tap();
    const cassetto = page.getByRole("complementary").getByRole("button", { name: "Chiudi menu" });
    await cassetto.tap();
    await expect(cassetto).toBeHidden();

    for (const y of [200, 450, 700]) {
      await main.evaluate((m, top) => m.scrollTo({ top }), y);
      await page.waitForTimeout(100);
    }
    await expect
      .poll(async () => {
        const r = (await testata.boundingBox())!;
        return r.y + r.height;
      })
      .toBeLessThanOrEqual(0);
  });
});

/* La testata che esce allunga <main> di ~60px: se si e' a meno di tanto dal
 * fondo il browser riporta indietro lo scorrimento, l'hook lo legge come «torna
 * su» e la testata tremava senza fermarsi (FA-222). */
test.describe("la testata non trema in fondo alla pagina", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) !== 375, "solo telefono");

  /* Il contenuto si sostituisce con un blocco di altezza nota: il caso dipende
   * solo da quanta pagina c'e' da scorrere, non dai dati del seme. */
  for (const scorribile of [90, 2000]) {
    test(`con ${scorribile}px da scorrere, a pagina ferma la testata sta ferma`, async ({ page }) => {
      await page.goto("/", { waitUntil: "networkidle" });
      const main = page.locator("main");
      await main.evaluate((m, extra) => {
        for (const c of Array.from(m.children)) (c as HTMLElement).style.display = "none";
        const blocco = document.createElement("div");
        blocco.style.height = `${m.clientHeight + extra}px`;
        blocco.style.flexShrink = "0";
        m.appendChild(blocco);
      }, scorribile);
      const scorri = async (top: number) => {
        await main.evaluate((m, t) => m.scrollTo({ top: t }), top);
        await page.waitForTimeout(400); // oltre la transizione di 200ms
      };
      const cambi = () =>
        page.evaluate(async () => {
          const h = document.querySelector("header")!;
          let n = 0;
          const oss = new MutationObserver((m) => { n += m.length; });
          oss.observe(h, { attributes: true, attributeFilter: ["class"] });
          await new Promise((r) => setTimeout(r, 1500));
          oss.disconnect();
          return n;
        });
      const fondo = () => main.evaluate((m) => m.scrollHeight - m.clientHeight);

      expect(await fondo()).toBeGreaterThanOrEqual(scorribile - 2);
      await scorri(await fondo());
      expect(await cambi(), "arrivati in fondo").toBe(0);
      await scorri((await fondo()) - 30);
      await scorri(await fondo());
      expect(await cambi(), "su di 30px e di nuovo giu'").toBe(0);
    });
  }
});

/* FA-222: sotto i 1024px la scheda News era alta 2px. Le notizie si servono
 * qui: il seme non ne ha e il gate gira senza rete. */
test.describe("le notizie si vedono", () => {
  for (const larghezza of [375, 768]) {
    test(`a ${larghezza}px ogni scheda del titolo e' alta almeno 60px`, async ({ page }) => {
      test.skip(test.info().project.name !== "mobile", "le larghezze le fissa il test");
      await page.setViewportSize({ width: larghezza, height: 900 });
      await page.route("**/api/stocks/AAPL/news*", (r) =>
        r.fulfill({
          json: {
            ticker: "AAPL",
            fetched_at: null,
            items: Array.from({ length: 10 }, (_, i) => ({
              title: `Notizia di prova ${i + 1}`,
              link: `https://example.test/${i}`,
              publisher: "Testata di prova",
              published_at: "2026-01-15T10:00:00Z",
              sentiment: "neutral",
            })),
          },
        }),
      );
      await page.goto("/stocks/AAPL", { waitUntil: "networkidle" });
      await expect(page.getByText("Notizia di prova 1", { exact: true })).toBeAttached();

      const altezze = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>("main [data-card]"))
          .filter((c) => (c.textContent ?? "").trim() && c.getClientRects().length > 0)
          .map((c) => ({ titolo: (c.textContent ?? "").trim().slice(0, 30), h: c.getBoundingClientRect().height })),
      );
      expect(altezze.length).toBeGreaterThanOrEqual(4);
      expect(altezze.filter((a) => a.h < 60)).toEqual([]);
    });
  }
});
