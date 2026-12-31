import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useId, useState } from "react";

import { api } from "@/api/client";
import { stocks } from "@/api/stocks";
import { Button } from "@/components/ui/button";
import { Segmentato } from "@/components/ui/segmentato";
import { useLiveAssets } from "@/hooks/useLiveAssets";
import { useIsPhone } from "@/hooks/useMediaQuery";
import { getAlertKindMeta, SIGNAL_NAMES } from "@/lib/alertMeta";
import { ALTRI_MAX, CON_CONTESTO, CON_MULTIPLI, CON_NETTO, CON_RAPPORTO, type Condizione, CONDIZIONI, CONTESTI, controSeStesso, DETECTOR_NON_EMESSI, FINESTRE_LEGAME, MODELLI, type Modello, type ParametriStudio, RIFERIMENTI, RIFERIMENTO_LEGAME, simboliAltri, sorpresaPer, usaRapporto } from "@/lib/studio";
import { cn } from "@/lib/utils";

/* ─── Il modulo dello Studio, scritto come la domanda (FA-199) ────────────
 *
 * Prima: una fila di campi con le etichette dei modelli («Variazione %», «in
 * sedute») e il simbolo da sapere a memoria. Ora la domanda si legge come
 * una frase, con i campi dentro: «Se AAPL è sceso del 10% o più in 5 sedute,
 * cosa è successo nelle 21 dopo?». Il simbolo si cerca fra titoli e mercati,
 * la serie macro si sceglie per nome. */

const DOPO_MAX = 10;
const CAMPO = "h-8 rounded-md border border-input bg-background px-1.5 text-sm";

type SerieMacro = { id: string; nome: string; rilasci: number };

/** Il simbolo, con i suggerimenti da titoli del catalogo e mercati.
 *  G5 (2026-12-03): un combobox vero invece del `<datalist>` nativo, che
 *  cambiava aspetto da un browser all'altro, in alcuni non mostrava il nome e
 *  non distingueva un titolo da un mercato. */
