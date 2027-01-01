/** Un numero scritto a mano, all'italiana (FA-228).
 *
 *  Con la virgola i punti sono migliaia. Senza virgola: nella quantita' un
 *  punto seguito da tre cifre e' un separatore («1.000» = mille); nei prezzi un
 *  solo punto resta un decimale, e il riepilogo del modulo mostra come e' stato
 *  letto. Null = non e' un numero positivo. */
export function numeroDigitato(testo: string, tipo: "prezzo" | "quantita"): number | null {
  const s = testo.trim();
  const migliaia = /^[1-9]\d{0,2}(\.\d{3})+$/;
  let pulito: string;
  if (s.includes(",")) {
    if (!/^(\d+|[1-9]\d{0,2}(\.\d{3})+),\d+$/.test(s)) return null;
    pulito = s.replace(/\./g, "").replace(",", ".");
  } else if (migliaia.test(s) && (tipo === "quantita" || s.indexOf(".") !== s.lastIndexOf("."))) {
    pulito = s.replace(/\./g, "");
  } else {
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    pulito = s;
  }
  const v = Number(pulito);
  return Number.isFinite(v) && v > 0 ? v : null;
}
