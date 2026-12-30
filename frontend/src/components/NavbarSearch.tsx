import { Building2, History, Search, Star, TrendingUp, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { stocks } from "@/api/stocks";
import type { IndexBreadth, Stock } from "@/api/types";
import { StockLogo } from "@/components/dashboard/StockLogo";
import { Input } from "@/components/ui/input";
import { useMarketSummary } from "@/hooks/useMarketSummary";
import { usePreferiti } from "@/hooks/usePreferiti";
import { useStockSearch } from "@/hooks/useStockSearch";
import { useLiveAssets, type LiveAsset } from "@/hooks/useLiveAssets";
import { getIndexMeta } from "@/lib/indexMeta";
import { formatCompactMoney } from "@/lib/money";
import { getFlagFromTicker, getStockFlagCode } from "@/lib/stockMeta";
import { useIsPhone } from "@/hooks/useMediaQuery";
import { aggiungiRecente, leggiRecenti } from "@/lib/titoliRecenti";
import { cn } from "@/lib/utils";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";
import { Button } from "@/components/ui/button";

// I recenti hanno un proprietario unico, `lib/titoliRecenti.ts` (FA-112): li
// registra la pagina titolo da qualunque parte si arrivi, non solo da qui.

// ── helpers ───────────────────────────────────────────────


// ── flat result row for unified keyboard nav ──────────────
type RowKind = "index" | "stock" | "preferito" | "recent" | "mover";
interface FlatRow {
  kind: RowKind | "mercato";
  // For index navigation
  indexCode?: string;
  // Per uno strumento di mercato (C-55): il simbolo del dettaglio.
  simbolo?: string;
  // For stock/recent/mover navigation
  ticker?: string;
}

// ── component ─────────────────────────────────────────────
export function NavbarSearch() {
  const isPhone = useIsPhone();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [recent, setRecent] = useState<string[]>(() => leggiRecenti());
  const preferitiQ = usePreferiti();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inSospeso = useRef<string | null>(null);

  // Ricerca rapida: a casella vuota non c'e' niente da chiedere.
  const search = useStockSearch({ q: q || undefined, limit: 8 }, { requireText: true });
  // Solo quando la tendina e' aperta o si sta digitando: i suoi tre
  // consumatori (arricchimento per ticker, match sugli indici, top movers)
  // alimentano esclusivamente il menu, e il payload pesa ~284 kB.
  const market = useMarketSummary({ enabled: open || q.trim().length > 0 });

  // Map ticker → change_pct (and market_cap fallback) from market snapshot
  const enrichByTicker = useMemo(() => {
    const m = new Map<string, { change_pct: number; market_cap: number }>();
    for (const leaf of market.data?.treemap ?? []) {
      m.set(leaf.ticker, { change_pct: leaf.change_pct, market_cap: leaf.market_cap });
    }
    return m;
  }, [market.data]);

  // Search response items now wrap each Stock in a {stock, score} envelope.
  // The navbar search doesn't use score data — unwrap to the plain Stock[].
  // Solo i risultati del testo scritto adesso; il ticker identico va in testa.
  const stockItems: Stock[] = useMemo(() => {
    if (q.trim().length === 0 || !search.fresca) return [];
    const esatto = q.trim().toUpperCase();
    return (search.data?.items ?? [])
      .map((it) => it.stock)
      .sort((a, b) => Number(b.ticker === esatto) - Number(a.ticker === esatto));
  }, [q, search.fresca, search.data?.items]);

  // Strumenti di mercato per nome o simbolo (C-55): «oro», «bitcoin», «S&P».
  const mercati = useLiveAssets({ attivo: open && q.trim().length > 0 });
  const mercatoMatches: LiveAsset[] = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length === 0) return [];
    return (mercati.data?.assets ?? []).filter(
      (a) => a.name.toLowerCase().includes(needle) || a.symbol.toLowerCase().includes(needle),
    );
  }, [mercati.data, q]);

  // Index matches: filter by code or name match (case-insensitive)
  const indexMatches: IndexBreadth[] = useMemo(() => {
    if (q.trim().length === 0) return [];
    const needle = q.trim().toLowerCase();
    return (market.data?.by_index ?? []).filter(
      (i) => i.code.toLowerCase().includes(needle) || i.name.toLowerCase().includes(needle),
    );
  }, [market.data, q]);

  // Preferiti in cima allo stato vuoto (FA-112), e i recenti senza i doppioni.
  const preferiti = useMemo(
    () => (q.trim().length > 0 ? [] : (preferitiQ.data ?? []).map((p) => p.ticker)),
    [q, preferitiQ.data],
  );
  const recentiVisibili = useMemo(
    () => recent.filter((t) => !preferiti.includes(t)),
    [recent, preferiti],
  );

  // Top movers (gainers) — empty state
  const topMovers = useMemo(() => {
    if (q.trim().length > 0) return [];
    return (market.data?.movers?.gainers ?? []).slice(0, 5);
  }, [market.data, q]);

  // Build flattened list for keyboard nav. Order matches visual order.
  const flatRows: FlatRow[] = useMemo(() => {
    const rows: FlatRow[] = [];
    if (q.trim().length > 0) {
      for (const a of mercatoMatches) rows.push({ kind: "mercato", simbolo: a.quote_symbol ?? a.symbol });
      for (const i of indexMatches) rows.push({ kind: "index", indexCode: i.code });
      for (const s of stockItems) rows.push({ kind: "stock", ticker: s.ticker });
    } else {
      for (const t of preferiti) rows.push({ kind: "preferito", ticker: t });
      for (const t of recentiVisibili) rows.push({ kind: "recent", ticker: t });
      for (const m of topMovers) rows.push({ kind: "mover", ticker: m.ticker });
    }
    return rows;
  }, [q, mercatoMatches, indexMatches, stockItems, preferiti, recentiVisibili, topMovers]);

  /* Riporta l'evidenziazione in cima quando i risultati cambiano.
   *
   * ⚠️ In render: da effect esiste un fotogramma in cui la riga evidenziata e'
   * l'ennesima di una lista che nel frattempo si e' accorciata — e se in quel
   * momento si preme Invio si apre il titolo sbagliato. Qui non e' un difetto
   * visivo, e' un'azione sbagliata. */
  const [chiaveRisultati, setChiaveRisultati] = useState(`${flatRows.length}|${q}`);
  if (chiaveRisultati !== `${flatRows.length}|${q}`) {
    setChiaveRisultati(`${flatRows.length}|${q}`);
    // Il ticker identico al testo e' quello che Invio apre, anche con mercati
    // e indici sopra di lui.
    const esatto = q.trim().toUpperCase();
    setHighlight(Math.max(0, flatRows.findIndex((r) => r.kind === "stock" && r.ticker === esatto)));
  }

  // Close on outside click (mousedown to beat focus loss)
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!containerRef.current) return;
      if (containerRef.current.contains(e.target as Node)) return;
      inSospeso.current = null;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  // `/` e Ctrl+K (Cmd+K sul Mac) portano alla ricerca (FA-112).
  // ⚠️ Ctrl+K vale anche da dentro un campo: e' una scorciatoia con un
  // modificatore, non un carattere che l'utente sta scrivendo — «/» invece si',
  // ed e' per questo che resta fuori dai campi di testo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inCampo = document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA";
      const ctrlK = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k";
      if (ctrlK || (e.key === "/" && !inCampo)) {
        e.preventDefault();
        setRecent(leggiRecenti());
        inputRef.current?.focus();
        inputRef.current?.select();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const goToTicker = (ticker: string) => {
    inSospeso.current = null;
    aggiungiRecente(ticker);
    setRecent(leggiRecenti());
    setOpen(false);
    setQ("");
    navigate(`/stocks/${encodeURIComponent(ticker)}`);
  };

  const goToIndex = (code: string) => {
    inSospeso.current = null;
    setOpen(false);
    setQ("");
    navigate(`/stocks?index=${encodeURIComponent(code)}`);
  };

  const goToMercato = (simbolo: string) => {
    inSospeso.current = null;
    setOpen(false);
    setQ("");
    navigate(`/markets/${encodeURIComponent(simbolo)}`);
  };

  const navigateRow = (row: FlatRow) => {
    if (row.kind === "mercato" && row.simbolo) goToMercato(row.simbolo);
    else if (row.kind === "index" && row.indexCode) goToIndex(row.indexCode);
    else if (row.ticker) goToTicker(row.ticker);
  };

  // Invio premuto prima della risposta: si chiedono i risultati di QUEL testo e
  // si apre quando arrivano. Cambiare testo, Esc o chiudere la tendina lo
  // annulla. Il ticker identico vince, poi la prima riga.
  const apriQuandoArriva = async (testo: string) => {
    inSospeso.current = testo;
    const trovati = await stocks.search({ q: testo, limit: 8 }).catch(() => null);
    if (inSospeso.current !== testo) return;
    inSospeso.current = null;
    // La ricerca e' fallita: la tendina lo dice, non si apre niente.
    if (!trovati) return;
    const esatto = testo.trim().toUpperCase();
    const tickers = trovati.items.map((it) => it.stock.ticker);
    const primo = flatRows.find((r) => r.kind !== "stock");
    if (tickers.includes(esatto)) goToTicker(esatto);
    else if (primo) navigateRow(primo);
    else if (tickers.length > 0) goToTicker(tickers[0]);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && e.key !== "Escape") setOpen(true);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      inSospeso.current = null; // si sta scegliendo a mano
      setHighlight((h) => Math.min(h + 1, Math.max(0, flatRows.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter" && q.trim().length > 0 && !search.fresca && highlight === 0) {
      e.preventDefault();
      void apriQuandoArriva(q);
    } else if (e.key === "Enter" && flatRows[highlight]) {
      e.preventDefault();
      navigateRow(flatRows[highlight]);
    } else if (e.key === "Escape") {
      inSospeso.current = null;
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  // Index of the current row in the flat list, for highlight matching
  const highlightedIdx = highlight;
  let cursor = 0;
  const isHighlighted = (n: number) => n === highlightedIdx;

  // ── render helpers ──────────────────────────────────────
  function IndexRow({ i, idx }: { i: IndexBreadth; idx: number }) {
    const meta = getIndexMeta(i.code);
    const change = i.avg_change_pct;
    const changeColor =
      change == null ? "text-muted-foreground" :
      change > 0 ? TESTO_SU :
      change < 0 ? TESTO_GIU : "";
    return (
      <button
        type="button"
        id={`navbar-search-option-${idx}`}
        role="option"
        aria-selected={isHighlighted(idx)}
        onClick={() => goToIndex(i.code)}
        onMouseEnter={() => setHighlight(idx)}
        className={cn(
          "w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors",
          isHighlighted(idx) ? "bg-accent" : "hover:bg-accent/50",
        )}
      >
        {meta.countryCode && (
          <img
            src={`/flags/${meta.countryCode}.svg`}
            alt={meta.country}
            width={24} height={16}
            style={{ width: "24px", height: "16px", objectFit: "cover" }}
            className="rounded shadow-sm shrink-0"
          />
        )}
        <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5">
            <span className="text-sm font-bold tabular-nums">{i.code}</span>
            <span className="text-xs text-muted-foreground truncate">{meta.fullName}</span>
          </div>
          <div className="text-[0.7059rem] text-muted-foreground">
            {i.n} stock · {i.pct_above_ema200 != null ? `${i.pct_above_ema200.toFixed(0)}% > EMA200` : "—"}
          </div>
        </div>
        {change != null && (
          <span className={cn("text-sm tabular-nums font-semibold shrink-0", changeColor)}>
            {change >= 0 ? "+" : ""}{change.toFixed(2)}%
          </span>
        )}
      </button>
    );
  }

  function StockRow({ s, idx }: { s: Stock; idx: number }) {
    const flag = getStockFlagCode(s.country, s.ticker);
    const enriched = enrichByTicker.get(s.ticker);
    const change = enriched?.change_pct;
    const mc = s.market_cap ?? enriched?.market_cap ?? null;
    const changeColor =
      change == null ? "text-muted-foreground" :
      change > 0 ? TESTO_SU :
      change < 0 ? TESTO_GIU : "";
    return (
      <button
        type="button"
        id={`navbar-search-option-${idx}`}
        role="option"
        aria-selected={isHighlighted(idx)}
        onClick={() => goToTicker(s.ticker)}
        onMouseEnter={() => setHighlight(idx)}
        className={cn(
          "w-full flex items-center gap-3 px-3 py-3 text-left transition-colors",
          isHighlighted(idx) ? "bg-accent" : "hover:bg-accent/50",
        )}
      >
        <StockLogo ticker={s.ticker} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-bold text-sm tabular-nums">{s.ticker}</span>
            {flag && (
              <img
                src={`/flags/${flag}.svg`}
                alt={s.country ?? ""}
                width={16} height={11}
                style={{ width: "16px", height: "11px", objectFit: "cover" }}
                className="rounded-[1px] shadow-sm shrink-0"
              />
            )}
            <span className="text-[0.6765rem] text-muted-foreground bg-muted/60 dark:bg-muted/40 px-1.5 py-0.5 rounded">
              {s.exchange}
            </span>
            {s.sector && (
              <span className="text-[0.6765rem] text-muted-foreground bg-muted/60 dark:bg-muted/40 px-1.5 py-0.5 rounded truncate max-w-[140px]">
                {s.sector}
              </span>
            )}
          </div>
          <div className="text-xs text-muted-foreground truncate mt-0.5">{s.name}</div>
          {mc != null && (
            <div className="text-[0.6765rem] text-muted-foreground mt-0.5">
              Mkt cap <strong className="text-muted-foreground tabular-nums">{formatCompactMoney(mc, s.currency)}</strong>
            </div>
          )}
        </div>
        {change != null && (
          <div className="text-right shrink-0">
            <div className={cn("text-base font-bold tabular-nums", changeColor)}>
              {change >= 0 ? "+" : ""}{change.toFixed(2)}%
            </div>
            <div className="text-[0.6765rem] text-muted-foreground">oggi</div>
          </div>
        )}
      </button>
    );
  }

  function CompactRow({ ticker, idx, kind }: { ticker: string; idx: number; kind: RowKind }) {
    const enriched = enrichByTicker.get(ticker);
    const change = enriched?.change_pct;
    const changeColor =
      change == null ? "text-muted-foreground" :
      change > 0 ? TESTO_SU :
      change < 0 ? TESTO_GIU : "";
    const Icon = kind === "preferito" ? Star : kind === "recent" ? History : TrendingUp;
    // Recent + top-movers don't carry a Stock object (only the ticker
    // string), so country comes from the ticker suffix. Bare tickers
    // default to "us" — see `getFlagFromTicker` docstring.
    const flag = getFlagFromTicker(ticker);
    return (
      <button
        type="button"
        id={`navbar-search-option-${idx}`}
        role="option"
        aria-selected={isHighlighted(idx)}
        onClick={() => goToTicker(ticker)}
        onMouseEnter={() => setHighlight(idx)}
        className={cn(
          "w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors",
          isHighlighted(idx) ? "bg-accent" : "hover:bg-accent/50",
        )}
      >
        <Icon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        <StockLogo ticker={ticker} size="sm" />
        <span className="font-bold text-sm tabular-nums">{ticker}</span>
        {flag && (
          <img
            src={`/flags/${flag}.svg`}
            alt={flag}
            width={16}
            height={11}
            style={{ width: "16px", height: "11px", objectFit: "cover" }}
            className="rounded-[1px] shadow-sm shrink-0"
            aria-hidden
          />
        )}
        {change != null && (
          <span className={cn("ml-auto text-sm tabular-nums font-semibold", changeColor)}>
            {change >= 0 ? "+" : ""}{change.toFixed(2)}%
          </span>
        )}
      </button>
    );
  }

  // ── render ──────────────────────────────────────────────
  const totalResults = stockItems.length + indexMatches.length + mercatoMatches.length;
  const totalEmpty = preferiti.length + recentiVisibili.length + topMovers.length;

  return (
    <div ref={containerRef} className="relative w-full max-w-2xl">
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground pointer-events-none" />
        <Input
          ref={inputRef}
          value={q}
          onChange={(e) => { inSospeso.current = null; setQ(e.target.value); setOpen(true); }}
          onFocus={() => { setRecent(leggiRecenti()); setOpen(true); }}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={open}
          aria-controls="navbar-search-results"
          aria-autocomplete="list"
          aria-activedescendant={
            open && flatRows[highlight]
              ? `navbar-search-option-${highlight}`
              : undefined
          }
          // The long form is cut mid-word at 375px, and the keyboard hint
          // is nonsense on a device with no keyboard. CSS cannot shorten a
          // placeholder — only the string itself can.
          placeholder={
            isPhone ? "Cerca…" : "Cerca stock, indici, settori… (/ o Ctrl+K)"
          }
          className="pl-11 pr-10 h-12 text-base"
        />
        {q && (
          <button
            type="button"
            onClick={() => { inSospeso.current = null; setQ(""); setOpen(false); inputRef.current?.focus(); }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-accent"
            title="Pulisci"
            aria-label="Cancella la ricerca"
          >
            <X className="h-4 w-4 text-muted-foreground" />
          </button>
        )}
      </div>

      {open && (
        <div id="navbar-search-results" role="listbox" aria-label="Risultati ricerca" className="absolute left-0 right-0 top-full mt-2 z-50 rounded-lg border bg-popover shadow-2xl overflow-hidden">
          {/* Loading state */}
          {q.trim().length > 0 && !search.fresca && !search.isError && (
            <div className="px-4 py-3 text-sm text-muted-foreground">Ricerca in corso…</div>
          )}

          {/* Search-with-results state */}
          {/* Indici e mercati rispondono subito; «nessun risultato» si dice solo
              a risposta arrivata. */}
          {q.trim().length > 0 && (search.fresca || search.isError || totalResults > 0) && (
            <div className="max-h-[600px] overflow-y-auto">
              {search.isError ? (
                <div className="px-4 py-6 text-sm text-center" role="alert">
                  <p className={TESTO_GIU}>Ricerca non disponibile.</p>
                  <Button
                    type="button"
                    variant="testo" size="testo" className="mt-2"
                    onClick={() => void search.refetch()}
                  >
                    Riprova
                  </Button>
                </div>
              ) : totalResults === 0 ? (
                <div className="px-4 py-6 text-sm text-muted-foreground text-center">
                  Nessun risultato per "<strong className="text-foreground">{q}</strong>"
                </div>
              ) : (
                <>
                  {/* Mercati (C-55): indici, materie prime, cripto con la loro pagina. */}
                  {mercatoMatches.length > 0 && (
                    <div>
                      <div className="px-4 py-1.5 bg-muted/40 text-[0.6765rem] uppercase tracking-wider font-bold text-muted-foreground border-b">
                        Mercati ({mercatoMatches.length})
                      </div>
                      {mercatoMatches.map((a) => {
                        const idx = cursor++;
                        const simbolo = a.quote_symbol ?? a.symbol;
                        return (
                          <button
                            key={a.symbol}
                            type="button"
                            id={`navbar-search-option-${idx}`}
                            role="option"
                            aria-selected={isHighlighted(idx)}
                            onClick={() => goToMercato(simbolo)}
                            onMouseEnter={() => setHighlight(idx)}
                            className={cn(
                              "w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors",
                              isHighlighted(idx) ? "bg-accent" : "hover:bg-accent/50",
                            )}
                          >
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{a.name}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">{a.symbol}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Indices section — le intestazioni senza emoji (C-69):
                      il resto dell'app usa lucide, e gli assistivi le leggono
                      per intero. */}
                  {indexMatches.length > 0 && (
                    <div>
                      <div className="px-4 py-1.5 bg-muted/40 text-[0.6765rem] uppercase tracking-wider font-bold text-muted-foreground border-b">
                        Indici dello screener ({indexMatches.length})
                      </div>
                      {indexMatches.map((i) => {
                        const idx = cursor++;
                        return <IndexRow key={i.code} i={i} idx={idx} />;
                      })}
                    </div>
                  )}

                  {/* Stocks section */}
                  {stockItems.length > 0 && (
                    <div>
                      <div className="px-4 py-1.5 bg-muted/40 text-[0.6765rem] uppercase tracking-wider font-bold text-muted-foreground border-b">
                        Titoli ({stockItems.length})
                      </div>
                      {stockItems.map((s) => {
                        const idx = cursor++;
                        return <StockRow key={s.id} s={s} idx={idx} />;
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Empty input state: Recent + Top movers */}
          {q.trim().length === 0 && (
            <div className="max-h-[600px] overflow-y-auto">
              {totalEmpty === 0 ? (
                <div className="px-4 py-6 text-sm text-muted-foreground text-center">
                  Inizia a digitare per cercare stock, indici o settori
                </div>
              ) : (
                <>
                  {preferiti.length > 0 && (
                    <div>
                      <div className="px-4 py-1.5 bg-muted/40 text-[0.6765rem] uppercase tracking-wider font-bold text-muted-foreground border-b">
                        ★ Preferiti ({preferiti.length})
                      </div>
                      {preferiti.map((t) => {
                        const idx = cursor++;
                        return <CompactRow key={`p-${t}`} ticker={t} idx={idx} kind="preferito" />;
                      })}
                    </div>
                  )}
                  {recentiVisibili.length > 0 && (
                    <div>
                      <div className="px-4 py-1.5 bg-muted/40 text-[0.6765rem] uppercase tracking-wider font-bold text-muted-foreground border-b">
                        🕓 Visti di recente ({recentiVisibili.length})
                      </div>
                      {recentiVisibili.map((t) => {
                        const idx = cursor++;
                        return <CompactRow key={`r-${t}`} ticker={t} idx={idx} kind="recent" />;
                      })}
                    </div>
                  )}
                  {topMovers.length > 0 && (
                    <div>
                      <div className="px-4 py-1.5 bg-muted/40 text-[0.6765rem] uppercase tracking-wider font-bold text-muted-foreground border-b">
                        🚀 Top movers oggi ({topMovers.length})
                      </div>
                      {topMovers.map((m) => {
                        const idx = cursor++;
                        return <CompactRow key={`m-${m.ticker}`} ticker={m.ticker} idx={idx} kind="mover" />;
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="border-t px-4 py-1.5 text-[0.6765rem] text-muted-foreground bg-muted/30 flex items-center justify-between">
            <span>
              {q.trim().length > 0
                ? `${stockItems.length} stock${stockItems.length === 1 ? "" : "s"} + ${indexMatches.length} indic${indexMatches.length === 1 ? "e" : "i"}`
                : "Suggerimenti"}
            </span>
            <span>
              <kbd className="px-1 py-0.5 bg-background rounded border text-[0.6471rem]">↑↓</kbd>
              <kbd className="ml-1 px-1 py-0.5 bg-background rounded border text-[0.6471rem]">↵</kbd>
              <kbd className="ml-1 px-1 py-0.5 bg-background rounded border text-[0.6471rem]">esc</kbd>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
