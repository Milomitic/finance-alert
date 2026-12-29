import type { Legame } from "@/api/studio";
import { Scheletro, Tessere, Titolo, type Tessera } from "@/components/studio/parti";
import { GraficoSvg } from "@/components/ui/grafico-svg";
import { NEUTRO } from "@/lib/coloriGrafico";
import { numero } from "@/lib/numeri";
import { nomeRiferimento } from "@/lib/studio";

/* ─── Il legame col mercato (FA-215) ──────────────────────────────────────
 *
 * Beta e correlazione dell'ultima finestra accanto a tutte quelle passate. E'
 * un riassunto di un periodo, non una previsione, e non ha una direzione:
 * niente rose ne' emerald. */

/** Gli indici senza suffisso che non sono a Wall Street. */
const INDICI_ALTROVE: Record<string, string> = { "^N225": "T", "^STOXX50E": "EU" };

/** La borsa di un simbolo, dal suffisso (ENI.MI, 7203.T): due borse diverse non
 *  chiudono insieme. */
const borsa = (simbolo: string) => INDICI_ALTROVE[simbolo] ?? simbolo.split(".")[1] ?? "US";

const due = (v: number | null) => numero(v, 2);

/** «2026-03-01» → «1/3/2026», senza passare dal fuso. */
function giorno(iso: string): string {
  const [a, m, g] = iso.split("-");
  return `${Number(g)}/${Number(m)}/${a}`;
}

export function RisultatoLegame({ r }: { r: Legame }) {
  const { oggi, finestre, versi } = r;
  const contro = nomeRiferimento(r.contro);
  const tessere: Tessera[] = [
    { nome: "Beta", valore: oggi.beta == null ? "—" : `${due(oggi.beta)} ± ${due(oggi.errore_standard)}`,
      sotto: `${oggi.rendimenti} sedute, errore standard` },
    { nome: "Correlazione", valore: due(oggi.correlazione), sotto: `${oggi.rendimenti} sedute` },
    { nome: "Già più basso",
      valore: finestre.piu_basse == null || finestre.numero === 0 ? "—" : `${finestre.piu_basse} su ${finestre.numero}`,
      sotto: `finestre precedenti di ${r.finestra} sedute, senza sovrapposizioni` },
    ...(finestre.p50 != null
      ? [{ nome: "Di solito", valore: due(finestre.p50),
          sotto: `su ${finestre.numero} finestre: 10° ${due(finestre.p10)} · mediana ${due(finestre.p50)} · 90° ${due(finestre.p90)}` }]
      : []),
  ];
  return (
    <Scheletro
      frase={oggi.beta == null
        ? <>Nelle ultime {oggi.rendimenti} sedute in comune il riferimento non si è mosso: il beta non si calcola.</>
        : <>
            Nelle ultime {oggi.rendimenti} sedute in comune, dal {giorno(oggi.dal)} al {giorno(oggi.al)}, il beta
            di {r.simbolo} contro {contro} è stato <span className="tabular-nums">{due(oggi.beta)} ± {due(oggi.errore_standard)}</span>,
            con correlazione <span className="tabular-nums">{due(oggi.correlazione)}</span>.
          </>}
      numeri={<>
        <Tessere tessere={tessere} />
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>
            Un beta di 2 vuol dire che, nella finestra, a un +1% del riferimento è corrisposto in media un +2% del
            simbolo: è il riassunto di quel periodo, non è una promessa. Su finestre corte poche sedute estreme lo
            spostano molto, e con una correlazione bassa dice poco.
          </p>
          <p>
            Calcolato su {r.sedute_comuni} sedute in comune dal {giorno(r.dal)}; ciascuno nella propria valuta. Il nome è
            lo stesso ma non è il «Beta (5y)» del dettaglio titolo: periodo e calcolo sono diversi.
          </p>
          {borsa(r.simbolo) !== borsa(r.contro) && (
            <p>
              Le due borse possono avere orari diversi: la correlazione del giorno allora esce più bassa di quanto
              i due si muovano insieme.
            </p>
          )}
        </div>
      </>}
      grafico={<>
        <Titolo>Nel tempo</Titolo>
        <div className="h-[180px] sm:h-[240px] xl:h-[300px]">
          <GraficoSvg
            dati={r.storia}
            x={(p) => p.data}
            formatoX={giorno}
            formatoY={due}
            riferimenti={[{ y: 1, tratteggio: "2 2" }]}
            etichetta={`Beta e correlazione di ${r.simbolo} contro ${contro} su finestre mobili di ${r.finestra} sedute`}
            serie={[
              { chiave: "beta", nome: "Beta", valore: (p) => p.beta, colore: "hsl(var(--primary))", spessore: 2 },
              { chiave: "correlazione", nome: "Correlazione", valore: (p) => p.correlazione, colore: NEUTRO,
                tratteggio: "4 3", spessore: 1.5 },
            ]}
          />
        </div>
        <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          <span><span className="text-primary">━</span> beta</span>
          <span><span style={{ color: NEUTRO }}>╌</span> correlazione</span>
          <span>finestre mobili di {r.finestra} sedute; la linea orizzontale è 1</span>
        </p>
      </>}
      dettagli={<>
        <Titolo>Quando il riferimento scende e quando sale</Titolo>
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {([["giu", "Sedute in cui è sceso"], ["su", "Sedute in cui è salito"]] as const).map(([v, nome]) => (
            <div key={v} className="rounded-lg border px-3 py-2">
              <dt className="text-xs text-muted-foreground">{nome}</dt>
              <dd className="text-base font-semibold tabular-nums">
                {versi[v].beta == null
                  ? <span className="text-sm font-normal">non calcolato: {versi[v].sedute} sedute, ne servono 120</span>
                  : due(versi[v].beta)}
              </dd>
              {versi[v].beta != null && <dd className="text-xs text-muted-foreground">beta su {versi[v].sedute} sedute</dd>}
            </div>
          ))}
        </dl>
      </>}
    />
  );
}
