/** Shared OHLC legend for candlestick charts (stocks AND market assets —
 *  indices, commodities, crypto, FX). Extracted from PriceChart so
 *  MarketChart renders the IDENTICAL fixed top-left legend: latest bar by
 *  default, hovered bar while the crosshair is over a candle — the classic
 *  TradingView corner legend that never occludes the candles. */
import { currencySymbol } from "@/lib/money";

import { cn } from "@/lib/utils";
import { fmtPrice, fmtVolume } from "@/lib/ohlcLegend";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";

/** Minimal bar shape the legend needs. `volume` is null for assets whose
 *  source has no volume (FX, some indices) — the Vol cell is hidden then. */
export interface LegendBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number | null;
}

export interface LegendDatum {
  date: string;    // formatted "DD/MM/YY HH:MM" or "DD/MM/YY"
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  // Bar-over-bar variation: this bar's close vs the PREVIOUS bar's close
  // (the canonical D/D return on daily bars, period-over-period intraday).
  changePct: number | null;
  // True when the bar closed at-or-above its OWN open (green body). Drives
  // the close-cell color; independent from changePct (a bar can gap up and
  // fade — red body — yet still close above the previous close).
  isUp: boolean;
}

const upTone = TESTO_SU;
const downTone = TESTO_GIU;

/** Fixed top-left OHLCV legend. Render inside a `relative` chart container.
 *  Two lines: O/H/L/C on top, Vol + Δ% below (no date — it's on the time
 *  axis under the cursor). `pointer-events-none` so it never steals the
 *  crosshair. */
/** Il valore di una media alla stessa barra della legenda (FA-175, A-53). */
export interface ValoreMedia {
  nome: string;
  colore: string;
  valore: number;
}

export function OhlcLegend({
  legend,
  inline = false,
  currency = null,
  medie = [],
  riga = false,
}: {
  legend: LegendDatum | null;
  /** Le medie accese, alla barra della legenda. Stavano come cartellini sulla
   *  scala dei prezzi: con quattro medie e Bollinger erano sei-sette
   *  etichette ammassate in 25 dollari, e non si leggeva quale fosse quale. */
  medie?: ValoreMedia[];
  /** When true, drop the self-positioning so a parent can stack the legend
   *  with sibling overlays (e.g. the signal hover panel). Default keeps the
   *  standalone absolute top-left placement used by MarketChart. */
  inline?: boolean;
  /** In riga propria SOPRA il grafico, senza riquadro (FA-227): sovrapposta
   *  copriva le ultime candele e la scala dei prezzi. Sotto `sm` le medie non
   *  ci sono: la scheda le mostra col mirino (`MedieLegenda`). */
  riga?: boolean;
  /** Listing currency of the series. Stated ONCE at the head of the row
   *  rather than repeated on O, H, L and C: four symbols in a four-value
   *  monospace row is noise, and the unit belongs to the whole legend.
   *
   *  Null is the correct value for market assets — an index level and an FX
   *  cross are not denominated in anything — and renders nothing at all. */
  currency?: string | null;
}) {
  const unit = currencySymbol(currency);
  if (!legend) return null;
  return (
    <div
      data-testid="legenda-ohlc"
      className={cn(
        "font-mono tabular-nums leading-snug",
        riga
          ? "flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-xs max-sm:text-[0.7059rem]"
          // Compact below sm: this box floats OVER the chart.
          : "rounded-md border bg-card/85 backdrop-blur-sm shadow-sm px-2 py-1 text-[0.7059rem] sm:px-3 sm:py-1.5 sm:text-sm",
        !inline && !riga && "absolute top-2 left-2 z-10 pointer-events-none",
      )}
    >
      <div className={cn("flex flex-wrap items-center gap-y-0.5", riga ? "gap-x-2 sm:gap-x-3.5" : "gap-x-2.5 sm:gap-x-4")}>
        {unit && (
          <span
            className="text-muted-foreground font-semibold"
            title="Valuta di quotazione: vale per O, H, L e C"
          >
            {unit}
          </span>
        )}
        <span>
          <span className="text-muted-foreground">O</span> {fmtPrice(legend.open)}
        </span>
        <span>
          <span className="text-muted-foreground">H</span>{" "}
          <span className={upTone}>{fmtPrice(legend.high)}</span>
        </span>
        <span>
          <span className="text-muted-foreground">L</span>{" "}
          <span className={downTone}>{fmtPrice(legend.low)}</span>
        </span>
        <span>
          <span className="text-muted-foreground">C</span>{" "}
          <span className={cn("font-semibold", legend.isUp ? upTone : downTone)}>
            {fmtPrice(legend.close)}
          </span>
        </span>
      </div>
      <div className={cn("flex flex-wrap items-center gap-y-0.5", riga ? "gap-x-2 sm:gap-x-3.5" : "gap-x-2.5 sm:gap-x-4 mt-0.5 sm:mt-1")}>
        {legend.volume != null && (
          <span>
            <span className="text-muted-foreground">Vol</span> {fmtVolume(legend.volume)}
          </span>
        )}
        {legend.changePct !== null && (
          <span className={cn("font-semibold", legend.changePct >= 0 ? upTone : downTone)}>
            {legend.changePct >= 0 ? "+" : ""}
            {legend.changePct.toFixed(2)}%
          </span>
        )}
      </div>
      <MedieLegenda
        medie={medie}
        className={riga ? "hidden sm:flex basis-full gap-x-3.5" : "gap-x-2.5 sm:gap-x-4 mt-0.5 sm:mt-1"}
      />
    </div>
  );
}

/** Le medie accese coi loro valori. */
export function MedieLegenda({ medie, className }: { medie: ValoreMedia[]; className?: string }) {
  if (medie.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-y-0.5", className)}>
      {medie.map((m) => (
        <span key={m.nome} className="inline-flex items-center gap-1">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: m.colore }} aria-hidden />
          <span className="text-muted-foreground">{m.nome}</span> {fmtPrice(m.valore)}
        </span>
      ))}
    </div>
  );
}
