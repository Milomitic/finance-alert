import { useQuery } from "@tanstack/react-query";
import { riprovaDaSola } from "@/lib/query-client";

import { api } from "@/api/client";
import { FORMATO_COMPATTO, riespandiIndicatori } from "@/lib/indicatoriCompatti";

export interface MarketDetailBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export interface MarketIndicatorPoint {
  date: string;
  value: number | null;
}

export interface MarketIndicators {
  ema20: MarketIndicatorPoint[];
  ema50: MarketIndicatorPoint[];
  ema200: MarketIndicatorPoint[];
  bb_upper: MarketIndicatorPoint[];
  bb_middle: MarketIndicatorPoint[];
  bb_lower: MarketIndicatorPoint[];
  rsi14: MarketIndicatorPoint[];
  macd_line: MarketIndicatorPoint[];
  macd_signal: MarketIndicatorPoint[];
  macd_hist: MarketIndicatorPoint[];
}

export interface MarketDetailQuote {
  price: number | null;
  prev_close: number | null;
  change_abs: number | null;
  change_pct: number | null;
  market_state: string | null;
  currency: string | null;
  error: string | null;
}

export interface MarketDetail {
  symbol: string;
  name: string;
  category: "index" | "commodity" | "crypto";
  flag: string | null;
  range_key: string;
  last_close: number | null;
  prev_close: number | null;
  change_pct: number | null;
  high_window: number | null;
  low_window: number | null;
  high_52w: number | null;
  low_52w: number | null;
  bars: MarketDetailBar[];
  indicators: MarketIndicators;
  quote: MarketDetailQuote | null;
  /** FA-180: a cash chiuso la quotazione e' del future accoppiato, come in
   *  home; `quote_symbol` dice quale. Il grafico resta il cash. */
  using_futures?: boolean;
  quote_symbol?: string | null;
}

/** Fetch detail for a non-stock instrument (index / commodity /
 *  crypto) listed in the dashboard's LiveAssetsPanel. The 60s
 *  staleTime matches the backend's 15-min OHLCV cache + 10s quote
 *  cache: bars don't move intraday at 1d resolution, the live
 *  quote ticks separately via `useLiveQuote` if the page wants it. */
export function useMarketDetail(symbol: string, range: string = "1y") {
  return useQuery({
    queryKey: ["market-detail", symbol, range],
    refetchInterval: riprovaDaSola,
    queryFn: async ({ signal }) => {
      const corpo = await api<MarketDetail>(
        `/api/markets/${encodeURIComponent(symbol)}/detail?range=${range}&${FORMATO_COMPATTO}`,
        { signal },
      );
      return riespandiIndicatori(corpo, corpo.bars);
    },
    // Cambiando durata restano le barre di prima, non la pagina di caricamento.
    // Solo per lo stesso strumento (FA-223).
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === symbol ? prev : undefined),
    staleTime: 60_000,
    enabled: !!symbol,
  });
}
