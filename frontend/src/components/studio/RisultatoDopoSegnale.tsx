import { Link } from "react-router-dom";

import type { AmbitoSegnaleOut, CasoSegnaleOut, DopoSegnaleOut, OrizzonteCellOut } from "@/api/schema.gen";
import { Scheletro, Titolo } from "@/components/studio/parti";
import { StoriaSegnali } from "@/components/studio/StoriaSegnali";
import { numero } from "@/lib/numeri";
import { pct } from "@/lib/studio";
import { giorno, sedute, tono } from "@/lib/studioParti";

/* ─── «Dopo un segnale» (FA-202) ──────────────────────────────────────────
 *
 * I segnali EMESSI dal motore: prima i casi concreti sul titolo, poi il
 * confronto con cinque titoli simili. Descrive, non prevede: sotto 20 esiti
 * la frazione e non la percentuale, e un verdetto solo su «tutti i titoli»
 * all'orizzonte proprio (scegliere il migliore dei quattro dopo averli visti
 * sarebbe un risultato scelto). */

const ORIZZONTI = [1, 5, 21, 63];
const MIN_PERCENTUALE = 20;
/** Il tetto dell'elenco del titolo (`studio_segnali_service.MAX_CASI`). */
const MAX_CASI = 50;
const VERDETTO: Record<string, string> = {
  above: "sopra il 50%", below: "sotto il 50%", inconclusive: "non concludente",
};

/** Lo scarto dai simili, gia' nel verso del segnale: per un ribassista un
 *  titolo sceso piu' dei simili e' «a favore», e la parola lo dice. */
function scarto(v: number): string {
  const punti = Math.abs(v * 100).toFixed(1).replace(".", ",");
  if (punti === "0,0") return "0,0 alla pari";
  return v > 0 ? `+${punti} a favore` : `−${punti} contro`;
}

function Caso({ c }: { c: CasoSegnaleOut }) {
  const verso = c.tono === "bear" ? "ribassista" : "rialzista";
  return (
    <li aria-label={`${giorno(c.data)}, ${verso}`} className="rounded-lg border p-3">
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-semibold tabular-nums">{giorno(c.data)}</span>
        <span>{verso}</span>
        <span className="text-muted-foreground tabular-nums">ingresso {numero(c.ingresso, 2)}</span>
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ORIZZONTI.map((h) => {
          const e = c.esiti[String(h)];
          return (
            <div key={h} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{sedute(h)}</dt>
              <dd className="text-sm tabular-nums">
                {e ? (
                  <>
                    <span className={`block font-semibold ${tono(e.rendimento)}`}>{pct(e.rendimento)}</span>
                    <span className="block text-xs">{e.eccesso_controllo == null ? "—" : scarto(e.eccesso_controllo)}</span>
                  </>
                ) : "—"}
              </dd>
            </div>
          );
        })}
      </dl>
    </li>
  );
}

function Cella({ h, c, verdetto }: { h: number; c?: OrizzonteCellOut; verdetto: boolean }) {
  const n = c?.n_controllo ?? 0;
  const tasso = !c || n === 0 ? "—"
    : n < MIN_PERCENTUALE ? `${c.colpi_controllo ?? 0} su ${n}`
    : c.colpo_controllo == null ? "—" : `${Math.round(c.colpo_controllo)}%`;
  const basso = c?.colpo_controllo_ci_low;
  const alto = c?.colpo_controllo_ci_high;
  return (
    <div className="min-w-0 rounded-md bg-muted/40 p-2">
      <p className="text-xs text-muted-foreground">
        {sedute(h)}{c?.proprio && <span className="font-semibold text-foreground"> · proprio</span>}
      </p>
      <p className="text-base font-semibold tabular-nums">{tasso}</p>
      {c && (
        <p className="text-xs text-muted-foreground tabular-nums">
          {basso != null && alto != null && <span className="block">IC 95%: {Math.round(basso)}–{Math.round(alto)}%</span>}
          {/* Il tasso si calcola sugli esiti CON controllo: `n` li conta tutti. */}
          <span className="block">
            {n === c.n ? `${c.n} esiti` : `${n} con controllo su ${c.n} esiti`} · {c.effective_n} fin.
          </span>
        </p>
      )}
      {verdetto && c?.proprio && c.verdetto && (
        <p className="text-xs font-semibold">
          {/* Quattro casi su quattro bastano al server per «above»: scritto a
              parole direbbe piu' della misura. */}
          {c.low_confidence && c.verdetto !== "inconclusive"
            ? "poche finestre: nessun verdetto"
            : VERDETTO[c.verdetto] ?? c.verdetto}
        </p>
      )}
    </div>
  );
}

