import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, FlaskConical, History, Link2, LineChart, PanelLeftClose, PanelLeftOpen, Radar } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { type Cali, type Cono, type DopoLivello, type Legame, type DopoMovimento, type Evento, type Misura, type PrimoPassaggio, type Stagionalita, studio } from "@/api/studio";
import { ApiError } from "@/api/client";
import type { DopoSegnaleOut, MultipliOut } from "@/api/schema.gen";
import { useIsPhone } from "@/hooks/useMediaQuery";
import { Card, CardContent } from "@/components/ui/card";
import { GraficoSvg } from "@/components/ui/grafico-svg";
import { QueryError } from "@/components/ui/query-error";
import { DatoFermo } from "@/components/ui/dato-fermo";
import { fallitaSenzaDati, riprovaDaSola } from "@/lib/query-client";
import { useErrore404 } from "@/hooks/useErrore404";
import { TitoloPagina } from "@/components/ui/titolo-pagina";
import { cn } from "@/lib/utils";
import { CON_NETTO, CON_RAPPORTO, CONDIZIONI, CONTESTI, controSeStesso, MODELLI, nomeRiferimento, parametriDaUrl, type ParametriStudio, pct, riferimentoLegame, simboliAltri, sogliaInFrase, sorpresaPer, urlDaParametri, usaMultipli, usaRapporto } from "@/lib/studio";
import { ricordaStudio, type StudioRecente, studiRecenti, unisci } from "@/lib/studiRecenti";
import { compattaSalvata, ICONA_COLONNA, salvaCompatta, TESTATA_COLONNA } from "@/lib/stileScheda";
import { GIU, NEUTRO, SU } from "@/lib/coloriGrafico";
import { Button } from "@/components/ui/button";
import { ElencoCasi } from "@/components/studio/ElencoCasi";
import { ModuloStudio } from "@/components/studio/ModuloStudio";
import { Avviso, Dettagli, Distribuzione, Riepilogo, RigaVerdetto, Scheletro, TabellaMisure, Titolo } from "@/components/studio/parti";
import { ICONA_MODELLO } from "@/lib/studioParti";
import { RisultatoCali, RisultatoPrimoPassaggio } from "@/components/studio/RisultatiNuovi";
import { GrigliaSensibilita } from "@/components/studio/Sensibilita";
import { RisultatoCono } from "@/components/studio/RisultatoCono";
import { RisultatoDopoSegnale } from "@/components/studio/RisultatoDopoSegnale";
import { RisultatoLegame } from "@/components/studio/RisultatoLegame";
import { RisultatoMultipli } from "@/components/studio/RisultatoMultipli";
import { getAlertKindMeta } from "@/lib/alertMeta";
import { Escursioni, GraficoPercorso, LegendaPercorso } from "@/components/studio/GraficoPercorso";
import { CalendarioRendimenti } from "@/components/stats/CalendarioRendimenti";
import { AvvisoVarianti, StudiSalvati } from "@/components/studio/Varianti";
import { CHIAVE_SALVATI, stessaDomanda } from "@/lib/studioVarianti";

/* ─── Studio: statistica storica di un simbolo (FA-157) ───────────────────
 *
 * Tre domande sul passato. Ogni risposta mette accanto al numero il caso base
 * (la stessa misura su tutte le finestre) e le finestre indipendenti, perche'
 * «dopo un calo del 10% ha fatto +3%» non dice niente se in un mese qualunque
 * ha fatto +2,5%. Lo stato vive nell'URL: un link riapre lo stesso studio. */

const DOPO_MAX = 10;

/* Le domande di partenza (D-81, rivista 2026-12-03): solo quelle la cui
 * condizione e' vera OGGI — un movimento insolito, un RSI oltre soglia, un
 * nuovo minimo — prima sulle posizioni aperte, poi sui mercati, poi sul
 * catalogo. Una domanda fissa descriveva quasi sempre una situazione che non
 * c'era. Il server le sceglie (`studio_domande_oggi`). */

const ORIGINE: Record<string, string> = { posizione: "In portafoglio", mercato: "Mercato", titolo: "Titolo" };

