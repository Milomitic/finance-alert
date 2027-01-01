import { ROTTE, expect, test } from "./fixtures";

/* ─── Traboccamento orizzontale: la classe che 590 test non potevano vedere ──
 *
 * ⚠️ Il controllo OVVIO non funziona in questa app, e va detto qui perche' il
 * prossimo lettore lo riscrivera' altrimenti. `html` e `body` sono
 * `overflow-x: clip` e `<main>` porta `overflow-y: auto`, che per specifica
 * CSS forza anche l'asse orizzontale ad `auto`. Quindi
 * `document.documentElement.scrollWidth` e' SEMPRE uguale a `clientWidth`,
 * anche mentre il contenuto esce dallo schermo: il traboccamento diventa una
 * barra dentro `<main>`, non a livello di documento.
 *
 * Il riquadro giusto e' quello di `<main>`. Il primo rilevatore scritto per
 * questa indagine ha risposto «zero difetti» su ogni rotta ed era falso.
 */

/** Misura eseguita NEL browser. Torna anche il primo colpevole, perche' un
 *  gate che dice solo «qualcosa e' largo» costa a chi lo deve riparare. */
async function traboccamento(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) return { over: -1, colpevole: "nessun <main>", chars: 0 };
    const limite = main.getBoundingClientRect().left + main.clientWidth;
    const scorre = (e: Element) =>
      /(auto|scroll|hidden|clip)/.test(getComputedStyle(e).overflowX);
    const nascosto = (e: Element) => {
      const s = getComputedStyle(e);
      return s.display === "none" || s.visibility === "hidden" || s.opacity === "0";
    };
    const fuori: Element[] = [];
    for (const el of Array.from(main.querySelectorAll("*"))) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.right <= limite + 1 || nascosto(el)) continue;
      // Chi sta dentro un contenitore che scorre di proposito (una tabella in
      // `overflow-x-auto`) non e' un difetto: scorre, non sfonda.
      let p = el.parentElement, salta = false;
      while (p && p !== main) {
        if (scorre(p) || nascosto(p)) { salta = true; break; }
        p = p.parentElement;
      }
      if (!salta) fuori.push(el);
    }
    const esterni = fuori.filter((e) => !fuori.some((o) => o !== e && o.contains(e)));
    const primo = esterni[0];
    return {
      over: main.scrollWidth - main.clientWidth,
      chars: (main as HTMLElement).innerText.length,
      colpevole: primo
        ? `<${primo.tagName.toLowerCase()} class="${
            typeof primo.className === "string" ? primo.className.slice(0, 90) : ""
          }"> — "${(primo.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 45)}"`
        : "",
    };
  });
}

for (const rotta of ROTTE) {
  test(`${rotta.nome} (${rotta.path}) non esce dallo schermo`, async ({ page }) => {
    await page.goto(rotta.path, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200); // code-splitting + prima passata di query

    const m = await traboccamento(page);

    /* Diagnostica per il caso in cui il pavimento non sia raggiunto: dire
     * SOLO «0 caratteri» manda a cercare nel layout un guasto che di solito
     * sta nei dati o nella sessione. */
    const contesto = m.chars < rotta.minChars
      ? await page.evaluate(() => ({
          url: location.pathname,
          haMain: !!document.querySelector("main"),
          titolo: document.title,
          corpo: (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 160),
        }))
      : null;

    /* ⚠️ IL PAVIMENTO VIENE PRIMA. Se la pagina e' vuota non puo' traboccare,
     * e un'asserzione di non-traboccamento su una pagina vuota e' vera di
     * niente. Questa riga e' cio' che rende falsificabile quella sotto. */
    expect(
      m.chars,
      `${rotta.path} ha reso ${m.chars} caratteri: sotto il pavimento di ` +
        `${rotta.minChars}. Il seme (app.scripts.seed_e2e) non ha funzionato, ` +
        `oppure la pagina e' rotta — in entrambi i casi il controllo sul ` +
        `layout qui sotto NON misurerebbe nulla. Contesto: ` +
        JSON.stringify(contesto),
    ).toBeGreaterThanOrEqual(rotta.minChars);

    expect(
      m.over,
      `${rotta.path} sborda di ${m.over}px oltre <main>. Primo colpevole: ${m.colpevole}`,
    ).toBeLessThanOrEqual(1);
  });
}

