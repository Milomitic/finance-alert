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

/* FA-222: un importo tagliato sull'unita' sembra intero e dice una grandezza
 * sbagliata di mille volte. Il controllo generale sullo sbordo non lo vede,
 * perche' il riquadro taglia o scorre. */
test.describe("colonne e importi su telefono", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) !== 375, "solo telefono");

  for (const percorso of ["/institutionals", "/"]) {
    test(`in ${percorso} le righe dei fondi hanno importo intero e nome del fondo`, async ({ page }) => {
      await page.goto(percorso, { waitUntil: "networkidle" });
      const righe = page.locator("main li").filter({ has: page.locator('a[href^="/institutionals/"]') });
      await expect(righe.first()).toBeVisible();
      const esito = await righe.evaluateAll((li) => {
        const visibili = li.filter((r) => r.getClientRects().length > 0);
        return {
          righe: visibili.length,
          fuori: visibili.filter((r) => {
            let p = r.parentElement;
            while (p && getComputedStyle(p).overflowX === "visible") p = p.parentElement;
            const limite = p!.getBoundingClientRect().right + 1;
            return Array.from(r.querySelectorAll("span, a")).some((e) => e.getBoundingClientRect().right > limite);
          }).map((r) => r.textContent),
          senzaNome: visibili.filter(
            (r) => r.querySelector('a[href^="/institutionals/"]')!.getBoundingClientRect().width < 40,
          ).map((r) => r.textContent),
        };
      });
      expect(esito.righe).toBeGreaterThanOrEqual(3);
      expect(esito.fuori).toEqual([]);
      expect(esito.senzaNome).toEqual([]);
    });
  }

  test("la tabella dei titoli piu' detenuti sta nel suo riquadro", async ({ page }) => {
    await page.goto("/institutionals", { waitUntil: "networkidle" });
    const tabella = page.locator("main table").filter({ has: page.getByText("N° fondi", { exact: true }) });
    await expect(tabella).toBeVisible();
    const m = await tabella.evaluate((t) => ({
      righe: t.querySelectorAll("tbody tr").length,
      sporge: t.getBoundingClientRect().width - t.parentElement!.clientWidth,
    }));
    expect(m.righe).toBeGreaterThanOrEqual(3);
    expect(m.sporge).toBeLessThanOrEqual(1);
  });
});

/* FA-222: nei Fondamentali la colonna «Surp» stava fuori dalla scheda, che
 * taglia: nessun modo di leggerla. I conti si aggiungono qui alla risposta vera
 * del server, perche' il seme non ne ha. */
test.describe("Surp nei Fondamentali", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) !== 375, "solo telefono");

  test("a 375px la colonna si raggiunge scorrendo di lato, anche da tastiera", async ({ page }) => {
    await page.route("**/api/stocks/AAPL/fundamentals*", async (route) => {
      const vera = await (await route.fetch()).json();
      const trimestri = ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31"];
      await route.fulfill({
        json: {
          ...vera,
          error: null,
          annual: ["2024-12-31", "2025-12-31"].map((d) => (
            { fiscal_year_end: d, revenue: 391_035_000_000, net_income: 93_736_000_000, eps: 6.11 })),
          quarterly: trimestri.map((d) => ({ fiscal_quarter_end: d, revenue: 124_300_000_000, eps: 2.4 })),
          earnings: trimestri.map((d) => (
            { date: d, eps_estimate: 2.35, eps_reported: 2.4, surprise_pct: 2.13,
              revenue_estimate: 123_000_000_000, revenue_reported: 124_300_000_000 })),
        },
      });
    });
    await page.goto("/stocks/AAPL", { waitUntil: "networkidle" });
    const surp = page.getByRole("columnheader", { name: "Surp" }).first();
    await expect(surp).toBeVisible();
    const riquadro = page.getByRole("region", { name: /scorre di lato/ }).filter({ has: surp });
    await expect(riquadro).toHaveAttribute("tabindex", "0");
    const m = await riquadro.evaluate((d) => {
      d.scrollLeft = d.scrollWidth;
      const th = Array.from(d.querySelectorAll("th")).find((t) => t.textContent?.trim() === "Surp")!;
      const scheda = d.closest("[data-card]")!.getBoundingClientRect();
      return { destra: th.getBoundingClientRect().right, limite: scheda.right };
    });
    expect(m.destra).toBeLessThanOrEqual(m.limite + 1);
  });
});
