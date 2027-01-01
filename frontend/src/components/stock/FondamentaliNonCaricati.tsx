import { messaggioErrore } from "@/lib/errori";

/** La riga corta delle schede che leggono i fondamentali (FA-249). Il messaggio
 *  pieno con «Riprova» sta nella scheda Fundamentals (e nel profilo): quattro
 *  schede con la stessa query direbbero quattro volte lo stesso guasto.
 *  `status` e non `alert`, per lo stesso motivo a voce. */
export function FondamentaliNonCaricati({ errore }: { errore: unknown }) {
  const causa = messaggioErrore(errore);
  return (
    <p role="status" className="py-3 text-center text-xs text-destructive">
      Fondamentali non caricati.{causa && <span className="block text-muted-foreground">{causa}</span>}
    </p>
  );
}
