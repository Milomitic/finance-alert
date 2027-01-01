import { useDeferredValue, type ReactNode } from "react";

/** Il contenuto arriva al disegno successivo: il primo resta leggero, e la
 *  finestra si apre senza aspettarlo (FA-228). `riserva` tiene lo spazio. */
export function Dopo({ children, riserva = null }: { children: ReactNode; riserva?: ReactNode }) {
  const pronto = useDeferredValue(true, false);
  return pronto ? children : riserva;
}
