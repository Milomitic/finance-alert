import { DURATE as OPTIONS } from "@/lib/durate";
import { Segmentato } from "@/components/ui/segmentato";

interface Props {
  value: string;
  onChange: (range: string) => void;
}

// Renamed semantics (v2): each key now maps to a true *timeframe* —
// the bar interval the chart renders, not just a slice of trailing
// daily bars. Periods stay locked across timeframes (RSI=14, BB=20,
// EMA 20/50/200, MACD 12/26/9) so the same indicator definition
// reads differently across granularities — that's the whole point.
//
// 30m/1h are intraday (yfinance fetched live; cached 5min).
// 1d/1w/1m read from DB ohlcv_daily (resampled in-memory for w/m).
// `all` is an alias of 1d at full history.
//
// 4h was dropped per user feedback — yfinance hourly bars start at
// the trading-session open (US: 09:30, then 10:30, 11:30, ...) which
// doesn't divide cleanly into traditional 4h candle boundaries
// (00/04/08/12/16/20). Sequential 4-bar grouping produced candles
// misaligned with what other charting tools show. Use 1h for
// sub-daily granularity instead.
export function RangeSelector({ value, onChange }: Props) {
  return (
    // Scorre di lato a 320px; solo spazio orizzontale: quello verticale farebbe
    // comparire una barra di scorrimento.
    <div className="max-w-full overflow-x-auto px-0.5">
      <Segmentato
        etichetta="Durata della candela"
        voci={OPTIONS.map((o) => ({ id: o.key, label: o.label, titolo: o.nome }))}
        valore={value}
        onCambia={onChange}
        className="h-7 py-0 coarse:h-auto"
      />
    </div>
  );
}
