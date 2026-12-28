# Lezioni — Frontend: storia completa

> **Storia, non regole operative.** Qui sono spostate parola per parola le
> sezioni che il `CLAUDE.md` della radice conteneva fino al 2026-12-21, prima
> della divisione per area. Il file **non si carica in automatico**.
> Le regole condensate stanno in: frontend/CLAUDE.md (e backend/CLAUDE.md per le trappole dei test Python); rimandano qui per titolo
> di sezione. Si legge quando serve il perche' per intero: misure, incidenti,
> controprove. **Dove questa storia e un file condensato divergono, vale il file
> condensato**: i dati superati sono corretti la', non qui.
> Mappa sezione per sezione: `docs/lezioni/MAPPA.md`.

---

## axe runs in CI, and what a green run does NOT mean (2026-09-09)

`axe-core` now runs inside the ordinary vitest suite, so it is gated by the
existing `frontend` job with **no workflow change** — `npm run test:run`
already picks up `*.axe.test.tsx`. Helper and rationale in
`src/test/axe.ts`; surfaces covered are the shared shell (`Layout`) and the
densest form (`StockFiltersCard`), both at zero.

⚠️ **jsdom loads no stylesheet, so an entire class of real defect is invisible
to it.** Tailwind classes are inert strings there. That means axe here cannot
see colour contrast, touch target size, focus visibility, or anything decided
by `display:none` versus `sr-only` — and that last one is precisely how the
logout button lost its accessible name on phones the same day. Two of the four
defects found by hand that morning could NOT have been caught by this suite.

What it does catch is the structural half: controls with no accessible name,
invalid or orphaned ARIA, duplicate ids, unlabelled form fields, broken
heading order. Treat a green run as a floor, never as WCAG AA.

Two rules are disabled with a reason, and neither is to make the report green.
`color-contrast` cannot run without computed styles and returns "incomplete"
rather than a violation, which is noise that teaches people to skim. `region`
is a property of a whole page and fails for a component mounted in a bare div.

**Two traps the tests had to avoid, both already documented here in other
forms.** The filters card opens three of its four areas only on click, so
scanning a bare mount would report zero violations about an almost empty card —
the field count is asserted from below first. And a negative control asserts
that axe DOES flag a button with no name, because otherwise every green
assertion could be a misconfigured scanner reporting nothing.

## One palette per meaning: rose/emerald = direction, red = broken (2026-09-08)

The app carried TWO complete up/down palettes — `green`/`red` and
`emerald`/`rose` — each self-consistent inside a given file, which is why a
file-level check said everything was fine. It was not: following each page's
IMPORT CLOSURE showed **9 of 17 pages rendering both on one screen**, and
`MarketMoodStrip` had them in a single declaration
(`from-red-50 to-rose-50`). Two colours for one meaning, side by side.

Measured before deciding, since `red` could legitimately have meant "error":
66% of `red-*` uses sat beside a green or a directional identifier
(change/up/down/gain/loss), 17% were error-semantic, and most of the remaining
17% were directional too (bearish mood, "Sold out", RSI overbought). About
four fifths of `red` meant "down" — the same thing `rose` meant.

**The rule now, and the reason it can be checked:**

- `rose` / `emerald` — market direction. Down and up.
- `red` / `green` — something is broken. Errors, failed scans, CRITICAL log
  levels, "not found".

80 lines converted, 13 deliberately left. Afterwards 2 pages still show both,
and both are CORRECT: PlatformHealthPage renders ERROR/CRITICAL levels and
failed scans beside directional data, SectorDetailPage an error message. 22
`red-*` tokens remain, all error-semantic. **If that count grows, someone has
coloured a price move red.**

Every swap was checked against WCAG AA on both card backgrounds before it was
made — the shades map 1:1 and all pairs hold. The tightest is `red-600` ->
`rose-600` on white, 4.83 -> 4.70, still above the 4.5 threshold but with less
room; do not darken the background behind it.

⚠️ **A rename makes comments lie.** `MicroDataCard`'s constants were
`GREEN`/`RED`/`AMBER` holding emerald/rose values, directly beneath a comment
documenting the contrast of `green-800` and `red-600` — numbers for classes the
file no longer used. Renamed to `GOOD`/`BAD`/`WARN`, which is what they always
meant, and the measurements re-stated. Same failure mode as the dead
`_RANGE_PERIODS` table below: the stale note is believable precisely because
something next to it corroborates it.

## Money on screen: one owner, and the two ways to get it wrong (2026-09-10)

312 of the 1010 catalogued stocks are not quoted in dollars — 97 GBP, 87 EUR,
59 HKD, 40 JPY, 20 KRW and a tail — and the stock detail page hard-coded `$`
beside every price. Not ambiguous for a third of the universe: **wrong**.

There were THREE formatters and they disagreed. The screener had a symbol map
and got it right; PositionsPage had an `Intl` helper; the detail page had
neither. `lib/money.ts` is now the single owner, the frontend twin of
`currency_units` on the backend — which consolidated the same problem after
finding the pence logic quintuplicated across five services.

⚠️ **Do NOT reach for `Intl` + `currencyDisplay: "narrowSymbol"`.** It reads
like the obvious way to get `$` instead of `USD`, and it renders USD, HKD and
AUD as the SAME `$`, recreating the whole defect on the 59 Hong Kong names.
`it-IT` without it renders USD as the string "USD", which is why the app had a
hand map in the first place. The map is the answer; `money.test.ts` pins the
four dollars apart and pins `¥` apart from `CN¥` (the screener's map had one
glyph for both).