export function CampoSimbolo({ valore, onCambia, etichetta = "Simbolo: un titolo o un mercato", segnaposto = "AAPL, ^GSPC", predefiniti = [] }: {
  valore: string;
  onCambia: (v: string) => void;
  /** Il nome accessibile: due campi sulla stessa pagina non possono avere lo stesso. */
  etichetta?: string;
  segnaposto?: string;
  /** I suggerimenti a campo vuoto. */
  predefiniti?: readonly { id: string; label: string }[];
}) {
  const id = useId();
  const [aperto, setAperto] = useState(false);
  const [attivo, setAttivo] = useState(-1);
  // La lista e' larga 288px (l'80% dello schermo se e' meno): quanto va
  // spostata a sinistra perche' un campo a meta' riga non la faccia uscire.
  const [spostamento, setSpostamento] = useState(0);
  const misura = (campo: HTMLInputElement) => {
    const larga = Math.min(288, window.innerWidth * 0.8);
    setSpostamento(Math.min(0, window.innerWidth - 16 - (campo.getBoundingClientRect().left + larga)));
  };
  const q = valore.trim();
  const mercati = useLiveAssets({ attivo: q.length > 0 });
  const titoli = useQuery({
    queryKey: ["studio", "cerca", q.toUpperCase()],
    queryFn: ({ signal }) => stocks.search({ q, limit: 8 }, signal),
    enabled: q.length >= 1,
    staleTime: 60_000,
  });
  const qq = q.toLowerCase();
  const trovati = [
    ...(mercati.data?.assets ?? [])
      .filter((a) => a.symbol.toLowerCase().includes(qq) || a.name.toLowerCase().includes(qq))
      .map((a) => ({ valore: a.symbol, nome: a.name, tipo: "Mercato" })),
    ...(titoli.data?.items ?? []).map((t) => ({ valore: t.stock.ticker, nome: t.stock.name ?? "", tipo: "Titolo" })),
  ].slice(0, 12);
  const suggeriti = q.length > 0
    ? trovati
    : predefiniti.map((r) => ({ valore: r.id, nome: r.label, tipo: "Mercato" }));
  const mostra = aperto && suggeriti.length > 0;
  const scegli = (v: string) => {
    onCambia(v);
    setAperto(false);
    setAttivo(-1);
  };
  const tasto = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAperto(true);
      setAttivo((i) => Math.min(suggeriti.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setAttivo((i) => Math.max(-1, i - 1));
    } else if (e.key === "Escape") {
      setAperto(false);
    } else if (e.key === "Enter" && mostra && attivo >= 0) {
      // Invio sceglie il suggerimento, non invia il modulo.
      e.preventDefault();
      scegli(suggeriti[attivo].valore);
    }
  };
  return (
    <span className="relative inline-block">
      <input aria-label={etichetta} value={valore} placeholder={segnaposto}
        role="combobox" aria-expanded={mostra} aria-controls={`${id}-lista`} aria-autocomplete="list"
        aria-activedescendant={mostra && attivo >= 0 ? `${id}-${attivo}` : undefined}
        onChange={(e) => { onCambia(e.target.value); setAperto(true); setAttivo(-1); }}
        onFocus={(e) => { misura(e.currentTarget); setAperto(true); }} onBlur={() => { setAperto(false); setAttivo(-1); }} onKeyDown={tasto}
        className={cn(CAMPO, "w-28 font-semibold uppercase")} autoComplete="off" />
      {mostra && (
        <ul id={`${id}-lista`} role="listbox" aria-label="Suggerimenti" style={{ left: spostamento }}
          className="absolute top-full z-20 mt-1 max-h-72 w-72 max-w-[80vw] overflow-y-auto rounded-md border bg-popover py-1 text-sm leading-normal shadow-md">
          {suggeriti.map((s, i) => (
            <li key={`${s.tipo}-${s.valore}`} id={`${id}-${i}`} role="option" aria-selected={i === attivo}
              // mousedown: il clic arriva prima del blur che chiuderebbe la lista.
              onMouseDown={(e) => { e.preventDefault(); scegli(s.valore); }}
              className={cn("flex cursor-pointer items-baseline gap-2 px-2 py-1", i === attivo ? "bg-accent" : "hover:bg-accent/60")}>
              <span className="shrink-0 font-mono font-semibold">{s.valore}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{s.nome}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{s.tipo}</span>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

/* `passo`: senza, il browser conta i valori validi da `min` di uno in uno, e
 * con un minimo di 0,5 rifiutava 8, 5 e 10 senza far partire il modulo
 * (FA-222). Le percentuali prendono «any», sedute e anni restano interi. */
function Numero({ etichetta, valore, min, max, passo = 1, onCambia, largo = "w-14" }: {
  etichetta: string; valore: number; min: number; max: number; passo?: number | "any";
  onCambia: (v: number) => void; largo?: string;
}) {
  return (
    <input type="number" aria-label={`${etichetta} (da ${min} a ${max})`} min={min} max={max} step={passo} value={valore}
      onChange={(e) => onCambia(Number(e.target.value))} className={cn(CAMPO, largo, "text-center")} />
  );
}

export function ModuloStudio({ bozza, onBozza, onCalcola, onSalva, salvando = false, salvato = false, erroreSalva }: {
  bozza: ParametriStudio;
  onBozza: (p: ParametriStudio) => void;
  onCalcola: () => void;
  /** FA-200: salva la domanda del modulo fra gli studi salvati. */
  onSalva?: () => void;
  salvando?: boolean;
  /** La domanda del modulo e' gia' fra i salvati: niente doppioni. */
  salvato?: boolean;
  erroreSalva?: string | null;
}) {
  const isPhone = useIsPhone();
  const serieMacro = useQuery({
    queryKey: ["studio", "serie_macro"],
    queryFn: ({ signal }) => api<SerieMacro[]>("/api/studio/serie_macro", { signal }),
    enabled: bozza.modello === "evento" && bozza.tipo === "macro",
    staleTime: 60 * 60_000,
  });
  const imposta = (p: Partial<ParametriStudio>) => onBozza({ ...bozza, ...p });
  const scegliModello = (id: Modello) => imposta({
    modello: id,
    // D-82: gli eventi arrivano a 10 sedute.
    orizzonte: id === "evento" ? Math.min(bozza.orizzonte, DOPO_MAX) : bozza.orizzonte,
  });
  const invia = (e: FormEvent) => {
    e.preventDefault();
    onCalcola();
  };
  const uguali = controSeStesso(bozza);
  const incompleta = bozza.simbolo.trim() === "" || uguali || (bozza.modello === "evento" && bozza.tipo === "macro" && !bozza.serie);
  // FA-203: con la condizione sul rapporto la domanda non parla del prezzo di A.
  const rapporto = usaRapporto(bozza);
  const nomeA = bozza.simbolo.trim().toUpperCase() || "A";
  const nomeB = bozza.netto.trim();
  // Un doppione, o il simbolo principale ripetuto, non entra nel confronto.
  const scartati = bozza.altri.filter((a) => a.trim() !== "").length > simboliAltri(bozza).length;
  const sceso = bozza.soglia < 0;
  const entita = Math.abs(bozza.soglia);
  const simbolo = <CampoSimbolo valore={bozza.simbolo} onCambia={(v) => imposta({ simbolo: v })} />;

  return (
    <form onSubmit={invia} className="space-y-3">
      {isPhone ? (
        // FA-192: i tre modelli uscivano dal bordo a 375 px.
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Domanda
          <select className={CAMPO} value={bozza.modello} onChange={(e) => scegliModello(e.target.value as Modello)}>
            {MODELLI.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
      ) : (
        <div role="group" aria-label="Domanda" className="flex flex-wrap gap-1">
          {MODELLI.map((m) => (
            <button key={m.id} type="button" aria-pressed={bozza.modello === m.id} onClick={() => scegliModello(m.id)}
              className={cn("rounded-md border px-2.5 py-1 text-sm",
                bozza.modello === m.id ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}>
              {m.label}
            </button>
          ))}
        </div>
      )}

      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-sm leading-8">
        {bozza.modello === "dopo_movimento" && (
          <>
            <span>{rapporto ? "Se il rapporto fra" : "Se"}</span>{simbolo}
            {rapporto && <span>e {nomeB}</span>}<span>è</span>
            <select aria-label="Verso del movimento" className={CAMPO} value={sceso ? "giu" : "su"}
              onChange={(e) => imposta({ soglia: (e.target.value === "giu" ? -1 : 1) * Math.max(1, entita) })}>
              <option value="giu">sceso</option>
              <option value="su">salito</option>
            </select>
            <span>del</span>
            <Numero passo="any" etichetta="Entità del movimento in percentuale" valore={entita} min={1} max={sceso ? 90 : 500}
              onCambia={(v) => imposta({ soglia: (sceso ? -1 : 1) * Math.max(1, v) })} />
            <span>% o più in</span>
            <Numero etichetta="Sedute del movimento" valore={bozza.sedute} min={1} max={63} onCambia={(v) => imposta({ sedute: v })} />
            <span>sedute, cosa è successo nelle</span>
            <Numero etichetta="Sedute dopo" valore={bozza.orizzonte} min={1} max={252} onCambia={(v) => imposta({ orizzonte: v })} />
            <span>dopo?</span>
          </>
        )}
        {bozza.modello === "dopo_livello" && (
          <>
            {/* F4: il caso e' il primo giorno nello stato, non ogni giorno dentro. */}
            <span>{rapporto ? "Quando il rapporto fra" : "Quando"}</span>{simbolo}
            {rapporto && <span>e {nomeB}</span>}<span>è entrato</span>
            <select aria-label={rapporto ? "Stato in cui entra il rapporto" : "Stato in cui entra il prezzo"} className={cn(CAMPO, "max-w-full")} value={bozza.condizione}
              onChange={(e) => imposta({ condizione: e.target.value as Condizione })}>
              {CONDIZIONI.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <span>, cosa è successo nelle</span>
            <Numero etichetta="Sedute dopo" valore={bozza.orizzonte} min={1} max={252} onCambia={(v) => imposta({ orizzonte: v })} />
            <span>dopo?</span>
          </>
        )}
        {bozza.modello === "cono" && (
          <>
            {/* F7 */}
            <span>Quanto si è mosso</span>{simbolo}<span>in</span>
            <Numero etichetta="Sedute" valore={bozza.orizzonte} min={1} max={252} onCambia={(v) => imposta({ orizzonte: v })} />
            <span>sedute, nella sua storia?</span>
          </>
        )}
        {bozza.modello === "dopo_segnale" && (
          <>
            {/* FA-202: nessun orizzonte, si vedono tutti e quattro. */}
            <span>Dopo i segnali</span>
            <select aria-label="Segnale del motore" className={cn(CAMPO, "min-w-0 max-w-full")} value={bozza.detector}
              onChange={(e) => imposta({ detector: e.target.value })}>
              {SIGNAL_NAMES.filter((n) => !DETECTOR_NON_EMESSI.includes(n) || n === bozza.detector).map((n) => (
                <option key={n} value={n}>{getAlertKindMeta(`signal:${n}`).label}</option>
              ))}
            </select>
            <select aria-label="Verso del segnale" className={CAMPO} value={bozza.tono}
              onChange={(e) => imposta({ tono: e.target.value as ParametriStudio["tono"] })}>
              <option value="">nei due versi</option>
              <option value="bull">rialzisti</option>
              <option value="bear">ribassisti</option>
            </select>
            <span>su</span>{simbolo}<span>, che cosa è successo?</span>
          </>
        )}
        {bozza.modello === "legame" && (
          <>
            {/* FA-215 */}
            <span>Quanto si muove</span>{simbolo}<span>col riferimento, su finestre di</span>
            <select aria-label="Sedute della finestra" className={CAMPO} value={bozza.finestra}
              onChange={(e) => imposta({ finestra: Number(e.target.value) as ParametriStudio["finestra"] })}>
              {FINESTRE_LEGAME.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <span>sedute?</span>
          </>
        )}
        {bozza.modello === "stagionalita" && (
          <>
            <span>In quali mesi e giorni</span>{simbolo}<span>è andato meglio, e con quale regolarità?</span>
          </>
        )}
        {bozza.modello === "evento" && (
          <>
            <span>Cosa fa</span>{simbolo}<span>nelle</span>
            <Numero etichetta="Sedute attorno all'evento" valore={Math.min(bozza.orizzonte, DOPO_MAX)} min={1} max={DOPO_MAX}
              onCambia={(v) => imposta({ orizzonte: v })} />
            <span>sedute attorno</span>
            <select aria-label="Evento" className={CAMPO} value={bozza.tipo}
              onChange={(e) => imposta({ tipo: e.target.value as "trimestrali" | "macro" })}>
              <option value="trimestrali">alle sue trimestrali</option>
              <option value="macro">ai rilasci di</option>
            </select>
            {bozza.tipo === "trimestrali" && (
              // F3: separare le trimestrali per esito contro la stima.
              <select aria-label="Esito delle trimestrali" className={CAMPO} value={sorpresaPer(bozza.tipo, bozza.sorpresa)}
                onChange={(e) => imposta({ sorpresa: e.target.value as ParametriStudio["sorpresa"] })}>
                <option value="tutte">tutte</option>
                <option value="battute">battute</option>
                <option value="mancate">mancate</option>
              </select>
            )}
            {bozza.tipo === "macro" && (
              <select aria-label="Serie macro" className={cn(CAMPO, "max-w-full")} value={bozza.serie}
                onChange={(e) => imposta({ serie: e.target.value })}>
                <option value="">scegli una serie…</option>
                {(serieMacro.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>{s.nome} ({s.rilasci} rilasci)</option>
                ))}
              </select>
            )}
            {bozza.tipo === "macro" && (
              // FA-204: i rilasci usciti sopra o sotto la loro stima.
              <select aria-label="Esito contro il consenso" className={CAMPO} value={sorpresaPer(bozza.tipo, bozza.sorpresa)}
                onChange={(e) => imposta({ sorpresa: e.target.value as ParametriStudio["sorpresa"] })}>
                <option value="tutte">tutti</option>
                <option value="sopra">sopra il consenso</option>
                <option value="sotto">sotto il consenso</option>
              </select>
            )}
            <span>?</span>
          </>
        )}
        {bozza.modello === "primo_passaggio" && (
          <>
            {/* FA-196 */}
            <span>Se</span>
            <select aria-label="Verso dell'operazione" className={CAMPO} value={bozza.lato}
              onChange={(e) => imposta({ lato: e.target.value as "long" | "short" })}>
              <option value="long">comprassi</option>
              <option value="short">vendessi allo scoperto</option>
            </select>
            {simbolo}
            <span>con un obiettivo a</span>
            <Numero passo="any" etichetta="Obiettivo in percentuale" valore={bozza.target} min={0.5} max={200} onCambia={(v) => imposta({ target: v })} />
            <span>% e uno stop a</span>
            <Numero passo="any" etichetta="Stop in percentuale" valore={bozza.stop} min={0.5} max={90} onCambia={(v) => imposta({ stop: v })} />
            <span>%, cosa è stato toccato prima entro</span>
            <Numero etichetta="Sedute" valore={bozza.orizzonte} min={1} max={252} onCambia={(v) => imposta({ orizzonte: v })} />
            <span>sedute?</span>
          </>
        )}
        {bozza.modello === "cali" && (
          <>
            {/* FA-198 */}
            <span>Quali cali oltre il</span>
            <Numero passo="any" etichetta="Soglia del calo in percentuale" valore={bozza.sogliaCali} min={2} max={90}
              onCambia={(v) => imposta({ sogliaCali: v })} />
            <span>% ha avuto</span>{simbolo}<span>, e in quanto tempo ha recuperato?</span>
          </>
        )}
      </p>

      {CON_CONTESTO.includes(bozza.modello) && (
        // F5: i casi ristretti a un contesto macro letto il giorno prima.
        <label className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-muted-foreground">Solo con</span>
          <select aria-label="Contesto di mercato" className={cn(CAMPO, "min-w-0 max-w-full")} value={bozza.contesto}
            onChange={(e) => imposta({ contesto: e.target.value as ParametriStudio["contesto"] })}>
            <option value="">qualunque contesto</option>
            {CONTESTI.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
      )}
      {(CON_NETTO.includes(bozza.modello) || bozza.modello === "legame") && (
        // FA-197: l'esito al netto di un riferimento. FA-203: il riferimento e'
        // libero, e la condizione puo' stare sul rapporto.
        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground" aria-hidden>Contro</span>
            <CampoSimbolo valore={bozza.netto} onCambia={(v) => imposta({ netto: v.toUpperCase() })}
              etichetta="Contro: il riferimento, facoltativo"
              segnaposto={bozza.modello === "legame" ? RIFERIMENTO_LEGAME : "nessuno"}
              predefiniti={RIFERIMENTI.filter((r) => r.id !== bozza.simbolo.trim().toUpperCase())} />
          </div>
          {uguali && (
            <p className="text-xs text-muted-foreground">«Contro» è uguale al simbolo: scegli un simbolo diverso.</p>
          )}
          {CON_RAPPORTO.includes(bozza.modello) && nomeB !== "" && !uguali && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted-foreground" aria-hidden>Condizione su</span>
              {/* A capo: due simboli lunghi non stanno su una riga a 375px. */}
              <Segmentato etichetta="Condizione su" valore={bozza.su} onCambia={(su) => imposta({ su })} className="max-w-full flex-wrap"
                voci={[
                  { id: "prezzo", label: `il prezzo di ${nomeA}`, titolo: "La mossa è quella del prezzo; il riferimento entra solo nell'esito." },
                  { id: "rapporto", label: `il rapporto ${nomeA}/${nomeB}`, titolo: "Mossa ed esito sono entrambi sul rapporto fra i due." },
                ]} />
            </div>
          )}
        </div>
      )}

      {CON_MULTIPLI.includes(bozza.modello) && (
        // FA-203: la stessa domanda su altri simboli, uno accanto all'altro.
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          {bozza.altri.map((altro, i) => (
            // La chiave e' la posizione: il valore cambia a ogni tasto.
            <span key={i} className="inline-flex items-center gap-0.5">
              <CampoSimbolo valore={altro} segnaposto="simbolo"
                etichetta={`Confronta con: simbolo ${i + 1}`}
                onCambia={(v) => imposta({ altri: bozza.altri.map((a, k) => (k === i ? v.toUpperCase() : a)) })} />
              <button type="button" aria-label={`Togli il simbolo ${i + 1}`}
                onClick={() => imposta({ altri: bozza.altri.filter((_, k) => k !== i) })}
                className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </span>
          ))}
          {bozza.altri.length < ALTRI_MAX && (
            <Button type="button" variant="outline" size="sm" onClick={() => imposta({ altri: [...bozza.altri, ""] })}>
              Confronta con…
            </Button>
          )}
          {scartati && (
            <p className="w-full text-xs text-muted-foreground">
              I simboli ripetuti contano una volta sola, compreso il principale.
            </p>
          )}
        </div>
      )}

      <div className="flex items-center gap-2">
        <Button type="submit" variant="default" disabled={incompleta}>
          Calcola
        </Button>
        {onSalva && (
          <Button type="button" variant="outline" onClick={onSalva} disabled={incompleta || salvando || salvato}>
            {salvato ? "Salvato" : "Salva"}
          </Button>
        )}
      </div>
      {erroreSalva && <p role="alert" className="text-xs text-red-600 dark:text-red-400">Studio non salvato: {erroreSalva}</p>}
    </form>
  );
}
