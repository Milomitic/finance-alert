import { ROTTE, expect, test } from "./fixtures";

/* ⚠️ La linea di base vive in `backend/app/data/`, non accanto a questo file.
 *
 * Non e' disordine: quella cartella viene COPIATA NELL'IMMAGINE, `frontend/e2e`
 * no. Tenendola li' il numero e' leggibile anche dall'app in esecuzione, e la
 * scheda «Verifica» del cruscotto mostra lo stesso valore che questo gate fa
 * rispettare — un solo file, un solo proprietario. Due copie divergerebbero, e
 * quella a schermo sarebbe la piu' vecchia delle due. */
import LINEA_BASE from "../../backend/app/data/a11y_baseline.json" with { type: "json" };
import LINEA_BASE_SCURA from "../../backend/app/data/a11y_baseline.dark.json" with { type: "json" };

const AXE = "node_modules/axe-core/axe.min.js";

/* ─── Le violazioni che jsdom NON PUO' vedere ─────────────────────────────
 *
 * CLAUDE.md lo dice gia' della suite axe dentro vitest: «jsdom non carica alcun
 * foglio di stile, quindi un'intera classe di difetti reali e' invisibile —
 * contrasto, dimensione dei bersagli, visibilita' del focus». Due dei quattro
 * difetti trovati a mano il 9 settembre 2026 non potevano essere intercettati
 * da quella suite. Qui gli stili sono calcolati davvero.
 *
 * ⚠️ PERCHE' UNA LINEA DI BASE E NON UNO ZERO. La prima misura su questa app
 * ha trovato violazioni vere e PREESISTENTI: 53 combobox Radix senza nome
 * accessibile su /alerts, 12 righe role="button" che ne contengono altre,
 * contrasto insufficiente su /calendar e /sectors. Sono difetti reali e nessuno
 * e' stato introdotto dal gate. Gatare a zero significherebbe nascere rossi, e
 * un cancello che nasce rosso si impara a ignorare — che e' il modo in cui
 * smette di esistere pur restando nel file. E' la stessa barra che
 * eslint.hooks.config.js si e' data: una regola entra solo dopo la misura.
 *
 * Il contratto e' quindi il CRICCHETTO: il conteggio non puo' CRESCERE. Una
 * regola assente dalla linea di base deve restare a zero; una presente non
 * puo' peggiorare. Quando cala, il test lo dice e la linea va stretta.
 *
 * Per rigenerarla DOPO una correzione:  E2E_UPDATE_BASELINE=1 npm run e2e
 */

type Conteggi = Record<string, number>;
const BASE = LINEA_BASE as { rotte: Record<string, Conteggi> };
/* Il tema scuro ha la SUA linea di base (FA-175, B-66): le stesse rotte con
 * gli stili scuri hanno altri contrasti, e un numero solo per i due temi
 * nasconderebbe in uno cio' che migliora nell'altro. Finche' e' vuota il
 * progetto `dark` misura e scrive la candidata senza asserire: un cancello che
 * nasce rosso viene spento, quindi prima si misura in CI, poi si adotta. */
const BASE_SCURA = LINEA_BASE_SCURA as { rotte: Record<string, Conteggi> };
const SCURA_IN_COSTRUZIONE = Object.keys(BASE_SCURA.rotte).length === 0;

const BASE_PERCHE =
  "Arretrato MISURATO di accessibilita', non un obiettivo. Il gate impedisce " +
  "che cresca; non pretende che sia zero, perche' un cancello che nasce rosso " +
  "viene disattivato. Rigenerare con E2E_UPDATE_BASELINE=1 npm run e2e, e solo " +
  "dopo aver CORRETTO qualcosa - mai per far passare la CI.";

/** Inietta axe SENZA spegnere la CSP dell'app.
 *
 * ⚠️ addScriptTag da solo viene BLOCCATO: l'app serve script-src 'self' e un
 * tag inline non e' 'self'. La prima stesura falliva cosi' su tutte e dieci le
 * rotte, e senza il controllo negativo in fondo al file la diagnosi sarebbe
 * stata «l'app ha dieci problemi di accessibilita'» invece di «lo scanner non
 * e' mai partito».
 *
 * ⚠️ La scorciatoia sarebbe bypassCSP: true. Non si usa: la CSP e'
 * comportamento REALE dell'app, e misurare con la CSP spenta significa
 * misurare una pagina che nessun utente vede. Qui si intercetta una URL della
 * stessa origine — per il browser e' 'self', la CSP resta accesa. Il service
 * worker e' bloccato dalla configurazione, altrimenti intercetterebbe la
 * richiesta prima di page.route. */