⚠️ **A missing currency must never become USD.** The old helper read
`currency && /^[A-Z]{3}$/.test(currency) ? currency : "USD"`, which prints
dollars for a stock whose currency did not load AND — since the regex demands
uppercase — rejects yfinance's `GBp` and prints dollars for a London stock
specifically. `fx_service` settled this in its own docstring: an unresolvable
currency is UNKNOWN and the caller shows nothing. Market assets (indices, FX,
crypto) rely on it — an index level is not money.

### `Stock.currency` had six stale `GBp` rows, and the prices were FINE

Worth reading before "fixing" anything that looks like a pence bug. All 99
`.L` stocks have `ohlcv_in_pounds = true`: the migration divided by 100 at
ingest and the NUMBERS are correct. Six rows (BA.L, BP.L, BRBY.L, GLEN.L,
RR.L, SHEL.L) kept yfinance's raw `GBp` LABEL beside a pounds value.

The check that settles it without any outside price knowledge: the six sit at
5.57-35.04, inside the 0.80-175.70 range of the 93 rows already labelled GBP.
Pence would be a hundred times larger. Shell's own market cap confirms it
independently — 196 billion against a 35.04 price is only arithmetic in
pounds.

`currency_units.major_unit_currency` owns the LABEL rule (idempotent, safe on
any display path); `scale_minor_to_major` owns the VALUE rule (runs exactly
once, at ingest). **They are not interchangeable and running the second one
twice is the ×100 bug in reverse.** Migration `8fc285de13e2` repaired the rows
and `seed_service` normalizes at the boundary, the way `canonical_country`
does — repairing without closing the door lets the next CSV import undo it.

### `stock.market_cap` is in the LISTING currency — RESOLVED (FA-026)

⚠️ This section said «NOT fixed» until 2026-09-26, two weeks after the fix
shipped: the exact stale-note failure this file warns about. FA-026 (commit
`a4d8e20`) took option C — **sort in USD, show in native currency**: the
screener sorts server-side on `market_cap_usd` (`stock_service.market_cap_usd_expr`)
and prints each cap with its own symbol; NavbarSearch uses `formatCompactMoney`
with the stock's currency. Measured before the fix, the native-currency top 10
and the USD top 10 had NO stock in common (ten Korean names, KRW ~1300x USD).

The lesson that stays: any threshold or sort on a cap goes through `to_usd`
first. `risk.py` learned it the hard way — 75 stocks scored as stable mega-caps
in native currency without being anything of the kind (7270.T at $10.9bn,
033780.KS at $14.4bn).

#### Il calendario, quattro mesi dopo (FA-213, 2026-12-28)

FA-026 aveva chiuso lo screener e la ricerca. Il calendario delle trimestrali
era rimasto col valore grezzo in quattro ordinamenti (server, dettaglio del
giorno, agenda e striscia della home) e un «$» fisso su tutto: Samsung a
«$1159.77T» davanti ad Apple. Misurato in produzione: 263 titoli su 957 non
quotano in dollari, 28 giorni su 63 (quelli con almeno due trimestrali) con
l'ordine sbagliato.

**Perche' la guardia non l'ha visto.** `money.test.ts` cercava `$${...1e12...}`
nei soli `components/`; `calendarMeta.ts` sta in `lib/` e scriveva la soglia per
esteso, `1_000_000_000_000`. Ora guarda tutto `src` e conosce le due grafie. Una
guardia sulla sorgente vale quanto la cartella e la grafia che copre.

**Ogni cifra ha la SUA valuta, e quella dei rendiconti non basta.** Vale per il
ricavo pubblicato e di norma per il resto. Ma dieci ADR pubblicano l'EPS in
dollari (TSM, ASX, TM, SONY, MUFG, SMFG, SHG, PKX, KT, PBR) e per VALE e' in
dollari tutto il consenso, stima dei ricavi compresa, mentre il ricavo pubblicato
e' in reais. Etichettarli coi rendiconti sbaglia da 5 a 1.300 volte, e prima il
«$» li prendeva giusti per caso. yfinance non lo dichiara, i numeri del titolo
si' (`valute_trimestrale`): `eps_trailing` e' nella valuta del prezzo e
`total_revenue` in quella dei rendiconti, quindi il rapporto con gli EPS e con la
stima vale circa uno o circa il cambio. Solo se le due valute distano almeno 4
volte: con EUR/USD la crescita degli utili sposta il rapporto piu' del cambio, e
li' la regola si astiene. Senza un cambio (BGEO.L, lari) stima ed EPS restano
cifre nude. Applicata alla produzione tocca 13 titoli su 1.016, tutti giusti. La
scheda Fondamentali usa ancora la valuta dei rendiconti anche per questi.

**Accendere un dato accende il codice che lo aspettava.** Il ricavo pubblicato
non era mai arrivato, quindi nessuno aveva visto che la settimana lo colorava con
la sorpresa dell'EPS: 52 trimestri su 111 hanno i due segni opposti. L'ha trovato
la rilettura, non la suite. E ~140 titoli hanno «stima dei ricavi = 0» con
miliardi di fatturato: un'assenza scritta come zero, che usciva «stim. $0».

**Una copia a mano perde un campo senza dirlo.** La rotta ricopiava l'evento un
campo alla volta: `revenue_reported`, calcolato nel servizio e dichiarato nello
schema, non e' mai arrivato al client. Ora si costruisce per attributi e un test
confronta i due elenchi di campi.

## Units are the third recurring defect class, after palettes and rates (2026-09-10)

The honesty rules in this file are applied to STATISTICS and not to
ARITHMETIC. A rate must carry its denominator and an interval must be sized on
independent windows -- meanwhile a full UI audit found four values on screen
wearing the wrong unit, three of them off by a large factor.

