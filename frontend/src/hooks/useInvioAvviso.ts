import type { PriceAlert, PriceAlertCreate } from "@/api/types";
import { useCreatePriceAlert, useDeletePriceAlert, useUpdatePriceAlert } from "@/hooks/useStockPriceAlerts";
import { messaggioErrore } from "@/lib/errori";

function frase(cosa: string, errore: unknown): string {
  const motivo = messaggioErrore(errore) ?? "Qualcosa è andato storto.";
  const invito = /riprova|accedi/i.test(motivo) ? "" : " Riprova.";
  return `${cosa}: ${motivo.charAt(0).toLowerCase()}${motivo.slice(1)}${invito}`;
}

/** L'invio dalla finestra dell'avviso di prezzo (FA-222): si chiude solo a
 *  conferma del server, e un rifiuto resta scritto li'. */
export function useInvioAvviso(ticker: string, inModifica: PriceAlert | null, chiudi: () => void) {
  const crea = useCreatePriceAlert(ticker);
  const modifica = useUpdatePriceAlert(ticker);
  const elimina = useDeletePriceAlert(ticker);
  const inviando = crea.isPending || modifica.isPending || elimina.isPending;

  const azzera = () => {
    crea.reset();
    modifica.reset();
    elimina.reset();
  };
  const chiuso = () => {
    azzera();
    chiudi();
  };

  return {
    inviando,
    eliminando: elimina.isPending,
    errore: elimina.error
      ? frase("Avviso non eliminato", elimina.error)
      : modifica.error
        ? frase("Avviso non salvato", modifica.error)
        : crea.error
          ? frase("Avviso non creato", crea.error)
          : null,
    invia: (body: PriceAlertCreate) => {
      azzera();
      if (inModifica) modifica.mutate({ id: inModifica.id, body }, { onSuccess: chiuso });
      else crea.mutate(body, { onSuccess: chiuso });
    },
    elimina: (id: number) => {
      azzera();
      elimina.mutate(id, { onSuccess: chiuso });
    },
    // Durante l'invio non si chiude: il rifiuto andrebbe perso.
    annulla: () => {
      if (!inviando) chiuso();
    },
  };
}