test("il rilevatore SA fallire", async ({ page }) => {
  /* ⚠️ Controllo negativo obbligatorio, e non e' cerimonia: la prima versione
   * di questa misura restituiva zero su ogni rotta perche' scartava l'intera
   * app come «contenitore che scorre». Un gate che non puo' fallire e' un
   * gate spento, e sarebbe indistinguibile da un gate che passa. */
  await page.goto("/", { waitUntil: "networkidle" });
  const prima = await traboccamento(page);
  expect(prima.over).toBeLessThanOrEqual(1);

  await page.evaluate(() => {
    const main = document.querySelector("main")!;
    const d = document.createElement("div");
    d.id = "sonda-traboccamento";
    /* ⚠️ RELATIVA alla larghezza di <main>, non un numero fisso. Una sonda da
     * 900px sborda su un telefono e NON su un desktop da 1440: scritta cosi'
     * il controllo negativo passava su mobile e falliva su desktop, cioe'
     * proprio dove serviva per dire che il rilevatore e' vivo. Il test ha
     * trovato il difetto nel test, che e' il suo mestiere. */
    d.style.cssText = `width:${main.clientWidth * 2}px;height:20px`;
    d.textContent = "SONDA";
    main.appendChild(d);
  });
  const dopo = await traboccamento(page);
  expect(dopo.over, "una sonda larga il doppio di <main> deve essere vista").toBeGreaterThan(100);
  expect(dopo.colpevole).toContain("SONDA");
});

/* ─── Un'intestazione di tabella sta su UN RIGO, in tutta l'app ─────────────
 *
 * La regola vive in `index.css` (selettore `th`), e vitest non puo' vederla:
 * il glob `?raw` trova il file e lo rende lungo zero. Questo e' l'unico posto
 * con gli stili veri, quindi e' qui che la regola si dimostra.
 *
 * Solo sul progetto desktop, e non per pigrizia: e' una regola di ELEMENTO,
 * identica a ogni larghezza, mentre sotto `sm` diverse tabelle non sono
 * montate affatto (lo schermo usa le schede di `metric-card-list`) e il
 * pavimento misurerebbe l'assenza. Le CONSEGUENZE a 375px — una testata piu'
 * larga che sbordi — le sorveglia gia' il test di traboccamento qui sopra,
 * rotta per rotta. */
test("un'intestazione di tabella sta su un rigo, in ogni tabella", async ({ page }) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) < 1024,
    "regola di elemento: basta misurarla dove le tabelle sono montate",
  );

  let totale = 0;
  const aCapo: string[] = [];
  for (const path of ["/alerts", "/stocks", "/institutionals"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    const m = await page.evaluate(() => {
      const th = Array.from(document.querySelectorAll("th"));
      return {
        totale: th.length,
        aCapo: th
          .filter((e) => getComputedStyle(e).whiteSpace !== "nowrap")
          .map((e) => (e.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 30)),
      };
    });
    totale += m.totale;
    aCapo.push(...m.aCapo.map((t) => `${path}: «${t}»`));
  }

  /* ⚠️ IL PAVIMENTO PRIMA. Senza intestazioni sulle tre rotte, «nessuna va a
   * capo» sarebbe vero di niente — la forma che CLAUDE.md registra piu' di
   * ogni altra. */
  expect(
    totale,
    `solo ${totale} <th> su /alerts, /stocks e /institutionals: il seme non ha ` +
      `reso le tabelle, e il controllo sotto non misurerebbe nulla`,
  ).toBeGreaterThanOrEqual(10);
  expect(aCapo, `intestazioni che possono andare a capo su ${totale}`).toEqual([]);

  /* Due sonde, e servono entrambe:
   * - una tabella NUOVA, senza classi, eredita la regola: e' cio' che prova che
   *   la regola e' GLOBALE e non una classe messa sito per sito — il motivo
   *   per cui sta in `index.css`;
   * - un'intestazione con `white-space: normal` deve essere VISTA: senza, il
   *   filtro sopra potrebbe non saper distinguere niente e passare sempre. */
  const sonda = await page.evaluate(() => {
    const main = document.querySelector("main")!;
    const tabella = document.createElement("table");
    const riga = document.createElement("tr");
    const nuda = document.createElement("th");
    nuda.textContent = "SONDA NUDA";
    const normale = document.createElement("th");
    normale.textContent = "SONDA NORMALE";
    normale.style.whiteSpace = "normal";
    riga.append(nuda, normale);
    tabella.append(riga);
    main.append(tabella);
    const esito = {
      nuda: getComputedStyle(nuda).whiteSpace,
      normale: getComputedStyle(normale).whiteSpace,
    };
    tabella.remove();
    return esito;
  });
  expect(sonda.nuda, "una tabella nuova deve ereditare la regola").toBe("nowrap");
  expect(sonda.normale, "il rilevatore deve saper vedere un'intestazione che va a capo").toBe("normal");
});

/* FA-227: la legenda copriva le ultime candele e la scala dei prezzi. */
test("la legenda del grafico sta sopra il disegno, non sopra le candele", async ({ page }) => {
  await page.goto("/stocks/AAPL");
  const legenda = page.getByTestId("legenda-ohlc").first();
  const tela = page.getByTestId("area-prezzo").locator("canvas").first();
  await expect(legenda).toBeVisible();
  await expect(tela).toBeVisible();
  const sopra = (await legenda.boundingBox())!;
  const sotto = (await tela.boundingBox())!;
  expect(sopra.y + sopra.height).toBeLessThanOrEqual(sotto.y + 1);
});