function Esempi({ onScegli }: { onScegli: (p: Record<string, string>) => void }) {
  const q = useQuery({
    queryKey: ["studio", "domande_di_oggi"],
    queryFn: ({ signal }) => studio.domandeDiOggi(signal),
    staleTime: 10 * 60_000,
    // Il server le calcola dietro (~1 minuto a freddo): finche' sono in
    // preparazione si richiede ogni 5 secondi.
    refetchInterval: (query) => (query.state.data?.in_preparazione ? 5000 : riprovaDaSola(query)),
  });
  const domande = q.data?.domande ?? [];
  const inPreparazione = (q.isLoading && !fallitaSenzaDati(q)) || q.data?.in_preparazione === true;
  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold">Cosa succede oggi</h2>
        <p className="text-sm text-muted-foreground">
          Domande su condizioni vere all&apos;ultima seduta: scegline una, oppure scrivi un simbolo a sinistra.
        </p>
      </div>
      <DatoFermo q={q} />
      {inPreparazione ? (
        <div className="space-y-2">
          {q.data?.in_preparazione && (
            <p className="text-xs text-muted-foreground" role="status">
              Sto guardando posizioni, mercati e catalogo all&apos;ultima seduta: serve circa un minuto.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-hidden>
            {[0, 1, 2].map((k) => <div key={k} className="h-[7.5rem] animate-pulse rounded-lg bg-muted/40" />)}
          </div>
        </div>
      ) : fallitaSenzaDati(q) ? (
        <QueryError message="delle domande di oggi" errore={q.error} onRetry={() => q.refetch()} isRetrying={q.isFetching} />
      ) : domande.length === 0 ? (
        <p className="text-sm text-muted-foreground">Oggi nessuna condizione insolita: niente da proporre.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {domande.map((d) => {
            const Icona = ICONA_MODELLO[d.parametri.modello] ?? LineChart;
            return (
              <button
                key={`${d.simbolo}-${d.tipo}`}
                type="button"
                onClick={() => onScegli(d.parametri)}
                className="group flex min-h-[7.5rem] flex-col gap-2 rounded-lg border bg-gradient-to-br from-muted/40 to-transparent p-3.5 text-left text-sm transition-[transform,border-color,background-color] hover:-translate-y-0.5 hover:border-primary/50 hover:bg-accent/40 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
              >
                <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <span className="grid h-6 w-6 place-items-center rounded-md bg-primary/10 text-primary">
                    <Icona className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  {ORIGINE[d.origine] ?? d.origine}
                  <span className="ml-auto font-mono normal-case tracking-normal text-foreground/70">{d.simbolo}</span>
                </span>
                <span className="leading-snug">{d.domanda}</span>
                <span className="mt-auto inline-flex w-fit items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                  <Radar className="h-3 w-3" aria-hidden />
                  {d.oggi}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Il colore di una barra: il verso solo se l'intervallo esclude lo zero (D-85). */
function coloreSeEsce(m: Misura): string {
  // F5: il verso solo per cio' che sopravvive alla correzione per famiglia;
  // senza il campo (risposte vecchie) vale l'intervallo che esclude lo zero.
  if (m.significativo === false) return NEUTRO;
  const iv = m.intervallo;
  if (!iv || (iv[0] <= 0 && iv[1] >= 0)) return NEUTRO;
  return (m.media ?? 0) >= 0 ? SU : GIU;
}

function Risultato({ p, onEsempio }: {
  p: ReturnType<typeof parametriDaUrl>;
  onEsempio: (p: Record<string, string>) => void;
}) {
  const orizzonteEvento = Math.min(p.orizzonte, DOPO_MAX);
  const sorpresa = sorpresaPer(p.tipo, p.sorpresa);
  // FA-203: chiesto il rapporto di un simbolo con se stesso (link a mano). Senza
  // questo la pagina risponderebbe in silenzio a un'altra domanda, sul prezzo.
  const rapportoImpossibile = p.su === "rapporto" && CON_RAPPORTO.includes(p.modello) && controSeStesso(p);
  const legameImpossibile = p.modello === "legame" && controSeStesso(p);
  const q = useQuery<Legame | DopoMovimento | DopoLivello | Stagionalita | Evento | PrimoPassaggio | Cali | Cono | DopoSegnaleOut | MultipliOut>({
    queryKey: ["studio", p.modello, p.simbolo, p.sedute, p.soglia, p.orizzonte, p.tipo, p.serie, p.sorpresa, p.condizione, p.contesto,
      p.lato, p.target, p.stop, p.netto, p.finestra, p.sogliaCali, p.detector, p.tono, usaRapporto(p), usaMultipli(p) ? simboliAltri(p).join(",") : ""],
    queryFn: ({ signal }) => {
      const netto = p.netto || undefined;
      if (p.modello === "stagionalita") return studio.stagionalita(p.simbolo, signal, netto);
      if (p.modello === "evento") {
        return studio.evento({ simbolo: p.simbolo, tipo: p.tipo, serie_macro: p.serie || undefined,
          orizzonte: orizzonteEvento, netto, sorpresa: sorpresa !== "tutte" ? sorpresa : undefined }, signal);
      }
      if (p.modello === "primo_passaggio") {
        return studio.primoPassaggio({ simbolo: p.simbolo, lato: p.lato, target_pct: p.target,
          stop_pct: p.stop, orizzonte: p.orizzonte }, signal);
      }
      if (p.modello === "dopo_segnale") {
        return studio.dopoSegnale({ simbolo: p.simbolo, detector: p.detector, tono: p.tono || undefined }, signal);
      }
      if (p.modello === "legame") {
        return studio.legame({ simbolo: p.simbolo, contro: riferimentoLegame(p), finestra: p.finestra }, signal);
      }
      if (p.modello === "cali") return studio.cali({ simbolo: p.simbolo, soglia_pct: p.sogliaCali }, signal);
      if (p.modello === "cono") return studio.cono({ simbolo: p.simbolo, orizzonte: p.orizzonte }, signal);
      const contesto = p.contesto || undefined;
      const su = usaRapporto(p) ? "rapporto" : undefined;
      if (usaMultipli(p)) {
        return studio.multipli({ simbolo: p.simbolo, altri: simboliAltri(p).join(","), modello: p.modello,
          ...(p.modello === "dopo_livello" ? { condizione: p.condizione } : { sedute: p.sedute, soglia_pct: p.soglia }),
          orizzonte: p.orizzonte, netto, su, contesto }, signal);
      }
      if (p.modello === "dopo_livello") {
        return studio.dopoLivello({ simbolo: p.simbolo, condizione: p.condizione, orizzonte: p.orizzonte, netto, su, contesto }, signal);
      }
      return studio.dopoMovimento({ simbolo: p.simbolo, sedute: p.sedute, soglia_pct: p.soglia,
        orizzonte: p.orizzonte, netto, su, contesto }, signal);
    },
    enabled: p.simbolo !== "" && !rapportoImpossibile && !legameImpossibile && (p.modello !== "evento" || p.tipo !== "macro" || p.serie !== ""),
    staleTime: 10 * 60_000,
    refetchInterval: riprovaDaSola,
  });
  const nonTrovato = useErrore404(JSON.stringify(p), q.error);
  if (p.simbolo === "") return <Esempi onScegli={onEsempio} />;
  if (rapportoImpossibile) {
    return (
      <p className="text-sm text-muted-foreground">
        Non si può fare il rapporto di {p.simbolo} con se stesso: scegli un simbolo diverso in «Contro».
      </p>
    );
  }
  if (legameImpossibile) {
    return (
      <p className="text-sm text-muted-foreground">
        {p.simbolo} contro se stesso non dice niente: scegli un simbolo diverso in «Contro».
      </p>
    );
  }
  if (!q.data && nonTrovato) {
    // D-82: un simbolo sconosciuto non e' un guasto del server.
    return (
      <p className="text-sm text-muted-foreground">
        {p.modello === "legame"
          ? `${nonTrovato.detail}.`
          : p.modello === "dopo_segnale"
          // FA-202: un mercato esiste, ma non ha segnali.
          ? `«${p.simbolo}» non è un titolo del catalogo: solo i titoli hanno segnali, i mercati no.`
          : p.netto && nonTrovato.detail.includes(p.netto)
          ? `${nonTrovato.detail}: scegli un altro riferimento.`
          : usaMultipli(p)
          ? nonTrovato.detail
          : `«${p.simbolo}» non è né nel catalogo né fra i mercati.`}
      </p>
    );
  }
  if (fallitaSenzaDati(q)) return <QueryError message="dello studio" errore={q.error} onRetry={q.refetch} isRetrying={q.isFetching} />;
  if (!q.data) return <div className="h-64 animate-pulse rounded-md bg-muted/40" aria-hidden />;
  // FA-226: la riga «Dati delle» sta sopra qualunque forma abbia il risultato.
  return <><DatoFermo q={q} />{disegna(q.data)}</>;

  function disegna(dati: NonNullable<typeof q.data>) {

  // FA-203: piu' simboli, una cella ciascuno.
  if (usaMultipli(p)) {
    const rapporto = usaRapporto(p);
    const contro = rapporto ? nomeRiferimento(p.netto) : undefined;
    const stato = CONDIZIONI.find((c) => c.id === p.condizione)?.label ?? p.condizione;
    const contesto = p.contesto ? CONTESTI.find((c) => c.id === p.contesto)?.label ?? p.contesto : null;
    const soggetto = rapporto ? `il rapporto fra ciascun simbolo e ${contro}` : "ciascun simbolo";
    return (
      <div className="space-y-3">
        <p className="text-sm">
          {p.modello === "dopo_livello"
            ? `${p.orizzonte} sedute dopo ogni volta che ${soggetto} è entrato ${stato} (il primo giorno, non ogni giorno dentro)`
            : `${p.orizzonte} sedute dopo ogni giorno in cui ${soggetto} si era mosso di ${sogliaInFrase(p.soglia)}${p.soglia < 0 ? " o peggio" : " o più"} in ${p.sedute} sedute`}
          {contesto ? `, solo con ${contesto} il giorno prima` : ""}
          {p.netto && !rapporto ? `, misurate in eccesso su ${nomeRiferimento(p.netto)}` : ""}.
          {rapporto && <span className="text-muted-foreground"> Un valore positivo significa che il simbolo ha battuto {contro}, non che è salito; ciascuno vale nella propria valuta.</span>}
        </p>
        <RisultatoMultipli r={dati as MultipliOut} orizzonte={p.orizzonte} rapportoCon={contro}
          linkDi={(simbolo) => `/studio?${urlDaParametri({ ...p, simbolo, altri: [] }).toString()}`} />
      </div>
    );
  }

  // FA-196, FA-198
  if (p.modello === "primo_passaggio") return <RisultatoPrimoPassaggio r={dati as PrimoPassaggio} orizzonte={p.orizzonte} />;
  if (p.modello === "cali") return <RisultatoCali r={dati as Cali} />;
  if (p.modello === "cono") return <RisultatoCono r={dati as Cono} />;
  if (p.modello === "legame") {
    return (
      <div className="space-y-4">
        <RisultatoLegame r={dati as Legame} />
        <AvvisoVarianti simbolo={p.simbolo} modello={p.modello} chiave={urlDaParametri(p).toString()} />
      </div>
    );
  }
  if (p.modello === "dopo_segnale") {
    return (
      <div className="space-y-4">
        <RisultatoDopoSegnale r={dati as DopoSegnaleOut} />
        <AvvisoVarianti simbolo={p.simbolo} modello={p.modello} chiave={urlDaParametri(p).toString()} />
      </div>
    );
  }

  if (p.modello === "dopo_movimento" || p.modello === "dopo_livello") {
    const livello = p.modello === "dopo_livello";
    const r = dati as DopoMovimento & DopoLivello;
    const stato = CONDIZIONI.find((c) => c.id === p.condizione)?.label ?? p.condizione;
    const contesto = r.contesto ? CONTESTI.find((c) => c.id === r.contesto?.nome)?.label ?? r.contesto.nome : null;
    // FA-203: chi si muove, in ogni frase della pagina.
    const rapporto = usaRapporto(p);
    const soggetto = rapporto ? `il rapporto ${p.simbolo}/${nomeRiferimento(p.netto)}` : p.simbolo;
    return (
      <Scheletro
        frase={<>
          {livello
            ? <>{p.orizzonte} sedute dopo ogni volta che {soggetto} è entrato {stato} (il primo giorno, non ogni giorno dentro)</>
            : <>{p.orizzonte} sedute dopo ogni giorno in cui {soggetto} si era mosso di {sogliaInFrase(p.soglia)}
              {p.soglia < 0 ? " o peggio" : " o più"} in {p.sedute} sedute</>}
          {contesto ? `, solo con ${contesto} il giorno prima` : ""}
          {p.netto && !rapporto ? `, misurate in eccesso su ${nomeRiferimento(p.netto)}` : ""}.
          {rapporto && r.sedute_comuni != null && r.dal && r.al && (
            <span className="text-muted-foreground">
              {" "}{r.sedute_comuni} sedute in comune, dal {giorno(r.dal)} al {giorno(r.al)}. Un +3% qui significa che {p.simbolo} ha
              battuto {nomeRiferimento(p.netto)}, non che {p.simbolo} è salito; ciascuno vale nella propria valuta.
            </span>
          )}
          {r.contesto && r.base_contesto && (
            <span className="text-muted-foreground">
              {" "}Il solo contesto, in ogni giorno, dà una mediana di {pct(r.base_contesto.mediana, 1)}: è il confronto per capire
              se conta la condizione o il contesto.
              {r.contesto.casi_esclusi_senza_dato > 0 && ` ${r.contesto.casi_esclusi_senza_dato} casi esclusi per mancanza del dato macro.`}
            </span>
          )}
        </>}
        verdetto={<>
          {livello && r.oggi && <StatoOggi oggi={r.oggi} soggetto={soggetto} stato={stato} />}
          {!livello && r.oggi && <CondizioneOggi oggi={r.oggi as NonNullable<DopoMovimento["oggi"]>} soggetto={soggetto} sedute={p.sedute} />}
          <RigaVerdetto c={r} finestre={r.condizione.finestre} />
          <AvvisoVarianti simbolo={p.simbolo} modello={p.modello} chiave={urlDaParametri(p).toString()} />
        </>}
        numeri={<>
          <Riepilogo cond={r.condizione} base={r.base} etichetta={`a ${p.orizzonte} sedute`} />
          {r.escursioni && r.condizione.casi > 0 && <Escursioni e={r.escursioni} base={r.escursioni_base} orizzonte={p.orizzonte} />}
        </>}
        grafico={r.percorso && r.percorso.length > 1 && r.condizione.casi > 0 ? (
          <>
            <Titolo>Percorso</Titolo>
            {/* FA-194: il percorso, non solo il punto d'arrivo. */}
            <GraficoPercorso percorso={r.percorso}
              etichetta={`Rendimento cumulato ${rapporto ? "del rapporto " + p.simbolo + "/" + nomeRiferimento(p.netto) : "di " + p.simbolo} nelle ${p.orizzonte} sedute dopo il movimento`} />
            <LegendaPercorso conSingoli={false} />
          </>
        ) : undefined}
        affianco={<Distribuzione cond={r.condizione} base={r.base} fasce={r.istogramma} />}
        dettagli={<>
          {!livello && (
            <GrigliaSensibilita simbolo={p.simbolo} sedute={p.sedute} soglia={p.soglia} orizzonte={p.orizzonte}
              netto={p.netto || undefined} su={rapporto ? "rapporto" : undefined} />
          )}
          <Dettagli titolo="Tabella completa">
            <TabellaMisure righe={[
              [livello ? "Dopo l'ingresso" : "Dopo il movimento", r.condizione],
              ["Base: tutte le finestre", r.base],
              ...(r.base_contesto ? [["Solo il contesto, ogni giorno", r.base_contesto] as [string, Misura]] : []),
            ]} />
          </Dettagli>
          {r.elenco_casi && (
            <ElencoCasi casi={r.elenco_casi} totale={r.condizione.casi} episodi={r.condizione.finestre}
              simbolo={p.simbolo} modello={p.modello} etichettaMossa={livello ? undefined : "Mossa"} />
          )}
        </>}
      />
    );
  }
  if (p.modello === "stagionalita") {
    const r = dati as Stagionalita;
    return (
      <Scheletro
        frase={<>
          Rendimento medio di {p.simbolo} per mese dell&apos;anno e per giorno della settimana
          {p.netto ? `, in eccesso su ${nomeRiferimento(p.netto)}` : ""}. Colorati solo i mesi e i giorni che reggono
          alla correzione per {r.confronti ?? 17} confronti: {r.sopravvissuti ?? 0} su {r.confronti ?? 17}.
        </>}
        grafico={<>
          <Titolo>Per mese</Titolo>
          {/* FA-195: un forest plot, ogni mese col suo intervallo. */}
          <div className="h-[220px] xl:h-[280px]">
            <GraficoSvg dati={r.mesi} x={(m) => m.mese} formatoY={(v) => pct(v, 1)}
              etichetta={`Rendimento medio per mese di ${p.simbolo}, con l'intervallo al 95%`}
              riferimenti={[{ y: 0, tratteggio: "2 2" }]}
              baffi={[{ chiave: "iv", da: (m) => m.intervallo?.[0], a: (m) => m.intervallo?.[1], colore: (m) => coloreSeEsce(m) }]}
              serie={[{ chiave: "media", nome: "Media", valore: (m) => m.media, colore: NEUTRO, tipo: "punti",
                colorePunto: (m) => coloreSeEsce(m) }]} />
          </div>
          <p className="text-xs text-muted-foreground">
            Punto: media del mese; barra: intervallo al 95%. Correzione di Benjamini-Hochberg su 12 mesi e 5 giorni:
            senza, uno ogni venti uscirebbe per caso.
          </p>
        </>}
        affianco={<>
          <Titolo>Per giorno della settimana</Titolo>
          <div className="h-[160px] xl:h-[280px]">
            <GraficoSvg dati={r.giorni} x={(g) => g.giorno} formatoY={(v) => pct(v, 2)}
              etichetta={`Rendimento medio per giorno della settimana di ${p.simbolo}, con l'intervallo al 95%`}
              riferimenti={[{ y: 0, tratteggio: "2 2" }]}
              baffi={[{ chiave: "iv", da: (g) => g.intervallo?.[0], a: (g) => g.intervallo?.[1], colore: (g) => coloreSeEsce(g) }]}
              serie={[{ chiave: "media", nome: "Media", valore: (g) => g.media, colore: NEUTRO, tipo: "punti",
                colorePunto: (g) => coloreSeEsce(g) }]} />
          </div>
        </>}
        dettagli={<>
          {/* FA-195: anni per mesi. Un mese «forte» per tre anni eccezionali si riconosce qui. */}
          {r.calendario && r.calendario.anni.length > 0 && (
            <CalendarioRendimenti calendario={r.calendario} titolo="Anno per anno" />
          )}
          <Dettagli titolo="Tabella per mese">
            <TabellaMisure righe={[...r.mesi.map((m) => [m.mese, m] as [string, Misura]), ["Tutti i mesi", r.base_mesi]]} />
          </Dettagli>
          <Dettagli titolo="Tabella per giorno della settimana">
            <TabellaMisure righe={[...r.giorni.map((g) => [g.giorno, g] as [string, Misura]), ["Tutte le sedute", r.base_giorni]]} />
          </Dettagli>
        </>}
      />
    );
  }
  const r = dati as Evento;
  if (r.eventi === 0 || r.a_orizzonte.casi === 0) {
    // FA-192: un messaggio solo. Prima un verdetto «0 finestre indipendenti»
    // e una tabella di trattini ripetevano tre volte la stessa assenza.
    return (
      <p className="text-sm text-muted-foreground">
        {r.tipo === "macro"
          ? sorpresa !== "tutte"
            ? `Nessun rilascio di ${p.serie} uscito ${sorpresa} il consenso si può misurare su ${p.simbolo}.`
            : `Nessun rilascio di ${p.serie} nella storia di ${p.simbolo}.`
          : sorpresa !== "tutte"
            ? `Nessuna trimestrale ${sorpresa === "battute" ? "battuta" : "mancata"} per ${p.simbolo}.`
            : `Nessuna trimestrale nota per ${p.simbolo}: lo studio sulle trimestrali vale per i titoli del catalogo.`}
        {r.consenso && <FraseConsenso c={r.consenso} />}
      </p>
    );
  }
  return (
    <Scheletro
      frase={<>
        {r.eventi} {p.tipo === "macro" ? `rilasci di ${p.serie}` : "trimestrali passate"}{SORPRESA_IN_FRASE[sorpresa]}
        {r.casi_misurati != null ? `, ${r.casi_misurati} ${p.tipo === "macro" ? "misurati" : "misurate"}` : ""}; percorso di {p.simbolo}
        {" "}dalla chiusura della seduta precedente{p.netto ? `, in eccesso su ${nomeRiferimento(p.netto)}` : ""}.
        {r.sorprese && (
          <span className="text-muted-foreground">
            {" "}In tutto {r.sorprese.battute} battute, {r.sorprese.mancate} mancate
            {r.sorprese.senza_stima > 0 ? `, ${r.sorprese.senza_stima} senza stima` : ""}.
            {" "}La stima è quella conservata dalla fonte, non per forza il consenso del giorno prima.
          </span>
        )}
        {r.consenso && <span className="text-muted-foreground"><FraseConsenso c={r.consenso} /></span>}
      </>}
      verdetto={<>
        <RigaVerdetto c={r} finestre={r.a_orizzonte.finestre} />
        <AvvisoVarianti simbolo={p.simbolo} modello={p.modello} chiave={urlDaParametri(p).toString()} />
      </>}
      numeri={<>
        <Riepilogo cond={r.a_orizzonte} base={r.base} etichetta={`a ${r.orizzonte} sedute`} />
        {r.escursioni && r.a_orizzonte.casi > 0 && <Escursioni e={r.escursioni} base={r.escursioni_base} orizzonte={r.orizzonte} />}
      </>}
      grafico={r.percorso.length > 1 ? (
        <>
          <Titolo>Percorso attorno all&apos;evento</Titolo>
          {/* FA-194 (D-86): banda, mediana e i singoli eventi, non solo la media. */}
          <GraficoPercorso percorso={r.percorso} singoli={r.singoli} conBase={false}
            giornoEvento={r.percorso.findIndex((s) => s.seduta === 0)}
            etichetta={`Rendimento di ${p.simbolo} attorno all'evento, per seduta, dalla chiusura precedente`} />
          <LegendaPercorso conSingoli={(r.singoli?.length ?? 0) > 0} conBase={false} />
          <p className="text-xs text-muted-foreground">
            {r.percorso[0].n ?? r.eventi} eventi in ogni seduta; la linea verticale è il giorno dell&apos;evento.
          </p>
        </>
      ) : undefined}
      affianco={<Distribuzione cond={r.a_orizzonte} base={r.base} fasce={r.istogramma} />}
      dettagli={<>
        <Dettagli titolo="Tabella completa">
          <TabellaMisure righe={[[`A ${r.orizzonte} sedute dall'evento`, r.a_orizzonte], ["Base: tutte le finestre", r.base]]} />
        </Dettagli>
        {r.elenco_casi && (
          <ElencoCasi casi={r.elenco_casi} totale={r.a_orizzonte.casi} episodi={r.a_orizzonte.finestre}
            simbolo={p.simbolo} modello={p.modello} />
        )}
      </>}
    />
  );
  }
}

/** L'intestazione del risultato (2026-12-01): il simbolo in grande e la
 *  domanda in etichette, su una fascia appena tinta del colore primario. */
function IntestazioneRisultato({ p }: { p: ReturnType<typeof parametriDaUrl> }) {
  const Icona = ICONA_MODELLO[p.modello] ?? LineChart;
  const modello = MODELLI.find((m) => m.id === p.modello)?.label;
  const rapporto = usaRapporto(p);
  const netto = !rapporto && p.netto && CON_NETTO.includes(p.modello) ? nomeRiferimento(p.netto) : null;
  const altri = usaMultipli(p) ? simboliAltri(p).join(", ") : null;
  return (
    <div className="relative border-b bg-gradient-to-r from-primary/[0.08] via-primary/[0.03] to-transparent px-4 py-3 xl:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
          <Icona className="h-[1.125rem] w-[1.125rem]" aria-hidden />
        </span>
        {/* Il nome accessibile e' la frase intera: il calcolo del nome toglie gli
            spazi ai bordi di ogni elemento, e «AAPL·Dopo un movimento» non si legge. */}
        <h2 className="min-w-0 text-lg font-bold tracking-tight"
          aria-label={`${p.simbolo} · ${modello}${netto ? ` · al netto di ${netto}` : ""}${rapporto ? ` · rapporto con ${nomeRiferimento(p.netto)}` : ""}${altri ? ` · con ${altri}` : ""}`}>
          <span className="font-mono">{p.simbolo}</span>
          <span className="text-muted-foreground" aria-hidden> · </span>
          <span>{modello}</span>
        </h2>
        <span className="flex flex-wrap gap-1.5 text-xs">
          <span className="rounded-full border bg-background/60 px-2 py-0.5 text-muted-foreground">{domanda(p).split(" · ").slice(1).join(" · ")}</span>
          {netto && <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-primary">al netto di {netto}</span>}
          {rapporto && <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-primary">rapporto con {nomeRiferimento(p.netto)}</span>}
          {altri && <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-primary">con {altri}</span>}
        </span>
        <CopiaLink />
      </div>
    </div>
  );
}

/** U3: lo stato e' tutto nell'URL, quindi il link e' lo studio. */
function CopiaLink() {
  const [copiato, setCopiato] = useState(false);
  const copia = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiato(true);
      window.setTimeout(() => setCopiato(false), 2000);
    } catch {
      // Appunti non disponibili (pagina non sicura o permesso negato): il link resta nella barra.
    }
  };
  return (
    <Button type="button" variant="ghost" size="sm" className="ml-auto h-7 gap-1 px-2 text-xs" onClick={copia}>
      {copiato ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Link2 className="h-3.5 w-3.5" aria-hidden />}
      {copiato ? "Copiato" : "Copia link"}
    </Button>
  );
}

/** G6, U3: gli ultimi studi, nella colonna della domanda che sotto il modulo
 *  restava vuota. Il corrente non si ripete. */
function Recenti({ lista, corrente }: { lista: StudioRecente[]; corrente: string }) {
  const altri = lista.filter((r) => r.query !== corrente);
  if (altri.length === 0) return null;
  return (
    <nav aria-label="Studi recenti" className="space-y-1.5 border-t pt-3">
      <span className={TESTATA_COLONNA}>
        <History className={ICONA_COLONNA} aria-hidden />
        Recenti
      </span>
      <ul className="space-y-0.5">
        {altri.map((r) => (
          <li key={r.query}>
            <Link to={`/studio?${r.query}`}
              className="block truncate rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
              {r.testo}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const SORPRESA_IN_FRASE: Record<ParametriStudio["sorpresa"], string> = {
  tutte: "", battute: " battute (EPS reale pari o sopra la stima)", mancate: " mancate (EPS reale sotto la stima)",
  sopra: " usciti sopra il consenso", sotto: " usciti sotto il consenso",
};

/** FA-204: da quando c'e' il consenso, e come si dividono i rilasci. Prima di
 *  quella data non c'e' e non si stima. */
function FraseConsenso({ c }: { c: NonNullable<Evento["consenso"]> }) {
  if (!c.dal) return <>{" "}Nessun rilascio di questa serie ha un consenso abbinato: non si può dire quali siano usciti sopra o sotto.</>;
  return (
    <>{" "}Con consenso dal {giorno(c.dal)}: {c.sopra} sopra, {c.in_linea} in linea, {c.sotto} sotto, {c.senza_consenso} senza
      (quelli precedenti, quelli non ancora usciti e quelli senza stima).</>
  );
}

/** F1: la condizione dello studio e' vera oggi? Se si', i casi descrivono la
 *  situazione di adesso; se no, una che adesso non c'e'. */
function CondizioneOggi({ oggi, soggetto, sedute }: {
  oggi: { data: string; mossa: number; dentro: boolean }; soggetto: string; sedute: number;
}) {
  const quando = giorno(oggi.data);
  return oggi.dentro ? (
    <Avviso titolo="La condizione è vera oggi" livello="esce" icona={Radar}>
      {" "}— {soggetto} ha fatto <span className="font-semibold tabular-nums">{pct(oggi.mossa, 1)}</span> nelle
      ultime {sedute} sedute (al {quando}): i casi qui sotto descrivono situazioni come quella di adesso.
    </Avviso>
  ) : (
    <p className="text-xs text-muted-foreground">
      Oggi la condizione non c&apos;è: {soggetto} ha fatto <span className="tabular-nums">{pct(oggi.mossa, 1)}</span> nelle
      ultime {sedute} sedute (al {quando}).
    </p>
  );
}

/** F4: il prezzo e' nello stato oggi? `valore` e' l'RSI o uno scarto. */
function StatoOggi({ oggi, soggetto, stato }: {
  oggi: { data: string; dentro: boolean; valore: number | null }; soggetto: string; stato: string;
}) {
  const testo = `${soggetto} oggi (al ${giorno(oggi.data)}) ${oggi.dentro ? "è" : "non è"} ${stato}.`;
  return oggi.dentro ? (
    <Avviso titolo="Lo stato c'è oggi" livello="esce" icona={Radar}>
      {" "}— {testo} I casi contano solo il primo giorno di ogni ingresso.
    </Avviso>
  ) : (
    <p className="text-xs text-muted-foreground">{testo}</p>
  );
}

/** «2/3/2020» da «2020-03-02», senza passare da un fuso orario. */
function giorno(iso: string): string {
  const [a, m, g] = iso.split("-");
  return `${Number(g)}/${Number(m)}/${a}`;
}

/** La domanda in una riga (modulo chiuso, recenti, nome dello studio salvato):
 *  il riferimento ne fa parte, o due domande diverse avrebbero lo stesso nome. */
function riassunto(p: ReturnType<typeof parametriDaUrl>): string {
  return riassuntoDelSimbolo(p) + inConfronto(p);
}

function inConfronto(p: ReturnType<typeof parametriDaUrl>): string {
  return usaMultipli(p) ? ` · con ${simboliAltri(p).join(", ")}` : "";
}

function riassuntoDelSimbolo(p: ReturnType<typeof parametriDaUrl>): string {
  if (usaRapporto(p)) return `${domanda(p)} · rapporto con ${nomeRiferimento(p.netto)}`;
  if (p.netto && CON_NETTO.includes(p.modello)) return `${domanda(p)} · al netto di ${nomeRiferimento(p.netto)}`;
  return domanda(p);
}

function domanda(p: ReturnType<typeof parametriDaUrl>): string {
  if (p.modello === "stagionalita") return `${p.simbolo} · stagionalità`;
  if (p.modello === "primo_passaggio") return `${p.simbolo} · +${p.target}% / −${p.stop}% · ${p.orizzonte} sedute`;
  if (p.modello === "cali") return `${p.simbolo} · cali oltre il ${p.sogliaCali}%`;
  if (p.modello === "cono") return `${p.simbolo} · cono a ${p.orizzonte} sedute`;
  if (p.modello === "legame") return `${p.simbolo} · legame con ${nomeRiferimento(riferimentoLegame(p))} · ${p.finestra} sedute`;
  if (p.modello === "dopo_segnale") {
    const verso = p.tono === "bull" ? "rialzisti" : p.tono === "bear" ? "ribassisti" : "nei due versi";
    return `${p.simbolo} · dopo ${getAlertKindMeta(`signal:${p.detector}`).label} · ${verso}`;
  }
  if (p.modello === "dopo_livello") return `${p.simbolo} · entrato ${CONDIZIONI.find((c) => c.id === p.condizione)?.label ?? p.condizione} · ${p.orizzonte} sedute`;
  if (p.modello === "evento") {
    const s = sorpresaPer(p.tipo, p.sorpresa);
    const macro = s === "tutte" ? `rilasci ${p.serie}` : `rilasci ${p.serie} ${s} il consenso`;
    const trim = s === "tutte" ? "trimestrali" : `trimestrali ${s}`;
    return `${p.simbolo} · ${p.tipo === "macro" ? macro : trim} · ${Math.min(p.orizzonte, DOPO_MAX)} sedute`;
  }
  return `${p.simbolo} · ${sogliaInFrase(p.soglia)} in ${p.sedute} · ${p.orizzonte} sedute`;
}

/** Il nome di uno studio salvato ha un tetto sul server (`NOME_MAX`). */
const NOME_MAX = 120;

/** Il riassunto nei limiti del server: si accorcia la domanda, non l'elenco
 *  dei simboli, che e' cio' che distingue due confronti. */
function nomeSalvabile(p: ReturnType<typeof parametriDaUrl>): string {
  const nome = riassunto(p);
  if (nome.length <= NOME_MAX) return nome;
  const coda = inConfronto(p);
  return `${riassuntoDelSimbolo(p).slice(0, NOME_MAX - coda.length - 1)}…${coda}`;
}

const CHIAVE_DOMANDA_CHIUSA = "studio.domandaChiusa";

export default function StudioPage() {
  const [sp, setSp] = useSearchParams();
  const p = parametriDaUrl(sp);
  const [bozza, setBozza] = useState(p);
  const isPhone = useIsPhone();
  // FA-192: su telefono, a studio calcolato, il modulo si chiude in una riga
  // e il risultato sale nel primo schermo (D-87). Si riapre con «Modifica».
  const [moduloAperto, setModuloAperto] = useState(false);
  const chiuso = isPhone && p.simbolo !== "" && !moduloAperto;
  // D-82: il modulo segue l'URL. «Indietro» del browser cambiava il risultato
  // e lasciava il modulo sulla domanda di prima. Aggiornato in render, non in
  // un effetto (la regola dei hook gatta set-state-in-effect).
  // `storia` (FA-208) apre una sezione del risultato, non cambia la domanda:
  // senza toglierlo, aprirla cancellerebbe la bozza non ancora calcolata.
  const soloDomanda = new URLSearchParams(sp);
  soloDomanda.delete("storia");
  const chiaveUrl = soloDomanda.toString();
  const [urlPrec, setUrlPrec] = useState(chiaveUrl);
  const voce = (q: URLSearchParams): StudioRecente | null => {
    const pp = parametriDaUrl(q);
    // Una domanda impossibile non entra nei recenti: la riaprirebbe come un'altra.
    const impossibile = pp.su === "rapporto" && controSeStesso(pp);
    return pp.simbolo === "" || impossibile ? null : { query: urlDaParametri(pp).toString(), testo: riassunto(pp) };
  };
  // U3: la lista a schermo si aggiorna in render (pura), la scrittura nel
  // browser in un effetto che non tocca lo stato.
  const [recenti, setRecenti] = useState<StudioRecente[]>(() => {
    const v = voce(sp);
    return v ? unisci(v, studiRecenti()) : studiRecenti();
  });
  if (chiaveUrl !== urlPrec) {
    setUrlPrec(chiaveUrl);
    setBozza(parametriDaUrl(sp));
    const v = voce(sp);
    if (v) setRecenti((l) => unisci(v, l));
  }
  const correnteRecente = voce(sp);
  const queryCorrente = correnteRecente?.query ?? "";
  const testoCorrente = correnteRecente?.testo ?? "";
  useEffect(() => {
    if (queryCorrente) ricordaStudio({ query: queryCorrente, testo: testoCorrente });
  }, [queryCorrente, testoCorrente]);

  const calcola = () => {
    setSp(urlDaParametri(bozza));
    setModuloAperto(false);
  };

  // FA-200: «Salva» tiene la domanda del modulo, col riassunto come nome.
  const qc = useQueryClient();
  const salva = useMutation({
    mutationFn: () => {
      const url = urlDaParametri(bozza);
      return studio.salva({ nome: nomeSalvabile(bozza), simbolo: url.get("simbolo") ?? "", modello: bozza.modello,
        parametri: Object.fromEntries(url) });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHIAVE_SALVATI }),
  });
  const salvati = useQuery({ queryKey: CHIAVE_SALVATI, queryFn: ({ signal }) => studio.salvati(signal) });
  const urlBozza = urlDaParametri(bozza);
  const giaSalvato = (salvati.data ?? []).some((s) => stessaDomanda(s.parametri, urlBozza));
  const erroreSalva = salva.error instanceof ApiError ? salva.error.detail : salva.error ? String(salva.error) : null;

  // 2026-12-03: la colonna della domanda si chiude verso sinistra e il
  // risultato prende tutta la larghezza. Solo da lg: sotto e' una colonna sola.
  const [domandaChiusa, setDomandaChiusa] = useState(() => compattaSalvata(CHIAVE_DOMANDA_CHIUSA));
  const chiudiDomanda = (v: boolean) => {
    setDomandaChiusa(v);
    salvaCompatta(CHIAVE_DOMANDA_CHIUSA, v);
  };
  const ristretta = domandaChiusa && !isPhone;

  return (
    <div className="space-y-4">
      <TitoloPagina icona={FlaskConical} titolo="Studio"
        descrizione="Come si è comportato un titolo o un mercato dopo un evento o un segnale, contro un termine di paragone." />
      {/* FA-199: da lg due colonne, la domanda ferma a sinistra e il risultato
          a destra; sotto, una colonna sola. Il risultato e' alto al massimo
          quanto la finestra e scorre al suo interno. ⚠️ Classi letterali: il
          purger di Tailwind non vede una griglia composta a runtime. */}
      <div className={cn(
        "space-y-4 lg:grid lg:items-start lg:gap-4 lg:space-y-0",
        ristretta
          ? "lg:grid-cols-[2.75rem_minmax(0,1fr)]"
          : "lg:grid-cols-[460px_minmax(0,1fr)] 2xl:grid-cols-[520px_minmax(0,1fr)]",
      )}>
        {ristretta ? (
          <Card className="hidden lg:sticky lg:top-0 lg:flex lg:justify-center lg:py-3">
            <button type="button" onClick={() => chiudiDomanda(false)}
              aria-label="Mostra la domanda" title="Mostra la domanda"
              className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
              <PanelLeftOpen className="h-4 w-4" aria-hidden />
            </button>
          </Card>
        ) : (
          <Card className="lg:sticky lg:top-0 lg:max-h-[calc(100dvh-10.5rem)] lg:overflow-y-auto">
            <CardContent className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className={TESTATA_COLONNA}>
                  <FlaskConical className={ICONA_COLONNA} aria-hidden />
                  La domanda
                </span>
                <button type="button" onClick={() => chiudiDomanda(true)}
                  aria-label="Nascondi la domanda" title="Nascondi la domanda"
                  className="hidden h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground lg:grid">
                  <PanelLeftClose className="h-4 w-4" aria-hidden />
                </button>
              </div>
              {chiuso ? (
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate font-medium">{riassunto(p)}</span>
                  <Button type="button" variant="outline" size="sm" onClick={() => setModuloAperto(true)}>Modifica</Button>
                </div>
              ) : (
                <ModuloStudio bozza={bozza} onBozza={setBozza} onCalcola={calcola}
                  onSalva={() => salva.mutate()} salvando={salva.isPending} salvato={giaSalvato}
                  erroreSalva={erroreSalva} />
              )}
              {!chiuso && <StudiSalvati />}
              {!chiuso && <Recenti lista={recenti} corrente={queryCorrente} />}
            </CardContent>
          </Card>
        )}
        <Card className="overflow-hidden lg:flex lg:max-h-[calc(100dvh-10.5rem)] lg:flex-col">
          {/* D-87: il risultato ripete la domanda, cosi' un link condiviso non
              apre tabelle senza il titolo che le ha prodotte. */}
          {p.simbolo !== "" && <IntestazioneRisultato p={p} />}
          <CardContent className="space-y-3 p-4 lg:min-h-0 lg:overflow-y-auto xl:p-5">
            <Risultato
              p={p}
              onEsempio={(q) => {
                const n = new URLSearchParams(q);
                setSp(n);
                setBozza(parametriDaUrl(n));
              }}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