| Where | What is shown | What it is |
|---|---|---|
| Macro detail | `159.1K` | a value already in thousands, so 1000x |
| Institutional panel | `+7663.7PP` | a SHARE-count % change, not weight points |
| Screener | `$2.86T` beside `HK$165.60` | a HKD figure under a USD symbol |
| Market detail | `52W LOW 4.40` | the all-time low, on 5 of 6 timeframes |

**Three checks that need no code reading and would have caught three of four:**

1. **A percentage of a whole cannot change by more than 100 points.**
   `|delta_pp| <= 100`, always. Three values above it sat on one screen.
2. **Two boxes with different labels must not print the same number.**
   `52W high` equalled `Range high` to the cent -- one measurement wearing two
   names.
3. **A compact suffix must know the stored scale.** The macro card literally
   renders `Total Non-Farm Payrolls (thousands)` two inches from `159.1K`. The
   unit was in the payload and the formatter ignored it.

⚠️ **The dangerous half is never the absurd value.** An S&P 500 low of 4.40
denounces itself. The same bug on 5m/30m produces a 60-day low labelled "52
weeks", which is PLAUSIBLE and therefore believed. When a window bug is found,
fix every timeframe, not the one that looked wrong -- and note that the 52W
block had NO test, so the regression was invisible from `2faee27` onward.

Full audit with causes and file refs:
[docs/frontend-audit-2026-09-10.md](docs/frontend-audit-2026-09-10.md).
Backlog IDs FA-030 to FA-039.

## When space runs out, the IDENTITY gives way and the decoration survives (2026-09-10)

Found three times in one afternoon, in three unrelated components, always the
same shape: the flexible track is the one that says WHAT you are looking at,
and everything beside it is `shrink-0`.

| Component | What compressed to nothing | What survived intact |
|---|---|---|
| `SectionTitle` | the card's name -> `F` for `FUNDAMENTALS` | timestamp + refresh button |
| `EventChip` (calendar) | the ticker -> `D ▲`, `A…` | logo, arrow, dot |
| `AllocationBars` | the fund/holding name | the percentage and the bar |

Each reads as reasonable in isolation: a chip should not wrap, a timestamp
should not break. But together they mean the LABEL is the only thing that can
absorb a deficit, so it absorbs all of it. A bar at 3.5% with no name is not
partial information, it is noise.

**The rule: identity and measure belong in the same unit of reading.** When
they do not both fit, wrap or stack — do not let the name go to zero. Concrete
shapes used here: `flex-wrap` so the trailing slot drops below (SectionTitle),
one item per row instead of two columns (calendar), a two-row grid under `sm`
(AllocationBars).

⚠️ **All of these are LITERAL class strings.** A responsive template composed
at runtime (`` `sm:grid-cols-[${cols.join("_")}]` ``) is dropped by the
Tailwind purger and the bug is invisible in dev — the rule the tone-class
section below already states, in a second disguise. Where a grid needs several
shapes, write each one out; four literals beat one template.

### The corollary that cost the most time: a partial fix HIDES the defect

Two of the three had already been found, already been "fixed", and the fix had
the wrong threshold. Worse, the comment beside the code described the defect
in detail, with measurements, and declared it closed:

- `StockDetailPage` — *"side by side these two got ~170px each... the Qualità
  gauge collided with its risk badge"*. Fixed under `sm`; the column is narrow
  from `lg` UP, where it becomes the `1fr` of `[2fr_1fr]` and yields ~133px.
- `DayCell` — *"Two columns is what made the tickers vanish... thirty-one
  labels were invisible"*. Moved to `dense-3` (1400px) on a "two 85px chips"
  calculation. 85px does not hold a ticker, and the screenshot that reopened
  the case is at **1440px** — inside the two-column branch.

This is the `_RANGE_PERIODS` failure in another form: dead code corroborates a
stale note, and a partial fix corroborates a closed case. **When a comment says
something was fixed, redo the arithmetic — it costs less than trusting it.**

## Larghezza su mobile: il difetto c'e, ma il CONTROLLO ovvio non lo vede (2026-09-12)

Otto rotte traboccavano a 375px e nessuna barra di scorrimento orizzontale
compariva. Cercarle con il controllo che viene in mente per primo —
`document.documentElement.scrollWidth > clientWidth` — restituisce **sempre
zero**, su ogni pagina, anche mentre il contenuto esce dallo schermo.

**Perche.** `html` e `body` sono `overflow-x: clip`, quindi il documento non
puo scorrere di lato: taglia e basta. E `<main>` porta
`flex-1 min-w-0 overflow-y-auto p-3`, dove `overflow-y: auto` **forza per
specifica** `overflow-x` da `visible` ad `auto` (i due assi non possono essere
uno visibile e uno scorrevole). Quindi:

- il traboccamento diventa una barra DENTRO `<main>`, non a livello di pagina;
- qualunque rilevatore che salta i discendenti di un contenitore che scorre —
  cioe la regola giusta, perche una tabella in `overflow-x-auto` scorre di
  proposito — **scarta l'intera applicazione**, perche `<main>` e la radice di
  tutto.

Il primo rilevatore scritto qui ha riportato «zero offensori» su ogni rotta ed
era una risposta falsa, la stessa forma di «un test puo essere vero di niente»
gia registrata tre volte in questo file. **Il controllo negativo l'ha mancata**:
la sonda larga 900px era appesa a `document.body`, cioe FUORI da `<main>`, e
veniva vista. Spostata dentro `<main>`, il rilevatore taceva.

**La ricetta che funziona**, e il riquadro da usare e quello di `<main>`:

```js
const main = document.querySelector("main");
const limite = main.getBoundingClientRect().left + main.clientWidth;
// offensore = right > limite+1, nessun antenato (fino a main ESCLUSO)
// con overflow-x auto|scroll|hidden|clip, elemento visibile
// poi si tengono solo i piu ESTERNI, altrimenti si legge la stessa riga 12 volte
```

E si misura con `resize_window` preset **mobile**: una larghezza CUSTOM
(390x844) e stata accettata dallo strumento e **non ha cambiato il layout** —
la pagina continuava a leggere 533px, con `maxTouchPoints: 0`. Il preset porta
375px, UA Android e 5 punti di tocco. Leggere sempre `window.innerWidth` dalla
pagina prima di credere a un viewport.

### Le due cause vere, che non sono larghezze scritte a mano

Un grep di `w-[NNNpx]` non trova niente: gli otto siti erano tutti **contenuto
che non sa stringersi**.

1. **`flex-wrap` sul contenitore non spezza un ELEMENTO troppo largo.** Manda a
   capo gli item; se un singolo item ha min-content maggiore della riga, esce
   lo stesso e si porta dietro il genitore. Su `/calendar` e `/stocks` il wrap
   c'era gia ed era inutile: serviva scendere al gruppo interno
   (`min-w-[13.5rem]` sull'etichetta del mese, 412px di riga; la barra
   «Righe per pagina…» da 445px).

2. **`truncate` su un flex item non entra in funzione senza `min-w-0`.** Un
   flex item ha `min-width: auto`, cioe si rifiuta di scendere sotto la propria
   min-content: con un'etichetta lunga la min-content e l'etichetta INTERA, il
   contenitore viene sfondato e il troncamento non scatta mai perche lo spazio
   «c'e». `SectionTitle` — il titolo canonico di OGNI scheda — ne era privo, e
   il commento accanto descriveva in dettaglio un difetto simile dichiarandolo
   chiuso. Stessa forma del `_RANGE_PERIODS` morto: **quando un commento dice
   che una cosa e risolta, rifare l'aritmetica**.

Un `<select>` merita una nota a parte: si dimensiona sull'**opzione piu lunga**,
non sul contenitore, e ignora il genitore finche non gli si mette
`min-w-0 max-w-full`.

## `title=` e una spiegazione che su un telefono NON esiste (2026-09-12)

Misurato: **112 attributi `title`** con prosa lunga, quasi tutti su
intestazioni di tabella. Su un dispositivo touch `title` non si apre mai — non
c'e un hover da produrre e il long-press apre il menu contestuale del sistema.
Erano spiegazioni scritte, spedite nel bundle, e invisibili a meta degli
utenti. Il difetto e di ACCESSO, non di spazio, ed e per questo che non si
vedeva: su desktop funzionava tutto.

`components/ui/info-hint.tsx` e l'unico proprietario del rimpiazzo, e
`TableHead` accetta `hint=` che lo monta da solo. Tre cose che sembrano
dettagli e non lo sono:

- **Radix Tooltip e la scelta sbagliata.** Si chiude su `pointerdown`, che e
  esattamente il gesto di un tap: sarebbe lo stesso difetto con un'altra
  libreria. Popover apre al click, che touch e mouse producono entrambi.
- **Il click deve APRIRE, non commutare.** Col mouse `pointerenter` ha gia
  aperto, quindi un toggle richiude subito e **col mouse il pannello non si
  apre mai al click**. Si disinnesca il toggle interno di Radix con
  `preventDefault()`, che `composeEventHandlers` rispetta.
- **Serve il portale e serve `collisionPadding`.** Il grilletto vive dentro
  `overflow-x-auto`, quindi un figlio posizionato verrebbe tagliato; e il
  default `collisionPadding: 0` incolla il pannello al bordo — misurato su
  375px cadeva a 376, un pixel dentro la zona che `overflow-x: clip` taglia.

⚠️ **Non convertire cio che e un DATO.** Le didascalie delle piastrelle
`/setups` portano bande di confidenza, minimi/massimi e «non concludente»:
metterle dietro un tocco significa mostrare un tasso senza il campione che lo
regge, cioe rompere la regola di onesta che questo file impone altrove. Sono
state lasciate a schermo di proposito; e passata nel popup solo la prosa.

Il censimento sta in `components/mobileLayout.test.ts` (jsdom non fa layout,
quindi le classi sono fissate alla sorgente, con un pavimento su ogni conteggio
e un'asserzione che le spiegazioni esistano ancora ALTROVE — senza, cancellarle
tutte passerebbe). **Ha trovato subito nove intestazioni che il grep a mano
aveva mancato**, perche stavano su piu righe.

## Frontend tone classes (Tailwind purger)

Tone-class maps in `lib/alertMeta.ts` and similar files MUST stay as plain
string-literal `Record<Tone, string>` maps. **Do not refactor to template-
string composition** — Tailwind's build-time class purger only sees literals,
and a refactor will silently strip all the tone classes from the prod build.
The bug is invisible in dev.

---

## Tre trappole dell'armamentario, non del prodotto (2026-09-11)

Tutte e tre hanno prodotto un rosso — o un verde — che NON riguardava il codice
in esame, e ognuna e costata tempo perche il primo istinto e stato correggere
il prodotto.

### ⚠️ `vi.fn()` che lancia fa fallire il test anche quando l'errore E gestito

Un mock di vitest che lancia, o che restituisce una promise gia rifiutata,
viene riportato come fallimento del test indipendentemente da chi lo gestisce.
Mettere un `catch` sulla promise originale NON basta: il rifiuto segnalato e
quello DERIVATO che il mock crea per osservare la risoluzione.