/* FA-227: fra 1024 e 1399px il grafico si riduceva a una striscia (124px a 1024). */
// Solo il titolo: il seme non ha barre per gli indici, e il gate gira senza rete.
test("a 1024px il grafico del titolo resta largo", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "la finestra la imposta il test");
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto("/stocks/AAPL");
  const tela = page.getByTestId("area-prezzo").locator("canvas").first();
  await expect(tela).toBeVisible();
  expect((await tela.boundingBox())!.width).toBeGreaterThan(500);
});

/* FA-227: a 1440 il grafico cominciava a 978px, sotto lo schermo. */
for (const [larga, alta] of [[1440, 900], [1920, 1080]] as const) {
  test(`a ${larga}px il grafico del titolo comincia nella prima schermata`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "la finestra la imposta il test");
    await page.setViewportSize({ width: larga, height: alta });
    await page.goto("/stocks/AAPL");
    const tela = page.getByTestId("area-prezzo").locator("canvas").first();
    await expect(tela).toBeVisible();
    await expect.poll(async () => (await tela.boundingBox())!.y).toBeLessThan(600);
  });
}

/* FA-227: a 1440 Prezzo, P/L e Piano erano fuori vista e i pilastri larghi 1px. */
test("a 1440px i segnali del titolo hanno tutte le colonne e i pilastri una barra", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "la finestra la imposta il test");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/stocks/AAPL");
  const piano = page.locator("main th", { hasText: "Piano" }).first();
  await expect(piano).toBeVisible();
  const scheda = (await piano.locator("xpath=ancestor::*[@data-card][1]").boundingBox())!;
  const colonna = (await piano.boundingBox())!;
  expect(colonna.x + colonna.width).toBeLessThanOrEqual(scheda.x + scheda.width);
  const barra = page.getByText("Sostenibilit\u00e0", { exact: true }).first().locator("xpath=following-sibling::*[1]");
  await expect(barra).toBeVisible();
  expect((await barra.boundingBox())!.width).toBeGreaterThanOrEqual(40);
});

/* FA-227: aperti gli strumenti su telefono, «Cancella» e «Pulisci» uscivano dallo schermo. */
test("su telefono il pannello degli strumenti aperto sta nello schermo", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "solo telefono");
  await page.goto("/stocks/AAPL");
  await page.getByRole("button", { name: "Strumenti" }).click();
  const pulisci = page.getByRole("button", { name: /Pulisci/ });
  await expect(pulisci).toBeVisible();
  const riquadro = (await pulisci.boundingBox())!;
  expect(riquadro.x + riquadro.width).toBeLessThanOrEqual(375);
});

/* FA-228: la finestra del segnale era tagliata a destra e la X spariva scorrendo. */
for (const larga of [375, 430]) {
  test(`a ${larga}px la finestra del segnale sta tutta nello schermo`, async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "solo telefono");
    await page.setViewportSize({ width: larga, height: 812 });
    await page.goto("/alerts", { waitUntil: "networkidle" });
    await page.locator("main ul.divide-y li button").first().click();
    const finestra = page.getByRole("dialog");
    await expect(finestra.getByText("Invalidazione").first()).toBeVisible();
    await page.waitForTimeout(800); // animazione d'ingresso e seconda passata di query

    const m = await finestra.evaluate((d) => {
      const r = d.getBoundingClientRect();
      const scorre = (e: Element) => /(auto|scroll|hidden|clip)/.test(getComputedStyle(e).overflowX);
      const fuori: string[] = [];
      for (const el of Array.from(d.querySelectorAll("*"))) {
        const b = el.getBoundingClientRect();
        if (!b.width || !b.height || b.right <= window.innerWidth + 1) continue;
        let p = el.parentElement, salta = false;
        while (p && p !== d) {
          if (scorre(p)) { salta = true; break; }
          p = p.parentElement;
        }
        if (!salta) fuori.push((el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40));
      }
      return {
        sinistra: r.left, destra: r.right, sborda: d.scrollWidth - d.clientWidth,
        lunga: d.scrollHeight - d.clientHeight, caratteri: (d as HTMLElement).innerText.length,
        fuori: fuori.slice(0, 5),
      };
    });
    // Il pavimento prima: una finestra vuota non puo' sbordare ne' scorrere.
    expect(m.caratteri).toBeGreaterThan(300);
    expect(m.lunga, "la finestra deve essere piu' lunga dello schermo").toBeGreaterThan(600);
    expect(m.fuori, "elementi oltre il bordo destro").toEqual([]);
    expect(m.sborda).toBeLessThanOrEqual(1);
    expect(m.sinistra).toBeGreaterThanOrEqual(-1);
    expect(m.destra).toBeLessThanOrEqual(larga + 1);

    const riquadri = await finestra.getByTestId("riquadri-segnale").locator("> div").evaluateAll(
      (els) => els.map((e) => e.scrollWidth - e.clientWidth),
    );
    expect(riquadri).toHaveLength(3);
    expect(Math.max(0, ...riquadri), "un numero esce dal suo riquadro").toBeLessThanOrEqual(1);

    await finestra.evaluate((d) => d.scrollTo(0, 600));
    const chiudi = finestra.getByRole("button", { name: "Chiudi" });
    await expect(chiudi).toBeInViewport({ ratio: 1 });
    const x = (await chiudi.boundingBox())!;
    expect(x.y).toBeLessThan(60);
    expect(x.width).toBeGreaterThanOrEqual(44);
    expect(x.height).toBeGreaterThanOrEqual(44);
    await expect(finestra.getByTestId("titolo-fisso")).toBeInViewport();
    await expect(finestra.getByTestId("titolo-fisso")).toHaveText(/^[A-Z0-9.^-]+$/);
    await chiudi.click();
    await expect(finestra).toBeHidden();
  });
}

