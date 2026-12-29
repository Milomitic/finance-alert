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
  /* FA-202: lo Studio sul modello `dopo_segnale`, con gli esiti seminati da
   * `seed_e2e` per AAPL (trend_pullback). I parametri sono nell'URL: senza, il modulo non lancia
   * nessuna domanda e la pagina misurata sarebbe quella vuota (solo il modulo).
   * Misurato in locale sul seme: 2.193 caratteri a 375px, 2.739 a 768 e 1440px;
   * senza righe in `esiti_orizzonti` 813 e 1.359. 1.800 distingue le due. */
  { path: "/studio?simbolo=AAPL&modello=dopo_segnale&detector=trend_pullback",
    nome: "Studio", minChars: 1800 },
  /* FA-208: la stessa pagina con «sulla storia» aperta, dalla cache seminata.
   * La soglia sta sopra la pagina con la sezione senza numeri (stimati circa 2.300
   * caratteri su telefono e 2.900 piu' largo) e sotto quella piena (3.300 e 3.900). */
  { path: "/studio?simbolo=AAPL&modello=dopo_segnale&detector=trend_pullback&tono=bull&storia=1",
    nome: "Studio storia", minChars: 3100 },
  /* FA-203: lo Studio con la condizione sul rapporto fra due titoli del seme
   * (i mercati non hanno barre e il gate gira senza rete). La soglia e' bassa
   * perche' sui 260 giorni seminati ci siano casi; il pavimento sta sopra il
   * modulo da solo (813 caratteri a 375px, 1.359 piu' largo). */
  { path: "/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-2&sedute=5&orizzonte=5&netto=TSM&su=rapporto",
    nome: "Studio rapporto", minChars: 1800 },
  /* FA-203: lo Studio con tre titoli del seme a confronto (51, 48 e 52 casi).
   * A 375px il modulo e' chiuso in una riga e la pagina piena rende circa 1.700
   * caratteri (1.704 senza i collegamenti delle celle): con celle vuote ne
   * renderebbe circa la meta'. */
  { path: "/studio?simbolo=AAPL&modello=dopo_movimento&soglia=-2&sedute=5&orizzonte=5&altri=TSM,HPE",
    nome: "Studio confronto", minChars: 1400 },
  /* FA-215: il legame fra due titoli del seme (i mercati non hanno barre). La
   * soglia sta sopra il modulo senza risultato. */
  { path: "/studio?simbolo=AAPL&modello=legame&netto=TSM&finestra=60",
    nome: "Studio legame", minChars: 1500 },
];
