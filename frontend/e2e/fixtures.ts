import { test as base, type Page } from "@playwright/test";

/* Sessione: il token e' MINTATO dal firmatario dell'app e passato per env.
 *
 * ⚠️ Non passa mai per il repository ne' per un file servito. La ricetta in
 * CLAUDE.md per la riproduzione locale scriveva una pagina in `public/`, che e'
 * una directory versionata e andava cancellata a mano ogni volta; qui il
 * segreto vive solo nell'ambiente del job. */
const COOKIE = process.env.E2E_SESSION_COOKIE ?? "";

export const test = base.extend<{ page: Page }>({
  page: async ({ page, baseURL }, use) => {
    const base = baseURL ?? "http://127.0.0.1:8000";
    if (COOKIE) {
      const [name, ...resto] = COOKIE.split("=");
      const url = new URL(base);
      await page.context().addCookies([{
        name, value: resto.join("="), domain: url.hostname,
        path: "/", sameSite: "Lax",
      }]);
    }

    /* ⚠️ La sessione si verifica PRIMA, non si spera.
     *
     * Al primo passaggio in CI ogni rotta rendeva 0 caratteri e il gate
     * riportava «la pagina e' vuota»: vero, ma la causa stava a monte — senza
     * una sessione valida `ProtectedRoute` rimanda al login, che non ha un
     * <main>. Un messaggio che descrive il sintomo invece della causa fa
     * cercare nel posto sbagliato, e qui il posto sbagliato e' il layout.
     *
     * Una chiamata a un endpoint PROTETTO risponde alla domanda giusta in un
     * colpo solo: se non e' 200 il problema e' il cookie, non il CSS. */
    const risposta = await page.request.get(`${base}/api/platform/health`);
    if (risposta.status() !== 200) {
      throw new Error(
        `Sessione non valida: GET /api/platform/health ha risposto ` +
        `${risposta.status()}. ${COOKIE ? "Il cookie e' stato impostato ma non e' accettato" : "E2E_SESSION_COOKIE non e' impostato"} — ` +
        `il gate misurerebbe la pagina di login, non l'app. ` +
        `Corpo: ${(await risposta.text()).slice(0, 200)}`,
      );
    }

    await use(page);
  },
});

export const expect = test.expect;

/** Le rotte sorvegliate, col PAVIMENTO di contenuto che ciascuna deve
 *  raggiungere.
 *
 *  ⚠️ Il pavimento non e' un dettaglio: una pagina vuota non puo' traboccare,
 *  quindi senza di esso il gate sarebbe verde per costruzione se il seme
 *  smettesse di funzionare — la forma «un test puo' essere vero di niente» che
 *  CLAUDE.md registra quattro volte. I valori vengono da una misura reale,
 *  arrotondati per difetto perche' i dati vivi variano. */
export const ROTTE: { path: string; nome: string; minChars: number }[] = [
  { path: "/",                 nome: "Dashboard",     minChars: 600 },
  /* 800 fino al 2026-11-17: da D-01 le confluenze sono chiuse di default e
   * l'efficacia sta sotto la tabella, quindi su telefono la pagina rende
   * ~640 caratteri (misurato in CI). Una pagina vuota ne rende zero. */
  { path: "/alerts",           nome: "Segnali",       minChars: 500 },
  { path: "/setups",           nome: "In formazione", minChars: 300 },
  { path: "/positions",        nome: "Posizioni",     minChars: 200 },
  { path: "/stocks",           nome: "Screener",      minChars: 600 },
  { path: "/calendar",         nome: "Calendario",    minChars: 200 },
  { path: "/sectors",          nome: "Esplora",       minChars: 300 },
  /* ⚠️ Era 150, cioe' la pagina VUOTA: `seed_e2e` non seminava fondi, e il
   * pavimento misurava l'intestazione. Col seme (FA-068) rende 10.226
   * caratteri su tutti e tre i viewport; 8.000 lascia margine e resta fuori
   * portata di una pagina senza dati. */
  { path: "/institutionals",   nome: "Superinvestor", minChars: 8000 },
  { path: "/diagnostics",      nome: "Diagnostica",   minChars: 400 },
  { path: "/stocks/AAPL",      nome: "Dettaglio titolo", minChars: 400 },
  /* FA-202 fetta 2: lo Studio sta nel cancello PRIMA della pagina che deve
   * passarlo. Il modello e' `dopo_movimento` perche' `dopo_segnale` il frontend
   * non lo conosce ancora (la fetta 3 sposta qui la rotta) e aprirebbe un
   * altro modello. I parametri sono nell'URL: senza, il modulo non lancia
   * nessuna domanda e la pagina misurata sarebbe quella vuota (solo il modulo).
   * Misurato in locale sul seme: 2.544 caratteri a 375px, 3.110 a 1440px;
   * 1.500 lascia margine e sta sopra il solo modulo. */
  { path: "/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-5&sedute=5&orizzonte=21",
    nome: "Studio", minChars: 1500 },
];