function Ambito({ a, nome }: { a: AmbitoSegnaleOut; nome: string }) {
  return (
    <div role="group" aria-label={nome} className="space-y-1.5">
      <p className="text-sm font-semibold">{nome}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ORIZZONTI.map((h) => (
          <Cella key={h} h={h} c={a.celle.find((c) => c.orizzonte === h)} verdetto={a.ambito === "universo"} />
        ))}
      </div>
    </div>
  );
}

export function RisultatoDopoSegnale({ r }: { r: DopoSegnaleOut }) {
  const nomi = { titolo: r.simbolo, settore: r.settore ?? "Settore", universo: "Tutti i titoli" };
  const lungo = r.ambiti.find((a) => a.ambito === "universo")?.celle.at(-1);
  const esiti = new URLSearchParams({ vista: "esiti", ticker: r.simbolo, condizione: r.detector });
  if (r.tono) esiti.set("tono", r.tono === "bear" ? "ribassisti" : "rialzisti");
  return (
    <Scheletro
      frase={r.dal && r.al
        ? <>I segnali emessi dal motore, su barre dal {giorno(r.dal)} al {giorno(r.al)}: non una simulazione.</>
        : <>I segnali emessi dal motore di questo tipo non hanno ancora un esito maturato.</>}
      numeri={<>
        <section className="space-y-2">
          <Titolo>I casi su {r.simbolo}</Titolo>
          {r.casi.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nessun segnale di questo tipo su {r.simbolo} con un esito maturato{r.dal ? ` dal ${giorno(r.dal)}` : ""}.
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                In grande il rendimento del prezzo; sotto, lo scarto in punti dalla mediana di cinque titoli simili,
                nel verso del segnale.
                {r.casi.length >= MAX_CASI && ` Qui i ${MAX_CASI} più recenti; il confronto sotto li conta tutti.`}
              </p>
              <ul className="space-y-2">
                {r.casi.map((c, i) => <Caso key={`${c.data}-${c.tono}-${i}`} c={c} />)}
              </ul>
            </>
          )}
          {r.in_attesa > 0 && (
            <p className="text-xs text-muted-foreground">
              {r.in_attesa === 1
                ? `Un segnale di questo tipo su ${r.simbolo} non ha ancora un esito.`
                : `${r.in_attesa} segnali di questo tipo su ${r.simbolo} non hanno ancora un esito.`}
            </p>
          )}
        </section>
        <section className="space-y-3">
          <Titolo>Contro cinque titoli simili</Titolo>
          <p className="text-xs text-muted-foreground">
            Quante volte il titolo ha battuto, nel verso del segnale, la mediana di cinque titoli dello stesso giorno
            e di volatilità simile. La <Link to={`/alerts?${esiti.toString()}`} className="underline">vista Esiti</Link> dà un altro
            numero perché confronta con la mediana di tutto l&apos;universo.
          </p>
          {r.ambiti.map((a) => <Ambito key={a.ambito} a={a} nome={nomi[a.ambito]} />)}
          {lungo && (
            <p className="text-sm">
              A {sedute(lungo.orizzonte)}{" "}
              {lungo.effective_n === 1
                ? "la finestra indipendente è una sola"
                : `le finestre indipendenti sono ${lungo.effective_n}`}: venti segnali dello stesso giorno sono un
              giorno di mercato.
            </p>
          )}
        </section>
        <StoriaSegnali key={`${r.simbolo}-${r.detector}-${r.tono}`} simbolo={r.simbolo} detector={r.detector}
          tono={r.tono ?? null} />
      </>}
    />
  );
}