async function violazioni(page: import("@playwright/test").Page): Promise<Conteggi> {
  await page.route("**/__e2e-axe.js", (rotta) =>
    // `path` fa leggere il file a Playwright: niente node:fs, quindi niente
    // @types/node - che CLAUDE.md vieta per il rischio sul lockfile.
    rotta.fulfill({ status: 200, contentType: "application/javascript", path: AXE }),
  );
  await page.addScriptTag({ url: "/__e2e-axe.js" });
  return page.evaluate(async () => {
    // @ts-expect-error axe e' iniettato a runtime
    const res = await window.axe.run(document, { resultTypes: ["violations"] });
    const conteggi: Record<string, number> = {};
    const bersagli: Record<string, string[]> = {};
    for (const v of res.violations) {
      conteggi[v.id] = v.nodes.length;
      /* ⚠️ Si conservano anche i SELETTORI, non solo quanti sono.
       *
       * La prima versione riportava «button-name: 53 -> 54» e nient'altro. Un
       * numero che cresce di uno su un arretrato di 53 non dice ne' quale
       * nodo, ne' se e' colpa del commit in esame: la diagnosi e' costata lo
       * scaricamento degli artefatti di CI e la lettura di uno screenshot, per
       * scoprire che la causa non era nel codice ma nel SEME.
       *
       * CLAUDE.md ha gia' la regola, dal pavimento di contenuto del gate di
       * layout: «un messaggio d'errore che nomina la causa vale quanto il
       * controllo che lo produce». Dodici bersagli bastano a riconoscere il
       * colpevole senza allagare il log. */
      bersagli[v.id] = v.nodes
        .slice(0, 12)
        .map((n: { target: string[] }) => n.target.join(" "));
    }
    return { conteggi, bersagli };
  });
}

const AGGIORNA = !!process.env.E2E_UPDATE_BASELINE;
const raccolto: Record<string, Conteggi> = {};

for (const rotta of ROTTE) {
  test(`${rotta.nome} - nessuna NUOVA violazione con stili veri`, async ({ page }, info) => {
    test.skip(
      info.project.name !== "desktop" && info.project.name !== "dark",
      "una misura per tema basta: axe non dipende dal viewport",
    );
    const scuro = info.project.name === "dark";
    await page.goto(rotta.path, { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);

    const caratteri = await page.evaluate(
      () => (document.querySelector("main") as HTMLElement | null)?.innerText.length ?? 0,
    );
    /* ⚠️ Il pavimento viene PRIMA, come nel gate di layout: axe su una pagina
     * vuota non trova niente e lo fa sembrare un successo. */
    expect(caratteri, `${rotta.path} e' vuota: axe non misurerebbe nulla`)
      .toBeGreaterThanOrEqual(rotta.minChars);

    if (scuro) {
      // Il tema c'e' davvero: senza, la misura sarebbe quella chiara col nome sbagliato.
      expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);
    }
    const { conteggi: trovate, bersagli } = await violazioni(page);
    raccolto[rotta.path] = trovate;
    if (AGGIORNA || (scuro && SCURA_IN_COSTRUZIONE)) return;

    const attese = (scuro ? BASE_SCURA : BASE).rotte[rotta.path] ?? {};
    const cresciute = Object.entries(trovate)
      .filter(([id, n]) => n > (attese[id] ?? 0))
      .map(([id, n]) => `${id}: ${attese[id] ?? 0} -> ${n}`);
    const calate = Object.entries(attese)
      .filter(([id, n]) => (trovate[id] ?? 0) < n)
      .map(([id, n]) => `${id}: ${n} -> ${trovate[id] ?? 0}`);

    if (calate.length) {
      console.log(
        `\n  v ${rotta.path} e' MIGLIORATA (${calate.join(", ")}).` +
          ` Stringi la linea di base: E2E_UPDATE_BASELINE=1 npm run e2e\n`,
      );
    }
    /* I nodi dei soli criteri cresciuti: e' la differenza fra «ripara
     * qualcosa» e «ripara QUESTO». */
    const dettaglio = cresciute.flatMap((riga) => {
      const id = riga.split(":")[0];
      return [`  ${id}:`, ...(bersagli[id] ?? []).map((t) => `    ${t}`)];
    });
    expect(
      cresciute,
      [
        `${rotta.path}: nuove violazioni di accessibilita'. ${cresciute.join(" | ")}`,
        ...dettaglio,
        "  (se i nodi sembrano estranei al commit, sospetta il SEME: e' gia'",
        "   successo che il conteggio dipendesse dall'ora della corsa.)",
      ].join("\n"),
    ).toEqual([]);
  });
}

