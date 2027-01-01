import { useQuery } from "@tanstack/react-query";

import { ApiError } from "@/api/client";
import { scores } from "@/api/scores";
import type { TechnicalScoreDetail } from "@/api/types";
import { useGuastoRicordato } from "@/hooks/useGuastoRicordato";
import { ritenta } from "@/lib/query-client";

/** Single-stock continuous technical score. 404 (noScoreYet) when not yet
 *  computed -- rendered as a friendly placeholder, like useStockScore. */
export function useStockTechnical(ticker: string | undefined) {
  const query = useQuery<TechnicalScoreDetail, ApiError>({
    queryKey: ["stock-technical", ticker],
    queryFn: ({ signal }) => scores.technicalForStock(ticker!, signal),
    enabled: !!ticker,
    staleTime: 60 * 60_000,
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status === 404) return false;
      return ritenta(failureCount, error);
    },
  });
  const noScoreYet =
    query.isError && query.error instanceof ApiError && query.error.status === 404;
  const guasto = useGuastoRicordato(query, ticker);
  return {
    data: query.data ?? null,
    isLoading: query.isLoading && !guasto,
    isError: guasto !== null,
    error: guasto,
    isFetching: query.isFetching,
    refetch: () => { void query.refetch(); },
    noScoreYet,
  };
}
