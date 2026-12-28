import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";

import { QueryError } from "@/components/ui/query-error";
import { scartaDatiPrivati, useMe } from "@/hooks/useAuth";
import { riarmaRicarica } from "@/lib/ricaricaDopoRilascio";

/** Ogni quanto si riprova quando il server non risponde all'apertura: un
 *  rilascio lo ferma per circa un minuto, e la pagina deve tornare da sola. */
const RIPROVA_MS = 5_000;

export default function ProtectedRoute({ children }: { children: ReactNode }) {
  const { data, error, errorUpdateCount, isFetching, isPaused, refetch } = useMe();
  const location = useLocation();
  const qc = useQueryClient();

  const sessioneFinita = data === null;
  // `errorUpdateCount` e non `isError`: senza dati ogni nuovo tentativo riporta
  // lo stato ad «in attesa», e la schermata lampeggerebbe a ogni giro.
  const nonRisponde = data === undefined && (errorUpdateCount > 0 || isPaused);

  useEffect(() => {
    if (sessioneFinita) scartaDatiPrivati(qc);
  }, [sessioneFinita, qc]);

  useEffect(() => {
    if (!nonRisponde) return;
    // `cancelRefetch: false`: una risposta lenta va aspettata, non annullata
    // dal giro dopo, o un server lento non riuscirebbe mai a rispondere.
    const t = window.setInterval(() => void refetch({ cancelRefetch: false }), RIPROVA_MS);
    // Il server e' tornato, forse con una versione nuova. ⚠️ Si ascolta la
    // RISPOSTA, da qualunque strada arrivi, e non la pulizia di questo effetto:
    // la pagina e' `lazy()` sotto un Suspense che sta sopra la guardia, e la
    // pulizia girerebbe solo dopo che il chunk vecchio e' gia' fallito.
    const smetti = qc.getQueryCache().subscribe((e) => {
      if (e.type === "updated" && e.action.type === "success" && e.query.queryKey[0] === "me") riarmaRicarica();
    });
    return () => {
      window.clearInterval(t);
      smetti();
    };
  }, [nonRisponde, refetch, qc]);

  if (sessioneFinita) {
    // La pagina di partenza viaggia nello stato: dopo l'accesso si torna li'
    // (D-89), non sempre alla dashboard.
    return <Navigate to="/login" replace state={{ da: location }} />;
  }
  // Un utente gia' noto resta sulla sua pagina anche se l'ultima verifica e'
  // fallita: un errore del server non e' una disconnessione.
  if (data) return <>{children}</>;
  if (nonRisponde) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-md flex-col justify-center gap-3 p-6">
        <h1 className="text-lg font-semibold">Il server non risponde</h1>
        <p className="text-sm text-muted-foreground">
          Può essere un aggiornamento in corso o la connessione. La pagina riprova da sola ogni pochi secondi.
        </p>
        <QueryError
          message="della sessione"
          errore={error}
          onRetry={() => void refetch()}
          isRetrying={isFetching && !isPaused}
        />
      </main>
    );
  }
  // Lo stesso spinner del caricamento delle rotte (`App.tsx`): un solo
  // aspetto per lo stesso momento d'attesa.
  return (
    <div className="flex min-h-[40vh] items-center justify-center" role="status" aria-label="Caricamento">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}
