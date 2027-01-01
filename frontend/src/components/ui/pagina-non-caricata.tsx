import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";

import { Card, CardContent } from "@/components/ui/card";
import { QueryError } from "@/components/ui/query-error";

/** Una pagina di dettaglio senza niente da mostrare (FA-249): «non c'è» solo
 *  quando il server l'ha detto (404), altrimenti il guasto con «Riprova». Il
 *  ritorno all'elenco resta in tutti e due i casi. */
export function PaginaNonCaricata({ ritorno, assente, cerca, cosa, errore, onRetry, isRetrying }: {
  ritorno: { a: string; testo: string };
  assente: string | null;
  cerca: string;
  cosa: string;
  errore: unknown;
  onRetry: () => void;
  isRetrying: boolean;
}) {
  return (
    <div className="space-y-3">
      <Link to={ritorno.a} className="inline-flex min-h-6 items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {ritorno.testo}
      </Link>
      <Card>
        <CardContent className="p-6">
          {assente ? (
            <div className="space-y-2 text-sm">
              <p className="text-destructive">{assente}</p>
              <Link to={ritorno.a} className="font-semibold underline underline-offset-2">{cerca}</Link>
            </div>
          ) : (
            <QueryError message={cosa} errore={errore} onRetry={onRetry} isRetrying={isRetrying} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