test("le tre regioni scorrevoli di /institutionals SCORRONO davvero", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "la misura dipende dall'altezza, una basta");
  /* ⚠️ FA-068. Il pavimento di caratteri non basta per questa rotta, e la
   * ragione e' il difetto stesso che il gate aveva trovato: tre regioni
   * `max-h-[30rem]` con `role`/`tabIndex` per essere raggiungibili da tastiera.
   * `scrollable-region-focusable` le guarda SOLO se scorrono. Con il database
   * vuoto non scorrevano, e la regola era verde per assenza di contenuto —
   * mentre `seed_e2e` non seminava un solo fondo e all'avvio l'app lanciava gli
   * scraper veri, che a volte finivano prima del gate e a volte no: 0 -> 2
   * violazioni fra due corse a sei minuti di distanza.
   *
   * Qui si pretende che il seme abbia riempito abbastanza righe da far
   * scorrere tutte e tre. Se smettesse, questo diventa rosso invece di lasciare
   * la regola verde su niente. */
  await page.goto("/institutionals", { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  const regioni = await page.$$eval("main [role=region][tabindex]", (els) =>
    els.map((e) => ({
      nome: e.getAttribute("aria-label") ?? "",
      scorre: e.scrollHeight > e.clientHeight + 1,
    })),
  );
  expect(regioni.length, "le tre regioni scorrevoli non sono state rese").toBeGreaterThanOrEqual(3);
  expect(
    regioni.filter((r) => !r.scorre).map((r) => r.nome),
    "regioni che NON scorrono: il loro controllo di accessibilita' sarebbe vero di niente",
  ).toEqual([]);
});

test("la linea di base non e' vuota", async ({}, info) => {
  test.skip(info.project.name !== "desktop");
  /* ⚠️ Senza questo, svuotare il file renderebbe ogni asserzione sopra vera di
   * niente - e sarebbe anche il modo piu' rapido di «far passare la CI». Il
   * totale e' un arretrato reale e cala soltanto correggendo. */
  const totale = Object.values(BASE.rotte).reduce(
    (n, r) => n + Object.values(r).reduce((a, b) => a + b, 0),
    0,
  );
  // 20 fino al 2026-12-23: le correzioni hanno portato il totale da 23 a 8.
  expect(totale).toBeGreaterThan(5);
});

test("axe SA trovare una violazione", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  /* Controllo negativo, e qui NON e' cerimonia: la prima stesura falliva su
   * dieci rotte perche' la CSP bloccava l'iniezione, cioe' lo scanner non
   * girava affatto. E' questo test che l'ha detto. */
  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(() => {
    const b = document.createElement("button");
    b.id = "sonda-a11y";
    // Un bottone il cui unico contenuto e' un'icona nascosta agli assistivi:
    // per axe non ha nome accessibile. Costruito con metodi DOM, non innerHTML.
    const icona = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icona.setAttribute("aria-hidden", "true");
    icona.setAttribute("width", "10");
    icona.setAttribute("height", "10");
    b.appendChild(icona);
    document.querySelector("main")!.prepend(b);
  });
  const { conteggi: trovate } = await violazioni(page);
  expect(
    trovate["button-name"] ?? 0,
    "axe deve vedere un bottone senza nome accessibile",
  ).toBeGreaterThan(BASE.rotte["/"]?.["button-name"] ?? 0);
});

