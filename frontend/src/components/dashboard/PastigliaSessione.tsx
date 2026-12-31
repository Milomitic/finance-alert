import { MarketStateBadge, type MarketPhase } from "@/components/dashboard/MarketStateBadge";
import { useFermo } from "@/hooks/useFermo";
import { faseMostrata } from "@/lib/marketPhase";

/** La pastiglia accanto a «Wall Street aperta» (FA-225): la sessione la dice
 *  l'orologio, «LIVE» solo i dati. Senza una quotazione non si dice niente, con
 *  risposte vecchie «FERMO». E' un componente suo perche' il suo orologio non
 *  ridisegni tutta la fascia. */
export function PastigliaSessione({ fase, haQuotazioni, aggiornatoA }: {
  fase: MarketPhase;
  haQuotazioni: boolean;
  aggiornatoA: number;
}) {
  const fermo = useFermo(aggiornatoA);
  // A mercato chiuso lo dice gia' il titolo.
  if (fase === "closed" || !haQuotazioni) return null;
  const mostrata = faseMostrata(fase, fermo);
  return <MarketStateBadge phase={mostrata} fermoDa={mostrata === "stale" ? aggiornatoA : null} />;
}
