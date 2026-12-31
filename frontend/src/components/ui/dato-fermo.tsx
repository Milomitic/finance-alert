import { RefreshCw } from "lucide-react";

/** Cio' che serve di una query di React Query. */
export interface QueryFerma {
  isRefetchError: boolean;
  isFetching: boolean;
  dataUpdatedAt: number;
  refetch: () => unknown;
}

/** «Dati delle 14:46 · aggiornamento non riuscito · Riprova» (FA-226): il
 *  contenuto resta a schermo, e questa riga dice di quando e'. Si mette UNA
 *  volta per pagina. */
export function DatoFermo({ q }: { q: QueryFerma }) {
  if (!q.isRefetchError) return null;
  return (
    <div role="status" className="flex min-h-7 flex-wrap items-center gap-x-2 text-xs text-amber-700 dark:text-amber-300">
      <span>Dati delle {new Date(q.dataUpdatedAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })} · aggiornamento non riuscito</span>
      <button type="button" onClick={() => q.refetch()} disabled={q.isFetching}
        className="inline-flex min-h-6 items-center gap-1 font-semibold underline underline-offset-2 disabled:opacity-50">
        <RefreshCw className={q.isFetching ? "h-3 w-3 animate-spin" : "h-3 w-3"} aria-hidden />
        Riprova
      </button>
    </div>
  );
}