/* axe anche sul TELEFONO (E-15), per ora come rapporto.
 *
 * La struttura cambia con la larghezza: titoli, menu a tendina, barra in
 * basso, etichette `sr-only sm:not-sr-only`. Il passaggio desktop sopra non
 * vede niente di tutto questo. Quattro rotte, quelle di ogni giorno.
 *
 * ⚠️ Non e' ancora un cancello, e di proposito: una linea di base si genera
 * DOVE viene applicata (CLAUDE.md), cioe' dai conteggi di CI, e si congela
 * dopo DUE corse concordi. Fino ad allora i conteggi si leggono nel log
 * («[axe mobile]») e nelle annotazioni. */
test("mobile - rapporto axe sulle rotte di ogni giorno", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "il passaggio desktop e' quello sopra");
  for (const path of ["/", "/alerts", "/stocks", "/positions"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    const { conteggi } = await violazioni(page);
    const riga = `${path}: ${Object.entries(conteggi).map(([id, n]) => `${id} ${n}`).join(", ") || "nessuna violazione"}`;
    console.log(`[axe mobile] ${riga}`);
    info.annotations.push({ type: "axe mobile", description: riga });
  }
});

/* Un RAPPORTO, non una soglia (E-19): quanti controlli restano sotto i 44px
 * su telefono, rotta per rotta. 24px e' il minimo di legge che il test sotto
 * fa rispettare; 44 e' cio' che un pollice colpisce al primo tentativo. Il
 * numero si legge nel log della corsa e nelle annotazioni del rapporto:
 * diventa un cancello solo dopo essere stato misurato a un valore stabile
 * (CLAUDE.md: un cancello che nasce rosso viene spento). */
test("mobile - rapporto dei bersagli sotto i 44px", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "vale solo sul viewport tattile");
  for (const path of ["/", "/alerts", "/stocks", "/positions"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    const [totale, piccoli] = await page.evaluate(() => {
      const el = Array.from(document.querySelectorAll("main button, main [role=button], main input, main select"))
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
      return [el.length, el.filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width < 44 || r.height < 44;
      }).length];
    });
    const riga = `${path}: ${piccoli} controlli su ${totale} sotto i 44px`;
    console.log(`[bersagli] ${riga}`);
    info.annotations.push({ type: "bersagli sotto 44px", description: riga });
  }
});

test("mobile - i bersagli tattili dei CONTROLLI sono raggiungibili", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "vale solo sul viewport tattile");
  await page.goto("/alerts", { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);

  const piccoli = await page.evaluate(() => {
    // WCAG 2.2 SC 2.5.8 «Target Size (Minimum)»: 24x24 CSS px.
    const MIN = 24;
    const fuori: string[] = [];
    const main = document.querySelector("main");
    if (!main) return fuori;
    /* ⚠️ Solo CONTROLLI, non i link. I ticker dentro le tabelle sono link di
     * testo alti 19px: la norma stessa esenta i link in linea nel flusso del
     * testo, e ingrandirli vorrebbe dire ridisegnare la densita' di ogni
     * tabella dell'app. Sono un arretrato DICHIARATO, non una svista - ed e'
     * la ragione per cui questo gate puo' stare a ZERO senza mentire. */
    for (const el of Array.from(
      main.querySelectorAll("button, [role=button], input, select"),
    )) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const s = getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden") continue;
      if (r.width >= MIN && r.height >= MIN) continue;

      /* ⚠️ L'ECCEZIONE DI SPAZIATURA, che la norma prevede esplicitamente.
       *
       * WCAG 2.2 SC 2.5.8 non chiede 24x24 in assoluto: un bersaglio piu'
       * piccolo e' CONFORME se un cerchio di 24px centrato su di esso non ne
       * interseca un altro. Il senso e' fisico — un dito impreciso fa danno
       * solo quando accanto c'e' qualcos'altro da colpire per sbaglio.
       *
       * Serve perche' le caselle di selezione di questa app sono 16px dentro
       * righe di tabella. ⚠️ Un primo tentativo le allargava con uno
       * pseudo-elemento `before:`; Tailwind non ha generato quelle classi (zero
       * regole nel CSS prodotto — la trappola del purger che CLAUDE.md gia'
       * registra) e la correzione era inerte mentre il commento accanto
       * dichiarava il contrario. Rimossa: meglio la norma applicata per intero
       * che una finta correzione con una bella spiegazione.
       *
       * Cosi' il gate resta severo dove conta: due controlli piccoli e vicini
       * falliscono ancora, ed e' il caso in cui si sbaglia bersaglio davvero. */
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const vicini = Array.from(
        main.querySelectorAll("button, [role=button], input, select, a[href]"),
      ).filter((altro) => {
        if (altro === el) return false;
        const ar = altro.getBoundingClientRect();
        if (!ar.width || !ar.height) return false;
        const acx = ar.left + ar.width / 2;
        const acy = ar.top + ar.height / 2;
        return Math.hypot(acx - cx, acy - cy) < MIN;
      });
      if (vicini.length === 0) continue;   // isolato: conforme per spaziatura

      fuori.push(
        `${el.tagName.toLowerCase()} ${Math.round(r.width)}x${Math.round(r.height)} ` +
          `"${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 28)}"`,
      );
    }
    return fuori;
  });

  expect(piccoli, `bersagli sotto 24x24 su un telefono: ${piccoli.join(" | ")}`).toEqual([]);
});