Isolato con una sonda di dieci righe, che e la mossa da rifare invece di
tentare varianti: lo stesso `useQuery` con una `queryFn` che lancia
direttamente passa; con un `vi.fn()` di mezzo fallisce. Quindi non e
react-query e non e il componente.

La forma che funziona — **il finto restituisce sempre, a lanciare e il
guscio**:

```ts
vi.mock("@/api/x", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  fetchThing: async (a: string) => {
    const r = fetchMock(a);
    if (r instanceof Error) throw r;   // il lancio non esce dal vi.fn()
    return r;
  },
}));
// nel test:  fetchMock.mockReturnValue(new Error("boom"))
```

Va commentata sul posto, altrimenti il prossimo lettore la legge come una
complicazione inutile e la semplifica, riaprendo un rosso che non riguarda il
prodotto. Esempio vivo in `SourceDegradedNote.test.tsx`.

Corollario: quando aspetti che una query in ERRORE si sia risolta, aspetta lo
stato (`qc.getQueryState(key)?.status === "error"`), non che il mock sia stato
chiamato. La chiamata e sincrona, quindi quell'attesa passa subito e il test
finisce prima che react-query agganci il proprio handler.

### ⚠️ Un test sui giorni fra due date e VACUO in UTC — cioe in CI

Terza istanza di «un test puo essere vero di niente», dopo `toEqual` sui nodi
DOM e la scheda filtri con tre aree chiuse.

`Date.parse("2026-09-18")` e mezzanotte **UTC**; «oggi» calcolato con
`setHours(0,0,0,0)` e mezzanotte **locale**. La differenza vale `n + offset`:

| Fuso | Differenza | `floor` vs `round` |
|---|---|---|
| Roma (UTC+2) | `n + 0,083` | identici |
| **CI (UTC)** | `n` | **identici** |
| New York (UTC-4) | `n − 0,208` | divergono |

Un test che asserisce l'arrotondamento passa quindi anche sostituendo
`Math.round` con `Math.floor`, sia in locale sia dove conta. Il fuso va
IMPOSTO — `process.env.TZ` e rileggibile a runtime da Node, anche dopo che una
`Date` e gia stata costruita, ed e reversibile:

```ts
const env = nodeEnv(); const tz = env.TZ;
try { env.TZ = "America/New_York"; vi.setSystemTime(...); /* asserzioni */ }
finally { env.TZ = tz; }
```

Reso capace di fallire, il test ha trovato subito un difetto vero:
`Math.round` di un valore in (-0.5, 0) vale `-0`, e `Object.is(-0, 0)` e falso.

⚠️ Non installare `@types/node` per tipare `process`: qualunque scrittura npm
su Windows puo togliere il ramo Linux dal lockfile. Tre righe di dichiarazione
con un cast su `globalThis` fanno lo stesso lavoro — vedi
`earningsProximity.test.ts`.

### ⚠️ Una funzione SOSTITUITA ovunque non e' verificata da nessuno (2026-09-14)

Il cancello del codice mai eseguito ha segnalato
`live_quote_service::_is_premarket` come nuova funzione morta su un commit che
toccava **solo il frontend**. E la riga sopra, nello stesso rapporto,
dichiarava `_today_session_open_epoch` «ora coperta»: due funzioni dello stesso
modulo che si scambiano lo stato di copertura fra due corse.

**La causa, misurata sui test e non dedotta: OGNI riferimento esistente le
sostituiva.** Otto fra `monkeypatch.setattr` e `patch(...)`, nessuna chiamata
reale. La loro copertura veniva solo dall'esecuzione incidentale dentro
qualche altro test — e quella dipende dall'ORA, perche'
`allow_remote_today_fetch and _is_premarket(ticker)` corto-circuita e la
condizione a valle legge l'orologio.

⚠️ Stessa famiglia del `raising=False` che crea un attributo nuovo invece di
sostituire quello vero: **il finto nasconde che l'originale non gira mai.** Un
modulo puo' avere venti test che lo nominano e zero che lo eseguono, e il
sintomo non e' un rosso — e' un cancello che sfarfalla.

La forma della correzione conta: **il tempo si INIETTA dove la firma lo
permette** (`_is_premarket(ticker, now_utc)`), e dove non lo permette si
asserisce una proprieta' vera a QUALUNQUE ora — l'epoch reso, riconvertito nel
fuso della borsa, e' l'apertura di oggi — invece di congelare l'orologio. Un
test che gira solo col tempo fermo e' esattamente cio' che ha reso queste due
funzioni invisibili.

⚠️ E uno dei tredici test ha corretto CHI LO SCRIVEVA. Avevo asserito che un
suffisso sconosciuto rendesse `None`; `_exchange_region` fa cadere ogni
suffisso ignoto su `"US"` e il suo docstring dichiara che non e' cosmetico.
Ne segue che il `return None` di `_today_session_open_epoch` e' un ramo
difensivo irraggiungibile per quella via — una delle cinque famiglie. Si fissa
il comportamento VERO, non quello che sembrava ragionevole.

### ⚠️ axe tollera un `aria-controls` pendente solo con `aria-expanded` (2026-09-14)

Costato due corse rosse del gate UI. Un controllo «Recenti / Storico» reso con
Radix `Tabs`: `TabsTrigger` emette `aria-controls` verso il `TabsContent`
corrispondente, che non veniva reso perche' il contenuto era un fratello piu' in
basso. Riferimento a un id INESISTENTE -> `aria-valid-attr-value: 0 -> 1`.

**La parte non ovvia: axe ne ha segnalato UNO, non sette.** Nella stessa scheda
sei popover `InfoHint` portano lo stesso attributo pendente e sono VALIDI,
perche' axe tollera un riferimento non risolto quando l'elemento ha
`aria-expanded="false"` — un pannello non ancora montato e' legittimo. Radix
Popover mette `aria-expanded`; `TabsTrigger` no, perche' un tab non ha uno stato
aperto/chiuso.

