import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { priceAlerts } from "@/api/priceAlerts";
import type { PriceAlertCreate, PriceAlertUpdate } from "@/api/types";

export function useStockPriceAlerts(ticker: string) {
  return useQuery({
    queryKey: ["price-alerts", ticker],
    queryFn: ({ signal }) => priceAlerts.list(ticker, signal),
    staleTime: 10_000,
  });
}

export function useCreatePriceAlert(ticker: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PriceAlertCreate) => priceAlerts.create(ticker, body),
    // La finestra non aspetta la rilettura dell'elenco, e senza rete la
    // richiesta fallisce subito invece di restare in pausa senza dire niente.
    networkMode: "always",
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["price-alerts", ticker] }); },
  });
}

export function useUpdatePriceAlert(ticker: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: PriceAlertUpdate }) =>
      priceAlerts.update(id, body),
    // La finestra non aspetta la rilettura dell'elenco, e senza rete la
    // richiesta fallisce subito invece di restare in pausa senza dire niente.
    networkMode: "always",
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["price-alerts", ticker] }); },
  });
}

export function useDeletePriceAlert(ticker: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => priceAlerts.remove(id),
    // La finestra non aspetta la rilettura dell'elenco, e senza rete la
    // richiesta fallisce subito invece di restare in pausa senza dire niente.
    networkMode: "always",
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["price-alerts", ticker] }); },
  });
}