/* FA-228: col foglio alto quanto lo schermo, il pannello del giorno scorreva due volte. */
test("su telefono il giorno del calendario scorre in un posto solo", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "solo telefono");
  const oggi = new Date().toLocaleDateString("sv-SE");
  await page.goto(`/calendar?selected=${oggi}`, { waitUntil: "networkidle" });
  const finestra = page.getByRole("dialog");
  await expect(finestra.getByRole("region", { name: `Eventi del ${oggi}` })).toBeVisible();
  await page.waitForTimeout(800);
  const avanzo = await finestra.evaluate((d) => d.scrollHeight - d.clientHeight);
  expect(avanzo, "la finestra non deve scorrere oltre il pannello").toBeLessThanOrEqual(1);
});

/* FA-228: il piano stava a 2.641px dall'inizio della finestra, su telefono. */
test("su telefono il piano comincia entro 900px dall'inizio della finestra", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "solo telefono");
  await page.goto("/alerts", { waitUntil: "networkidle" });
  await page.locator("main ul.divide-y li button").first().click();
  const finestra = page.getByRole("dialog");
  const titolo = finestra.getByText("Piano operativo", { exact: true });
  await expect(titolo).toBeAttached();
  await page.waitForTimeout(800);
  const dove = await titolo.evaluate((t) => {
    const d = t.closest('[role="dialog"]')!;
    return t.getBoundingClientRect().top - d.getBoundingClientRect().top + d.scrollTop;
  });
  expect(dove).toBeGreaterThan(0);
  expect(dove).toBeLessThanOrEqual(900);
});

/* FA-228: «indietro» usciva dalla pagina invece di chiudere la finestra. */
test("il segnale aperto sta nell'indirizzo e chiuderlo non perde il posto", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "solo telefono");
  await page.goto("/", { waitUntil: "networkidle" });
  await page.goto("/alerts", { waitUntil: "networkidle" });
  const riga = page.locator("main ul.divide-y li button").last();
  await riga.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const posto = () => page.locator("main").evaluate((m) => m.scrollTop);
  const prima = await posto();
  expect(prima, "senza scorrimento non si misura niente").toBeGreaterThan(100);
  const finestra = page.getByRole("dialog");

  await riga.click();
  await expect(finestra).toBeVisible();
  await expect(page).toHaveURL(/[?&]segnale=\d+/);
  const indirizzo = page.url();
  const passi = await page.evaluate(() => history.length);
  expect(await posto(), "aprendo, la lista sotto resta dov'era").toBe(prima);
  await page.goBack();
  await expect(finestra).toBeHidden();
  await expect(page).toHaveURL(/\/alerts(?!.*segnale)/);
  await expect.poll(posto).toBe(prima);

  for (let i = 0; i < 3; i++) {
    await riga.click();
    await expect(finestra).toBeVisible();
    await finestra.getByRole("button", { name: "Chiudi" }).click();
    await expect(finestra).toBeHidden();
    await expect(page).toHaveURL(/\/alerts(?!.*segnale)/);
  }
  expect(await page.evaluate(() => history.length), "nessun passo accumulato").toBe(passi);
  await expect.poll(posto).toBe(prima);
  await page.goBack();
  await expect(page).not.toHaveURL(/\/alerts/);

  await page.goto(indirizzo, { waitUntil: "networkidle" });
  await expect(finestra).toBeVisible();
  await finestra.getByRole("button", { name: "Chiudi" }).click();
  await expect(finestra).toBeHidden();
  await expect(page).toHaveURL(/\/alerts(?!.*segnale)/);
});