Due conseguenze operative:

1. **Un gruppo di tab senza tabpanel non e' un gruppo di tab.** Due bottoni con
   `aria-pressed` sono la forma corretta di un controllo segmentato e non
   promettono un pannello. Un'ARIA che nomina un id che non c'e' e' peggio di
   nessuna ARIA: gli assistivi annunciano una relazione inesistente e il
   difetto e' invisibile a chi guarda lo schermo.
2. **Il test che lo sorveglia va RISTRETTO al proprio controllo.** La prima
   versione cercava ogni `aria-controls` pendente nella scheda e diventava rossa
   sui sei popover corretti di qualcun altro — cioe' un cancello che nasce
   rosso, che poi viene spento.

### ⚠️ Il nome di una scheda e' la sua IDENTITA': non cambia con la vista

Stessa correzione, secondo difetto. Avevo fatto variare il titolo della scheda
con la scheda attiva («Segnali recenti» / «Storico completo») e il gate e2e, che
la localizza per quel testo, non l'ha piu' trovata: *«la scheda dei segnali non
e' stata resa»*.

Il test aveva ragione a rompersi. E' la stessa regola della sezione sullo spazio
che finisce — quando manca, cede la decorazione e non l'etichetta — applicata al
tempo invece che allo spazio: **cio' che identifica il riquadro resta fermo, cio'
che appartiene alla vista varia.** Il titolo e' tornato stabile e il CONTEGGIO
segue la vista, perche' quello alla vista appartiene davvero.

### ⚠️ `git checkout --` NON e un ripristino: e un ritorno a HEAD

Questo file dice gia «si toglie la correzione **su una copia**, si esegue, si
ripristina». Il modo di sbagliarlo e usare `git checkout -- <file>` come
"ripristino": su codice committato i due coincidono, su lavoro in corso
**distrugge tutto cio che non e in indice**. Costato due volte in una sessione,
e la seconda dopo la prima.

```bash
cp <file> "$SCRATCH/$(basename <file>).bak"   # PRIMA di rompere
# ... rompi, esegui, leggi il rosso ...
cp "$SCRATCH/$(basename <file>).bak" <file>   # ripristino vero
```

Il sintomo e ingannevole: la suite torna rossa su TUTTI i test invece che su
uno, il che si legge come «ho rotto qualcos'altro» mentre il codice e
semplicemente sparito.

## ⚠️ Tre strumenti che rispondono in modo pulito e FALSO (2026-09-14)

Tutti e tre pagati in una sessione, e tutti e tre della famiglia che questo
file ripete piu' di ogni altra. Il costo non e' l'errore: e' che la risposta
sembra un risultato.

### 1. `vitest` TRASPILA senza fare typecheck

**642 test verdi in locale, due job rossi in CI, una sola causa**: un file di
test che non compilava. Vitest passa i `.tsx` per esbuild, che cancella i tipi
senza controllarli — quindi un errore di tipo in un TEST e' invisibile a
`npm run test:run`, per sempre.

Il cancello vero e' **`npm run build`** (`tsc -b && vite build`), ed e' quello
che gira in CI in DUE job (`frontend` e `gate UI`, che costruisce il bundle per
Playwright). Un `npx tsc -b` eseguito PRIMA di aggiungere un file non vale:
`tsc -b` e' incrementale e non puo' controllare cio' che ancora non esiste.

⚠️ E l'errore vero era sepolto: lo stesso log portava decine di righe
`ReferenceError: EventSource is not defined` da jsdom, catturate
dall'ErrorBoundary per progetto, con i 642 test verdi due righe sotto. Cercare
li' e' tempo perso — **si grep il log per `TS[0-9]{4}` e `##[error]`**, non per
«error».

**La regola: dopo aver aggiunto o modificato un file di test TSX, `npm run
build`.** Non `tsc -b`, non `test:run`.

### 2. Il repo ha file CRLF e file LF, mescolati

`useSetups.ts`, `SetupsPage.tsx`, `setupGrouping.ts`, `SetupDetailDialog.tsx`
sono CRLF; i loro vicini nella stessa cartella sono LF. Una sostituzione con un
pattern multi-riga che usa `
` **non trova niente** in un file CRLF, e senza
contare le occorrenze il fallimento e' muto.

Qualunque script di modifica multi-riga deve (a) contare le occorrenze e
fermarsi se non sono esattamente quelle attese, e (b) **preservare** i fine riga
del file — normalizzarli produce un diff che riscrive l'intero file e seppellisce
la modifica vera. Git li normalizza al commit da solo, quindi la copia di lavoro
CRLF non e' un problema: lo diventa solo se lo script la riscrive.

### 3. Un test puo' essere FALSO DI TUTTO, non solo vero di niente

Variante nuova di una famiglia gia' registrata tre volte. Un test che asserisce
«questo modulo non tira dentro SQLAlchemy» svuotando `sys.modules` dei soli
`app.*` **fallisce sempre**: dentro pytest `sqlalchemy` e' gia' caricato dal
conftest, e nessuna cancellazione parziale lo toglie.

Una proprieta' sull'IMPORT si misura in un processo nuovo
(`subprocess.run([sys.executable, "-c", ...])`), oppure sulla SORGENTE come fa
`test_periodi_indicatori.py`. Un controllo sull'import sporcato da cio' che gia'
gira non misura l'import. ⚠️ E vale la verifica inversa, che qui ha funzionato:
rimettere la dipendenza su una copia e pretendere il rosso.

## ⚠️ White screen = a component threw during render. READ THE CONSOLE FIRST.

