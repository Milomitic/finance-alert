/* Human labels for the per-detector strength sub-factors (the components that
   compose Forza). Keep in sync with the factors dicts in the backend signal
   detectors. */
const FACTOR_LABELS: Record<string, string> = {
  breakout_strength: "Forza breakout",
  volume_strength: "Forza volume",
  trend_alignment: "Allineamento trend",
  trend_strength: "Forza trend",
  resume: "Ripresa del trend",
  divergence_amplitude: "Ampiezza divergenza",
  extremity: "Estremità RSI",
  rsi_extremity: "Estremità RSI",
  trend_context: "Contesto trend",
  tightness: "Compressione",
  expansion_strength: "Forza espansione",
  proximity: "Vicinanza max 52w",
  trend: "Trend",
  momentum: "Momentum",
  trend_maturity: "Maturità trend",
  pattern_amplitude: "Ampiezza pattern",
  neckline_break: "Rottura neckline",
  candle_strength: "Forza candela",
  at_level: "A livello chiave",
  gap_size: "Dimensione gap",
  upgrade_present: "Upgrade analista",
  technical_strength: "Forza tecnica",
  adx_strength: "Forza ADX",
  di_spread: "Distanza +DI / -DI",
  breakout: "Breakout",
  confirmation: "Conferma",
  surprise_strength: "Sorpresa earnings",
  cluster_magnitude: "Entità cluster acquisti",
  rsi_confirmation: "Conferma RSI",
  support_proximity: "Vicinanza supporto",
  turn: "Inversione",
  structure: "Struttura",
  break_decisiveness: "Nettezza rottura",
  retest_proximity: "Vicinanza retest",
  break: "Rottura",
  level_strength: "Forza del livello",
  level_distance: "Vicinanza al livello",
  gate_at_level: "Prezzo sul livello",
  gate_tagged: "Media veloce toccata",
  gate_rsi_extreme: "RSI agli estremi",
  gate_squeeze: "Compressione in atto",
  confirmation_count: "Eventi concomitanti",
  hold: "Tenuta",
};

/** Il nome a schermo di un fattore; una chiave nuova si legge senza trattini. */
export function etichettaFattore(chiave: string): string {
  return FACTOR_LABELS[chiave] ?? chiave.replace(/_/g, " ");
}
