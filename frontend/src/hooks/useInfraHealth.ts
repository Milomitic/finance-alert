import { api } from "@/api/client";
import type { CorsaCiOut } from "@/api/schema.gen";
import { useQuery } from "@tanstack/react-query";

import { fetchInfraHealth } from "@/api/platformHealth";

/** Cluster + observability rollup from Prometheus. Polls on the same rhythm
 *  as the rest of the Salute page; the endpoint is a handful of instant
 *  queries with a 3s deadline, so it is cheap but not free. */
export function useInfraHealth() {
  return useQuery({
    queryKey: ["platform", "infra"],
    queryFn: ({ signal }) => fetchInfraHealth(signal),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

/** L'ultima corsa della CI sul ramo rilasciato, per il flusso (2026-12-01).
 *  Il server la tiene 90 s: piu' spesso non cambierebbe niente. */
export function useCiUltimaCorsa() {
  return useQuery({
    queryKey: ["platform", "ci"],
    queryFn: ({ signal }) => api<CorsaCiOut>("/api/platform/ci", { signal }),
    staleTime: 60_000,
    refetchInterval: 90_000,
  });
}