**Cost so far: two wrong fixes and two reverts of innocent code (2026-08-04).**

React unmounts the ENTIRE tree when a render throws with no error boundary
above it. So a bug in a decorative corner widget presents as "the whole app is
blank" — and whatever was on screen just before the blank looks like the
culprit while being unrelated. The actual cause is always named, precisely, in
the browser console.

**The rule: on a blank page, read the console before forming any hypothesis.**
The error gives the component, the hook index, and the exact transition. Both
wrong fixes were plausible readings of the SYMPTOM; one console read gave the
answer in seconds.

The instance that cost the time: `useIsPhone()` in `RunProgressToast` sat next
to the JSX that used it, which put it after three `return null`s. Hidden render
= 7 hooks, visible render = 8, so React threw the moment a scan started. The
toast IS the progress bar, so "the bar appears then everything disappears"
read as a bug in the bar. Fixed in `76bd68a`.

### Now guarded — three layers

1. **`npm run lint:hooks`** (`frontend/eslint.hooks.config.js`) — ONE rule,
   `react-hooks/rules-of-hooks`, gated in CI. The plugin was installed and the
   rule enabled the whole time; it simply never ran where it could stop a
   merge. Verified empirically by re-introducing the bug on a copy.
2. **`ErrorBoundary` is wired** in `Layout.tsx` — around the route outlet
   (keyed by `location.pathname`, because boundaries never reset themselves)
   and around both global toasts with `fallback={null}`. A crash now costs one
   subtree. It existed as dead code before, imported nowhere.
3. **Frontend tests run in CI.** They did not before — the job was `npm ci` +
   `npm run build` only, so 85 tests could go red and merge anyway.

### Two ways a regression test passes while the bug is present (2026-09-08)

Both cost a round-trip in one session, and both LOOK like a passing test.

**`toEqual` on DOM nodes compares STRUCTURE, not identity.** The LogStream
test asserts that a row survives an append — i.e. that its DOM element is the
SAME OBJECT afterwards. Written with `expect(after).toEqual(before)` it passed
cleanly with the bug reintroduced, because a freshly remounted row is
structurally identical to the one it replaced: same tag, same classes, same
text. `toBe` is the assertion; `toEqual` is the trap, and it is the one that
reads more naturally.

**A test can be true of nothing.** `StockFiltersCard`'s a11y test asserts every
numeric filter has an accessible name — but three of the four filter areas are
CLOSED by default, so a bare mount renders almost none of them and the
assertion holds vacuously. It opens every area first AND asserts the count from
below (`toBeGreaterThanOrEqual(9)`), so a change that stops rendering them goes
red instead of quiet. Any "every X has property P" test needs a floor on the
number of X.

The rule already in this file — confirm the test fails with the fix reverted —
is what caught both. It is two commands and it is not optional.

### ⚠️ Node 25's `localStorage` shadows jsdom's, and it is BROKEN (2026-09-10)

The "`--localstorage-file` was provided without a valid path" warning printed
on every vitest run for a while. It was not noise.

Node 25 ships a global `localStorage`, and under vitest it REPLACES jsdom's:
`globalThis.localStorage === window.localStorage` and neither has a callable
`setItem`, `getItem` or `clear`. Reaching for `window.localStorage` instead of
the bare global does not help — measured, they are the same broken object.

**Why that is worse than a missing feature.** Every storage-backed module here
wraps its access in try/catch, correctly, because a private window or a
browser blocking site data really can throw. So the broken object is swallowed
silently, the code takes its "storage unavailable" branch, and a test asserting
that a preference PERSISTS passes without anything ever having been stored.
That is the "a test can be true of nothing" failure recorded twice above, in a
third disguise — and it applies to every localStorage feature in the app:
saved views, column visibility, the sidebar state, the chart timeframe.

`src/test/setup.ts` now installs an in-memory `Storage` on both `globalThis`
and `window`, cleared in the same `afterEach` as the DOM. Storage is global
and outlives a test file otherwise, so a preference written by one test would
be read as a "remembered" value by the next.

Nothing broke when storage started actually working, so no existing test was
depending on the broken behaviour — but none of them could see a regression in
persistence either. Assertions about what SURVIVES a reload are only
meaningful after this setup.

### `React.memo` does nothing when the key is unstable

Worth knowing before reaching for memo on any list. LogStream keyed rows on
`${r.ts}-${i}` where `i` indexes a list that is REVERSED for display, so one
arriving record shifted every index, every key changed, and React was not
re-rendering 500 rows — it was unmounting and rebuilding them. Memo cannot help
there: a changed key is a different element, not a re-render.

Order matters. Stable identity first, then memo. And identity often cannot be
fixed at the render site — `LogRecord` has no id, so the counter had to go in
`usePlatformHealthStream`, which owns the buffer.

The related trap on the OTHER side: memo is pure overhead when a prop is
rebuilt every render. `StockBrowserTable`'s rows key on `s.id` (stable), but
the row calls `rowChange(item)`, which closes over a map that is replaced on
every quote tick — so memo would compare a fresh function against the old one
and skip nothing. Making it pay means giving each row SCALAR props, i.e.
moving the per-row lookup up into the parent, in both layouts.

**CLOSED on 2026-09-08, not deferred. Do not re-open it as a perf task.**
Stating the objective plainly is what settled it: only the rows whose price
moved would re-render instead of all 200, on a cycle that runs every 15 s
(`FAST_MS` in `useLiveQuote.ts`). That is roughly two dropped frames, four
times a minute, and only when it coincides with the user scrolling or clicking.

