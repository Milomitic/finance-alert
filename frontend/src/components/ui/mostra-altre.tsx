import { Button } from "@/components/ui/button";
import { PASSO_ELENCO } from "@/lib/elenchi";

/** In fondo a un elenco a tappe: il comando per le voci successive, sempre col
 *  totale. A elenco finito resta il totale; un elenco corto non mostra niente.
 *  `coda` dice che cos'e' quel numero: «in tutto» solo se l'elenco e' completo,
 *  non quando il server ne manda una parte. */
export function MostraAltre({
  mostrate,
  totale,
  iniziali,
  coda = "in tutto",
  onAltre,
}: {
  mostrate: number;
  totale: number;
  iniziali: number;
  coda?: string;
  onAltre: () => void;
}) {
  if (totale <= iniziali) return null;
  const restanti = totale - mostrate;
  if (restanti <= 0) {
    return <p className="py-2 text-center text-xs text-muted-foreground">{totale} {coda}</p>;
  }
  const comando =
    restanti >= PASSO_ELENCO
      ? `Mostra altre ${PASSO_ELENCO}`
      : restanti === 1
        ? "Mostra l'altra"
        : `Mostra le altre ${restanti}`;
  return (
    <Button type="button" variant="outline" size="sm" className="w-full" onClick={onAltre}>
      {comando} ({totale} {coda})
    </Button>
  );
}
