import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import type { Alert } from "@/api/types";
import { useAlert } from "@/hooks/useAlerts";

/* ─── Il segnale aperto sta nell'indirizzo (FA-228) ───────────────────────
 *
 * `?segnale=<id>`: indietro chiude la finestra, un indirizzo copiato riapre lo
 * stesso segnale. ⚠️ Lo legge questo hook UNA volta per pagina, non la
 * finestra: la aprono piu' componenti e piu' copie montate reagirebbero
 * insieme. La voce di cronologia che apre e' marcata nel suo stato: solo di
 * quella la chiusura torna indietro, e lo scorrimento non riparte dall'alto.
 */
const CHIAVE = "segnale";

export function useSegnaleAperto() {
  const [params, setParams] = useSearchParams();
  const { state, key } = useLocation();
  const navigate = useNavigate();
  const grezzo = params.get(CHIAVE);
  const id = grezzo != null && /^\d+$/.test(grezzo) ? Number(grezzo) : null;

  // La riga da cui si e' aperto: si mostra subito, senza una seconda richiesta.
  const [scelto, setScelto] = useState<Alert | null>(null);
  const daRiga = id != null && scelto?.id === id ? scelto : null;
  const q = useAlert(daRiga ? null : id);
  // Passando al segnale opposto resta a schermo il precedente finche' arriva
  // l'altro, invece di chiudere e riaprire la finestra.
  const [mostrato, setMostrato] = useState<Alert | null>(null);
  const alert = id == null ? null : daRiga ?? q.data ?? mostrato;
  if (alert !== mostrato) setMostrato(alert);

  /* ⚠️ Due gesti possono arrivare prima del disegno successivo (la finestra o
   * la riga restano toccabili), e «Archivia» chiude quando il server risponde,
   * cioe' quando forse si e' gia' altrove. Senza memoria, ogni chiamata in piu'
   * era un passo indietro in piu', fino a uscire dalla pagina. */
  const qui = useRef({ id, state });
  const inVolo = useRef<"apri" | "chiudi" | null>(null);
  useLayoutEffect(() => {
    qui.current = { id, state };
    inVolo.current = null;
  }, [id, state, key]);

  const vai = (nuovo: number | null, opzioni: { replace?: boolean; state?: unknown }) =>
    setParams((correnti) => {
      const p = new URLSearchParams(correnti);
      if (nuovo == null) p.delete(CHIAVE);
      else p.set(CHIAVE, String(nuovo));
      return p;
    }, opzioni);
  /** Toglie il parametro senza tornare indietro. */
  const lascia = () => vai(null, { replace: true });

  const chiudi = () => {
    // Solo il segnale di QUESTO disegno, e una volta sola.
    if (id == null || qui.current.id !== id || inVolo.current === "chiudi") return;
    inVolo.current = "chiudi";
    if ((qui.current.state as { segnaleAggiunto?: boolean } | null)?.segnaleAggiunto) navigate(-1);
    else lascia();
  };

  // Un indirizzo che punta a un segnale che non c'e' piu'.
  const inesistente = (q.error as { status?: number } | null)?.status === 404;
  useEffect(() => {
    if (inesistente) chiudi();
    // Solo quando diventa inesistente: `chiudi` cambia a ogni disegno.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inesistente]);

  // L'altro segnale non si carica: l'indirizzo torna a quello che si vede.
  const nonArrivato = q.isError && !inesistente && mostrato != null && id != null && mostrato.id !== id;
  useEffect(() => {
    if (nonArrivato) vai(mostrato.id, { replace: true, state });
    // Come sopra: conta solo il momento in cui fallisce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonArrivato]);

  return {
    id,
    alert,
    inAttesa: id != null && q.isFetching,
    apri(segnale: number | Alert) {
      if (typeof segnale !== "number") setScelto(segnale);
      const nuovo = typeof segnale === "number" ? segnale : segnale.id;
      const aperto = qui.current.id != null;
      const giaChiesto = inVolo.current === "apri";
      inVolo.current = "apri";
      // Con un segnale gia' chiesto non si aggiunge un secondo passo.
      vai(nuovo, aperto || giaChiesto
        ? { replace: true, state: aperto ? qui.current.state : { segnaleAggiunto: true } }
        : { state: { segnaleAggiunto: true } });
    },
    /** Un altro segnale al posto di questo: nessun passo in piu'. */
    sostituisci(altro: number) {
      vai(altro, { replace: true, state });
    },
    chiudi,
    lascia,
  };
}
