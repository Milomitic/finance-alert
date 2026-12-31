import { useQuery } from "@tanstack/react-query";

import { riprovaDaSola } from "@/lib/query-client";

import { dashboard } from "@/api/dashboard";

export function useDashboardSummary() {
  return useQuery({
    queryKey: ["dashboard", "summary"],
    queryFn: ({ signal }) => dashboard.summary(signal),
    // Scan-derived, like market-summary: useScanStatus invalidates ["dashboard"]
    // on scan completion. Foreground-only safety poll + refetch on tab focus
    // instead of a 30s background poll on every page.
    // In errore riprova presto, o la pagina tornerebbe dopo cinque minuti.
    refetchInterval: (q) => riprovaDaSola(q) || 5 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 60_000,
  });
}
