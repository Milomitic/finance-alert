import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Card, CardContent } from "@/components/ui/card";

/** Il confine d'errore di una scheda sola (FA-249): un dato che la fa lanciare
 *  non porta via la pagina. `muto` per strisce e note, che spariscono.
 *
 *  «Riprova» richiede i dati E cambia la `key`: il confine non si azzera da
 *  solo, e coi dati di prima in memoria ricadrebbe. */
export function ConfineScheda({ children, muto = false }: { children: ReactNode; muto?: boolean }) {
  const qc = useQueryClient();
  const [tentativo, setTentativo] = useState(0);
  const riprova = async () => {
    // La scheda caduta e' smontata: le sue query non hanno osservatori, e
    // `invalidateQueries` da sola le lascerebbe col dato che l'ha fatta cadere.
    qc.removeQueries({ type: "inactive" });
    await qc.invalidateQueries();
    setTentativo((n) => n + 1);
  };
  return (
    <ErrorBoundary
      key={tentativo}
      label="scheda"
      fallback={muto ? null : (
        <Card className="h-full min-h-24">
          <CardContent role="alert" className="flex flex-wrap items-center gap-x-3 p-4 text-sm text-destructive">
            Questa scheda non si è caricata.
            <button type="button" onClick={() => void riprova()} className="min-h-6 font-semibold underline underline-offset-2">
              Riprova
            </button>
          </CardContent>
        </Card>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
