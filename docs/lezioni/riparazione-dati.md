# Lezioni — Riparazione dati: storia completa

> **Storia, non regole operative.** Qui sono spostate parola per parola le
> sezioni che il `CLAUDE.md` della radice conteneva fino al 2026-12-21, prima
> della divisione per area. Il file **non si carica in automatico**.
> Le regole condensate stanno in: backend/app/scripts/CLAUDE.md (e backend/CLAUDE.md per le letture del catalogo); rimandano qui per titolo
> di sezione. Si legge quando serve il perche' per intero: misure, incidenti,
> controprove. **Dove questa storia e un file condensato divergono, vale il file
> condensato**: i dati superati sono corretti la', non qui.
> Mappa sezione per sezione: `docs/lezioni/MAPPA.md`.

---

## Universe pruned 1494 → 1000 (2026-06-18)

The stock universe was trimmed to **1000** to cut recurring fetch/scan load
(per-stock cost is ~O(#stocks); the universe was over-broad for the user's
needs). Method:

- **Kept (mandatory):** all 811 index members (`stock_indices`), the eToro
  hand-picks, and any `price_alerts` name.
- **Trimmable pool:** the 655 non-index-but-already-alerted names. Ranked by a
  **liquidity-weighted composite** = 0.55·(avg-30-bar dollar turnover, FX→USD)
  + 0.30·(engine = avg of `stock_scores.composite` + `technical_scores.composite`)
  + 0.15·(data-completeness: market_cap/sector/industry/country/fundamentals-cache).
  Kept the top 161, **cut the bottom 494**.
- **Cascade-deleted** across `ohlcv_daily` (~1.08M rows), `alerts`,
  `signal_outcomes`, `stock_scores`, `technical_scores`, `score_history`,
  `fetch_cache` (by ticker, with a dual-listing collision guard),
  `institutional_holdings`. `VACUUM` reclaimed ~155 MB (DB 496 → 341 MB).
- **Pre-prune backup:** `backend/data/app.db.pre-prune-2026-06-18.bak` (full
  496 MB snapshot — delete once you're confident the prune is good).
- Composite percentiles / breadth recompute on the next scan; nothing else
  needed. To prune again, the approach is reproducible from this note.

### Dot-ticker fix + Berkshire dedup → 999 (2026-06-19)

Three index members had **no OHLCV** because their `ticker` (used directly as
the yfinance download symbol) was in dot format yfinance rejects. Renamed to the
correct symbols and 10y-backfilled: **BRK.B→BRK-B, BF.B→BF-B, BT.A→BT-A.L**
(LSE needs the `.L` suffix + dash). The BRK rename revealed Berkshire was
**double-listed** — a working `BRK-B` already existed on NYSE (id 8, the correct
exchange, with alert history). Consolidated onto id 8 (moved its S&P 500
membership over, deleted the redundant NASDAQ dup). So the universe is now
**999 unique** stocks (the 1000th was the Berkshire duplicate), all with OHLCV.
Breadth `stocks_with_data` shows ~996 because 3 recent NASDAQ listings (PURR/Q/
LBRX) have <200 bars — `has_full_data` needs ≥200 for a meaningful EMA200; this
small gap is normal, not a bug.

---

## Unrepaired splits inside the stored history (tooling EXISTS — 2026-09)

`ohlcv_service._check_price_basis` compares the incoming overlap bar against the
stored one, so it only ever sees a discontinuity at the EDGE of a fetch window.
A break already INSIDE the stored history is invisible to it by construction:
from the next day on, stored and incoming are both on the new basis, the ratio
is 1.0, and it reports "basis OK" forever. It was added 2026-07-04, so every
split spliced before that date went unrepaired.

The damage was not cosmetic — measured on the live catalogue 2026-09-01:

    TIT.MI  reverse 1:10, 15 May  ->  rel_strength 100.0, the HIGHEST in the
                                      whole universe, posture "Forte"
    KLAC    10:1, 18 May          ->  rel_strength 0.1
    CRWD    4:1, 29 Jun           ->  rel_strength 0.3
    SOXS    20:1, 26 May          ->  rel_strength 0.0

Three real companies at the bottom of the technical ranking and one artifact at
the very top. It contaminates breadth, ATR, the 52-week range, the Tecnico lens
and every detector whose lookback crosses the date.

**Built, do not rebuild:** `ohlcv_service.find_basis_breaks` (detector) and
`app.scripts.repair_price_basis` (report + repair, read-only by default,
`--ticker` to scope).

### The detector is deliberately blind to 2:1 splits

Calibrated by sweeping min-ratio x tolerance against real data: `min=3.0`,
`tol=0.08` gives 14 hits, zero of them the COVID crash, and 5/5 known real
splits. A first attempt started the ratio list at 1.5 and returned **239 false
positives**, dozens dated 9-18 March 2020 — any ~30% single-day fall matches a
1.5 ratio. The volume discriminator (`(ratio < 1) != (vol_ratio > 1)`) is what
separates a split from a crash: a split conserves dollar volume, a crash does
not. **A 2:1 split is therefore NOT detected. That is the accepted cost.**

⚠️ **The floor is 3 x (1 - tol) = 2.76, not 3.0** (2026-12-03). Until then the
3.0 floor was checked BEFORE the tolerance, so a 3:1 on a day that moved
against the split was thrown away: SOXX sat a month with three bars on the
pre-split basis (x2.886 in, x1/3.41 out — the second 14% off, from a real −12%
day), and the detector said "nessuna discontinuita'". Measured on the
catalogue after the change: 3 hits -> 5, none lost; the two new ones (CAPR
2026-07-27, CMPX 2026-04-27, both x0.356 on biotech news) are labelled REAL MOVE
by `_source_verdict`. Repaired by overwriting just the three bars with the
fresh download, which agreed with the other 2,509 shared bars (close within 0.5%); backup in
`backend/data/basis-repair-backups/SOXX_pre_2026-12-03.csv`.

⚠️ `_source_verdict` calls CAPR 2026-11-23 (x0.253) "dati sbagliati, indaga"
because turnover was only x2.4 its six-month median. It is real: an FDA
rejection, no declared split, no reversion. Thin turnover on a crash is the
known limit of that heuristic, not a defect to repair.

### Two repair modes, and picking the wrong one destroys data

- `--apply` wipes the series and re-downloads it. Correct ONLY when a fresh
  download is clean, i.e. our stored copy drifted from a healthy source.
- `--truncate` drops every bar BEFORE the break. For when the source itself
  reproduces the break.

**Check which case you are in before running either.** Download the ticker
fresh and re-run the detector on it. SOXS (2026-09-02) is the worked example:
one break at 2026-05-26 that a fresh 10y download reproduces to the cent, so
`--apply` would have destroyed 2,514 bars and rebuilt them identically broken.

And do not "just rescale by the ratio". yfinance DECLARES SOXS splits on
2026-03-05 (1:20) and 2026-07-15 (1:10) — both correctly adjusted, no
discontinuity on either date — so the May break matches no declared corporate
action and the `20:1` the detector prints is a pattern match, not a fact. A
ratio you inferred, applied to ten years of prices, looks perfectly healthy and
is silently wrong if the truth is 18 or 25. (The residual is real, too:
1159.50/20 = 57.98 against an actual 62.90 is a genuine +8.5% day for a 3x
leveraged ETF, so the arithmetic cannot be checked against itself.)

Truncating invents nothing, and a ticker left under 200 bars simply fails
`has_full_data` — which already keeps it out of EMA200 signals and breadth —
then self-heals as real bars accrue.

### Run the scan against PROD, not the dev DB (2026-09-03)

The local `backend/data/app.db` showed exactly ONE break (SOXS). Production had
**seven, across six tickers**. The dev copy is not a sample of production — it
is a different, staler dataset. Always run the read-only pass in the pod:

    kubectl exec -n finance-alert finance-alert-finance-alert-0 --         python -m app.scripts.repair_price_basis

Triage that worked, and it is mechanical: download each ticker fresh and re-run
the detector on the DOWNLOAD. Fresh clean -> `--apply`. Fresh reproduces the
break -> `--truncate`, or leave it. Result on 2026-09-03:

    DD      fresh clean (declares a 1:3 on 2026-06-24)  -> --apply,    2512 bars
    FCIT.L  fresh clean (declares a 4:1 on 2026-05-11)  -> --apply,    2525 bars
    ARWR    fresh reproduces, no declared split          -> --truncate,  -129
    KDP     fresh reproduces, no declared split          -> --truncate,  -548
    SOXS    fresh reproduces, no declared split          -> --truncate, -2444

Six down to two. Always back the rows up first — `\copy (...) TO STDOUT` piped
to a local file; the pg pod's filesystem is read-only, so a server-side path
fails.

### INDV: RESOLVED — 1,765 bars that were never traded (2026-09-08)

The note here read: two opposite breaks close together are a data defect in the
window between them, wanting a bar-level repair that does not exist yet. The
first half is right. The second was wrong about the SIZE, and building the
repair is what showed it.

    2016-2023   1,911 bars   36-89% with o==h==l==c   14-52% at zero volume
    2024-2026     672 bars              0%                       0%

Indivior moved its primary listing to Nasdaq. Everything before is a thin
secondary line where the price was CARRIED rather than observed, and the
November 2022 pair is that line's most visible artifact, not the defect.
Deleting three days would have left 1,908 bars of the same provenance.

Truncated at 2023-06-02, the start of the trailing run with no untraded bars:
-1,765 rows, 818 left (above the 200 `has_full_data` floor). Both detectors
now report INDV clean. Backup:
`backend/data/basis-repair-backups/INDV_pre_2023-06-02.csv`.

**The general rule this leaves behind: bar COUNT is the wrong objective.**
Dropping INDV's untraded bars costs 562 and truncating costs 1,765 — the
cheaper option loses three times fewer bars and leaves 1,203 of them 61% flat.
What matters is whether what remains is a coherent record.

`assess_bar_quality` + `app.scripts.repair_bar_quality` (read-only by default,
`--drop-untraded` for scattered damage, `--truncate-to-clean` for a bad
prefix). The marker is zero VOLUME, never a flat bar: a real illiquid session
can print o==h==l==c honestly, and 524 of INDV's flat bars carry genuine
volume.

### The catalogue-wide sweep: 13 done, 254 deliberately left (2026-09-08)

The scan `repair_bar_quality` made possible found **267 tickers holding 9,216
untraded bars** — a quarter of the universe, invisible until then because
`find_basis_breaks` only fires on ~3x jumps and a carried-over price rarely
makes one.

**The 13 that look like INDV are done.** Their prefix is a different DATA
REGIME, not scattered damage, and the plausibility check run before applying
is what confirms the tool was not guessing: the cut dates land on real
corporate events. AMCR 2019-06-11 is its NYSE listing after the Bemis merger;
SW 2024-07-08 is the birth of Smurfit Westrock; FER 2024-05-03 is Ferrovial
moving its primary listing; DKNG, ASTS and HIMS cut at the end of their SPAC
shells' histories. 8,132 rows, every count matching both the tool's prediction
and the CSV exported before the delete. All keep 200+ bars (SW is shortest at
544). Backups in `backend/data/basis-repair-backups/`.

**The remaining 254, holding 4,151 bars, are NOT a defect to repair.** They are
LOCAL MARKET HOLIDAYS that yfinance fills with a carried price, and the
evidence is that DB1.DE and MUV2.DE have an IDENTICAL date list — 60 bars each,
including 3 October, German Unity Day. Two different stocks sharing exact dates
means it is the Frankfurt calendar, not the stocks. BMPS.MI clusters on the
Milan year-end. The worst offenders are almost all non-US lines (.MI, .HK, .DE)
for the same reason: yfinance's calendar follows the NYSE.

Dropping them is defensible — a day with no market should not be a bar — but
the median ticker loses 0.65% of its series and 91 of the 254 have exactly ONE
bad bar. **Deliberately not applied.** Reach for `--drop-untraded` when
something downstream actually misreads a carried price, not as housekeeping.

### EYPT: RESOLVED — there was never anything to repair (2026-09-08)

It waited a month for Yahoo to apply a late split adjustment. Yahoo never did,
because there was no split.

**The decisive test, and it is not the one the triage above prescribes.**
yfinance applies declared splits to the price series *even with*
`auto_adjust=False`. Verified on EYPT's own declared 1:10 of 2020-12-09, where
the series is continuous across the date (x0.871 — ordinary daily noise) while
2026-08-17 shows x0.330. It follows that **a break which SURVIVES a fresh
download cannot be an unadjusted split**: if it were, the source would already
have absorbed it.

**The second discriminator is the MONEY, not the shares.** A split divides the
same turnover into more shares, so dollar volume on the day is ordinary. EYPT
traded $254M against a $20.7M median over the prior six months — sixteen times
normal, with +12% / +15% / -14% daily swings after it. That is a biotech news
event, and the stored history is CORRECT. Truncating would have destroyed 2,501
good bars to fix a defect that does not exist.

`find_basis_breaks` cannot make this call: it sees SHARE volume, where a split
and a panic both go up. Turnover separates them.

**Both checks are now in `repair_price_basis` and print on every read-only
run** — `_source_verdict`, one download per flagged break, `--no-source-check`
to skip. It reproduces the hand triage recorded above (DD/FCIT.L "fresh clean
-> --apply"; ARWR/KDP/INDV "source reproduces"). Three lessons are baked into
it, each from a wrong first version:

1. **Magnitude gates the verdict.** SOXS shows x0.054 with elevated turnover,
   and the first version called it a real move. A 3x leveraged ETF that resets
   daily cannot fall 94.6% in a session — it would need -31.5% on the
   underlying. Below `_MIN_REAL_RATIO` (0.20) no automatic verdict is issued at
   all. -67% happens; -95% does not.
2. **The turnover baseline must be the sedute BEFORE the break, not the whole
   history.** Against a 10-year median EYPT reads x186 and SOXS x19.2; against
   the prior six months, x15.9 and **x1.6**. That reclassified SOXS from a
   wrong "real move" to "investigate" — the baseline was not cosmetic.
3. **Only the network call is caught.** The first version wrapped the
   arithmetic too, and reported a `TypeError` in its own code as "source
   unreachable". The bug: the break date is a `date` from Postgres and a
   **string** from SQLite, so it was invisible in production and only broke on
   the dev DB — the reverse of the usual trap. `_as_date` normalises it.

INDV is unchanged by this and its verdict stands: two opposite breaks three
sessions apart, x0.0 turnover on the first. Not a split, not a price move —
corrupt bars, wanting a bar-level repair that does not exist.

### ⚠️ Ogni rebase lascia gli ALERT sulla base vecchia (FA-069, 2026-09-15)

Tutto sopra ripara la SERIE. `alerts.trigger_price` resta dov'era, quindi dopo
un rebase l'alert prezza l'ingresso su una base che il suo stesso grafico non
usa piu'. Misurato: **39 alert su 8 titoli, 11 visibili — e 20 li ha lasciati il
rebase AUTOMATICO del fetch**, non questo script: APH e MNST a x2.000 (i 2:1 che
`find_basis_breaks` per scelta non vede), AVB a 2.793.

`ohlcv_service.find_alerts_off_basis` li trova, `repair_price_basis` li stampa a
OGNI corsa — anche con «nessuna discontinuita'», che e' esattamente il caso dopo
una riparazione — e `_rebase_full_history` avverte nel log quanti ne lascia.
Due scelte che sembrano dettagli:

- **La finestra, non la barra del segnale.** Il trigger e' l'ultima chiusura che
  lo scan aveva: una rilevazione tardiva dopo un movimento vero (MRNA, x2.29
  sulla barra del segnale) combacia al centesimo con una chiusura successiva.
- **La banda e' quella dell'ingest** (`_BASIS_RATIO_*`), non un numero nuovo.
  Sopra il 25% di scarto ogni alert e' anche sopra il 50%; fra l'1 e il 22%
  stanno chiusure di Hong Kong assestate e scorpori (FDX x1.22).

**Non si correggono.** Lo snapshot porta livelli propri sulla stessa base
vecchia, che il playbook legge insieme al trigger; il fattore sarebbe NOSTRO
(la lezione SOXS); e gli esiti si riallineano alla serie riparata dal job
settimanale `riallinea_esiti` (FA-164). ⚠️ Fino al 2026-11-14 questa riga
diceva «gli esiti sono gia' giusti», vero solo per quelli maturati DOPO la
riparazione: un esito si fissava una volta e non si ricalcolava piu'.

## Catalog ticker rows — duplicates RESOLVED (2026-05)

**Historical note:** 59 tickers (AAPL, AMZN, UCG.MI, etc.) used to have **two
rows** in the `stocks` table because two ingestion paths inserted the same
logical ticker. **These duplicates have since been deduped** — as of 2026-05
the live DB has 1049 stock rows / 1049 distinct `(ticker, exchange)` groups
(verified read-only), and a `UniqueConstraint("ticker", "exchange")` on the
table now prevents the problem from recurring.

The defensive read-path pattern below is no longer strictly necessary, but it
remains **harmless and recommended** as belt-and-suspenders — keep using it on
read paths so a future ingestion bug can't resurface `MultipleResultsFound`:

```python
# WRONG — would raise MultipleResultsFound if a dup ever sneaks back in
stock = db.execute(select(Stock).where(Stock.ticker == ticker)).scalar_one_or_none()

# RIGHT — picks any matching row, all equivalent for read-only paths
stock = db.execute(
    select(Stock).where(Stock.ticker == ticker).limit(1)
).scalars().first()
```

A defensive, idempotent dedup migration (`128c69e4701a_dedup_stock_rows`,
no-op on the current clean DB) was authored on branch
`worktree-agent-a75ca023d8660c670` but **not merged** — it's redundant with the
unique constraint. Resurrect that branch only if duplicates ever reappear.

---
