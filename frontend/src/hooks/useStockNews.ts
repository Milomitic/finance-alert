import { useQuery } from "@tanstack/react-query";

import { stocks } from "@/api/stocks";
import { ritenta } from "@/lib/query-client";

export function useStockNews(ticker: string, limit: number = 5) {
  return useQuery({
    queryKey: ["stock-news", ticker, limit],
    queryFn: ({ signal }) => stocks.news(ticker, limit, {}, signal),
    staleTime: 60 * 60 * 1000,    // 1h, matches backend cache
    retry: ritenta,
  });
}
