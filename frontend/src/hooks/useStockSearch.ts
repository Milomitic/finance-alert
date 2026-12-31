import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { riprovaDaSola } from "@/lib/query-client";
import { useEffect, useState } from "react";

import { stocks, type SearchParams } from "@/api/stocks";

const DEBOUNCE_MS = 300;

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

/* `requireText` is REQUIRED, not defaulted, and that is the fix.
 *
 * One hook serves two callers with opposite needs. The navbar's quick search
 * should stay text-gated: without it every route mount fired an empty search
 * whose result was discarded. That guard was added for the navbar and applied
 * to the HOOK, so the screener — which browses the universe by filter and
 * often has no text at all — stopped calling the API. /stocks and
 * /stocks?min_score=60 issued zero requests and rendered as though nothing
 * matched, while the backend supported the filter-only search the whole time.
 *
 * A default would let a third caller inherit the wrong policy by saying
 * nothing, which is exactly how this happened. Making it explicit costs one
 * word per call site. */
export function useStockSearch(
  params: SearchParams,
  { requireText }: { requireText: boolean },
) {
  // Debounce only the text query — filters apply immediately
  const debouncedQ = useDebounced(params.q ?? "", DEBOUNCE_MS);
  const effective: SearchParams = { ...params, q: debouncedQ || undefined };

  const query = useQuery({
    // Lo screener torna da solo dopo un errore; la barra di ricerca no (FA-226).
    ...(requireText ? {} : { refetchInterval: riprovaDaSola }),
    // The whole params object, not a hand-listed projection of it.
    //
    // This used to spell out all 39 fields — every one correct, as it happens,
    // but correct only for as long as someone remembers to edit two files when
    // adding a filter. Forgetting is SILENT and it is the bad kind: the key
    // stays equal across a filter change, so React Query serves the cached
    // result for the PREVIOUS filter and the screener quietly shows the wrong
    // stocks. Nothing errors.
    //
    // Safe because query-core's `hashKey` (v5) is JSON.stringify with a
    // replacer that sorts plain-object keys, so the hash is stable and
    // independent of property order. Arrays keep their order, which is what
    // the old `.join(",")` did too.
    //
    // One deliberate difference: the old key folded `undefined` and `false`
    // to the same "", so `above_ema50: false` and an absent flag shared a
    // cache entry. They now get one each — an extra fetch in a rare case, in
    // exchange for an invariant that cannot rot.
    queryKey: ["stocks-search", effective],
    queryFn: ({ signal }) => stocks.search(effective, signal),
    // Vedi la nota sulla firma: la ricerca rapida della navbar salta la
    // richiesta a casella vuota (il risultato sarebbe [] e verrebbe buttato),
    // lo screener deve interrogare comunque perche' i suoi filtri vivono
    // altrove.
    // Sul testo ATTESO e non su quello appena scritto: altrimenti partiva una
    // richiesta a testo vuoto.
    enabled: requireText ? debouncedQ.trim().length > 0 : true,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  // `fresca`: cio' che c'e' in `data` risponde al testo scritto adesso. Fra
  // l'attesa di 300 ms e `keepPreviousData` i risultati di prima restano a
  // portata di Invio (FA-222).
  const fresca = debouncedQ === (params.q ?? "") && !query.isPlaceholderData && !query.isPending;
  return { ...query, fresca };
}

export function useStockFilters() {
  return useQuery({
    queryKey: ["stocks-filters"],
    queryFn: ({ signal }) => stocks.filters(signal),
    staleTime: 5 * 60_000,   // 5min, filters change rarely
  });
}