⚠️ **The "~32 ms" this note used to quote was INFERRED, not measured.** The real
measurement is 63.0 ms for one changed quote against 66.5 ms for all 200 — taken
BEFORE `31f2002` removed the hidden second layout. Halving it assumes removing
half the DOM halves reconciliation, which is plausible and is not a fact. If
anyone re-opens this, measure first.

And memo does not touch the MOUNT cost (297 ms before `31f2002`, about half
that now) — it only affects re-renders. "The screener is slow to open" and "the
screener stutters" look identical on screen and are different problems; this
work addresses only the second.

The one honest reason to do it anyway is legibility: the row reads ~10 values
out of closures, and explicit props would make it testable in isolation. That
is a maintainability argument, and it should be made as one — not sold as
performance.

### The gated lint config now carries TWO rules

`eslint.hooks.config.js` gained `react-hooks/static-components` on 2026-09-08.
Its bar was the file's own: the rule had to be at ZERO first, so a red result
still always means something is broken. It is not stylistic — a component
declared inside another component's body is a new TYPE every render, React
reconciles by type, and the subtree is destroyed and rebuilt. Both offenders
were toggle groups, so the remount was caused by the very click it punished,
and keyboard focus went to `<body>`.

One documented false positive: `const Icon = getSectorIcon(x)` is a LOOKUP into
a module-level map, so the reference is stable, but the rule sees a capitalized
local const used as JSX. There is exactly one such disable, in
`SectorDetailPage`. Do not add more without checking it really is a lookup.

### Writing tests that can actually see this class of bug

A test that renders a component in ONE state cannot detect a hook-order fault.
Render it across the TRANSITION, both directions — see
`RunProgressToast.test.tsx`. React reports the violation via `console.error`
rather than a throw the test can catch, so assert on a spy.

**Always confirm a regression test fails with the fix reverted.** It is cheap:
patch the fix out on a copy, run, restore.

### Local repro of a logged-in browser session (no password anywhere)

Guessing from the outside is what cost the time. This gets a real browser onto
the real app in about a minute:

```bash
# 1. backend (background)
cd backend && ./.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. mint a session cookie with the app's OWN signer and write it to a
#    throwaway page — the token never passes through the chat or a shell echo
cd backend && ./.venv/Scripts/python.exe -c "
import io
from app.core.security import create_session_token
from app.core.config import settings
tok = create_session_token(settings.admin_username)
io.open('../frontend/public/__dev-session.html','w',encoding='utf-8').write(
  \"<script>document.cookie='%s=%s; path=/; SameSite=Lax'</script>\" % (settings.session_cookie_name, tok))"

# 3. vite (proxies /api -> :8000), then visit /__dev-session.html, then /
cd frontend && npm run dev

# 4. ALWAYS delete it afterwards — it contains a valid session token
rm frontend/public/__dev-session.html
```

`frontend/public/` is served at the site root and IS a committed directory —
the file must never be committed. Verify with
`git log --all -- frontend/public/__dev-session.html` (must be empty).

---

## Il riarmo della ricarica arrivava dopo il guasto che doveva evitare (2026-12-28)

Un clic a server giu' spende l'unica ricarica al minuto (`ricaricaDopoRilascio.ts`);
quando il server torna con la versione nuova, il chunk vecchio da' 404 e la pagina
resta su «Errore di rendering». La correzione toglieva la guardia nella PULIZIA
dell'effetto di `ProtectedRoute` che riprova. Test verde, e nell'app vera non serviva:
le pagine sono `lazy()` e l'unico `<Suspense>` che le copre sta in `App.tsx`, SOPRA la
guardia. Il render che monta la pagina si sospende, React non lo conferma, e la pulizia aspetta
l'esito del chunk: gira dopo il `vite:preloadError`, non prima.

- **Un effetto non e' «appena lo stato cambia»: e' «appena il render e' confermato».**
  Con una pagina `lazy()` sotto quel render fra i due passa una richiesta di rete. Cio'
  che deve precedere il montaggio si aggancia alla risposta: qui la cache di React
  Query, che copre anche il ritorno sulla scheda e la rete tornata.
- **Il test guardava la chiave alla fine, e alla fine era giusta anche col difetto.**
  Ora monta il Suspense dove sta nell'app, con una pagina `lazy()` che fallisce, e
  conta le RICARICHE.
- **Ridare un permesso vuol dire ridargli anche il limite.** Riarmata a ogni ritorno del
  server, la ricarica non aveva piu' un tetto: con un chunk mancante e la verifica della
  sessione in errore al primo tentativo, cinque caricamenti in ventidue secondi. Ora
  anche il riarmo vale una volta al minuto.
- L'ha trovato una rilettura con Chromium e due bundle veri (V1, 503, V2). Un giro
  cosi' costa un minuto, e nessun test in jsdom con un `<p>` al posto della pagina
  poteva dirlo.

---

## Stock detail card layout (the one that always tries to break)

The 3-card row (Fundamentals · Valuation · News) uses:
- Grid: `lg:grid-cols-3 gap-3` (default `items-stretch`, NOT `items-start`)
- Each card: `h-full overflow-hidden flex flex-col`
- FundamentalsCard sets the row's natural height (no internal scroll on its
  tables — per user constraint)
- MicroDataCard + NewsCard scroll internally via `flex-1 min-h-0 overflow-y-auto`
- **NewsCard is wrapped in `<div className="relative h-full">` with the Card
  positioned `absolute inset-0`** — so its 25-item content doesn't inflate
  the row. Don't undo this.

---

## Read/unread alert system was removed

`Alert.read_at` still exists in the DB and API for back-compat, but the UI
doesn't surface it anymore (no badges, no filters, no bulk actions). Don't
re-add it without the user explicitly asking. The `archived_at` axis is
still active.

---
