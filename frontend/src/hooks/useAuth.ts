import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { auth } from "@/api/auth";
import { ApiError } from "@/api/client";
import type { Me } from "@/api/types";
import { dimenticaHome } from "@/lib/avvioHome";

/** Chi e' connesso, coi tre casi tenuti DISTINTI: un utente, `null` = il
 *  server dice che la sessione non c'e' (401), un errore = non si sa (server
 *  giu', rete assente).
 *
 *  ⚠️ Il 401 deve diventare un DATO, non un errore. Dopo un ricaricamento
 *  fallito React Query tiene il vecchio `data` accanto a `isError`: la guardia
 *  leggeva l'errore e mandava al login, il login leggeva il dato e rimandava
 *  indietro, centinaia di volte al secondo (2026-12-23). */
async function caricaSessione(signal?: AbortSignal): Promise<Me | null> {
  try {
    return await auth.me(signal);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
}

/** A sessione finita toglie dalla memoria e dal dispositivo ogni dato privato,
 *  tranne la risposta che dice che la sessione e' finita. */
export function scartaDatiPrivati(qc: QueryClient): void {
  const altri = { predicate: (q: { queryKey: QueryKey }) => q.queryKey[0] !== "me" };
  void qc.cancelQueries(altri);
  qc.removeQueries(altri);
  dimenticaHome();
}

export function useMe() {
  const qc = useQueryClient();
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== "finance-alert-logout") return;
      qc.clear();
      // Questa scheda puo' aver salvato una risposta dopo la pulizia dell'altra.
      dimenticaHome();
      window.location.assign("/login");
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [qc]);
  return useQuery({
    queryKey: ["me"],
    queryFn: ({ signal }) => caricaSessione(signal),
    retry: false,
    refetchOnWindowFocus: true,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ username, password }: { username: string; password: string }) =>
      auth.login(username, password),
    // `reset` e non `invalidate`: butta il «nessun utente» di prima. Se la
    // verifica dopo l'accesso cade su un 5xx, quel dato vecchio riporterebbe al
    // modulo vuoto; senza, la guardia dice che il server non risponde e riprova.
    onSuccess: () => qc.resetQueries({ queryKey: ["me"] }),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => auth.logout(),
    onSuccess: async () => {
      // Stop old requests before discarding private data; a late response
      // must not repopulate the cache after the session has ended.
      await qc.cancelQueries();
      qc.clear();
      dimenticaHome();
      qc.setQueryData(["me"], null);
      try {
        window.localStorage.setItem("finance-alert-logout", String(Date.now()));
      } catch {
        // Storage can be disabled or unavailable (privacy mode, embedded webview).
      }
    },
  });
}