test("il focus da tastiera si VEDE", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  /* jsdom non puo' rispondere: serve uno stile calcolato. Un focus invisibile
   * rende l'app inutilizzabile da tastiera pur passando ogni test strutturale. */
  await page.goto("/", { waitUntil: "networkidle" });
  const invisibili: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const esito = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      return {
        ok:
          (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) ||
          (s.boxShadow !== "none" && s.boxShadow !== ""),
        chi: `${el.tagName.toLowerCase()}.${(el.className || "").toString().slice(0, 40)}`,
      };
    });
    if (esito && !esito.ok) invisibili.push(esito.chi);
  }
  expect(invisibili, `ricevono il focus senza mostrarlo: ${invisibili.join(", ")}`).toEqual([]);
});

test.afterAll(async ({}, info) => {
  if (!Object.keys(raccolto).length) return;
  const scuro = info.project.name === "dark";
  const nome = scuro ? "a11y_baseline.dark" : "a11y_baseline";
  const fs = await import("node:fs");
  const file = JSON.stringify({ _perche: BASE_PERCHE, rotte: raccolto }, null, 2) + "\n";

  /* ⚠️ La linea di base CANDIDATA si scrive SEMPRE, non solo con
   * E2E_UPDATE_BASELINE, e finisce nella cartella del rapporto — che il job
   * carica gia' come artefatto.
   *
   * CLAUDE.md impone di generare una linea di base DOVE viene applicata: in
   * locale i conteggi differiscono (dati veri, rami di configurazione diversi),
   * quindi una rigenerazione da qui nasce piu' stretta e fa arrossare la CI su
   * codice che nessuno ha toccato. Finora l'unico modo di averla da CI era non
   * averlo: si leggevano i delta dal log e si correggeva il file a mano, numero
   * per numero. Adesso la misura vera scende con l'artefatto — che e' anche
   * l'unico modo onesto di riallinearla dopo un cambio del SEME, il quale
   * sposta tutti i conteggi insieme senza che nessuna pagina sia peggiorata. */
  /* ⚠️ In `test-results/`, che e' la cartella che il job CARICA come
   * artefatto. La prima stesura scriveva in `playwright-report/`: il file
   * veniva prodotto — il log lo annunciava — e non usciva dalla macchina di
   * CI. Un artefatto che non viene caricato e' esattamente come non scriverlo,
   * con in piu' la riga di log che fa credere il contrario. */
  fs.mkdirSync("test-results", { recursive: true });
  fs.writeFileSync(`test-results/${nome}.candidata.json`, file, "utf-8");
  console.log(
    "\nlinea di base CANDIDATA in playwright-report/a11y_baseline.candidata.json" +
      " (artefatto del job). Sostituisce backend/app/data/a11y_baseline.json" +
      " SOLO dopo aver letto perche' i numeri sono cambiati.\n",
  );

  if (!AGGIORNA) return;
  fs.writeFileSync(`../backend/app/data/${nome}.json`, file, "utf-8");
  console.log(`linea di base riscritta su ${Object.keys(raccolto).length} rotte\n`);
});
